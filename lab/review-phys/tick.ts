// One timing process: a scene's whole Kiln tick (`step`: sync, solver, mirrors, rules) on one checkout and backend.
//   node lab/review-phys/tick.ts --scene ID --backend B [--threads K] [--root DIR] [--variant V] [--seed S] [--read]
// Prints one JSON line. Tick 1 (it makes every body) is not among the timed ones but is given apart, as is everything before it.
// --read: after each step every rigid body's place is read inside the timer too (work put off until something reads is then counted).
import { fileURLToPath } from 'node:url';
import { bodiesHash, engine, flag, median, option, pct, r4, usage } from './engine.ts';
import { scene, textOf, vary } from './scenes.ts';

const s = scene(option('scene')!), backend = option('backend')!, threads = Number(option('threads', '1'));
const born = Number(process.env.REVIEW_SPAWNED ?? 0) || performance.timeOrigin;
process.env.KILN_PHYS_THREADS = String(threads);
const text = vary(textOf(s), option('variant', 'none')!, Number(option('seed', '1'))).replace('physics=rapier', `physics=${backend}`);

const t0 = performance.now();
const e = await engine(option('root', fileURLToPath(new URL('../..', import.meta.url)))!);
await e.loadBackend(backend);
const t1 = performance.now();
const ws = Array.from({ length: s.envs }, () => e.parse(text));
const t2 = performance.now();
for (const w of ws) e.step(w);
const t3 = performance.now(), startMs = performance.timeOrigin + t3 - born;
const ids = ws.map((w) => w.query('rigid') as number[]), read = flag('read');
const ms = new Float64Array(s.ticks - 1), cpu = process.cpuUsage();
let sum = 0;
const loop = performance.now();
for (let k = 0; k < ms.length; k++) {
  const t = performance.now();
  for (const w of ws) e.step(w);
  if (read) ws.forEach((w, i) => { for (const id of ids[i]) { const p = w.get(id, 'pos'); sum += p.x + p.y + p.z; } });
  ms[k] = performance.now() - t;
}
const wall = performance.now() - loop, used = process.cpuUsage(cpu);
console.log(JSON.stringify({
  scene: s.id, backend, threads, variant: option('variant', 'none'), read, ok: true, bodies: ids.reduce((a, x) => a + x.length, 0), ticks: s.ticks,
  p95: r4(pct(ms, 0.95)), busyP95: r4(pct(ms.subarray(0, (s.busy ?? s.ticks) - 1), 0.95)), p50: r4(median(ms)), mean: r4(wall / ms.length), max: r4(Math.max(...ms)),
  loadMs: r4(t1 - t0), parseMs: r4(t2 - t1), firstTickMs: r4(t3 - t2), startMs: r4(startMs), cpuMsPerTick: r4((used.user + used.system) / 1000 / ms.length),
  ...usage(), hash: bodiesHash(ws), kilnHash: e.hash(ws[0]), sum: read ? sum : undefined,
}));
process.exit(0);
