// Compressed textures (`sky vram`): a model's images made into the block formats a GPU samples
// without unpacking them, a quarter or less of the memory and the bandwidth of RGBA. It runs under
// Node, when `play` or `look` serve a model's `.bc` or `.etc2` and when `build` writes them; no
// game ships this file. The renderer takes the family its GPU has (BC on desktops, ETC2 on phones)
// and the image as it was otherwise.
//
//   BC1 (opaque) and BC3 (with alpha): 4x4 blocks of two 5:6:5 colours and two-bit steps between
//   them, BC3 with an alpha block of two 8-bit ends and three-bit steps (BC4's). The colours are
//   the ends of the block's main axis (the strongest direction of its spread), refined once by
//   least squares, as stb_dxt and squish do.
//   ETC2 RGB8 (opaque): ETC1 blocks, two halves of 2x4 or 4x2 each with a base colour and one of
//   eight tables of four brightness steps; the base pair either 4:4:4 each or 5:5:5 and a 3-bit
//   difference. Every ETC1 block is an ETC2 block. ETC2 RGBA8 adds an EAC alpha block: a base,
//   a multiplier and one of sixteen tables of eight steps.
//
// Mipmaps are made here too, each level half the one before (a box of four), in linear light for
// an image the model uses as a colour, so a far surface is not darker than a near one. An image
// that is not an 8-bit PNG, is not a multiple of 4 on a side, or is a normal map (its directions
// would be bent by the colour steps) is left as it was.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { decodePng } from './png.ts';
import { isGlb, splitGlb } from '../web/gltf.ts';

export type Family = 'bc' | 'etc2';

// --- BC1 / BC3 ---

const to565 = (r: number, g: number, b: number): number => ((Math.round((r * 31) / 255) << 11) | (Math.round((g * 63) / 255) << 5) | Math.round((b * 31) / 255));
const from565 = (c: number): number[] => {
  const r = (c >> 11) & 31, g = (c >> 5) & 63, b = c & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
};

/** The four colours of a BC1 block in four-colour mode (c0 > c1). */
const palette4 = (c0: number, c1: number): number[][] => {
  const a = from565(c0), b = from565(c1);
  return [a, b, a.map((x, i) => Math.floor((2 * x + b[i]) / 3)), a.map((x, i) => Math.floor((x + 2 * b[i]) / 3))];
};

const dist = (a: ArrayLike<number>, i: number, b: number[]): number => (a[i] - b[0]) ** 2 + (a[i + 1] - b[1]) ** 2 + (a[i + 2] - b[2]) ** 2;

/** One BC1 colour block (8 bytes at `at`) for 16 RGBA pixels, always in four-colour mode (as BC3 needs). */
export function bc1Block(px: Uint8Array, out: Uint8Array, at: number): void {
  // The spread's main axis, by a few rounds of the power method on the covariance.
  const mean = [0, 1, 2].map((c) => { let s = 0; for (let i = 0; i < 16; i++) s += px[i * 4 + c]; return s / 16; });
  const cov = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 16; i++) {
    const r = px[i * 4] - mean[0], g = px[i * 4 + 1] - mean[1], b = px[i * 4 + 2] - mean[2];
    cov[0] += r * r; cov[1] += r * g; cov[2] += r * b; cov[3] += g * g; cov[4] += g * b; cov[5] += b * b;
  }
  let axis = [1, 1, 1];
  for (let k = 0; k < 8; k++) {
    const n = [cov[0] * axis[0] + cov[1] * axis[1] + cov[2] * axis[2], cov[1] * axis[0] + cov[3] * axis[1] + cov[4] * axis[2], cov[2] * axis[0] + cov[4] * axis[1] + cov[5] * axis[2]];
    const len = Math.hypot(...n);
    if (!len) break;
    axis = n.map((x) => x / len);
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 16; i++) {
    const t = (px[i * 4] - mean[0]) * axis[0] + (px[i * 4 + 1] - mean[1]) * axis[1] + (px[i * 4 + 2] - mean[2]) * axis[2];
    lo = Math.min(lo, t); hi = Math.max(hi, t);
  }
  const clamp = (x: number): number => Math.max(0, Math.min(255, x));
  const ends = [hi, lo].map((t) => mean.map((m, c) => clamp(m + axis[c] * t)));
  const pick = (c0: number, c1: number): { idx: number[]; err: number } => {
    const pal = palette4(c0, c1), idx: number[] = [];
    let err = 0;
    for (let i = 0; i < 16; i++) {
      let best = 0, d = Infinity;
      for (let k = 0; k < 4; k++) { const e = dist(px, i * 4, pal[k]); if (e < d) { d = e; best = k; } }
      idx.push(best);
      err += d;
    }
    return { idx, err };
  };
  // One round of least squares: the two ends that best fit the steps the pixels chose.
  const fit = (idx: number[]): number[][] | null => {
    const w = [1, 0, 2 / 3, 1 / 3];
    let aa = 0, bb = 0, ab = 0;
    const ax = [0, 0, 0], bx = [0, 0, 0];
    for (let i = 0; i < 16; i++) {
      const a = w[idx[i]], b = 1 - a;
      aa += a * a; bb += b * b; ab += a * b;
      for (let c = 0; c < 3; c++) { ax[c] += a * px[i * 4 + c]; bx[c] += b * px[i * 4 + c]; }
    }
    const det = aa * bb - ab * ab;
    if (Math.abs(det) < 1e-9) return null;
    return [ax.map((x, c) => clamp((x * bb - bx[c] * ab) / det)), bx.map((x, c) => clamp((x * aa - ax[c] * ab) / det))];
  };
  const order = (e: number[][]): [number, number] => {
    let c0 = to565(e[0][0], e[0][1], e[0][2]), c1 = to565(e[1][0], e[1][1], e[1][2]);
    if (c0 < c1) [c0, c1] = [c1, c0];
    return [c0, c1];
  };
  let [c0, c1] = order(ends), got = pick(c0, c1);
  const better = fit(got.idx);
  if (better) {
    const [d0, d1] = order(better), again = pick(d0, d1);
    if (again.err < got.err) [c0, c1, got] = [d0, d1, again];
  }
  // c0 == c1 (a flat block) would mean the three-colour mode: every pixel takes c0 then.
  const idx = c0 === c1 ? new Array(16).fill(0) : got.idx;
  out[at] = c0 & 255; out[at + 1] = c0 >> 8; out[at + 2] = c1 & 255; out[at + 3] = c1 >> 8;
  for (let row = 0; row < 4; row++) out[at + 4 + row] = idx[row * 4] | (idx[row * 4 + 1] << 2) | (idx[row * 4 + 2] << 4) | (idx[row * 4 + 3] << 6);
}

/** One BC4 block (8 bytes at `at`) for the alpha of 16 RGBA pixels: two ends, a0 > a1, and seven steps between. */
export function bc4Block(px: Uint8Array, out: Uint8Array, at: number): void {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) { lo = Math.min(lo, px[i * 4 + 3]); hi = Math.max(hi, px[i * 4 + 3]); }
  out[at] = hi; out[at + 1] = lo;
  const steps = hi > lo ? [hi, lo, ...[1, 2, 3, 4, 5, 6].map((k) => Math.floor(((7 - k) * hi + k * lo) / 7))] : [hi];
  let bits = 0n;
  for (let i = 0; i < 16; i++) {
    let best = 0, d = Infinity;
    steps.forEach((v, k) => { const e = Math.abs(px[i * 4 + 3] - v); if (e < d) { d = e; best = k; } });
    bits |= BigInt(best) << BigInt(i * 3);
  }
  for (let k = 0; k < 6; k++) out[at + 2 + k] = Number((bits >> BigInt(k * 8)) & 255n);
}

// --- ETC1 / ETC2 / EAC ---

const ETC_TABLES = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
// The modifier of a pixel index value (msb lsb): 0 +small, 1 +large, 2 -small, 3 -large.
const clamp255 = (x: number): number => (x < 0 ? 0 : x > 255 ? 255 : x);

/** The best table and indices for the pixels `which` around one base colour, and their error. */
function etcHalf(px: Uint8Array, which: number[], base: number[]): { table: number; idx: number[]; err: number } {
  let best = { table: 0, idx: [] as number[], err: Infinity };
  const [r, g, b] = base;
  for (let table = 0; table < 8; table++) {
    let err = 0;
    const idx: number[] = [];
    for (let n = 0; n < which.length && err < best.err; n++) {
      const o = which[n] * 4, pr = px[o], pg = px[o + 1], pb = px[o + 2];
      let k0 = 0, d0 = Infinity;
      for (let k = 0; k < 4; k++) {
        const m = (k & 2 ? -1 : 1) * ETC_TABLES[table][k & 1];
        const er = clamp255(r + m) - pr, eg = clamp255(g + m) - pg, eb = clamp255(b + m) - pb, e = er * er + eg * eg + eb * eb;
        if (e < d0) { d0 = e; k0 = k; }
      }
      idx.push(k0);
      err += d0;
    }
    if (err < best.err) best = { table, idx, err };
  }
  return best;
}

/** One ETC1 block (8 bytes at `at`, also an ETC2 RGB8 block) for 16 RGBA pixels in rows. */
export function etc1Block(px: Uint8Array, out: Uint8Array, at: number): void {
  // Pixels by ETC's numbering, down each column: i = x * 4 + y; `px` is in rows (y * 4 + x).
  const halves = [
    [[0, 1, 4, 5, 8, 9, 12, 13], [2, 3, 6, 7, 10, 11, 14, 15]], // flip 0: columns 0-1 and 2-3
    [[0, 1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14, 15]], // flip 1: rows 0-1 and 2-3
  ];
  // Each half's base is tried at its average, quantized, then one step either way on one channel or on all three.
  const near = (q: number[], top: number): number[][] =>
    [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 1], [-1, -1, -1]].map((d) => q.map((x, c) => x + d[c])).filter((c) => c.every((x) => x >= 0 && x <= top));
  let best: { err: number; bytes: number[]; idx: number[] } | null = null;
  halves.forEach((pair, flip) => {
    const avg = pair.map((which) => [0, 1, 2].map((c) => which.reduce((s, p) => s + px[p * 4 + c], 0) / which.length));
    for (const diff of [1, 0]) {
      const top = diff ? 31 : 15, wide = (x: number): number => (diff ? (x << 3) | (x >> 2) : x * 17);
      const tries = avg.map((a, h) => near(a.map((x) => Math.round((x * top) / 255)), top).map((q) => ({ q, ...etcHalf(px, pair[h], q.map(wide)) })));
      let pick: [typeof tries[0][0], typeof tries[0][0]] | null = null;
      for (const a of tries[0]) for (const b of tries[1]) {
        if (diff && !b.q.every((x, c) => x - a.q[c] >= -4 && x - a.q[c] <= 3)) continue;
        if (!pick || a.err + b.err < pick[0].err + pick[1].err) pick = [a, b];
      }
      if (!pick) continue;
      const err = pick[0].err + pick[1].err;
      if (best && err >= best.err) continue;
      const [a, b] = pick;
      const head = [0, 1, 2].map((c) => (diff ? (a.q[c] << 3) | ((b.q[c] - a.q[c]) & 7) : (a.q[c] << 4) | b.q[c]));
      head.push((a.table << 5) | (b.table << 2) | (diff << 1) | flip);
      const idx = new Array(16).fill(0);
      pair.forEach((which, h) => which.forEach((p, k) => (idx[p] = pick![h].idx[k])));
      best = { err, bytes: head, idx };
    }
  });
  const b = best!;
  for (let k = 0; k < 4; k++) out[at + k] = b.bytes[k];
  let msb = 0, lsb = 0;
  for (let p = 0; p < 16; p++) {
    const i = (p % 4) * 4 + (p >> 2); // rows to ETC's columns
    msb |= ((b.idx[p] >> 1) & 1) << i;
    lsb |= (b.idx[p] & 1) << i;
  }
  out[at + 4] = msb >> 8; out[at + 5] = msb & 255; out[at + 6] = lsb >> 8; out[at + 7] = lsb & 255;
}

const EAC_TABLES = [
  [-3, -6, -9, -15, 2, 5, 8, 14], [-3, -7, -10, -13, 2, 6, 9, 12], [-2, -5, -8, -13, 1, 4, 7, 12], [-2, -4, -6, -13, 1, 3, 5, 12],
  [-3, -6, -8, -12, 2, 5, 7, 11], [-3, -7, -9, -11, 2, 6, 8, 10], [-4, -7, -8, -11, 3, 6, 7, 10], [-3, -5, -8, -11, 2, 4, 7, 10],
  [-2, -6, -8, -10, 1, 5, 7, 9], [-2, -5, -8, -10, 1, 4, 7, 9], [-2, -4, -8, -10, 1, 3, 7, 9], [-2, -5, -7, -10, 1, 4, 6, 9],
  [-3, -4, -7, -10, 2, 3, 6, 9], [-1, -2, -3, -10, 0, 1, 2, 9], [-4, -6, -8, -9, 3, 5, 7, 8], [-3, -5, -7, -9, 2, 4, 6, 8],
];

/** One EAC alpha block (8 bytes at `at`, the first half of an ETC2 RGBA8 block) for 16 RGBA pixels in rows. */
export function eacBlock(px: Uint8Array, out: Uint8Array, at: number): void {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i++) { lo = Math.min(lo, px[i * 4 + 3]); hi = Math.max(hi, px[i * 4 + 3]); }
  let best = { err: Infinity, base: 0, mul: 1, table: 0, idx: [] as number[] };
  const mid = Math.round((lo + hi) / 2);
  // For each table, the multipliers near the one that spans the block's range.
  for (let table = 0; table < 16; table++) for (let mul = 1; mul < 16; mul++) for (const base of [mid - 1, mid, mid + 1].filter((v) => v >= 0 && v <= 255)) {
    const span = EAC_TABLES[table][7] - EAC_TABLES[table][3];
    if (Math.abs(mul - (hi - lo) / span) > 1.5) continue;
    let err = 0;
    const idx: number[] = [];
    for (let p = 0; p < 16 && err < best.err; p++) {
      let b = 0, d = Infinity;
      for (let k = 0; k < 8; k++) { const e = Math.abs(px[p * 4 + 3] - clamp255(base + EAC_TABLES[table][k] * mul)); if (e < d) { d = e; b = k; } }
      idx.push(b);
      err += d * d;
    }
    if (err < best.err) best = { err, base, mul, table, idx };
  }
  out[at] = best.base; out[at + 1] = (best.mul << 4) | best.table;
  let bits = 0n;
  for (let p = 0; p < 16; p++) {
    const i = (p % 4) * 4 + (p >> 2);
    bits |= BigInt(best.idx[p]) << BigInt(45 - i * 3);
  }
  for (let k = 0; k < 6; k++) out[at + 2 + k] = Number((bits >> BigInt(40 - k * 8)) & 255n);
}

// --- images ---

const toLinear = (v: number): number => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c: number): number => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));

/** The image and each level below it, down to 1x1: a box of four, in linear light when `srgb`. */
export function mipmaps(rgba: Uint8Array, w: number, h: number, srgb: boolean): { w: number; h: number; rgba: Uint8Array }[] {
  const out = [{ w, h, rgba }];
  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1), nh = Math.max(1, h >> 1), from = out[out.length - 1].rgba, next = new Uint8Array(nw * nh * 4);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) for (let c = 0; c < 4; c++) {
      let s = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const v = from[((Math.min(h - 1, y * 2 + dy)) * w + Math.min(w - 1, x * 2 + dx)) * 4 + c];
        s += srgb && c < 3 ? toLinear(v) : v;
      }
      next[(y * nw + x) * 4 + c] = srgb && c < 3 ? toSrgb(s / 4) : Math.round(s / 4);
    }
    out.push({ w: (w = nw), h: (h = nh), rgba: next });
  }
  return out;
}

/** One level in a family's block format: `alpha` picks BC3 or ETC2 RGBA8 (16 bytes a block) over BC1 or ETC2 RGB8 (8). */
export function compress(rgba: Uint8Array, w: number, h: number, family: Family, alpha: boolean): Uint8Array {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4), size = alpha ? 16 : 8, out = new Uint8Array(bw * bh * size), px = new Uint8Array(64);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    // A block that runs past a small level's edge repeats the edge.
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) px.set(rgba.subarray(((Math.min(h - 1, by * 4 + y)) * w + Math.min(w - 1, bx * 4 + x)) * 4, ((Math.min(h - 1, by * 4 + y)) * w + Math.min(w - 1, bx * 4 + x)) * 4 + 4), (y * 4 + x) * 4);
    const at = (by * bw + bx) * size;
    if (family === 'bc') {
      if (alpha) bc4Block(px, out, at);
      bc1Block(px, out, at + (alpha ? 8 : 0));
    } else {
      if (alpha) eacBlock(px, out, at);
      etc1Block(px, out, at + (alpha ? 8 : 0));
    }
  }
  return out;
}

/**
 * A model's compressed images in one family, a `.bc` or `.etc2` file, all 32-bit numbers: "KTEX",
 * how many images, then per image its kind (0 left as it was, 1 opaque, 2 with alpha), width,
 * height, number of levels and each level's bytes; then the levels, each padded to 4 bytes.
 */
export function vramOf(file: string, family: Family): Uint8Array {
  const bytes = new Uint8Array(readFileSync(file));
  const { json, bin } = isGlb(bytes) ? splitGlb(bytes) : { json: JSON.parse(new TextDecoder().decode(bytes)), bin: undefined };
  const buffer = (i: number): Uint8Array | undefined => {
    const b = json.buffers?.[i];
    if (!b) return undefined;
    if (b.uri === undefined) return bin;
    const m = /^data:[^,]*?(;base64)?,/.exec(b.uri);
    if (m) return new Uint8Array(Buffer.from(m[1] ? b.uri.slice(m[0].length) : decodeURIComponent(b.uri.slice(m[0].length)), m[1] ? 'base64' : 'latin1'));
    return new Uint8Array(readFileSync(resolve(dirname(file), decodeURIComponent(b.uri))));
  };
  // How each image is used: a colour (sRGB), a normal map (left alone), or plain numbers.
  const use = new Map<number, string>(), rank = ['plain', 'color', 'normal'];
  const mark = (info: any, kind: string): void => {
    const source = info?.index === undefined ? undefined : json.textures?.[info.index]?.source;
    if (source !== undefined && rank.indexOf(kind) > rank.indexOf(use.get(source) ?? '')) use.set(source, kind);
  };
  for (const m of json.materials ?? []) {
    mark(m.pbrMetallicRoughness?.baseColorTexture, 'color');
    mark(m.emissiveTexture, 'color');
    mark(m.pbrMetallicRoughness?.metallicRoughnessTexture, 'plain');
    mark(m.occlusionTexture, 'plain');
    mark(m.normalTexture, 'normal');
  }
  const head: number[] = [0x5845544b, (json.images ?? []).length], data: Uint8Array[] = [];
  (json.images ?? []).forEach((im: any, i: number) => {
    let png: Uint8Array | undefined;
    try {
      if (im.bufferView !== undefined) {
        const v = json.bufferViews[im.bufferView], buf = buffer(v.buffer)!;
        png = buf.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
      } else if (im.uri !== undefined && !im.uri.startsWith('data:')) png = new Uint8Array(readFileSync(resolve(dirname(file), decodeURIComponent(im.uri))));
      else if (im.uri) png = new Uint8Array(Buffer.from(im.uri.slice(im.uri.indexOf(',') + 1), 'base64'));
    } catch { png = undefined; }
    let image: { width: number; height: number; rgba: Uint8Array } | undefined;
    try { if (png && use.get(i) !== 'normal') { const d = decodePng(Buffer.from(png)); image = { width: d.width, height: d.height, rgba: new Uint8Array(d.rgba) }; } } catch { image = undefined; }
    if (!image || image.width % 4 || image.height % 4 || !use.has(i)) { head.push(0, 0, 0, 0); return; }
    let alpha = false;
    for (let p = 3; p < image.rgba.length; p += 4) if (image.rgba[p] < 255) { alpha = true; break; }
    const levels = mipmaps(image.rgba, image.width, image.height, use.get(i) === 'color').map((l) => compress(l.rgba, l.w, l.h, family, alpha));
    head.push(alpha ? 2 : 1, image.width, image.height, levels.length, ...levels.map((l) => l.length));
    data.push(...levels.map((l) => (l.length % 4 ? Uint8Array.from([...l, ...new Array(4 - (l.length % 4)).fill(0)]) : l)));
  });
  const top = new Uint8Array(new Uint32Array(head).buffer), out = new Uint8Array(top.length + data.reduce((n, d) => n + d.length, 0));
  out.set(top);
  let o = top.length;
  for (const d of data) { out.set(d, o); o += d.length; }
  return out;
}
