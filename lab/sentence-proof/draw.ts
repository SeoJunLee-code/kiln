// The screen as the player really draws it, and one picture of what is on top where.
//
// src/screen.ts is the engine's display list. Two rules of web/player.ts are not in it (seen
// 2026-12-22 against real pictures): a sprite with parallax below 100 is a far layer, drawn before
// the level's tiles and everything else; and a label with `font` is larger than the usual text (and
// may be wrapped). They are put right here, in the list, until the engine's own list has them.
import { ONE } from '../../src/fx.ts';
import { colorIn, screenOf } from '../../src/screen.ts';
import type { Bounds, ImageLook, Item, Screen, View } from '../../src/screen.ts';
import { linesOf } from '../../src/ui.ts';
import type { World } from '../../src/world.ts';

const u = (n: unknown): number => ((n as number) ?? 0) / ONE;

export function drawn(w: World, b: Bounds, view: View, look?: ImageLook, heardFrom?: number): Screen {
  const s = screenOf(w, b, view, heardFrom, look), far: Item[] = [], rest: Item[] = [];
  for (const it of s.items) (it.id >= 0 && !it.pinned && it.depth === undefined && ((w.get(it.id, 'sprite')?.parallax as number) ?? 100) < 100 ? far : rest).push(it);
  if (far.length) { s.items = [...far, ...rest]; s.items.forEach((it, i) => { it.order = i; }); }
  // A sheet of frames shows one of them: the look read from the whole sheet says only its colour.
  for (const it of s.items) if (it.grid && it.id >= 0 && w.has(it.id, 'anim')) delete it.grid;
  for (const it of s.items) {
    if (it.kind !== 'text' || it.id < 0 || !(w.has(it.id, 'font') || w.has(it.id, 'wrap'))) continue;
    const k = (u(w.get(it.id, 'font')?.size) || 0.42) / 0.42, lines = linesOf(w, it.id), size = Math.max(11, it.h * k), lh = (size * 0.6) / 0.42;
    const wide = Math.max(...lines.map((l) => l.length)) * size * 0.6, high = lh * lines.length, where = w.has(it.id, 'box') ? '' : (w.get(it.id, 'pin')?.where as string) ?? '-';
    const ax = where.includes('left') ? 0 : where.includes('right') ? 1 : 0.5, ay = where === '-' || where.includes('bottom') ? 1 : where.includes('top') ? 0 : 0.5;
    Object.assign(it, { x: it.x + it.w * ax - wide * ax, y: it.y + it.h * ay - high * ay, w: wide, h: high, text: lines.join(' ') });
  }
  return s;
}

/** What is on top at each cell of a grid over the screen, and its colour. One pass over the items, however many there are. */
export interface Picture { cols: number; rows: number; cell: number; top: Int32Array; color: (string | undefined)[]; s: Screen }
const NONE = -1;

export function paint(s: Screen, cell = s.mode === '3d' ? 6 : 3): Picture {
  const cols = Math.ceil(s.width / cell), rows = Math.ceil(s.height / cell), top = new Int32Array(cols * rows).fill(NONE), color: (string | undefined)[] = new Array(cols * rows);
  const p: Picture = { cols, rows, cell, top, color, s };
  if (s.camera && s.solids) solid(p);
  s.items.forEach((it, n) => {
    if (it.kind === 'text' || it.depth !== undefined || it.color === 'transparent' || (it.alpha ?? 1) < 0.5) return;
    const r = it.turn ? Math.hypot(it.w, it.h) / 2 : 0, cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    const [x0, y0, x1, y1] = it.turn ? [cx - r, cy - r, cx + r, cy + r] : [it.x, it.y, it.x + it.w, it.y + it.h];
    const a = Math.max(0, Math.ceil(x0 / cell - 0.5)), c = Math.min(cols - 1, Math.ceil(x1 / cell - 0.5) - 1), b = Math.max(0, Math.ceil(y0 / cell - 0.5)), d = Math.min(rows - 1, Math.ceil(y1 / cell - 0.5) - 1);
    const t = ((it.turn ?? 0) * -Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t), plain = !it.turn && it.kind !== 'round' && !it.grid, rad = Math.min(it.w, it.h) / 2;
    for (let j = b; j <= d; j++) for (let i = a; i <= c; i++) {
      const k = j * cols + i;
      if (plain) { top[k] = n; color[k] = it.color; continue; }
      const x = (i + 0.5) * cell, y = (j + 0.5) * cell, dx = x - cx, dy = y - cy, qx = dx * cos - dy * sin, qy = dx * sin + dy * cos;
      if (Math.abs(qx) > it.w / 2 || Math.abs(qy) > it.h / 2) continue;
      if (it.kind === 'round') { const ex = Math.max(0, Math.abs(qx) - (it.w / 2 - rad)), ey = Math.max(0, Math.abs(qy) - (it.h / 2 - rad)); if (ex * ex + ey * ey > rad * rad) continue; }
      const col = it.grid && !it.turn ? colorIn(it, x, y) : it.color;
      if (col === 'transparent') continue; // a picture's empty corner shows what is behind it
      top[k] = n; color[k] = col;
    }
  });
  return p;
}

/** 3D: the nearest box along the ray through each cell, asked only where the box's own frame on the screen is. */
function solid(p: Picture): void {
  const { s, cols, rows, cell, top, color } = p, vp = s.camera!.vp, E = s.camera!.eye, near = new Float64Array(cols * rows).fill(Infinity);
  const R = [vp[0], vp[4], vp[8]], U = [vp[1], vp[5], vp[9]], F = [vp[3], vp[7], vp[11]], r2 = R[0] ** 2 + R[1] ** 2 + R[2] ** 2, u2 = U[0] ** 2 + U[1] ** 2 + U[2] ** 2;
  const boxes = new Map(s.solids!.map((b) => [b.id, b]));
  s.items.forEach((it, n) => {
    const b = it.depth === undefined ? undefined : boxes.get(it.id);
    if (!b || b.color === 'transparent') return;
    const a = Math.max(0, Math.floor(it.x / cell)), c = Math.min(cols - 1, Math.floor((it.x + it.w) / cell)), y0 = Math.max(0, Math.floor(it.y / cell)), y1 = Math.min(rows - 1, Math.floor((it.y + it.h) / cell));
    const o = [E[0] - b.c[0], -E[1] - b.c[1], E[2] - b.c[2]], q = b.q && [-b.q[0], -b.q[1], -b.q[2], b.q[3]], O = q ? turn(q, o) : o;
    for (let j = y0; j <= y1; j++) for (let i = a; i <= c; i++) {
      const nx = (((i + 0.5) * cell) / s.width) * 2 - 1, ny = 1 - (((j + 0.5) * cell) / s.height) * 2;
      let d = [F[0] + (nx * R[0]) / r2 + (ny * U[0]) / u2, -(F[1] + (nx * R[1]) / r2 + (ny * U[1]) / u2), F[2] + (nx * R[2]) / r2 + (ny * U[2]) / u2];
      if (q) d = turn(q, d);
      let t0 = 0, t1 = Infinity;
      for (let k = 0; k < 3 && t0 <= t1; k++) {
        if (Math.abs(d[k]) < 1e-12) { if (Math.abs(O[k]) > b.half[k]) t1 = -1; continue; }
        const x = (-b.half[k] - O[k]) / d[k], y = (b.half[k] - O[k]) / d[k];
        t0 = Math.max(t0, Math.min(x, y)); t1 = Math.min(t1, Math.max(x, y));
      }
      const at = j * cols + i;
      if (t0 <= t1 && t0 < near[at]) { near[at] = t0; top[at] = n; color[at] = b.color; }
    }
  });
}
function turn(q: number[], v: number[]): number[] {
  const [x, y, z, w] = q, a = 2 * (y * v[2] - z * v[1]), b = 2 * (z * v[0] - x * v[2]), c = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * a + (y * c - z * b), v[1] + w * b + (z * a - x * c), v[2] + w * c + (x * b - y * a)];
}
