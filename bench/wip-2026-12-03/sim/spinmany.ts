// Item 2, many cases and the cost. A bar that spins, with pucks scattered within its reach; and bytes allocated a tick.
//   node spinmany.ts [ROOT] [CASES]
// For each case the bar (random size, spin, turned by rot or by quat) and 6 pucks (random sizes) run 180 ticks. Counted as in
// fastspin.ts, against the bar as it stood when each tick began: how often the bar's middle line crossed a puck's middle while
// that was within the bar (nearer its middle than half its length, less a margin).
import v8 from 'node:v8';
const ROOT = process.argv[2] ?? '/home/user/kiln', CASES = Number(process.argv[3] ?? 200);
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
const { step } = await import(`${ROOT}/src/sim.ts`);
await import(`${ROOT}/src/round.ts`);

let seed = 99;
const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
const pick = (lo: number, hi: number, by = 0.05): number => Math.round((lo + rnd() * (hi - lo)) / by) * by;

const make = (quat: boolean, spin: number, len: number, thick: number, pucks: [number, number, number][]): string => `world hz=60
entity bar
  pos ${(10 - len / 2).toFixed(3)} ${(10 - thick / 2).toFixed(3)}
  box ${len} ${thick}
  solid
  ${quat ? `quat 0 0 0 1 sz=${spin}` : `rot 0 spin=${spin}`}
  poly turned
${pucks.map(([x, y, s], i) => `entity puck${i}\n  pos ${x.toFixed(3)} ${y.toFixed(3)}\n  box ${s} ${s}\n  vel 0 0\n`).join('')}`;

const bands: Record<string, { cases: number; crossed: number; laps: number }> = {};
for (let n = 0; n < CASES; n++) {
  const quat = n % 2 === 1, len = pick(2, 8, 0.5), thick = pick(0.2, 1, 0.1), spin = (n % 4 < 2 ? 1 : -1) * pick(60, 4200, 30);
  const pucks: [number, number, number][] = [];
  for (let i = 0; i < 6; i++) { const r = pick(0.4, len / 2 - 0.1), a = rnd() * 2 * Math.PI, s = pick(0.2, 0.8, 0.1); pucks.push([10 + r * Math.cos(a) - s / 2, 10 + r * Math.sin(a) - s / 2, s]); }
  const w = parseScene(make(quat, spin, len, thick, pucks)).world, bar = w.ids.get('bar'), rot = w.get(bar, 'rot'), q = w.get(bar, 'quat');
  const angle = (): number => rot ? (rot.angle / 65536) * Math.PI / 180 : 2 * Math.atan2(q.z, q.w);
  const side0: number[] = [];
  let crossed = 0;
  for (let t = 0; t < 180; t++) {
    const a = angle(), c = Math.cos(a), s = Math.sin(a);
    step(w);
    for (let i = 0; i < 6; i++) {
      const p = w.get(w.ids.get(`puck${i}`), 'pos'), cx = p.x / 65536 + pucks[i][2] / 2 - 10, cy = p.y / 65536 + pucks[i][2] / 2 - 10, side = cy * c - cx * s;
      // The first ticks are left out: a puck that begins inside the bar is put out of it either way.
      if (t > 2 && Math.hypot(cx, cy) < len / 2 - 0.05 && Math.sign(side) !== Math.sign(side0[i])) crossed++;
      side0[i] = side;
    }
  }
  // By how far the bar's end goes in a tick, in thicknesses of the bar.
  const arc = (Math.abs(spin) / 60) * (Math.PI / 180) * (len / 2) / thick, band = arc <= 0.5 ? 'up to 0.5' : arc <= 1 ? '0.5 to 1' : arc <= 4 ? '1 to 4' : arc <= 16 ? '4 to 16' : 'over 16';
  const b = (bands[band] ??= { cases: 0, crossed: 0, laps: 0 });
  b.cases++; b.crossed += crossed; b.laps += Math.abs(spin) / 60 * 180 / 180 * 6;
}
console.log(`engine: ${ROOT}`);
console.log('the bar\'s end goes, a tick   cases   times a puck was crossed   (times the bar came round to a puck\'s bearing)');
for (const k of ['up to 0.5', '0.5 to 1', '1 to 4', '4 to 16', 'over 16']) { const b = bands[k]; if (b) console.log(`  ${(k + ' thick').padEnd(24)} ${String(b.cases).padStart(5)}   ${String(b.crossed).padStart(8)}                   ${Math.round(b.laps)}`); }

// Bytes allocated a tick with a fast bar and 6 pucks that it cannot get rid of (walls all round).
const boxed = (quat: boolean): string => make(quat, 2400, 4, 0.4, [[11, 8.6, 0.5], [8.2, 9.1, 0.4], [9.4, 11.2, 0.5], [10.6, 10.9, 0.3], [8.9, 8.4, 0.5], [11.3, 10.4, 0.4]])
  + `entity l\n  pos 7 7\n  box 0.5 6\n  solid\nentity r\n  pos 12.5 7\n  box 0.5 6\n  solid\nentity u\n  pos 7 7\n  box 6 0.5\n  solid\nentity d\n  pos 7 12.5\n  box 6 0.5\n  solid\n`;
for (const quat of [false, true]) {
  const w = parseScene(boxed(quat)).world;
  for (let i = 0; i < 2000; i++) step(w);
  const p = new v8.GCProfiler();
  p.start();
  const before = process.memoryUsage().heapUsed, t0 = performance.now();
  for (let i = 0; i < 20000; i++) step(w);
  const ms = performance.now() - t0, after = process.memoryUsage().heapUsed;
  let freed = 0;
  for (const s of p.stop().statistics) freed += s.beforeGC.heapStatistics.usedHeapSize - s.afterGC.heapStatistics.usedHeapSize;
  console.log(`a bar turned by ${quat ? 'quat' : 'rot '} at 40 a tick, 6 pucks shut in with it: ${Math.round((after - before + freed) / 20000)} bytes allocated a tick, ${(ms / 20000 * 1000).toFixed(1)} us a tick`);
}
