// KilnBench (bench/kilnbench.ts, rules in bench/KILNBENCH.md) keeps running and keeps its
// shape: a result file others compare against must not change form without a new version.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const bench = fileURLToPath(new URL('../bench/kilnbench.ts', import.meta.url));

test('kilnbench --quick: four scenes, counts and times, the machine and the commit, and no path or host name', { timeout: 120000 }, () => {
  const text = execFileSync(process.execPath, [bench, '--quick'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const r = JSON.parse(text);
  assert.equal(r.kilnbench, '0.1');
  assert.equal(r.quick, true);
  assert.match(r.commit, /^([0-9a-f]{40}(\+changes)?|unknown)$/);
  assert.deepEqual(Object.keys(r.machine).sort(), ['cores', 'cpu', 'memoryGB', 'os']);
  assert.deepEqual(r.scenes.map((s: { scene: string }) => s.scene), ['crowd-drift', 'crowd-fall', 'solve-examples', 'build-bytes']);
  for (const s of r.scenes) assert.ok(s.counts && s.times, s.scene);
  const [drift, fall, solve, bytes] = r.scenes;
  for (const c of [drift, fall]) assert.match(c.counts.hash, /^[0-9a-f]{8}$/);
  assert.equal(solve.counts.solved, solve.counts.examples);
  assert.ok(bytes.counts['lite2d.bytes'] > 0 && bytes.counts['lite3d.bytes'] > bytes.counts['lite2d.bytes']);
  assert.ok(!text.includes(fileURLToPath(new URL('..', import.meta.url))), 'a path of this machine is in the result');
});
