// Simulation LOD, experiment A (docs/AMBITION-2026-12-08.ko.md). Not the engine: the kernel of
// bench/layouts.ts (drift, patrolling agents, falling bodies on static pegs; SoA, flat grid) run
// two ways from the same start:
//   full   every entity every tick (the reference)
//   lod    a player walks a circle through the world. Every 16 ticks each entity is put in a tier by
//          its distance from the player: near (within R1 + a margin) every tick, mid (within R2)
//          every 4th tick, far every 16th, each tier spread over the ticks by id. An entity updated
//          after k ticks catches up the k ticks in one go, by one of two methods:
//     exact    the same result as k single ticks: drift and agents in closed form (an agent's turns
//              at either end of its beat are found by arithmetic, not by stepping), a body by single
//              steps (a fall can meet a peg on any of the k ticks)
//     lumped   one step of k ticks: speed and gravity times k, one landing test at the end, one turn
// Accuracy is measured against the reference: every 60 ticks, the entities near the player (what
// a player could see); and at the end, after every entity has caught up to the last tick, all of
// them: how many are exactly the reference, mean and largest distance from it, the hash.
// Speed is ms per tick (median of chunks) and entity updates per tick.
//   node bench/simlod.ts [--sizes 100000,1000000] [--ticks 960] [--rates 1,4,16]
import { fileURLToPath } from 'node:url';
import { agentStep, bodyStep, BW, csrGrid, fnv, type Grid, ONE, type Scene, scene } from './layouts.ts';

const R1 = 24 * ONE, R2 = 96 * ONE, MARGIN = 8 * ONE, PLAN = 16, SPEED = ONE / 5;

interface State { x: Int32Array; y: Int32Array; vx: Int32Array; vy: Int32Array }
const copy = (s: Scene): State => ({ x: s.x.slice(), y: s.y.slice(), vx: s.vx.slice(), vy: s.vy.slice() });
const T = new Int32Array(4);

/** k single ticks of an agent's beat in closed form: the same as k calls of agentStep. */
function beat(x: number, vx: number, lo: number, hi: number, k: number, out: Int32Array): void {
  while (k > 0 && vx !== 0) {
    // Ticks until a step takes it past the end it walks toward; on that tick it is put on the end and turns.
    const room = vx > 0 ? hi - x : x - lo, v = Math.abs(vx);
    const s = room < 0 ? 1 : Math.floor(room / v) + 1;
    if (s > k) { x += k * vx; k = 0; break; }
    x = vx > 0 ? hi : lo; vx = -vx; k -= s;
  }
  out[0] = x; out[1] = vx;
}

function step(st: State, s: Scene, g: Grid, i: number): void {
  const k = s.kind[i];
  if (k === 0) { st.x[i] += st.vx[i]; st.y[i] += st.vy[i]; } else if (k === 1) { agentStep(st.x[i], st.vx[i], s.lo[i], s.hi[i], T); st.x[i] = T[0]; st.vx[i] = T[1]; } else { bodyStep(g, s, st.x[i], st.y[i], st.vx[i], st.vy[i], T); st.x[i] = T[0]; st.y[i] = T[1]; st.vx[i] = T[2]; st.vy[i] = T[3]; }
}

/** k ticks of entity i at once. */
function catchUp(st: State, s: Scene, g: Grid, i: number, k: number, exact: boolean): void {
  if (k === 1) return step(st, s, g, i);
  const kind = s.kind[i];
  if (kind === 0) { st.x[i] += k * st.vx[i]; st.y[i] += k * st.vy[i]; return; }
  if (kind === 1) {
    if (exact) beat(st.x[i], st.vx[i], s.lo[i], s.hi[i], k, T);
    else agentStep(st.x[i] + (k - 1) * st.vx[i], st.vx[i], s.lo[i], s.hi[i], T);
    st.x[i] = T[0]; st.vx[i] = T[1];
    return;
  }
  if (exact) {
    // Free fall in closed form when nothing can be met on the way: no turn at the world's sides, no peg in the
    // region swept from here to k ticks on, the floor not reached. Otherwise single steps.
    const x = st.x[i], vx = st.vx[i], y = st.y[i], vy = st.vy[i], xk = x + k * vx, vyk = vy + k * 546;
    const yk = y + k * vy + 546 * ((k * (k + 1)) / 2), max = s.floor - BW;
    const lo = Math.min(x, xk), hi = Math.max(x, xk), top = Math.min(y, yk), bottom = Math.max(y, yk);
    if (vy >= 0 && lo >= 0 && hi <= max && bottom + BW <= s.floor - BW && !g.any!(lo, top, hi + BW, bottom + BW, s.pegs)) {
      st.x[i] = xk; st.y[i] = yk; st.vy[i] = vyk;
      return;
    }
    // Sliding on the floor: each tick gravity is taken away again by the floor. Exact while no peg is in the strip it slides along.
    if (vy === 0 && y === s.floor - BW) {
      beat(x, vx, 0, max, k, T);
      const a = Math.min(x, T[0]), b = Math.max(x, T[0]);
      if (!g.any!(a, y, b + BW, y + BW + 1, s.pegs)) { st.x[i] = T[0]; st.vx[i] = T[1]; return; }
    }
    for (let j = 0; j < k; j++) step(st, s, g, i);
    return;
  }
  // Lumped: k ticks of speed and gravity, one landing test.
  const vy = st.vy[i] + k * 546, y = st.y[i] + k * st.vy[i] + Math.floor((546 * k * (k + 1)) / 2);
  bodyStep(g, s, st.x[i] + (k - 1) * st.vx[i], y - vy, st.vx[i], vy - 546, T);
  st.x[i] = T[0]; st.y[i] = T[1]; st.vx[i] = T[2]; st.vy[i] = T[3];
}

function player(s: Scene, t: number): [number, number] {
  const c = (s.width * ONE) / 2, r = (s.width * ONE) / 4, a = (t * SPEED) / r;
  return [Math.round(c + r * Math.cos(a)), Math.round(c + r * Math.sin(a))];
}

interface Result { ms: number; updates: number; near: { max: number; mean: number; stale: number; seen: number }; end: { exact: number; mean: number; max: number }; hash: string }

function run(s: Scene, ticks: number, rates: number[] | null, exact: boolean, ref?: State[]): { st: State; snaps: State[]; r: Result } {
  const g = csrGrid(s.pegs, s.width), st = copy(s), n = s.n, done = new Int32Array(n);
  const tierOf = new Uint8Array(n), lists: Int32Array[][] = [], snaps: State[] = [];
  let updates = 0, nearMax = 0, nearSum = 0, nearN = 0, stale = 0;
  const ms: number[] = [];
  const plan = (t: number): void => {
    const [px, py] = player(s, t), count = rates!.map((r) => new Int32Array(r));
    for (let i = 0; i < n; i++) {
      // How far it could get before it is planned again (and updated in its tier): its speed decides as much as where it is.
      const reach = (Math.abs(st.vx[i]) + Math.abs(st.vy[i]) + 546 * (PLAN + 16)) * (PLAN + 16);
      const d = Math.max(Math.abs(st.x[i] - px), Math.abs(st.y[i] - py)) - reach;
      const tier = d < R1 + MARGIN ? 0 : d < R2 ? 1 : 2;
      tierOf[i] = tier;
      count[tier][i % rates![tier]]++;
    }
    for (let k = 0; k < 3; k++) { lists[k] = Array.from(count[k], (c) => new Int32Array(c)); count[k].fill(0); }
    for (let i = 0; i < n; i++) { const k = tierOf[i], p = i % rates![k]; lists[k][p][count[k][p]++] = i; }
  };
  let t0 = performance.now();
  for (let t = 0; t < ticks; t++) {
    if (!rates) { for (let i = 0; i < n; i++) step(st, s, g, i); updates += n; }
    else {
      if (t % PLAN === 0) plan(t);
      for (let k = 0; k < 3; k++) {
        const list = lists[k][t % rates[k]];
        for (let j = 0; j < list.length; j++) { const i = list[j]; catchUp(st, s, g, i, t + 1 - done[i], exact); done[i] = t + 1; }
        updates += list.length;
      }
    }
    if ((t + 1) % 30 === 0) { ms.push((performance.now() - t0) / 30); t0 = performance.now(); }
    if ((t + 1) % 60 === 0) {
      if (!rates) snaps.push({ x: st.x.slice(), y: st.y.slice(), vx: st.vx.slice(), vy: st.vy.slice() });
      else if (ref) {
        // Entities within R1 of the player now, which the lod run keeps current every tick.
        const r = ref[(t + 1) / 60 - 1], [px, py] = player(s, t);
        for (let i = 0; i < n; i++) {
          if (Math.max(Math.abs(r.x[i] - px), Math.abs(r.y[i] - py)) >= R1) continue;
          const e = done[i] === t + 1 ? Math.hypot(st.x[i] - r.x[i], st.y[i] - r.y[i]) / ONE : NaN;
          if (Number.isNaN(e)) { stale++; continue; }
          nearMax = Math.max(nearMax, e); nearSum += e; nearN++;
        }
      }
    }
  }
  // The end: everyone caught up to the last tick.
  if (rates) for (let i = 0; i < n; i++) if (done[i] < ticks) { catchUp(st, s, g, i, ticks - done[i], exact); done[i] = ticks; }
  ms.sort((a, b) => a - b);
  return { st, snaps, r: { ms: ms[ms.length >> 1], updates: updates / ticks, near: { max: nearMax, mean: nearN ? nearSum / nearN : 0, stale, seen: nearN + stale }, end: { exact: 0, mean: 0, max: 0 }, hash: fnv((i, o) => { o[0] = st.x[i]; o[1] = st.y[i]; o[2] = st.vx[i]; o[3] = st.vy[i]; }, n) } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv, opt = (k: string): string | undefined => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const sizes = (opt('--sizes') ?? '100000,1000000').split(',').map(Number), ticks = Number(opt('--ticks') ?? 960), rates = (opt('--rates') ?? '1,4,16').split(',').map(Number);
  console.log(`rates near/mid/far ${rates.join('/')}, near within ${R1 / ONE} units (+${MARGIN / ONE} when planning), mid within ${R2 / ONE}, replanned every ${PLAN} ticks, ${ticks} ticks`);
  console.log('| entities | run | ms per tick, median | entity updates per tick | near the player: largest error, mean (units) | at the end: exactly the reference | mean error | largest error | hash |\n|---|---|---|---|---|---|---|---|---|');
  for (const n of sizes) {
    const s = scene(n), full = run(s, ticks, null, true);
    console.log(`| ${n} | full | ${full.r.ms.toFixed(2)} | ${Math.round(full.r.updates)} | - | - | - | - | ${full.r.hash} |`);
    for (const exact of [true, false]) {
      const l = run(s, ticks, rates, exact, full.snaps);
      let same = 0, sum = 0, max = 0;
      for (let i = 0; i < n; i++) {
        const e = Math.hypot(l.st.x[i] - full.st.x[i], l.st.y[i] - full.st.y[i]) / ONE;
        if (e === 0 && l.st.vx[i] === full.st.vx[i] && l.st.vy[i] === full.st.vy[i]) same++;
        sum += e; max = Math.max(max, e);
      }
      const nm = `${l.r.near.max.toFixed(3)}, ${l.r.near.mean.toFixed(4)}; ${l.r.near.stale} of ${l.r.near.seen} looks were stale`;
      console.log(`| ${n} | lod ${exact ? 'exact' : 'lumped'} | ${l.r.ms.toFixed(2)} (${(full.r.ms / l.r.ms).toFixed(1)}x) | ${Math.round(l.r.updates)} | ${nm} | ${((100 * same) / n).toFixed(2)}% | ${(sum / n).toFixed(3)} | ${max.toFixed(1)} | ${l.r.hash}${l.r.hash === full.r.hash ? ' (same)' : ''} |`);
    }
  }
}
