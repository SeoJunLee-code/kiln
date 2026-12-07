// KilnBench v0.1, the headless part: four scenes anyone can run with Node alone, by the rules
// of bench/KILNBENCH.md. Each scene gives counts, which must be the same on every machine at
// the same commit, and times, which are compared only between runs on one machine.
//
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts            full run, JSON on stdout
//   node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts --out FILE  and written to FILE
//   node bench/kilnbench.ts --quick                                                        small sizes, a check that it runs (not a result)
//
// The machine is described by what Node can see (CPU model and cores, memory, OS); no host
// name, user name or path is written. Add what Node cannot see (power mode, other load) by hand.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { hash, step } from '../src/sim.ts';
import { median } from './alloc.ts';
import { crowd } from './crowd.ts';
import type { Kind } from './crowd.ts';
import { settle, pace } from './settle.ts';

export const VERSION = '0.1';
const root = fileURLToPath(new URL('..', import.meta.url));
const quick = process.argv.includes('--quick');
const at = process.argv.indexOf('--out');
const out = at >= 0 ? process.argv[at + 1] : undefined;
const RUNS = quick ? 1 : 3;

export interface SceneResult { scene: string; counts: Record<string, number | string>; times: Record<string, number | number[]> }
const mid = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const round = (x: number, places = 2): number => Number(x.toFixed(places));

/** crowd-drift and crowd-fall: ms per tick (median of the runs) and bytes allocated per tick; the hash after 420 ticks. */
function crowdScene(kind: Kind, count: number): SceneResult {
  const times: number[] = [];
  let h = '', bytes = 0;
  for (let r = 0; r < RUNS; r++) {
    const w = crowd(count, kind);
    for (let i = 0; i < 120; i++) step(w);
    const t0 = performance.now();
    for (let i = 0; i < 300; i++) step(w);
    times.push((performance.now() - t0) / 300);
    if (r > 0) continue;
    h = hash(w);
    bytes = median(() => { for (let i = 0; i < 20; i++) step(w); }, 20, quick ? 3 : 11);
  }
  return { scene: `crowd-${kind}`, counts: { entities: count, ticks: 420, hash: h }, times: { msPerTick: round(mid(times)), msPerTickRuns: times.map((t) => round(t)), bytesPerTick: bytes } };
}

/** solve-examples: states searched for every example (exact), and seconds for all of them, in one thread (the answer is the same in any number). */
async function solveScene(): Promise<SceneResult> {
  const dir = join(root, 'examples');
  let names = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort();
  const rapier = existsSync(join(root, 'backends/rapier/node_modules'));
  if (!rapier) names = names.filter((f) => !/physics=rapier/.test(readFileSync(join(dir, f), 'utf8')));
  if (quick) names = names.slice(0, 3);
  const counts: Record<string, number | string> = { examples: names.length, rapier: rapier ? 'yes' : 'no' };
  const seconds: number[] = [];
  let solved = 0, states = 0;
  for (let r = 0; r < RUNS; r++) {
    const t0 = performance.now();
    for (const f of names) {
      const res = await command('solve', { file: join(dir, f), threads: 1 });
      const won = /ok solved tick=(\d+) states=(\d+)/.exec(res.text);
      if (r > 0) continue;
      if (won) { solved++; states += Number(won[2]); counts[`states.${f.slice(0, -5)}`] = Number(won[2]); }
      else counts[`states.${f.slice(0, -5)}`] = 'unsolved';
    }
    seconds.push((performance.now() - t0) / 1000);
  }
  return { scene: 'solve-examples', counts: { ...counts, solved, statesTotal: states }, times: { secondsAll: round(mid(seconds)), secondsAllRuns: seconds.map((t) => round(t)) } };
}

/** build-bytes: engine bytes of a built 2D Lite, 3D Lite and Standard game, what each sends gzipped, and its manifest hash (the same on every OS). Counts only. */
function bytesScene(): SceneResult {
  const game = (files: string[]): string => {
    const d = mkdtempSync(join(tmpdir(), 'kilnbench-game-'));
    for (const f of files) copyFileSync(join(root, 'examples', f), join(d, f));
    return d;
  };
  const made: string[] = [];
  const size = (dir: string, scene: string): { engineBytes: number; engineGzip: number; manifest: string } => {
    const o = mkdtempSync(join(tmpdir(), 'kilnbench-out-'));
    made.push(o);
    const b = build(join(dir, scene), o);
    return { engineBytes: b.engineBytes, engineGzip: b.engineGzip, manifest: b.manifest };
  };
  const counts: Record<string, number | string> = {};
  const d2 = game(['maze.kiln', 'platformer.kiln', 'hero.svg']), d3 = game(['arena3d.kiln', 'gem.obj']);
  made.push(d2, d3);
  for (const [name, s] of [['lite2d', size(d2, 'maze.kiln')], ['lite3d', size(d3, 'arena3d.kiln')]] as const) {
    counts[`${name}.bytes`] = s.engineBytes;
    counts[`${name}.gzip`] = s.engineGzip;
    counts[`${name}.manifest`] = s.manifest;
  }
  if (existsSync(join(root, 'backends/rapier/node_modules'))) {
    const s = size(join(root, 'examples'), 'tumble3d.kiln');
    counts['standard.bytes'] = s.engineBytes;
    counts['standard.gzip'] = s.engineGzip;
    counts['standard.manifest'] = s.manifest;
  }
  for (const d of made) rmSync(d, { recursive: true, force: true });
  return { scene: 'build-bytes', counts, times: {} };
}

function commit(): string {
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim() !== '';
    return dirty ? `${head}+changes` : head;
  } catch { return 'unknown'; }
}

export async function kilnbench(): Promise<object> {
  const warm = quick ? { burst: pace(), before: pace() } : settle();
  const scenes: SceneResult[] = [];
  const n = quick ? 2000 : 100000;
  scenes.push(crowdScene('drift', n));
  scenes.push(crowdScene('fall', n));
  scenes.push(await solveScene());
  scenes.push(bytesScene());
  const after = pace();
  return {
    kilnbench: VERSION,
    quick,
    date: new Date().toISOString().slice(0, 10),
    commit: commit(),
    node: process.version,
    machine: { cpu: cpus()[0]?.model.trim() ?? 'unknown', cores: cpus().length, memoryGB: Math.round(totalmem() / 2 ** 30), os: `${platform()} ${release()}` },
    flags: process.execArgv.join(' '),
    pace: { burstMs: Math.round(warm.burst), beforeMs: Math.round(warm.before), afterMs: Math.round(after) },
    runs: RUNS,
    scenes,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = JSON.stringify(await kilnbench(), null, 2) + '\n';
  process.stdout.write(result);
  if (out) writeFileSync(out, result);
}
