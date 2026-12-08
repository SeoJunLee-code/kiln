// KilnBench (bench/kilnbench.ts, rules in bench/KILNBENCH.md) keeps running and keeps its
// shape: a result file others compare against must not change form without a new version.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stat } from '../bench/kilnbench.ts';

const bench = fileURLToPath(new URL('../bench/kilnbench.ts', import.meta.url));

test('stat: median, 95th percentile between ranks, spread, and the runs in the order run', () => {
  assert.deepEqual(stat([3, 1, 2]), { median: 2, p95: 2.9, spread: 2, runs: [3, 1, 2] });
  assert.deepEqual(stat([5, 5]), { median: 5, p95: 5, spread: 0, runs: [5, 5] });
  const s = stat(Array.from({ length: 21 }, (_, i) => 20 - i));
  assert.equal(s.median, 10);
  assert.equal(s.p95, 19);
});

test('kilnbench --quick: B1 to B6, N runs of each case with cold and warm apart, a size curve, one ablation pair, the machine and the commit, and no path', { timeout: 180000 }, () => {
  const text = execFileSync(process.execPath, [bench, '--quick'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const r = JSON.parse(text);
  assert.equal(r.kilnbench, '0.2');
  assert.equal(r.quick, true);
  assert.equal(r.runs, 2);
  assert.deepEqual(r.problems, []);
  assert.match(r.commit, /^([0-9a-f]{40}(\+changes)?|unknown)$/);
  assert.deepEqual(Object.keys(r.machine).sort(), ['cores', 'cpu', 'memoryGB', 'os']);
  assert.deepEqual(Object.keys(r.labels), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
  // Every label is either run or said not to be, with why.
  const ran = new Set<string>(r.scenes.map((s: { id: string }) => s.id));
  assert.deepEqual([...ran, ...r.notRun.map((n: { id: string }) => n.id)].sort(), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
  for (const n of r.notRun) assert.ok(n.why && n.name, n.id);
  assert.deepEqual(r.scenes.map((s: { id: string; scene: string; case?: string }) => `${s.id} ${s.scene}${s.case ? ` ${s.case}` : ''}`), [
    'B1 tiny', 'B2 crowd-drift 500', 'B2 crowd-drift 1500', 'B2 crowd-drift 5000', 'B2 crowd-fall 500', 'B2 crowd-fall 1500', 'B2 crowd-fall 5000',
    'B2 solids grid on', 'B2 solids grid off', 'B5 build-bytes', 'B6 solve-examples',
  ]);
  for (const s of r.scenes) {
    assert.ok(r.what[s.scene]?.cold && r.what[s.scene]?.warm, `${s.scene}: what cold and warm mean`);
    for (const k of ['cold', 'warm']) {
      const t = s.times[k];
      assert.deepEqual(Object.keys(t), ['median', 'p95', 'spread', 'runs'], `${s.scene} ${k}`);
      assert.equal(t.runs.length, r.runs);
      assert.ok(t.median > 0 && t.p95 >= t.median && t.spread >= 0, `${s.scene} ${k}`);
    }
  }
  const row = (name: string) => r.scenes.find((s: { scene: string; case?: string }) => `${s.scene}${s.case ? ` ${s.case}` : ''}` === name);
  for (const s of r.scenes.filter((s: { scene: string }) => /^crowd|^solids/.test(s.scene))) assert.match(s.counts.hash, /^[0-9a-f]{8}$/);
  assert.ok(row('crowd-drift 500').times.bytesPerTick >= 0);
  // The size curve and the ablation pair: the grid changes the time, never the state.
  assert.deepEqual(r.curves.map((c: { scene: string; entities: number[] }) => [c.scene, c.entities]), [['crowd-drift', [500, 1500, 5000]], ['crowd-fall', [500, 1500, 5000]]]);
  assert.equal(r.ablations.length, 1);
  assert.equal(r.ablations[0].sameCounts, true);
  assert.equal(row('solids grid off').counts.hash, row('solids grid on').counts.hash);
  assert.ok(r.ablations[0].warmMedianOffOverOn > 1, 'testing every solid is slower than the grid');
  const solve = row('solve-examples');
  assert.equal(solve.counts.solved, solve.counts.examples);
  const bytes = row('build-bytes');
  assert.ok(bytes.counts['lite2d.bytes'] > 0 && bytes.counts['lite3d.bytes'] > bytes.counts['lite2d.bytes']);
  assert.ok(!text.includes(fileURLToPath(new URL('..', import.meta.url))), 'a path of this machine is in the result');
});
