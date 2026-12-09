// W2 (docs/AMBITION-2026-12-08.ko.md): where a tick of drift, floor3d, coins and swarm goes, with
// the engine as it is. For each scene at N and 4N:
//   stages     ms per tick of each stage of step() (sim.ts `probe.at`, as bench/scaling.ts)
//   work       what the tick did, per tick: index queries, grid cells looked in, boxes looked at,
//              boxes that overlapped, trigger tests, pairs; and per query, so that the cost of the
//              spatial index (cells and boxes looked at for each box found) is apart from the rest
//   grid off   the same scene with the grid off (`probe.flat`: every box in one list), its time and
//              whether it ends on the same hash: what the grid is worth here
//   functions  a V8 CPU profile of the ticks, self time by function, the top few
// Nothing here changes what the engine computes. One process, one run per row: the times are
// preliminary on a shared machine (bench/workloads.ts repeats runs; bench/ab.ts compares versions).
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/breakdown.ts [N] [--only drift,coins] [--write]
import { writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { hash, probe, step } from '../src/sim.ts';
import { stageTimes } from './scaling.ts';
import { MAKE as SCENES } from './workloads.ts';

const KEYS = ['queries', 'cells', 'tested', 'found', 'triggers', 'pairs', 'solids', 'moved', 'rebuilt'] as const;
type Key = (typeof KEYS)[number];

function work(scene: string, n: number, ticks: number): Record<Key, number> {
  const w = SCENES[scene](n);
  for (let i = 0; i < 60; i++) step(w);
  const n0 = probe.n as Record<string, number>;
  for (const k of KEYS) n0[k] = 0;
  for (let i = 0; i < ticks; i++) step(w);
  const out = {} as Record<Key, number>;
  for (const k of KEYS) out[k] = (n0[k] ?? 0) / ticks;
  return out;
}

/** The same scene and ticks with the grid off and on: time with it off, and whether both end alike. */
function gridOff(scene: string, n: number, ticks: number): { ms: number; same: boolean } {
  const on = SCENES[scene](n);
  for (let i = 0; i < 60 + ticks; i++) step(on);
  probe.flat = true;
  try {
    const w = SCENES[scene](n);
    for (let i = 0; i < 60; i++) step(w);
    const t0 = performance.now();
    for (let i = 0; i < ticks; i++) step(w);
    return { ms: (performance.now() - t0) / ticks, same: hash(w) === hash(on) };
  } finally {
    probe.flat = false;
  }
}

interface Node { id: number; callFrame: { functionName: string; url: string; lineNumber: number }; hitCount?: number }

async function functions(scene: string, n: number, ticks: number, top: number): Promise<string[]> {
  const w = SCENES[scene](n);
  for (let i = 0; i < 60; i++) step(w);
  const s = new Session();
  s.connect();
  await s.post('Profiler.enable');
  await s.post('Profiler.setSamplingInterval', { interval: 100 });
  await s.post('Profiler.start');
  for (let i = 0; i < ticks; i++) step(w);
  const { profile } = (await s.post('Profiler.stop')) as { profile: { nodes: Node[] } };
  s.disconnect();
  const self = new Map<string, number>();
  let all = 0;
  for (const nd of profile.nodes) {
    const h = nd.hitCount ?? 0;
    if (!h) continue;
    const c = nd.callFrame, file = c.url.replace(/^.*\/(src|bench)\//, '$1/');
    const name = c.functionName === '(garbage collector)' || c.functionName === '(program)' || c.functionName === '(idle)' ? c.functionName : `${c.functionName || '(anonymous)'} ${file}:${c.lineNumber + 1}`;
    self.set(name, (self.get(name) ?? 0) + h);
    all += h;
  }
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, h]) => `${k} ${Math.round((100 * h) / all)}%`);
}

const f = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x >= 0.01 || x === 0 ? x.toFixed(2) : x.toPrecision(1));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv, base = Number(a[2]) || 20000;
  const only = a.includes('--only') ? a[a.indexOf('--only') + 1].split(',') : ['drift', 'floor3d', 'coins', 'swarm'];
  const out: string[] = [];
  const say = (s = ''): void => { console.log(s); out.push(s); };
  for (const scene of only) {
    say(`## ${scene}`);
    say();
    say('| N | ms per tick | stages (ms per tick) | queries | cells per query | boxes looked at per query | boxes found per query | found / looked at | trigger tests | pairs | solids indexed | grid off: ms per tick | grid off: same hash |');
    say('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const n of [base, 4 * base]) {
      const st = stageTimes(SCENES[scene](n), 120);
      const stages = Object.entries(st.ms).filter(([k, v]) => k !== 'tick' && v >= 0.02 * st.ms.tick).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${f(v)}`).join(', ');
      const k = work(scene, n, 60), q = Math.max(k.queries, 1e-9);
      const off = gridOff(scene, n, n > 50000 ? 10 : 30);
      say(`| ${n} | ${f(st.ms.tick)} | ${stages} | ${f(k.queries)} | ${k.queries ? f(k.cells / q) : '-'} | ${k.queries ? f(k.tested / q) : '-'} | ${k.queries ? f(k.found / q) : '-'} | ${k.tested ? `${f((100 * k.found) / k.tested)}%` : '-'} | ${f(k.triggers)} | ${f(k.pairs)} | ${f(k.solids)} | ${f(off.ms)} | ${off.same ? 'yes' : 'NO'} |`);
    }
    say();
    say(`Self time by function at ${base} (V8 sampling profile, 0.1 ms): ${(await functions(scene, base, 120, 8)).join('; ')}`);
    say();
  }
  if (a.includes('--write')) writeFileSync(new URL('BREAKDOWN.md', import.meta.url), `# Where a tick goes (W2)

Generated by \`node --min-semi-space-size=128 --max-semi-space-size=128 bench/breakdown.ts ${base} --write\`.
Node ${process.version.split('.')[0]}, ${cpus()[0]?.model.trim() ?? 'a machine that does not say what it is'}, one thread, no rendering.
The engine as it is: nothing changed to measure it but counters (sim.ts \`probe.n\`: \`cells\`, \`tested\`,
\`found\` are counted in \`gather\`, the one place every index query goes through). "Boxes looked
at" counts each box a query looked at once, also those in the list of boxes too big for the grid.
"Grid off" is \`probe.flat\`: every box in that list, as before the grid (KilnBench B2's ablation).
One run per row on a shared machine: **preliminary** times; the counts do not depend on the machine.

${out.join('\n')}
`);
}
