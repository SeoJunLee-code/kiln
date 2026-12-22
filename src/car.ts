// Driving: `car` and `race` (guide drive). A part of its own, loaded when a game names one of them.
//
// A car is a mover (pos vel box, and body to fall off a ramp): each tick it reads its keys (or,
// with `path`, the computer steers it), turns its heading and speed, and sets its velocity along
// the heading; the step then moves it as any mover, so walls stop it and rigid bodies (cones) are
// shoved. After the move a wall that stopped it along one axis leaves it the speed it kept along
// the other, turned towards the wall's way: it slides off, never stuck. Two cars that overlap are
// put apart. A `race` counts down, holds every car until Go, and counts laps through its gates in
// order. All of it is fixed-point and in id order: the same on every machine (S2 2026-12-10: an
// agent wrote 230 lines of this by hand, and its keys were wrong).
import { ONE, fmtFx, isqrt, mul, sinCos, wrapDeg } from './fx.ts';
import { driving, labels, overlap, reach, tileRows } from './sim.ts';
/*pass*/import { lets } from './sim.ts';/*/pass*/
import { BUILTIN, registry } from './world.ts';
import type { Vals, World } from './world.ts';

/** What this tick's cars were set to go, by id: x then z. Read after the move; not state. */
const MEANT = new Map<number, [number, number]>();

/** The entities a tag names, in name order with numbers as numbers (gate2 before gate10). */
export function ordered(w: World, tag: string): number[] {
  const key = (id: number): string => w.names[id]!.replace(/\d+/g, (d) => d.padStart(10, '0'));
  return w.match(`#${tag}`).filter((id) => w.has(id, 'pos') && w.has(id, 'box')).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a - b));
}

/** The middle of an entity on x and z. */
function middle(w: World, id: number): [number, number] {
  const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!;
  return [p.x + (b.w >> 1), p.z + (b.d >> 1)];
}

/** Is the point x, z over one of `ids` (seen from above)? Over a map (`tiles plane=xz`): over a cell that is not '.'. */
/*play*/export /*/play*/function over(w: World, ids: number[], x: number, z: number): boolean {
  for (const id of ids) {
    const p: Vals = w.get(id, 'pos')!, t: Vals | undefined = w.get(id, 'tiles');
    if (t) {
      if (t.plane !== 'xz') continue;
      const row = tileRows(t)[Math.floor((z - p.z) / t.size)], cell = row?.[Math.floor((x - p.x) / t.size)];
      if (z >= p.z && x >= p.x && cell !== undefined && cell !== '.' && cell !== ' ') return true;
      continue;
    }
    const b: Vals | undefined = w.get(id, 'box');
    if (b && x >= p.x && x <= p.x + b.w && z >= p.z && z <= p.z + b.d) return true;
  }
  return false;
}

const sign = (n: number): number => (n > 0 ? 1 : n < 0 ? -1 : 0);
/** Tenths of a second from the start to tick `at`, cut (not rounded): 1269 ticks at 60 Hz is 211. Lap times are
 *  differences of these, so the laps add up to the total exactly. */
const tenthsAt = (at: number, hz: number): number => Math.floor((at * 10) / hz);
const shownTenths = (t: number): string => `${Math.floor(t / 10)}.${t % 10}`;

/** The cars, unless a script of the game defined a `car` of its own (games made before 2026-12-16 did): then they are the script's. */
export const ours = (w: World): number[] => (registry.get('car') === BUILTIN.get('car') ? w.query('car', 'pos', 'vel', 'box') : []);

/** The race of the world, if it has one: the first entity with `race`. */
export function raceOf(w: World): Vals | undefined {
  if (registry.get('race') !== BUILTIN.get('race')) return undefined;
  const ids = w.query('race');
  return ids.length ? w.get(ids[0], 'race') : undefined;
}

/** Before gravity and the move: the countdown, then each car's keys or path, speed, heading and velocity. */
function pre(w: World): void {
  MEANT.clear();
  const race = raceOf(w), hz = w.hz;
  let going = true;
  if (race) {
    // Over as the scene opens, and nobody here has finished: it was handed on by `keep` from the race before, and this one starts
    // anew. Not where there is no gate to go through: that is a panel, a car in it or not, and shows what the race before came to.
    const cars = w.tick === 0 && race.over && ordered(w, race.gates).length ? ours(w) : [];
    if (cars.length && !cars.some((id) => w.get(id, 'car')!.fin)) Object.assign(race, { t: 0, call: '', time: 0, place: 0, total: 0, times: '', over: 0 });
    const at = race.t, start = race.count * hz;
    going = at >= start;
    race.call = at < start ? `${race.count - Math.floor(at / hz)}` : at < start + hz ? 'Go' : '';
    if (at === start) w.emit('go');
    if (going && !race.over) race.time = Math.floor(((at - start) * ONE) / hz);
    race.t = at + 1;
  }
  for (const id of ours(w)) {
    const c: Vals = w.get(id, 'car')!, p: Vals = w.get(id, 'pos')!, v: Vals = w.get(id, 'vel')!, b: Vals = w.get(id, 'box')!;
    // Fallen below `low`: straight down, and after a second back at `back`, standing still.
    if (c.low && p.y > c.low) {
      v.x = 0; v.z = 0; c.speed = 0;
      if (++c.down >= hz) {
        c.down = 0; v.y = 0;
        const to = c.back ? w.ids.get(c.back) : undefined, tp: Vals | undefined = to === undefined ? undefined : w.get(to, 'pos'), tb: Vals | undefined = to === undefined ? undefined : w.get(to, 'box');
        if (tp && tb) { p.x = tp.x + ((tb.w - b.w) >> 1); p.z = tp.z + ((tb.d - b.d) >> 1); p.y = tp.y + tb.h - b.h; w.version++; }
      }
      continue;
    }
    c.down = 0;
    let thr = 0, steer = 0;
    if (!going || c.fin) { if (!going) c.speed = 0; }
    else if (c.path) [thr, steer] = pilot(w, id, c);
    else {
      thr = (w.on('up', c.player) ? 1 : 0) - (w.on('down', c.player) ? 1 : 0);
      steer = (w.on('right', c.player) ? 1 : 0) - (w.on('left', c.player) ? 1 : 0);
    }
    const bo: Vals | undefined = w.get(id, 'body');
    if (!bo || bo.grounded) {
      const [mx, mz] = middle(w, id);
      const cap = c.road && !over(w, w.match(`#${c.road}`).filter((r) => w.has(r, 'pos')), mx, mz) ? mul(c.top, c.off) : c.top;
      const up = Math.trunc(c.accel / hz), stop = Math.trunc(c.brake / hz), coast = Math.trunc(c.brake / (4 * hz));
      let sp = c.speed;
      if (thr > 0) sp += sp < 0 ? stop : up;
      else if (thr < 0) sp -= sp > 0 ? stop : up;
      else sp = sp > 0 ? Math.max(0, sp - coast) : Math.min(0, sp + coast);
      // Past the top (it left the road): down to it as fast as the brakes take it.
      if (sp > cap) sp = Math.max(cap, sp - stop);
      if (sp < -(cap >> 1)) sp = Math.min(-(cap >> 1), sp + stop);
      c.speed = sp;
      // It turns only while it moves, slower below a quarter of its top speed; backwards the other way.
      if (steer && sp) {
        const grip = Math.min(ONE, Math.trunc((Math.abs(sp) * 4 * ONE) / Math.max(1, c.top)));
        c.dir = wrapDeg(c.dir + steer * sign(sp) * Math.trunc(mul(c.turn, grip) / hz));
      }
    }
    const [s2, k2] = sinCos(c.dir);
    v.x = mul(c.speed, s2); v.z = -mul(c.speed, k2);
    MEANT.set(id, [v.x, v.z]);
    // The model faces its heading (rot about y: 0 looks along +z), and the eye stays behind it.
    const r: Vals | undefined = w.get(id, 'rot');
    if (r && r.axis === 'y') r.angle = wrapDeg(180 * ONE - c.dir);
    const e: Vals | undefined = w.get(id, 'eye');
    if (e) e.turn = wrapDeg(-c.dir);
  }
}

/**
 * The computer's keys for a car with `path`: towards the next of the path's entities (by name),
 * the next once it is within two and a half units; full on, braking for a sharp turn at speed.
 * Stopped against something for a second, it backs off for half of one, steering the other way.
 */
function pilot(w: World, id: number, c: Vals): [number, number] {
  const [s, k] = sinCos(c.dir), path = pathOf(w, c.path);
  if (!path.length) return [0, 0];
  const [mx, mz] = middle(w, id);
  let [tx, tz] = path[c.aim % path.length];
  const near = (x: number, z: number): boolean => Math.abs(x - mx) + Math.abs(z - mz) < (5 * ONE) >> 1;
  if (near(tx, tz)) { c.aim = (c.aim + 1) % path.length; [tx, tz] = path[c.aim]; }
  const dx = tx - mx, dz = tz - mz;
  // Along the heading (s, -k), and across it (k, s): which way the target lies.
  const ahead = mul(s, dx) - mul(k, dz), side = mul(k, dx) + mul(s, dz);
  const far = Math.abs(dx) + Math.abs(dz);
  const steer = Math.abs(side) * 12 > far ? sign(side) : 0;
  const thr = ahead < Math.abs(side) && c.speed > c.top >> 1 ? -1 : 1;
  // stuck > 0: ticks left backing off; <= 0: minus the ticks it has made no way.
  if (c.stuck > 0) { c.stuck--; return [-1, -steer]; }
  if (thr > 0 && Math.abs(c.speed) < c.top >> 4) { if (--c.stuck <= -w.hz) c.stuck = w.hz >> 1; }
  else c.stuck = 0;
  return [thr, steer];
}

const POINTS = new Map<string, [number, number][]>();
/** The points a path goes through: `x,z;x,z;...` as written, or the middles of the entities a tag names, by name. */
/*play*/export /*/play*/function pathOf(w: World, path: string): [number, number][] {
  if (!/^[-\d.,;]+$/.test(path)) return ordered(w, path).map((id) => middle(w, id));
  let pts = POINTS.get(path);
  if (!pts) POINTS.set(path, pts = path.split(';').filter(Boolean).map((p) => p.split(',').map((n) => Math.round(Number(n) * ONE) | 0) as [number, number]));
  return pts;
}

/** After the move: walls and cars met, gates passed, places, and the end of the race. */
function post(w: World): void {
  const cars = ours(w);
  const loose = w.physics ? w.query('rigid', 'pos', 'box') : [];
  for (const id of cars) {
    const meant = MEANT.get(id), c: Vals = w.get(id, 'car')!, v: Vals = w.get(id, 'vel')!;
    if (!meant || (meant[0] === v.x && meant[1] === v.z)) continue;
    // A loose body (a cone) is no wall: it is knocked away ahead of the car, up and turning, and the car goes on.
    if (knock(w, id, loose, meant)) { c.speed = Math.trunc((c.speed * 7) / 8); continue; }
    // Stopped along x or z: what is left is the speed along the other, and the heading turns that
    // way, up to 10 degrees a tick (backwards: its tail turns that way). Stopped both ways: stopped.
    const x = v.x, z = v.z, left = isqrt(x * x + z * z), back = c.speed < 0 ? 180 : 0;
    c.speed = sign(c.speed) * Math.min(Math.abs(c.speed), Math.trunc((left * 15) / 16));
    if (left && (!x || !z)) {
      const want = (((!z ? (x > 0 ? 90 : 270) : z < 0 ? 0 : 180) + back) % 360) * ONE;
      const diff = wrapDeg(want - c.dir + 180 * ONE) - 180 * ONE;
      c.dir = wrapDeg(c.dir + Math.max(-10 * ONE, Math.min(10 * ONE, diff)));
    }
  }
  apart(w, cars);
  const race = raceOf(w);
  if (race) laps(w, race, cars);
}

/**
 * Rigid bodies the car `id` ran into are sent off half as fast again as it meant to go, up and
 * spinning. The backend has moved them this tick already (a mover shoves what it meets), so
 * "touching" is within twice the car's move of a tick, and a quarter unit.
 */
function knock(w: World, id: number, loose: number[], meant: [number, number]): boolean {
  const p: Vals = w.get(id, 'pos')!, b: Vals = w.get(id, 'box')!, near = (ONE >> 2) + Math.trunc((2 * (Math.abs(meant[0]) + Math.abs(meant[1]))) / w.hz);
  let hit = false;
  for (const r of loose) {
    /*pass*/if (lets(w, id, r)) continue;/*/pass*/
    const q: Vals = w.get(r, 'pos')!, e: Vals = w.get(r, 'box')!;
    if (q.x > p.x + b.w + near || q.x + e.w < p.x - near || q.y > p.y + b.h + near || q.y + e.h < p.y - near || q.z > p.z + b.d + near || q.z + e.d < p.z - near) continue;
    const v: Vals | undefined = w.get(r, 'vel');
    if (!v) continue;
    v.x = Math.trunc((meant[0] * 3) / 2); v.z = Math.trunc((meant[1] * 3) / 2); v.y = -4 * ONE;
    const t: Vals | undefined = w.get(r, 'quat');
    if (t) { t.sx = sign(meant[1]) * 540 * ONE; t.sz = -sign(meant[0]) * 540 * ONE; }
    hit = true;
  }
  return hit;
}

/** Two cars that overlap are put apart along the axis they overlap least, half each, and both slow. */
function apart(w: World, cars: number[]): void {
  const cur = [0, 0, 0], size = [0, 0, 0];
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j];
    const ap: Vals = w.get(a, 'pos')!, ab: Vals = w.get(a, 'box')!, bp: Vals = w.get(b, 'pos')!, bb: Vals = w.get(b, 'box')!;
    if (!overlap(ap, ab, bp, bb)/*pass*/ || lets(w, a, b)/*/pass*/) continue;
    const ox = Math.min(ap.x + ab.w, bp.x + bb.w) - Math.max(ap.x, bp.x), oz = Math.min(ap.z + ab.d, bp.z + bb.d) - Math.max(ap.z, bp.z);
    const axis = ox <= oz ? 0 : 2, f = axis ? 'z' : 'x', gap = (axis ? oz : ox) + 1;
    const way = ap[f] + (axis ? ab.d : ab.w) / 2 <= bp[f] + (axis ? bb.d : bb.w) / 2 ? -1 : 1;
    for (const [id, p, bx, dir, share] of [[a, ap, ab, way, gap >> 1], [b, bp, bb, -way, gap - (gap >> 1)]] as [number, Vals, Vals, number, number][]) {
      cur[0] = p.x; cur[1] = p.y; cur[2] = p.z; size[0] = bx.w; size[1] = bx.h; size[2] = bx.d;
      p[f] = reach(id, cur, size, axis, (p[f] + dir * share) | 0, dir);
      const c: Vals = w.get(id, 'car')!;
      c.speed = Math.trunc((c.speed * 3) / 4);
    }
    w.version++;
  }
}

/** How far car `id` is in the race, compared item by item, smaller ahead: finished first, by when; then
 *  by lap, gate, and how near the next gate is (Manhattan, x and z). What places are worked out from, and what
 *  src/trial.ts seek keeps the plays furthest on by. */
export function progress(w: World, gates: number[], id: number): number[] {
  const c: Vals = w.get(id, 'car')!, n = gates.length;
  if (c.fin) return [0, c.fin, 0, 0];
  const [mx, mz] = middle(w, id), [gx, gz] = n ? middle(w, gates[c.gate % n]) : [mx, mz];
  return [1, -c.lap, -(c.gate % n === 0 ? n : c.gate), Math.abs(gx - mx) + Math.abs(gz - mz)];
}

/** Gates in order, laps, places, and the player's finish. */
function laps(w: World, race: Vals, cars: number[]): void {
  const gates = ordered(w, race.gates), n = gates.length, start = race.count * w.hz, at = race.t - 1 - start;
  if (n && at >= 0) for (const id of cars) {
    const c: Vals = w.get(id, 'car')!;
    if (c.fin) continue;
    const g = gates[c.gate % n];
    if (!overlap(w.get(id, 'pos')!, w.get(id, 'box')!, w.get(g, 'pos')!, w.get(g, 'box')!)) continue;
    if (c.gate % n !== 0) { c.gate = c.gate + 1; continue; }
    // Over the line after every other gate in order: a lap.
    c.times = `${c.times}${c.times ? ' ' : ''}${shownTenths(tenthsAt(at, w.hz) - tenthsAt(c.mark, w.hz))}`;
    c.mark = at;
    c.gate = 1;
    w.emit('lap', w.names[id]!);
    if (c.lap >= race.laps) c.fin = at || 1;
    else c.lap++;
  }
  // Places: finished first, by when; then by lap, gate, and how near the next gate is.
  const keys = new Map(cars.map((id) => [id, progress(w, gates, id)]));
  const before = (a: number, b: number): boolean => { const x = keys.get(a)!, y = keys.get(b)!; for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i]; return a < b; };
  for (const id of cars) w.get(id, 'car')!.place = 1 + cars.filter((o) => o !== id && before(o, id)).length;
  if (race.over) return;
  for (const id of cars) {
    const c: Vals = w.get(id, 'car')!;
    if (c.path || c.player !== 1 || !c.fin) continue;
    race.over = 1; race.place = c.place; race.times = c.times;
    race.total = race.time = Math.floor((tenthsAt(c.fin, w.hz) * ONE) / 10);
    w.emit(race.end, w.names[id]!);
  }
}

const ORDINAL = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/**
 * A label's `{NAME.comp.field}`: that value of any entity, as a HUD shows it (`{player.car.lap}`),
 * `:N` with N decimals (`{race.race.time:1}` 12.3), `:th` as a place (`{player.car.place:th}` 1st).
 * One that names nothing shows nothing.
 */
function fill(w: World, text: string): string {
  return text.replace(/\{([\w-]+)\.(\w+)\.(\w+)(?::(\w+))?\}/g, (_, name: string, comp: string, field: string, how?: string) => {
    const of = w.ids.get(name), v = of === undefined ? undefined : w.get(of, comp)?.[field];
    if (v === undefined) return '';
    const fx = registry.get(comp)?.fields.find((f) => f.name === field)?.type === 'fx';
    if (typeof v === 'string') return v;
    if (how === 'th') return ORDINAL(fx ? Math.trunc(v / ONE) : v);
    if (how !== undefined && /^\d$/.test(how)) return (fx ? Math.round(v / (ONE / 10 ** +how)) / 10 ** +how : v).toFixed(+how);
    return fx ? fmtFx(v) : `${v}`;
  });
}

driving.pre = pre;
driving.post = post;
labels.fill = fill;
