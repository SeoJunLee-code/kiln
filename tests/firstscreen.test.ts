// The counts of scripts/firstscreen.ts on pictures whose answers are known.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { above, median, signs, stats, toHeight } from '../scripts/firstscreen.ts';
import type { Picture } from '../src/png.ts';

const picture = (width: number, height: number, at: (x: number, y: number) => number[]): Picture => {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([...at(x, y), 255], (y * width + x) * 4);
  return { width, height, rgba };
};

test('first screen: a screen of one colour has every sign, and so has one that never moves', () => {
  const p = picture(480, 360, () => [20, 22, 26]), s = stats(p, p);
  assert.deepEqual([s.one, s.flat, s.soft, s.busy, s.colors, s.hues, s.dark, s.moving], [1, 1, 0, 0, 1, 0, 1, 0]);
  assert.deepEqual(signs(s), ['flat', 'few', 'still']);
});

test('first screen: a gradient is soft, a checkerboard busy, and what changed is counted', () => {
  const ramp = stats(picture(480, 360, (x, y) => [y / 2, x / 4, 90]));
  assert.ok(ramp.soft > 0.95 && ramp.flat === 0 && ramp.colors > 20, JSON.stringify(ramp));
  const board = (o: number): Picture => picture(480, 360, (x, y) => ((x >> 2) + (y >> 2) + o) % 2 ? [255, 0, 0] : [0, 0, 255]);
  const b = stats(board(0), board(1));
  assert.deepEqual([b.busy, b.hues, b.moving], [1, 2, 1]);
  assert.deepEqual(signs(b), ['few']);
  // Without a later picture nothing is said of motion.
  assert.equal(stats(board(0)).moving, undefined);
});

test('first screen: the size of the window is not what is measured', () => {
  const at = (k: number) => (x: number, y: number): number[] => (Math.floor(x / (40 * k)) + Math.floor(y / (40 * k))) % 2 ? [200, 80, 40] : [30, 60, 120];
  const a = stats(picture(480, 360, at(1))), b = stats(picture(960, 720, at(2)));
  assert.deepEqual(a, b);
  assert.equal(toHeight(picture(100, 50, () => [1, 2, 3])).height, 50);
});

test('first screen: the median, and the chance that one is above another', () => {
  assert.deepEqual([median([3, 1, 2]), median([4, 1, 2, 3])], [2, 2.5]);
  assert.deepEqual([above([3, 4], [1, 2]), above([1], [1]), above([1], [2])], [1, 0.5, 0]);
});
