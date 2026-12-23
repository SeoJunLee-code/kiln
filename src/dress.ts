// How a 2D scene is drawn that says nothing of its look (no `art`): light on the empty room behind it, faint cells on a board, a soft shadow
// under what lies on it, corners a little round. What a scene says stays as it is said: no colour given to a thing is changed, but for the
// cells of a large dull board, every other one of which is a shade off. Read by no tick. docs/LOOK-DEFAULT-2026-12-23.ko.md.
import { labelText } from './sim.ts';
import { num } from './view2.ts';
import type { World } from './world.ts';

type G = CanvasRenderingContext2D;
let room: CanvasGradient | undefined, high = 0, by: G | undefined;
/** The room behind the scene: a little lighter above than below, and as dark on the whole as the one colour it was. */
export function back(g: G, cw: number, ch: number): void {
  if (!room || high !== ch || by !== g) {
    room = g.createLinearGradient(0, 0, 0, high = ch);
    by = g;
    room.addColorStop(0, '#1a1d23');
    room.addColorStop(1, '#101215');
  }
  g.fillStyle = room;
  g.fillRect(0, 0, cw, ch);
}

/** How a board of `w` by `h` units at `u` pixels each is told by cells: it is whole units wide and high, and they are neither too small nor too few to read. */
export const cells = (w: number, h: number, u: number): boolean => u >= 12 && w >= 4 && h >= 4 && w * h >= 30 && Math.abs(w - Math.round(w)) < 0.01 && Math.abs(h - Math.round(h)) < 0.01;

/** A colour of the canvas (#rrggbb once set) as how light it is, 0 to 255, or -1 for one too bright a hue to be a board's or that is seen through. */
export function shade(c: string): number {
  if (c[0] !== '#') return -1;
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), most = Math.max(...v);
  return most - Math.min(...v) > 90 ? -1 : most;
}

/** Whether words of the world are written on a box: then it is a page or a sky with a title on it, and no board of cells. */
const written = (w: World, id: number): boolean => {
  const x = num(w, id, 'pos', 'x'), y = num(w, id, 'pos', 'y'), r = x + num(w, id, 'box', 'w'), d = y + num(w, id, 'box', 'h');
  return w.query('label', 'pos').some((i) => { const a = num(w, i, 'pos', 'x'), b = num(w, i, 'pos', 'y'); return a >= x && a <= r && b >= y && b <= d && !w.has(i, 'pin') && !w.has(i, 'sprite') && !!labelText(w, i).trim(); });
};

/** The edges of a wall's cell that has none above it (`up`) or below: light on the one, shade on the other. Not on a bright hue. */
export function edges(g: G, x: number, y: number, size: number, up: boolean, down: boolean): void {
  if ((!up && !down) || size < 8 || shade(g.fillStyle as string) < 0) return;
  const t = Math.max(1, size * 0.08);
  if (up) { g.fillStyle = '#ffffff1f'; g.fillRect(x, y, size + 0.5, t); }
  if (down) { g.fillStyle = '#0000003d'; g.fillRect(x, y + size - t, size + 0.5, t); }
}

const MET = ['vel', 'trigger', 'ctrl', 'tag', 'button'];
/** A box in the fill style that is set: `u` pixels a unit, `own`: the scene gave its colour. */
export function box(g: G, w: World, id: number, x: number, y: number, bw: number, bh: number, u: number, cw: number, ch: number, own: boolean): void {
  if (w.has(id, 'solid')) return g.fillRect(x, y, bw, bh);
  if (MET.some((c) => w.has(id, c)) && Math.min(bw, bh) >= 6 && Math.max(bw, bh) <= 6 * u) {
    const c = g.fillStyle, r = Math.min(u * 0.1, Math.min(bw, bh) * 0.12, 6), d = Math.min(u * 0.08, 4);
    g.fillStyle = '#0005';
    g.beginPath(); g.roundRect(x + d / 2, y + d, bw, bh, r); g.fill();
    g.fillStyle = c;
    g.beginPath(); g.roundRect(x, y, bw, bh, r); g.fill();
    return;
  }
  g.fillRect(x, y, bw, bh);
  // A board: it stands still, is smaller than the view (one as large is a sky or a page), and dull.
  const nx = bw / u, ny = bh / u;
  if (!own || !cells(nx, ny, u) || (bw >= cw && bh >= ch)) return;
  const l = shade(g.fillStyle as string);
  if (l < 0 || written(w, id)) return;
  g.fillStyle = l > 128 ? '#0000000f' : '#ffffff0b';
  g.beginPath();
  for (let r = 0; r < Math.round(ny); r++) for (let c = r % 2; c < Math.round(nx); c += 2) g.rect(x + c * u, y + r * u, u, u);
  g.fill();
}
