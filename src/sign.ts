// Words and pictures that stand in a 3D scene: which things have one, where it stands, which way it looks and how large it
// is. The one copy of these rules, as src/view2.ts is for 2D: the 3D view draws by them (web/view3.ts, web/sign.ts) and the
// display list that `kiln prove`, `done` and `check` judge by is made from them (src/screen.ts, src/lint.ts).
//
//   label         above its box, facing the camera, LETTER units high (font: its size), with a dark or light rim
//   label flat=1  on its box's front or back, whichever the camera sees, turned with the box, made to fit
//   image         in place of its box, facing the camera, turned about the way it is looked at by `rot` about z
//   image flat=1  on its box's front and back, turned with the box
// All are hidden by what stands before them and grow smaller with distance. Words are lit by nothing, a picture by the day.
// What must always be seen, and at one size, is the screen's own instead: `pin pos` and `pin edge` (`spots`).
// Vectors are in the simulation's axes (y down) and units.
import { ONE } from './fx.ts';
import { frameOf, labelText } from './sim.ts';
/*ui*/import { big, linesOf } from './ui.ts';/*/ui*/
import type { Vals, World } from './world.ts';

/** Where a thing stands as it is drawn: its middle, its size, how it is turned. */
export interface Stand { c: number[]; s: number[]; q?: number[] }
/** The camera: where it is, and the ways across the picture, up it and into it (unit vectors). */
export interface Cam { e: number[]; x: number[]; up: number[]; f: number[] }
/** The camera at `e` (simulation's axes) by its view matrix (`m`: column by column, y up, as the renderers have it). */
export const camOf = (e: number[], m: ArrayLike<number>): Cam => ({ e: e.slice(0, 3), x: [m[0], -m[4], m[8]], up: [m[1], -m[5], m[9]], f: [-m[2], m[6], -m[10]] });
/** One of them: its middle, the ways across it and down it (unit vectors), its size in units. */
export interface Sign {
  id: number; c: number[]; x: number[]; y: number[]; w: number; h: number; flat: boolean;
  /** Words: their lines, the units a letter is high, their colour (as written, or the default against what they are on), whether they have a rim. */
  lines?: string[]; em: number; ink: string; rim: boolean;
  /** A picture: its file, and the part of it shown: left, top, right, bottom as shares of it (left past right: mirrored). */
  image?: string; part: number[];
}

/** How high letters are and how far apart lines, in units (0.42 as in 2D). */
export const LETTER = 0.42, LINE = 1.4;
const DARK = '#14161a', LIGHT = '#d7dbe2';

const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const go = (a: number[], b: number[], k: number): number[] => a.map((v, i) => v + b[i] * k);
/** A vector turned by a quaternion. */
const turn = (v: number[], q?: number[]): number[] => {
  if (!q) return v;
  const l = Math.hypot(...q) || 1, [x, y, z, w] = q.map((n) => n / l), tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};

/** Stands in the world: not the screen's own, nor a cell of a grid, nor a menu while the game goes on. */
const there = (w: World, id: number): boolean => w.has(id, 'pos') && !w.has(id, 'pin') && !w.has(id, 'in')/*pause*/ && (!w.has(id, 'menu') || !!w.paused)/*/pause*/;
/** Has a picture in the 3D view: 1 in place of its box, 2 on it. */
export const pictured = (w: World, id: number): number => { const sp = w.get(id, 'sprite'); return sp?.image && !sp.mesh && w.has(id, 'box') && there(w, id) ? (sp.flat ? 2 : 1) : 0; };

/** How light a colour (0..1 each of r, g, b) is, 0..1. */
export const light = (c: number[]): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/** Words in lines no wider than `most`, or none when a word is wider than that. */
function broken(text: string, most: number, wide: (s: string) => number): string[] | undefined {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const on = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (wide(word) > most) return undefined;
    if (!out.length || wide(on) > most) out.push(word); else out[out.length - 1] = on;
  }
  return out;
}

/**
 * Every one there is, in no order. `stand`: where a thing is; `wide`: how wide a line is, in letters' heights;
 * `rgb`: a CSS colour's r, g, b (0..1); `came`: whether a picture's file is there (until then its box is drawn).
 */
export function signs(w: World, cam: Cam, stand: (id: number) => Stand, wide: (line: string, id: number) => number, rgb: (css: string) => number[], came: (file: string) => boolean = () => true): Sign[] {
  const out: Sign[] = [], down = cam.up.map((v) => -v);
  // On a box's front or back (+z or -z of it, as it is turned), whichever the camera is before; `n` of them already there.
  const on = ({ c, s, q }: Stand, n: number): Pick<Sign, 'c' | 'x' | 'y' | 'flat'> => {
    const z = turn([0, 0, 1], q), k = dot(go(cam.e, c, -1), z) < 0 ? -1 : 1, far = Math.hypot(...go(cam.e, c, -1));
    return { c: go(c, z, k * (s[2] / 2 + (0.004 + far * 0.001) * (n + 1))), x: turn([k, 0, 0], q), y: turn([0, 1, 0], q), flat: true };
  };
  for (const id of w.query('sprite')) {
    const how = pictured(w, id), sp: Vals = w.get(id, 'sprite')!;
    if (!how || !came(sp.image)) continue;
    // One frame of a sheet, mirrored when the entity looks left (2D's rule).
    const an: Vals | undefined = w.get(id, 'anim'), all = Math.max(1, an?.frames ?? 1), cols = Math.min(all, an?.cols || all), rows = Math.ceil(all / cols), f = an ? frameOf(w, id) : 0;
    const l = (f % cols) / cols, t = Math.floor(f / cols) / rows, r = l + 1 / cols, b = stand(id), z = b.q ? 2 * Math.atan2(b.q[2], b.q[3]) : 0, cos = Math.cos(z), sin = Math.sin(z);
    out.push({
      id, w: b.s[0], h: b.s[1], em: 0, ink: '', rim: false, image: sp.image, part: an?.face === -1 ? [r, t, l, t + 1 / rows] : [l, t, r, t + 1 / rows],
      ...(how > 1 ? on(b, 0) : { c: b.c, x: go(cam.x.map((v) => v * cos), down, sin), y: go(down.map((v) => v * cos), cam.x, -sin), flat: false }),
    });
  }
  for (const id of w.query('label')) {
    if (!there(w, id)) continue;
    const l: Vals = w.get(id, 'label')!, b = stand(id), box = w.has(id, 'box'), flat = !!l.flat, how = pictured(w, id);
    let lines = /*ui*/linesOf(w, id) || /*/ui*/[labelText(w, id)];
    if (!lines.some((s) => s.trim())) continue;
    let em = LETTER/*ui*/ * big(w, id)/*/ui*/;
    // On its box: in as many lines as make the letters largest (its own, where `wrap` says them), smaller where they do not fit.
    if (flat && box/*ui*/ && !w.has(id, 'wrap')/*/ui*/) for (let k = em; k > em / 20; k *= 0.95) {
      const fit = broken(lines.join(' '), b.s[0] * 0.92 / k, (s) => wide(s, id));
      if (fit && fit.length * LINE * k <= b.s[1] * 0.92) { lines = fit; break; }
    }
    const across = Math.max(...lines.map((s) => wide(s, id))), high = lines.length * LINE;
    if (flat && box) em = Math.min(em, b.s[0] * 0.92 / across, b.s[1] * 0.92 / high);
    // Words on a board stand out from it: the default colour is the light one, or the dark one on a light board.
    const sp = w.get(id, 'sprite'), own = (sp?.color as string) ?? 'white', bare = !box || (!sp && w.has(id, 'trigger')), board = flat && !bare && !how;
    const ink = (l.color ?? 'white') !== 'white' ? l.color : board && light(rgb(own === 'white' ? (w.has(id, 'solid') ? '#59616e' : LIGHT) : own)) > 0.5 ? DARK : LIGHT;
    const it = { id, lines, em, ink, rim: !board, part: [0, 0, 1, 1], w: across * em, h: high * em };
    if (flat) { out.push({ ...it, ...on(b, +(how > 1)) }); continue; }
    // Over the box as the camera sees it: how far its corners reach up the picture, then the words. Straight up in the world,
    // so that they lean into no wall behind it, and with the camera high above more and more up the picture instead.
    const reach = how === 1 ? b.s[1] / 2 : box ? [0, 1, 2].reduce((n, i) => n + Math.abs(dot(turn([+(i === 0), +(i === 1), +(i === 2)], b.q), cam.up)) * b.s[i] / 2, 0) : 0;
    const steep = Math.min(1, Math.max(0, (-cam.up[1] - 0.3) / 0.3)), way = [cam.up[0] * (1 - steep), cam.up[1] * (1 - steep) - steep, cam.up[2] * (1 - steep)];
    out.push({ ...it, c: go(b.c, way, (reach + 0.08 + it.h / 2) / dot(way, cam.up)), x: cam.x, y: down, flat: false });
  }
  return out;
}

/** Where on the picture a point is: right and down from its middle in pixels, and how far in; `ch`: its height. Behind the camera the first two only say which way. */
export const seenAt = (cam: Cam, fov: number, ch: number, p: number[]): number[] => {
  const d = go(p, cam.e, -1), z = dot(d, cam.f), k = ch / 2 / Math.tan((fov * Math.PI) / 360) / (z > 0.1 ? z : 1e-6);
  return [dot(d, cam.x) * k, -dot(d, cam.up) * k, z];
};
/** Pinned to where it is: 1 while that is in view (`pin pos`), 2 held at the edge of the view on its side while it is not (`pin edge`). */
export const held = (w: World, id: number): number => (w.has(id, 'pin') && w.has(id, 'pos') ? ['pos', 'edge'].indexOf(w.get(id, 'pin')!.where as string) + 1 : 0);
/** Where on the screen each of those is, in pixels; undefined for one out of view. `at`: as `seenAt` says it of an entity's pos. */
export function spots(w: World, cw: number, ch: number, at: (id: number) => number[]): Map<number, number[] | undefined> {
  const out = new Map<number, number[] | undefined>(), u = Math.min(cw, ch) / 12;
  for (const id of w.query('pin', 'pos')) {
    const how = held(w, id);
    if (!how) continue;
    let [x, y, z] = at(id);
    const b: Vals | undefined = w.get(id, 'box'), wide = (b ? b.w / ONE : w.has(id, 'label') ? wideOf(labelText(w, id)) * LETTER : 0) * u / 2, high = (b ? b.h / ONE : LETTER) * u / 2;
    // Along the line from the middle of the view, so that it says which way to turn.
    if (how > 1) { const k = Math.min(1, (cw / 2 - wide - u * 0.3) / Math.abs(x), (ch / 2 - high - u * 0.3) / Math.abs(y)); x *= k; y *= k; }
    out.set(id, how > 1 || (z > 0.1 && Math.abs(x) < cw / 2 + wide && Math.abs(y) < ch / 2 + high) ? [cw / 2 + x, ch / 2 + y] : undefined);
  }
  return out;
}

/** The four corners of one: left top, right top, right bottom, left bottom. */
export const corners = ({ c, x, y, w, h }: Sign): number[][] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => go(go(c, x, a * w / 2), y, b * h / 2));

/** How wide a line is, in letters' heights, where nothing can measure it: a Latin letter is 0.6 of its height, a Hangul, kana or Han one as wide as it is high. */
export const wideOf = (s: string): number => { let n = 0; for (const ch of s) n += /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\u{1f300}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(ch) ? 1 : 0.6; return n; };
