// N10: the rule that picks a WebGPU frame's graphics settings from the GPU's clock (web/mesh.ts
// `tune`). The browser side (the renderer follows it, a picture that is checked does not) is in
// tests/frames.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quality, STEPS, tune, TUNE } from '../web/mesh.ts';

const { BUDGET, WINDOW, SETTLE, RETRY } = TUNE;
/** Feed `n` readings of `ms`; the steps it went through, in order. */
const feed = (q: ReturnType<typeof quality>, ms: number, n: number): number[] => {
  const went: number[] = [];
  for (let i = 0; i < n; i++) if (tune(q, ms)) went.push(q.step);
  return went;
};

test('tune: the steps go from best to cheapest', () => {
  for (let i = 1; i < STEPS.length; i++) {
    const [s0, m0] = STEPS[i - 1], [s1, m1] = STEPS[i];
    assert.ok(s1 <= s0 && m1 <= m0 && (s1 < s0 || m1 < m0), `step ${i} costs less than step ${i - 1}`);
  }
  assert.deepEqual(STEPS[0], [1, 2048]);
});

test('tune: a window over budget goes one step down, readings after a change are dropped', () => {
  const q = quality();
  assert.deepEqual(feed(q, BUDGET + 1, WINDOW - 1), []);
  assert.deepEqual(feed(q, BUDGET + 1, 1), [1]);
  // SETTLE readings are dropped, then a whole window is needed again.
  assert.deepEqual(feed(q, BUDGET + 1, SETTLE + WINDOW - 1), []);
  assert.deepEqual(feed(q, BUDGET + 1, 1), [2]);
  // It stops at the cheapest.
  assert.deepEqual(feed(q, 100, 10 * (SETTLE + WINDOW)), [3, 4]);
  assert.equal(q.step, STEPS.length - 1);
});

test('tune: the middle reading decides, not a spike', () => {
  const q = quality();
  for (let i = 0; i < WINDOW; i++) assert.equal(tune(q, i < WINDOW / 2 - 1 ? 1000 : 1), false);
  assert.equal(q.step, 0);
  // Between BUDGET / 2 and BUDGET nothing moves.
  q.step = 2;
  assert.deepEqual(feed(q, BUDGET * 0.75, 20 * WINDOW), []);
});

test('tune: up only under half the budget, and a step left for being slow is held for RETRY windows', () => {
  const q = quality(STEPS.length - 1);
  // Nothing is held yet: fast readings take it up a step per window (and SETTLE).
  assert.deepEqual(feed(q, BUDGET / 4, 2 * (SETTLE + WINDOW)), [3, 2]);
  // Slow at 2: down to 3, and 2 is held.
  assert.deepEqual(feed(q, BUDGET * 2, WINDOW), [3]);
  // Fast again: stays at 3 for RETRY windows from the one that left 2, and goes up with the last of them.
  assert.deepEqual(feed(q, BUDGET / 4, SETTLE + RETRY * WINDOW - 1), []);
  assert.deepEqual(feed(q, BUDGET / 4, 1), [2]);
  // 1 was never left for being slow.
  assert.deepEqual(feed(q, BUDGET / 4, SETTLE + WINDOW), [1]);
});

test('tune: a fixed quality never moves', () => {
  for (const step of [0, 3]) {
    const q = quality(step, true);
    assert.deepEqual([...feed(q, 1000, 500), ...feed(q, 0.01, 500)], []);
    assert.equal(q.step, step);
  }
});

test('tune: the same readings give the same steps', () => {
  const readings = Array.from({ length: 2000 }, (_, i) => (Math.sin(i / 37) + 1) * BUDGET * 0.9 + (i % 7));
  const run = (): number[] => { const q = quality(); return readings.flatMap((ms) => (tune(q, ms) ? [q.step] : [])); };
  const a = run();
  assert.ok(a.length > 0);
  assert.deepEqual(run(), a);
});
