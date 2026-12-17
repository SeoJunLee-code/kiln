// The verdict of mission B3 (the runtime kernel) in one command, measured the way the mission says:
//   1. `bench/crowd.ts 1000000`: drift and fall, each the median of `--runs` fresh processes (crowd.ts's
//      time is the mean of 300 ticks after 120 warm-up ticks), pinned to one core where `taskset` is there.
//      Passes when both are under 16.6 ms per tick.
//   2. W1 (`bench/abw.ts`) against A (a main worktree): no scene more than 1.05x slower at any size, and the
//      collision scenes (fall, floor3d, round, dense, mixed) at 100k at least `--want` times faster (3 to start).
//      Every row must end on one hash on both sides, or the row says the hashes differ (then a reason must be written).
//   node bench/b3.ts [--a DIR [--crowd-a] | --ref origin/main] [--runs 5] [--rounds 5] [--n 1000000] [--core 2] [--want 3]
//                    [--skip-crowd] [--skip-abw] [--json FILE]
// Numbers from a shared cloud machine are preliminary (bench/PROTOCOL.md).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('..', import.meta.url));
const a = process.argv, opt = (k: string): string | undefined => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const runs = Number(opt('--runs') ?? 5), rounds = Number(opt('--rounds') ?? 5), n = Number(opt('--n') ?? 1000000), want = Number(opt('--want') ?? 3);
const hasTaskset = spawnSync('taskset', ['-c', '0', 'true']).status === 0;
const core = hasTaskset ? (opt('--core') ?? '2') : undefined;
const med = (xs: number[]): number => { const s = [...xs].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const out: Record<string, unknown> = { node: process.version, cpu: cpus()[0]?.model.trim(), core: core ?? 'not pinned' };
let failed = false;

/** One fresh process of crowd.ts on `root` for one scene: ms per tick and the hash. */
function crowdOnce(root: string, kind: string): { ms: number; hash: string } {
  const args = ['--min-semi-space-size=128', '--max-semi-space-size=128', join(root, 'bench/crowd.ts'), String(n), '--only', kind, '--quick'];
  const p = core ? spawnSync('taskset', ['-c', core, process.execPath, ...args], { encoding: 'utf8', maxBuffer: 1 << 24 })
    : spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 1 << 24 });
  if (p.status !== 0) throw new Error(`crowd ${kind} ${n}: ${p.stderr.trim().split('\n').slice(-3).join(' ')}`);
  const row = (JSON.parse(p.stdout.trim().split('\n').pop()!) as { row: string }).row.split('|').map((x) => x.trim());
  return { ms: Number(row[3]), hash: row[6] };
}

let A = opt('--a');
if (!a.includes('--skip-crowd')) {
  // With --crowd-a, A (the same main worktree) runs too, in turns with B, so a machine that changes speed touches both alike.
  const withA = a.includes('--crowd-a') && A;
  console.log(`## 1. crowd ${n}: ${runs} fresh processes per scene, ${core ? `core ${core}` : 'not pinned'}${withA ? `, in turns with A ${A}` : ''}\n`);
  console.log(`| scene | runs ms/tick | median | under 16.6 | hash |${withA ? ' A runs | A median | A hash | B/A |' : ''}\n|---|---|---|---|---|${withA ? '---|---|---|---|' : ''}`);
  const crowd: Record<string, unknown> = {};
  for (const kind of ['drift', 'fall']) {
    const rs: { ms: number; hash: string }[] = [], as: { ms: number; hash: string }[] = [];
    for (let r = 0; r < runs; r++) { if (withA) as.push(crowdOnce(A!, kind)); rs.push(crowdOnce(here, kind)); }
    const m = med(rs.map((x) => x.ms)), hashes = [...new Set(rs.map((x) => x.hash))];
    if (m >= 1000 / 60 || hashes.length > 1) failed = true;
    const am = withA ? med(as.map((x) => x.ms)) : NaN, ah = [...new Set(as.map((x) => x.hash))];
    crowd[kind] = { runs: rs.map((x) => x.ms), median: m, hash: hashes.join(' '), ...(withA ? { aRuns: as.map((x) => x.ms), aMedian: am, aHash: ah.join(' ') } : {}) };
    console.log(`| ${kind} | ${rs.map((x) => x.ms.toFixed(1)).join(' ')} | **${m.toFixed(1)}** | ${m < 1000 / 60 ? 'yes' : 'no'} | ${hashes.length === 1 ? hashes[0] : `DIFFERS ${hashes.join(' ')}`} |${withA ? ` ${as.map((x) => x.ms.toFixed(1)).join(' ')} | ${am.toFixed(1)} | ${ah.join(' ')} | ${(m / am).toFixed(2)} |` : ''}`);
  }
  out.crowd = crowd;
}

if (!a.includes('--skip-abw')) {
  if (!A) {
    A = mkdtempSync(join(tmpdir(), 'kiln-b3-'));
    execFileSync('git', ['worktree', 'add', '--detach', A, opt('--ref') ?? 'origin/main'], { cwd: here, stdio: 'ignore' });
  }
  const json = join(mkdtempSync(join(tmpdir(), 'kiln-b3-json-')), 'abw.json');
  console.log(`\n## 2. W1 against ${A}, ${rounds} rounds\n`);
  const args = [join(here, 'bench/abw.ts'), '--a', A, '--sizes', '10000,100000', '--rounds', String(rounds), '--json', json, ...(core ? ['--core', core] : [])];
  const p = spawnSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'inherit', 'inherit'] });
  if (p.status !== 0) throw new Error('abw failed');
  const rows = JSON.parse(execFileSync('cat', [json], { encoding: 'utf8' })) as { scene: string; n: number; ratio: number; aHash: string; bHash: string }[];
  const COLLIDE = ['fall', 'floor3d', 'round', 'dense', 'mixed'];
  const slower = rows.filter((r) => r.ratio > 1.05), changed = rows.filter((r) => r.aHash !== r.bHash);
  const big = rows.filter((r) => r.n === 100000 && COLLIDE.includes(r.scene));
  const short = big.filter((r) => 1 / r.ratio < want);
  console.log(`\nslower than 1.05x: ${slower.length ? slower.map((r) => `${r.scene} ${r.n} ${r.ratio.toFixed(2)}`).join(', ') : 'none'}`);
  console.log(`collision scenes at 100k, A/B (want >= ${want}): ${big.map((r) => `${r.scene} ${(1 / r.ratio).toFixed(2)}x`).join(', ')}`);
  console.log(`hashes that differ (each needs a written reason): ${changed.length ? changed.map((r) => `${r.scene} ${r.n}`).join(', ') : 'none'}`);
  if (slower.length || short.length) failed = true;
  out.abw = { rows, slower: slower.length, short: short.map((r) => r.scene), changed: changed.map((r) => `${r.scene} ${r.n}`) };
}

if (opt('--json')) writeFileSync(opt('--json')!, JSON.stringify(out, null, 1));
console.log(`\nverdict: ${failed ? 'NOT YET' : 'PASS'}`);
