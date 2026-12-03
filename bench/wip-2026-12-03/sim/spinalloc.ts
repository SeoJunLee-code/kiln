// What allocates while a fast bar sweeps pucks shut in with it: the sampling heap profiler's answer, by function.
//   node spinalloc.ts ROOT [quat] [SPIN]
import { Session } from 'node:inspector/promises';
const ROOT = process.argv[2]!, QUAT = process.argv[3] === 'quat', SPIN = Number(process.argv[4] ?? 2400);
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
const { step } = await import(`${ROOT}/src/sim.ts`);
await import(`${ROOT}/src/round.ts`);
const text = `world hz=60
entity bar
  pos 8 9.8
  box 4 0.4
  solid
  ${QUAT ? `quat 0 0 0 1 sz=${SPIN}` : `rot 0 spin=${SPIN}`}
  poly turned
${[[11, 8.6, 0.5], [8.2, 9.1, 0.4], [9.4, 11.2, 0.5], [10.6, 10.9, 0.3], [8.9, 8.4, 0.5], [11.3, 10.4, 0.4]].map(([x, y, s], i) => `entity puck${i}\n  pos ${x} ${y}\n  box ${s} ${s}\n  vel 0 0\n`).join('')}entity l
  pos 7 7
  box 0.5 6
  solid
entity r
  pos 12.5 7
  box 0.5 6
  solid
entity u
  pos 7 7
  box 6 0.5
  solid
entity d
  pos 7 12.5
  box 6 0.5
  solid
`;
const w = parseScene(text).world;
for (let i = 0; i < 3000; i++) step(w);
const s = new Session();
s.connect();
await s.post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true } as any);
for (let i = 0; i < 20000; i++) step(w);
const { profile } = await s.post('HeapProfiler.stopSampling') as any;
const by = new Map<string, number>();
const walk = (n: any): void => { const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-1)[0]}:${n.callFrame.lineNumber + 1}`; by.set(k, (by.get(k) ?? 0) + n.selfSize); for (const c of n.children) walk(c); };
walk(profile.head);
const top = [...by].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log(`${ROOT.split('/').slice(-1)[0]} ${QUAT ? 'quat' : 'rot'} spin=${SPIN}: bytes a tick by function`);
for (const [k, v] of top) console.log(`  ${String(Math.round(v / 20000)).padStart(6)}  ${k}`);
