// The block formats of compressed textures read back, written from their specifications (the
// Khronos Data Format Specification: BC1, BC4, ETC1, EAC), to check src/vram.ts against: by itself
// in vram.test.ts, and against what a GPU unpacks in frames.test.ts.
export function decodeBc1(b: Uint8Array, at: number, four: boolean): number[][] {
  const c0 = b[at] | (b[at + 1] << 8), c1 = b[at + 2] | (b[at + 3] << 8);
  const f = (c: number) => { const r = (c >> 11) & 31, g = (c >> 5) & 63, bl = c & 31; return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (bl << 3) | (bl >> 2)]; };
  const a = f(c0), bb = f(c1);
  const pal = c0 > c1 || four ? [a, bb, a.map((x, i) => Math.floor((2 * x + bb[i]) / 3)), a.map((x, i) => Math.floor((x + 2 * bb[i]) / 3))] : [a, bb, a.map((x, i) => (x + bb[i]) >> 1), [0, 0, 0]];
  const out: number[][] = [];
  for (let p = 0; p < 16; p++) out.push(pal[(b[at + 4 + (p >> 2)] >> ((p & 3) * 2)) & 3]);
  return out;
}
export function decodeBc4(b: Uint8Array, at: number): number[] {
  const a0 = b[at], a1 = b[at + 1];
  const v = a0 > a1 ? [a0, a1, ...[1, 2, 3, 4, 5, 6].map((k) => Math.floor(((7 - k) * a0 + k * a1) / 7))] : [a0, a1, ...[1, 2, 3, 4].map((k) => Math.floor(((5 - k) * a0 + k * a1) / 5)), 0, 255];
  let bits = 0n; for (let k = 0; k < 6; k++) bits |= BigInt(b[at + 2 + k]) << BigInt(k * 8);
  return Array.from({ length: 16 }, (_, p) => v[Number((bits >> BigInt(p * 3)) & 7n)]);
}
const T = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
export function decodeEtc1(b: Uint8Array, at: number): number[][] {
  const diff = (b[at + 3] >> 1) & 1, flip = b[at + 3] & 1, t1 = b[at + 3] >> 5, t2 = (b[at + 3] >> 2) & 7;
  let base1: number[], base2: number[];
  if (diff) {
    const q = [0, 1, 2].map((c) => b[at + c] >> 3), d = [0, 1, 2].map((c) => { const x = b[at + c] & 7; return x >= 4 ? x - 8 : x; });
    const e = (x: number) => (x << 3) | (x >> 2);
    base1 = q.map(e); base2 = q.map((x, c) => e(x + d[c]));
  } else { base1 = [0, 1, 2].map((c) => (b[at + c] >> 4) * 17); base2 = [0, 1, 2].map((c) => (b[at + c] & 15) * 17); }
  const msb = (b[at + 4] << 8) | b[at + 5], lsb = (b[at + 6] << 8) | b[at + 7];
  const out: number[][] = [];
  for (let p = 0; p < 16; p++) {
    const x = p % 4, y = p >> 2, i = x * 4 + y;
    const second = flip ? y >= 2 : x >= 2;
    const idx = (((msb >> i) & 1) << 1) | ((lsb >> i) & 1);
    const t = second ? t2 : t1, m = (idx & 2 ? -1 : 1) * T[t][idx & 1], base = second ? base2 : base1;
    out.push(base.map((v) => Math.max(0, Math.min(255, v + m))));
  }
  return out;
}
const E = [[-3,-6,-9,-15,2,5,8,14],[-3,-7,-10,-13,2,6,9,12],[-2,-5,-8,-13,1,4,7,12],[-2,-4,-6,-13,1,3,5,12],[-3,-6,-8,-12,2,5,7,11],[-3,-7,-9,-11,2,6,8,10],[-4,-7,-8,-11,3,6,7,10],[-3,-5,-8,-11,2,4,7,10],[-2,-6,-8,-10,1,5,7,9],[-2,-5,-8,-10,1,4,7,9],[-2,-4,-8,-10,1,3,7,9],[-2,-5,-7,-10,1,4,6,9],[-3,-4,-7,-10,2,3,6,9],[-1,-2,-3,-10,0,1,2,9],[-4,-6,-8,-9,3,5,7,8],[-3,-5,-7,-9,2,4,6,8]];
export function decodeEac(b: Uint8Array, at: number): number[] {
  const base = b[at], mul = b[at + 1] >> 4, t = b[at + 1] & 15;
  let bits = 0n; for (let k = 0; k < 6; k++) bits = (bits << 8n) | BigInt(b[at + 2 + k]);
  return Array.from({ length: 16 }, (_, p) => { const i = (p % 4) * 4 + (p >> 2); const idx = Number((bits >> BigInt(45 - i * 3)) & 7n); return Math.max(0, Math.min(255, base + E[t][idx] * mul)); });
}

/** A whole image of `family` blocks (`alpha`: BC3 / ETC2 RGBA8) back to RGBA in rows. */
export function decode(data: Uint8Array, w: number, h: number, family: 'bc' | 'etc2', alpha: boolean): Uint8Array {
  const out = new Uint8Array(w * h * 4), size = alpha ? 16 : 8, bw = Math.ceil(w / 4);
  for (let by = 0; by < Math.ceil(h / 4); by++) for (let bx = 0; bx < bw; bx++) {
    const at = (by * bw + bx) * size, c = at + (alpha ? 8 : 0);
    const col = family === 'bc' ? decodeBc1(data, c, alpha) : decodeEtc1(data, c);
    const al = alpha ? (family === 'bc' ? decodeBc4(data, at) : decodeEac(data, at)) : null;
    for (let p = 0; p < 16; p++) {
      const x = bx * 4 + (p & 3), y = by * 4 + (p >> 2);
      if (x < w && y < h) out.set([...col[p], al ? al[p] : 255], (y * w + x) * 4);
    }
  }
  return out;
}
