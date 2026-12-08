// KilnBench v0.2, the headless part: scenes anyone can run with Node alone, by the rules of
// bench/KILNBENCH.md, labelled B1 to B6 as in docs/NEXTGEN-2026-12-07.ko.md (B3 and B4 need a
// browser and a GPU, or streaming, and are listed as not run). Each case runs N times, each run in
// a new process (bench/kilnrun.ts), so that its cold part is truly cold; the runs of all cases
// take turns, so that a machine that changes speed touches every case alike. Counts must be the
// same in every run and on every machine at the same commit; times are compared only between
// results whose conditions match.
//
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts            full run, JSON on stdout
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts --out FILE  and written to FILE
//   ... --runs N                                                                           N runs of each case (default 5)
//   node bench/kilnbench.ts --quick                                                        small sizes, a check that it runs (not a result)
//
// The machine is described by what Node can see (CPU model and cores, memory, OS); no host
// name, user name or path is written. Add what Node cannot see (power mode, other load) by hand.
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { Case, Run } from './kilnrun.ts';
import { settle, pace } from './settle.ts';

export const VERSION = '0.2';
const root = fileURLToPath(new URL('..', import.meta.url));
const runner = fileURLToPath(new URL('kilnrun.ts', import.meta.url));
const arg = (name: string): string | undefined => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const quick = process.argv.includes('--quick');
const out = arg('--out');
const RUNS = Math.max(2, Number(arg('--runs')) || (quick ? 2 : 5));

/** The six kinds of benchmark of document G. */
export const LABELS = { B1: 'tiny scene', B2: 'CPU-heavy', B3: 'GPU-heavy', B4: 'streaming world', B5: 'asset-heavy', B6: 'agent task' } as const;
type Id = keyof typeof LABELS;
const NOT_RUN: { id: Id; why: string }[] = [
  { id: 'B3', why: 'needs a browser and a GPU (bench/draw3d.ts); the rules for those are not written yet' },
  { id: 'B4', why: 'Kiln does not stream a world' },
];

/** The median, the 95th percentile (between ranks, as most tools do; with few runs it lies near the slowest), max - min, and every run in the order run. */
export interface Stat { median: number; p95: number; spread: number; runs: number[] }
const round = (x: number): number => Number(x.toFixed(3));
export function stat(xs: number[]): Stat {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  const rank = (p: number): number => { const r = p * (n - 1), lo = Math.floor(r); return s[lo] + (s[Math.min(n - 1, lo + 1)] - s[lo]) * (r - lo); };
  return { median: round(rank(0.5)), p95: round(rank(0.95)), spread: round(s[n - 1] - s[0]), runs: xs.map(round) };
}

interface Plan { id: Id; scene: string; case?: string; unit: string; cold: string; warm: string; run: Case }
function plans(): Plan[] {
  const sizes = quick ? [500, 1500, 5000] : [10000, 30000, 100000];
  const solids = quick ? 1000 : 10000;
  const tick = { unit: 'ms per tick', cold: 'the first 120 ticks of a world just made, in a new process', warm: 'the 300 ticks after' };
  const p: Plan[] = [{ id: 'B1', scene: 'tiny', unit: 'ms', cold: 'from asking for the engine to the end of the first tick of examples/bounce.kiln, in a new process', warm: 'reading the scene again and its first tick (median of 11)', run: { scene: 'tiny' } }];
  for (const scene of ['crowd-drift', 'crowd-fall']) {
    for (const n of sizes) p.push({ id: 'B2', scene, case: String(n), ...tick, run: { scene, entities: n } });
  }
  for (const flat of [false, true]) p.push({ id: 'B2', scene: 'solids', case: flat ? 'grid off' : 'grid on', ...tick, run: { scene: 'solids', entities: solids, flat } });
  p.push({ id: 'B5', scene: 'build-bytes', unit: 'ms', cold: 'building the 2D Lite, 3D Lite and Standard games, the first time in a new process', warm: 'building them again', run: { scene: 'build-bytes' } });
  p.push({ id: 'B6', scene: 'solve-examples', unit: 's', cold: '`solve` on every example in one thread, the first time in a new process', warm: 'all of them again', run: { scene: 'solve-examples' } });
  for (const x of p) x.run.quick = quick;
  return p;
}

function once(c: Case): Run {
  const r = spawnSync(process.execPath, [...process.execArgv, runner, JSON.stringify(c)], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`kilnbench: ${JSON.stringify(c)} failed\n${r.stderr}`);
  return JSON.parse(r.stdout) as Run;
}

function commit(): string {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim() !== '';
    return dirty ? `${head}+changes` : head;
  } catch { return 'unknown'; }
}

export async function kilnbench(): Promise<object> {
  const warmUp = quick ? { burst: pace(), before: pace() } : settle();
  const ps = plans();
  const runs: Run[][] = ps.map(() => []);
  // Run r of every case, then run r + 1: the cases take turns.
  for (let r = 0; r < RUNS; r++) {
    ps.forEach((p, i) => runs[i].push(once({ ...p.run, alloc: r === 0 && p.run.entities !== undefined })));
  }
  const after = pace();
  const problems: string[] = [];
  const scenes = ps.map((p, i) => {
    const rs = runs[i], first = JSON.stringify(rs[0].counts);
    rs.forEach((r, k) => { if (JSON.stringify(r.counts) !== first) problems.push(`${p.id} ${p.scene}${p.case ? ` ${p.case}` : ''}: run ${k + 1} counted ${JSON.stringify(r.counts)}, run 1 ${first}`); });
    const times: Record<string, unknown> = { unit: p.unit, cold: stat(rs.map((r) => r.cold)), warm: stat(rs.map((r) => r.warm)) };
    if (rs[0].bytesPerTick !== undefined) times.bytesPerTick = rs[0].bytesPerTick;
    return { id: p.id, scene: p.scene, ...(p.case ? { case: p.case } : {}), counts: rs[0].counts, times };
  });
  const rows = (scene: string) => scenes.filter((s) => s.scene === scene);
  const warmMedian = (s: (typeof scenes)[number]): number => (s.times.warm as Stat).median;
  const curves = ['crowd-drift', 'crowd-fall'].map((scene) => ({
    id: 'B2', scene, unit: 'ms per tick', entities: rows(scene).map((s) => Number(s.case)), warmMedian: rows(scene).map(warmMedian),
  }));
  const [on, off] = rows('solids');
  const ablations = [{
    id: 'B2', scene: 'solids', what: 'the grid of the solid index (src/sim.ts probe.flat): off, every query tests every solid',
    on: on.case, off: off.case, sameCounts: JSON.stringify(on.counts) === JSON.stringify(off.counts),
    warmMedianOffOverOn: round(warmMedian(off) / warmMedian(on)),
  }];
  if (!ablations[0].sameCounts) problems.push('B2 solids: the grid off and on end in different states');
  return {
    kilnbench: VERSION,
    quick,
    date: new Date().toISOString().slice(0, 10),
    commit: commit(),
    node: process.version,
    machine: { cpu: cpus()[0]?.model.trim() ?? 'unknown', cores: cpus().length, memoryGB: Math.round(totalmem() / 2 ** 30), os: `${platform()} ${release()}` },
    flags: process.execArgv.join(' '),
    pace: { burstMs: Math.round(warmUp.burst), beforeMs: Math.round(warmUp.before), afterMs: Math.round(after) },
    runs: RUNS,
    labels: LABELS,
    what: Object.fromEntries(ps.map((p) => [p.scene, { unit: p.unit, cold: p.cold, warm: p.warm }])),
    scenes,
    curves,
    ablations,
    notRun: NOT_RUN.map((n) => ({ ...n, name: LABELS[n.id] })),
    problems,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await kilnbench() as { problems: string[] };
  const result = JSON.stringify(r, null, 2) + '\n';
  process.stdout.write(result);
  if (out) writeFileSync(out, result);
  if (r.problems.length) { process.stderr.write(r.problems.map((p) => `kilnbench: ${p}\n`).join('')); process.exitCode = 1; }
}
