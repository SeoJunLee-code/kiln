// What the player puts on the screen, worked out without a browser: a display list.
//
// `kiln prove` judges a game by what a person would see, not by its state. A game whose state
// says "Paused" but draws nothing does not pass. So every check reads this list, and the list
// is held to the real picture: tests/screen.test.ts draws sample frames in the player (look) and
// compares them with what this file says is at each place.
//
// Where a 2D thing goes, what is over what and how large its words are is not written here: those rules are in src/view2.ts,
// which web/player.ts draws by. What the parts draw for themselves (src/ui.ts, src/widgets.ts: wrapped and rich text, a
// slider's place, a field's text, tabs, lists) is their own drawing, run on a canvas that only keeps what it is told (Pen).
// 3D follows web/view3.ts with web/mesh.ts `frameOf` (the eye's offset and turn, a perspective camera, y flipped): when
// either changes how something is placed, this file changes with it; the picture test is what says so.
//
// Not drawn here: particles (dots), the panel beside the game, the 3D lighting (a 3D item has the colour it was given, not
// the shade it is lit to), a 3D model's own shape and colours (it is its box), the backdrop and shading of `art`, what a
// `shader` does (a thing is listed as it is without one).
// bench/screenagree.ts says how far the list is from the picture over any number of scenes.
import { artOf, seenAs, titleOf } from './art.ts';
import { ONE } from './fx.ts';
import { paintOf } from './scene.ts';
import { camOf, corners, held, LINE, pictured, seenAt, signs, spots, wideOf } from './sign.ts';
import type { Cam, Sign, Stand } from './sign.ts';
import { frameOf, labelText, tileRows } from './sim.ts';
import { label as uiLabel, layout, over as uiOver, plain, tint } from './ui.ts';
import { bare, boundsOf, cornersOf, cropsOf, fit, inOrder, maps, middleOf, placed, placeOf, rectOf, wordsOf } from './view2.ts';
import type { Bounds, View2 } from './view2.ts';
import { over as widgetsOver, rich } from './widgets.ts';
import type { World } from './world.ts';

/** `me`: in a network game, whose page it is (src/view2.ts `hides`); without it, as on a page opened without ?net, everyone's things are there. */
export interface View { width: number; height: number; me?: number }
export { boundsOf };
export type { Bounds };

export type Kind = 'box' | 'round' | 'poly' | 'image' | 'tile' | 'text';
/** One thing drawn. Pixels, origin at the top left of the game view. */
export interface Item {
  /** Opaque and stable while the thing lasts (the same thing on two frames has the same id). Not a name. */
  id: number;
  kind: Kind;
  x: number; y: number; w: number; h: number;
  /** As drawn, #rrggbb (a name the table below does not know stays as written). */
  color: string;
  /** For text: what it reads, as drawn. */
  text?: string;
  /** For text: its font's size in pixels (y and h are of its lines, an em each, not of its ink). */
  size?: number;
  /** A click inside it is input (the player sends a tap). */
  button?: boolean;
  /** For an image: which picture it is (opaque: the same picture, the same number). Its colour is the picture's own (see ImageLook). */
  picture?: number;
  /** For an image: its colours on a 16 x 16 grid, row by row from the top left (what colorAt reads inside it). */
  grid?: string[];
  /** On the screen's own layer (pinned), over the world. */
  pinned?: boolean;
  /** A control's line inside its box: light with the pointer over it, dark while it is held down (one whose `theme` names a colour for that is drawn in it instead). */
  edge?: 'light' | 'dark';
  /** 3D: distance from the eye to the item's middle. A text or a picture that stands in the scene has it too (the box is then the one round its corners as drawn). */
  depth?: number;
  /** 2D: its opacity (0..1) when not whole (`sprite alpha=`, or a colour with its own: #rrggbbaa); one at 0 is not listed. */
  alpha?: number;
  /** Turned (2D, degrees about its middle); x, y, w, h are then its unturned box (of a poly: the box round its corners as they are drawn). */
  turn?: number;
  /** For a poly: its corners as drawn, x and y by turns, in pixels. */
  corners?: number[];
  /** 2D: the item's place in the draw order (later covers earlier). */
  order: number;
}

/** A sound the player starts at this tick: a tone (every event, pitch from its kind) or a sample. Opaque. */
export interface Heard { tone: number }
/** Where the pointer is on the game view, in pixels, and whether its button is down. */
export interface Pointer { x: number; y: number; down: boolean }

export interface Screen {
  width: number; height: number; tick: number;
  mode: '2d' | '3d';
  background: string;
  /** In draw order. Texts are in it too (kind 'text'). */
  items: Item[];
  /** Sounds started by the step that made this tick. */
  heard: Heard[];
  /** The 3D camera, to cast rays through a pixel (see `at`). */
  camera?: { eye: number[]; vp: Float64Array; cam: Cam; fov: number };
  /** 3D: the boxes, for rays. */
  solids?: Box3[];
  /** 3D: the words and pictures that stand in the scene (src/sign.ts), seen or not. */
  signs?: Sign[];
  /** 2D: the pixels of one world unit and where the world's origin is (the page reads the pointer with these). */
  layout?: { scale: number; ox: number; oy: number };
  /** 3D: the sky's colour (0..1) and light, and the fog distance, as the renderer is given them. */
  sky?: number[];
  fog?: number;
}

/** `rim`: something round or a poly with no model of its own is a prism (src/round.ts `mesh`), this its outline, x and y from the middle. */
interface Box3 { id: number; c: number[]; half: number[]; q?: number[]; color: string; rim?: number[]; item?: Item;
  /** A picture (src/sign.ts): a plane, seen as it is, less light and haze, with `part` of its colours on a grid; `way`: across it and down it. */
  sign?: Sign; grid?: string[] }

const BG = '#14161a';
/** What is behind a 2D scene: half way, and from its lighter top to its darker bottom (web/player.ts `back`). */
const BEHIND = '#1d2331', BACKDROP = [[37, 46, 66], [21, 24, 32]];
/** The colour that shows at a height of the view where nothing is drawn. */
export const behindAt = (s: Screen, y: number): string => (s.background === BEHIND ? `#${BACKDROP[0].map((a, k) => Math.round(a + (BACKDROP[1][k] - a) * (y / s.height)).toString(16).padStart(2, '0')).join('')}` : s.background);
const u = (n: unknown): number => ((n as number) ?? 0) / ONE;

/** The tone the player plays for an event of this kind (player.ts `beep`), in hertz, rounded. */
export function toneOf(name: string): number {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return Math.round(330 * 2 ** ((h % 13) / 12));
}

/**
 * The screen at the world's present tick. `bounds` is what the scene was fitted to at its
 * start (boundsOf on the starting world). `heardFrom`: index into world.events of the first
 * event of this tick's step.
 */
/** One frame of a sheet of `cols` by `rows`, read left to right and then down. */
export interface ImagePart { at: number; cols: number; rows: number }
/** What a picture looks like from afar (src/imagelook.ts): its main colour, and its colours on a grid ('transparent': a hole), or undefined when it cannot be read. */
export type ImageLook = (path: string, part?: ImagePart) => { color: string; grid?: string[] } | undefined;
const pictureOf = (path: string): number => { let h = 0x811c9dc5; for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 0x01000193); return h >>> 0; };

export function screenOf(world: World, bounds: Bounds, view: View = { width: 960, height: 600 }, heardFrom = world.events.length, look?: ImageLook, pointer?: Pointer): Screen {
  const cw = view.width, ch = view.height, items: Item[] = [];
  const eyeId = world.query('eye', 'pos')[0], use3 = eyeId !== undefined;
  const hud = use3 && world.query('pin').length > 0;
  const heard: Heard[] = [];
  // With a sound component the player plays samples, not tones; each listed event is one sound.
  const sound = world.query('sound')[0], listed = sound === undefined ? null : soundsOf(world.get(sound, 'sound') as Record<string, unknown>);
  for (let i = heardFrom; i < world.events.length; i++) {
    const n = world.events[i].name;
    if (!listed) heard.push({ tone: toneOf(n) });
    else if (listed.has(n)) heard.push({ tone: -1 - listed.get(n)! });
  }
  const scr: Screen = { width: cw, height: ch, tick: world.tick, mode: use3 ? '3d' : '2d', background: BEHIND, items, heard };
  // Drawn in a style (src/art.ts): its sky is behind, and what has no colour of its own has the ground's. A thing's own colour is its body's still.
  const art = artOf(world);
  if (art && !use3) scr.background = css(art.sky);
  if (use3) three(world, eyeId, view, scr, look);
  if (use3 && !hud) return scr;

  const place = (id: number): number[] => placeOf(world, id), area = cw * ch;
  const v2: View2 = hud ? { cw, ch, scale: 1, ox: 0, oy: 0, px: 0, py: 0, place, hud } : fit(world, bounds, cw, ch, place), { scale, ox, oy } = v2;
  v2.me = view.me;
  if (world.query('grid').length) v2.cells = layout(world);
  v2.spots = spots(world, cw, ch, (id) => {
    const [x, y] = place(id), b = world.get(id, 'box'), mx = x + u(b?.w) / 2, my = y + u(b?.h) / 2;
    return hud ? seenAt(scr.camera!.cam, scr.camera!.fov, ch, [mx, my, u(world.get(id, 'pos')!.z) + u(b?.d) / 2]) : [mx * scale + ox - cw / 2, my * scale + oy - ch / 2, 1];
  });
  const rect = (id: number): number[] => rectOf(world, id, v2), cells = v2.cells;
  if (!hud) scr.layout = { scale, ox, oy };
  const add = (it: Omit<Item, 'order'>): void => { items.push({ ...it, order: items.length }); };
  let tiles = (): void => {
    if (!hud) maps(world).forEach((id, m) => {
      const t = world.get(id, 'tiles')!, p = world.get(id, 'pos')!, size = u(t.size) * scale, paint = paintOf(t.paint as string);
      tileRows(t).forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          const how = paint.get(row[c]), solid = (t.solid as string).includes(row[c]);
          // In a style a cell nothing stands against and that has no colour is not drawn.
          if ((row[c] === '.' && !how) || (art && !solid && !how?.[0] && !how?.[1])) continue;
          const pic = how?.[1] ? look?.(how[1]) : undefined, color = how?.[0] || (solid ? art?.land ?? '#404858' : '#59616e'), a = how?.[1] ? 1 : alphaOf(color);
          if (a > 0) add({ id: -1 - (m * 1e6 + r * 1000 + c), kind: how?.[1] ? 'image' : 'tile', x: u(p.x) * scale + ox + c * size, y: u(p.y) * scale + oy + r * size, w: size, h: size, ...(pic?.grid ? { grid: pic.grid } : {}), color: pic?.color ?? css(color), ...(a < 1 ? { alpha: a } : {}), ...(how?.[1] ? { picture: pictureOf(how[1]) } : {}) });
        }
      });
    });
  };
  // Pinned, or a cell of a grid that is.
  const pinned = (id: number): boolean => world.has(id, 'pin') || (cells?.get(id)?.length ? world.has(cells.get(id)![5], 'pin') : false);
  // 1 with the pointer over it, 2 held down by it, by its key, or by enter with the focus (web/player.ts `stateOf`).
  const stateOf = (id: number, [x, y, w, h]: number[]): number => {
    if (!pointer || !['button', 'slider', 'field'].some((c) => world.has(id, c))) return 0;
    const over = w > 0 && pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h, k = world.get(id, 'button')?.key as string;
    return (over && pointer.down) || (k && world.pressed.has(k)) || (world.has(id, 'focus') && world.pressed.has('enter')) ? 2 : +over;
  };
  const crops = hud ? [] : cropsOf(world, rect);
  const pen = new Pen(!!art), g = pen as unknown as CanvasRenderingContext2D;
  for (const [far, id] of inOrder(world, v2)) {
    // The level's tiles go over a far layer and under everything else.
    if (far >= 0) { tiles(); tiles = () => {}; }
    const sp = world.get(id, 'sprite'), [x, y, w, h, un, turn] = rect(id), image = sp?.image as string | undefined, seen = art && !image ? seenAs(world, id, art, w, h, un, area) : undefined;
    const color = (sp?.color as string) ?? 'white', button = world.has(id, 'button'), state = stateOf(id, [x, y, w, h]), themed = state ? (world.get(id, 'theme')?.[state > 1 ? 'press' : 'hover'] as string) || '' : '';
    pen.fillStyle = color === 'white' ? (world.has(id, 'solid') || button ? art?.land ?? '#404858' : '#d7dbe2') : color;
    tint(g, world, id, state);
    const fill = color === 'white' && !themed && seen?.color ? seen.color : pen.fillStyle, alpha = (((sp?.alpha as number) ?? 100) / 100) * (image ? 1 : alphaOf(fill)) * (seen?.alpha ?? 1);
    if (alpha <= 0) continue;
    const pts = image || world.has(id, 'round') || !world.has(id, 'poly') ? [] : cornersOf(world, id), kind: Kind = image ? 'image' : world.has(id, 'round') ? 'round' : pts.length ? 'poly' : 'box';
    // A sheet of frames shows one of them, mirrored when the entity looks left.
    const an = image ? world.get(id, 'anim') : undefined, all = Math.max(1, (an?.frames as number) ?? 1), cols = Math.min(all, (an?.cols as number) || all);
    const pic = image ? look?.(image, an && all > 1 ? { at: frameOf(world, id), cols, rows: Math.ceil(all / cols) } : undefined) : undefined, grid = pic?.grid && an?.face === -1 ? pic.grid.map((_, i) => pic.grid![(i | 15) - (i & 15)]) : pic?.grid;
    const it: Item = { id, kind, x, y, w, h, color: pic?.color ?? css(fill), order: items.length };
    if (grid) it.grid = grid;
    if (image) it.picture = pictureOf(image);
    if (button) it.button = true;
    if (state && !themed) it.edge = state > 1 ? 'dark' : 'light';
    if (pinned(id)) it.pinned = true;
    if (turn) it.turn = turn;
    if (alpha < 1) it.alpha = alpha;
    // Everything of a thing turns about its box's middle.
    const about = (px: number, py: number): number[] => { if (!turn) return [px, py]; const a = (turn * Math.PI) / 180, dx = px - x - w / 2, dy = py - y - h / 2; return [x + w / 2 + dx * Math.cos(a) - dy * Math.sin(a), y + h / 2 + dx * Math.sin(a) + dy * Math.cos(a)]; };
    if (pts.length) {
      const c = (it.corners = pts.flatMap((_, i) => (i % 2 ? [] : about(x + pts[i] * un, y + pts[i + 1] * un)))), xs = c.filter((_, i) => !(i % 2)), ys = c.filter((_, i) => i % 2);
      it.x = Math.min(...xs); it.y = Math.min(...ys); it.w = Math.max(...xs) - it.x; it.h = Math.max(...ys) - it.y;
    }
    // Of what moves, only what is inside a `crop` is seen: of several, the one that holds most of it.
    if (crops.length && world.has(id, 'vel') && !it.pinned && !turn && kind !== 'round') {
      const [cx, cy, cr, cd] = crops.map((c) => [Math.max(it.x, c[0]), Math.max(it.y, c[1]), Math.min(it.x + it.w, c[0] + c[2]), Math.min(it.y + it.h, c[1] + c[3])]).reduce((a, b) => (Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]) > Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]) ? b : a));
      if (cr <= cx || cd <= cy) continue;
      if (kind === 'box') { it.x = cx; it.y = cy; it.w = cr - cx; it.h = cd - cy; }
    } else if (crops.length && world.has(id, 'vel') && !it.pinned && crops.every((c) => it.x >= c[0] + c[2] || it.y >= c[1] + c[3] || it.x + it.w <= c[0] || it.y + it.h <= c[1])) continue;
    items.push(it);
    if (sp?.glyph && !image && (!seen || seen.letter)) {
      const px = seen?.letter || Math.min(w, h) * 0.7, s = sp.glyph as string, [gx, gy] = pts.length ? middleOf(pts, x, y, un) : [x + w / 2, y + h / 2], [mx, my] = about(gx, gy);
      add({ id, kind: 'text', text: s, color: BG, ...textBox(s, px, mx, my, 'center', 'middle', !!art), ...(turn ? { turn } : {}), ...(it.pinned ? { pinned: true } : {}) });
    }
  }
  tiles();
  const title = art && titleOf(world, cw / (Math.min(cw, ch) / 12), (id) => labelText(world, id));
  // What a part drew, as items: its boxes each their own thing, by the entity and which of them it is.
  const put = (id: number): void => { pen.boxes.forEach((b, k) => add({ id: -1e12 - id * 64 - k, kind: 'box', ...b, ...(pinned(id) ? { pinned: true } : {}) })); pen.boxes = []; };
  for (const id of world.query('label')) if (placed(world, id, v2)) {
    const l = world.get(id, 'label')!, r = rect(id), cell = !!cells?.has(id), more = { ...(pinned(id) ? { pinned: true } : {}), ...(world.has(id, 'button') ? { button: true } : {}) }, text = labelText(world, id);
    pen.words = [];
    if (rich(g, world, id, r, cell) || uiLabel(g, world, id, r, cell)) {
      put(id);
      // Its lines (or runs of one look) are one text; a field that holds a text has no label.
      const q = pen.words, x = Math.min(...q.map((t) => t.x)), y = Math.min(...q.map((t) => t.y));
      if (q.length) add({ id, kind: 'text', text: world.has(id, 'rich') ? plain(text) : text, color: q[0].color, size: q[0].size, x, y, w: Math.max(...q.map((t) => t.x + t.w)) - x, h: Math.max(...q.map((t) => t.y + t.h)) - y, ...(q[0].alpha !== undefined ? { alpha: q[0].alpha } : {}), ...more });
      continue;
    }
    put(id);
    const q = wordsOf(world, id, r), color = l.color === 'white' ? '#d7dbe2' : (l.color as string), a = alphaOf(color);
    if (a > 0) add({ id, kind: 'text', text, color: css(color), ...textBox(text, id === title?.id ? title.size * r[4] : q.px, q.x, q.y, q.align, q.base, !!art), ...(a < 1 ? { alpha: a } : {}), ...more });
  }
  // Over the rest: a slider's place, a field's text, a meter, a grid's bar; tabs and lists.
  pen.words = [];
  let of = 0;
  const after = (draw: typeof uiOver): void => draw(g, world, (id) => { flush(); of = id; return rect(id); });
  const flush = (): void => { put(of); for (const t of pen.words) add({ id: of, kind: 'text', ...t, ...(pinned(of) ? { pinned: true } : {}) }); pen.words = []; };
  if (['slider', 'field', 'meter', 'grid'].some((c) => world.query(c).length)) after(uiOver);
  if (['tabs', 'list'].some((c) => world.query(c).length)) after(widgetsOver);
  flush();
  return scr;
}

/** How wide text is, of its font's size: the player's face is monospaced; `art` writes in a round bold one, whose letters are not alike. */
function widthOf(s: string, size: number, sans: boolean): number {
  if (!sans) return wideOf(s) * size;
  let w = 0;
  for (const c of s) w += c > '\u10ff' ? wideOf(c) : /[ijlI.,:;'!|]/.test(c) ? 0.28 : /[ ft()\[\]\-r/]/.test(c) ? 0.34 : /[mwMW@%]/.test(c) ? 0.87 : /[A-Z]/.test(c) ? 0.7 : 0.57;
  return w * size;
}
/** The box of one line of text written at x, y. */
function textBox(s: string, size: number, x: number, y: number, align: string, base: string, sans: boolean): { x: number; y: number; w: number; h: number; size: number } {
  const w = widthOf(s, size, sans);
  return { x: align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y: base === 'top' ? y : base === 'bottom' ? y - size : y - size / 2, w, h: size, size };
}

/** Stands in for the 2D canvas where a part draws for itself: the boxes it fills and the words it writes are kept, in pixels. */
class Pen {
  fillStyle = '#000'; strokeStyle = '#000'; globalAlpha = 1; font = ''; textAlign = 'left'; textBaseline = 'middle'; lineWidth = 1;
  boxes: { x: number; y: number; w: number; h: number; color: string; alpha?: number }[] = [];
  words: { text: string; x: number; y: number; w: number; h: number; size: number; color: string; alpha?: number }[] = [];
  sans: boolean;
  constructor(sans: boolean) { this.sans = sans; }
  private get size(): number { return parseFloat(/([\d.]+)px/.exec(this.font)?.[1] ?? '10'); }
  private look(): { color: string; alpha?: number } | undefined { const a = this.globalAlpha * alphaOf(this.fillStyle); return a > 0 ? { color: css(this.fillStyle), ...(a < 1 ? { alpha: a } : {}) } : undefined; }
  fillRect(x: number, y: number, w: number, h: number): void { const l = this.look(); if (l && w > 0 && h > 0) this.boxes.push({ x, y, w, h, ...l }); }
  fillText(s: string, x: number, y: number): void { const l = this.look(); if (l && s.trim()) this.words.push({ text: s, ...textBox(s, this.size, x, y, this.textAlign, this.textBaseline, this.sans), ...l }); }
  measureText(s: string): { width: number } { return { width: widthOf(s, this.size, this.sans) }; }
  strokeRect(): void {}
}

function soundsOf(c: Record<string, unknown>): Map<string, number> {
  // The sound component lists EVENT:FILE pairs in its `on` field (web/audio.ts); each file is one sound.
  const out = new Map<string, number>(), files: string[] = [];
  for (const pair of String(c.on ?? '').split(',').filter(Boolean)) {
    const [ev, file] = pair.split(':');
    if (!ev || !file) continue;
    if (!files.includes(file)) files.push(file);
    out.set(ev, files.indexOf(file));
  }
  return out;
}

// ---- 3D ----

function three(world: World, eyeId: number, view: View, scr: Screen, look?: ImageLook): void {
  const solids: Box3[] = [];
  for (const m of world.query('tiles', 'pos')) {
    const t = world.get(m, 'tiles')!, p = world.get(m, 'pos')!, size = u(t.size), flat = t.plane === 'xz';
    tileRows(t).forEach((row, r) => {
      for (let c = 0; c < row.length; c++) {
        if (row[c] === '.') continue;
        const s = flat ? [size, u(t.depth), size] : [size, size, u(t.depth)];
        const at = [u(p.x) + c * size, u(p.y) + (flat ? 0 : r * size), u(p.z) + (flat ? r * size : 0)];
        solids.push({ id: -1 - (m * 1e6 + r * 1000 + c), c: at.map((v, i) => v + s[i] / 2), half: s.map((v) => v / 2), color: css(paintOf(t.paint as string).get(row[c])?.[0] || ((t.solid as string).includes(row[c]) ? '#59616e' : '#7a8494')) });
      }
    });
  }
  const middle = (id: number): number[] => {
    const p = world.get(id, 'pos')!, b = world.get(id, 'box');
    return [u(p.x) + u(b?.w) / 2, u(p.y) + u(b?.h) / 2, u(p.z) + u(b?.d) / 2];
  };
  const turned = (id: number): number[] | undefined => {
    const q = world.get(id, 'quat'), r = world.get(id, 'rot');
    if (q) return [u(q.x), u(q.y), u(q.z), u(q.w)];
    if (!r || !u(r.angle)) return undefined;
    const half = (u(r.angle) * Math.PI) / 360, s = Math.sin(half), k = 'xyz'.indexOf(r.axis as string);
    return [k === 0 ? s : 0, k === 1 ? s : 0, k === 2 ? s : 0, Math.cos(half)];
  };
  const e = world.get(eyeId, 'eye')!, own = world.get(eyeId, 'box'), first = !!own && ['w', 'h', 'd'].every((k, i) => Math.abs(e['xyz'[i]] as number) * 2 < (own[k] as number));
  for (const id of world.query('pos', 'box')) {
    const b = world.get(id, 'box')!, sp = world.get(id, 'sprite'), color = (sp?.color as string) ?? 'white';
    // Nobody sees the head they look out of (web/view3.ts `first`).
    if (first && id === eyeId) continue;
    // A trigger without a sprite is not seen (web/view3.ts): the pit under a level is no floor.
    if (!sp && world.has(id, 'trigger')) continue;
    // Nor is one a picture stands in place of, or that is the screen's own at its pos.
    if (pictured(world, id) === 1 || held(world, id)) continue;
    const quat = turned(id);
    const hw = u(b.w) / 2, hh = u(b.h) / 2, k = Math.min(hw, hh), pts = sp?.mesh || world.has(id, 'round') || !world.has(id, 'poly') ? [] : cornersOf(world, id);
    const rim = sp?.mesh ? [] : world.has(id, 'round') ? Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).flatMap((a) => [Math.sign(Math.round(Math.cos(a) * 1e6)) * (hw - k) + k * Math.cos(a), Math.sign(Math.round(Math.sin(a) * 1e6)) * (hh - k) + k * Math.sin(a)]) : pts.map((c, i) => c - (i % 2 ? hh : hw));
    solids.push({ id, c: middle(id), half: [hw, hh, u(b.d) / 2], ...(rim.length ? { rim } : {}), ...(quat ? { q: quat } : {}), color: sp?.alpha === 0 ? 'transparent' : css(color === 'white' ? (world.has(id, 'solid') ? '#59616e' : '#d7dbe2') : color) });
  }
  let target = middle(eyeId);
  const a = ((u(e.turn) || 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const ex = u(e.x), ey = u(e.y), ez = u(e.z);
  const off = [ex * cos + ez * sin, ey, ez * cos - ex * sin];
  // The camera stops short of a wall between it and the entity (view3.ts `near`).
  let near = 1;
  if (e.wall) for (const b of solids) {
    if (b.id >= 0 && !world.has(b.id, 'solid')) continue;
    let lo = 0, hi = near;
    off.forEach((d, i) => {
      const x = (b.c[i] - b.half[i] - target[i]) / d || 0, y = (b.c[i] + b.half[i] - target[i]) / d || 0;
      lo = Math.max(lo, Math.min(x, y));
      hi = Math.min(hi, Math.max(x, y));
    });
    if (lo > 0 && lo < hi) near = lo * 0.9;
  }
  const eyeSim = off.map((v, i) => target[i] + v * (i === 1 ? Math.max(near, 0.5) : near));
  if (first) target = [eyeSim[0] - sin, eyeSim[1], eyeSim[2] - cos];
  // mesh.ts frameOf: y flipped, lookAt, perspective with near 0.1, far 200.
  const E = [eyeSim[0], -eyeSim[1], eyeSim[2]], T = [target[0], -target[1], target[2]];
  const vp = mul4(perspective(e.fov as number, view.width / view.height, 0.1, 200), lookAt(E, T));
  const fog = u(world.get(world.query('sky')[0] ?? -1, 'sky')?.fog ?? 60 * ONE);
  const cam = camOf(eyeSim, lookAt(E, T));
  scr.camera = { eye: E, vp, cam, fov: e.fov as number };
  scr.solids = solids;
  scr.fog = fog;
  const skyC = world.get(world.query('sky')[0] ?? -1, 'sky');
  if (skyC) scr.sky = [...rgbOf(css(skyC.color as string)).map((c) => c / 255), u(skyC.light)];
  scr.background = skyC ? css(skyC.color as string) : '#6b87ad';
  // What stands in the scene as words or a picture (src/sign.ts).
  const found = signs(world, cam,
    (id): Stand => { const b = world.get(id, 'box'); return { c: middle(id), s: [u(b?.w), u(b?.h), u(b?.d)], q: turned(id) }; }, wideOf, (c) => rgbOf(css(c)).map((v) => v / 255));
  scr.signs = found;
  const far = (s: Sign): number => Math.hypot(...sub(s.c, eyeSim));
  for (const s of found) if (s.image) {
    const an = world.get(s.id, 'anim'), all = Math.max(1, (an?.frames as number) ?? 1), cols = Math.min(all, (an?.cols as number) || all);
    const pic = look?.(s.image, an && all > 1 ? { at: frameOf(world, s.id), cols, rows: Math.ceil(all / cols) } : undefined);
    solids.push({ id: s.id, c: s.c, half: [s.w / 2, s.h / 2, 0], color: pic?.color ?? '#808080', sign: s, ...(pic?.grid ? { grid: an?.face === -1 ? pic.grid.map((_, i) => pic.grid![(i | 15) - (i & 15)]) : pic.grid } : {}) });
  }
  /** Where a point is on the screen, in pixels, or undefined behind the eye. */
  const spot = (p: number[]): number[] | undefined => {
    const w = [p[0], -p[1], p[2]], [cx, cy, , cw] = [0, 1, 2, 3].map((r) => vp[r] * w[0] + vp[4 + r] * w[1] + vp[8 + r] * w[2] + vp[12 + r]);
    return cw <= 0.1 ? undefined : [((cx / cw + 1) / 2) * view.width, ((1 - cy / cw) / 2) * view.height];
  };
  /** The box on the screen round a sign's corners, or undefined with one of them behind the eye, or none of it on the screen. */
  const boxed = (s: Sign): { x: number; y: number; w: number; h: number; corners: number[] } | undefined => {
    const c = corners(s).map(spot);
    if (c.some((p) => !p)) return undefined;
    const xs = c.map((p) => p![0]), ys = c.map((p) => p![1]), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y;
    return x + w > 0 && y + h > 0 && x < view.width && y < view.height ? { x, y, w, h, corners: c.flatMap((p) => p!) } : undefined;
  };
  for (const b of solids) {
    if (b.sign) {
      const at = boxed(b.sign), a = ((world.get(b.id, 'sprite')?.alpha as number) ?? 100) / 100;
      if (at && a > 0) scr.items.push((b.item = { id: b.id, kind: 'image', ...at, color: b.color, picture: pictureOf(b.sign.image!), ...(b.grid ? { grid: b.grid } : {}), ...(a < 1 ? { alpha: a } : {}), depth: far(b.sign), order: scr.items.length }));
      continue;
    }
    // Of no colour (transparent, or at alpha 0): not drawn (web/view3.ts).
    if (b.color === 'transparent') continue;
    // Eight corners, turned about the middle, y flipped, projected; the item is their screen box.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, front = 0;
    for (let k = 0; k < 8; k++) {
      let v = [(k & 1 ? 1 : -1) * b.half[0], (k & 2 ? 1 : -1) * b.half[1], (k & 4 ? 1 : -1) * b.half[2]];
      if (b.q) v = rotate(b.q, v);
      const w = [b.c[0] + v[0], -(b.c[1] + v[1]), b.c[2] + v[2]];
      const cx = vp[0] * w[0] + vp[4] * w[1] + vp[8] * w[2] + vp[12], cy = vp[1] * w[0] + vp[5] * w[1] + vp[9] * w[2] + vp[13], cw = vp[3] * w[0] + vp[7] * w[1] + vp[11] * w[2] + vp[15];
      if (cw <= 0.1) continue;
      front++;
      const sx = ((cx / cw + 1) / 2) * view.width, sy = ((1 - cy / cw) / 2) * view.height;
      x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
    }
    if (!front) continue;
    const depth = Math.hypot(b.c[0] - eyeSim[0], b.c[1] - eyeSim[1], b.c[2] - eyeSim[2]);
    if (depth > fog + Math.hypot(...b.half)) continue;
    // A box partly behind the eye covers whatever of the screen its front corners reach, and past the edges.
    if (front < 8) { x0 = Math.min(x0, 0); y0 = Math.min(y0, 0); x1 = Math.max(x1, view.width); y1 = Math.max(y1, view.height); }
    const cx0 = Math.max(0, x0), cy0 = Math.max(0, y0), cx1 = Math.min(view.width, x1), cy1 = Math.min(view.height, y1);
    if (cx1 <= cx0 || cy1 <= cy0) continue;
    scr.items.push((b.item = { id: b.id, kind: b.id < 0 ? 'tile' : 'box', x: x0, y: y0, w: x1 - x0, h: y1 - y0, color: b.color, depth, order: scr.items.length }));
  }
  // Words, where at least half of them is seen past what stands before them. (`round`: from the eye to a solid's middle, the
  // squares of how far that is and of its half diagonal: most rays pass most solids by.)
  const round = found.some((s) => s.lines) ? solids.map((b) => { const d = sub(b.c, eyeSim); return { b, d, l: dot(d, d), r: dot(b.half, b.half) + 1e-6 }; }) : [];
  for (const s of found) if (s.lines) {
    // Its lines are an em high each, as other texts' are: not the gap round them.
    const at = boxed({ ...s, h: s.h - (LINE - 1) * s.em }), a = alphaOf(s.ink), away = far(s);
    if (!at || !(a > 0) || away > 200) continue;
    const POINTS = [-0.4, -0.2, 0, 0.2, 0.4], seen = POINTS.filter((k) => { const p = s.c.map((v, i) => v + s.x[i] * s.w * k), to = sub(p, eyeSim), l = Math.hypot(...to), way = to.map((v) => v / l); return !round.some(({ b, d, l: far, r }) => { const k = dot(d, way); if (far - k * k > r) return false; const t = facing(b, eyeSim, way); return t !== undefined && t < l - 0.001; }); }).length;
    if (seen * 2 < POINTS.length) continue;
    // A letter's height on the screen: down the middle of them, by how many lines there are.
    const down = [-1, 1].map((k) => spot(s.c.map((v, i) => v + (s.y[i] * s.h * k) / 2))!), size = Math.hypot(down[1][0] - down[0][0], down[1][1] - down[0][1]) / (s.lines.length * LINE);
    scr.items.push({ id: s.id, kind: 'text', text: s.lines.join(' '), size, ...at, color: css(s.ink), ...(a < 1 ? { alpha: a } : {}), depth: away, order: scr.items.length });
  }
}
/** How deep in a solid a point is: how far from the nearest of its faces, below 0 outside. Something round or a poly is taken for empty, a picture too. */
export function depthIn(b: Box3, p: number[]): number {
  if (b.rim || b.sign || b.color === 'transparent') return -1;
  let d = sub(p, b.c);
  if (b.q) d = rotate([-b.q[0], -b.q[1], -b.q[2], b.q[3]], d);
  return Math.min(...d.map((v, i) => b.half[i] - Math.abs(v)));
}
/** How far along a ray a solid is met and seen there: a hole in a picture, or one half see-through, is not. */
function facing(b: Box3, o: number[], d: number[]): number | undefined {
  if (b.color === 'transparent') return undefined;
  const r = hitBox(b, o, d);
  return r && !(b.item && ((b.item.alpha ?? 1) < 0.5)) && !(b.sign && gridAt(b, r.t, o, d) === 'transparent') ? r.t : undefined;
}
/** The colour of a picture's grid where a ray meets it at `t`. */
function gridAt(b: Box3, t: number, o: number[], d: number[]): string {
  const p = o.map((v, i) => v + d[i] * t - b.c[i]), s = b.sign!, at = (way: number[], size: number): number => Math.min(15, Math.max(0, Math.floor((dot(p, way) / size + 0.5) * 16)));
  return b.grid?.[at(s.y, s.h) * 16 + at(s.x, s.w)] ?? b.color;
}

function rotate(q: number[], v: number[]): number[] {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
const sub = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: number[]): number[] => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function lookAt(eye: number[], target: number[]): number[] {
  const f = norm(sub(target, eye)), r = norm(cross(f, Math.abs(f[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0])), up = cross(r, f);
  return [r[0], up[0], -f[0], 0, r[1], up[1], -f[1], 0, r[2], up[2], -f[2], 0, -dot(r, eye), -dot(up, eye), dot(f, eye), 1];
}
function perspective(fovDeg: number, aspect: number, near: number, far: number): number[] {
  const t = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
function mul4(a: number[], b: number[]): Float64Array {
  const out = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return out;
}

/** The colour of an item at a pixel inside it: an image's grid there ('transparent' in a hole of it), else its one colour. */
export function colorIn(it: Item, x: number, y: number): string {
  if (!it.grid) return it.color;
  [x, y] = back(it, x, y);
  const i = Math.min(15, Math.max(0, Math.floor(((x - it.x) / it.w) * 16))), j = Math.min(15, Math.max(0, Math.floor(((y - it.y) / it.h) * 16)));
  return it.grid[j * 16 + i] ?? it.color;
}

/** The point of an item as it was before its turn that is at a pixel now. */
function back(it: Item, x: number, y: number): [number, number] {
  if (!it.turn || it.corners) return [x, y];
  const a = (-it.turn * Math.PI) / 180, cx = it.x + it.w / 2, cy = it.y + it.h / 2, dx = x - cx, dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

/**
 * What is seen at a pixel: the item on top there (2D), or the nearest box a ray through it hits (3D). Text does not count,
 * nor a hole in a picture, nor what lets more of the thing behind it through than it shows (alpha below 0.5).
 */
export function at(s: Screen, x: number, y: number): Item | undefined {
  // The screen's own layer is over the world in both modes.
  for (let i = s.items.length; i--;) {
    const it = s.items[i];
    if (it.kind === 'text' || it.depth !== undefined || it.color === 'transparent' || (it.alpha ?? 1) < 0.5) continue;
    if (inside(it, x, y) && colorIn(it, x, y) !== 'transparent') return it;
  }
  return hit(s, x, y)?.item;
}

/** The colour seen at a pixel, text aside: what is see-through is mixed with what is behind it, down to the background. */
export function colorAt(s: Screen, x: number, y: number): string {
  const over: [string, number][] = [];
  let under: string | undefined;
  for (let i = s.items.length; i-- && !under;) {
    const it = s.items[i];
    if (it.kind === 'text' || it.depth !== undefined || !inside(it, x, y)) continue;
    const c = colorIn(it, x, y);
    if (c === 'transparent') continue;
    if (it.alpha === undefined) under = c; else over.push([c, it.alpha]);
  }
  under ??= hit(s, x, y)?.color ?? behindAt(s, y);
  return over.reduceRight((c, [top, a]) => mixed(c, top, a), under);
}

/**
 * 3D: the nearest box a ray through the pixel hits, how far along it, and the face's normal (render
 * space, y up), and the colour the renderer gives a plain box there before shadows: light from
 * the sun (lit) and without it (shadowed), each faded toward the sky by distance as the shader does.
 */
export function hit(s: Screen, x: number, y: number): { item: Item; color: string; t: number; normal: number[]; lit: number[]; shadowed: number[] } | undefined {
  if (s.mode !== '3d' || !s.camera || !s.solids) return undefined;
  const ray = rayOf(s, x, y);
  let best: Box3 | undefined, bestT = Infinity, bestN: number[] = [0, 1, 0];
  for (const b of s.solids) {
    const t = facing(b, ray[0], ray[1]);
    if (t !== undefined && t < bestT) { bestT = t; best = b; bestN = hitBox(b, ray[0], ray[1])!.n; }
  }
  const item = best?.item;
  if (!item || !best) return undefined;
  const n = [bestN[0], -bestN[1], bestN[2]], sun = norm([0.45, 0.8, 0.4]), fill = Math.max(dot(n, norm([-0.5, 0.2, -0.6])), 0);
  const color = best.sign ? gridAt(best, bestT, ray[0], ray[1]) : best.color, base = rgbOf(color).map((c) => c / 255), sky = s.sky ?? [0.42, 0.53, 0.68, 1];
  const p = [ray[0][0] + ray[1][0] * bestT, ray[0][1] + ray[1][1] * bestT, ray[0][2] + ray[1][2] * bestT], e = s.camera.eye;
  const fog = Math.min((Math.hypot(p[0] - e[0], -p[1] - e[1], p[2] - e[2]) / (s.fog ?? 60)) ** 2, 0.6);
  // The sides of a thing are a tenth lighter at its top and darker at its foot (web/gl.ts `v_q.z`).
  const own = (v: number[]): number[] => (best!.q ? rotate([-best!.q[0], -best!.q[1], -best!.q[2], best!.q[3]], v) : v), up = 1 - (0.1 * own(sub(p, best.c))[1] / (best.half?.[1] || 1)) * (1 - Math.abs(own(bestN)[1]));
  const shade = (sunlit: number): number[] => base.map((c, i) => Math.round(255 * Math.min(1, best!.sign ? c * Math.min(1, sky[3]) * (1 - fog) + sky[i] * fog : (c * up * (0.52 + 0.44 * sunlit * Math.max(dot(n, sun), 0) + 0.12 * fill - 0.07 * n[2] * n[2]) * sky[3]) * (1 - fog) + sky[i] * fog)));
  return { item, color, t: bestT, normal: n, lit: shade(1), shadowed: shade(0) };
}

/** Whether a point is inside an outline (`c`: its corners, x and y by turns). */
function within(c: number[], x: number, y: number): boolean {
  let odd = false;
  for (let n = c.length, i = 0, j = n - 2; i < n; j = i, i += 2) if (c[i + 1] > y !== c[j + 1] > y && x < c[i] + ((y - c[i + 1]) / (c[j + 1] - c[i + 1])) * (c[j] - c[i])) odd = !odd;
  return odd;
}

function inside(it: Item, x: number, y: number): boolean {
  if (it.corners) return within(it.corners, x, y);
  [x, y] = back(it, x, y);
  // A circle, or on a box that is not square a capsule: within its shorter half of the line down its middle.
  if (it.kind === 'round') { const r = Math.min(it.w, it.h) / 2, dx = Math.max(it.x + r - x, 0, x - it.x - it.w + r), dy = Math.max(it.y + r - y, 0, y - it.y - it.h + r); return dx * dx + dy * dy <= r * r; }
  return x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.h;
}

/** A ray from the eye through a pixel, in simulation coordinates (y down). */
function rayOf(s: Screen, x: number, y: number): [number[], number[]] {
  const inv = invert(s.camera!.vp), nx = (x / s.width) * 2 - 1, ny = 1 - (y / s.height) * 2;
  const p = (z: number): number[] => {
    const v = [nx, ny, z, 1], o = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[r] += inv[k * 4 + r] * v[k];
    return [o[0] / o[3], -o[1] / o[3], o[2] / o[3]];
  };
  const a = p(-1), b = p(1);
  return [a, norm(sub(b, a))];
}

function hitBox(b: Box3, o: number[], d: number[]): { t: number; n: number[] } | undefined {
  if (b.sign) {
    const { x, y, w, h } = b.sign, n = cross(x, y), k = dot(d, n), t = dot(sub(b.c, o), n) / k, p = o.map((v, i) => v + d[i] * t - b.c[i]);
    return Math.abs(k) > 1e-9 && t > 0 && Math.abs(dot(p, x)) <= w / 2 && Math.abs(dot(p, y)) <= h / 2 ? { t, n: k > 0 ? n.map((v) => -v) : n } : undefined;
  }
  let lo = sub(o, b.c), dir = d;
  if (b.q) { const inv = [-b.q[0], -b.q[1], -b.q[2], b.q[3]]; lo = rotate(inv, lo); dir = rotate(inv, d); }
  if (b.rim) { const r = hitPrism(b.rim, b.half[2], lo, dir); return r && { t: r.t, n: b.q ? rotate(b.q, r.n) : r.n }; }
  let t0 = 0, t1 = Infinity, axis = -1, sign = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-12) { if (Math.abs(lo[i]) > b.half[i]) return undefined; continue; }
    let a = (-b.half[i] - lo[i]) / dir[i], c = (b.half[i] - lo[i]) / dir[i];
    if (a > c) [a, c] = [c, a];
    if (a > t0) { t0 = a; axis = i; sign = dir[i] > 0 ? -1 : 1; }
    t1 = Math.min(t1, c);
    if (t0 > t1) return undefined;
  }
  let n = [0, 0, 0];
  if (axis >= 0) n[axis] = sign;
  if (b.q) n = rotate(b.q, n);
  return { t: t0, n };
}

/** Where a ray first meets a prism along z: one of its two ends inside the outline, or one of its sides. */
function hitPrism(rim: number[], deep: number, o: number[], d: number[]): { t: number; n: number[] } | undefined {
  let best: { t: number; n: number[] } | undefined;
  const n = rim.length, take = (t: number, normal: number[]): void => { if (t >= 0 && (!best || t < best.t)) best = { t, n: normal }; };
  for (const side of [-1, 1]) if (Math.abs(d[2]) > 1e-12) {
    const t = (side * deep - o[2]) / d[2], x = o[0] + t * d[0], y = o[1] + t * d[1];
    if (within(rim, x, y)) take(t, [0, 0, side]);
  }
  for (let i = 0; i < n; i += 2) {
    const ax = rim[i], ay = rim[i + 1], ex = rim[(i + 2) % n] - ax, ey = rim[(i + 3) % n] - ay, det = d[0] * ey - d[1] * ex;
    if (Math.abs(det) < 1e-12) continue;
    const t = ((ax - o[0]) * ey - (ay - o[1]) * ex) / det, k = ((ax - o[0]) * d[1] - (ay - o[1]) * d[0]) / det;
    // The side that faces the ray, whichever way round the corners go.
    if (k >= 0 && k <= 1 && Math.abs(o[2] + t * d[2]) <= deep) { const f = norm([ey, -ex, 0]); take(t, dot(f, d) > 0 ? f.map((v) => -v) : f); }
  }
  return best;
}

function invert(m: Float64Array): Float64Array {
  const inv = new Float64Array(16), a = m;
  inv[0] = a[5] * a[10] * a[15] - a[5] * a[11] * a[14] - a[9] * a[6] * a[15] + a[9] * a[7] * a[14] + a[13] * a[6] * a[11] - a[13] * a[7] * a[10];
  inv[4] = -a[4] * a[10] * a[15] + a[4] * a[11] * a[14] + a[8] * a[6] * a[15] - a[8] * a[7] * a[14] - a[12] * a[6] * a[11] + a[12] * a[7] * a[10];
  inv[8] = a[4] * a[9] * a[15] - a[4] * a[11] * a[13] - a[8] * a[5] * a[15] + a[8] * a[7] * a[13] + a[12] * a[5] * a[11] - a[12] * a[7] * a[9];
  inv[12] = -a[4] * a[9] * a[14] + a[4] * a[10] * a[13] + a[8] * a[5] * a[14] - a[8] * a[6] * a[13] - a[12] * a[5] * a[10] + a[12] * a[6] * a[9];
  inv[1] = -a[1] * a[10] * a[15] + a[1] * a[11] * a[14] + a[9] * a[2] * a[15] - a[9] * a[3] * a[14] - a[13] * a[2] * a[11] + a[13] * a[3] * a[10];
  inv[5] = a[0] * a[10] * a[15] - a[0] * a[11] * a[14] - a[8] * a[2] * a[15] + a[8] * a[3] * a[14] + a[12] * a[2] * a[11] - a[12] * a[3] * a[10];
  inv[9] = -a[0] * a[9] * a[15] + a[0] * a[11] * a[13] + a[8] * a[1] * a[15] - a[8] * a[3] * a[13] - a[12] * a[1] * a[11] + a[12] * a[3] * a[9];
  inv[13] = a[0] * a[9] * a[14] - a[0] * a[10] * a[13] - a[8] * a[1] * a[14] + a[8] * a[2] * a[13] + a[12] * a[1] * a[10] - a[12] * a[2] * a[9];
  inv[2] = a[1] * a[6] * a[15] - a[1] * a[7] * a[14] - a[5] * a[2] * a[15] + a[5] * a[3] * a[14] + a[13] * a[2] * a[7] - a[13] * a[3] * a[6];
  inv[6] = -a[0] * a[6] * a[15] + a[0] * a[7] * a[14] + a[4] * a[2] * a[15] - a[4] * a[3] * a[14] - a[12] * a[2] * a[7] + a[12] * a[3] * a[6];
  inv[10] = a[0] * a[5] * a[15] - a[0] * a[7] * a[13] - a[4] * a[1] * a[15] + a[4] * a[3] * a[13] + a[12] * a[1] * a[7] - a[12] * a[3] * a[5];
  inv[14] = -a[0] * a[5] * a[14] + a[0] * a[6] * a[13] + a[4] * a[1] * a[14] - a[4] * a[2] * a[13] - a[12] * a[1] * a[6] + a[12] * a[2] * a[5];
  inv[3] = -a[1] * a[6] * a[11] + a[1] * a[7] * a[10] + a[5] * a[2] * a[11] - a[5] * a[3] * a[10] - a[9] * a[2] * a[7] + a[9] * a[3] * a[6];
  inv[7] = a[0] * a[6] * a[11] - a[0] * a[7] * a[10] - a[4] * a[2] * a[11] + a[4] * a[3] * a[10] + a[8] * a[2] * a[7] - a[8] * a[3] * a[6];
  inv[11] = -a[0] * a[5] * a[11] + a[0] * a[7] * a[9] + a[4] * a[1] * a[11] - a[4] * a[3] * a[9] - a[8] * a[1] * a[7] + a[8] * a[3] * a[5];
  inv[15] = a[0] * a[5] * a[10] - a[0] * a[6] * a[9] - a[4] * a[1] * a[10] + a[4] * a[2] * a[9] + a[8] * a[1] * a[6] - a[8] * a[2] * a[5];
  const det = a[0] * inv[0] + a[1] * inv[4] + a[2] * inv[8] + a[3] * inv[12] || 1;
  for (let i = 0; i < 16; i++) inv[i] /= det;
  return inv;
}

// ---- colours ----

const NAMES: Record<string, string> = {
  aliceblue: 'f0f8ff', antiquewhite: 'faebd7', aqua: '00ffff', aquamarine: '7fffd4', azure: 'f0ffff', beige: 'f5f5dc', bisque: 'ffe4c4', black: '000000', blanchedalmond: 'ffebcd', blue: '0000ff', blueviolet: '8a2be2', brown: 'a52a2a', burlywood: 'deb887', cadetblue: '5f9ea0', chartreuse: '7fff00', chocolate: 'd2691e', coral: 'ff7f50', cornflowerblue: '6495ed', cornsilk: 'fff8dc', crimson: 'dc143c', cyan: '00ffff', darkblue: '00008b', darkcyan: '008b8b', darkgoldenrod: 'b8860b', darkgray: 'a9a9a9', darkgreen: '006400', darkgrey: 'a9a9a9', darkkhaki: 'bdb76b', darkmagenta: '8b008b', darkolivegreen: '556b2f', darkorange: 'ff8c00', darkorchid: '9932cc', darkred: '8b0000', darksalmon: 'e9967a', darkseagreen: '8fbc8f', darkslateblue: '483d8b', darkslategray: '2f4f4f', darkslategrey: '2f4f4f', darkturquoise: '00ced1', darkviolet: '9400d3', deeppink: 'ff1493', deepskyblue: '00bfff', dimgray: '696969', dimgrey: '696969', dodgerblue: '1e90ff', firebrick: 'b22222', floralwhite: 'fffaf0', forestgreen: '228b22', fuchsia: 'ff00ff', gainsboro: 'dcdcdc', ghostwhite: 'f8f8ff', gold: 'ffd700', goldenrod: 'daa520', gray: '808080', green: '008000', greenyellow: 'adff2f', grey: '808080', honeydew: 'f0fff0', hotpink: 'ff69b4', indianred: 'cd5c5c', indigo: '4b0082', ivory: 'fffff0', khaki: 'f0e68c', lavender: 'e6e6fa', lavenderblush: 'fff0f5', lawngreen: '7cfc00', lemonchiffon: 'fffacd', lightblue: 'add8e6', lightcoral: 'f08080', lightcyan: 'e0ffff', lightgoldenrodyellow: 'fafad2', lightgray: 'd3d3d3', lightgreen: '90ee90', lightgrey: 'd3d3d3', lightpink: 'ffb6c1', lightsalmon: 'ffa07a', lightseagreen: '20b2aa', lightskyblue: '87cefa', lightslategray: '778899', lightslategrey: '778899', lightsteelblue: 'b0c4de', lightyellow: 'ffffe0', lime: '00ff00', limegreen: '32cd32', linen: 'faf0e6', magenta: 'ff00ff', maroon: '800000', mediumaquamarine: '66cdaa', mediumblue: '0000cd', mediumorchid: 'ba55d3', mediumpurple: '9370db', mediumseagreen: '3cb371', mediumslateblue: '7b68ee', mediumspringgreen: '00fa9a', mediumturquoise: '48d1cc', mediumvioletred: 'c71585', midnightblue: '191970', mintcream: 'f5fffa', mistyrose: 'ffe4e1', moccasin: 'ffe4b5', navajowhite: 'ffdead', navy: '000080', oldlace: 'fdf5e6', olive: '808000', olivedrab: '6b8e23', orange: 'ffa500', orangered: 'ff4500', orchid: 'da70d6', palegoldenrod: 'eee8aa', palegreen: '98fb98', paleturquoise: 'afeeee', palevioletred: 'db7093', papayawhip: 'ffefd5', peachpuff: 'ffdab9', peru: 'cd853f', pink: 'ffc0cb', plum: 'dda0dd', powderblue: 'b0e0e6', purple: '800080', rebeccapurple: '663399', red: 'ff0000', rosybrown: 'bc8f8f', royalblue: '4169e1', saddlebrown: '8b4513', salmon: 'fa8072', sandybrown: 'f4a460', seagreen: '2e8b57', seashell: 'fff5ee', sienna: 'a0522d', silver: 'c0c0c0', skyblue: '87ceeb', slateblue: '6a5acd', slategray: '708090', slategrey: '708090', snow: 'fffafa', springgreen: '00ff7f', steelblue: '4682b4', tan: 'd2b48c', teal: '008080', thistle: 'd8bfd8', tomato: 'ff6347', turquoise: '40e0d0', violet: 'ee82ee', wheat: 'f5deb3', white: 'ffffff', whitesmoke: 'f5f5f5', yellow: 'ffff00', yellowgreen: '9acd32',
};

/** A CSS colour as #rrggbb: names, #rgb, #rrggbb, rgb() (how solid it is: `alphaOf`). Anything else as written. */
export function css(c: string): string {
  const s = String(c).trim().toLowerCase();
  if (s === 'transparent' || s === 'none' || /^#[0-9a-f]{6}00$/.test(s) || /^#[0-9a-f]{3}0$/.test(s)) return 'transparent';
  if (NAMES[s]) return `#${NAMES[s]}`;
  const f = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
  if (f) return `#${f.slice(1).map((v) => Math.min(255, Math.round(+v)).toString(16).padStart(2, '0')).join('')}`;
  if (/^#[0-9a-f]{3,4}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s)) return s.slice(0, 7);
  return s;
}

/** How solid a colour is, 0..1: #rgba, #rrggbbaa, rgba() and hsla() say it, any other is whole. */
export function alphaOf(c: string): number {
  if (c.length === 7 && c[0] === '#') return 1;
  const s = String(c).trim().toLowerCase(), f = /^(?:rgb|hsl)a?\(.*[,/]\s*([\d.]+)(%?)\s*\)$/.exec(s);
  if (s === 'transparent' || s === 'none') return 0;
  if (/^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(s)) return parseInt(s.length === 5 ? s[4] + s[4] : s.slice(7), 16) / 255;
  return f && (s.includes('/') || s.split(',').length === 4) ? Math.min(1, +f[1] / (f[2] ? 100 : 1)) : 1;
}

/** `a` with the share `k` of `b` in it. */
export const mixed = (a: string, b: string, k: number): string => { const x = rgbOf(a), y = rgbOf(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; };

/** r, g, b 0..255 of a #rrggbb colour (anything else: grey). */
export function rgbOf(c: string): [number, number, number] {
  const s = css(c);
  return /^#[0-9a-f]{6}$/.test(s) ? [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)] : [128, 128, 128];
}
