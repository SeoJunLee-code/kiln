// Environment maps for the WebGPU renderer's image-based light (borrow 8, after the split sum of
// Karis's "Real Shading in Unreal Engine 4" and Khronos glTF-IBL-Sampler).
//
//   node scripts/envmap.ts studio OUT.png    a lit room made here (soft boxes in a grey room)
//   node scripts/envmap.ts viewer OUT.png    the same, light, for looking at one model (`look MODEL`)
//   node scripts/envmap.ts IN.hdr OUT.png    a Radiance .hdr picture (equirectangular)
//
// The light from every direction is filtered on the CPU, once, into one PNG that a scene names
// with `sky env=OUT.png`: rows of equirectangular pictures, each half the size of the one above,
// the first sharp (a mirror) and each next as a rougher surface sees it (GGX, roughness 0, 0.25,
// 0.5, 0.75, 1), then a small row of the light a matte surface takes in (cosine, divided by pi).
// Values above 1 are kept as RGBM: the color divided by RANGE * alpha. `web/gpu.ts` reads the
// rows by the same layout (`ROWS`).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, encodePng } from '../src/png.ts';

export const WIDTH = 128, RANGE = 8;
/** Each row: x, y, width, height in the PNG. Five GGX levels, then the matte row. */
export const ROWS: [number, number, number, number][] = [];
for (let k = 0, y = 0; k < 5; y += 64 >> k, k++) ROWS.push([0, y, WIDTH >> k, 64 >> k]);
ROWS.push([0, 124, 16, 8]);
export const HEIGHT = 132;

type Light = (d: number[]) => number[];
/** An equirectangular picture of linear light, w by h, three floats a texel. */
export interface Sphere { w: number; h: number; data: Float32Array }

/** Direction of a texel's middle: u turns about y (0 looks down -z), v from up (0) to down (1). */
export const direction = (u: number, v: number): number[] => {
  const phi = (u - 0.5) * 2 * Math.PI, theta = v * Math.PI;
  return [Math.sin(theta) * Math.sin(phi), Math.cos(theta), -Math.sin(theta) * Math.cos(phi)];
};

export function sample(light: Light, w: number, h: number): Sphere {
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(light(direction((x + 0.5) / w, (y + 0.5) / h)), (y * w + x) * 3);
  return { w, h, data };
}

/** A grey room lit by soft boxes: a wide one overhead, a warm one to the left, a cool strip to the right. */
export const studio: Light = ([x, y, z]) => {
  // Each panel: where its middle is (degrees about y from -z, and up from the horizon), its half size, its light.
  const panels: [number, number, number, number, number[]][] = [[30, 70, 40, 12, [7, 7, 7]], [-70, 20, 14, 14, [6, 5, 4]], [110, 15, 5, 30, [3, 3.8, 4.8]]];
  const az = (Math.atan2(x, -z) * 180) / Math.PI, el = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
  for (const [a, e, da, de, light] of panels) if (Math.abs(((az - a + 540) % 360) - 180) < da && Math.abs(el - e) < de) return light;
  return y > 0 ? [0.3, 0.31, 0.33] : [0.14 + 0.04 * y, 0.13 + 0.04 * y, 0.12 + 0.04 * y];
};

/** A light room for looking at one model (`look MODEL`): the studio's soft boxes, brighter, in walls that run from dim at the horizon to white overhead, and a white card low in front, so a mirror facing the camera of `look MODEL` shows light to dark. */
export const viewer: Light = ([x, y, z]) => {
  const panels: [number, number, number, number, number[]][] = [[30, 70, 40, 12, [12, 12, 12]], [-70, 20, 14, 14, [9, 8.5, 8]], [110, 15, 5, 30, [7, 7.5, 8]], [-155, -20, 6, 5, [6, 6, 6]]];
  const az = (Math.atan2(x, -z) * 180) / Math.PI, el = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI;
  for (const [a, e, da, de, light] of panels) if (Math.abs(((az - a + 540) % 360) - 180) < da && Math.abs(el - e) < de) return light;
  const w = y > 0 ? 0.2 + 0.9 * y : 0.2 + 0.25 * y;
  return [w, w, w * 1.03];
};

/** A Radiance .hdr (RGBE, flat or run-length rows) as linear light. */
export function readHdr(file: Uint8Array): Sphere {
  let at = 0;
  const line = (): string => { let s = ''; while (file[at] !== 10) s += String.fromCharCode(file[at++]); at++; return s; };
  if (!line().startsWith('#?')) throw new Error('not a Radiance .hdr file');
  for (let l = line(); l !== ''; l = line()) if (l.startsWith('FORMAT=') && l !== 'FORMAT=32-bit_rle_rgbe') throw new Error(`.hdr ${l} is not read`);
  const size = /-Y (\d+) \+X (\d+)/.exec(line());
  if (!size) throw new Error('.hdr: only -Y h +X w pictures are read');
  const h = +size[1], w = +size[2], data = new Float32Array(w * h * 3), row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (file[at] === 2 && file[at + 1] === 2 && ((file[at + 2] << 8) | file[at + 3]) === w) {
      at += 4;
      for (let c = 0; c < 4; c++) for (let x = 0; x < w;) {
        let n = file[at++];
        if (n > 128) { n -= 128; const v = file[at++]; while (n--) row[(x++) * 4 + c] = v; } else while (n--) row[(x++) * 4 + c] = file[at++];
      }
    } else { row.set(file.subarray(at, at + w * 4)); at += w * 4; }
    for (let x = 0; x < w; x++) {
      const e = row[x * 4 + 3], f = e ? 2 ** (e - 136) : 0;
      for (let c = 0; c < 3; c++) data[(y * w + x) * 3 + c] = row[x * 4 + c] * f;
    }
  }
  return { w, h, data };
}

/**
 * The picture shrunk by averaging to w by h (at least that size). Each source texel goes to the
 * texel its corner falls in, so a size that is not a multiple gives boxes one texel apart in size.
 */
export function shrinkTo(s: Sphere, w: number, h: number): Sphere {
  const data = new Float32Array(w * h * 3), cols = new Float64Array(w), rows = new Float64Array(h);
  const col = (x: number): number => Math.floor((x * w) / s.w), row = (y: number): number => Math.floor((y * h) / s.h);
  for (let x = 0; x < s.w; x++) cols[col(x)]++;
  for (let y = 0; y < s.h; y++) rows[row(y)]++;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) for (let c = 0; c < 3; c++) data[(row(y) * w + col(x)) * 3 + c] += s.data[(y * s.w + x) * 3 + c] / (cols[col(x)] * rows[row(y)]);
  return { w, h, data };
}

/**
 * Each output texel's direction n sees the source weighted by `weight(n . l, n)` times the solid
 * angle of the source texel, the weights summing to 1. GGX for a surface of roughness r seen
 * head-on (n = v), as the split sum does; the cosine for the matte row.
 */
function filter(src: Sphere, w: number, h: number, weight: (nl: number, nh: number) => number): Sphere {
  const dirs: number[][] = [], area: number[] = [];
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
    dirs.push(direction((x + 0.5) / src.w, (y + 0.5) / src.h));
    area.push(Math.sin(((y + 0.5) / src.h) * Math.PI));
  }
  return sample((n) => {
    let sum = 0;
    const out = [0, 0, 0];
    dirs.forEach((l, i) => {
      const nl = n[0] * l[0] + n[1] * l[1] + n[2] * l[2];
      if (nl <= 0) return;
      const wt = weight(nl, Math.sqrt((1 + nl) / 2)) * area[i];
      sum += wt;
      for (let c = 0; c < 3; c++) out[c] += src.data[i * 3 + c] * wt;
    });
    return out.map((v) => v / sum);
  }, w, h);
}

const ggx = (rough: number) => (nl: number, nh: number): number => {
  const a2 = rough ** 4, s = nh * nh * (a2 - 1) + 1;
  return (a2 / (s * s)) * nl;
};

/** The PNG's pixels for a picture of the light all around, at least WIDTH by WIDTH/2. */
export function prefilter(src: Sphere): Uint8Array {
  const base = shrinkTo(src, WIDTH, WIDTH / 2);
  const rgba = new Uint8Array(WIDTH * HEIGHT * 4);
  ROWS.forEach(([x0, y0, w, h], k) => {
    const level = k === 0 ? base : k < 5 ? filter(base, w, h, ggx(k / 4)) : filter(shrinkTo(base, 32, 16), w, h, (nl) => nl);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = [0, 1, 2].map((i) => level.data[(y * w + x) * 3 + i] / RANGE);
      const m = Math.min(1, Math.ceil(Math.max(...c, 1e-6) * 255) / 255);
      rgba.set([...c.map((v) => Math.round(Math.min(1, v / m) * 255)), Math.round(m * 255)], ((y0 + y) * WIDTH + x0 + x) * 4);
    }
  });
  return rgba;
}

/** What a texel of the PNG holds, back as linear light. */
export const decode = (rgba: Uint8Array, x: number, y: number): number[] => {
  const i = (y * WIDTH + x) * 4, m = (rgba[i + 3] / 255) * RANGE;
  return [0, 1, 2].map((c) => (rgba[i + c] / 255) * m);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) { console.error('usage: node scripts/envmap.ts studio|viewer|IN.hdr OUT.png'); process.exit(1); }
  const src = from === 'studio' || from === 'viewer' ? sample(from === 'studio' ? studio : viewer, 512, 256) : readHdr(readFileSync(from));
  if (src.w < WIDTH || src.h < WIDTH / 2) throw new Error(`${from} is ${src.w}x${src.h}; it needs at least ${WIDTH}x${WIDTH / 2}`);
  writeFileSync(to, encodePng({ width: WIDTH, height: HEIGHT, rgba: prefilter(src) }));
  if (decodePng(readFileSync(to)).width !== WIDTH) throw new Error('the PNG did not read back');
  console.log(`${to}: ${WIDTH}x${HEIGHT}`);
}
