// The contrast scripts/contrast.ts reads off a picture, on pictures whose answers are known.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ofText, ofThing, ratio } from '../scripts/contrast.ts';
import type { Picture } from '../src/png.ts';

const W = [255, 255, 255], K = [0, 0, 0], G = [128, 128, 128];
const picture = (at: (x: number, y: number) => number[]): Picture => {
  const rgba = new Uint8Array(100 * 60 * 4);
  for (let y = 0; y < 60; y++) for (let x = 0; x < 100; x++) rgba.set([...at(x, y), 255], (y * 100 + x) * 4);
  return { width: 100, height: 60, rgba };
};
const bar = (x: number, y: number, by = 0): boolean => x >= 40 - by && x < 60 + by && y >= 28 - by && y < 32 + by, box = { x: 38, y: 26, w: 24, h: 8 };

test('contrast: white on black is 21, a colour on itself 1', () => {
  assert.deepEqual([ratio(W, K), ratio(G, G)], [21, 1]);
});

test('contrast: an outline is the edge of a text, and not what is behind it', () => {
  assert.deepEqual(ofText(picture((x, y) => (bar(x, y) ? W : K)), box, W), { wide: 21, edge: 21 });
  // White on white with a dark outline 3 wide: read at its edge only.
  assert.deepEqual(ofText(picture((x, y) => (bar(x, y) ? W : bar(x, y, 3) ? K : [230, 230, 230])), box, W)!.edge, 21);
  assert.ok(ofText(picture((x, y) => (bar(x, y) ? W : bar(x, y, 3) ? K : [226, 226, 226])), box, W)!.wide < 1.4);
  assert.equal(ofText(picture(() => K), box, W), null);
});

test('contrast: a thing is told by its body or by its rim', () => {
  const r = { x: 30, y: 15, w: 30, h: 30 }, inside = (x: number, y: number, by: number): boolean => x >= 30 + by && x < 60 - by && y >= 15 + by && y < 45 - by;
  assert.deepEqual(ofThing(picture((x, y) => (inside(x, y, 0) ? W : K)), r), { wide: 21, edge: 21 });
  const rim = ofThing(picture((x, y) => (inside(x, y, 3) ? W : inside(x, y, 0) ? K : W)), r)!;
  assert.deepEqual([rim.wide, rim.edge], [1, 21]);
});

test('contrast: words of the screen over a thing are no part of it, and one they cover cannot be told', () => {
  // A grey thing on black, with white words across its lower half.
  const r = { x: 30, y: 5, w: 40, h: 50 }, words = { x: 25, y: 44, w: 50, h: 8 }, inside = (q: typeof r, x: number, y: number): boolean => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
  const bare = picture((x, y) => (inside(r, x, y) ? G : K)), under = picture((x, y) => (y >= 28 && inside(r, x, y) ? W : inside(r, x, y) ? G : K));
  assert.equal(ofThing(bare, r)!.wide, ofThing(under, r, [words])!.wide);
  assert.notEqual(ofThing(bare, r)!.wide, ofThing(under, r)!.wide);
  assert.equal(ofThing(bare, r, [{ x: 20, y: 0, w: 60, h: 60 }]), null);
});
