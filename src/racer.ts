// solve for a race (`race`, `car`: src/car.ts). The search of src/solve.ts does not find its way round one: a lap is a
// hundred choices of keys, each a costly state where there are rigid bodies (docs/SOLVE-RACE-2026-12-22.ko.md). So the
// player's car is driven round instead, from the start to the end, in a tenth to half a second, and what a driver would
// change is changed until every expect holds: where the line goes, how fast a bend is taken, when to start.
//
// What it is told of the scene is in the parts, never in a name: the way round is the `path` of a car the computer
// drives, or the race's gates in order; what is in the way is what is solid or loose. The answer is the keys, as an
// input file has them, and solve plays them again before it says anything.
//
// The numbers here are the search's, not the game's: only + - * / and sqrt, so that they are the same on every machine.
import { evalTick, finish, lastTick, parseExpects } from './expect.ts';
import type { Expect } from './expect.ts';
import { over, ours, pathOf, raceOf } from './car.ts';
import { ONE, sinCos } from './fx.ts';
import { freeLink } from './physics.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { step, tileRows } from './sim.ts';
import type { SolveResult } from './solve.ts';
import type { Vals, World } from './world.ts';

type P = [x: number, z: number];
type Free = (x: number, z: number) => boolean;

/** How the car is driven. */
interface Style {
  /** the way round, in units */
  path: P[];
  /** how far the line may leave it, to take a bend wide */
  cut: number;
  /** how fast a bend is taken: 1 is as fast as the car turns */
  grip: number;
  /** how far ahead it looks, in units, more at speed */
  look: number;
  /** what it keeps clear of walls and loose bodies */
  room: number;
  /** ticks it stands after Go */
  wait: number;
  /** let go of the pedal for so many ticks after so many gates */
  ease?: [gates: number, ticks: number];
}

/** One race driven: its keys, what became of the expects, and the tick of each gate the player went through. */
interface Drive { input: string; tick: number; ex: Expect[]; passed: number[]; cut: boolean }

/** The car the first player's keys drive in a race, if there is one. */
function player(w: World): number | undefined {
  if (!raceOf(w)) return undefined;
  return ours(w).find((id) => { const c: Vals = w.get(id, 'car')!; return !c.path && c.player === 1; });
}

const GOALS = ['reach', 'gone', 'event'];

/**
 * How much of its time solve gives to driving: 0 where there is no race with a car the keys drive, or no goal that car has
 * to go somewhere for; all of it for a lap, the end of the race or the scene it opens, which the search does not come
 * to; half where the car only has to reach a thing, which may lie off the way round.
 */
export function raced(sceneText: string, file?: string): number {
  const { world: w, expects } = parseScene(sceneText, file), id = player(w);
  if (id === undefined || !ways(w).length) return 0;
  const me = w.names[id]!, ends = ['lap', 'load', raceOf(w)!.end as string];
  const ex = parseExpects(expects, w, file);
  return ex.some((e) => e.kind === 'event' && ends.includes(e.a)) ? 1 : ex.some((e) => e.kind === 'reach' && [e.a, e.b].some((r) => w.match(r).includes(id) || r === me)) ? 0.5 : 0;
}

/**
 * What to do about expects a race did not meet: have solve drive it, rather than try keys by hand. Said only of a scene
 * solve can drive (a race with gates or a way round, a car the keys drive) and of a line about how far that car got.
 * Where the scene has no goal solve would drive to, the line to add comes first.
 */
export function raceNext(sceneText: string, file: string, failed: Expect[]): string | undefined {
  const w = parseScene(sceneText, file).world, id = player(w);
  if (id === undefined || !ways(w).length) return undefined;
  const me = w.names[id]!, race = w.names[w.query('race')[0]]!, end = raceOf(w)!.end as string, name = file.replace(/^.*[\\/]/, ''), own = name.replace(/\.kiln$/, '.input');
  const of = (e: Expect): string | undefined => {
    if (e.kind === 'event') return [end, 'load', 'lap'].includes(e.a) && (!e.b || e.b === me) ? (e.a === 'lap' ? 'lap' : end) : undefined;
    if (e.kind !== 'at') return undefined;
    const [who, comp, field] = e.path;
    if (who === me && comp === 'car') return field === 'lap' || field === 'gate' ? 'lap' : ['fin', 'place', 'times'].includes(field) ? end : undefined;
    return who === race && comp === 'race' && ['over', 'total', 'place', 'times'].includes(field) ? end : undefined;
  };
  const line = failed.find((e) => of(e));
  if (!line) return undefined;
  const add = raced(sceneText, file) === 1 ? '' : `add \`expect event ${of(line)} of ${me} by ${line.by}\` to ${name}, then `;
  return `${add}solve ${name} --out ${own} drives ${me} round and writes its keys, within the scene's other expects; then test ${name} --input ${own}`;
}

/** The ways round the scene itself gives: each path the computer drives, then the gates. */
function ways(w: World): P[][] {
  const race = raceOf(w)!, of = [...ours(w).map((id) => w.get(id, 'car')!.path as string).filter(Boolean), race.gates as string];
  return of.map((p) => pathOf(w, p).map(([x, z]): P => [x / ONE, z / ONE])).filter((p) => p.length > 1);
}

/** Where the middle of car `id` may be, seen from above: `room` from what is in its way (a solid taller than it climbs, a loose body), and on its road. */
function free(w: World, id: number, room: number): Free {
  const c: Vals = w.get(id, 'car')!, p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!, body: Vals | undefined = w.get(id, 'body');
  const foot = p.y + b.h - ((body?.step ?? 0) + (ONE >> 4)), r = Math.max(b.w, b.d) / 2 / ONE + room;
  const walls: [number, number, number, number][] = [], road = c.road ? w.match(`#${c.road}`).filter((e) => w.has(e, 'pos')) : [];
  const add = (x: number, z: number, wide: number, deep: number): void => { walls.push([x / ONE - r, z / ONE - r, (x + wide) / ONE + r, (z + deep) / ONE + r]); };
  for (const e of w.query('pos')) {
    const q: Vals = w.get(e, 'pos')!, t: Vals | undefined = w.get(e, 'tiles'), s: Vals | undefined = w.get(e, 'box');
    if (t) {
      if (t.plane !== 'xz' || !t.solid || q.y >= foot || q.y + t.depth <= p.y) continue;
      tileRows(t).forEach((row, i) => { for (let j = 0; j < row.length; j++) if (t.solid.includes(row[j])) add(q.x + j * t.size, q.z + i * t.size, t.size, t.size); });
    } else if (s && e !== id && (w.has(e, 'solid') || w.has(e, 'rigid')) && q.y < foot && q.y + s.h > p.y) add(q.x, q.z, s.w, s.d);
  }
  // Asked of the same places over and over: kept by the tenth of a unit.
  const known = new Map<number, boolean>();
  return (x, z) => {
    const i = Math.round(x * 10), k = Math.round(z * 10), key = i * 100003 + k;
    let ok = known.get(key);
    if (ok === undefined) known.set(key, ok = !walls.some((a) => i / 10 > a[0] && i / 10 < a[2] && k / 10 > a[1] && k / 10 < a[3]) && (!road.length || over(w, road, (i / 10) * ONE, (k / 10) * ONE)));
    return ok;
  };
}

/** Between two points of a line, in units. */
const GAP = 0.5;

/** The line a style drives, as points GAP apart, and how fast each may be passed: `turn` in degrees a second, `brake` and `top` in units. */
function lineOf(st: Style, turn: number, brake: number, top: number, ok: Free): { pts: P[]; v: number[] } {
  const p = st.path.filter((a, i) => { const b = st.path[(i + 1) % st.path.length]; return a[0] !== b[0] || a[1] !== b[1]; }), pts: P[] = [];
  let over = 0;
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], d = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    let s = over;
    for (; s < d; s += GAP) pts.push([a[0] + ((b[0] - a[0]) * s) / d, a[1] + ((b[1] - a[1]) * s) / d]);
    over = s - d;
  });
  const n = pts.length, was = pts.map((q): P => [q[0], q[1]]);
  // It is let bend as little as it can, the long bends first, each point no further than `cut` from where the path has it.
  for (const m of [6, 3, 1]) for (let k = 0; k < 150; k++) for (let i = 0; i < n; i++) {
    const a = pts[(i + 2 * n - m) % n], b = pts[(i + m) % n], a2 = pts[(i + 2 * n - 2 * m) % n], b2 = pts[(i + 2 * m) % n], o = was[i];
    let x = (4 * (a[0] + b[0]) - a2[0] - b2[0]) / 6, z = (4 * (a[1] + b[1]) - a2[1] - b2[1]) / 6;
    const d = Math.sqrt((x - o[0]) ** 2 + (z - o[1]) ** 2);
    if (d > st.cut) { x = o[0] + ((x - o[0]) * st.cut) / d; z = o[1] + ((z - o[1]) * st.cut) / d; }
    if (ok(x, z)) { pts[i][0] = x; pts[i][1] = z; }
  }
  // A bend may be passed as fast as the car turns through it, and what comes before one as fast as it can still brake.
  const R = 3, rad = (turn * 3.14159265) / 180;
  const v = pts.map((c, i) => {
    const a = pts[(i + n - (R % n)) % n], b = pts[(i + R) % n], ux = c[0] - a[0], uz = c[1] - a[1], vx = b[0] - c[0], vz = b[1] - c[1];
    const l = Math.sqrt((ux * ux + uz * uz) * (vx * vx + vz * vz)) || 1, bend = ux * vx + uz * vz < 0 ? 1.6 : Math.abs(ux * vz - uz * vx) / l;
    return Math.min(top, Math.max(1.5, (st.grip * rad * R * GAP) / Math.max(bend, 1e-6)));
  });
  for (let k = 0; k < 2; k++) for (let i = n - 1; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[(i + 1) % n] ** 2 + 2 * brake * GAP));
  return { pts, v };
}

/**
 * The race driven once. `pace`: the ticks another drive went through its gates; one that falls a second and a half
 * behind it is given up. `rooms` keeps what `free` found between drives of a scene.
 */
function drive(sceneText: string, file: string | undefined, mods: Mods | undefined, st: Style, rooms: Map<number, Free>, pace?: number[]): Drive {
  const s = parseScene(sceneText, file), w = s.world;
  if (mods) { w.pre = mods.pre; w.post = mods.post; }
  const ex = parseExpects(s.expects, w, file), id = player(w)!, end = lastTick(ex), c0: Vals = w.get(id, 'car')!;
  const turn = c0.turn / ONE, top = c0.top / ONE;
  let ok = rooms.get(st.room);
  if (!ok) rooms.set(st.room, ok = free(w, id, st.room));
  const { pts, v } = lineOf(st, turn, (c0.brake / ONE) * 0.8, top, ok), n = pts.length;
  const lines: string[] = [], passed: number[] = [];
  let held: string[] = [], load: string | undefined, went = -1, gate = '', cut = false, at = -1, stuck = 0, eased = 0;
  /** The keys of this tick. */
  const keys = (c: Vals): string[] => {
    const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!, x = (p.x + b.w / 2) / ONE, z = (p.z + b.d / 2) / ONE, speed = c.speed / ONE;
    // The point of the line it is at: the nearest one, a little ahead of the last (anywhere, the first time).
    const from = at;
    for (let k = 0, near = Infinity; k < (from < 0 ? n : 16); k++) {
      const j = (Math.max(from, 0) + k) % n, d = (pts[j][0] - x) ** 2 + (pts[j][1] - z) ** 2;
      if (d < near) { near = d; at = j; }
    }
    const to = pts[(at + Math.round((st.look + speed * 0.12) / GAP)) % n], [s2, k2] = sinCos(c.dir);
    const dx = to[0] - x, dz = to[1] - z, side = (k2 * dx + s2 * dz) / ONE, ahead = (s2 * dx - k2 * dz) / ONE, far = Math.sqrt(dx * dx + dz * dz) || 1;
    // It steers when it is off by more than it turns in a tick.
    let way = ahead < 0 || Math.abs(side) / far > (turn / w.hz) * 0.0175 ? (side > 0 ? 1 : -1) : 0;
    const most = ahead < 0 ? 3 : v[(at + 1) % n];
    let pedal = speed < most ? 1 : speed > most + 0.6 ? -1 : 0;
    // Stopped against something for half a second, it backs off for as long, the other way round.
    if (stuck > 0) { stuck--; pedal = -1; way = -way; }
    else if (pedal > 0 && Math.abs(speed) < top / 16) { if (--stuck <= -w.hz / 2) stuck = w.hz >> 1; }
    else stuck = 0;
    if (st.ease && passed.length >= st.ease[0] && eased < st.ease[1]) { eased++; pedal = 0; stuck = 0; }
    return [...(pedal > 0 ? ['up'] : pedal < 0 ? ['down'] : []), ...(way > 0 ? ['right'] : way < 0 ? ['left'] : [])];
  };
  evalTick(w, ex);
  while (w.tick < end && load === undefined && !cut && ex.some((e) => e.ok === undefined && e.kind !== 'never')) {
    const c: Vals = w.get(id, 'car')!, race = raceOf(w)!;
    let want: string[] = [];
    if (race.t >= race.count * w.hz && !c.fin) {
      if (went < 0) went = w.tick;
      if (w.tick >= went + st.wait) want = keys(c);
    }
    const now = [...held.filter((k) => !want.includes(k)).map((k): [string, boolean] => [k, false]), ...want.filter((k) => !held.includes(k)).map((k): [string, boolean] => [k, true])];
    for (const [k, down] of now) lines.push(`${w.tick} ${k} ${down ? 'down' : 'up'}`);
    held = want;
    const heard = w.events.length;
    step(w, now.length ? new Map([[w.tick, now]]) : undefined);
    const here = `${c.lap} ${c.gate} ${c.fin}`;
    if (here !== gate) { if (gate) passed.push(w.tick); gate = here; }
    cut = !!pace && w.tick > (pace[passed.length] ?? Infinity) + (3 * w.hz) / 2;
    evalTick(w, ex);
    for (let j = heard; j < w.events.length && load === undefined; j++) if (w.events[j].name === 'load' && w.events[j].a) load = w.events[j].a;
  }
  for (const k of held) lines.push(`${w.tick} ${k} up`);
  finish(ex, w, load);
  if (w.physics) freeLink(w);
  return { input: lines.length ? lines.join('\n') + '\n' : '', tick: w.tick, ex, passed, cut };
}

/** How good a drive is, item by item, larger first: every goal met; then how many lines fail, or before that how many gates it passed; then how short it was. */
function worth(d: Drive, st: Style): number[] {
  const met = d.ex.every((e) => !GOALS.includes(e.kind) || e.ok);
  return d.cut ? [-1, 0, 0] : [met ? 1 : 0, met ? -d.ex.filter((e) => !e.ok).length : d.passed.length, st.wait - (d.passed.at(-1) ?? 0)];
}
const better = (a: number[], b: number[]): boolean => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };

/** Is `a` the better try? */
export const betterRace = (a: Raced, b: Raced): boolean => better(a.worth, b.worth);

export interface RaceJob { seed: number; drives: number; budgetMs?: number }
/** What a try came to: its best drive, as solve gives a result, how good that was, and why it ended. */
export interface Raced extends SolveResult { worth: number[] }

/**
 * One try at a race: a few plain styles first, then the best of them changed a little at a time. The changes come from
 * `seed` and the try ends after so many drives, so what it answers is the same on every machine, unless the clock ends it.
 */
export function raceTry(sceneText: string, file: string | undefined, mods: Mods | undefined, job: RaceJob): Raced {
  const w0 = parseScene(sceneText, file).world, paths = ways(w0), rooms = new Map<number, Free>(), until = performance.now() + (job.budgetMs ?? Infinity);
  let s = job.seed, drives = 0;
  const rnd = (): number => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216; }, by = (most: number): number => (rnd() * 2 - 1) * most;
  interface Tried { st: Style; d: Drive; worth: number[] }
  // Three are kept: the one the most lines hold for; the fastest round, whatever a line that reads a tick says of it;
  // and the one that ends the nearest to the tick its first failing line reads (`off`: how much too early).
  let best: Tried | undefined, fast: Tried | undefined, near: Tried | undefined, off = Infinity;
  const quick = (v: number[]): number[] => (v[0] === 1 ? [1, 0, v[2]] : v);
  const go = (st: Style, pace?: number[]): { t: Tried; faster: boolean } => {
    const d = drive(sceneText, file, mods, st, rooms, pace), t = { st, d, worth: worth(d, st) };
    drives++;
    if (!best || better(t.worth, best.worth)) best = t;
    if (t.worth[0] === 1 && t.worth[1] < 0) {
      const miss = Math.min(...d.ex.filter((e) => !e.ok).map((e) => e.by)) - (d.passed.at(-1) ?? 0);
      if (Math.abs(miss) < Math.abs(off)) { near = t; off = miss; }
    }
    const faster = !st.ease && (!fast || better(quick(t.worth), quick(fast.worth)));
    if (faster) fast = t;
    return { t, faster };
  };
  const done = (): boolean => best?.worth[0] === 1 && best.worth[1] === 0, over = (): boolean => done() || drives >= job.drives || performance.now() > until;
  // Where the race ends too early for a line that reads a later tick: the same drive, begun later, and, since another
  // start meets the other cars elsewhere, the last ticks by letting go of the pedal before the last gate.
  const slide = (from: Tried): void => {
    for (const t of new Set(from.d.ex.filter((e) => e.kind === 'at').map((e) => e.by))) {
      // The latest end before `t` so far, of the drives that fail nothing read on the way there (standing before the last
      // gate would not mend that): at first the drive itself.
      let short: { st: Style; last: number; gates: number } | undefined;
      const see = ({ d, st, worth: v }: Tried): void => {
        const last = d.passed.at(-1) ?? 0;
        if (v[0] === 1 && last < t && (!short || last > short.last) && !d.ex.some((e) => !e.ok && e.by < last)) short = { st, last, gates: d.passed.length };
      };
      see(from);
      /** Tries `n`, then `n` and what the end was off by; where the race is lost that way (another car in the way), a little beside it. So many times at most. */
      const aim = (n: number, tries: number, style: (n: number) => Style): void => {
        const seen = new Set<number>();
        for (let k = 0, lost = 0; k < tries && n > 0 && !over(); k++) {
          const tried = go(style(n)).t, last = tried.d.passed.at(-1) ?? 0;
          if (last === t) return;
          see(tried);
          seen.add(n);
          n += tried.worth[0] === 1 ? t - last : (++lost % 2 ? 4 : -4) * lost;
          while (seen.has(n)) n++;
        }
      };
      const later = (wait: number): Style => ({ ...from.st, wait });
      aim(t + from.worth[2], 3, later);
      // Nearly as late, where that leaves the last ticks to be found below.
      for (const less of [15, 60]) if (t + from.worth[2] > less) aim(t + from.worth[2] - less, 1, later);
      for (const back of [2, 3, 1]) {
        const to = short;
        if (to && to.last < t && !to.st.ease) aim(t - to.last, 5, (ticks) => ({ ...to.st, ease: [to.gates - back, ticks] }));
      }
    }
  };
  const next = (st: Style, pace?: number[]): void => { const { t, faster } = go(st, pace); if (faster && t.worth[0] === 1 && !done()) slide(t); };
  for (const cut of [3.2, 2]) for (const look of [3.4, 2.4]) for (const path of paths) if (!over()) next({ path, cut, look, grip: 1.4, room: 0.15, wait: 0 });
  while (!over()) {
    const pick = rnd(), from = near && pick < 0.5 ? near : pick < 0.8 ? fast! : best!, st: Style = { ...from.st, path: from.st.path.map((p): P => [p[0], p[1]]) };
    if (from === near) {
      // A little is changed, the start by what is missing: another way past the car that is there at the end.
      const p = st.path[Math.floor(rnd() * st.path.length)];
      p[0] += by(0.6); p[1] += by(0.6);
      if (rnd() < 0.5) st.wait = Math.max(0, st.wait + Math.max(-60, Math.min(60, off)) + Math.round(by(4)));
    } else for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) {
      const r = rnd(), p = st.path[Math.floor(rnd() * st.path.length)], size = rnd() < 0.5 ? 0.6 : 2;
      if (r < 0.5) { p[0] += by(size); p[1] += by(size); }
      else if (r < 0.6) st.cut = Math.max(0.3, st.cut + by(1));
      else if (r < 0.7) st.grip = Math.max(0.5, st.grip + by(0.4));
      else if (r < 0.8) st.look = Math.max(0.4, st.look + by(1));
      else if (r < 0.9) st.room = Math.round(rnd() * 8) / 10;
      else st.wait = Math.max(0, st.wait + Math.round(by(40)));
    }
    next(st, from.worth[0] === 1 ? undefined : from.d.passed);
  }
  const { d } = best!, open = d.ex.find((e) => !e.ok), goals = d.ex.filter((e) => GOALS.includes(e.kind));
  const note = open ? `best drive met ${goals.filter((e) => e.ok).length}/${goals.length}, ${d.passed.length} gates passed, still open: ${open.text}${open.note ? ` (${open.note})` : ''}` : '';
  return { ok: done(), input: d.input, tick: d.tick, states: drives, note, worth: best!.worth };
}
