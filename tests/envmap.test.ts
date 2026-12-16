import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, HEIGHT, prefilter, ROWS, sample, studio, viewer, WIDTH } from '../scripts/envmap.ts';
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
  // The light room `look MODEL` puts around a model alone is made the same way.
  const room = decodePng(readFileSync(new URL('../examples/viewer.env.png', import.meta.url)));
  assert.deepEqual(Buffer.from(room.rgba), Buffer.from(prefilter(sample(viewer, 512, 256))));
});

/** A Radiance .hdr of a picture: RGBE texels, each row flat or run-length coded (the two kinds readers meet). */
function writeHdr(s: { w: number; h: number; data: Float32Array }, rle: boolean): Uint8Array {
  const out: number[] = [...Buffer.from(`#?RADIANCE\n# made by a test\nFORMAT=32-bit_rle_rgbe\nEXPOSURE=1.0\n\n-Y ${s.h} +X ${s.w}\n`)];
  for (let y = 0; y < s.h; y++) {
    const row: number[][] = [];
    for (let x = 0; x < s.w; x++) {
      const c = [...s.data.subarray((y * s.w + x) * 3, (y * s.w + x) * 3 + 3)], top = Math.max(...c);
      if (top < 1e-32) { row.push([0, 0, 0, 0]); continue; }
      const e = Math.ceil(Math.log2(top + 1e-9)) + (top === 2 ** Math.ceil(Math.log2(top)) ? 1 : 0), f = 2 ** (e - 8);
      row.push([...c.map((v) => Math.min(255, Math.floor(v / f))), e + 128]);
    }
    if (!rle) { row.forEach((t) => out.push(...t)); continue; }
    out.push(2, 2, s.w >> 8, s.w & 255);
    for (let c = 0; c < 4; c++) {
      // Runs of one value as runs; the rest as literal stretches of up to 128.
      for (let x = 0; x < s.w;) {
        let n = 1;
        while (x + n < s.w && n < 127 && row[x + n][c] === row[x][c]) n++;
        if (n > 2) { out.push(128 + n, row[x][c]); x += n; continue; }
        const lit: number[] = [];
        while (x < s.w && lit.length < 128 && !(x + 2 < s.w && row[x][c] === row[x + 1][c] && row[x][c] === row[x + 2][c])) lit.push(row[x++][c]);
        out.push(lit.length, ...lit);
      }
    }
  }
  return Uint8Array.from(out);
}

test('envmap: a Radiance .hdr reads back as the light written, flat or run-length coded, and the script makes the same map from it', async () => {
  const { readHdr } = await import('../scripts/envmap.ts');
  const src = sample(studio, 256, 128);
  // Noise too, so that rows have literal stretches of the full 128 next to runs.
  let seed = 7;
  const noise = { w: 256, h: 4, data: Float32Array.from({ length: 256 * 4 * 3 }, (_, i) => ((i >> 9) & 1 ? 0.5 : ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) * 20)) };
  for (const [pic, rle] of [[src, false], [src, true], [noise, true]] as const) {
    const back = readHdr(writeHdr(pic, rle));
    assert.deepEqual([back.w, back.h], [pic.w, pic.h]);
    // RGBE keeps 8 bits of the brightest channel: within 1/128 of it.
    for (let i = 0; i < pic.data.length; i += 3) for (let c = 0; c < 3; c++) {
      const top = Math.max(pic.data[i], pic.data[i + 1], pic.data[i + 2]);
      assert.ok(Math.abs(back.data[i + c] - pic.data[i + c]) <= top / 128 + 1e-6, `texel ${i / 3} ${rle ? 'rle' : 'flat'}: ${back.data[i + c]} for ${pic.data[i + c]}`);
    }
  }
  // The script, end to end: the PNG is the one prefilter makes from what it read.
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'kiln-hdr-')), hdr = writeHdr(src, true);
  writeFileSync(join(dir, 'in.hdr'), hdr);
  execFileSync(process.execPath, [(await import('node:url')).fileURLToPath(new URL('../scripts/envmap.ts', import.meta.url)), join(dir, 'in.hdr'), join(dir, 'out.png')], { stdio: 'pipe' });
  const png = decodePng(readFileSync(join(dir, 'out.png')));
  assert.deepEqual([png.width, png.height], [WIDTH, HEIGHT]);
  assert.deepEqual(Buffer.from(png.rgba), Buffer.from(prefilter(readHdr(hdr))));
  // A picture of the wrong shape, or not a .hdr, is refused with a reason.
  assert.throws(() => readHdr(new TextEncoder().encode('P6\n1 1\n255\n')), /not a Radiance/);
  assert.throws(() => readHdr(new TextEncoder().encode('#?RADIANCE\n\n+Y 1 +X 1\n')), /only -Y h \+X w/);
});

test('envmap: .hdr files written by other tools (OpenCV, ImageMagick) read as the pictures they were made from', async () => {
  const { readHdr, shrinkTo } = await import('../scripts/envmap.ts');
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  // The formulas of tests/fixtures/hdr/make.py.
  const opencv = (x: number, y: number): number[] => {
    if (x >= 40 && x < 56 && y >= 8 && y < 20) return [40, 36, 30];
    const bx = x >> 2, by = y >> 2;
    return [0.05 + (bx / 32) * 3, 0.02 + (by / 16) * 0.8, 0.5 + 0.25 * Math.sin(bx * 0.4)];
  };
  const magick = (x: number, y: number): number[] => [((x >> 3) * 10) % 256, ((y >> 2) * 10) % 256, ((x >> 4) * (y >> 4) * 17) % 256].map((v) => v / 255);
  const dir = mkdtempSync(join(tmpdir(), 'kiln-hdr-'));
  for (const [name, w, h, want] of [['opencv', 128, 64, opencv], ['magick', 200, 100, magick]] as const) {
    const file = new URL(`fixtures/hdr/${name}.hdr`, import.meta.url), pic = readHdr(readFileSync(file));
    assert.deepEqual([pic.w, pic.h], [w, h], name);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = want(x, y), top = Math.max(...c);
      c.forEach((v, i) => assert.ok(Math.abs(pic.data[(y * w + x) * 3 + i] - v) <= top / 128 + 1e-6, `${name} (${x}, ${y}) channel ${i}: ${pic.data[(y * w + x) * 3 + i]} for ${v}`));
    }
    // The script takes either size (200x100 is not a multiple of 128x64) and makes the map prefilter makes.
    const out = join(dir, `${name}.png`);
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/envmap.ts', import.meta.url)), fileURLToPath(file), out], { stdio: 'pipe' });
    assert.deepEqual(Buffer.from(decodePng(readFileSync(out)).rgba), Buffer.from(prefilter(pic)), name);
  }
  // Shrinking by a size that does not divide still averages: a flat picture stays flat, and the brightness is kept.
  const flat = shrinkTo({ w: 200, h: 100, data: new Float32Array(200 * 100 * 3).fill(3) }, 128, 64);
  assert.ok(flat.data.every((v) => Math.abs(v - 3) < 1e-5));
  const pic = readHdr(readFileSync(new URL('fixtures/hdr/magick.hdr', import.meta.url))), small = shrinkTo(pic, 128, 64);
  const mean = (s: { data: Float32Array }): number => s.data.reduce((a, v) => a + v, 0) / s.data.length;
  assert.ok(Math.abs(mean(small) - mean(pic)) < 0.02, `${mean(small)} vs ${mean(pic)}`);
});
