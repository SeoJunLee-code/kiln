// The physics gate's time limit (bench/physbench/child.ts): a harness process that never exits is killed within
// the limit and reported with the last tick it wrote, instead of holding the CI job for hours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChild, stderrTail, timeoutLine } from '../bench/physbench/child.ts';

// A child that reports three ticks, then blocks in Atomics.wait for good (what a stepping thread does when the
// task it waits for never finishes).
const STUCK = `
const { writeSync } = require('node:fs');
for (let s = 1; s <= 3; s++) writeSync(2, 'tick ' + s + '\\n');
writeSync(2, 'worker 1: RuntimeError: memory access out of bounds\\n');
Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
`;

test('a child that does not exit is killed at the limit and reported with its last tick', () => {
  const r = runChild(process.execPath, ['-e', STUCK], 1500);
  assert.equal(r.timedOut, true);
  assert.ok(r.wallS < 30, `killed after ${r.wallS} s`);
  assert.equal(r.tick, 3);
  assert.match(stderrTail(r), /memory access out of bounds/);
  assert.doesNotMatch(stderrTail(r), /^tick /m);
  assert.equal(timeoutLine('kiln-default-t4/spinner', 4, r, 1500), 'TIMEOUT kiln-default-t4/spinner: 4 threads, stuck in tick 4 (tick 3 done), killed after 2 s');
});

test('a child that exits in time is not marked, and the progress lines are asked for only under a limit', () => {
  const echo = `process.stdout.write(process.env.KILN_BENCH_PROGRESS ?? 'unset')`;
  const timed = runChild(process.execPath, ['-e', echo], 60_000);
  assert.equal(timed.timedOut, false);
  assert.equal(timed.status, 0);
  assert.equal(timed.stdout, '1');
  assert.equal(timed.tick, -1);
  assert.equal(runChild(process.execPath, ['-e', echo]).stdout, process.env.KILN_BENCH_PROGRESS ?? 'unset');
});
