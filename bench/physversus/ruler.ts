// The ruler: errors of one run against what must be true, from what every engine gives alike (places, turns, speeds).
// Nothing here knows which engine ran. Each figure is an error in its own unit; none are added together. 0 is right.
import { DT, G, RAD, SCENES, dynamics } from './scenes.ts';
import type { Run, Scene } from './scenes.ts';

export type Errors = Record<string, number>;
const N = 13, get = (row: number[], i: number, k: number): number => row[N * i + k];
const max = (xs: number[]): number => xs.reduce((a, b) => (b > a || Number.isNaN(b) ? b : a), -Infinity);
/** A point of a body's own, in the world. */
function point(row: number[], i: number, p: number[]): number[] {
  const [x, y, z, a, b, c, w] = row.slice(N * i, N * i + 7), [px, py, pz] = p;
  const tx = 2 * (b * pz - c * py), ty = 2 * (c * px - a * pz), tz = 2 * (a * py - b * px);
  return [x + px + w * tx + b * tz - c * ty, y + py + w * ty + c * tx - a * tz, z + pz + w * tz + a * ty - b * tx];
}
const far = (a: number[], b: number[]): number => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

/** The bar's angle below level after every tick: RK4 at 1/200 of a tick, on angle'' = m g L cos(angle) / I. */
export function barAngles(s: Scene): number[] {
  const { half: L, thin } = s.data, I = (L * L + thin * thin) / 3 + L * L, h = DT / 200, f = (a: number): number => (G * L * Math.cos(a)) / I;
  let a = 0, v = 0; const out: number[] = [];
  for (let t = 0; t < s.ticks; t++) {
    for (let k = 0; k < 200; k++) {
      const a1 = v, v1 = f(a), a2 = v + (h * v1) / 2, v2 = f(a + (h * a1) / 2), a3 = v + (h * v2) / 2, v3 = f(a + (h * a2) / 2), a4 = v + h * v3, v4 = f(a + h * a3);
      a += (h * (a1 + 2 * a2 + 2 * a3 + a4)) / 6; v += (h * (v1 + 2 * v2 + 2 * v3 + v4)) / 6;
    }
    out.push(a);
  }
  return out;
}
/** How far the joints are open in one state, at worst. */
function gap(s: Scene, row: number[]): number {
  const list = dynamics(s), slot = new Map(list.map((b, i) => [b.name, i]));
  return max(s.hinges.filter((h) => !h.rope && !h.spring).map((h) => {
    const end = (name: string): number[] => { const i = slot.get(name)!; return point(row, i, h.at.map((x, k) => x - list[i].at[k])); };
    return far(end(h.a), h.b ? end(h.b) : h.at);
  }));
}
/** flat: a 2D run, where a ball is a disc and turns with the inertia of one. */
export function measure(s: Scene, run: Run, flat = false): Errors {
  if (run.length !== s.ticks / (s.every ?? 1) || run.some((r) => r.length !== N * dynamics(s).length || r.some((x) => !Number.isFinite(x)))) throw new Error(`${s.id}: the run is not ${s.ticks / (s.every ?? 1)} whole states`);
  const at = (t: number, i: number, k: number): number => get(run[t - 1], i, k), last = run.length;
  if (s.id === 'slope') {
    const angles: number[] = s.data.angles, moved = (i: number, a: number, b: number): number => far([at(a, i, 0), at(a, i, 1), 0], [at(b, i, 0), at(b, i, 1), 0]);
    // Let go: moved 5 cm in 4 s. At half a degree past the angle a right crate goes 0.78 m.
    const near = angles.map((deg, i) => ({ deg, go: moved(i, 60, last) > 0.05 })).filter((x) => x.deg > 20 && x.deg < 30);
    const hold = max(near.filter((x) => !x.go).map((x) => x.deg)), go = Math.min(...near.filter((x) => x.go).map((x) => x.deg));
    const pull = (deg: number): number => {
      const i = angles.indexOf(deg), v = (t: number): number => Math.hypot(at(t, i, 7), at(t, i, 8)), want = G * (Math.sin(deg * RAD) - s.mu * Math.cos(deg * RAD));
      return (100 * Math.abs((v(80) - v(20)) / 1 - want)) / want;
    };
    const want = Math.atan(s.mu) / RAD;
    // The step between the last that held and the first that went; 0 when the true angle is inside it.
    return { 'lets go, degrees off': want >= hold && want <= go ? 0 : Math.min(Math.abs(want - hold), Math.abs(want - go)), 'creep at 15 degrees in 4 s, mm': 1000 * moved(0, 60, last), 'pull at 35 degrees, %': pull(35), 'pull at 45 degrees, %': pull(45) };
  }
  if (s.id === 'bounce') return Object.fromEntries((s.data.es as number[]).map((e, i) => {
    let hit = 1; while (hit < last && !(at(hit, i, 8) >= -1e-3 && hit > 30)) hit++;
    // The top: the highest that speed and place then promise, so that no tick has to fall on it.
    let top = 0; for (let t = hit; t <= Math.min(last, hit + 30); t++) { const v = Math.max(0, at(t, i, 8)); top = Math.max(top, at(t, i, 1) - 0.5 + (v * v) / (2 * G)); }
    return [`first rebound at e=${e}, % of the fall`, (100 * Math.abs(top - s.data.drop * e * e)) / s.data.drop];
  }));
  if (s.id === 'pendulum') {
    const want = barAngles(s), { half: L, thin } = s.data, I = (L * L + thin * thin) / 3;
    const off = want.map((a, k) => { const have = -2 * Math.atan2(at(k + 1, 0, 5), at(k + 1, 0, 6)), d = have - a; return Math.abs(d - 2 * Math.PI * Math.round(d / (2 * Math.PI))) / RAD; });
    const energy = run.map((r) => (r[7] ** 2 + r[8] ** 2 + I * r[12] ** 2) / 2 + G * r[1]);
    return { 'angle after 2 s, degrees': max(off.slice(0, 120)), 'angle after 10 s, degrees': max(off), 'energy lost at 10 s, %': (100 * -Math.min(0, energy[last - 1])) / (G * L), 'energy gained, %': (100 * Math.max(0, max(energy))) / (G * L), 'pin open, mm': 1000 * max(run.map((r) => gap(s, r))) };
  }
  if (s.id === 'limit') {
    const a = run.map((r) => (-2 * Math.atan2(r[5], r[6])) / RAD), stop: number = s.data.stop;
    return { 'past the stop at worst, degrees': Math.max(0, max(a) - stop), 'off the stop in the last second, degrees': max(a.slice(-60).map((x) => Math.abs(x - stop))) };
  }
  if (s.id === 'rope') return Object.fromEntries((s.data.speeds as number[]).flatMap((v, i) => {
    const over = run.map((r) => 1000 * Math.max(0, far(r.slice(N * 2 * i, N * 2 * i + 3), r.slice(N * (2 * i + 1), N * (2 * i + 1) + 3)) - s.data.long)).sort((x, y) => x - y);
    return [[`${v} m/s: longer in the worst 5% of ticks, mm`, over[Math.ceil(0.95 * over.length) - 1]], [`${v} m/s: longer at worst, mm`, over[over.length - 1]]];
  }));
  if (s.id === 'spring') {
    const d = run.map((r) => far(r.slice(0, 3), r.slice(N, N + 3)) - s.data.rest), cross: number[] = [];
    // Each time the spring passes its length at rest, between two ticks on a straight line; the first is half way through the first swing in.
    for (let k = 1; k < d.length; k++) if (d[k - 1] > 0 !== d[k] > 0) cross.push(k + d[k - 1] / (d[k - 1] - d[k]));
    if (cross.length < 3) return { 'period, %': 100, 'swing lost by the end, %': 100, 'swing gained, %': 0 };
    const period = (2 * DT * (cross[cross.length - 1] - cross[0])) / (cross.length - 1), end = max(d.slice(-Math.ceil(s.data.period / DT)).map(Math.abs)), start: number = s.data.start;
    return { 'period, %': (100 * Math.abs(period - s.data.period)) / s.data.period, 'swing lost by the end, %': Math.max(0, 100 * (1 - end / start)), 'swing gained, %': Math.max(0, 100 * (end / start - 1)) };
  }
  if (s.id === 'cart') {
    const want: number = s.data.speed;
    return { 'speed from 2 to 10 s, %': (100 * Math.abs((at(600, 0, 0) - at(120, 0, 0)) / 8 - want)) / want, 'wheel pin open at worst, mm': 1000 * max(run.map((r) => gap(s, r))), 'gone aside, mm': 1000 * Math.abs(at(600, 0, 2)) };
  }
  if (s.id === 'platform') {
    // Where the crate is on the deck: before the turn, and 2 s after it.
    const on = (t: number): number => at(t, 1, 0) - at(t, 0, 0), turn = run.findIndex((_, k) => k > 60 && at(k + 1, 0, 0) < at(k, 0, 0) - 1e-4), { first, second } = s.data;
    if (turn < 0) throw new Error('platform: it did not turn');
    return { 'first slip off by, mm': 1000 * Math.abs(on(turn) + first), 'second slip off by, mm': 1000 * Math.abs(on(turn + 120) - on(turn) - second), 'in the deck or off it, mm': 1000 * max(run.map((_, k) => Math.abs(at(k + 1, 1, 1) - at(k + 1, 0, 1) - 0.5))) };
  }
  if (s.id === 'lift') {
    const off = (t: number): number => max([1, 2, 3].map((i) => Math.abs(at(t, i, 1) - at(t, 0, 1) - (i - 0.25)))), side = (t: number): number => max([1, 2, 3].map((i) => Math.hypot(at(t, i, 0), at(t, i, 2))));
    return { 'off its place on the lift at worst, mm': 1000 * max(run.map((_, k) => off(k + 1))), 'the same in the last second, mm': 1000 * max(run.slice(-60).map((_, k) => off(last - 59 + k))), 'pushed aside, mm': 1000 * side(last) };
  }
  if (s.id === 'doll') {
    const n = dynamics(s).length, low = (r: number[]): number => max(dynamics(s).flatMap((b, i) => [0, 1, 2, 3, 4, 5, 6, 7].map((c) => -point(r, i, b.half.map((h, k) => ((c >> k) & 1 ? h : -h)))[1])));
    return { 'joint open at worst, mm': 1000 * max(run.map((r) => gap(s, r))), 'joint open in the last second, mm': 1000 * max(run.slice(-60).map((r) => gap(s, r))), 'deepest in the floor, mm': 1000 * Math.max(0, max(run.map(low))), 'still moving in the last second, mm/s': 1000 * max(run.slice(-60).map((r) => max(Array.from({ length: n }, (_, i) => Math.hypot(get(r, i, 7), get(r, i, 8), get(r, i, 9)))))) };
  }
  if (s.id === 'motor') {
    const w = run.map((r) => r[12] / RAD), speed: number = s.data.speed;
    return { 'speed at 0.5 s, %': (100 * Math.abs(w[29] - speed / 2)) / (speed / 2), 'speed kept in the last second, %': (100 * max(w.slice(-60).map((x) => Math.abs(x - speed)))) / speed };
  }
  if (s.id === 'pyramid' || s.id === 'rest') {
    const list = dynamics(s), from = (r: number[], i: number): number => Math.hypot(get(r, i, 0) - list[i].at[0], get(r, i, 2) - list[i].at[2]), each = (f: (i: number) => number): number => max(list.map((_, i) => f(i)));
    const end = run[last - 1], out: Errors = { 'top sunk, mm': 1000 * max(run.map((r) => Math.abs(get(r, list.length - 1, 1) - list[list.length - 1].at[1]))), 'moved aside at worst, mm': 1000 * each((i) => from(end, i)) };
    // Left alone for 10 minutes: what still goes on once the first minute is over.
    if (s.id === 'rest') out['crept from minute 1 to 10, mm'] = 1000 * each((i) => far(end.slice(N * i, N * i + 3), run[59].slice(N * i, N * i + 3)));
    out['still moving at the end, mm/s'] = 1000 * each((i) => Math.hypot(get(end, i, 7), get(end, i, 8), get(end, i, 9)));
    return out;
  }
  if (s.id.startsWith('chain')) {
    const list = dynamics(s), m = list.map((b) => (b.density ?? 1) * (b.shape === 'ball' ? (4 / 3) * Math.PI * b.half[0] ** 3 : 8 * b.half[0] * b.half[1] * b.half[2]));
    const I = list.map((b, i) => m[i] * (b.shape === 'ball' ? (flat ? 0.5 : 0.4) * b.half[0] ** 2 : (b.half[0] ** 2 + b.half[1] ** 2) / 3)), fall = m.reduce((a, x, i) => a + x * G * list[i].at[0], 0);
    const energy = run.map((r) => m.reduce((a, x, i) => a + (x * (get(r, i, 7) ** 2 + get(r, i, 8) ** 2 + get(r, i, 9) ** 2) + I[i] * get(r, i, 12) ** 2) / 2 + x * G * get(r, i, 1), 0));
    const open = run.map((r) => gap(s, r));
    return { 'joint open at worst, mm': 1000 * max(open), 'joint open in the last second, mm': 1000 * max(open.slice(-60)), 'energy gained, %': (100 * Math.max(0, max(energy))) / fall };
  }
  if (s.id.startsWith('tower')) {
    const n: number = s.data.n, side = (t: number): number => max(Array.from({ length: n }, (_, i) => Math.hypot(at(t, i, 0), at(t, i, 2))));
    return { 'top sunk, mm': 1000 * max(run.map((r) => Math.abs(get(r, n - 1, 1) - (n - 0.5)))), 'pushed aside, mm': 1000 * max(run.map((_, k) => side(k + 1))), 'still moving in the last second, mm/s': 1000 * max(Array.from({ length: 60 }, (_, k) => max(Array.from({ length: n }, (_, i) => Math.hypot(at(last - k, i, 7), at(last - k, i, 8), at(last - k, i, 9)))))) };
  }
  if (s.id === 'bullet') {
    const n: number = s.data.n;
    return { 'balls through the wall': Array.from({ length: n }, (_, i) => (run.some((r) => get(r, i, 0) > s.data.wall) ? 1 : 0)).reduce((a: number, b) => a + b, 0) };
  }
  throw new Error(`no ruler for ${s.id}`);
}

/** The right answer of a scene, written as a run, where it can be written down; `wrong` bends one thing about it. */
export function truth(id: string, wrong: { mu?: number; e?: number; g?: number; gap?: number; sink?: number; pass?: boolean; creep?: number; past?: number; motor?: number; slip?: number; period?: number } = {}): Run {
  const s = SCENES[id](), list = dynamics(s), g = wrong.g ?? G, run: Run = [];
  const angles = id === 'pendulum' ? barAngles({ ...s, ticks: Math.ceil(s.ticks * Math.sqrt(g / G)) + 1 }) : [];
  for (let k = s.every ?? 1; k <= s.ticks; k += s.every ?? 1) {
    const t = k * DT;
    run.push(list.flatMap((b, i) => {
      let [x, y, z] = b.at, turn = (b.turn ?? 0) * RAD, vx = 0, vy = 0, w = 0;
      if (id === 'slope') {
        const a = Math.max(0, g * (Math.sin(turn) - (wrong.mu ?? s.mu) * Math.cos(turn))), d = (a * t * t) / 2;
        x -= d * Math.cos(turn); y -= d * Math.sin(turn); vx = -a * t * Math.cos(turn); vy = -a * t * Math.sin(turn);
      } else if (id === 'bounce') {
        const e = (s.data.es[i] as number) * (wrong.e ?? 1), T = Math.sqrt((2 * 5) / g), u = t - T;
        if (u < 0) { y = 5.5 - (g * t * t) / 2; vy = -g * t; } else { const v = e * g * T, last = v ? u % ((2 * v) / g) : 0; y = 0.5 + v * last - (g * last * last) / 2; vy = v - g * last; }
      } else if (id === 'pendulum') {
        const f = t * Math.sqrt(g / G) / DT, n = Math.floor(f), p = n ? angles[n - 1] : 0, a = p + (f - n) * (angles[n] - p), L = 2 + (wrong.gap ?? 0), I = (4 + 0.01) / 3 + 4;
        w = -Math.sqrt(Math.max(0, (2 * g * 2 * Math.sin(a)) / I)); turn = -a; x = L * Math.cos(a); y = -L * Math.sin(a); vx = -2 * Math.sin(a) * -w; vy = -2 * Math.cos(a) * -w;
      } else if (id.startsWith('chain')) { if (i > 9) x += wrong.gap ?? 0; }
      else if (id === 'pyramid' || id === 'rest') { x += (wrong.creep ?? 0) * t; vx = wrong.creep ?? 0; y -= wrong.sink ?? 0; }
      else if (id === 'rope') y -= i % 2 ? (wrong.gap ?? 0) : 0;
      else if (id === 'spring') { const u = s.data.start * Math.cos((2 * Math.PI * t) / (s.data.period * (wrong.period ?? 1))); y -= (g * t * t) / 2; x = i ? (s.data.rest + u) / 3 : (-2 * (s.data.rest + u)) / 3; }
      else if (id === 'cart') { x += s.data.speed * (wrong.motor ?? 1) * t; vx = s.data.speed; if (i === 1) x += wrong.gap ?? 0; }
      else if (id === 'platform') {
        // The turn is looked at once a tick: the deck is at 6 m after tick 180 and goes back from there.
        const deck = t <= 3 ? 2 * t : 12 - 2 * t, a = 5 * (wrong.slip ?? 1), u = t - 3, t1 = 2 / a, x3 = 6 - 2 / a, t2 = 4 / a;
        x = i === 0 ? deck : t < t1 ? (a * t * t) / 2 : t <= 3 ? 2 * t - 2 / a : u < t2 ? x3 + 2 * u - (a * u * u) / 2 : x3 + 2 * t2 - (a * t2 * t2) / 2 - 2 * (u - t2);
      } else if (id === 'lift') y += 2 * t - (i ? (wrong.sink ?? 0) : 0);
      else if (id === 'doll') { y -= 2; if (b.name === 'head') y += wrong.gap ?? 0; }
      else if (id === 'motor') { const top = s.data.speed * RAD * (wrong.motor ?? 1); w = Math.min(top, t * s.data.speed * RAD * (wrong.motor ?? 1)); turn = 0; }
      else if (id === 'limit') turn = -((s.data.stop as number) + (wrong.past ?? 0)) * RAD * Math.min(1, t);
      else if (id.startsWith('tower')) y -= (wrong.sink ?? 0) * (i + 1);
      else { x += 200 * t; vx = 200; if (x > 9.85 && !wrong.pass) { x = 9.85; vx = 0; } }
      return [x, y, z, 0, 0, Math.sin(turn / 2), Math.cos(turn / 2), vx, vy, 0, 0, 0, w];
    }));
  }
  return run;
}
