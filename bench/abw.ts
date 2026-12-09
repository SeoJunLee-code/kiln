// The W1 workloads (bench/workloads.ts) on two versions of the engine taken in turns: A is a git ref
// (default origin/main) checked out in a worktree of its own, B is this checkout. Each run is a fresh
// process (workloads.ts --one), pinned to one core where `taskset` is there, A then B, `rounds` times,
// so a machine that changes speed touches both alike. Per (scene, size): the median over rounds of
// each side's run median, B's time as a share of A's, the spread of each side's run medians, the
// ratio of every round's pair (lowest and highest) and both sides' hashes (a change meant to keep
// results must show one hash on both sides).
//   node bench/abw.ts [--ref origin/main | --a DIR] [--sizes 10000,100000] [--only drift,fall] [--rounds 5] [--ticks 300] [--core 2] [--json FILE]
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKLOADS } from './workloads.ts';

const here = fileURLToPath(new URL('..', import.meta.url));
const FLAGS = ['--expose-gc', '--min-semi-space-size=128', '--max-semi-space-size=128'];
interface One { median: number; p95: number; hash: string; entities: number; allocPerTick: number; heapPerEntity: number }

function once(root: string, scene: string, n: number, ticks: number, core: string | undefined): One {
  const args = [...FLAGS, join(root, 'bench/workloads.ts'), '--one', scene, String(n), String(ticks)];
  const p = core ? spawnSync('taskset', ['-c', core, process.execPath, ...args], { encoding: 'utf8', maxBuffer: 1 << 24 })
    : spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 24 });
  if (p.status !== 0) throw new Error(`${root} ${scene} ${n}: ${p.stderr.trim().split('\n').slice(-3).join(' ')}`);
  return JSON.parse(p.stdout.trim().split('\n').pop()!);
}

const med = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const f = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv, opt = (k: string): string | undefined => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const sizes = (opt('--sizes') ?? '10000,100000').split(',').map(Number), rounds = Number(opt('--rounds') ?? 5), ticks = Number(opt('--ticks') ?? 300);
  const only = opt('--only')?.split(',');
  let A = opt('--a');
  if (!A) {
    A = mkdtempSync(join(tmpdir(), 'kiln-abw-'));
    execFileSync('git', ['worktree', 'add', '--detach', A, opt('--ref') ?? 'origin/main'], { cwd: here, stdio: 'ignore' });
  }
  const hasTaskset = spawnSync('taskset', ['-c', '0', 'true']).status === 0;
  const core = hasTaskset ? (opt('--core') ?? '2') : undefined;
  const out: Record<string, unknown>[] = [];
  console.log(`A ${A}${existsSync(join(A, '.git')) ? '' : ''}, B ${here}, ${rounds} rounds, ${ticks} ticks, ${core ? `core ${core}` : 'not pinned'}`);
  console.log('| scene | entities | A ms/tick | B ms/tick | B/A | A spread | B spread | round ratios | A hash | B hash |\n|---|---|---|---|---|---|---|---|---|---|');
  for (const scenes of Object.values(WORKLOADS)) for (const scene of scenes) {
    if (only && !only.includes(scene)) continue;
    for (const n of sizes) {
      const as: One[] = [], bs: One[] = [];
      for (let r = 0; r < rounds; r++) { as.push(once(A, scene, n, ticks, core)); bs.push(once(here, scene, n, ticks, core)); }
      const am = as.map((x) => x.median), bm = bs.map((x) => x.median), ratios = am.map((x, i) => bm[i] / x);
      const ah = [...new Set(as.map((x) => x.hash))].join(' '), bh = [...new Set(bs.map((x) => x.hash))].join(' ');
      const row = { scene, n, entities: as[0].entities, a: med(am), b: med(bm), ratio: med(bm) / med(am), aSpread: Math.max(...am) - Math.min(...am), bSpread: Math.max(...bm) - Math.min(...bm), lo: Math.min(...ratios), hi: Math.max(...ratios), aHash: ah, bHash: bh, aRuns: am, bRuns: bm, aAlloc: med(as.map((x) => x.allocPerTick)), bAlloc: med(bs.map((x) => x.allocPerTick)), aHeap: med(as.map((x) => x.heapPerEntity)), bHeap: med(bs.map((x) => x.heapPerEntity)) };
      out.push(row);
      console.log(`| ${scene} | ${row.entities} | ${f(row.a)} | ${f(row.b)} | ${row.ratio.toFixed(2)} | ${f(row.aSpread)} | ${f(row.bSpread)} | ${row.lo.toFixed(2)}..${row.hi.toFixed(2)} | ${ah} | ${bh} |`);
    }
  }
  if (opt('--json')) writeFileSync(opt('--json')!, JSON.stringify(out, null, 1));
}
