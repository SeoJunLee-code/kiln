// Is a drawn thing really seen? From the picture of what is on top (draw.ts) alone: on the screen,
// not covered, told apart from what is around it, and big enough. No game, no names, no state.
import { css, rgbOf } from '../../src/screen.ts';
import type { Item } from '../../src/screen.ts';
import type { Picture } from './draw.ts';

/** What a person gets of one item on one frame. Shares are 0..1. */
export interface Look {
  /** how much of its box is inside the screen */
  on: number;
  /** of what is inside, how much shows (a round or turned thing never fills its box) */
  top: number;
  /** how different it is from most of what is around it (0: the same colour), as `differ` counts */
  apart: number;
  /** its shorter side on the screen, in pixels */
  size: number;
}

/** `differ` below this: taken for one colour. */
export const SAME = 0.6;
/** Smaller than this (pixels) is not made out. */
export const SMALL = 3;

const lum = (c: string): number => {
  const v = rgbOf(c).map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const HEX = /^#[0-9a-f]{6}$/;
const known = new Map<string, number>();
/**
 * How far apart two colours are to the eye: 1 is the least that reads as two. Either the contrast
 * (WCAG ratio, 0.3 over 1) or the hue (a straight line of 60 in r, g, b) can do it.
 */
export function differ(a: string, b: string): number {
  if (a === b) return 0;
  const k = a < b ? `${a} ${b}` : `${b} ${a}`;
  let d = known.get(k);
  if (d === undefined) {
    // A colour that cannot be read from the file (a gradient) is no ground to say two are the same.
    if (!HEX.test(css(a)) || !HEX.test(css(b))) d = 1;
    else {
      const x = rgbOf(a), y = rgbOf(b), p = lum(a), q = lum(b);
      d = Math.max(((Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05) - 1) / 0.3, Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) / 60);
    }
    known.set(k, d);
  }
  return d;
}

/** `own`: the ids that are part of the thing (a car's wheels are the car). */
export function lookAt(p: Picture, it: Item, own: (id: number) => boolean = (id) => id === it.id): Look {
  const { s, cell, cols, rows } = p, size = Math.min(it.w, it.h);
  const r = it.turn ? Math.hypot(it.w, it.h) / 2 : 0, cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  const [bx, by, bw, bh] = it.turn ? [cx - r, cy - r, 2 * r, 2 * r] : [it.x, it.y, it.w, it.h];
  const w = Math.min(bx + bw, s.width) - Math.max(bx, 0), h = Math.min(by + bh, s.height) - Math.max(by, 0);
  const on = bw > 0 && bh > 0 && w > 0 && h > 0 ? (w * h) / (bw * bh) : 0;
  if (!on) return { on: 0, top: 0, apart: 0, size };
  const at = (x: number, y: number): number => Math.min(rows - 1, Math.max(0, Math.floor(y / cell))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x / cell)));
  const colour = (k: number): string => p.color[k] ?? s.background;
  if (it.kind === 'text') {
    // Letters are drawn over the boxes: what they are read against is what counts, at the worst place.
    let least = Infinity;
    for (let i = 0; i < 6; i++) least = Math.min(least, differ(it.color, colour(at(Math.max(bx, 0) + ((i + 0.5) * w) / 6, Math.max(by, 0) + h / 2))));
    return { on, top: 1, apart: least, size };
  }
  // A 12 x 12 net over what is inside: enough for a share, whatever the size.
  const mine = new Set<string>(), M = 12;
  let got = 0;
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const k = at(Math.max(bx, 0) + ((i + 0.5) * w) / M, Math.max(by, 0) + ((j + 0.5) * h) / M), n = p.top[k];
    if (n >= 0 && own(s.items[n].id)) { got++; mine.add(colour(k)); }
  }
  if (!got) return { on, top: 0, apart: 0, size };
  const m = Math.max(cell, size * 0.12), next: number[] = [];
  const side = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= s.width || y >= s.height) return;
    const k = at(x, y), n = p.top[k];
    if (n < 0 || !own(s.items[n].id)) next.push(Math.max(...[...mine].map((c) => differ(c, colour(k)))));
  };
  for (let i = 0; i < 8; i++) { const f = (i + 0.5) / 8; side(bx + f * bw, by - m); side(bx + f * bw, by + bh + m); side(bx - m, by + f * bh); side(bx + bw + m, by + f * bh); }
  next.sort((a, b) => a - b);
  return { on, top: got / (M * M), apart: next.length ? next[next.length >> 1] : 1, size };
}
