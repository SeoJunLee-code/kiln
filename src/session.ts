// What the MCP server remembers of one agent session, so that the agent does not pay twice for
// the same answer and does not read the same lines again.
//
// - A run is determined by the scene, its files and the engine (README "Deterministic core"), so a
//   command asked again with the same arguments while no file of the game or the engine changed
//   gets the earlier answer, said in a few lines, at once. This is what keeps a failing `solve`
//   from being waited for twice and an unchanged `test` from being read twice.
// - An answer is shaped before it goes out: passing expect lines are counted instead of listed,
//   the same error in several scenes is one line, the same printed line in a row is one line,
//   warnings already reported in this session are counted.
// - What was folded is kept: `cmd=more id=N` returns the whole answer of call N.
// - A failure that keeps coming back while the files change gets a note saying so.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registry } from './world.ts';

const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Answers kept for `more`, newest last. */
const KEEP = 50;
/** Passing expect lines are listed up to this many and counted above it. */
const PASSES = 3;
/** A failure seen in this many answers, the game changed between them, gets a note. */
const AGAIN = 3;
/** An answer up to this long is sent again whole when asked again (about 400 tokens). */
const SHORT = 1500;

export type Args = Record<string, unknown>;
export interface Answer { text: string; code: number; image?: string }
interface Kept { call: number; text: string; code: number; full: string; image?: string }

/** Commands whose answer depends only on their arguments, the game's files and the engine. */
const PURE = new Set(['check', 'run', 'test', 'solve', 'diff', 'schema', 'guide', 'map', 'done', 'look', 'try']);

const sha = (): ReturnType<typeof createHash> => createHash('sha1');

/** The folder a command reads: the folder given, or the scene's folder. */
export function folderOf(a: Args): string | undefined {
  if (typeof a.file !== 'string') return undefined;
  const f = resolve(a.file);
  return existsSync(f) && statSync(f).isDirectory() ? f : dirname(f);
}

/**
 * A digest of the files a command in this folder can read: every file below it (three levels),
 * small files by content, large ones by size and time. Null when the answer cannot be trusted
 * to stay the same: the folder is very large, or a scene or script reaches out of it with `../`.
 */
export function digestFolder(dir: string): string | null {
  const h = sha();
  let files = 0;
  const walk = (d: string, depth: number): boolean => {
    let names: string[];
    try { names = readdirSync(d).sort(); } catch { return true; }
    for (const name of names) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = join(d, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) {
        if (depth < 3 && !walk(full, depth + 1)) return false;
        continue;
      }
      if (++files > 2000) return false;
      h.update(full.slice(dir.length)).update('\0');
      if (st.size > 256 << 10) { h.update(`${st.size}:${st.mtimeMs}`); continue; }
      const bytes = readFileSync(full);
      if (/\.(kiln|ts|js|mjs)$/.test(name) && /(^use \.\.\/|['"]\.\.\/)/m.test(bytes.toString('utf8'))) return false;
      h.update(bytes).update('\0');
    }
    return true;
  };
  return walk(dir, 0) ? h.digest('hex') : null;
}

/** The engine's own files by size and time: an engine changed under a running server is noticed. */
export function digestEngine(root = ENGINE): string {
  const h = sha();
  for (const dir of ['src', 'web']) {
    let names: string[] = [];
    try { names = readdirSync(join(root, dir)).sort(); } catch { /* a built copy may lack one */ }
    for (const name of names) {
      try { const st = statSync(join(root, dir, name)); h.update(`${dir}/${name}:${st.size}:${st.mtimeMs}\n`); } catch { /* gone */ }
    }
  }
  const backend = join(root, 'backends', 'rapier', 'index.ts');
  if (existsSync(backend)) h.update(`rapier:${statSync(backend).mtimeMs}`);
  return h.digest('hex');
}

/** Split a reply line into what goes before it (`test `, a scene label) and the line itself. */
function parts(line: string): { lead: string; rest: string } {
  const m = /^((?:test |check )?(?:\S+\.(?:kiln|input) )?)(.*)$/.exec(line)!;
  // A label is a label only when a verdict, an error or an expect follows it.
  return /^(pass|FAIL|E K|W K|ok|fail|watch|event) ?/.test(m[2]) ? { lead: m[1], rest: m[2] } : { lead: '', rest: line };
}

/** The same failure with other numbers or in another file reads the same. */
export function signature(rest: string): string | null {
  if (/^E K\d+/.test(rest)) return rest.replace(/ \(hint:.*$/, '').replace(/\S+\.(kiln|ts|input|js|gdshader):\d+ ?/g, '').replace(/-?\d+(\.\d+)?/g, '#').replace(/^E K#/, rest.slice(0, 6));
  if (/^FAIL /.test(rest)) return rest.replace(/ -- .*$/, '').replace(/\S+\.kiln:\d+ /, '');
  return null;
}

/** Where a line points: `a.kiln:5`, or the label in front of it. */
const place = (lead: string, rest: string): string => /\S+\.(kiln|ts|input|js|gdshader):\d+/.exec(rest)?.[0] ?? lead.replace(/^(test |check )/, '').trim();

/** The guide topic that explains a component an error names, if it has one. */
function topicFor(rest: string): string | undefined {
  for (const m of rest.matchAll(/'([\w-]+)'/g)) {
    const t = registry.get(m[1])?.topic;
    if (t) return t;
  }
  return undefined;
}

export class Session {
  calls = 0;
  private kept = new Map<number, Kept>();
  private answers = new Map<string, Kept>();
  private warned = new Set<string>();
  /** For each failure: the calls it came back in, and the state of the game each time. */
  private failures = new Map<string, { call: number; state: string }[]>();
  private lastFolded = 0;
  /** solve calls that gave up, by scene and state of the game: asked again with other options, it is said. */
  private gaveUp = new Map<string, { call: number; budget: unknown; step: unknown; states: string }>();

  /** A key for an answer that cannot change while the files do not, or null. */
  key(cmd: string, a: Args): string | null {
    if (!PURE.has(cmd)) return null;
    const h = sha().update(cmd).update('\0').update(JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))).update('\0').update(digestEngine());
    const dir = folderOf(a);
    if (dir) {
      const d = digestFolder(dir);
      if (d === null) return null;
      h.update(d);
    }
    // Files named beside the folder are read too; a git revision can move, so it is not kept.
    for (const k of ['input_file', 'against', 'before']) {
      const v = a[k];
      if (typeof v !== 'string') continue;
      const f = resolve(v);
      if (!existsSync(f) || statSync(f).isDirectory()) return null;
      h.update(`${k}\0`).update(readFileSync(f));
    }
    return h.digest('hex');
  }

  /**
   * The earlier answer to the same question, or undefined. A short one is sent again whole:
   * resending a few hundred characters costs less than the turn an agent would spend asking
   * for them. A long one is cut to its errors, failures and verdict; a picture is not sent again.
   */
  recall(key: string | null): Answer | undefined {
    const k = key === null ? undefined : this.answers.get(key);
    if (!k) return undefined;
    const head = `same as call #${k.call} (same arguments, no file changed since)`;
    if (k.image) {
      const first = k.text.split('\n')[0];
      return { text: `${head}\n${first}\nimage: none, it is call #${k.call}'s\n`, code: k.code };
    }
    if (k.text.length <= SHORT) return { text: `${head}\n${k.text}`, code: k.code };
    const lines = k.text.trimEnd().split('\n');
    const verdict = lines.at(-1) ?? '';
    const keep = lines.slice(0, -1).filter((l) => /^(E K|FAIL |W K)/.test(parts(l).rest)).slice(0, 12);
    this.lastFolded = k.call;
    return { text: [head, ...keep, `(cmd=more id=${k.call} prints all ${k.full.trimEnd().split('\n').length} lines)`, verdict].join('\n') + '\n', code: k.code };
  }

  /** Shape a fresh answer, remember it, and say what keeps failing. */
  answer(call: number, key: string | null, full: Answer, a: Args = {}): Answer {
    const dir = folderOf(a), state = dir ? digestFolder(dir) : null;
    // Paths inside the game folder are said from the folder: the agent named it.
    const said = dir ? full.text.split(`${dir}/`).join('').split(`${dir}${sep}`).join('') : full.text;
    let lines = said.trimEnd().split('\n');
    const notes: string[] = [];
    let folded = false;

    // A script that prints the same line in a loop: one line and a count.
    const logs: string[] = [];
    for (const l of lines) {
      const prev = logs.at(-1);
      const base = prev?.replace(/ \(x\d+\)$/, '');
      if (l.startsWith('log: ') && base === l) {
        const n = Number(/ \(x(\d+)\)$/.exec(prev!)?.[1] ?? 1) + 1;
        logs[logs.length - 1] = `${l} (x${n})`;
        folded = true;
      } else logs.push(l);
    }
    lines = logs;

    // The same error, warning or failed expect in several scenes or cases: the first, and where else.
    const firstAt = new Map<string, number>(), also = new Map<number, string[]>();
    const out: string[] = [];
    for (const l of lines) {
      const { lead, rest } = parts(l);
      if (!/^(E K|W K|FAIL )/.test(rest)) { out.push(l); continue; }
      const norm = rest.replace(/\S+\.(kiln|ts|input|js|gdshader):\d+/g, 'FILE');
      const at = firstAt.get(norm);
      if (at === undefined) { firstAt.set(norm, out.length); out.push(l); continue; }
      also.set(at, [...(also.get(at) ?? []), place(lead, rest)]);
      folded = true;
    }
    for (const [at, where] of also) out[at] += ` (the same in ${where.length} more: ${where.slice(0, 5).join(', ')}${where.length > 5 ? ', ...' : ''})`;
    lines = out;

    // Warnings this session has reported already: counted, not repeated. Except a warning about a
    // file an error of this same answer names: it may be the cause, and hidden it was not read
    // (H1 2026-12-02: K128 on rules.ts folded away under eight answers failing at rules.ts:36).
    const fresh: string[] = [];
    let old = 0, oldAt = -1;
    const fileOf = (s: string): string[] => [...s.matchAll(/(\S+\.(?:kiln|ts|js|input)):\d+/g)].map((m) => m[1]);
    const erring = new Set(lines.flatMap((l) => (parts(l).rest.startsWith('E K') ? fileOf(parts(l).rest) : [])));
    for (const l of lines) {
      const { rest } = parts(l);
      const near = rest.startsWith('W K') && fileOf(rest).some((f) => erring.has(f));
      if (rest.startsWith('W K') && this.warned.has(rest) && !near) { if (oldAt < 0) oldAt = fresh.length; old++; continue; }
      if (rest.startsWith('W K')) this.warned.add(rest);
      fresh.push(l);
    }
    if (old) { fresh.splice(oldAt, 0, `W x${old} reported before in this session, not repeated (cmd=more id=${call})`); folded = true; }
    lines = fresh;

    // Passing expects: the agent wrote them and the verdict line counts them.
    const passes = lines.filter((l) => parts(l).rest.startsWith('pass '));
    if (passes.length > PASSES) {
      const at = lines.indexOf(passes[0]);
      lines = lines.filter((l) => !parts(l).rest.startsWith('pass '));
      lines.splice(at, 0, `${parts(passes[0]).lead}pass x${passes.length} (cmd=more id=${call} lists them)`);
      folded = true;
    }

    // A failure that came back after the game was changed, more than once.
    if (full.code !== 0) {
      const back: { rest: string; calls: number[]; tries: number }[] = [];
      const seen = new Set<string>();
      for (const l of said.split('\n')) {
        const { rest } = parts(l), s = signature(rest);
        if (!s || seen.has(s)) continue;
        seen.add(s);
        const now = state ?? `call ${call}`, before = this.failures.get(s) ?? [];
        const seenIn = [...before, { call, state: now }];
        this.failures.set(s, seenIn);
        // Counted once per state of the game: check and test of the same files are one try.
        // Said on the third try, and again every third one after it.
        const tries = new Set(seenIn.map((x) => x.state)).size;
        if (!before.some((x) => x.state === now) && tries % AGAIN === 0) back.push({ rest, calls: seenIn.map((x) => x.call), tries });
      }
      if (back.length) {
        const what = back.slice(0, 3).map((b) => b.rest.replace(/ \(hint:.*$/, '').replace(/ -- .*$/, '').replace(/^(FAIL|E K\d+) \S+:\d+ /, '$1 ').slice(0, 70));
        const topic = back.map((b) => (b.rest.startsWith('E K') ? topicFor(b.rest) : undefined)).find(Boolean);
        notes.push(`note: back after ${back[0].tries - 1} changes to the game (calls #${back[0].calls.slice(-4).join(', #')}): ${what.join('; ')}${back.length > 3 ? `; and ${back.length - 3} more` : ''}. ` +
          `Those changes did not reach the cause: ${back[0].rest.startsWith('FAIL') ? 'watch the values involved (watch=, events=true) before the next one' : `read the line it names first${topic ? `; guide ${topic} explains it` : ''}`}.`);
      }
    }
    // solve gave up on these same files before, with other options (a larger budget, another step).
    if (a.cmd === 'solve' && typeof a.file === 'string' && state !== null) {
      const where = `${resolve(a.file)}\0${state}`, before = this.gaveUp.get(where);
      if (full.code === 1) {
        if (before) notes.push(`note: solve gave up on these same files in call #${before.call} too (budget ${before.budget ?? 60} s, step ${before.step ?? 'default'}, ${before.states} states); nothing in the game changed between the two.`);
        else this.gaveUp.set(where, { call, budget: a.budget, step: a.step, states: /states=(\d+)/.exec(said)?.[1] ?? '?' });
      }
    }
    if (notes.length) lines.splice(Math.max(0, lines.length - 1), 0, ...notes);

    const text = lines.join('\n') + '\n';
    const k: Kept = { call, text, code: full.code, full: said, image: full.image };
    // A timed-out command or a browser that failed says nothing about the game.
    const lasting = !/^E K(005|400) /m.test(full.text);
    if (key !== null && lasting) this.answers.set(key, k);
    this.kept.set(call, k);
    for (const id of this.kept.keys()) { if (this.kept.size <= KEEP) break; this.kept.delete(id); }
    if (folded) this.lastFolded = call;
    return { text, code: full.code, image: full.image };
  }

  /** `cmd=more`: the whole answer of a call (the last folded one when no id is given). */
  more(id: unknown): Answer {
    const n = typeof id === 'number' ? id : Number(id ?? this.lastFolded);
    const k = this.kept.get(n);
    if (!k) return { text: `E K003 nothing kept for call ${Number.isFinite(n) ? n : String(id)} (hint: the server keeps the last ${KEEP} answers; give id=N from a folded line)\n`, code: 2 };
    return { text: k.full, code: k.code };
  }
}
