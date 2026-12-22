// What a screen shows, counted from its pixels alone: no model looks at it (docs/FIRST-SCREEN-2026-12-22.ko.md).
//
//   node scripts/firstscreen.ts LABEL=DIR [LABEL=DIR ...] [--csv]     each PNG of each folder, then medians
//
// A NAME.png with a NAME2.png beside it (the same screen half a second on, no key pressed) also gives `moving`.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng } from '../src/png.ts';
import type { Picture } from '../src/png.ts';

/** Every screen is brought to this height first, by averaging, so that a window's size is not what is measured. */
export const TALL = 360;
const BLOCK = 12;

export function toHeight(p: Picture, tall = TALL): Picture {
  const height = Math.min(tall, p.height), k = p.height / height, width = Math.max(1, Math.round(p.width / k));
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = Math.floor(x * k), y0 = Math.floor(y * k), x1 = Math.min(p.width, Math.max(x0 + 1, Math.floor((x + 1) * k))), y1 = Math.min(p.height, Math.max(y0 + 1, Math.floor((y + 1) * k)));
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++, n++) { const o = (j * p.width + i) * 4; r += p.rgba[o]; g += p.rgba[o + 1]; b += p.rgba[o + 2]; }
    const o = (y * width + x) * 4;
    rgba[o] = r / n; rgba[o + 1] = g / n; rgba[o + 2] = b / n; rgba[o + 3] = 255;
  }
  return { width, height, rgba };
}

export interface Stats { one: number; flat: number; soft: number; busy: number; colors: number; hues: number; dark: number; moving?: number }
export const NAMES: Record<keyof Stats, string> = {
  one: 'share of the screen that is its commonest colour',
  flat: `share of ${BLOCK}x${BLOCK} blocks of a single colour`,
  soft: 'share of blocks that shade a little (a gradient, a texture), 3 to 48 of 255',
  busy: 'share of blocks with a strong edge or drawing in them, over 48',
  colors: 'colours in use: e to the entropy of the colours at 4 bits a channel',
  hues: 'of 12 hues, those on 0.5% of the screen or more',
  dark: 'share of the screen darker than 32 of 255',
  moving: 'share of the screen that changes in half a second with no key pressed',
};

export function stats(picture: Picture, later?: Picture): Stats {
  const p = toHeight(picture), n = p.width * p.height, c = p.rgba, count = new Map<number, number>(), hue = new Array<number>(12).fill(0);
  let dark = 0;
  for (let i = 0; i < n * 4; i += 4) {
    const r = c[i], g = c[i + 1], b = c[i + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    count.set(k, (count.get(k) ?? 0) + 1);
    if (hi < 32) dark++;
    if (d > 40) hue[Math.floor(((hi === r ? (g - b) / d + 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) * 2) % 12]++;
  }
  let entropy = 0, one = 0;
  for (const v of count.values()) { entropy -= (v / n) * Math.log(v / n); one = Math.max(one, v / n); }
  let flat = 0, soft = 0, busy = 0, blocks = 0;
  for (let y = 0; y + BLOCK <= p.height; y += BLOCK) for (let x = 0; x + BLOCK <= p.width; x += BLOCK) {
    let range = 0;
    for (let ch = 0; ch < 3; ch++) {
      let lo = 255, hi = 0;
      for (let j = 0; j < BLOCK; j++) for (let i = 0; i < BLOCK; i++) { const v = c[((y + j) * p.width + x + i) * 4 + ch]; if (v < lo) lo = v; if (v > hi) hi = v; }
      range = Math.max(range, hi - lo);
    }
    blocks++;
    if (range < 3) flat++; else if (range <= 48) soft++; else busy++;
  }
  const out: Stats = { one, flat: flat / blocks, soft: soft / blocks, busy: busy / blocks, colors: Math.exp(entropy), hues: hue.filter((h) => h >= n * 0.005).length, dark: dark / n };
  if (later) {
    const q = toHeight(later);
    let moved = 0;
    if (q.width === p.width && q.height === p.height) for (let i = 0; i < n * 4; i += 4) if (Math.max(Math.abs(c[i] - q.rgba[i]), Math.abs(c[i + 1] - q.rgba[i + 1]), Math.abs(c[i + 2] - q.rgba[i + 2])) > 8) moved++;
    out.moving = moved / n;
  }
  return out;
}

/**
 * The three signs of a screen nobody drew, and where each begins. Set 2026-12-22 on the design half (16 first screens
 * people made, 16 agents made with Kiln) before the other half was opened. A screen with two of them or more is `plain`.
 * They are signs and not a goal: noise over the whole screen would clear all three and look no better.
 */
export const SIGNS: [name: string, has: (s: Stats) => boolean][] = [
  ['flat', (s) => s.flat > 0.3],
  ['few', (s) => s.colors < 6],
  ['still', (s) => s.moving !== undefined && s.moving < 0.0005],
];
export const signs = (s: Stats): string[] => SIGNS.filter(([, has]) => has(s)).map(([n]) => n);

export const median = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** The chance that one of `a` is above one of `b`, ties half: 0.5 is no difference, 0 or 1 is none in common. */
export const above = (a: number[], b: number[]): number => { let s = 0; for (const x of a) for (const y of b) s += x > y ? 1 : x === y ? 0.5 : 0; return s / (a.length * b.length); };

if (process.argv[1]?.endsWith('firstscreen.ts')) {
  const args = process.argv.slice(2), csv = args.includes('--csv'), keys = Object.keys(NAMES) as (keyof Stats)[];
  const sets = args.filter((a) => a.includes('=')).map((a) => {
    const [label, dir] = a.split('=');
    const files = readdirSync(dir).filter((f) => f.endsWith('.png') && !(f.endsWith('2.png') && existsSync(join(dir, f.replace('2.png', '.png'))))).sort();
    return { label, rows: files.map((f) => { const l = join(dir, f.replace('.png', '2.png')); return { f, s: stats(decodePng(readFileSync(join(dir, f))), existsSync(l) ? decodePng(readFileSync(l)) : undefined) }; }) };
  });
  if (!sets.length) { console.log('usage: node scripts/firstscreen.ts LABEL=DIR [LABEL=DIR ...] [--csv]'); process.exit(2); }
  const fmt = (v: number | undefined): string => (v === undefined ? '-' : v.toFixed(v < 2 ? 3 : 1));
  if (csv) { console.log(['set', 'file', ...keys, 'signs'].join(',')); for (const { label, rows } of sets) for (const { f, s } of rows) console.log([label, f, ...keys.map((k) => fmt(s[k])), signs(s).join('+')].join(',')); }
  const col = (rows: { s: Stats }[], k: keyof Stats): number[] => rows.map((r) => r.s[k]).filter((v): v is number => v !== undefined);
  console.log(['measure'.padEnd(8), ...sets.map((s) => `${s.label}(${s.rows.length})`.padStart(16)), ...(sets.length > 1 ? sets.slice(1).map((s) => `P(${sets[0].label}>${s.label})`.padStart(18)) : [])].join(' '));
  for (const k of keys) {
    const v = sets.map((s) => col(s.rows, k));
    console.log([k.padEnd(8), ...v.map((x) => (x.length ? fmt(median(x)) : '-').padStart(16)), ...v.slice(1).map((x) => (x.length && v[0].length ? above(v[0], x).toFixed(2) : '-').padStart(18))].join(' '));
  }
  for (const { label, rows } of sets) console.log(`plain ${label} ${rows.filter((r) => signs(r.s).length > 1).length}/${rows.length}  (${SIGNS.map(([n, has]) => `${n} ${rows.filter((r) => has(r.s)).length}`).join(', ')})`);
}
