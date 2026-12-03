// Because a run is fully determined by scene + input, the engine can search the input
// space itself: over "which keys are held for the next few ticks", nearest-to-a-goal
// first, with identical states merged. A result is a proof that the level can be finished, as an
// input script that `kiln test` replays.
import { evalTick, gap, parseExpects } from './expect.ts';
import type { Expect } from './expect.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { freeLink, restoreLink, saveLink } from './physics.ts';
import type { SavedLink } from './physics.ts';
import { step, tileRows } from './sim.ts';
import { World, registry } from './world.ts';

/** Independent copy of a world. Script systems are shared, so scripts must keep their state in components. */
export function cloneWorld(w: World): World {
  const c = new World();
  c.tick = w.tick; c.hz = w.hz; c.players = w.players; c.gx = w.gx; c.gy = w.gy; c.gz = w.gz; c.seed = w.seed; c.physics = w.physics; c.origin = w.origin;
  c.names = [...w.names];
  c.ids = new Map(w.ids);
  for (const [name, m] of w.comps) {
    const n = new Map<number, Record<string, number | string>>();
    for (const [id, d] of m) n.set(id, { ...d });
    c.comps.set(name, n);
  }
  c.pressed = new Set(w.pressed);
  c.overlaps = new Set(w.overlaps);
  c.events = [...w.events];
  c.pre = w.pre;
  c.post = w.post;
  return c;
}

// `phys` is the physics backend's state at this node: null before physics has started,
// undefined when it is not held (no physics, or dropped from the cache).
interface Node { w: World; ex: Expect[]; parent: Node | null; keys: string[]; done: number; depth: number; f: number; seq: number; phys?: SavedLink | null }

/** How many bytes of physics snapshots a search keeps before it drops the oldest. */
const PHYSICS_CACHE = 256 * 1024 * 1024;

export interface SolveResult {
  ok: boolean;
  /** input script that satisfies the goals when ok; otherwise the input of the attempt that got furthest */
  input: string;
  tick: number;
  states: number;
  note: string;
  /** Physics scenes only: search steps that had to be simulated again because their snapshot had left the cache. */
  resimulated?: number;
}

const GOALS = ['reach', 'gone', 'event'];

/**
 * Search for an input script that satisfies every reach/gone/event expectation without
 * breaking a `never` or a `count NAME == 0 at N`. Other `at` and `count` expectations are not
 * searched for (they are checked by `test`).
 *   stepTicks  how long each key choice is held (smaller = finer control, larger search)
 *   maxStates  give up after this many distinct states
 *   budgetMs   give up after this long; the furthest attempt is reported as with maxStates
 *   physicsCache  bytes of physics snapshots to keep (physics scenes only)
 *   scripts  the text of the scene's `use` files: an action they name ('a', 'b') is tried too
 */
export interface SolveOptions { file?: string; mods?: Mods; stepTicks?: number; maxStates?: number; physicsCache?: number; scripts?: string; budgetMs?: number }
export function solve(sceneText: string, opts: SolveOptions = {}): SolveResult {
  // A body the keys push has inertia: it cannot change its course every few ticks, and a search
  // that tries to makes a great many states that differ by nothing a player could do. So such a
  // scene is searched with long holds first, and with shorter ones only if that finds nothing.
  // One who walks a 3D floor is in the same place: five ways to go (ten with a jump) on three
  // axes, and at five ticks a hold a flight of stairs is past any number of states.
  const COARSER = ', --step N for coarser moves';
  const first = parseScene(sceneText, opts.file).world, rolled = first.query('drive').length > 0;
  if (!rolled && !first.query('ctrl').some((id) => first.get(id, 'ctrl')!.plane === 'xz')) return search(sceneText, opts);
  if (opts.stepTicks) {
    // A hold the caller chose is the only one tried. The line that sends others to --step must not send this one there again.
    const r = search(sceneText, opts);
    return r.ok ? r : { ...r, note: r.note.replace(COARSER, `; without --step ${rolled ? 'a rolled ball' : 'a 3D walker'} is tried with holds of 20, 10 and 5 ticks`) };
  }
  const holds = [20, 10, 5], share = [0.25, 0.25, 0.5];
  let last: SolveResult | null = null, states = 0;
  for (let i = 0; i < holds.length; i++) {
    const r = search(sceneText, { ...opts, stepTicks: holds[i], budgetMs: opts.budgetMs && opts.budgetMs * share[i] });
    states += r.states;
    if (r.ok) return { ...r, states };
    // Nothing to look for, or an end that is not a matter of how the keys are held.
    if (!r.input && !r.states) return r;
    last = r;
  }
  return { ...last!, states, note: last!.note.replace(COARSER, '').replace(/gave up after \d+ s \(\d+ states;/, `gave up after ${Math.round((opts.budgetMs ?? 0) / 1000)} s (${states} states, holding keys for 20, 10 and 5 ticks;`) };
}

function search(sceneText: string, opts: SolveOptions): SolveResult {
  const { world, expects: raw } = parseScene(sceneText, opts.file);
  if (opts.mods) { world.pre = opts.mods.pre; world.post = opts.mods.post; }
  const parsed = parseExpects(raw, world, opts.file);
  const expects = parsed.filter((e) => e.kind !== 'at' && e.kind !== 'count');
  // `count NAME == 0 at N` says an event must not happen up to tick N. The search treats it like
  // `never`: a run that emits NAME by then is dropped.
  const forbidden = parsed.filter((e) => e.kind === 'count' && ((e.val === 0 && (e.op === '==' || e.op === '<=')) || (e.val === 1 && e.op === '<')));
  const goals = expects.filter((e) => GOALS.includes(e.kind)).length;
  const stepTicks = opts.stepTicks ?? 5, maxStates = opts.maxStates ?? 200000;
  const fail = (note: string, tick = 0, states = 0): SolveResult => ({ ok: false, input: '', tick, states, note });
  if (!goals) return fail('nothing to solve: the scene has no reach, gone or event expectation');
  const limit = Math.max(...expects.filter((e) => GOALS.includes(e.kind)).map((e) => e.by));

  // Key choices: jumping controllers need up combined with a direction; 4-way ones do not.
  const ctrls = world.query('ctrl').map((id) => world.get(id, 'ctrl')!);
  const jumper = ctrls.some((c) => (c.jump as number) > 0), ground = ctrls.some((c) => c.plane === 'xz') || world.query('drive').some((id) => world.get(id, 'drive')!.plane !== 'xy');
  // A body the keys push is steered on the diagonals too: it has no other way round a corner at speed.
  const walk = world.query('drive').length ? [[], ['right'], ['left'], ['down'], ['up'], ['up', 'right'], ['up', 'left'], ['down', 'right'], ['down', 'left']] : [[], ['right'], ['left'], ['down'], ['up']];
  const choices = ground
    ? (jumper ? [...walk, ...walk.map((k) => ['a', ...k])] : walk)
    : jumper ? [[], ['right'], ['left'], ['up'], ['up', 'right'], ['up', 'left']] : walk;
  // `a` and `b` do nothing to the engine's own movement (except the 3D jump above), so they are
  // tried only when something reads them: a script that names one, or a button with that key.
  const keyed = world.query('button').map((id) => world.get(id, 'button')!.key);
  const extra = ['a', 'b', 'enter'].filter((k) => !(ground && jumper && k === 'a') && (keyed.includes(k) || new RegExp(`['"\`]${k}['"\`]`).test(opts.scripts ?? '')));
  const moves = [...choices];
  for (const k of extra) choices.push(...moves.map((m) => [...m, k]));

  const count = (ex: Expect[]): number => ex.filter((e) => GOALS.includes(e.kind) && e.ok).length;
  // Two states count as the same when every non-static entity matches to 1/64 of a unit.
  // Exact positions differ by rounding dust depending on the tick phase, which would make
  // almost every state unique. The merge is therefore approximate, and that is safe:
  // an answer is only reported after it has been replayed exactly.
  const fxFields = new Map<string, Set<string>>();
  for (const def of registry.values()) fxFields.set(def.name, new Set(def.fields.filter((f) => f.type === 'fx').map((f) => f.name)));
  // A wall that is as the scene wrote it says nothing about a state, and there are many of them.
  // One that moves, or that a script changes or takes away, does.
  const walls0 = world.query('solid').filter((id) => !world.has(id, 'push') && !world.has(id, 'vel') && !world.has(id, 'tiles'));
  const asWritten = (w: World, id: number): boolean => {
    for (const [comp, m] of w.comps) {
      const d = m.get(id), was = world.comps.get(comp)?.get(id);
      if (!d !== !was) return false;
      for (const f in d) if (d[f] !== was![f]) return false;
    }
    return true;
  };
  const still = new Set(walls0);
  const key = (n: Node): string => {
    let s = n.ex.map((e) => (e.ok === undefined ? '?' : +e.ok)).join('');
    if (n.w.gx !== world.gx || n.w.gy !== world.gy || n.w.gz !== world.gz) s += `g${n.w.gx},${n.w.gy},${n.w.gz}`;
    for (const id of walls0) if (n.w.names[id] == null) s += `-${id}`;
    // Held or not is the same world, but only one of the two can press a button's key next.
    for (const k of keyed) if (n.w.pressed.has(k as string)) s += `^${k}`;
    n.w.names.forEach((name, id) => {
      // Maps never change.
      if (name == null || n.w.has(id, 'tiles') || (still.has(id) && asWritten(n.w, id))) return;
      s += `|${name}`;
      for (const [comp, m] of n.w.comps) {
        const d = m.get(id);
        if (!d) continue;
        const fx = fxFields.get(comp);
        for (const f in d) s += `,${fx?.has(f) ? (d[f] as number) >> 10 : d[f]}`;
      }
    });
    return s;
  };

  // Distance still to cover for the nearest open goal, in fixed-point units.
  const nearest = (w: World, ids: number[], others: number[]): number => {
    let m = Infinity;
    for (const i of ids) for (const o of others) {
      const g = i === o ? null : gap(w, i, o);
      if (g !== null) m = Math.min(m, Math.max(g, 0));
    }
    return m;
  };
  // Distance along the way round the walls. A straight line points through walls, and through a
  // door that is still closed. The grid lies on the plane the steered things walk on: x and y,
  // or x and z for a 3D scene (a floor plan). With tile maps it takes the first map's cell size
  // and covers every map that sits on it (rooms side by side); walls are their solid tiles plus
  // every solid thing that cannot move. A scene with no map gets a grid of half units over
  // everything that has a place (in 2D of whole units or more when the scene is too wide for
  // that). Gravity is not looked at in 2D: a way through the air counts, so for
  // a jumping game this is still closer to the truth than the straight line, no more. The field
  // for a cell is found once per set of walls (a removed door changes the set).
  const V = ground ? 'z' : 'y', VS = ground ? 'd' : 'h';
  const maps = world.query('tiles', 'pos').filter((id) => world.get(id, 'tiles')!.plane === (ground ? 'xz' : 'xy'));
  // In 3D a solid is a wall only where it stands in a body's way: the floor under the feet is
  // not one, nor a ledge a body steps up. One who jumps is stopped only by what is as tall as it.
  const steered = [...world.query('ctrl', 'pos', 'box'), ...world.query('drive', 'pos', 'box')];
  const span = !ground || !steered.length ? null : (() => {
    let top = -Infinity, feet = Infinity;
    for (const id of steered) {
      const p = world.get(id, 'pos')!, b = world.get(id, 'box')!, up = (world.get(id, 'body')?.step as number | undefined) ?? 0;
      const lo = p.y as number, hi = lo + (b.h as number);
      // y grows the way gravity pulls; with gravity the other way the feet are at the small end.
      if (world.gy >= 0) { top = Math.max(top, lo); feet = Math.min(feet, jumper ? lo + 1 : hi - up); }
      else { top = Math.max(top, jumper ? hi - 1 : lo + up); feet = Math.min(feet, hi); }
    }
    return { lo: top, hi: feet };
  })();
  // A ball the keys push meets a turned solid as the ramp it is; the grid cannot tell where that lets it through.
  const rolled = world.query('drive').length > 0;
  // How far up one of the steered gets from where it stands: the top of its jump (a tick's worth
  // short of the sum, as the engine steps it), or the ledge it walks up. 0 when heights are not looked at.
  // `leap`: how far it gets across on the way up to that top, which is as far as a gap may be wide.
  let rise = 0, leap = 0;
  if (span && !rolled && world.gy > 0 && !maps.length) for (const id of steered) {
    const c = world.get(id, 'ctrl'), jump = (c?.jump as number | undefined) ?? 0, up = (world.get(id, 'body')?.step as number | undefined) ?? 0;
    if (!world.has(id, 'body')) continue;
    rise = Math.max(rise, up, 1, Math.floor((jump * jump) / (2 * world.gy) - jump / (2 * world.hz)));
    leap = Math.max(leap, Math.floor((((c?.speed as number | undefined) ?? 0) * jump) / world.gy));
  }
  const laid = (() => {
    if (!maps.length) {
      // In 2D only where something is steered past walls that stay put; a scene of menus has neither.
      if (!ground && (!steered.length || !walls0.length)) return null;
      const all = world.query('pos', 'box');
      if (!all.length) return null;
      let size = 32768;
      let x0 = Infinity, v0 = Infinity, x1 = -Infinity, v1 = -Infinity;
      for (const id of all) {
        const p = world.get(id, 'pos')!, b = world.get(id, 'box')!;
        x0 = Math.min(x0, p.x as number); x1 = Math.max(x1, (p.x as number) + (b.w as number));
        v0 = Math.min(v0, p[V] as number); v1 = Math.max(v1, (p[V] as number) + (b[VS] as number));
      }
      // Room to jump above the highest thing and to step past the outermost.
      if (!ground) { x0 -= 4 * 65536; v0 -= 4 * 65536; x1 += 4 * 65536; v1 += 4 * 65536; }
      while (!ground && size < 1 << 19 && Math.ceil((x1 - x0) / size + 1) * Math.ceil((v1 - v0) / size + 1) > 1 << 18) size *= 2;
      x0 = Math.floor(x0 / size) * size; v0 = Math.floor(v0 / size) * size;
      const w = Math.ceil((x1 - x0) / size), h = Math.ceil((v1 - v0) / size);
      if (w < 1 || h < 1 || w * h > 1 << 18) return null;
      return { x: x0, y: v0, size, walls: new Uint8Array(w * h), w, h, exact: false };
    }
    const size = world.get(maps[0], 'tiles')!.size as number, p0 = world.get(maps[0], 'pos')!;
    const on = maps.map((id) => {
      const tl = world.get(id, 'tiles')!, p = world.get(id, 'pos')!;
      return { c: ((p.x as number) - (p0.x as number)) / size, r: ((p[V] as number) - (p0[V] as number)) / size, rows: tileRows(tl), solid: tl.solid as string, fits: tl.size === size };
    }).filter((m) => m.fits && Number.isInteger(m.c) && Number.isInteger(m.r));
    const c0 = Math.min(...on.map((m) => m.c)), r0 = Math.min(...on.map((m) => m.r));
    const w = Math.max(...on.map((m) => m.c + Math.max(...m.rows.map((r) => r.length)))) - c0;
    const h = Math.max(...on.map((m) => m.r + m.rows.length)) - r0;
    // Rooms far apart would make a field too large to be worth it.
    if (w * h > 1 << 18) return null;
    const walls = new Uint8Array(w * h);
    for (const m of on) m.rows.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (m.solid.includes(row[c])) walls[(m.r - r0 + r) * w + m.c - c0 + c] = 1; });
    return { x: (p0.x as number) + c0 * size, y: (p0[V] as number) + r0 * size, size, walls, w, h, exact: true };
  })();
  // Under gravity a way has to have ground under it: where no solid that stays put lies below
  // the feet there is nothing to walk on, and the shortest way round a wall is often off the edge.
  const grid = (() => {
    if (!laid || rise || !span || !world.gy || !steered.some((id) => world.has(id, 'body') || world.has(id, 'drive'))) return laid;
    const floors = world.query('solid', 'pos', 'box').filter((id) => {
      if (world.has(id, 'push') || world.has(id, 'vel') || world.has(id, 'tiles')) return false;
      const y = world.get(id, 'pos')!.y as number, h = world.get(id, 'box')!.h as number;
      // A ball goes where its ramps take it, up or down: for it whatever is not a wall is ground.
      if (rolled) return world.has(id, 'rot') || world.has(id, 'quat') || !(y < span.hi && y + h > span.lo);
      return world.gy > 0 ? y >= span.hi : y + h <= span.lo;
    });
    if (!floors.length) return laid;
    const ground = new Uint8Array(laid.w * laid.h);
    for (const id of floors) {
      const p = world.get(id, 'pos')!, b = world.get(id, 'box')!, half = laid.size >> 1;
      const c0 = Math.max(0, Math.ceil(((p.x as number) - laid.x - half) / laid.size)), c1 = Math.min(laid.w - 1, Math.floor(((p.x as number) + (b.w as number) - laid.x - half) / laid.size));
      const r0 = Math.max(0, Math.ceil(((p[V] as number) - laid.y - half) / laid.size)), r1 = Math.min(laid.h - 1, Math.floor(((p[V] as number) + (b[VS] as number) - laid.y - half) / laid.size));
      for (let r = r0; r <= r1; r++) ground.fill(1, r * laid.w + c0, r * laid.w + c1 + 1);
    }
    for (let c = 0; c < ground.length; c++) if (!ground[c]) laid.walls[c] = 1;
    return laid;
  })();
  const fields = new Map<string, Int32Array | null>();
  // With heights: the height of each cell of a field, kept with it, and what can be shoved to
  // where it makes a step (a crate, rigid or pushed, no taller than a jump).
  const tops = new Map<string, Float64Array>();
  const stones = (w: World): number[] => (rise ? w.query('pos', 'box').filter((id) => (w.has(id, 'rigid') || w.has(id, 'push')) && !steered.includes(id) && (w.get(id, 'box')!.h as number) <= rise) : []);
  const stoneSig = (w: World, ids: number[]): string => ids.map((id) => { const p = w.get(id, 'pos')!; return `${cellOf(w, id)}:${(p.y as number) >> 14}`; }).join(',');
  // A ball the keys push keeps going. Where it is says little about where it can still get to:
  // one that rolls at an edge faster than it can brake is as good as over it, many key choices
  // before it falls, and with short holds a search that cannot see that tries every way of
  // falling first. So such a ball is looked up where it would come to rest with the keys held
  // against it. How hard the keys brake is asked of the scene once: a copy is pushed for a few ticks.
  const BRAKE_TICKS = 10;
  const brake = !rolled || !grid ? 0 : (() => {
    const w = cloneWorld(world);
    let most = 0;
    try {
      w.pressed = new Set(['right']);
      for (let i = 0; i < BRAKE_TICKS; i++) step(w);
      for (const id of w.query('drive', 'vel')) most = Math.max(most, Math.abs(w.get(id, 'vel')!.x as number));
      if (world.physics) freeLink(w);
    } catch { return 0; }
    // Speed gained in a second of pushing.
    return Math.floor((most * world.hz) / BRAKE_TICKS);
  })();
  const rest = (v: number): number => Math.trunc((v * Math.abs(v)) / (2 * brake));
  const cellOf = (w: World, id: number, coast = false): number => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    if (!grid || !p || !b) return -1;
    const v = coast && brake ? w.get(id, 'vel') : undefined;
    const px = (p.x as number) + (v ? rest(v.x as number) : 0), pv = (p[V] as number) + (v ? rest(v[V] as number) : 0);
    const cx = Math.floor((px + ((b.w as number) >> 1) - grid.x) / grid.size), cy = Math.floor((pv + ((b[VS] as number) >> 1) - grid.y) / grid.size);
    // In 2D with no map nothing bounds the level: one who is past the grid is at its edge.
    if (!ground && !grid.exact) return Math.max(0, Math.min(grid.h - 1, cy)) * grid.w + Math.max(0, Math.min(grid.w - 1, cx));
    return cx < 0 || cy < 0 || cx >= grid.w || cy >= grid.h ? -1 : cy * grid.w + cx;
  };
  /** Mark the cells a solid fills: the one under its middle, and each it covers half of (a quarter on the finer grid of a scene with no map). */
  const cover = (w: World, id: number, into: Uint8Array): void => {
    if (!grid) return;
    const mid = cellOf(w, id);
    if (mid >= 0) into[mid] = 1;
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, part = grid.size >> (grid.exact ? 1 : 2);
    const ax = (p.x as number) - grid.x, av = (p[V] as number) - grid.y, bw = b.w as number, bv = b[VS] as number;
    const c0 = Math.max(0, Math.floor(ax / grid.size)), c1 = Math.min(grid.w - 1, Math.floor((ax + bw - 1) / grid.size));
    const r0 = Math.max(0, Math.floor(av / grid.size)), r1 = Math.min(grid.h - 1, Math.floor((av + bv - 1) / grid.size));
    for (let r = r0; r <= r1; r++) {
      if (Math.min(av + bv, (r + 1) * grid.size) - Math.max(av, r * grid.size) < Math.min(part, bv)) continue;
      for (let c = c0; c <= c1; c++) if (Math.min(ax + bw, (c + 1) * grid.size) - Math.max(ax, c * grid.size) >= Math.min(part, bw)) into[r * grid.w + c] = 1;
    }
  };
  const fixed = (w: World): number[] => w.query('solid', 'pos', 'box').filter((id) => {
    if (w.has(id, 'push') || w.has(id, 'vel') || w.has(id, 'tiles')) return false;
    // With heights every solid that stays put is ground at the height of its top.
    if (!span || rise) return true;
    if (rolled && (w.has(id, 'rot') || w.has(id, 'quat'))) return false;
    const y = w.get(id, 'pos')!.y as number;
    return y < span.hi && y + (w.get(id, 'box')!.h as number) > span.lo;
  });
  /** Steps from every cell to the cell of `to`; null when `to` is walled in or off the map. */
  const field = (w: World, to: number, walls: number[], sig: string): Int32Array | null => {
    const start = cellOf(w, to);
    if (!grid || start < 0) return null;
    const k = `${sig}|${start}`;
    const had = fields.get(k);
    if (had !== undefined) return had;
    let out: Int32Array | null = null;
    if (rise) {
      // A 3D level where things are jumped onto: each cell has the height of the highest solid under
      // its middle, and a step leads from a cell to the next only where that is no more than `rise`
      // up (down is always a way). A cell with nothing under it is no place to stand, but a jump
      // crosses as many of them as `leap` covers, and whatever else lies lower than both its ends.
      const top = new Float64Array(grid.w * grid.h).fill(Infinity), half = grid.size >> 1;
      const lay = (x0: number, x1: number, z0: number, z1: number, y: number): void => {
        const c0 = Math.max(0, Math.ceil((x0 - grid.x - half) / grid.size)), c1 = Math.min(grid.w - 1, Math.floor((x1 - grid.x - half) / grid.size));
        const r0 = Math.max(0, Math.ceil((z0 - grid.y - half) / grid.size)), r1 = Math.min(grid.h - 1, Math.floor((z1 - grid.y - half) / grid.size));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (y < top[r * grid.w + c]) top[r * grid.w + c] = y;
      };
      for (const id of walls) {
        if (id === to) continue;
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
        lay(p.x as number, (p.x as number) + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
      }
      // A platform that paces across is ground, some of the time, all along where it goes.
      for (const id of w.query('solid', 'pace', 'pos', 'box')) {
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, c = w.get(id, 'pace')!, lo = c.min as number, hi = c.max as number;
        if (c.axis === 'x') lay(lo, hi + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
        else if (c.axis === 'z') lay(p.x as number, (p.x as number) + (b.w as number), lo, hi + (b.d as number), p.y as number);
      }
      // A crate is ground where it lies now: it can be stood on, and jumped on from.
      for (const id of stones(w)) {
        if (id === to) continue;
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
        lay(p.x as number, (p.x as number) + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
      }
      tops.set(k, top);
      // What hangs over nothing is got to from the height it is at.
      if (top[start] === Infinity) top[start] = (w.get(to, 'pos')!.y as number) + (w.get(to, 'box')!.h as number);
      out = new Int32Array(grid.w * grid.h).fill(-1);
      out[start] = 0;
      // Steps of several cells: the cells are taken in the order of their distance, a list for each.
      const far = Math.max(1, Math.floor(leap / grid.size)), rings: number[][] = [[start]];
      for (let d = 0; d < rings.length; d++) for (const c of rings[d] ?? []) {
        if (out[c] !== d) continue;
        const cx = c % grid.w, cy = (c - cx) / grid.w;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let n = 1; n <= far; n++) {
          const x = cx + n * dx, y = cy + n * dy, nb = y * grid.w + x;
          if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) break;
          if (top[nb] !== Infinity && top[nb] - top[c] <= rise && (out[nb] < 0 || out[nb] > d + n)) { out[nb] = d + n; (rings[d + n] ??= []).push(nb); }
          // What stands more than a jump higher than here is a wall across any jump to here.
          if (top[nb] < top[c] - rise) break;
        }
      }
      fields.set(k, out);
      return out;
    }
    const blocked = grid.walls.slice();
    for (const id of walls) if (id !== to) cover(w, id, blocked);
    // What stands on a wall's cell without being one (a gem on a ledge) is still a place to get to.
    if (!grid.exact) blocked[start] = 0;
    if (!blocked[start]) {
      out = new Int32Array(grid.w * grid.h).fill(-1);
      out[start] = 0;
      const queue = [start];
      for (let i = 0; i < queue.length; i++) {
        const c = queue[i], cx = c % grid.w;
        for (const nb of [cx > 0 ? c - 1 : -1, cx < grid.w - 1 ? c + 1 : -1, c - grid.w, c + grid.w]) {
          if (nb < 0 || nb >= blocked.length || blocked[nb] || out[nb] >= 0) continue;
          out[nb] = out[c] + 1;
          queue.push(nb);
        }
      }
    }
    fields.set(k, out);
    return out;
  };

  // What the scene's own lines say takes a wall away: a trigger whose action despawns something,
  // itself or through the events it sets off (`when`, a tally's `then`). The search reads them
  // so that a shut door pulls toward its key instead of toward the door.
  const heard = new Map<string, string[]>();
  const hears = (event: string, action: string): void => { if (event) heard.set(event, [...(heard.get(event) ?? []), action]); };
  for (const id of world.query('when')) { const c = world.get(id, 'when')!; hears(c.event as string, c.action as string); }
  for (const id of world.query('tally')) { const c = world.get(id, 'tally')!; if (c.then) hears(c.event as string, `emit:${c.then}`); }
  const removes = (event: string, action: string): string[] => {
    const refs: string[] = [], done = new Set<string>();
    const hear = (ev: string): void => {
      if (!ev || done.has(ev)) return;
      done.add(ev);
      for (const a of heard.get(ev) ?? []) act(a);
    };
    const act = (a: string): void => {
      for (const part of a.split('+')) {
        if (part.startsWith('despawn:')) refs.push(part.slice(8));
        else if (part.startsWith('emit:')) hear(part.slice(5));
      }
    };
    act(action);
    hear(event);
    return refs;
  };
  // `who` has to come to the opener: its trigger's target, or (null) whoever is steered.
  interface Opener { id: number; refs: string[]; who: string | null }
  const openers: Opener[] = world.query('trigger', 'pos', 'box')
    .map((id) => { const t = world.get(id, 'trigger')!; return { id, refs: removes(t.event as string, t.action as string), who: t.target as string }; })
    .filter((o) => o.refs.length);
  // What opens from anywhere: a timer that is running, a button whose key the search presses.
  // Nothing has to be walked to, so the goal pulls along the way that will be there.
  const free: string[] = [];
  for (const id of world.query('timer')) { const t = world.get(id, 'timer')!; if (t.on) free.push(...removes(t.event as string, t.action as string)); }
  for (const id of world.query('button')) { const b = world.get(id, 'button')!; if (choices.some((c) => c.includes(b.key as string))) free.push(...removes(b.event as string, b.action as string)); }

  // A script says nothing the search can read, so it is asked: once, before the search, a copy
  // of the scene has the steered entity put on each thing it could touch, and the walls that
  // are gone a few ticks later are what that thing opens. When walls go only after several
  // things were touched (every gem), each of those the walls need is a key to them. This is
  // a guess about the level, like the rest of the distance: it orders the search, no more.
  const PROBE_TICKS = 3, PROBE_MOST = 48;
  const probe = (): void => {
    const hero = steered[0];
    const cands = world.query('pos', 'box').filter((id) => !steered.includes(id) && !world.has(id, 'tiles') && !world.has(id, 'solid')).slice(0, PROBE_MOST);
    if (hero === undefined || !cands.length) return;
    const visit = (w: World, c: number): void => {
      const p = w.get(hero, 'pos'), b = w.get(hero, 'box'), cp = w.get(c, 'pos'), cb = w.get(c, 'box');
      if (!p || !b || !cp || !cb) return;
      p.x = (cp.x as number) + (((cb.w as number) - (b.w as number)) >> 1);
      p.y = (cp.y as number) + (((cb.h as number) - (b.h as number)) >> 1);
      if (ground) p.z = (cp.z as number) + (((cb.d as number) - (b.d as number)) >> 1);
      w.pressed = new Set();
      for (let i = 0; i < PROBE_TICKS; i++) step(w);
    };
    /** The walls gone after the steered entity went to each of `seq` in turn (or stood still as long). */
    const tour = (seq: number[], still = false): { gone: Set<number>; w: World; at: Map<number, number> } => {
      const w = cloneWorld(world), gone = new Set<number>(), at = new Map<number, number>();
      // On a round of several the others' triggers are left out: a guard met on the way would end it.
      if (seq.length > 1 && !still) for (const id of w.query('trigger')) if (!seq.includes(id)) w.drop(id, 'trigger');
      seq.forEach((c, n) => {
        if (still) { w.pressed = new Set(); for (let i = 0; i < PROBE_TICKS; i++) step(w); } else if (w.names[c] != null) visit(w, c);
        for (const id of walls0) if (w.names[id] == null && !gone.has(id)) { gone.add(id); at.set(id, n); }
      });
      if (world.physics) freeLink(w);
      return { gone, w, at };
    };
    const add = (c: number, door: number): void => {
      const ref = world.names[door]!;
      let op = openers.find((o) => o.id === c);
      if (!op) openers.push(op = { id: c, refs: [], who: null });
      if (!op.refs.includes(ref)) op.refs.push(ref);
    };
    const idle = tour(cands, true).gone, known = new Set<number>(), taken: number[] = [];
    for (const c of cands) {
      const t = tour([c]);
      if (t.w.names[c] == null) taken.push(c);
      for (const d of t.gone) if (!idle.has(d)) { known.add(d); add(c, d); }
    }
    // A backend that keeps its own bodies does not see an entity moved under it, so only the first visit of a copy is trusted there.
    if (world.physics || taken.length < 2) return;
    const all = tour(taken);
    for (const [door, n] of all.at) {
      if (idle.has(door) || known.has(door)) continue;
      let need = taken.slice(0, n + 1);
      for (const c of [...need]) {
        const rest = need.filter((x) => x !== c);
        if (tour(rest).gone.has(door)) need = rest;
      }
      for (const c of need) add(c, door);
    }
  };
  if (grid && walls0.length && (world.pre.length || world.post.length)) {
    // A script that cannot bear being asked this way leaves the search as it was.
    const before = openers.length;
    try { probe(); } catch { openers.length = before; }
  }

  // A goal with no way to it yet still pulls, but less than any goal that can be walked to. One
  // whose way a trigger would open pulls toward that trigger, between the two.
  const NO_WAY = 2 ** 27, OPENS = 2 ** 26, LEVEL = 2 ** 24, KEY = 2 ** 22, STEP = 2 ** 25;
  /**
   * A ledge too high to jump to, and a crate that would make a step of it: how far the crate is
   * from the nearest cell where it would (beside a cell the way goes on from, and no more than a
   * jump under it once the crate is there), with how far `who` are from where they could shove it
   * that way (behind it, going round it when they are on the wrong side), as the lesser part.
   * Infinity when no crate would do.
   */
  const stepped = (w: World, f: Int32Array, top: Float64Array, who: number[]): number => {
    let best = Infinity;
    for (const s of stones(w)) {
      const h = w.get(s, 'box')!.h as number, at = cellOf(w, s);
      if (at < 0) continue;
      const sx = at % grid!.w, sy = (at - sx) / grid!.w;
      let near = Infinity, tx = 0, ty = 0;
      for (let c = 0; c < f.length; c++) {
        if (f[c] < 0) continue;
        const cx = c % grid!.w, cy = (c - cx) / grid!.w;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = cx + dx, y = cy + dy, nb = y * grid!.w + x;
          if (x < 0 || y < 0 || x >= grid!.w || y >= grid!.h || f[nb] >= 0 || top[nb] === Infinity) continue;
          if (top[nb] - h - top[c] > rise || top[nb] - h < top[c]) continue;
          const far = Math.abs(x - sx) + Math.abs(y - sy);
          if (far < near) { near = far; tx = x - sx; ty = y - sy; }
        }
      }
      if (near === Infinity) continue;
      let come = Infinity;
      // The axis the crate has to go along, and which way: 0 when it is there already.
      const a = Math.abs(tx) >= Math.abs(ty) ? 'x' : V, o2 = a === 'x' ? V : 'x', way = Math.sign(a === 'x' ? tx : ty);
      const sp = w.get(s, 'pos')!, sb = w.get(s, 'box')!, len = (n: string): string => (n === 'x' ? 'w' : VS);
      for (const o of who) {
        const g = o === s ? null : gap(w, s, o), p = w.get(o, 'pos'), b = w.get(o, 'box');
        if (g === null || !p || !b) continue;
        if (!way) { come = Math.min(come, Math.max(g, 0)); continue; }
        // From the middle of the crate to the middle of the one who shoves, along and across.
        const along = ((p[a] as number) + ((b[len(a)] as number) >> 1) - (sp[a] as number) - ((sb[len(a)] as number) >> 1)) * way;
        const side = Math.abs((p[o2] as number) + ((b[len(o2)] as number) >> 1) - (sp[o2] as number) - ((sb[len(o2)] as number) >> 1));
        const clear = ((b[len(a)] as number) + (sb[len(a)] as number)) >> 1, wide = ((b[len(o2)] as number) + (sb[len(o2)] as number)) >> 1;
        // Ahead of it and in its way: out to the side first, and back in behind it.
        come = Math.min(come, Math.abs(along + clear) + side + (along > -clear && side < wide ? 2 * (wide - side) : 0));
      }
      if (come === Infinity) continue;
      best = Math.min(best, near * grid!.size * 16 + come);
    }
    return best;
  };
  /** From `i` to the nearest of `others`. `shut` is filled with those of them no way leads to. */
  const toward = (w: World, i: number, others: number[], walls: number[], level: number, chain: number[], shut?: number[]): number => {
    const lie = stones(w), sig = lie.length ? `${walls.join(',')}/${stoneSig(w, lie)}` : walls.join(',');
    const f = field(w, i, walls, sig);
    const from = cellOf(w, i), closed: number[] = [], high = rise ? tops.get(`${sig}|${from}`) : undefined;
    let m = Infinity;
    for (const o of others) {
      if (i === o) continue;
      const g = gap(w, i, o);
      if (g === null) continue;
      // The straight gap, plus the cells the walls add to the way: smooth where nothing is in
      // the way, and right about which side of a wall is nearer.
      const at = cellOf(w, o, rolled && w.has(o, 'drive'));
      let steps = f && at >= 0 ? f[at] : -1;
      // On the finer grid a body beside a wall, or at the edge of its floor, can have its middle in a cell that is not part of the way: the cell next to it will do.
      if (steps < 0 && f && at >= 0 && !grid!.exact) for (const nb of [at - 1, at + 1, at - grid!.w, at + grid!.w]) if (f[nb] >= 0 && (steps < 0 || f[nb] + 1 < steps) && (!high || high[at] === Infinity || high[at] - high[nb] <= rise)) steps = f[nb] + 1;
      if (steps < 0) { closed.push(o); m = Math.min(m, Math.max(g, 0) + NO_WAY); continue; }
      const direct = Math.abs((from % grid!.w) - (at % grid!.w)) + Math.abs(Math.floor(from / grid!.w) - Math.floor(at / grid!.w));
      m = Math.min(m, Math.max(g, 0) + Math.max(0, steps - direct) * grid!.size);
    }
    if (m < NO_WAY || !closed.length) return m;
    shut?.push(i);
    if (f && lie.length && level === 0) {
      const d = stepped(w, f, high!, closed);
      if (d !== Infinity) return STEP + Math.min(d, STEP - 1);
    }
    if (level >= 3) return m;
    const live = openers.filter((op) => w.names[op.id] != null && !chain.includes(op.id) && op.id !== i);
    const doors = (ops: typeof openers): Set<number> => {
      const out = new Set<number>();
      for (const op of ops) for (const r of op.refs) for (const id of w.match(r)) if (walls.includes(id)) out.add(id);
      return out;
    };
    const opens = (ops: typeof openers): boolean => {
      const gone = doors(ops);
      if (!gone.size) return false;
      const rest = walls.filter((id) => !gone.has(id)), f2 = field(w, i, rest, rest.join(','));
      return !!f2 && closed.some((o) => { const at = cellOf(w, o); return at >= 0 && f2[at] >= 0; });
    };
    let keys = live.filter((op) => opens([op]));
    // Two doors in a row: no one key is enough, all of them together are.
    if (!keys.length && live.length > 1 && opens(live)) keys = live.filter((op) => doors([op]).size);
    let best = Infinity;
    for (const op of keys) best = Math.min(best, toward(w, op.id, op.who === null ? steered.filter((id) => w.names[id] != null) : w.match(op.who), walls, level + 1, [...chain, op.id]));
    // Each key taken has to bring the goal nearer, though the next one is further off than this one was.
    if (best < OPENS) best += Math.min(keys.length - 1, 3) * KEY;
    if (best >= NO_WAY) {
      if (!free.length) return m;
      const gone = new Set<number>();
      for (const r of free) for (const id of w.match(r)) if (walls.includes(id)) gone.add(id);
      if (!gone.size) return m;
      best = toward(w, i, others, walls.filter((id) => !gone.has(id)), level + 1, chain);
      if (best >= NO_WAY) return m;
    }
    return best >= OPENS ? best + LEVEL : OPENS + Math.min(best, LEVEL - 1);
  };
  const walked = (w: World, ids: number[], others: number[], shut?: number[]): number => {
    if (!grid) return nearest(w, ids, others);
    const walls = fixed(w);
    let m = Infinity;
    for (const i of ids) m = Math.min(m, toward(w, i, others, walls, 0, [], shut));
    return m;
  };
  /** Who has to meet whom for a goal: pairs of (those waited at, those who come). */
  const meetings = (w: World, e: Expect): [number[], number[]][] => {
    if (e.kind === 'reach') return [[w.match(e.b), w.match(e.a)]];
    // gone: whoever the entity's own trigger waits for. event: the triggers that emit it.
    const ids = e.kind === 'gone' ? w.match(e.a) : w.query('trigger').filter((id) => w.get(id, 'trigger')!.event === e.a);
    return ids.filter((id) => w.has(id, 'trigger')).map((id) => [[id], w.match(w.get(id, 'trigger')!.target as string)]);
  };
  const heuristic = (n: Node): number => {
    let h = Infinity;
    for (const e of n.ex) {
      if (e.ok || !GOALS.includes(e.kind)) continue;
      let d = Infinity;
      for (const [at, who] of meetings(n.w, e)) d = Math.min(d, walked(n.w, at, who));
      if (e.kind === 'reach') {
        // When the thing that has to arrive is not steered directly (a crate), getting the
        // steered entity next to it comes first; that is a much weaker pull than the goal itself.
        const ctrl = n.w.query('ctrl'), movers = n.w.match(e.a).filter((id) => !ctrl.includes(id));
        if (movers.length) { const c = walked(n.w, movers, ctrl); if (c !== Infinity) d = d * 16 + c; }
      } else if (d !== Infinity) {
        // The same when a trigger waits for a crate: nothing brings the two together until the
        // steered entity is at the crate, so that pulls first.
        const ctrl = n.w.query('ctrl'), crates: number[] = [];
        for (const [at, who] of meetings(n.w, e)) for (const id of [...at, ...who]) if (n.w.has(id, 'push') && !ctrl.includes(id) && !crates.includes(id)) crates.push(id);
        if (crates.length && ctrl.length) { const c = walked(n.w, crates, ctrl); if (c !== Infinity) d = d * 16 + c; }
      }
      h = Math.min(h, d);
    }
    return h === Infinity ? 0 : h;
  };
  /** Said with a failure when the walls, not the search, are why: nothing in the scene opens a way to the goal. */
  const walledIn = (w: World, e: Expect): string => {
    if (!grid?.exact) return '';
    const shut: number[] = [];
    let d = Infinity;
    for (const [at, who] of meetings(w, e)) d = Math.min(d, walked(w, at, who, shut));
    if (d < NO_WAY || !shut.length) return '';
    return `; the walls leave no way to ${[...new Set(shut.map((id) => w.names[id]))].slice(0, 3).join(', ')}, and no trigger in the scene takes one of them away`;
  };
  // Order: fewer open goals first, then nearer to one, then shorter inputs; ties by age.
  // All integers, so the search order (and the answer) is the same on every machine.
  // A `gone #tag` goal is met one member at a time: each one still there counts, below a whole goal.
  const left = (n: Node): number => n.ex.reduce((s, e) => s + (e.kind === 'gone' && !e.ok ? Math.min(n.w.match(e.a).length, 63) : 0), 0);
  const rank = (n: Node): number => (goals - n.done) * 2 ** 36 + left(n) * 2 ** 29 + heuristic(n) + n.depth * 2048;

  const heap: Node[] = [];
  const less = (a: Node, b: Node): boolean => a.f < b.f || (a.f === b.f && a.seq < b.seq);
  const push = (n: Node): void => {
    let i = heap.push(n) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!less(heap[i], heap[up])) break;
      [heap[i], heap[up]] = [heap[up], heap[i]];
      i = up;
    }
  };
  const pop = (): Node => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };

  // Physics scenes. A backend's state is too large to keep at every node, so snapshots
  // live in a cache with a byte budget. A node whose snapshot was dropped gets it back by
  // restoring the nearest ancestor that still has one and running the inputs between
  // them again; a restored snapshot continues exactly, so that gives the same state.
  const physics = !!world.physics, held: Node[] = [];
  let heldBytes = 0, resimulated = 0;
  const keep = (n: Node, saved: SavedLink | null): void => {
    n.phys = saved;
    if (!saved) return;
    held.push(n);
    heldBytes += saved.bytes;
    while (heldBytes > (opts.physicsCache ?? PHYSICS_CACHE) && held.length > 1) {
      const old = held.shift()!;
      heldBytes -= old.phys!.bytes;
      old.phys = undefined;
    }
  };
  /** Advance a copy of a node's world by one key choice. Returns false if a `never` broke. */
  const advance = (w: World, ex: Expect[], keys: string[]): boolean => {
    // A button answers a key going down, not one held, so the search says which went down, as the input it writes will.
    const down = keyed.length ? keys.filter((k) => keyed.includes(k) && !w.pressed.has(k)) : [];
    w.pressed = new Set(keys);
    for (let i = 0; i < stepTicks; i++) {
      if (!i && down.length) step(w, new Map([[w.tick, down.map((k): [string, boolean] => [k, true])]]));
      else step(w);
      evalTick(w, ex);
      if (ex.some((e) => e.ok === false)) return false;
      let over = false;
      for (let j = w.events.length - 1; j >= 0 && w.events[j].tick === w.tick; j--) {
        if (forbidden.some((f) => f.a === w.events[j].name && w.tick <= f.by)) return false;
        if (w.events[j].name === 'load' && w.events[j].a) over = true;
      }
      // A trigger that loads another scene ends this one: whatever is still open stays open.
      if (over) return count(ex) === goals;
    }
    return true;
  };
  const physicsAt = (n: Node): SavedLink | null => {
    if (n.phys !== undefined) return n.phys;
    const path: Node[] = [];
    let from: Node = n;
    while (from.phys === undefined) { path.unshift(from); from = from.parent!; }
    const w = cloneWorld(from.w);
    restoreLink(w, from.phys);
    const ex = from.ex.map((e) => ({ ...e }));
    for (const p of path) advance(w, ex, p.keys);
    resimulated += path.length;
    const saved = saveLink(w);
    freeLink(w);
    keep(n, saved);
    return saved;
  };

  evalTick(world, expects);
  let seq = 0;
  const root: Node = { w: world, ex: expects, parent: null, keys: [], done: count(expects), depth: 0, f: 0, seq: seq++, phys: physics ? null : undefined };
  const seen = new Set([key(root)]);
  push(root);
  // Furthest attempt so far: fewest open goals, then nearest to the next one.
  let best = root, bestF = Infinity, goal: Node | null = root.done === goals ? root : null;

  const deadline = opts.budgetMs ? performance.now() + opts.budgetMs : Infinity;
  let late = false;
  while (heap.length && !goal && seen.size <= maxStates) {
    if (performance.now() > deadline) { late = true; break; }
    const n = pop();
    if (n.w.tick >= limit) continue;
    for (const keys of choices) {
      const c: Node = { w: cloneWorld(n.w), ex: n.ex.map((e) => ({ ...e })), parent: n, keys, done: 0, depth: n.depth + 1, f: 0, seq: seq++ };
      if (physics) restoreLink(c.w, physicsAt(n));
      const alive = advance(c.w, c.ex, keys);
      const k = alive ? key(c) : '';
      const fresh = alive && !seen.has(k);
      if (physics) {
        if (fresh) keep(c, saveLink(c.w));
        freeLink(c.w);
      }
      if (!fresh) continue;
      seen.add(k);
      c.done = count(c.ex);
      if (c.done === goals) { goal = c; break; }
      c.f = rank(c);
      if (c.f - c.depth * 2048 < bestF) { best = c; bestF = c.f - c.depth * 2048; }
      push(c);
    }
  }

  // Walk back to the root and write key changes as an input script.
  const script = (end: Node): string => {
    const path: Node[] = [];
    for (let n: Node | null = end; n && n.parent; n = n.parent) path.unshift(n);
    const lines: string[] = [];
    let held: string[] = [], t = root.w.tick;
    for (const n of path) {
      for (const a of held) if (!n.keys.includes(a)) lines.push(`${t} ${a} up`);
      for (const a of n.keys) if (!held.includes(a)) lines.push(`${t} ${a} down`);
      held = n.keys;
      t += stepTicks;
    }
    for (const a of held) lines.push(`${t} ${a} up`);
    return lines.join('\n') + (lines.length ? '\n' : '');
  };

  if (!goal) {
    const open = best.ex.find((e) => GOALS.includes(e.kind) && !e.ok)!;
    const why = late ? `gave up after ${Math.round(opts.budgetMs! / 1000)} s (${seen.size} states; --budget SECONDS for longer, --step N for coarser moves)` : seen.size > maxStates ? `gave up after ${maxStates} states` : `no input reaches the goals by tick ${limit}`;
    return { ...fail(`${why}; best run met ${best.done}/${goals}, still open: ${open.text}${open.note ? ` (${open.note})` : ''}${walledIn(best.w, open)}`, best.w.tick, seen.size), input: script(best) };
  }

  return { ok: true, input: script(goal), tick: goal.w.tick, states: seen.size, note: '', ...(physics ? { resimulated } : {}) };
}
