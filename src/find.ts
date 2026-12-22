// `kiln find SKETCH`: the engine finds the game a sketch stands for (docs/FIND-2026-12-09.ko.md).
// A sketch (src/sketch.ts) says what must be true (its checks) and leaves holes (numbers, layout
// seeds, choices). find searches values for the holes until every check passes, then writes an
// ordinary Kiln game (NAME.kiln, NAME.ts, NAME.CHECK.input) and the evidence NAME.found: for each
// check the input that shows it, the tick and the state hash `test` reaches with it.
//
// The search is a count of evaluations, never a clock: the same sketch and seed give the same
// game, byte for byte, on every machine. A `solve` the clock cut short is an error, as in `gen`.
//
// Checks are judged by one function, `judge(game, checks) -> rows` (see below): a row per check,
// pass or fail, with its evidence. Mission D's checker can take its place without the search
// knowing (docs/FIND-2026-12-09.ko.md, "boundary").
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { command } from './commands.ts';
import { loadMods } from './load.ts';
import { played as run } from './owned.ts';
import type { Mods } from './run.ts';
import { KilnFail, fmtDiag } from './scene.ts';
import { checkInput, expand, parseSketch, size, valueText, SketchError } from './sketch.ts';
import type { Check, Game, Sketch } from './sketch.ts';
import { mulberry32 } from './parts/levels.ts';
import { seek } from './parts/seek.ts';
import { keyAction } from './parts/rules.ts';
import { fix } from './parts/fix.ts';
export { fix };
import { fmtFx } from './fx.ts';
import { registry } from './world.ts';

export interface FindOptions {
  file?: string;
  /** seed of the search's restarts (default 1) */
  seed?: number;
  /** most evaluations of the cheap checks (default 400) */
  evals?: number;
  /** states a solve check may use (default 60000) */
  states?: number;
  /** write the game here */
  out?: string;
}
export interface Row { name: string; ok: boolean; why: string; input?: string; tick: number; hash: string }
export interface FindResult {
  ok: boolean;
  files: Record<string, string>;
  rows: Row[];
  holes: { name: string; line: number; text: string; value: string }[];
  evals: number;
  solves: number;
  note: string;
  /** what the command prints */
  text: string;
}

/** The score of one try: checks passed (more is better), then how far the others are (less is better). */
interface Score { pass: number; far: number; rows: Row[]; game?: Game; err?: string }
const better = (a: Score, b: Score): boolean => a.pass > b.pass || (a.pass === b.pass && a.far < b.far - 1e-9);

/** How far a failing expect is from passing, from what `run` noted (`actual X`). */
function farOf(e: { kind: string; val: number | string; note: string }): number {
  const m = /actual (-?\d+(?:\.\d+)?)/.exec(e.note);
  if (e.kind === 'at' && m && typeof e.val === 'number') return Math.min(1, Math.abs(+m[1] - e.val) / (Math.abs(e.val) + 1));
  const n = /actual (-?\d+(?:\.\d+)?)/.exec(e.note);
  if (e.kind === 'at' && n && /^-?\d/.test(String(e.val))) return Math.min(1, Math.abs(+n[1] - +e.val) / (Math.abs(+e.val) + 1));
  return 1;
}


/**
 * Judge a game against checks: a row per check. A check without `solve` is its input run as
 * `test` runs it; a `solve` check has solve find the input after its own lines. `cheap` leaves
 * the solve checks out (they count as failing). This is the one place that says pass or fail.
 */
export async function judge(g: Game, checks: Check[], dir: string, mods: Mods, o: { cheap?: boolean; states?: number; keys?: string[]; beam?: number } = {}): Promise<Row[]> {
  const file = join(dir, g.main), rows: Row[] = [];
  for (const c of checks) {
    const inputFile = `${basename(g.main, '.kiln')}.${c.name}.input`;
    if (c.solve) {
      if (o.cheap) { rows.push({ name: c.name, ok: false, why: 'not solved yet', tick: 0, hash: '', input: inputFile }); continue; }
      const r = seek(g.scene, file, mods, c.input.join('\n'), c.expects, { keys: o.keys ?? [], beam: o.beam });
      if (r.ok) rows.push({ name: c.name, ok: true, why: '', input: inputFile, tick: r.tick, hash: '', ...{ found: r.input, far: 0 } } as Row);
      else rows.push({ name: c.name, ok: false, why: r.note, input: inputFile, tick: r.tick, hash: '', ...{ far: 1 } } as Row);
      continue;
    }
    try {
      const text = resolveAt(g.scene, c, file, mods, inputFile);
      const r = run(g.scene, { file, input: text, inputFile, mods });
      const bad = r.expects.filter((e) => !e.ok);
      rows.push({ name: c.name, ok: r.ok && r.expects.length > 0, why: bad.length ? bad.map((e) => `${e.text}${e.note ? ` -- ${e.note}` : ''}`).join('; ') : r.expects.length ? '' : 'no expect', input: inputFile, tick: r.world.tick, hash: r.hash, ...{ text, far: bad.reduce((s, e) => s + farOf(e), 0) } } as Row);
    } catch (e) {
      rows.push({ name: c.name, ok: false, why: e instanceof KilnFail ? e.diags.slice(0, 2).map((d) => fmtDiag(d)).join('; ') + (e.diags.length > 2 ? ` (and ${e.diags.length - 2} more)` : '') : (e as Error).message.split('\n')[0], input: inputFile, tick: 0, hash: '' });
    }
  }
  return rows;
}

/**
 * A check may compare with what the game had at another tick: `expect at 199 game.vars.dist == @41`
 * (the same field, at tick 41; `@41-1.5`: that value less 1.5). The game is run once to read those values, and the check's input
 * file is written with the numbers in their place, so `test` replays it as it is.
 */
function resolveAt(scene: string, c: Check, file: string, mods: Mods, inputFile: string): string {
  const want = new Map<number, Set<string>>();
  for (const e of c.expects) {
    const m = /^at\s+\d+\s+(\S+)\s+\S+\s+@(\d+)(?:[+-]\d+(?:\.\d+)?)?$/.exec(e);
    if (m) { if (!want.has(+m[2])) want.set(+m[2], new Set()); want.get(+m[2])!.add(m[1]); }
  }
  if (!want.size) return checkInput(c);
  const seen = new Map<string, string>(), last = Math.max(...want.keys());
  const plain = { ...c, expects: [] as string[] };
  run(scene, { file, input: checkInput(plain), inputFile, mods, ticks: last, each: (w) => {
    for (const path of want.get(w.tick) ?? []) {
      const [name, comp, field] = path.split('.'), id = w.ids.get(name), v = id === undefined ? undefined : w.get(id, comp)?.[field];
      const type = registry.get(comp)?.fields.find((f) => f.name === field)?.type;
      seen.set(`${path}@${w.tick}`, v === undefined ? 'none' : type === 'fx' ? fmtFx(v as number) : String(v));
    }
  } });
  // @41+2 or @41-1.5: that value moved by the number (whole hundredths, so the text is exact)
  const at = (path: string, t: string, d: string | undefined): string => {
    const v = seen.get(`${path}@${t}`) ?? 'none';
    if (!d || v === 'none' || !/^-?\d+(\.\d+)?$/.test(v)) return v;
    return String(Math.round(+v * 100 + +d * 100) / 100);
  };
  return checkInput({ ...c, expects: c.expects.map((e) => e.replace(/^(at\s+\d+\s+(\S+)\s+\S+\s+)@(\d+)([+-]\d+(?:\.\d+)?)?$/, (_, head, path, t, d) => `${head}${at(path, t, d)}`)) });
}

export async function find(text: string, o: FindOptions = {}): Promise<FindResult> {
  const file = resolve(o.file ?? 'game.sketch');
  const fail = (note: string): FindResult => ({ ok: false, files: {}, rows: [], holes: [], evals: 0, solves: 0, note, text: `${note}\nfail find\n` });
  let sk: Sketch;
  try { sk = parseSketch(text, basename(file)); } catch (e) { return fail(e instanceof SketchError ? e.message : `E K150 ${(e as Error).message}`); }
  if (!sk.checks.length) return fail(`E K151 ${basename(file)} has no check (hint: check NAME, then input and expect lines under it)`);
  const own = !!o.out, dir = o.out ? resolve(o.out) : mkdtempSync(join(tmpdir(), 'kiln-find-'));
  mkdirSync(dir, { recursive: true });
  try { return await search(sk, file, dir, o); }
  catch (e) { return fail(e instanceof SketchError ? e.message : e instanceof KilnFail ? e.diags.map((d) => fmtDiag(d)).join('\n') : `E K152 ${(e as Error).message.split('\n')[0]}`); }
  finally { if (!own) rmSync(dir, { recursive: true, force: true }); }
}

async function search(sk: Sketch, file: string, dir: string, o: FindOptions): Promise<FindResult> {
  const seed = o.seed ?? 1, maxEvals = o.evals ?? 400, rnd = mulberry32(seed * 2654435761);
  const n = sk.holes.length, sizes = sk.holes.map(size);
  const mid = sizes.map((s) => (s - 1) >> 1);
  // The script does not depend on the holes (they are knobs in the scene): written and loaded once.
  const first = expand(sk, mid, basename(file));
  const write = (g: Game) => { for (const [p, t] of Object.entries(g.files)) writeFileSync(join(dir, p), t); };
  write(first);
  // copy what the sketch's own scene uses (scripts, images) beside it, as files of the game
  for (const m of first.scene.matchAll(/^use\s+\.\/(\S+)$/gm)) {
    if (first.files[m[1]]) continue;
    const src = join(dirname(file), m[1]);
    first.files[m[1]] = readFileSync(src, 'utf8');
    writeFileSync(join(dir, m[1]), first.files[m[1]]);
  }
  // A scene error (a misspelt setting, an unknown component) is the sketch's whatever the holes
  // are: `check` once on the middle values says it before any search spends its budget on it.
  const chk = await command('check', { file: join(dir, first.main) });
  if (/^E K/m.test(chk.text)) {
    const note = chk.text.split('\n').filter((l) => /^E K/.test(l)).join('\n');
    return { ok: false, files: {}, rows: [], holes: [], evals: 0, solves: 0, note, text: `${note}\n(the game written from ${basename(file)}: fix the sketch's line for it and run find again)\nfail find\n` };
  }
  const extra = Object.fromEntries(Object.entries(first.files).filter(([p]) => !p.endsWith('.kiln') && !p.endsWith('.input')));
  const mods = await loadMods(first.scene, join(dir, first.main));
  // the keys a goal is sought with: those the rules read, and the arrows when something walks by ctrl
  const keys = [...new Set([...(sk.rules?.keys ?? []).map(keyAction), ...(/^\s+ctrl\b/m.test(first.scene) ? ['left', 'right', 'up', 'down'] : []), ...(/^\s+ctrl\b.*\bjump=[1-9]/m.test(first.scene) ? [] : [])])]
    .filter((k) => !['enter'].includes(k) && k !== keyAction(sk.rules?.pause ?? '') && k !== keyAction(sk.rules?.start ?? ''));
  let evals = 0, solves = 0;
  const cache = new Map<string, Score>();
  const score = async (pick: number[], cheap = true): Promise<Score> => {
    const key = pick.join(',') + (cheap ? '' : '!');
    const hit = cache.get(key);
    if (hit) return hit;
    let s: Score;
    try {
      const g = expand(sk, pick, basename(file));
      Object.assign(g.files, extra);
      if (!cheap) solves++;
      else evals++;
      const rows = await judge(g, sk.checks, dir, mods, { cheap, states: o.states, keys });
      s = { pass: rows.filter((r) => r.ok).length, far: rows.reduce((t, r) => t + (r.ok ? 0 : (r as Row & { far?: number }).far ?? 1), 0), rows, game: g };
    } catch (e) {
      if (/ran out of time/.test((e as Error).message)) throw e;
      s = { pass: -1, far: Infinity, rows: [], err: e instanceof SketchError ? e.message : (e as Error).message.split('\n')[0] };
    }
    cache.set(key, s);
    return s;
  };
  const cheapChecks = sk.checks.filter((c) => !c.solve).length;
  let cur = mid.slice(), best = await score(cur);
  // A game that does not load whatever the holes are is the sketch's to fix: said at once.
  if (best.pass === 0 && best.rows.length && best.rows.every((r) => /^E K/.test(r.why))) return report(sk, file, dir, cur, best, evals, solves, extra);
  // Coordinate sweeps: each hole in turn over a grid of its values, the others held; restarts from
  // seeded random points when a sweep finds nothing better.
  const grid = (s: number): number[] => { const k = Math.min(s, 9), out: number[] = []; for (let j = 0; j < k; j++) out.push(k === 1 ? 0 : Math.round((j * (s - 1)) / (k - 1))); return [...new Set(out)]; };
  const sweep = async (): Promise<boolean> => {
    let moved = false;
    for (let i = 0; i < n && best.pass < cheapChecks && evals < maxEvals; i++) {
      for (const v of grid(sizes[i])) {
        if (v === cur[i] || evals >= maxEvals) continue;
        const p = cur.slice(); p[i] = v;
        const s = await score(p);
        if (better(s, best)) { best = s; cur = p; moved = true; }
      }
    }
    return moved;
  };
  // A solve check is tried where every cheap check passes; if it fails there, the search goes on.
  let found: { pick: number[]; s: Score } | undefined;
  const tryFull = async (): Promise<boolean> => {
    if (best.pass < cheapChecks) return false;
    const s = await score(cur, false);
    if (s.pass === sk.checks.length) { found = { pick: cur.slice(), s }; return true; }
    if (!found || better(s, found.s)) found = { pick: cur.slice(), s };
    return false;
  };
  let restarts = 0, solveTries = 0, rounds = 0;
  const all = sizes.reduce((a, b) => a * b, 1);
  // ends on the evaluations, or when every pick has been seen (a small space is judged whole)
  while (evals < maxEvals && n > 0 && cache.size < all + 1 && rounds++ < maxEvals * 4) {
    if (best.pass === cheapChecks) {
      if (solveTries++ > 6 || (await tryFull())) break;
      // the cheap checks pass and a solve check does not: move on to another point
      cur = sizes.map((s) => Math.floor(rnd() * s)); best = await score(cur); restarts++;
      continue;
    }
    if (!(await sweep()) && best.pass < cheapChecks) { cur = sizes.map((s) => Math.floor(rnd() * s)); const s = await score(cur); if (better(s, best) || restarts % 2 === 0) best = s; else cur = best.game ? cur : cur; restarts++; }
  }
  if (n === 0) { await tryFull(); }
  else if (!found && best.pass === cheapChecks) await tryFull();
  let pick = found?.pick ?? cur, final = found?.s ?? best;
  // A pick that passes everything is moved to the middle of the stretch that passes along each
  // number hole (as `tune` does): the value least likely to break at the next change.
  if (final.pass === sk.checks.length && n > 0) {
    let moved = pick.slice();
    for (let i = 0; i < n; i++) {
      if (sk.holes[i].kind !== 'num' || sizes[i] < 3) continue;
      const ok = async (v: number) => { const p = moved.slice(); p[i] = v; return (await score(p)).pass === cheapChecks; };
      let lo = moved[i], hi = moved[i];
      for (let step = 1; lo - step >= 0 && evals < maxEvals + 200; step *= 2) { if (await ok(lo - step)) lo -= step; else break; }
      for (let step = 1; hi + step < sizes[i] && evals < maxEvals + 200; step *= 2) { if (await ok(hi + step)) hi += step; else break; }
      const m = (lo + hi) >> 1;
      if (m !== moved[i] && (await ok(m))) { moved = moved.slice(); moved[i] = m; }
    }
    if (moved.join() !== pick.join()) {
      const s = await score(moved, false);
      if (s.pass === sk.checks.length) { pick = moved; final = s; }
    }
  }
  return report(sk, file, dir, pick, final, evals, solves, extra);
}

async function report(sk: Sketch, file: string, dir: string, pick: number[], s: Score, evals: number, solves: number, extra: Record<string, string>): Promise<FindResult> {
  const holes = sk.holes.map((h, i) => ({ name: h.name, line: h.line, text: h.text, value: valueText(h, pick[i]) }));
  const out: string[] = [], src = basename(file);
  if (!s.game) {
    out.push(`E K153 ${src}: no value of the holes makes a game that loads: ${s.err ?? 'unknown'}`, 'fail find');
    return { ok: false, files: {}, rows: [], holes, evals, solves, note: s.err ?? '', text: out.join('\n') + '\n' };
  }
  const g = s.game, files: Record<string, string> = { ...g.files, ...extra };
  // the input a solve check found goes into its file; then every row is replayed as `test` replays it
  for (const r of s.rows) {
    const c = sk.checks.find((x) => x.name === r.name)!, found = (r as Row & { found?: string }).found;
    if (c.solve && found !== undefined) files[r.input!] = checkInput(c, found);
    const resolved = (r as Row & { text?: string }).text;
    if (!c.solve && resolved !== undefined) files[r.input!] = resolved;
  }
  for (const [p, t] of Object.entries(files)) writeFileSync(join(dir, p), t);
  const rows: Row[] = [];
  for (const r of s.rows) {
    if (!r.ok) { rows.push({ name: r.name, ok: false, why: r.why, input: r.input, tick: r.tick, hash: r.hash }); continue; }
    const t = await command('test', { file: join(dir, g.main), input: readFileSync(join(dir, r.input!), 'utf8'), inputFile: r.input });
    const m = /^ok tick=(\d+) hash=(\w+)/m.exec(t.text);
    rows.push(m ? { name: r.name, ok: true, why: '', input: r.input, tick: +m[1], hash: m[2] } : { name: r.name, ok: false, why: `replay: ${t.text.trim().split('\n').at(-1)}`, input: r.input, tick: 0, hash: '' });
  }
  const ok = rows.length > 0 && rows.every((r) => r.ok);
  const found = [`# found by kiln find from ${src}: ${evals} evaluations, ${solves} with solve`, '# hole LINE TEXT = VALUE', ...holes.map((h) => `hole ${src}:${h.line} ${h.text} = ${h.value}`),
    '# check NAME pass|FAIL tick=T hash=H input=FILE (node src/cli.ts test GAME --input FILE replays it)',
    ...rows.map((r) => `check ${r.name} ${r.ok ? 'pass' : 'FAIL'} tick=${r.tick} hash=${r.hash} input=${r.input}${r.ok ? '' : ` -- ${r.why}`}`)].join('\n') + '\n';
  files[`${sk.name}.found`] = found;
  writeFileSync(join(dir, `${sk.name}.found`), found);
  for (const h of holes) out.push(`hole ${src}:${h.line} ${h.text} = ${h.value}`);
  for (const r of rows) out.push(`${r.ok ? 'pass' : 'FAIL'} check ${r.name}${r.ok ? ` tick=${r.tick} hash=${r.hash}` : ` -- ${r.why}`}`);
  const passed = rows.filter((r) => r.ok).length;
  out.push(`${ok ? 'ok' : 'fail'} find checks=${passed}/${rows.length} holes=${holes.length} evals=${evals} solves=${solves} game=${g.main}`);
  return { ok, files, rows, holes, evals, solves, note: ok ? '' : rows.filter((r) => !r.ok).map((r) => `${r.name}: ${r.why}`).join('; '), text: out.join('\n') + '\n' };
}

/**
 * `kiln find --fix SCENE [--keep L,L] [--input FILE] [--write]`: make a game whose checks broke pass
 * again without touching a check or a kept line (src/parts/fix.ts). --write: in place.
 */
async function fixCommand(args: string[]): Promise<{ text: string; code: number }> {
  const file = args[0];
  let keep: number[] = [], inputFile: string | undefined, write = false;
  for (let i = 1; i < args.length; i++) {
    const k = args[i];
    if (k === '--write') write = true;
    else if (k === '--keep' && /^\d+(,\d+)*$/.test(args[i + 1] ?? '')) keep = args[++i].split(',').map(Number);
    else if (k === '--input' && args[i + 1]) inputFile = args[++i];
    else return { text: `E K002 find --fix takes --keep L,L, --input FILE and --write ('${k}')\n`, code: 2 };
  }
  let text: string;
  try { text = readFileSync(file, 'utf8'); } catch { return { text: `E K150 cannot read ${file}\n`, code: 2 }; }
  inputFile ??= file.replace(/\.kiln$/, '.input');
  let input = '';
  try { input = readFileSync(inputFile, 'utf8'); } catch { inputFile = undefined; }
  const r = await fix(text, { file: resolve(file), input, keep });
  if (r.ok && write) {
    if (r.scene !== text) writeFileSync(file, r.scene);
    if (r.input !== input) writeFileSync(inputFile ?? file.replace(/\.kiln$/, '.input'), r.input);
  }
  return { text: r.text + (r.ok && !write && r.changes.length ? '(--write puts it in place)\n' : ''), code: r.ok ? 0 : 1 };
}

/** `kiln find SKETCH [--out DIR] [--seed S] [--evals N]` as the CLI runs it; `kiln find --fix SCENE` repairs. */
export async function findCommand(args: string[]): Promise<{ text: string; code: number }> {
  if (args[0] === '--fix') return fixCommand(args.slice(1));
  if (args[1] === '--fix') return fixCommand([args[0], ...args.slice(2)]);
  const o: FindOptions = { file: args[0] };
  for (let i = 1; i < args.length; i++) {
    const k = args[i], v = args[++i] ?? '';
    if (k === '--out') o.out = v;
    else if ((k === '--seed' || k === '--evals' || k === '--states') && /^[1-9]\d*$/.test(v)) o[k.slice(2) as 'seed' | 'evals' | 'states'] = +v;
    else return { text: `E K002 find takes --out DIR, --seed S, --evals N and --states N ('${k}' ${v})\n`, code: 2 };
  }
  let text: string;
  try { text = readFileSync(o.file!, 'utf8'); } catch { return { text: `E K150 cannot read ${o.file}\n`, code: 2 }; }
  o.out ??= dirname(resolve(o.file!));
  const r = await find(text, o);
  return { text: r.text, code: r.ok ? 0 : r.files[Object.keys(r.files)[0]] ? 1 : 2 };
}
