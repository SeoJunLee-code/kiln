// What is on a screenshot: patches of the seven colours the requests name (the end of every requests/*.md). Everything else is background.
import type { Picture } from '../../src/png.ts';

export const COLOURS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'magenta'] as const;
export type Colour = typeof COLOURS[number];
/** Which hues, in degrees, are which colour: midway between the named ones, so light and shade do not change the name. */
const HUES: [Colour, number, number][] = [['red', 345, 375], ['orange', 17, 41], ['yellow', 41, 70], ['green', 90, 160], ['cyan', 175, 208], ['blue', 212, 260], ['magenta', 285, 340]];
export interface Patch { colour: Colour; x: number; y: number; w: number; h: number; /** Pixels of the colour. */ area: number; cx: number; cy: number }

/** 0: background, else 1 + the index in COLOURS. */
function classOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (max < 80 || d < max * 0.5) return 0;
  let h = max === r ? 60 * ((g - b) / d) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  for (const [c, lo, hi] of HUES) if ((h >= lo && h < hi) || (h + 360 >= lo && h + 360 < hi)) return 1 + COLOURS.indexOf(c);
  return 0;
}

/** The patches of a picture, scaled to 960x540, touching pixels of one colour together; smaller than `min` pixels left out. */
export function patches(p: Picture, min = 30): Patch[] {
  const { width: w, height: h, rgba } = p, cls = new Uint8Array(w * h), k = 960 / w, ky = 540 / h, out: Patch[] = [], stack: number[] = [];
  for (let i = 0, j = 0; i < cls.length; i++, j += 4) cls[i] = classOf(rgba[j], rgba[j + 1], rgba[j + 2]);
  for (let s = 0; s < cls.length; s++) {
    const c = cls[s];
    if (!c) continue;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0, sx = 0, sy = 0;
    stack.push(s); cls[s] = 0;
    while (stack.length) {
      const i = stack.pop()!, x = i % w, y = (i - x) / w;
      n++; sx += x; sy += y;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && cls[i - 1] === c) { cls[i - 1] = 0; stack.push(i - 1); }
      if (x < w - 1 && cls[i + 1] === c) { cls[i + 1] = 0; stack.push(i + 1); }
      if (y > 0 && cls[i - w] === c) { cls[i - w] = 0; stack.push(i - w); }
      if (y < h - 1 && cls[i + w] === c) { cls[i + w] = 0; stack.push(i + w); }
    }
    if (n * k * ky >= min) out.push({ colour: COLOURS[c - 1], x: x0 * k, y: y0 * ky, w: (x1 - x0 + 1) * k, h: (y1 - y0 + 1) * ky, area: n * k * ky, cx: (sx / n + 0.5) * k, cy: (sy / n + 0.5) * ky });
  }
  return out;
}

export const of = (all: Patch[], c: Colour): Patch[] => all.filter((p) => p.colour === c).sort((a, b) => b.area - a.area);
export const areaOf = (all: Patch[], c: Colour): number => all.reduce((s, p) => s + (p.colour === c ? p.area : 0), 0);

/** The colour that most of a square of `size` pixels round (x, y) has, if it is one of the seven. */
export function colourAt(p: Picture, x: number, y: number, size = 12): Colour | undefined {
  const k = p.width / 960, n = new Array<number>(8).fill(0), half = size / 2;
  let all = 0;
  for (let j = Math.floor((y - half) * k); j < (y + half) * k; j++) for (let i = Math.floor((x - half) * k); i < (x + half) * k; i++) {
    if (i < 0 || j < 0 || i >= p.width || j >= p.height) continue;
    const at = (j * p.width + i) * 4;
    all++; n[classOf(p.rgba[at], p.rgba[at + 1], p.rgba[at + 2])]++;
  }
  for (let c = 1; c < 8; c++) if (n[c] * 2 > all) return COLOURS[c - 1];
  return undefined;
}
