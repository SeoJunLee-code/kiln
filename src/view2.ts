// Where the 2D view puts each thing, which is drawn over which, and where a label's words go and how large. The one copy of
// these rules: the player draws by them (web/player.ts), and the display list that `kiln prove` and `kiln done` judge by is
// made from them (src/screen.ts). A rule changed here is changed for both; one written in only one of the two is how a
// runner's ground came to be called hidden behind its own sky (2026-12-22).
import { ONE } from './fx.ts';
import { tileRows } from './sim.ts';
/*net*/import { whose } from './world.ts';/*/net*/
import type { World } from './world.ts';

/** What the 2D view is fitted to when a scene starts, in units. */
export interface Bounds { x: number; y: number; w: number; h: number }
type Place = (id: number) => number[];
/**
 * The 2D view: its size and the pixels of one unit, where the world's origin is, how far its top left is from that (pixels),
 * where an entity is (`placeOf`, or between two ticks), whether it is only the screen's own layer over a 3D view (`hud`),
 * the cells grids lay out (src/ui.ts `layout`), and where what is pinned to its own place is (src/sign.ts `spots`).
 * `me`: in a network game, which player's page it is; without it everyone's things are shown.
 */
export interface View2 { cw: number; ch: number; scale: number; ox: number; oy: number; px: number; py: number; place: Place; hud?: boolean; cells?: Map<number, number[]>; spots?: Map<number, number[] | undefined>; me?: number }

/** A field of an entity in units, 0 when it has none. */
export const num = (w: World, id: number, c: string, f: string): number => ((w.get(id, c)?.[f] as number) ?? 0) / ONE;

/** The view a 2D scene is fitted to: what it spans at its start and half a unit round. */
export function boundsOf(w: World): Bounds {
  let l = 1 / 0, t = l, r = -l, d = r;
  const take = (id: number, bw: number, bh: number): void => {
    const [x, y] = placeOf(w, id);
    l = Math.min(l, x); t = Math.min(t, y);
    r = Math.max(r, x + bw); d = Math.max(d, y + bh);
  };
  for (const id of w.query('pos', 'box')) take(id, num(w, id, 'box', 'w'), num(w, id, 'box', 'h'));
  for (const id of maps(w)) {
    const rows = tileRows(w.get(id, 'tiles')!), size = num(w, id, 'tiles', 'size');
    take(id, Math.max(...rows.map((s) => s.length)) * size, rows.length * size);
  }
  // One with nothing in it: the unit at the origin.
  if (l > r) l = t = r = d = .5;
  return { x: l - .5, y: t - .5, w: r - l + 1, h: d - t + 1 };
}

/** The tile maps the 2D view draws. */
export const maps = (w: World): number[] => w.query('tiles', 'pos').filter((i) => w.get(i, 'tiles')!.plane === 'xy');

/** Where an entity is at the tick: x, y in units and its turn about z in degrees. */
export function placeOf(w: World, id: number): number[] {
  const r = w.get(id, 'rot')/*quat*/, q = w.get(id, 'quat')/*/quat*/;
  // A rigid body of a 2D scene turns about z only: its quaternion is that angle.
  return [num(w, id, 'pos', 'x'), num(w, id, 'pos', 'y'), /*quat*/q ? Math.atan2(num(w, id, 'quat', 'z'), num(w, id, 'quat', 'w')) * 114.59 : /*/quat*/r && r.axis === 'z' ? (r.angle as number) / ONE : 0];
}

/** The view over the world: centred on a camera entity, where `place` says it is; without one the whole scene is fitted. */
export function fit(w: World, b: Bounds, cw: number, ch: number, place: Place): View2 {
  let { w: vw, h: vh, x: vx, y: vy } = b;
  const cam = w.query('camera', 'pos')[0];
  if (cam !== undefined) {
    const [x, y] = place(cam);
    vw = num(w, cam, 'camera', 'w'); vh = num(w, cam, 'camera', 'h');
    vx = x + num(w, cam, 'box', 'w') / 2 - vw / 2;
    vy = y + num(w, cam, 'box', 'h') / 2 - vh / 2;
    // Held inside the level: what the scene spans at its start (limit=1), or the edges it names.
    /*limit*/const lim = w.get(cam, 'camera')!.limit;
    if (lim) {
      const [l, t, r, d] = lim == 1 ? [b.x + .5, b.y + .5, b.x + b.w - .5, b.y + b.h - .5] : String(lim).split(',').map(Number);
      vx = Math.max(l, Math.min(vx, r - vw));
      vy = Math.max(t, Math.min(vy, d - vh));
    }/*/limit*/
  }
  const scale = Math.min(cw / vw, ch / vh), px = vx * scale, py = vy * scale;
  return { cw, ch, scale, ox: (cw - vw * scale) / 2 - px, oy: (ch - vh * scale) / 2 - py, px, py, place };
}

/*net*//** Whether an entity is `for` another player than the one whose page this is: not drawn there, and nothing to click. */
export const hides = (w: World, id: number, me?: number): boolean => me !== undefined && ![0, me].includes(whose(w, id));/*/net*/

/** What makes a box with no `sprite` something of the game, to be seen though nothing says how. */
const PART = 'solid vel ctrl trigger push body rigid car round poly rot quat parent tag button slider field meter grid tabs list in shader theme'.split(' ');
/**
 * Whether a box is only a place, and not drawn: it has no `sprite`, and nothing the engine knows makes it a thing of the game. The box of a label,
 * of a camera, of an entity that only holds a script's numbers. In 3D (`three`) a label stands over its box, which is the thing it names. (Drawn, it was a white square in a corner or behind a title: docs/LOOK-DEFAULT-2026-12-23.ko.md.)
 */
export const bare = (w: World, id: number, three = false): boolean => !w.has(id, 'sprite') && !(three && w.has(id, 'label')) && !PART.some((c) => w.has(id, c));

/*crop*//** Where what has `vel` is drawn (`crop`), on the screen: nothing of it is seen outside these boxes. None: anywhere. */
export const cropsOf = (w: World, rect: (id: number) => number[]): number[][] => w.query('crop', 'box').map(rect);/*/crop*/

/** Whether an entity is drawn at all: placed in the world (not over a 3D one), pinned, or a cell in sight. A pause menu (`menu`, the part `pause`) only while the game is paused. */
export const placed = (w: World, id: number, { hud/*ui*/, cells/*/ui*//*sign*/, spots/*/sign*//*net*/, me/*/net*/ }: View2): boolean => /*net*/hides(w, id, me) ? false : /*/net*//*sign*/spots?.has(id) && !spots.get(id) ? false : /*/sign*//*pause*/w.has(id, 'menu') && !w.paused ? false : /*/pause*//*ui*/cells?.has(id) ? cells.get(id)!.length > 0 : /*/ui*/w.has(id, 'pin') || (!hud && w.has(id, 'pos'));

/**
 * The boxes in the order they are drawn, each with its layer. Below 0, a far layer (a sprite with parallax below 100), it
 * goes under the level's tiles, which are under all else; from 3 on it is the screen's own. Within a layer they go by the
 * order they were made. `sprite layer=N` comes before that: above 0 over the rest of the world, below 0 under it and its tiles;
 * among what is pinned, or in a grid, by N too.
 */
export const inOrder = (w: World, view: View2): number[][] => w.query('box').filter((id) => !bare(w, id) && placed(w, id, view)).map((id) => { /*layer*/const n = (w.get(id, 'sprite')?.layer as number) ?? 0;/*/layer*/ return [/*ui*/view.cells?.has(id) ? 3 + view.cells.get(id)![4] : /*/ui*/w.has(id, 'pin') ? 3 : /*layer*/n ? (n > 0 ? 2.5 : -1) : /*/layer*//*parallax*/((w.get(id, 'sprite')?.parallax as number) ?? 100) < 100 ? -1 : /*/parallax*/w.has(id, 'solid') ? 0 : w.has(id, 'vel') ? 2 : 1, id/*layer*/, n/*/layer*/]; }).sort((a, b) => a[0] - b[0] || /*layer*/a[2] - b[2] || /*/layer*/a[1] - b[1]);

const X = ['left', 'center', 'right'] as const, Y = ['top', 'middle', 'bottom'] as const;
/** Which of the three a pin's place says, 0 to 2: the middle one when it names neither end. */
const side = (where: string, [lo, , hi]: readonly string[]): number => (where.includes(lo) ? 0 : where.includes(hi) ? 2 : 1);

/** Where an entity is on the screen: left, top, width, height, the pixels of one of its units, its turn in degrees. */
export function rectOf(w: World, id: number, view: View2): number[] {
  /*net*/if (hides(w, id, view.me)) return [0, 0, 0, 0, 1, 0];/*/net*/
  // A cell is where its grid puts it, from where the outer grid is drawn, which is as big as its cells (src/ui.ts).
  /*ui*/const c = view.cells?.get(id);
  if (c && c[5] !== id) { const [x, y, , , u] = rectOf(w, c[5], view); return c.length ? [x + c[0] * u, y + c[1] * u, c[2] * u, c[3] * u, u, 0] : [0, 0, 0, 0, 1, 0]; }/*/ui*/
  const where = w.get(id, 'pin')?.where as string | undefined, [x, y, t] = view.place(id), { cw, ch, ox, oy } = view;
  // A pinned entity is placed against the edges of the view, in units the camera does not change.
  const u = where === undefined ? view.scale : Math.min(cw, ch) / 12, bw = /*ui*/c ? c[2] * u : /*/ui*/num(w, id, 'box', 'w') * u, bh = /*ui*/c ? c[3] * u : /*/ui*/num(w, id, 'box', 'h') * u;
  /*sign*/const spot = view.spots?.get(id);
  if (spot) return [spot[0] - bw / 2 + num(w, id, 'pin', 'dx') * u, spot[1] - bh / 2 + num(w, id, 'pin', 'dy') * u, bw, bh, u, t];/*/sign*/
  /*parallax*/const far = 1 - ((w.get(id, 'sprite')?.parallax as number) ?? 100) / 100;/*/parallax*/
  return where === undefined ? [x * u + ox/*parallax*/ + far * view.px/*/parallax*/, y * u + oy/*parallax*/ + far * view.py/*/parallax*/, bw, bh, u, t]
    : [(cw - bw) * side(where, X) / 2 + num(w, id, 'pin', 'dx') * u, (ch - bh) * side(where, Y) / 2 + num(w, id, 'pin', 'dy') * u, bw, bh, u, t];
}

/** The middle of a polygon's corners, in pixels (`c`: x,y pairs in units from x, y): where its glyph goes, inside it and not on its slope. */
export const middleOf = (c: number[], x: number, y: number, u: number): number[] => [x, y].map((at, k) => at + c.reduce((s, n, i) => s + +(i % 2 === k) * n, 0) * 2 * u / c.length);
/** A polygon's corners, or none for one that does not name three (check says K338): that is drawn as its box. */
export const cornersOf = (w: World, id: number): number[] => { const c = String(w.get(id, 'poly')?.pts).split(',').map(Number), n = c.length; return n > 5 && n % 2 < 1 && !c.some(isNaN) ? c : []; };

/** A line of words: its font's size in pixels, the point it is written at and which side of the words that point is. */
export interface Words { px: number; x: number; y: number; align: 'left' | 'right' | 'center'; base: 'top' | 'bottom' | 'middle' }
/** Where a label goes that no part lays out: above its box; inside it on a button; one pinned with no box is at its place on the screen. */
export function wordsOf(w: World, id: number, [x, y, bw, bh, u]: number[]): Words {
  const where = w.has(id, 'box') ? '' : (w.get(id, 'pin')?.where as string) ?? '', mid = where || w.has(id, 'button');
  return { px: Math.max(11, u * .42), x: x + bw / 2, y: mid ? y + bh / 2 : y - 3, align: X[side(where, X)], base: mid ? Y[side(where, Y)] : 'bottom' };
}
