// What the player puts on the screen, worked out without a browser: a display list.
//
// `kiln prove` judges a game by what a person would see, not by its state. A game whose state
// says "Paused" but draws nothing does not pass. So every check reads this list, and the list
// is held to the real picture: tests/screen.test.ts draws sample frames in the player (look) and
// compares them with what this file says is at each place.
//
// It follows web/player.ts `draw` (2D canvas: the fitted or camera view, tiles, boxes in layer
// order, glyphs, labels, the pinned screen layer, the cells of a grid, a control under the pointer) and web/view3.ts with web/mesh.ts `frameOf`
// (3D: the eye's offset and turn, a perspective camera, y flipped). When either of those
// changes how something is placed, this file changes with it; the picture test is what says so.
//
// Not drawn here: particles (dots), the panel beside the game, the 3D lighting (a 3D item has
// the colour it was given, not the shade it is lit to), animation frames of a sheet.
import { artOf, titleOf } from './art.ts';
import { ONE } from './fx.ts';
import { paintOf } from './scene.ts';
import { labelText, tileRows } from './sim.ts';
import { LH, layout, linesOf } from './ui.ts';
import type { World } from './world.ts';

export interface View { width: number; height: number }
/** What the player fits the 2D view to when a scene starts (player.ts `reset`). */
export interface Bounds { x: number; y: number; w: number; h: number }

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
  /** 3D: distance from the eye to the item's middle. */
  depth?: number;
  /** 2D: its sprite's opacity (0..1) when not whole (`sprite alpha=`); one at 0 is not listed. */
  alpha?: number;
  /** Turned (2D, degrees about its middle); x, y, w, h are then its unturned box. */
  turn?: number;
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
  camera?: { eye: number[]; vp: Float64Array };
  /** 3D: the boxes, for rays. */
  solids?: Box3[];
  /** 2D: the pixels of one world unit and where the world's origin is (the page reads the pointer with these). */
  layout?: { scale: number; ox: number; oy: number };
  /** 3D: the sky's colour (0..1) and light, and the fog distance, as the renderer is given them. */
  sky?: number[];
  fog?: number;
}

interface Box3 { id: number; c: number[]; half: number[]; q?: number[]; color: string }

const BG = '#14161a';
const u = (n: unknown): number => ((n as number) ?? 0) / ONE;

/** The view a 2D scene is fitted to, worked out at the start as the player does. */
export function boundsOf(world: World): Bounds {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const id of world.query('pos', 'box')) {
    const p = world.get(id, 'pos')!, b = world.get(id, 'box')!;
    x0 = Math.min(x0, p.x as number); y0 = Math.min(y0, p.y as number);
    x1 = Math.max(x1, (p.x as number) + (b.w as number)); y1 = Math.max(y1, (p.y as number) + (b.h as number));
  }
  for (const m of world.query('tiles', 'pos').filter((i) => world.get(i, 'tiles')!.plane === 'xy')) {
    const t = world.get(m, 'tiles')!, p = world.get(m, 'pos')!, rows = tileRows(t);
    x0 = Math.min(x0, p.x as number); y0 = Math.min(y0, p.y as number);
    x1 = Math.max(x1, (p.x as number) + Math.max(...rows.map((r) => r.length)) * (t.size as number));
    y1 = Math.max(y1, (p.y as number) + rows.length * (t.size as number));
  }
  return x0 <= x1 ? { x: x0 / ONE - 0.5, y: y0 / ONE - 0.5, w: (x1 - x0) / ONE + 1, h: (y1 - y0) / ONE + 1 } : { x: 0, y: 0, w: 1, h: 1 };
}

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
/** What a picture looks like from afar: its main colour (an SVG's widest fill, a PNG's mean), or undefined when it cannot be read. */
export type ImageLook = (path: string) => { color: string; grid?: string[] } | undefined;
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
  const scr: Screen = { width: cw, height: ch, tick: world.tick, mode: use3 ? '3d' : '2d', background: BG, items, heard };
  // Drawn in a style (src/art.ts): its sky is behind, and what has no colour of its own has the ground's. A thing's own colour is its body's still.
  const art = artOf(world);
  if (art && !use3) scr.background = css(art.sky);
  if (use3) three(world, eyeId, view, scr);
  if (use3 && !hud) return scr;

  let scale = 1, ox = 0, oy = 0, px = 0, py = 0;
  if (!hud) {
    let vw = bounds.w, vh = bounds.h, vx = bounds.x, vy = bounds.y;
    const cam = world.query('camera', 'pos')[0];
    if (cam !== undefined) {
      const c = world.get(cam, 'camera')!, cb = world.get(cam, 'box'), p = world.get(cam, 'pos')!;
      vw = u(c.w); vh = u(c.h);
      vx = u(p.x) + u(cb?.w) / 2 - vw / 2;
      vy = u(p.y) + u(cb?.h) / 2 - vh / 2;
      // Held inside the level (player.ts, the part `limit`).
      if (c.limit) {
        const [l, t, r, b] = c.limit == 1 ? [bounds.x + 0.5, bounds.y + 0.5, bounds.x + bounds.w - 0.5, bounds.y + bounds.h - 0.5] : String(c.limit).split(',').map(Number);
        vx = Math.max(l, Math.min(vx, r - vw));
        vy = Math.max(t, Math.min(vy, b - vh));
      }
    }
    px = vx; py = vy;
    scale = Math.min(cw / vw, ch / vh);
    ox = (cw - vw * scale) / 2 - vx * scale;
    oy = (ch - vh * scale) / 2 - vy * scale;
    scr.layout = { scale, ox, oy };
    let m = 0;
    for (const id of world.query('tiles', 'pos').filter((i) => world.get(i, 'tiles')!.plane === 'xy')) {
      const t = world.get(id, 'tiles')!, p = world.get(id, 'pos')!, size = u(t.size) * scale, paint = paintOf(t.paint as string);
      tileRows(t).forEach((row, r) => {
        for (let c = 0; c < row.length; c++) {
          const how = paint.get(row[c]);
          if (row[c] === '.' && !how) continue;
          const x = u(p.x) * scale + ox + c * size, y = u(p.y) * scale + oy + r * size;
          const pic = how?.[1] ? look?.(how[1]) : undefined;
          items.push({ id: -1 - (m * 1e6 + r * 1000 + c), kind: how?.[1] ? 'image' : 'tile', x, y, w: size, h: size, ...(pic?.grid ? { grid: pic.grid } : {}), color: pic?.color ?? css(how?.[0] || ((t.solid as string).includes(row[c]) ? art?.land ?? '#3a404b' : '#59616e')), order: items.length, ...(how?.[1] ? { picture: pictureOf(how[1]) } : {}) });
        }
      });
      m++;
    }
  }
  // A cell is where its grid puts it, and as big as its column and row (src/ui.ts, web/player.ts `rect`).
  const cells = world.query('grid').length ? layout(world) : new Map<number, number[]>();
  const rect = (id: number): number[] => {
    const cell = cells.get(id);
    if (cell && cell[5] !== id) { const r = rect(cell[5]); return cell.length ? [r[0] + cell[0] * r[4], r[1] + cell[1] * r[4], cell[2] * r[4], cell[3] * r[4], r[4]] : [0, 0, 0, 0, 1]; }
    const where = world.get(id, 'pin')?.where as string | undefined, p = world.get(id, 'pos'), b = cell ? { w: cell[2] * ONE, h: cell[3] * ONE } : world.get(id, 'box');
    // A sprite's parallax moves it by a share of where the view's top left is (player.ts, the part `parallax`).
    const k = 1 - ((world.get(id, 'sprite')?.parallax as number) ?? 100) / 100;
    if (where === undefined) return [(u(p?.x) + k * px) * scale + ox, (u(p?.y) + k * py) * scale + oy, u(b?.w) * scale, u(b?.h) * scale, scale];
    const un = Math.min(cw, ch) / 12, w = u(b?.w) * un, h = u(b?.h) * un, pin = world.get(id, 'pin')!;
    const side = (lo: string, hi: string): number => (where.includes(lo) ? 0 : where.includes(hi) ? 1 : 0.5);
    return [(cw - w) * side('left', 'right') + u(pin.dx) * un, (ch - h) * side('top', 'bottom') + u(pin.dy) * un, w, h, un];
  };
  // A pause menu (`menu`) shows only while the game is paused.
  const placed = (id: number): boolean => !(world.has(id, 'menu') && !world.paused) && (cells.has(id) ? cells.get(id)!.length > 0 : world.has(id, 'pin') || (!hud && world.has(id, 'pos')));
  const layer = (id: number): number => (cells.has(id) ? 3 + cells.get(id)![4] : world.has(id, 'pin') ? 3 : world.has(id, 'solid') ? 0 : world.has(id, 'vel') ? 2 : 1);
  // Pinned, or a cell of a grid that is.
  const pinned = (id: number): boolean => world.has(id, 'pin') || (cells.get(id)?.length ? world.has(cells.get(id)![5], 'pin') : false);
  // 1 with the pointer over it, 2 held down by it, by its key, or by enter with the focus (web/player.ts `stateOf`).
  const stateOf = (id: number, [x, y, w, h]: number[]): number => {
    if (!pointer || !['button', 'slider', 'field'].some((c) => world.has(id, c))) return 0;
    const over = w > 0 && pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h, k = world.get(id, 'button')?.key as string;
    return (over && pointer.down) || (k && world.pressed.has(k)) || (world.has(id, 'focus') && world.pressed.has('enter')) ? 2 : +over;
  };
  for (const id of world.query('box').filter(placed).sort((a, b) => layer(a) - layer(b) || a - b)) {
    const sp = world.get(id, 'sprite'), [x, y, w, h, un] = rect(id), r = world.get(id, 'rot'), alpha = ((sp?.alpha as number) ?? 100) / 100;
    if (alpha <= 0) continue;
    const color = (sp?.color as string) ?? 'white', button = world.has(id, 'button');
    const state = stateOf(id, [x, y, w, h]), themed = state ? (world.get(id, 'theme')?.[state > 1 ? 'press' : 'hover'] as string) || '' : '';
    const plain = world.has(id, 'slider') || world.has(id, 'field') ? '#3a404b' : world.has(id, 'solid') || button ? art?.land ?? '#3a404b' : '#d7dbe2', fill = themed || (color === 'white' ? plain : color);
    const turn = r && r.axis === 'z' ? u(r.angle) : 0;
    const pts = String(world.get(id, 'poly')?.pts).split(',').map(Number), n = pts.length;
    const kind: Kind = sp?.image ? 'image' : world.has(id, 'round') ? 'round' : n > 5 && !(n % 2) && !pts.some(isNaN) ? 'poly' : 'box';
    const pic = sp?.image ? look?.(sp.image as string) : undefined;
    const it: Item = { id, kind, x, y, w, h, color: pic?.color ?? css(fill), order: items.length };
    if (pic?.grid) it.grid = pic.grid;
    if (sp?.image) it.picture = pictureOf(sp.image as string);
    if (button) it.button = true;
    if (state && !themed) it.edge = state > 1 ? 'dark' : 'light';
    if (pinned(id)) it.pinned = true;
    if (turn) it.turn = turn;
    if (alpha < 1) it.alpha = alpha;
    if (kind === 'poly') {
      // Its corners are from its pos, in its units; the item is their bounding box.
      let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
      for (let i = 0; i < n; i += 2) { a = Math.min(a, pts[i]); c = Math.max(c, pts[i]); b = Math.min(b, pts[i + 1]); d = Math.max(d, pts[i + 1]); }
      Object.assign(it, { x: x + a * un, y: y + b * un, w: (c - a) * un, h: (d - b) * un });
    }
    items.push(it);
    if (sp?.glyph && !sp.image) {
      const size = Math.min(w, h) * 0.7, s = sp.glyph as string;
      items.push({ id, kind: 'text', text: s, color: BG, ...textBox(s, size, x + w / 2, y + h / 2, 'center', 'middle'), order: items.length, ...(it.pinned ? { pinned: true } : {}) });
    }
  }
  const title = art && titleOf(world, cw / (Math.min(cw, ch) / 12), (id) => labelText(world, id));
  for (const id of world.query('label').filter(placed)) {
    const l = world.get(id, 'label')!, [x, y, w, h, un] = rect(id);
    const cell = cells.has(id), where = cell || world.has(id, 'box') ? '' : (world.get(id, 'pin')?.where as string) ?? '';
    // One the part `ui` draws (in a cell, wrapped, with a font) is in the middle of its box; others are above it, but on a button.
    const own = cell || world.has(id, 'wrap') || world.has(id, 'font'), mid = where || world.has(id, 'button') || (own && (cell || world.has(id, 'box')));
    const size = id === title?.id ? title.size * un : Math.max(11, un * 0.42 * (((world.get(id, 'font')?.size as number) ?? 27525) / 27525)), rows = own ? linesOf(world, id) : [];
    const align = where.includes('left') ? 'left' : where.includes('right') ? 'right' : 'center';
    const base = !mid ? 'bottom' : where.includes('top') ? 'top' : where.includes('bottom') ? 'bottom' : 'middle';
    const text = labelText(world, id);
    const it: Item = { id, kind: 'text', text, color: css(l.color === 'white' ? '#d7dbe2' : (l.color as string)), ...textBox(rows.reduce((a, b) => (b.length > a.length ? b : a), rows[0] ?? text), size, x + w / 2, mid ? y + h / 2 : y - 3, align, base, rows.length), order: items.length };
    if (pinned(id)) it.pinned = true;
    if (world.has(id, 'button')) it.button = true;
    items.push(it);
  }
  return scr;
}

/** The box monospace text takes, `s` the longest of its lines: a character is about 0.6 of the font size wide, a line LH / 0.42 of it high. */
function textBox(s: string, size: number, x: number, y: number, align: string, base: string, lines = 1): { x: number; y: number; w: number; h: number } {
  const w = s.length * size * 0.6, h = size * (1 + (Math.max(1, lines) - 1) * (LH / 0.42));
  return { x: align === 'left' ? x : align === 'right' ? x - w : x - w / 2, y: base === 'top' ? y : base === 'bottom' ? y - h : y - h / 2, w, h };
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

function three(world: World, eyeId: number, view: View, scr: Screen): void {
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
  for (const id of world.query('pos', 'box')) {
    const b = world.get(id, 'box')!, sp = world.get(id, 'sprite'), color = (sp?.color as string) ?? 'white';
    // A trigger without a sprite is not seen (web/view3.ts): the pit under a level is no floor.
    if (!sp && world.has(id, 'trigger')) continue;
    const q = world.get(id, 'quat'), r = world.get(id, 'rot');
    let quat: number[] | undefined;
    if (q) quat = [u(q.x), u(q.y), u(q.z), u(q.w)];
    else if (r && u(r.angle)) { const half = (u(r.angle) * Math.PI) / 360, s = Math.sin(half), k = 'xyz'.indexOf(r.axis as string); quat = [k === 0 ? s : 0, k === 1 ? s : 0, k === 2 ? s : 0, Math.cos(half)]; }
    solids.push({ id, c: middle(id), half: [u(b.w) / 2, u(b.h) / 2, u(b.d) / 2], ...(quat ? { q: quat } : {}), color: css(color === 'white' ? (world.has(id, 'solid') ? '#59616e' : '#d7dbe2') : color) });
  }
  const e = world.get(eyeId, 'eye')!, target = middle(eyeId);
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
  // mesh.ts frameOf: y flipped, lookAt, perspective with near 0.1, far 200.
  const E = [eyeSim[0], -eyeSim[1], eyeSim[2]], T = [target[0], -target[1], target[2]];
  const vp = mul4(perspective(e.fov as number, view.width / view.height, 0.1, 200), lookAt(E, T));
  const fog = u(world.get(world.query('sky')[0] ?? -1, 'sky')?.fog ?? 60 * ONE);
  scr.camera = { eye: E, vp };
  scr.solids = solids;
  scr.fog = fog;
  const skyC = world.get(world.query('sky')[0] ?? -1, 'sky');
  if (skyC) scr.sky = [...rgbOf(css(skyC.color as string)).map((c) => c / 255), u(skyC.light)];
  scr.background = skyC ? css(skyC.color as string) : BG;
  for (const b of solids) {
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
    scr.items.push({ id: b.id, kind: b.id < 0 ? 'tile' : 'box', x: x0, y: y0, w: x1 - x0, h: y1 - y0, color: b.color, depth, order: scr.items.length });
  }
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

/** The colour of an item at a pixel inside it: an image's grid there, else its one colour. */
export function colorIn(it: Item, x: number, y: number): string {
  if (!it.grid || it.turn) return it.color;
  const i = Math.min(15, Math.max(0, Math.floor(((x - it.x) / it.w) * 16))), j = Math.min(15, Math.max(0, Math.floor(((y - it.y) / it.h) * 16)));
  return it.grid[j * 16 + i] ?? it.color;
}

/** What is seen at a pixel: the item on top there (2D), or the nearest box a ray through it hits (3D). Text does not count. */
export function at(s: Screen, x: number, y: number): Item | undefined {
  // The screen's own layer is over the world in both modes.
  for (let i = s.items.length; i--;) {
    const it = s.items[i];
    if (it.kind === 'text' || it.depth !== undefined || it.color === 'transparent') continue;
    if (inside(it, x, y)) return it;
  }
  return hit(s, x, y)?.item;
}

/**
 * 3D: the nearest box a ray through the pixel hits, how far along it, and the face's normal (render
 * space, y up), and the colour the renderer gives a plain box there before shadows: light from
 * the sun (lit) and without it (shadowed), each faded toward the sky by distance as the shader does.
 */
export function hit(s: Screen, x: number, y: number): { item: Item; t: number; normal: number[]; lit: number[]; shadowed: number[] } | undefined {
  if (s.mode !== '3d' || !s.camera || !s.solids) return undefined;
  const ray = rayOf(s, x, y);
  let best: Box3 | undefined, bestT = Infinity, bestN: number[] = [0, 1, 0];
  for (const b of s.solids) {
    if (b.color === 'transparent') continue;
    const r = hitBox(b, ray[0], ray[1]);
    if (r !== undefined && r.t < bestT) { bestT = r.t; best = b; bestN = r.n; }
  }
  const item = best && s.items.find((it) => it.id === best!.id && it.depth !== undefined);
  if (!item || !best) return undefined;
  const n = [bestN[0], -bestN[1], bestN[2]], sun = norm([0.45, 0.8, 0.4]), fill = Math.max(dot(n, norm([-0.5, 0.2, -0.6])), 0);
  const base = rgbOf(best.color).map((c) => c / 255), sky = s.sky ?? [0.078, 0.086, 0.102, 1];
  const p = [ray[0][0] + ray[1][0] * bestT, ray[0][1] + ray[1][1] * bestT, ray[0][2] + ray[1][2] * bestT], e = s.camera.eye;
  const fog = Math.min(Math.max(Math.hypot(p[0] - e[0], -p[1] - e[1], p[2] - e[2]) / (s.fog ?? 60), 0), 0.6);
  const shade = (sunlit: number): number[] => base.map((c, i) => Math.round(255 * Math.min(1, (c * (0.30 + 0.66 * sunlit * Math.max(dot(n, sun), 0) + 0.12 * fill) * sky[3]) * (1 - fog) + sky[i] * fog)));
  return { item, t: bestT, normal: n, lit: shade(1), shadowed: shade(0) };
}

function inside(it: Item, x: number, y: number): boolean {
  if (!it.turn) {
    if (it.kind === 'round') { const rx = it.w / 2, ry = it.h / 2, r = Math.min(rx, ry), dx = x - (it.x + rx), dy = y - (it.y + ry); return dx * dx + dy * dy <= r * r; }
    return x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.h;
  }
  const a = (-it.turn * Math.PI) / 180, cx = it.x + it.w / 2, cy = it.y + it.h / 2, dx = x - cx, dy = y - cy;
  const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(rx) <= it.w / 2 && Math.abs(ry) <= it.h / 2;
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
  let lo = sub(o, b.c), dir = d;
  if (b.q) { const inv = [-b.q[0], -b.q[1], -b.q[2], b.q[3]]; lo = rotate(inv, lo); dir = rotate(inv, d); }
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

/** A CSS colour as #rrggbb: names, #rgb, #rrggbb (#rrggbbaa keeps its first six). Anything else as written. */
export function css(c: string): string {
  const s = String(c).trim().toLowerCase();
  if (s === 'transparent' || s === 'none' || /^#[0-9a-f]{6}00$/.test(s) || /^#[0-9a-f]{3}0$/.test(s)) return 'transparent';
  if (NAMES[s]) return `#${NAMES[s]}`;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(s)) return s.slice(0, 7);
  return s;
}

/** r, g, b 0..255 of a #rrggbb colour (anything else: grey). */
export function rgbOf(c: string): [number, number, number] {
  const s = css(c);
  return /^#[0-9a-f]{6}$/.test(s) ? [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)] : [128, 128, 128];
}
