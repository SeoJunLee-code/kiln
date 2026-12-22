// The quality ruler, one process: a scene run on one checkout and backend, measured after every tick from what a game
// sees (each rigid body's pos, quat, vel), never from the solver's own figures. Only `asleep` is asked of the backend.
//   node lab/review-phys/quality.ts --scene ID --backend B [--threads K] [--root DIR] [--variant V] [--seed S] [--series FILE]
// Prints one JSON line of summary values; --series writes the values of every tick as TSV.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bodiesHash, engine, option, pct } from './engine.ts';
import { bodies, pairs, separation, turn } from './geometry.ts';
import { scene, textOf, vary } from './scenes.ts';

const ONE = 65536, DT = 1 / 60, DEG = Math.PI / 180;
/** Speed below which Box2D and Box3D let a body rest, and for how many ticks it has to (b2_timeToSleep, 0.5 s). */
const REST = 0.05;
const s = scene(option('scene')!), backend = option('backend')!;
process.env.KILN_PHYS_THREADS = option('threads', '1');
const variant = option('variant', 'none')!, seed = Number(option('seed', '1'));
const text = vary(textOf(s), variant, seed).replace('physics=rapier', `physics=${backend}`);
const e = await engine(option('root', fileURLToPath(new URL('../..', import.meta.url)))!);
await e.loadBackend(backend);
const w = e.parse(text), num = (c: any, k: string, d = 0): number => (c ? (c[k] as number) / ONE : d);

// ---- the bodies ---------------------------------------------------------------------------------
const free = w.query('rigid') as number[], solid = (w.query('pos', 'box') as number[]).filter((id) => !w.has(id, 'rigid') && (w.has(id, 'solid') || w.has(id, 'body')));
const ids = [...free, ...solid], F = free.length, b = bodies(ids.length, s.dim), slot = new Map(ids.map((id, i) => [id, i]));
const mass = new Float64Array(F), ix = new Float64Array(F), iy = new Float64Array(F), iz = new Float64Array(F), reach = new Float64Array(F);
ids.forEach((id, i) => {
  const x = w.get(id, 'box'), r = w.get(id, 'rigid'), shape = r?.shape ?? 'box';
  b.hx[i] = num(x, 'w') / 2; b.hy[i] = num(x, 'h') / 2; b.hz[i] = num(x, 'd') / 2;
  b.shape[i] = shape === 'ball' ? 1 : shape === 'capsule' ? 2 : 0;
  b.free[i] = i < F ? 1 : 0;
  if (!['box', 'ball', 'capsule'].includes(shape)) throw new Error(`the ruler does not know the shape ${shape}`);
  const t = w.get(id, 'rot'), a = (num(t, 'angle') * DEG) / 2;
  turn(b, i, 0, 0, Math.sin(a), Math.cos(a));
  if (i >= F) return;
  // Mass and inertia as src/rigid.ts and backends/box2d describe a body: the 3D shape's mass, in 2D the outline's inertia.
  const hx = b.hx[i], hy = b.hy[i], hz = b.hz[i], rho = num(r, 'density');
  if (b.shape[i] === 1) { const m = (rho * 4 * Math.PI * hx ** 3) / 3; mass[i] = m; ix[i] = iy[i] = iz[i] = m * hx * hx * (s.dim === 2 ? 0.5 : 0.4); }
  else if (b.shape[i] === 2) {
    const l = Math.max(0, hy - hx), m = rho * (Math.PI * hx * hx * 2 * l + (4 / 3) * Math.PI * hx ** 3), area = 4 * hx * l + Math.PI * hx * hx;
    const mr = (m * 4 * hx * l) / area, mc = m - mr;
    mass[i] = m; iz[i] = (mr * (4 * hx * hx + 4 * l * l)) / 12 + mc * ((hx * hx) / 2 + l * l + (8 * l * hx) / (3 * Math.PI));
  } else { const m = rho * 8 * hx * hy * hz; mass[i] = m; ix[i] = (m * (hy * hy + hz * hz)) / 3; iy[i] = (m * (hx * hx + hz * hz)) / 3; iz[i] = (m * (hx * hx + hy * hy)) / 3; }
  reach[i] = b.shape[i] === 1 ? hx : Math.sqrt(hx * hx + hy * hy + (s.dim === 3 ? hz * hz : 0));
});
const g = [w.gx / ONE, w.gy / ONE, w.gz / ONE];
const raw = new Int32Array(F * 7), was = new Int32Array(F * 7), speed = new Float64Array(F), before = new Float64Array(F);
const VX = new Float64Array(F), VY = new Float64Array(F), VZ = new Float64Array(F), SX = new Float64Array(F), SY = new Float64Array(F), SZ = new Float64Array(F);
const place = (from: number, to: number): void => {
  for (let i = from; i < to; i++) { const p = w.get(ids[i], 'pos'); b.x[i] = num(p, 'x') + b.hx[i]; b.y[i] = num(p, 'y') + b.hy[i]; b.z[i] = num(p, 'z') + b.hz[i]; }
};
place(0, ids.length);
const x0 = b.x.slice(0, F), y0 = b.y.slice(0, F), z0 = b.z.slice(0, F);

// ---- joints: where both ends are in each body's own space, taken from the scene as it starts ------------------------
interface Tie { a: number; to: number; pa: number[]; pb: number[]; fixed: boolean; motor: number }
const at = (i: number, p: number[]): number[] => { const m = b.m, o = 9 * i; return [b.x[i] + m[o] * p[0] + m[o + 1] * p[1] + m[o + 2] * p[2], b.y[i] + m[o + 3] * p[0] + m[o + 4] * p[1] + m[o + 5] * p[2], b.z[i] + m[o + 6] * p[0] + m[o + 7] * p[1] + m[o + 8] * p[2]]; };
const ties: Tie[] = (w.query('joint') as number[]).map((id) => {
  const j = w.get(id, 'joint'), a = slot.get(id)!, to = j.to === 'world' ? -1 : slot.get(w.ids.get(j.to))!, pa = [num(j, 'x'), num(j, 'y'), num(j, 'z')];
  if (j.kind !== 'hinge' && j.kind !== 'fixed') throw new Error(`the ruler does not know the joint ${j.kind}`);
  // Jointed bodies start unturned in every scene here, so the offset in the world is the offset in the body.
  const p = at(a, pa);
  return { a, to, pa, pb: to < 0 ? p : [p[0] - b.x[to], p[1] - b.y[to], p[2] - b.z[to]], fixed: j.kind === 'fixed', motor: num(j, 'power') ? num(j, 'motor') : 0 };
});
const tied = new Set(ties.filter((t) => t.to >= 0).map((t) => Math.min(t.a, t.to) * ids.length + Math.max(t.a, t.to)));
const paced = solid.map((id, k) => ({ id, i: F + k })).filter(({ id }) => w.has(id, 'vel'));

// ---- the run ------------------------------------------------------------------------------------
const COLS = ['tick', 'awake', 'asleep', 'stuck', 'fellAsleep', 'sleepQuiet', 'sleepBesideAwake', 'touching', 'penMax', 'penP99', 'penMean', 'overSlop', 'kinetic', 'potential', 'px', 'py', 'pz', 'jointMax', 'jointMean', 'twistMax', 'motorError', 'speedMax', 'shiftRms', 'shiftMax', 'sinkMean', 'tiltMax', 'low'] as const;
type Row = Record<(typeof COLS)[number], number>;
const rows: Row[] = [], asleep = new Uint8Array(F), lastFast = new Int32Array(F), depth: number[] = [];
const NAMES = ['fall', 'hold', 'slide', 'bounce', 'bullet', 'pendulum', 'weight', 'tower11'], track: Record<string, number[][]> = {};
let bad = 0;
for (let tick = 1; tick <= s.ticks; tick++) {
  e.step(w);
  const link = w.link?.world, r = Object.fromEntries(COLS.map((c) => [c, 0])) as Row;
  r.tick = tick; r.sleepQuiet = NaN;
  let moving = 0, low = 0;
  for (let i = 0; i < F; i++) {
    const id = ids[i], p = w.get(id, 'pos'), q = w.get(id, 'quat'), v = w.get(id, 'vel'), o = 7 * i;
    const now = [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
    let same = tick > 1;
    for (let k = 0; k < 7; k++) { raw[o + k] = now[k]; if (now[k] !== was[o + k]) same = false; was[o + k] = now[k]; }
    b.x[i] = p.x / ONE + b.hx[i]; b.y[i] = p.y / ONE + b.hy[i]; b.z[i] = p.z / ONE + b.hz[i];
    turn(b, i, q.x / ONE, q.y / ONE, q.z / ONE, q.w / ONE);
    VX[i] = v.x / ONE; VY[i] = v.y / ONE; VZ[i] = v.z / ONE; SX[i] = (q.sx / ONE) * DEG; SY[i] = (q.sy / ONE) * DEG; SZ[i] = (q.sz / ONE) * DEG;
    const fast = Math.max(Math.sqrt(VX[i] ** 2 + VY[i] ** 2 + VZ[i] ** 2), Math.sqrt(SX[i] ** 2 + SY[i] ** 2 + SZ[i] ** 2) * reach[i]);
    if (!Number.isFinite(fast) || Math.abs(b.x[i]) > 30000 || Math.abs(b.y[i]) > 30000) bad++;
    const z = link.asleep(id) ? 1 : 0;
    if (z && !asleep[i]) { r.fellAsleep++; const quiet = tick - lastFast[i]; if (!(quiet >= r.sleepQuiet)) r.sleepQuiet = quiet; }
    asleep[i] = z; r.asleep += z;
    // Not moved at all in a tick that began and ended with it moving.
    if (same && before[i] > REST && fast > REST) r.stuck++;
    if (fast > REST) { lastFast[i] = tick; moving++; if (!(p.x & 15)) low++; }
    before[i] = fast; speed[i] = fast; r.speedMax = Math.max(r.speedMax, fast);
    // Energy and momentum. The inertia is taken about each body's own axes.
    const m = mass[i], M = b.m, k = 9 * i;
    const wx = M[k] * SX[i] + M[k + 3] * SY[i] + M[k + 6] * SZ[i], wy = M[k + 1] * SX[i] + M[k + 4] * SY[i] + M[k + 7] * SZ[i], wz = M[k + 2] * SX[i] + M[k + 5] * SY[i] + M[k + 8] * SZ[i];
    r.kinetic += (m * (VX[i] ** 2 + VY[i] ** 2 + VZ[i] ** 2) + ix[i] * wx * wx + iy[i] * wy * wy + iz[i] * wz * wz) / 2;
    r.potential -= m * (g[0] * (b.x[i] - x0[i]) + g[1] * (b.y[i] - y0[i]) + g[2] * (b.z[i] - z0[i]));
    r.px += m * VX[i]; r.py += m * VY[i]; r.pz += m * VZ[i];
    const dx = b.x[i] - x0[i], dz = b.z[i] - z0[i], d2 = dx * dx + dz * dz;
    r.shiftRms += d2; r.shiftMax = Math.max(r.shiftMax, d2); r.sinkMean += (b.y[i] - y0[i]) / F;
    // How far the body's own y axis is from upright, whichever face is up being the same (degrees).
    if (b.shape[i] === 0) r.tiltMax = Math.max(r.tiltMax, Math.acos(Math.min(1, Math.max(Math.abs(M[k + 3]), Math.abs(M[k + 4]), Math.abs(M[k + 5])))) / DEG);
  }
  for (const p of paced) place(p.i, p.i + 1);
  r.awake = F - r.asleep; r.shiftRms = Math.sqrt(r.shiftRms / F); r.shiftMax = Math.sqrt(r.shiftMax); r.low = moving > 500 ? low / moving : 0;
  depth.length = 0;
  pairs(b, 0.01, (i, j) => {
    if (tied.has(Math.min(i, j) * ids.length + Math.max(i, j))) return;
    const d = separation(b, i, j);
    if (d > 0.005) return;
    r.touching++; depth.push(Math.max(0, -d));
    if (d < -0.005) r.overSlop++;
    if (d < 0 && i < F && j < F && asleep[i] !== asleep[j]) r.sleepBesideAwake++;
  });
  if (depth.length) { r.penMax = depth.reduce((x, y) => Math.max(x, y), 0); r.penP99 = pct(depth, 0.99); r.penMean = depth.reduce((x, y) => x + y, 0) / depth.length; }
  let joints = 0;
  for (const t of ties) {
    const p = at(t.a, t.pa), q = t.to < 0 ? t.pb : at(t.to, t.pb), d = Math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
    joints += d; r.jointMax = Math.max(r.jointMax, d);
    if (t.fixed) { let dot = 0; for (let k = 0; k < 9; k++) dot += b.m[9 * t.a + k] * b.m[9 * t.to + k]; r.twistMax = Math.max(r.twistMax, Math.acos(Math.min(1, Math.max(-1, (dot - 1) / 2))) / DEG); }
    if (t.motor) r.motorError = Math.abs(SZ[t.a] / DEG - t.motor) / Math.abs(t.motor);
  }
  if (ties.length) r.jointMean = joints / ties.length;
  rows.push(r);
  if (!s.timed) for (const name of NAMES) { const id = w.ids.get(name); if (id !== undefined) { const i = slot.get(id)!; (track[name] ??= []).push([b.x[i], b.y[i], VX[i], VY[i], SZ[i]]); } }
}

// ---- the summary --------------------------------------------------------------------------------
const col = (c: (typeof COLS)[number]): number[] => rows.map((r) => r[c]), sum = (xs: number[]): number => xs.reduce((x, y) => x + y, 0), max = (xs: number[]): number => Math.max(...xs);
const finite = (xs: number[]): number[] => xs.filter(Number.isFinite), last = rows[rows.length - 1], half = rows.slice(rows.length >> 1);
const total = rows.map((r) => r.kinetic + r.potential);
let gain = 0, floor = total[0];
for (const t of total) { gain = Math.max(gain, t - floor); floor = Math.min(floor, t); }
const out: Record<string, number> = {
  awakeBodyTicks: sum(col('awake')), stuck: sum(col('stuck')), sleepQuietMin: finite(col('sleepQuiet')).length ? Math.min(...finite(col('sleepQuiet'))) : 999,
  sleepBesideAwake: sum(col('sleepBesideAwake')), touchingMean: sum(col('touching')) / rows.length,
  penMax: max(col('penMax')), penP99: max(col('penP99')), penP99Late: pct(half.map((r) => r.penP99), 0.5), penMean: sum(col('penMean')) / rows.length,
  overSlopPairs: sum(col('overSlop')), kineticSum: sum(col('kinetic')), kineticEnd: last.kinetic, energyEnd: total[total.length - 1], energyGain: gain,
  shiftRms: last.shiftRms, shiftMax: max(col('shiftMax')), sinkMean: last.sinkMean, tiltMax: last.tiltMax,
  lowBits: max(rows.slice(5).map((r) => r.low)), bad,
};
if (s.id === 'smash') { const p0 = rows[0].px; out.momentumDrift = Math.max(...rows.map((r) => Math.hypot(r.px - p0, r.py) / Math.abs(p0))); }
if (ties.length) Object.assign(out, { jointMax: max(col('jointMax')), jointMean: sum(col('jointMean')) / rows.length });
if (ties.some((t) => t.fixed)) out.twistMax = max(col('twistMax'));
if (ties.some((t) => t.motor)) out.motorErrorLate = pct(half.map((r) => r.motorError), 0.5);
if (track.fall) {
  // Free fall by n steps of h (speed first, then place) covers g T (T + h) / 2: h, the substep, is read back from it.
  const n = 120, T = n * DT, d = track.fall[n - 1][1];
  out.substepsFall = DT / ((2 * d) / (10 * T) - T);
  const hold = track.hold, slide = track.slide, along = (p: number[], q: number[]): number => Math.hypot(p[0] - q[0], p[1] - q[1]);
  out.holdCreep = along(hold[rows.length - 1], hold[59]);
  // The slide's steady pull, from its speeds at ticks 60 and 120: g (sin - mu cos), mu = sqrt(0.2 x 0.5).
  const v = (p: number[]): number => Math.hypot(p[2], p[3]);
  out.slideError = Math.abs((v(slide[89]) - v(slide[29])) / 1 / (10 * (Math.sin(Math.PI / 6) - Math.sqrt(0.1) * Math.cos(Math.PI / 6))) - 1);
  // The first rebound's height over the fall's (0.8 squared = 0.64 without loss to contact).
  const ys = track.bounce.map((p) => -p[1]), hit = ys.findIndex((y, i) => i > 0 && y > ys[i - 1]);
  out.rebound = (Math.max(...ys.slice(hit)) - 0.5) / 4.5;
  out.bulletPassed = track.bullet.some((p) => p[0] > 420) ? 1 : 0;
  // A swinging bar: its energy (per mass) from the start, relative to the most it can turn into speed.
  const L = 2, I = (4 * 4 + 0.04) / 12, en = track.pendulum.map((p) => (p[2] ** 2 + p[3] ** 2 + I * p[4] ** 2) / 2 - 10 * p[1]);
  out.pendulumLoss = Math.max(...en.map((x) => Math.abs(x))) / (10 * L);
  out.towerLean = Math.hypot(track.tower11[rows.length - 1][0] - 700, 0);
}
if (option('series')) writeFileSync(option('series')!, [COLS.join('\t'), ...rows.map((r) => COLS.map((c) => +r[c].toPrecision(7)).join('\t'))].join('\n') + '\n');
// The free bodies counted and weighed again at the end: none may be gone or lighter.
const weighed = free.reduce((a, id, i) => Math.max(a, Math.abs(w.link.world.mass(id) / mass[i] - 1)), 0);
console.log(JSON.stringify({ scene: s.id, backend, variant, seed, threads: Number(process.env.KILN_PHYS_THREADS), bodies: w.query('rigid').length, massError: +weighed.toPrecision(3), joints: ties.length, hash: bodiesHash([w]), kilnHash: e.hash(w), m: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, +v.toPrecision(6)])) }));
process.exit(0);
