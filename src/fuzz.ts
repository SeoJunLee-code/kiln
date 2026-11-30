// fuzz: one scene played many times with random keys from a fixed seed, headless. It looks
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
import { ACTIONS, tileRows } from './sim.ts';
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
function stream(seed: number, n: number): () => number {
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
  const drives = w.query('drive').map((id) => w.get(id, 'drive')!);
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
  const taps = w.query('button').map((id) => w.names[id]!);
  return { moves: moves.length > 1 ? moves : [], taps, players: w.players };
}

/** The input of run `n`: hold a random combination for 5 to 40 ticks, then another; now and then a tap. */
export function inputFor(seed: number, n: number, keys: ReturnType<typeof keysOf>, start: number, end: number): string {
  const r = stream(seed, n), out: string[] = [];
  const held = Array.from({ length: keys.players }, () => new Set<string>());
  for (let t = start; t < end; t += 5 + (r() % 36)) {
    if (keys.taps.length && (!keys.moves.length || r() % 8 === 0)) { out.push(`${t} ${keys.taps[r() % keys.taps.length]} tap`); continue; }
    held.forEach((h, p) => {
      const want = new Set(keys.moves[r() % keys.moves.length]), who = p ? `${p + 1}:` : '';
      for (const k of ACTIONS) {
        if (h.has(k) && !want.has(k)) { h.delete(k); out.push(`${t} ${who}${k} up`); }
        else if (!h.has(k) && want.has(k)) { h.add(k); out.push(`${t} ${who}${k} down`); }
      }
    });
  }
  return out.join('\n') + (out.length ? '\n' : '');
}

/** The box around everything at the start, with a margin as large again: whatever moves past it has left the level. */
function bounds(w: World): { lo: number[]; hi: number[] } | null {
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
  return { input: inputFor(o.seed ?? 1, n, keysOf(text, o.file, o.scripts), start, start + ticks), ticks };
}

export interface FuzzResult {
  runs: number; asked: number; ticks: number; keys: ReturnType<typeof keysOf>;
  errors: Found[]; warnings: Found[]; slowestMs: number;
}

export function fuzz(text: string, o: FuzzOptions): FuzzResult {
  const s = parseScene(text, o.file), seed = o.seed ?? 1, asked = o.runs ?? 100;
  const keys = keysOf(text, o.file, o.scripts), { start, ticks } = lasting(text, o.file, o.ticks);
  const box = bounds(s.world);
  const errors = new Map<string, Found>(), warnings = new Map<string, Found>();
  const note = (into: Map<string, Found>, key: string, line: string, n: number, input?: string): void => {
    const f = into.get(key);
    if (f) f.runs.push(n);
    else into.set(key, { line, runs: [n], input });
  };
  const began = Date.now();
  let done = 0, slowest = 0, first = '';
  for (let n = 1; n <= asked; n++) {
    if (o.budgetMs !== undefined && n > 1 && Date.now() - began > o.budgetMs) break;
    const input = inputFor(seed, n, keys, start, start + ticks);
    let left = '';
    const each = !box ? undefined : (w: World): void => {
      if (left) return;
      for (const id of w.query('pos', 'vel')) {
        const p = w.get(id, 'pos')!, xyz = [p.x as number, p.y as number, p.z as number];
        if (xyz.every((v, i) => v >= box.lo[i] && v <= box.hi[i])) continue;
        left = w.names[id]!;
        note(warnings, `left ${left}`, `W K160 ${left} left the level at tick ${w.tick} (pos ${xyz.slice(0, xyz[2] ? 3 : 2).map(fmtFx).join(',')}) (hint: a wall it went through, or a floor missing under a fall)`, n);
        return;
      }
    };
    const t0 = Date.now();
    try {
      const r = run(text, { input, file: o.file, mods: o.mods, ticks, each });
      if (n === 1) first = r.hash;
      for (const e of r.expects) {
        const forbidden = e.kind === 'never' || (e.kind === 'count' && ((e.val === 0 && (e.op === '==' || e.op === '<=')) || (e.val === 1 && e.op === '<')));
        if (forbidden && e.ok === false) note(warnings, `expect ${e.line}`, `W K161 ${o.file}:${e.line} ${e.text} broken${e.note ? ` (first: ${e.note})` : ''}`, n);
      }
      if (r.world.physics) freeLink(r.world);
    } catch (e) {
      const line = e instanceof KilnFail ? e.message.split('\n')[0] : (o.explain ?? ((x: Error) => `E K125 the engine failed: ${x.message.split('\n')[0]}`))(e as Error);
      note(errors, line, line, n, input);
    }
    slowest = Math.max(slowest, Date.now() - t0);
    done++;
  }
  // The first run again, after all the others: a game that keeps something outside its scene
  // (a variable in a script) plays differently the second time.
  if (first && done > 1) {
    try {
      const again = run(text, { input: inputFor(seed, 1, keys, start, start + ticks), file: o.file, mods: o.mods, ticks });
      if (again.world.physics) freeLink(again.world);
      if (again.hash !== first) note(errors, 'twice', `E K162 run 1 played again gave another game (hash ${first}, then ${again.hash}) (hint: a script keeps state in a variable; keep it in components)`, 1);
    } catch { /* an error the second time was an error the first time too, or it is reported above */ }
  }
  return { runs: done, asked, ticks, keys, errors: [...errors.values()], warnings: [...warnings.values()], slowestMs: slowest };
}

/** "3, 17, 40 (3 of 100)": the runs a fault was seen in, the first few. */
export function which(runs: number[], of: number): string {
  return `run${runs.length > 1 ? 's' : ''} ${runs.slice(0, 5).join(',')}${runs.length > 5 ? ',...' : ''} (${runs.length} of ${of})`;
}
