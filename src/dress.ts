// How a 2D scene is drawn that says nothing of its look (no `art`): faint cells on a board, a soft shadow under what
// lies on it, corners a little round, light and shade on the edges of a map's walls. What a scene says stays as it is said: no colour given to a thing is changed, but for the
// cells of a large dull board, every other one of which is a shade off. Read by no tick. docs/LOOK-DEFAULT-2026-12-23.ko.md.
import { labelText } from './sim.ts';
import { num } from './view2.ts';
import type { World } from './world.ts';

type G = CanvasRenderingContext2D;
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

type Edges = { key: string; made: boolean; cell(x: number, y: number, size: number, up: boolean, down: boolean): void; draw(g: G): void };
const rims = new Map<number, Edges>();
/**
 * The edges of a map's walls: light on a cell with none above it (`up`), shade on one with none below. Drawn at once, and kept (`made`) while the
 * map stands where it stood on the screen and is as it was (`key`).
 */
export function edges(map: number, key: string): Edges {
  const was = rims.get(map);
  if (was?.key === key) return was;
  const both = [new Path2D(), new Path2D()], it: Edges = {
    key, made: false,
    cell(x, y, size, up, down) {
      const t = size * 0.08;
      if (up) both[0].rect(x, y, size + 0.5, t);
      if (down) both[1].rect(x, y + size - t, size + 0.5, t);
    },
    draw(g) { it.made = true; both.forEach((p, i) => { g.fillStyle = i ? '#0000003d' : '#ffffff1f'; g.fill(p); }); },
  };
  rims.set(map, it);
  return it;
}

/** The boxes that are the cells of a board, by their size: forty or more of one size are read as cells, and their lines stay as they are. */
export function many(w: World): Set<string> {
  const all = w.query('box'), was = seen.get(w);
  if (was?.n === all.length) return was.same;
  const n = new Map<string, number>();
  for (const id of all) { const b = w.get(id, 'box')!, k = `${b.w} ${b.h}`; n.set(k, (n.get(k) ?? 0) + 1); }
  const same = new Set([...n].filter(([, k]) => k >= 40).map(([k]) => k));
  seen.set(w, { n: all.length, same });
  return same;
}
const seen = new WeakMap<World, { n: number; same: Set<string> }>();

const boards = new Map<number, { key: string; path: Path2D }>();
const MET = ['vel', 'trigger', 'ctrl', 'tag', 'button'];
/** A box in the fill style that is set: `u` pixels a unit, `own`: the scene gave its colour. */
export function box(g: G, w: World, id: number, x: number, y: number, bw: number, bh: number, u: number, cw: number, ch: number, own: boolean, same: Set<string>): void {
  const b = w.get(id, 'box')!;
  if (w.has(id, 'solid') || (same.size && same.has(`${b.w} ${b.h}`))) return g.fillRect(x, y, bw, bh);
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
  const key = `${x} ${y} ${u} ${nx} ${ny}`, was = boards.get(id);
  if (was?.key === key) return g.fill(was.path);
  const path = new Path2D();
  for (let r = 0; r < Math.round(ny); r++) for (let c = r % 2; c < Math.round(nx); c += 2) path.rect(x + c * u, y + r * u, u, u);
  boards.set(id, { key, path });
  g.fill(path);
}
