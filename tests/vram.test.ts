// Compressed textures (src/vram.ts, `sky vram`): the block encoders read back by the decoders written
// from the specifications (tests/blocks.ts), the mipmaps, and the model's `.bc` / `.etc2` file. That a
// GPU unpacks the blocks as those decoders do, and draws depot3d close to the plain images, is in
// frames.test.ts.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../src/png.ts';
import { bc1Block, bc4Block, compress, eacBlock, etc1Block, mipmaps, vramOf } from '../src/vram.ts';
import { addVram, loadGltf } from '../web/gltf.ts';
import { decode, decodeBc1, decodeBc4, decodeEac, decodeEtc1 } from './blocks.ts';

const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));

/** A small repeatable stream of numbers in 0..255. */
const noise = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 255;

/** An image of w x h: smooth colour ramps, a hard edge and a little noise; alpha a ramp when asked. */
function picture(w: number, h: number, alpha: boolean, seed = 7): Uint8Array {
  const n = noise(seed), out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, edge = x > w / 2 ? 60 : 0;
    out.set([Math.min(255, (x * 255) / w + edge), (y * 255) / h, 128 + ((n() & 15) - 8), alpha ? Math.round((x * 255) / w) : 255], o);
  }
  return out;
}

/** Root mean square difference of the channels `ch` of two RGBA images. */
function rms(a: Uint8Array, b: Uint8Array, ch: number[]): number {
  let s = 0, k = 0;
  for (let p = 0; p < a.length; p += 4) for (const c of ch) { s += (a[p + c] - b[p + c]) ** 2; k++; }
  return Math.sqrt(s / k);
}

test('vram: one block of each format reads back near its pixels; a flat block exactly', () => {
  // Pixels on a line through colour space, as most blocks of a real image nearly are, with a little
  // noise. Four steps along the line leave about a third of the spread (BC1); ETC1's steps are the
  // same for the three channels, so it follows a line that is not grey less well. The error is
  // counted against the block's spread (its error if every pixel took the block's mean).
  const n = noise(3), sum = [0, 0], R = 50;
  for (let round = 0; round < R; round++) {
    const a = [n(), n(), n()], b = [n(), n(), n()], px = new Uint8Array(64);
    for (let p = 0; p < 16; p++) { const t = p / 15; px.set([...a.map((v, c) => Math.max(0, Math.min(255, Math.round(v + (b[c] - v) * t + (n() % 7) - 3)))), Math.round(255 * t)], p * 4); }
    const out = new Uint8Array(32);
    bc1Block(px, out, 0); bc4Block(px, out, 8); etc1Block(px, out, 16); eacBlock(px, out, 24);
    const mean = [0, 1, 2].map((c) => { let s = 0; for (let p = 0; p < 16; p++) s += px[p * 4 + c]; return s / 16; });
    const err = (cols: number[][]): number => Math.sqrt(cols.reduce((s, c, p) => s + c.reduce((t, v, k) => t + (v - px[p * 4 + k]) ** 2, 0), 0) / 48);
    const spread = err(new Array(16).fill(mean)), bc = err(decodeBc1(out, 0, true)) / spread, etc = err(decodeEtc1(out, 16)) / spread;
    assert.ok(bc < 0.7 && etc < 0.85, `round ${round}: BC1 ${bc.toFixed(2)}, ETC1 ${etc.toFixed(2)} of the spread`);
    sum[0] += bc / R; sum[1] += etc / R;
    // An alpha ramp of 16 steps over the whole range in 8 steps (BC4 between two ends, EAC around a base): within half a step.
    assert.ok(decodeBc4(out, 8).every((v, p) => Math.abs(v - px[p * 4 + 3]) <= 19), `BC4 round ${round}`);
    assert.ok(decodeEac(out, 24).every((v, p) => Math.abs(v - px[p * 4 + 3]) <= 20), `EAC round ${round}`);
  }
  assert.ok(sum[0] < 0.32 && sum[1] < 0.5, `on average BC1 ${sum[0].toFixed(3)}, ETC1 ${sum[1].toFixed(3)} of the spread`);
  // A flat colour that 5:6:5 and 5:5:5 hold, and a flat alpha: what comes back is what went in (ETC1 within its smallest step, 2).
  const flat = new Uint8Array(64);
  for (let p = 0; p < 16; p++) flat.set([255, 0, 132, 200], p * 4);
  const out = new Uint8Array(32);
  bc1Block(flat, out, 0); bc4Block(flat, out, 8); etc1Block(flat, out, 16); eacBlock(flat, out, 24);
  assert.deepEqual(decodeBc1(out, 0, true), new Array(16).fill([255, 0, 132]));
  assert.deepEqual(decodeEtc1(out, 16).map((c) => c.map((v, k) => Math.abs(v - [255, 0, 132][k]) <= 2)), new Array(16).fill([true, true, true]));
  assert.deepEqual(decodeBc4(out, 8), new Array(16).fill(200));
  assert.deepEqual(decodeEac(out, 24), new Array(16).fill(200));
});

test('vram: a whole image in each family stays close; with alpha it keeps the alpha', () => {
  for (const alpha of [false, true]) {
    const img = picture(32, 24, alpha);
    for (const family of ['bc', 'etc2'] as const) {
      const data = compress(img, 32, 24, family, alpha);
      assert.equal(data.length, 8 * 6 * (alpha ? 16 : 8), 'a block of 8 or 16 bytes for each 4 x 4');
      const back = decode(data, 32, 24, family, alpha);
      const colour = rms(img, back, [0, 1, 2]);
      assert.ok(colour < (family === 'bc' ? 6 : 8), `${family} alpha=${alpha}: colour off by ${colour.toFixed(2)}`);
      if (alpha) assert.ok(rms(img, back, [3]) < 3, `${family}: alpha off by ${rms(img, back, [3]).toFixed(2)}`);
      else assert.ok(back.every((v, i) => i % 4 !== 3 || v === 255));
      assert.deepEqual(compress(img, 32, 24, family, alpha), data, 'made the same every time');
    }
  }
  // A level smaller than a block (the bottom of the mipmaps) repeats its edge into the block.
  const tiny = new Uint8Array([10, 20, 30, 255, 200, 100, 50, 255]);
  const back = decode(compress(tiny, 2, 1, 'bc', false), 2, 1, 'bc', false);
  assert.ok(Math.abs(back[0] - 10) < 10 && Math.abs(back[4] - 200) < 10);
});

test('vram: mipmaps halve down to one pixel, colours averaged in linear light, other numbers plainly', () => {
  // A checker of black and white: its average is 50% light, which sRGB writes as 188, not 128.
  const w = 8, h = 4, img = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.set([(x + y) % 2 ? 255 : 0, (x + y) % 2 ? 255 : 0, 0, (x + y) % 2 ? 255 : 0], (y * w + x) * 4);
  const colour = mipmaps(img, w, h, true), plain = mipmaps(img, w, h, false);
  assert.deepEqual(colour.map((l) => [l.w, l.h]), [[8, 4], [4, 2], [2, 1], [1, 1]]);
  assert.deepEqual([...colour[1].rgba.subarray(0, 4)], [188, 188, 0, 128], 'colour in linear light; alpha plainly');
  assert.deepEqual([...plain[1].rgba.subarray(0, 4)], [128, 128, 0, 128]);
  assert.deepEqual([...colour[3].rgba], [188, 188, 0, 128]);
});

/** A glTF beside its images: `images` as PNGs, used by one material each as `use` says. */
function model(dir: string, images: { w: number; h: number; use: string; alpha?: boolean }[]): string {
  const json: any = { asset: { version: '2.0' }, images: [], textures: [], materials: [] };
  images.forEach((im, i) => {
    writeFileSync(join(dir, `i${i}.png`), encodePng({ width: im.w, height: im.h, rgba: picture(im.w, im.h, !!im.alpha, i) }));
    json.images.push({ uri: `i${i}.png` });
    json.textures.push({ source: i });
    json.materials.push(im.use === 'normal' ? { normalTexture: { index: i } } : im.use === 'none' ? {} : { pbrMetallicRoughness: { [im.use === 'color' ? 'baseColorTexture' : 'metallicRoughnessTexture']: { index: i } } });
  });
  writeFileSync(join(dir, 'm.gltf'), JSON.stringify(json));
  return join(dir, 'm.gltf');
}

test('vram: the file packs colour and plain images with their levels; a normal map, an odd size and an unused image stay as they were', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-vram-'));
  try {
    const file = model(dir, [{ w: 16, h: 8, use: 'color' }, { w: 8, h: 8, use: 'plain', alpha: true }, { w: 8, h: 8, use: 'normal' }, { w: 10, h: 8, use: 'color' }, { w: 8, h: 8, use: 'none' }]);
    for (const family of ['bc', 'etc2'] as const) {
      const bytes = vramOf(file, family), h = new Uint32Array(bytes.slice().buffer);
      assert.equal(h[0], 0x5845544b, '"KTEX"');
      assert.equal(h[1], 5);
      // 16 x 8 opaque: levels 16x8, 8x4, 4x2, 2x1, 1x1 of 4x2, 2x1, 1x1, 1x1, 1x1 blocks of 8 bytes.
      assert.deepEqual([...h.subarray(2, 2 + 4 + 5)], [1, 16, 8, 5, 64, 16, 8, 8, 8]);
      // 8 x 8 with alpha: 16-byte blocks, levels 8, 4, 2, 1.
      assert.deepEqual([...h.subarray(11, 11 + 4 + 4)], [2, 8, 8, 4, 64, 16, 16, 16]);
      assert.deepEqual([...h.subarray(19, 19 + 12)], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 'normal map, 10 wide, unused: left');
      assert.equal(bytes.length, 31 * 4 + 64 + 16 + 8 + 8 + 8 + 64 + 16 + 16 + 16);
      assert.deepEqual(vramOf(file, family), bytes, 'made the same every time');
      // The renderer's reader puts each level on its image, and leaves the others to their PNGs.
      const m = await loadGltf(new Uint8Array(Buffer.from(JSON.stringify({ asset: { version: '2.0' }, images: [0, 1, 2, 3, 4].map((i) => ({ uri: `i${i}.png` })) }))), async (u) => new Uint8Array(readFileSync(join(dir, u))));
      addVram(m, bytes, family);
      assert.deepEqual(m.images.map((im) => im.packed && [im.packed.family, im.packed.alpha, im.packed.w, im.packed.h, im.packed.levels.map((l) => l.length)]),
        [[family, false, 16, 8, [64, 16, 8, 8, 8]], [family, true, 8, 8, [64, 16, 16, 16]], undefined, undefined, undefined]);
      const first = m.images[0].packed!.levels[0];
      assert.deepEqual([...first], [...bytes.subarray(31 * 4, 31 * 4 + 64)]);
      addVram(m, new Uint8Array(16), family); // not a KTEX file: nothing changes
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('vram: the example models; play serves both families as build writes them, and nothing else under those names', async () => {
  // totem.gltf: its colour image packed, its normal map not.
  const totem = new Uint32Array(vramOf(ex('totem.gltf'), 'bc').slice().buffer);
  assert.deepEqual([totem[1], totem[2], totem[3], totem[4], totem[5], totem[2 + 4 + 7]], [2, 1, 64, 64, 7, 0]);
  const { serve } = await import('../src/serve.ts');
  const s = await serve(ex('depot3d.kiln'), undefined, 0);
  try {
    const get = async (p: string): Promise<[number, Uint8Array]> => { const r = await fetch(`http://127.0.0.1:${s.port}/game/${p}`); return [r.status, new Uint8Array(await r.arrayBuffer())]; };
    for (const family of ['bc', 'etc2'] as const) {
      const [status, bytes] = await get(`crate.glb.${family}`);
      assert.equal(status, 200);
      assert.deepEqual(bytes, vramOf(ex('crate.glb'), family));
      assert.deepEqual((await get(`crate.glb.${family}`))[1], bytes, 'asked again: the same (kept)');
    }
    assert.notDeepEqual((await get('crate.glb.bc'))[1], (await get('crate.glb.etc2'))[1]);
    assert.equal((await get('maze.kiln.bc'))[0], 403);
    assert.equal((await get('nothere.glb.etc2'))[0], 404);
  } finally { s.close(); }
});
