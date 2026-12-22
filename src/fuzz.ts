// fuzz: one scene played many times with random keys (and the mouse) from a fixed seed, headless. It looks
// for what an agent's own tests do not press: a script that throws on a path nobody tried, an
// entity that leaves the level (through a wall, or falling for ever), a `never` line that some
// input breaks, and a game that is not the same twice from the same input (a script that keeps
// state in a variable). The same seed gives the same inputs, so any run can be had again
// (`case`). A random player does not try to win: goals (reach, gone, event) are not judged.
import { ONE, fmtFx } from './fx.ts';
import { lastTick, parseExpects } from './expect.ts';
import { freeLink } from './physics.ts';
import { run } from './run.ts';
import type { Mods } from './run.ts';
import { KilnFail, parseScene } from './scene.ts';
import { INPUTS, KEY_NAMES, tileRows } from './sim.ts';
import type { World } from './world.ts';

export interface FuzzOptions {
  file: string;
  mods?: Mods;
  /** the text of the scene's scripts: an action they name in quotes is pressed too */
  scripts?: string;
  runs?: number;
  seed?: number;
  /** ticks a run lasts (default: the last tick an expect names, or ten seconds) */
  ticks?: number;
  /** milliseconds before it stops starting new runs */
  budgetMs?: number;
  /** turns an error a run threw into its report line (commands.ts knows the game's folder) */
  explain?: (e: Error) => string;
}

/** What one kind of fault looked like, and in which runs. */
interface Found { line: string; runs: number[]; input?: string }

/** xorshift32, as World.rand; a run's stream is seeded from the fuzz seed and its number. */
export function stream(seed: number, n: number): () => number {
  let s = (Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(n + 1, 0x85ebca6b)) | 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return s >>> 0;
  };
}

/** The keys this scene reads, as the combinations a player could hold, and its buttons. */
export function keysOf(text: string, file: string, scripts = ''): { moves: string[][]; taps: string[]; players: number } {
  const w = parseScene(text, file).world;
  const ctrls = w.query('ctrl').map((id) => w.get(id, 'ctrl')!);
  // A car is driven as a rolled ball is: the arrows held one or two at a time.
  const drives = [...w.query('drive').map((id) => w.get(id, 'drive')!), ...w.query('car').map(() => ({ plane: 'xz' }))];
  const named = (k: string): boolean => new RegExp(`['"\`]${k}['"\`]`).test(scripts);
  const keyed = w.query('button').map((id) => w.get(id, 'button')!.key as string);
  const jumper = ctrls.some((c) => (c.jump as number) > 0), ground = ctrls.some((c) => c.plane === 'xz') || drives.some((d) => d.plane !== 'xy');
  const arrows = ctrls.length || drives.length || ['left', 'right', 'up', 'down'].some(named);
  const walk = !arrows ? [[]] : drives.length
    ? [[], ['right'], ['left'], ['down'], ['up'], ['up', 'right'], ['up', 'left'], ['down', 'right'], ['down', 'left']]
    : jumper && !ground ? [[], ['right'], ['left'], ['up'], ['up', 'right'], ['up', 'left']] : [[], ['right'], ['left'], ['down'], ['up']];
  const moves = walk.map((m) => [...m]);
  // a, b and enter: the 3D jump, a button's key, or a name a script uses.
  for (const k of ['a', 'b', 'enter']) {
    if ((k === 'a' && ground && jumper) || keyed.includes(k) || named(k)) moves.push(...walk.map((m) => [...m, k]));
  }
  // Other keys (p, escape, 1) and the mouse button a script names or a button answers to: pressed alone.
  for (const k of [...KEY_NAMES, 'mouse']) if (keyed.includes(k) || named(k)) moves.push([k]);
  const taps = w.query('button').map((id) => w.names[id]!);
  return { moves: moves.length > 1 ? moves : [], taps, players: w.players };
}

/** A box in the world's plane, and how large it is (fx). */
type Spot = [x: number, y: number, w: number, h: number];
/** What a run presses. `spots`: where the mouse goes, in a scene whose scripts read where it is. `often`: more buttons than ways to move, so they are pressed as often as there are more. */
export type Presses = ReturnType<typeof keysOf> & { spots?: Spot[]; often?: boolean };
const POINTER = /\bpointer\b/;
/** Does a script read where the mouse is? */
export const pointed = (scripts = ''): boolean => POINTER.test(scripts.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''));

/** The keys, and what of the scene the mouse can be put on: the things drawn on the screen once its scripts have set it up (after two ticks). */
export function pressesOf(text: string, o: FuzzOptions): Presses {
  const keys: Presses = keysOf(text, o.file, o.scripts);
  if (keys.taps.length > keys.moves.length) keys.often = true;
  if (!pointed(o.scripts)) return keys;
  // The mouse is pressed where it is put, not alone.
  keys.moves = keys.moves.filter((m) => !m.includes('mouse'));
  if (!keys.moves.some((m) => m.length)) keys.moves = [];
  let w: World | undefined;
  try { run(text, { file: o.file, mods: o.mods, ticks: 2, each: (x) => { w = x; } }); } catch { /* the runs say what it throws */ }
  if (!w) return keys;
  const all: Spot[] = [], eye = w.query('camera', 'pos')[0];
  for (const id of w.query('pos')) {
    const p = w.get(id, 'pos')!, b = w.get(id, 'box'), t = w.get(id, 'tiles'), x = p.x as number, y = p.y as number;
    if (w.has(id, 'pin') || w.has(id, 'camera')) continue;
    if (t) { const rows = tileRows(t); all.push([x, y, Math.max(...rows.map((l) => l.length)) * (t.size as number), rows.length * (t.size as number)]); }
    else if (b && w.has(id, 'sprite')) all.push([x, y, b.w as number, b.h as number]);
  }
  const c = eye === undefined ? undefined : w.get(eye, 'camera')!, p = eye === undefined ? undefined : w.get(eye, 'pos')!, b = eye === undefined ? undefined : w.get(eye, 'box');
  const mid = p && [(p.x as number) + ((b?.w as number) ?? 0) / 2, (p.y as number) + ((b?.h as number) ?? 0) / 2];
  const seen = c && mid && [mid[0] - (c.w as number) / 2, mid[1] - (c.h as number) / 2, mid[0] + (c.w as number) / 2, mid[1] + (c.h as number) / 2];
  for (const [x, y, sx, sy] of all) {
    const lo = [Math.max(x, seen?.[0] ?? x), Math.max(y, seen?.[1] ?? y)], hi = [Math.min(x + sx, seen?.[2] ?? x + sx), Math.min(y + sy, seen?.[3] ?? y + sy)];
    if (hi[0] > lo[0] && hi[1] > lo[1]) (keys.spots ??= []).push([Math.round(lo[0]), Math.round(lo[1]), Math.round(hi[0] - lo[0]), Math.round(hi[1] - lo[1])]);
  }
  if (w.physics) freeLink(w);
  return keys;
}

/** The input of run `n`: hold a random combination for 5 to 40 ticks, then another; now and then a tap, or the mouse pressed on something and, one time in four, drawn to another. */
export function inputFor(seed: number, n: number, keys: Presses, start: number, end: number): string {
  const r = stream(seed, n), out: string[] = [];
  const held = Array.from({ length: keys.players }, () => new Set<string>());
  const spots = keys.spots ?? [], ways = keys.moves.length + keys.taps.length, spot = (): string => { const [x, y, w, h] = spots[r() % spots.length]; return `${fmtFx(x + (r() % w))} ${fmtFx(y + (r() % h))}`; };
  for (let t = start; t < end; t += 5 + (r() % 36)) {
    if (spots.length && (!ways || r() % 4 !== 0)) {
      out.push(`${t} pointer ${spot()}`, `${t} mouse down`);
      if (r() % 4 === 0) { t += 2; out.push(`${t} pointer ${spot()}`); }
      t += 2;
      out.push(`${t} mouse up`);
      continue;
    }
    if (keys.taps.length && (!keys.moves.length || (keys.often ? r() % ways < keys.taps.length : r() % 8 === 0))) { out.push(`${t} ${keys.taps[r() % keys.taps.length]} tap`); continue; }
    held.forEach((h, p) => {
      const want = new Set(keys.moves[r() % keys.moves.length]), who = p ? `${p + 1}:` : '';
      for (const k of INPUTS) {
        if (h.has(k) && !want.has(k)) { h.delete(k); out.push(`${t} ${who}${k} up`); }
        else if (!h.has(k) && want.has(k)) { h.add(k); out.push(`${t} ${who}${k} down`); }
      }
    });
  }
  return out.join('\n') + (out.length ? '\n' : '');
}

/** The box around everything at the start, with a margin as large again: whatever moves past it has left the level. */
export function bounds(w: World): { lo: number[]; hi: number[] } | null {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const take = (p: number[], s: number[]): void => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i] + s[i]); } };
  for (const id of w.query('pos', 'box')) {
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
    take([p.x as number, p.y as number, p.z as number], [b.w as number, b.h as number, b.d as number]);
  }
  for (const id of w.query('tiles', 'pos')) {
    const t = w.get(id, 'tiles')!, p = w.get(id, 'pos')!, rows = tileRows(t), size = t.size as number;
    const across = Math.max(...rows.map((x) => x.length)) * size, along = rows.length * size;
    take([p.x as number, p.y as number, p.z as number], t.plane === 'xz' ? [across, t.depth as number, along] : [across, along, size]);
  }
  if (lo[0] === Infinity) return null;
  for (let i = 0; i < 3; i++) {
    const m = Math.max(hi[i] - lo[i], 8 * ONE);
    lo[i] -= m; hi[i] += m;
  }
  return { lo, hi };
}

/** How long a run lasts: what the caller asked, else the last tick an expect names, else ten seconds. */
function lasting(text: string, file: string, ticks?: number): { start: number; ticks: number } {
  const s = parseScene(text, file), start = s.world.tick;
  return { start, ticks: ticks ?? (lastTick(parseExpects(s.expects, s.world, file)) - start || 10 * s.world.hz) };
}

/** The input run `n` of a fuzz with these options pressed, to play it again. */
export function caseInput(text: string, o: FuzzOptions, n: number): { input: string; ticks: number } {
  const { start, ticks } = lasting(text, o.file, o.ticks);
  return { input: inputFor(o.seed ?? 1, n, pressesOf(text, o), start, start + ticks), ticks };
}

export interface FuzzResult {
  runs: number; asked: number; ticks: number; keys: ReturnType<typeof keysOf>;
  errors: Found[]; warnings: Found[]; slowestMs: number;
}

/** What some of the runs found, run by run, to be put together in the order of the runs (fuzzMerge). */
export interface FuzzRuns {
  done: { n: number; hash: string; ms: number; found: { error: boolean; key: string; line: string; input?: string }[] }[];
  /** run 1 played again after the others, when asked and run 1 was among these */
  again?: string;
}

/**
 * The runs numbered in `runs`, in that order, until the budget (counted from `began`, a Date.now())
 * is spent: run 1 is always played. With `again`, run 1 is played once more after the others: a
 * game that keeps something outside its scene (a variable in a script) plays differently the
 * second time. Runs share out over threads (worker.ts): each thread is given every Nth run.
 */
export function fuzzRuns(text: string, o: FuzzOptions, runs: number[], began = Date.now(), again = false): FuzzRuns {
  const s = parseScene(text, o.file), seed = o.seed ?? 1;
  const keys = pressesOf(text, o), { start, ticks } = lasting(text, o.file, o.ticks);
  const box = bounds(s.world), out: FuzzRuns = { done: [] };
  for (const n of runs) {
    if (o.budgetMs !== undefined && n > 1 && Date.now() - began > o.budgetMs) break;
    const input = inputFor(seed, n, keys, start, start + ticks), found: FuzzRuns['done'][number]['found'] = [];
    let left = '', hash = '';
    const each = !box ? undefined : (w: World): void => {
      if (left) return;
      for (const id of w.query('pos', 'vel')) {
        const p = w.get(id, 'pos')!, xyz = [p.x as number, p.y as number, p.z as number];
        if (xyz.every((v, i) => v >= box.lo[i] && v <= box.hi[i])) continue;
        left = w.names[id]!;
        found.push({ error: false, key: `left ${left}`, line: `W K160 ${left} left the level at tick ${w.tick} (pos ${xyz.slice(0, xyz[2] ? 3 : 2).map(fmtFx).join(',')}) (hint: a wall it went through, or a floor missing under a fall)` });
        return;
      }
    };
    const t0 = Date.now();
    try {
      const r = run(text, { input, file: o.file, mods: o.mods, ticks, each });
      hash = r.hash;
      for (const e of r.expects) {
        const forbidden = e.kind === 'never' || (e.kind === 'count' && ((e.val === 0 && (e.op === '==' || e.op === '<=')) || (e.val === 1 && e.op === '<')));
        if (forbidden && e.ok === false) found.push({ error: false, key: `expect ${e.line}`, line: `W K161 ${o.file}:${e.line} ${e.text} broken${e.note ? ` (first: ${e.note})` : ''}` });
      }
      if (r.world.physics) freeLink(r.world);
    } catch (e) {
      const line = e instanceof KilnFail ? e.message.split('\n')[0] : (o.explain ?? ((x: Error) => `E K125 the engine failed: ${x.message.split('\n')[0]}`))(e as Error);
      found.push({ error: true, key: line, line, input });
    }
    out.done.push({ n, hash, ms: Date.now() - t0, found });
  }
  if (again && out.done.some((d) => d.n === 1 && d.hash)) {
    try {
      const r = run(text, { input: inputFor(seed, 1, keys, start, start + ticks), file: o.file, mods: o.mods, ticks });
      if (r.world.physics) freeLink(r.world);
      out.again = r.hash;
    } catch { /* an error the second time was an error the first time too, or it is reported above */ }
  }
  return out;
}

/** The parts put together: the runs from 1 for as long as there is no gap (a thread that ran out of time leaves one), in their order. */
export function fuzzMerge(text: string, o: FuzzOptions, parts: FuzzRuns[]): FuzzResult {
  const asked = o.runs ?? 100, keys = keysOf(text, o.file, o.scripts), { ticks } = lasting(text, o.file, o.ticks);
  const byRun = new Map<number, FuzzRuns['done'][number]>();
  for (const p of parts) for (const d of p.done) byRun.set(d.n, d);
  const errors = new Map<string, Found>(), warnings = new Map<string, Found>();
  const note = (into: Map<string, Found>, key: string, line: string, n: number, input?: string): void => {
    const f = into.get(key);
    if (f) f.runs.push(n);
    else into.set(key, { line, runs: [n], input });
  };
  let done = 0, slowest = 0;
  for (let n = 1; n <= asked && byRun.has(n); n++) {
    const d = byRun.get(n)!;
    for (const f of d.found) note(f.error ? errors : warnings, f.key, f.line, n, f.input);
    slowest = Math.max(slowest, d.ms);
    done++;
  }
  const first = byRun.get(1)?.hash, again = parts.find((p) => p.again !== undefined)?.again;
  if (first && done > 1 && again !== undefined && again !== first) note(errors, 'twice', `E K162 run 1 played again gave another game (hash ${first}, then ${again}) (hint: a script keeps state in a variable; keep it in components)`, 1);
  return { runs: done, asked, ticks, keys, errors: [...errors.values()], warnings: [...warnings.values()], slowestMs: slowest };
}

/** fuzz in this thread: every run one after another, then run 1 again. */
export function fuzz(text: string, o: FuzzOptions): FuzzResult {
  const asked = o.runs ?? 100;
  return fuzzMerge(text, o, [fuzzRuns(text, o, Array.from({ length: asked }, (_, i) => i + 1), Date.now(), asked > 1)]);
}

/** "3, 17, 40 (3 of 100)": the runs a fault was seen in, the first few. */
export function which(runs: number[], of: number): string {
  return `run${runs.length > 1 ? 's' : ''} ${runs.slice(0, 5).join(',')}${runs.length > 5 ? ',...' : ''} (${runs.length} of ${of})`;
}
