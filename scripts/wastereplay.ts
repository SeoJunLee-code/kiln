// What a change of the engine would have done to the calls agents made in recorded runs: every kiln call of a stream-json log
// is asked again, of two engines, in the folder as it was at that call. No model is called. The folder goes on as the first
// engine (the one the change is measured against) leaves it, so both are asked the same thing each time.
//   git worktree add ../before origin/main
//   node scripts/wastereplay.ts --before=../before LOG.jsonl … [--start=DIR] [--calls]
// LOG: DIR/NAME/*.jsonl; its game starts from START/NAME (without -on, -off), else from the SPEC.md beside it (DIR/NAME/run).
// It prints commands, codes and counts, never the text of a game or a spec.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { understood } from '../src/mcpargs.ts';
import { cost, kilnFailed, priceOf, requests } from './agentcost.ts';

type Block = { type: string; name?: string; id?: string; input?: Record<string, any>; tool_use_id?: string; content?: unknown; is_error?: boolean; text?: string };
const said = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b.text ?? '').join('\n') : '');

/** An engine's own server, asked one call at a time. */
export class Engine {
  #p; #buf = ''; #wait: ((s: string) => void) | undefined;
  constructor(root: string, cwd: string, env: Record<string, string>) {
    this.#p = spawn(process.execPath, [join(root, 'src/cli.ts'), 'mcp'], { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    this.#p.stdout.on('data', (d) => { this.#buf += d; for (let i; (i = this.#buf.indexOf('\n')) >= 0;) { const l = this.#buf.slice(0, i); this.#buf = this.#buf.slice(i + 1); this.#wait?.(l); } });
  }
  async ask(args: object): Promise<{ text: string; bad: boolean }> {
    const line = await new Promise<string>((ok) => { this.#wait = ok; this.#p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kiln', arguments: args } }) + '\n'); });
    const r = JSON.parse(line).result, text = said(r?.content);
    return { text, bad: !!r?.isError || kilnFailed(text) };
  }
  get pid(): number { return this.#p.pid!; }
  /** Stops it, and is done when it has: Windows does not take away the folder of a process that still runs. */
  end(): Promise<void> { return new Promise((ok) => { if (this.#p.exitCode !== null || this.#p.signalCode !== null) return ok(); this.#p.once('exit', () => ok()); this.#p.kill(); }); }
}

export interface Call { req: number; cmd: string; args: Record<string, any>; kiln: boolean; was: { text: string; bad: boolean }; now: { text: string; bad: boolean }; /** the record says the same of it as the first engine does here */ alike: boolean }

/** Copies what is in `from` over `to`, and takes out what `from` has not. */
function sync(from: string, to: string): void {
  for (const f of readdirSync(to)) if (!existsSync(join(from, f))) rmSync(join(to, f), { recursive: true });
  for (const f of readdirSync(from)) { rmSync(join(to, f), { recursive: true, force: true }); cpSync(join(from, f), join(to, f), { recursive: true }); }
}

export async function replay(file: string, before: string, after: string, start: string): Promise<Call[]> {
  const log = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const name = basename(dirname(file)), from = join(start, name.replace(/-(on|off)$/, '')), at = new Map(requests(log.map((l) => JSON.stringify(l)).join('\n')).map((r, i) => [r.id, i]));
  const top = mkdtempSync(join(tmpdir(), 'kiln-replay-')), a = join(top, 'a', 'run'), b = join(top, 'b', 'run'), cwd = log.find((m) => m.subtype === 'init').cwd as string;
  mkdirSync(a, { recursive: true }); mkdirSync(b, { recursive: true });
  if (existsSync(from)) cpSync(from, a, { recursive: true }); else cpSync(join(dirname(file), 'run', 'SPEC.md'), join(a, 'SPEC.md'));
  const env = name.endsWith('-off') ? { KILN_TRIAL_UNASKED: '1' } : {}, one = new Engine(before, a, env), two = new Engine(after, b, env);
  const here = (p: string): string => resolve(a, p.startsWith(cwd) ? p.slice(cwd.length + 1) : p), uses = new Map<string, { b: Block; req: number }>(), out: Call[] = [];
  // (The two folders have paths of one length, and an answer names neither: what differs is what the engines say.)
  const plain = (s: string): string => s.split(join(top, 'b')).join(join(top, 'a'));
  try {
    for (const m of log) {
      if (!Array.isArray(m.message?.content)) continue;
      for (const x of m.message.content as Block[]) {
        if (x.type === 'tool_use') uses.set(x.id!, { b: x, req: at.get(m.message.id) ?? -1 });
        const u = x.type === 'tool_result' ? uses.get(x.tool_use_id!) : undefined;
        if (!u) continue;
        const i = u.b.input ?? {}, text = said(x.content);
        if (u.b.name !== 'mcp__kiln__kiln') {
          const none = { text, bad: !!x.is_error };
          out.push({ req: u.req, cmd: u.b.name!, args: i, kiln: false, was: none, now: none, alike: true });
          if (x.is_error) continue;
          if (u.b.name === 'Write') { mkdirSync(dirname(here(i.file_path)), { recursive: true }); writeFileSync(here(i.file_path), i.content); }
          if (u.b.name === 'Edit') { const f = here(i.file_path), s = readFileSync(f, 'utf8'); writeFileSync(f, i.replace_all ? s.split(i.old_string).join(i.new_string) : s.replace(i.old_string, () => i.new_string)); }
          continue;
        }
        sync(a, b);
        const [was, now] = await Promise.all([one.ask(i), two.ask(i)]);
        out.push({ req: u.req, cmd: String(i.cmd), args: i, kiln: true, was, now: { ...now, text: plain(now.text) }, alike: was.bad === (!!x.is_error || kilnFailed(text)) });
      }
    }
  } finally { await Promise.all([one.end(), two.end()]); rmSync(top, { recursive: true, force: true }); }
  return out;
}

/** The lines of an answer that say something of the game or the manual: without the notes, and what a verdict says of its input. */
const lines = (s: string): string[] => s.split('\n').map((l) => l.replace(/ input=\S+$/, '').trim()).filter((l) => l && !/^(note|log):|^W x\d+ reported before|^\(no topic/.test(l));

/** What an apply wrote beside the game, where the changed engine writes it into it: the base names of its files. */
const beside = (c: Call): string[] => (c.cmd === 'apply' && /^note: .*file left out: read as/m.test(c.now.text) && !/^note: .*file left out|^apply: file left out/m.test(c.was.text) ? [...(c.args.files ?? []), ...(c.args.edits ?? [])].map((f) => basename(String(f.path))).sort() : []);
/** A call by what it asks, however its arguments are called. */
const asks = (c: Call): string => { const { note: _, ...x } = understood(c.args); return JSON.stringify(Object.entries(x.a).sort(([a], [b]) => (a < b ? -1 : 1))); };

/**
 * The requests that a changed answer leaves nothing to do in, right after it: every call of theirs asks for what the answer now
 * has (`told`), or belongs to putting right what no longer fails (edits of the game's checks, and the test that at last passes: `mended`).
 */
export function gone(calls: Call[], k: number): number[] {
  const c = calls[k], told = new Set(lines(c.now.text)), out: number[] = [];
  // The same files sent again, to the game this time.
  const names = beside(c), again = names.length ? calls.find((x) => x.req > c.req && x.cmd === 'apply' && x.args.file !== undefined && String((x.args.files ?? []).map((f: { path: string }) => basename(f.path)).sort()) === String(names)) : undefined;
  if (again) return [again.req];
  if (!c.was.bad || c.now.bad && c.now.text.includes('E K')) return out;
  // Another call of its own request may have asked for what the next one goes on with: that is no reason to keep it.
  for (let r = c.req + 1, mending = !c.now.bad && c.cmd === 'test'; ; r++) {
    const its = calls.filter((x) => x.req === r);
    if (!its.length) return out;
    const checks = (ps: string[]): boolean => ps.length > 0 && ps.every((p) => /\.(input|kiln)$/.test(p));
    const spare = (x: Call): boolean => (x.kiln && (lines(x.now.text).every((l) => told.has(l)) || asks(x) === asks(c))) || (mending && (x.cmd === 'test' || (/^(Edit|Write)$/.test(x.cmd) && checks([x.args.file_path])) || (x.cmd === 'apply' && checks([...(x.args.files ?? []), ...(x.args.edits ?? [])].map((f) => f.path)))));
    // What the manual says is the same whatever was done meanwhile: one asked for within three requests was told already.
    if (!its.every(spare)) { if (c.cmd === 'guide' && r < c.req + 3) continue; return out; }
    out.push(r);
    if (c.cmd !== 'guide' && its.some((x) => x.cmd === c.cmd && !x.was.bad)) return out;
  }
}

if (process.argv[1] && basename(process.argv[1]) === 'wastereplay.ts') {
  const args = process.argv.slice(2), opt = (n: string, other: string): string => args.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3) ?? other;
  const root = resolve(import.meta.dirname, '..'), files = args.filter((x) => !x.startsWith('--')), all: { file: string; calls: Call[] }[] = [];
  const left = [...files];
  await Promise.all([1, 2, 3].map(async () => { for (let f; (f = left.shift());) all.push({ file: f, calls: await replay(resolve(f), resolve(opt('before', '../before')), root, resolve(opt('start', join(root, 'proof/asked-ab/start')))) }); }));
  all.sort((x, y) => (x.file < y.file ? -1 : 1));
  const rows = new Map<string, { n: number; runs: Set<string>; turns: number; tokens: number; usd: number }>(), size = new Map<string, [number, number, number]>();
  let unlike = 0, asked = 0, usd = 0, turns = 0;
  for (const { file, calls } of all) {
    const log = readFileSync(file, 'utf8'), rs = requests(log), p = priceOf(cost(log).model)!, spent = new Set<number>();
    usd += cost(log).usd; turns += rs.length;
    calls.forEach((c, k) => {
      if (!c.kiln) return;
      asked++; if (!c.alike) unlike++;
      if (args.includes('--calls') && (c.was.bad !== c.now.bad || !c.alike || c.was.text.length !== c.now.text.length)) console.log(`${basename(dirname(file))} #${c.req} ${c.cmd} ${c.args.topic ?? ''} ${c.was.bad ? 'fail' : 'ok'} ${c.was.text.length} -> ${c.now.bad ? 'fail' : 'ok'} ${c.now.text.length}${c.alike ? '' : ' (not as recorded)'}${gone(calls, k).length ? ` spares request ${gone(calls, k).join(' ')}` : ''}`);
      const kind = c.was.bad && !c.now.bad ? `${c.cmd}${c.args.topic ? ` ${c.args.topic}` : ''}: ${/\bE K\d+/.exec(c.was.text)?.[0] ?? 'fail'} -> answered` : c.was.bad && /E K/.test(c.was.text) && !/E K/.test(c.now.text) ? `${c.cmd}: ${/\bE K\d+/.exec(c.was.text)![0]} -> judged` : beside(c).length ? 'apply: written beside the game -> into it' : '';
      if (!kind) { const s = size.get(c.cmd) ?? [0, 0, 0]; size.set(c.cmd, [s[0] + 1, s[1] + c.was.text.length, s[2] + c.now.text.length]); return; }
      const row = rows.get(kind) ?? { n: 0, runs: new Set<string>(), turns: 0, tokens: 0, usd: 0 };
      row.n++; row.runs.add(file);
      for (const r of gone(calls, k)) if (!spent.has(r)) {
        spent.add(r); const q = rs[r];
        row.turns++; row.tokens += q.input + q.write5m + q.write1h + q.read + q.output;
        row.usd += (q.input * p.input + q.write5m * p.input * 1.25 + q.write1h * p.input * 2 + q.read * p.read + q.output * p.output) / 1e6;
      }
      rows.set(kind, row);
    });
  }
  console.log(`${all.length} runs, ${turns} requests, $${usd.toFixed(2)}; ${asked} kiln calls asked of both engines, ${unlike} of them answered here (before) not as recorded`);
  console.log('\nanswered now, failed before: times, runs, whole requests with nothing left to do, their tokens (read and written), dollars');
  for (const [k, r] of [...rows].sort((x, y) => y[1].usd - x[1].usd || y[1].n - x[1].n)) console.log(`  ${String(r.n).padStart(3)} ${String(r.runs.size).padStart(3)} ${String(r.turns).padStart(3)} ${String(r.tokens).padStart(7)} $${r.usd.toFixed(3)}  ${k}`);
  const sum = [...rows.values()].reduce((s, r) => [s[0] + r.n, s[1] + r.turns, s[2] + r.tokens, s[3] + r.usd], [0, 0, 0, 0]);
  console.log(`  ${String(sum[0]).padStart(3)}     ${String(sum[1]).padStart(3)} ${String(sum[2]).padStart(7)} $${sum[3].toFixed(3)}  all (${((100 * sum[3]) / usd).toFixed(1)}% of the runs' cost)`);
  console.log('\nevery other answer, characters before and now');
  for (const [k, [n, x, y]] of [...size].sort((p, q) => q[1][1] - p[1][1])) console.log(`  ${k.padEnd(9)} ${String(n).padStart(3)} calls ${String(x).padStart(7)} -> ${y}`);
}
