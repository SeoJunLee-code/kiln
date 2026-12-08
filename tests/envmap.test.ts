import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, HEIGHT, prefilter, ROWS, sample, studio, WIDTH } from '../scripts/envmap.ts';
import { decodePng } from '../src/png.ts';

test('envmap: light the same from everywhere comes out the same in every row, above 1 too', () => {
  const rgba = prefilter(sample(() => [2.5, 1, 0.25], WIDTH, WIDTH / 2));
  for (const [x0, y0, w, h] of ROWS) for (const [x, y] of [[0, 0], [w - 1, h - 1], [w >> 1, h >> 1]]) {
    decode(rgba, x0 + x, y0 + y).forEach((v, c) => assert.ok(Math.abs(v - [2.5, 1, 0.25][c]) < 0.05, `row at ${y0}: ${v}`));
  }
});

test('envmap: rougher rows spread a bright panel, so their brightest texel is dimmer', () => {
  const rgba = prefilter(sample(studio, 512, 256));
  const peak = ([x0, y0, w, h]: number[]): number => {
    let m = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m = Math.max(m, ...decode(rgba, x0 + x, y0 + y));
    return m;
  };
  const peaks = ROWS.slice(0, 5).map(peak);
  peaks.slice(1).forEach((p, i) => assert.ok(p < peaks[i], `row ${i + 1} peak ${p} >= row ${i} peak ${peaks[i]}`));
  assert.ok(peaks[0] > 6, 'the sharp row keeps the panel at its strength');
});

test('envmap: the layout is the one web/gpu.ts reads, and the example map is made by the script', () => {
  assert.deepEqual([WIDTH, HEIGHT, ROWS[5][1], ROWS[5][2], ROWS[5][3]], [128, 132, 124, 16, 8]);
  ROWS.slice(0, 5).forEach(([, y, w, h], k) => assert.deepEqual([y, w, h], [128 - 128 / 2 ** k, 128 >> k, 64 >> k]));
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  for (const s of ['vec2f(128.0, 64.0) / exp2(k)', 'vec2f(16.0, 8.0)', '128.0 - 128.0 / exp2(k)', '124.0', 'vec2f(128.0, 132.0)', 'c.a * 8.0']) assert.ok(gpu.includes(s), `web/gpu.ts reads ${s}`);
  const png = decodePng(readFileSync(new URL('../examples/studio.env.png', import.meta.url)));
  assert.deepEqual(Buffer.from(png.rgba), Buffer.from(prefilter(sample(studio, 512, 256))));
});
