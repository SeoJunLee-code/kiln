// Menus beyond a lone button: grids that lay out their cells, text that wraps, a focus that keys and a
// pad move between controls, sliders, text fields, scrolling, and how a control looks while the pointer
// is over it, while it is held down and while it has the focus. Only a game that has a button or names
// one of these carries this module (src/build.ts, part `ui`).
//
// What changes the game is state and input: the focus is a component the step moves, a slider's n and a
// field's text are set by input lines (`TICK NAME=VALUE tap`, what a drag or typing in the player records),
// so a replay ends on the same hash. Layout, wrapping and the looks are drawing: they read the world, never
// write it.
import { ONE, fmtFx } from './fx.ts';
import { labelText, ui } from './sim.ts';
import { defineComponent/*net*/, whose/*/net*/ } from './world.ts';
import type { Vals, World } from './world.ts';

defineComponent('grid', 'lays out what is `in` it, cols to a row: a column as wide as its widest, a row as tall as its tallest, gap between, pad round. show=N: N rows at a time, scrolled by wheel, drag or focus (top: the first). A box is its least size',
  [{ name: 'cols', type: 'int', def: 1 }, { name: 'gap', type: 'fx', def: 13107 }, { name: 'pad', type: 'fx', def: 13107 }, { name: 'show', type: 'int', def: 0 }, { name: 'top', type: 'int', def: 0 }], 'menus');
defineComponent('in', 'a cell of grid NAME, in scene order: sized by its box or its label, placed by the grid', [{ name: 'grid', type: 'str' }], 'menus');
defineComponent('wrap', 'its label in lines w units wide, broken at spaces', [{ name: 'w', type: 'fx' }], 'menus');
defineComponent('focus', 'this control has the keys: arrows move the focus (in a grid by cells), tab to the next, shift+tab back, enter or a press a button, left right a slider. A tap takes it', [], 'menus');
defineComponent('slider', 'n from min to max in steps of by (0: any): a click or drag along its box, left right with focus. A change emits event. Its label shows n at %',
  [{ name: 'min', type: 'fx', def: 0 }, { name: 'max', type: 'fx', def: 10 * ONE }, { name: 'by', type: 'fx', def: ONE }, { name: 'n', type: 'fx', def: 0 }, { name: 'event', type: 'str', def: '' }], 'menus');
defineComponent('field', 'text typed with focus (a click gives it), max long, _ a space; enter emits event. Its label shows while empty. Caret: at (-1: the end), selected from sel (-1: none)',
  [{ name: 'event', type: 'str', def: '' }, { name: 'max', type: 'int', def: 16 }, { name: 'text', type: 'str', def: '' }/*caret*/, { name: 'at', type: 'int', def: -1 }, { name: 'sel', type: 'int', def: -1 }/*/caret*//*edit*/, { name: 'edit', type: 'int', def: 0 }, { name: 'lines', type: 'int', def: 1 }/*rows*/, { name: 'wrap', type: 'int', def: 0 }, { name: 'top', type: 'int', def: 0 }/*/rows*//*/edit*/], 'menus');
defineComponent('font', 'its label size units high, in file (.ttf .otf .woff2 beside the scene)',
  [{ name: 'size', type: 'fx', def: 27525 }, { name: 'file', type: 'str', def: '' }], 'menus');
defineComponent('meter', 'its box filled n/max of the way, n its tally (life)',
  [{ name: 'max', type: 'int', def: 10 }, { name: 'color', type: 'str', def: '#4caf50' }], 'menus');
defineComponent('theme', 'colours of a control: hover, press (held), focus (outline)',
  [{ name: 'hover', type: 'str', def: '' }, { name: 'press', type: 'str', def: '' }, { name: 'focus', type: 'str', def: '' }], 'menus');

/** A character's width and a line's height, in units, of the text the player draws (0.42 units high, monospace). */
export const CW = 0.26, LH = 0.6;

/** `text` in lines of at most `cols` characters, broken at spaces; a longer word is cut. */
export function wrapText(text: string, cols: number): string[] {
  cols = Math.max(1, cols | 0);
  const out: string[] = [];
  let line = '';
  for (let word of text.split(' ')) {
    while (word.length > cols) {
      if (line) out.push(line);
      line = '';
      out.push(word.slice(0, cols));
      word = word.slice(cols);
    }
    if (line && line.length + 1 + word.length > cols) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  out.push(line);
  return out;
}

/** The lines an entity's label is drawn in. */
export const linesOf = (w: World, id: number, text = labelText(w, id)): string[] => {
  /*widgets*/if (w.has(id, 'rich')) text = plain(text);/*/widgets*/
  const wr: Vals | undefined = w.get(id, 'wrap');
  return wr ? wrapText(text, wr.w / ONE / CW / big(w, id)) : [text];
};

/*widgets*//** Rich text without its tags. */
export const plain = (t: string): string => t.replace(/\[\/?(b|i|u|color|url)(=[^\]]*)?\]/g, '');

/** Filled in by src/widgets.ts (the part `widgets`): what input sets on its controls, the keys they take, what a page hides. */
export const ext: { set?: (w: World, id: number, v: string) => void; key?: (w: World, f: number, k: string) => boolean; hid?: (w: World, id: number) => boolean; shown?: (w: World, id: number) => string | undefined; hide?: (w: World, out: Map<number, number[]>) => void } = {};/*/widgets*/

/** How much larger than the usual text an entity's font is. */
export const big = (w: World, id: number): number => (w.get(id, 'font')?.size as number ?? 27525) / 27525;

/** The cells of a grid, in scene order. */
export const kids = (w: World, g: number): number[] => {
  const name = w.names[g];
  return w.query('in').filter((id) => id !== g && w.get(id, 'in')!.grid === name);
};

/** The grid an entity is a cell of. */
const gridOf = (w: World, id: number): number | undefined => {
  const g = w.ids.get(w.get(id, 'in')?.grid as string);
  return g !== undefined && w.has(g, 'grid') ? g : undefined;
};

interface Cells { size: number[]; at: number[][]; cols: number; rows: number; top: number }

/**
 * Where a grid's cells go, in units from its top-left: for each cell [x, y, w, h], or [] when it is scrolled
 * out of sight. `size` is the grid's own: its cells, the gaps and the pad, at least its box.
 */
export function cells(w: World, g: number, depth = 0): Cells {
  const gr: Vals = w.get(g, 'grid')!, list = depth > 8 ? [] : kids(w, g);
  const cols = Math.max(1, Math.min(gr.cols, list.length)), rows = Math.ceil(list.length / cols);
  const sizes = list.map((id) => sizeOf(w, id, depth + 1)), colW = Array(cols).fill(0), rowH = Array(rows).fill(0);
  sizes.forEach(([sw, sh], i) => { colW[i % cols] = Math.max(colW[i % cols], sw); rowH[(i / cols) | 0] = Math.max(rowH[(i / cols) | 0], sh); });
  const show = gr.show > 0 ? Math.min(gr.show, rows) : rows, top = Math.max(0, Math.min(gr.top, rows - show));
  const gap = gr.gap / ONE, pad = gr.pad / ONE, sum = (a: number[]): number => a.reduce((s, x) => s + x, 0);
  const cw = sum(colW) + gap * (cols - 1), chh = sum(rowH.slice(top, top + show)) + gap * Math.max(show - 1, 0);
  const box: Vals | undefined = w.get(g, 'box'), W = Math.max(cw + 2 * pad, (box?.w ?? 0) / ONE), H = Math.max(chh + 2 * pad, (box?.h ?? 0) / ONE);
  const at = list.map((_, i) => {
    const c = i % cols, r = (i / cols) | 0;
    if (r < top || r >= top + show) return [];
    return [(W - cw) / 2 + sum(colW.slice(0, c)) + gap * c, (H - chh) / 2 + sum(rowH.slice(top, r)) + gap * (r - top), colW[c], rowH[r]];
  });
  return { size: [W, H], at, cols, rows, top };
}

/** An entity's size in a grid, in units: a grid's own, its box, or its label measured. */
export function sizeOf(w: World, id: number, depth = 0): number[] {
  if (w.has(id, 'grid')) return cells(w, id, depth).size;
  const b: Vals | undefined = w.get(id, 'box');
  if (b) return [b.w / ONE, b.h / ONE];
  if (!w.has(id, 'label')) return [0, 0];
  const lines = linesOf(w, id), k = big(w, id);
  return [Math.max(...lines.map((l) => l.length)) * CW * k + 0.4, lines.length * LH * k + 0.2];
}

/**
 * Every grid that is not a cell, and every cell under it, by id: a grid [0, 0, w, h, 0, its id];
 * a cell [x, y, w, h, depth, the outer grid] in units from that grid's top-left, or [] out of sight.
 */
export function layout(w: World): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const put = (g: number, x: number, y: number, depth: number, root: number, seen: boolean): void => {
    const c = cells(w, g, depth);
    kids(w, g).forEach((id, i) => {
      if (out.has(id)) return;
      const a = c.at[i], show = seen && a.length > 0;
      out.set(id, show ? [x + a[0], y + a[1], a[2], a[3], depth + 1, root] : []);
      // A grid in a cell is centred in it.
      const [gw, gh] = w.has(id, 'grid') ? sizeOf(w, id, depth + 1) : [];
      if (gw !== undefined && depth < 8) put(id, show ? x + a[0] + (a[2] - gw) / 2 : 0, show ? y + a[1] + (a[3] - gh) / 2 : 0, depth + 1, root, show);
    });
  };
  for (const g of w.query('grid')) if (gridOf(w, g) === undefined) {
    const [gw, gh] = cells(w, g).size;
    out.set(g, [0, 0, gw, gh, 0, g]);
    put(g, 0, 0, 0, g, true);
  }
  /*widgets*/ext.hide?.(w, out);/*/widgets*/
  return out;
}

const CONTROLS = ['button', 'slider', 'field'/*widgets*/, 'tabs', 'list'/*/widgets*/];
const control = (w: World, id: number): boolean => CONTROLS.some((c) => w.has(id, c));
const controls = (w: World): number[] => [...new Set(CONTROLS.flatMap((c) => w.query(c)))]/*widgets*/.filter((id) => !ext.hid?.(w, id))/*/widgets*/.sort((a, b) => a - b);

/**
 * Where the focus goes from `f` on `key`: tab to the next control in scene order (with shift held, the one
 * before), round; in a grid an arrow to the next control that way in the same row or column, and up or down
 * past its edge to the control before or after the grid in scene order; elsewhere up and left to the
 * control before, down and right to the one after.
 */
export function next(w: World, f: number, key: string): number | undefined {
  const all = controls(w);
  if (key === 'tab') {
    const i = all.indexOf(f), d = w.pressed.has('shift') ? -1 : 1;
    return all[(i + d + all.length) % all.length];
  }
  const d = key === 'left' || key === 'up' ? -1 : key === 'right' || key === 'down' ? 1 : 0, flat = key === 'left' || key === 'right';
  if (!d) return undefined;
  const g = gridOf(w, f);
  if (g !== undefined) {
    const list = kids(w, g), c = cells(w, g), i = list.indexOf(f), by = flat ? 1 : c.cols;
    for (let j = i + d * by; j >= 0 && j < list.length && (!flat || ((j / c.cols) | 0) === ((i / c.cols) | 0)); j += d * by) if (control(w, list[j])) return list[j];
    if (flat) return undefined;
    const out = all.filter((id) => gridOf(w, id) !== g);
    return d < 0 ? out.filter((id) => id < f).pop() : out.find((id) => id > f);
  }
  return all[all.indexOf(f) + d];
}

/** Give `to` the focus; a grid that shows some of its rows scrolls to it. */
function move(w: World, from: number | undefined, to: number): number {
  if (from !== undefined) w.drop(from, 'focus');
  w.add(to, 'focus', {});
  const g = gridOf(w, to);
  const gr: Vals | undefined = g === undefined ? undefined : w.get(g, 'grid');
  if (gr && gr.show > 0) {
    const r = (kids(w, g!).indexOf(to) / Math.max(1, Math.min(gr.cols, kids(w, g!).length))) | 0;
    if (r < gr.top) gr.top = r;
    else if (r >= gr.top + gr.show) gr.top = r - gr.show + 1;
  }
  return to;
}

/** Set a slider's n: kept between min and max, on a step of `by`; a change emits its event. */
function slide(w: World, id: number, x: number): void {
  const s: Vals = w.get(id, 'slider')!, lo = Math.min(s.min, s.max), hi = Math.max(s.min, s.max);
  if (s.by > 0) x = s.min + Math.round((x - s.min) / s.by) * s.by;
  x = Math.max(lo, Math.min(hi, x));
  if (x === s.n) return;
  s.n = x;
  if (s.event) w.events.push({ tick: w.tick, name: s.event, a: w.names[id]!, b: '' });
}

/** What `NAME=VALUE` sets: a slider's n, a field's text, the first row a grid shows. */
function set(w: World, id: number, v: string): void {
  const f: Vals | undefined = w.get(id, 'field'), gr: Vals | undefined = w.get(id, 'grid');
  if (w.has(id, 'slider') && Number.isFinite(Number(v))) slide(w, id, Math.round(Number(v) * ONE));
  /*caret*/const was = f?.text as string;/*/caret*/
  if (f) f.text = v.replace(/\s|#/g, '_').slice(0, Math.max(0, f.max));
  /*caret*/if (f) caret(f, was);/*/caret*/
  if (gr && /^\d+$/.test(v)) { const c = cells(w, id); gr.top = Math.min(+v, Math.max(0, c.rows - (gr.show || c.rows))); }
}

/**
 * The step's part (sim.ts, before buttons answer): what was set by input, taps that take the focus, and
 * the keys that move it or press the control that has it. A press of a button is a tap of it.
 */
ui.step = (w: World, fresh: string[]): void => {
  let f: number | undefined = w.query('focus')[0];
  for (let i = 0, n = fresh.length; i < n; i++) {
    let k = fresh[i];
    // Each player has a focus of their own among what is for them, and player 1 also the one everyone shares.
    /*net*/
    const by = /^([1-9]\d?):(.*)$/.exec(k), at = k.startsWith('tap:') ? w.ids.get(/^tap:([\w-]+)/.exec(k)?.[1] ?? '') : undefined;
    const has = (p: number): number | undefined => w.query('focus').find((id) => whose(w, id) === p);
    if (by) k = by[2];
    f = by ? has(+by[1]) : at === undefined ? has(1) ?? has(0) : has(whose(w, at));
    /*/net*/
    if (k.startsWith('tap:')) {
      const eq = k.indexOf('=')/*edit*/, to = /^tap:([\w-]+)([@^])(\d+)(?:-(\d+))?$/.exec(k)/*/edit*/, id = w.ids.get(/*edit*/to ? to[1] : /*/edit*/eq < 0 ? k.slice(4) : k.slice(4, eq));
      if (id === undefined) continue;
      if (eq > 0) set(w, id, k.slice(eq + 1));
      /*edit*/if (to) place(w, id, to);/*rows*/
      if (to || eq > 0) sight(w, id, to?.[2] === '^');
      if (to?.[2] === '^') continue;/*/rows*//*/edit*/
      /*widgets*/ext.set?.(w, id, eq < 0 ? '' : k.slice(eq + 1));/*/widgets*/
      if ((f !== undefined || w.has(id, 'field')) && control(w, id) && id !== f) f = move(w, f, id);
      continue;
    }
    if (f === undefined || !w.ids.has(w.names[f] ?? '')) continue;
    /*widgets*/if (ext.key?.(w, f, k)) continue;/*/widgets*/
    const s: Vals | undefined = w.get(f, 'slider'), fd: Vals | undefined = w.get(f, 'field'), side = k === 'left' ? -1 : k === 'right' ? 1 : 0;
    if (s && side) slide(w, f, s.n + side * (s.by > 0 ? s.by : Math.round((s.max - s.min) / 10)));
    else if (fd && side) {
      /*caret*/const n = (fd.text as string).length, [a, b, c] = span(fd, n), sh = w.pressed.has('shift');
      if (!sh && a < b) fd.at = side < 0 ? a : b;
      else {
        if (sh && fd.sel < 0) fd.sel = c;
        fd.at = Math.max(0, Math.min(n, c + side));
      }
      if (!sh) fd.sel = -1;/*/caret*/
      /*rows*/sight(w, f, false);/*/rows*/
    }
    else if (k === 'enter' || k === 'a') {
      if (w.has(f, 'button')) fresh.push(`tap:${w.names[f]}`);
      else if (fd?.event && k === 'enter'/*rows*/ && !(fd.lines > 1)/*/rows*/) w.events.push({ tick: w.tick, name: fd.event, a: w.names[f]!, b: '' });
    } else {
      const to = next(w, f, k);
      if (to !== undefined && to !== f) f = move(w, f, to);
    }
  }
};

/*net*/
// What a player of a network game may tap or set, and what is out of sight now (a page not shown, a row scrolled away), which nobody can press.
ui.takes = (w: World, id: number): boolean => control(w, id) || ['grid', 'rich'].some((c) => w.has(id, c));
ui.gone = (w: World, id: number): boolean => layout(w).get(id)?.length === 0/*widgets*/ || !!ext.hid?.(w, id)/*/widgets*/;
/*/net*/
/** What a slider's label shows at %: its n. */
ui.shown = (w: World, id: number): string | undefined => (w.has(id, 'slider') ? fmtFx(w.get(id, 'slider')!.n as number) : /*widgets*/ext.shown?.(w, id) ?? /*/widgets*/undefined);

/*caret*/
/** A field's selection from a to b (the same with none) and its caret c, in characters of a text n long. */
export const span = (fd: Vals, n: number): number[] => {
  const c = fd.at < 0 || fd.at > n ? n : fd.at, s = fd.sel < 0 || fd.sel > n ? c : fd.sel;
  return [Math.min(c, s), Math.max(c, s), c];
};

/**
 * Where the caret is once a field's text was set from `was`: after what was typed in place of the selection,
 * where a backspace or delete took a character, or at the end when the text is not one such change of it.
 */
function caret(fd: Vals, was: string): void {
  const now = fd.text as string, n = was.length, [a, b] = span(fd, n), tail = n - b;
  fd.at = now.startsWith(was.slice(0, a)) && now.endsWith(was.slice(b)) && now.length >= a + tail ? now.length - tail
    : a === b && a > 0 && now === was.slice(0, a - 1) + was.slice(a) ? a - 1
    : a === b && now === was.slice(0, a) + was.slice(a + 1) ? a : -1;
  fd.sel = -1;
}/*/caret*/

// ---- In the player: drawing and the pointer (web/player.ts calls these where it is marked `ui`). ----

type Rect = (id: number) => number[];
type Press = (key: string, down: boolean) => void;
/** Where the pointer is on the 2D canvas, whether it is down, and what a drag holds. */
export const pointer = { x: -1, y: -1, down: false, drag: -1, from: 0, top: 0, typed: [-9, '', 0] as [number, string, number]/*net*/,
  /** In a network game: whether this page's player has a control, how many ticks what is typed takes to be state, and the field last tapped. */
  sees: (_: number): boolean => true, lag: 0, on: -1/*/net*/ };
/** Whether the text last typed is not yet the field's. */
const fresher = (w: World): boolean => w.tick - pointer.typed[0] <= /*net*/pointer.lag + /*/net*/0 && w.tick >= pointer.typed[0];
/** The field typed into: in a network game never another player's, whose focus is in this page's world too. */
const typing = (w: World): number | undefined => w.query('focus', 'field')/*net*/.filter(pointer.sees).sort((a, b) => +(b === pointer.on) - +(a === pointer.on))/*/net*/[0];
const inside = (r: number[], x: number, y: number): boolean => r[2] > 0 && x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];

/** The fill of a control's box while it is hovered (`s` 1) or held (2, the player's part `hover` says which), when its theme names one. */
export function tint(g: CanvasRenderingContext2D, w: World, id: number, s: number): void {
  const lk: Vals | undefined = w.get(id, 'theme'), c = lk && (s > 1 ? lk.press : s ? lk.hover : '');
  // A slider or a field with no colour of its own is drawn as a button is.
  if ((w.has(id, 'slider') || w.has(id, 'field')) && (w.get(id, 'sprite')?.color ?? 'white') === 'white') g.fillStyle = '#3a404b';
  if (c) g.fillStyle = c;
}

/** Font files asked for, by file: loaded once into the page's fonts, named after their file. */
const faces = new Map<string, boolean>();
/** The start of a CSS font list with the entity's own file in it, once that is there ('' until then, and without one). */
export const face = (w: World, id: number): string => {
  const file = w.get(id, 'font')?.file as string;
  if (file && !faces.has(file)) {
    faces.set(file, false);
    new FontFace(file, `url(${new URL(file, new URL('game/', location.href))})`).load().then((f) => { document.fonts.add(f); faces.set(file, true); }, () => {});
  }
  return faces.get(file) ? `"${file}", ` : '';
};
const font = (g: CanvasRenderingContext2D, w: World, id: number, u: number): number => {
  const px = Math.max(11, u * 0.42 * big(w, id));
  g.font = `600 ${px}px ${g.canvas ? face(w, id) : ''}ui-monospace, Consolas, monospace`;
  return px;
};

/** A meter's bar over its box: drawn before its label, if it has one. */
function meter(g: CanvasRenderingContext2D, w: World, id: number, r: number[]): void {
  const m: Vals | undefined = w.get(id, 'meter'), t: Vals | undefined = w.get(id, 'tally');
  if (!m || !t || !w.has(id, 'box')) return;
  g.fillStyle = m.color;
  g.fillRect(r[0], r[1], (r[2] * Math.max(0, Math.min(m.max, t.n))) / Math.max(1, m.max), r[3]);
}

/** A label the part draws itself: wrapped, in a cell, with a font, or a field's. True when it did. */
export function label(g: CanvasRenderingContext2D, w: World, id: number, r: number[], cell: boolean): boolean {
  const fd: Vals | undefined = w.get(id, 'field');
  meter(g, w, id, r);
  if (fd?.text) return true;
  if (!cell && !w.has(id, 'wrap') && !w.has(id, 'font') && !fd) return false;
  const l: Vals = w.get(id, 'label')!, [x, y, rw, rh, u] = r, px = font(g, w, id, u), lines = linesOf(w, id), lh = (px * LH) / 0.42;
  g.fillStyle = l.color === 'white' ? '#d7dbe2' : l.color;
  if (fd) g.globalAlpha = 0.5;
  // Inside its box or cell, centred; with no box, pinned, against its place; in the world, above it.
  const boxed = cell || w.has(id, 'box'), where = boxed ? '' : (w.get(id, 'pin')?.where as string) ?? '-';
  g.textAlign = fd || where.includes('left') ? 'left' : where.includes('right') ? 'right' : 'center';
  g.textBaseline = 'middle';
  const all = (lines.length - 1) * lh, y0 = boxed ? y + rh / 2 - all / 2 : where === '-' ? y - 3 - all - lh / 2 : where.includes('top') ? y + lh / 2 : where.includes('bottom') ? y - all - lh / 2 : y - all / 2;
  lines.forEach((s, i) => g.fillText(s, fd ? x + u * 0.2 : x + rw / 2, y0 + i * lh));
  g.globalAlpha = 1;
  return true;
}

/** What is drawn over the rest: the focus, a slider's place, a field's text, a grid's scroll bar. */
export function over(g: CanvasRenderingContext2D, w: World, rect: Rect): void {
  for (const id of controls(w)) {
    const r = rect(id), [x, y, rw, rh, u] = r, lk: Vals | undefined = w.get(id, 'theme');
    if (!(rw > 0) || !w.has(id, 'box')) continue;
    const sl: Vals | undefined = w.get(id, 'slider'), fd: Vals | undefined = w.get(id, 'field');
    if (sl) {
      const k = sl.max === sl.min ? 0 : (sl.n - sl.min) / (sl.max - sl.min), bar = Math.max(3, rh * 0.18);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x, y + rh - bar, rw, bar);
      g.fillStyle = '#f0c040';
      g.fillRect(x, y + rh - bar, rw * k, bar);
      g.fillRect(x + rw * k - bar / 2, y + rh - bar * 2.2, bar, bar * 2.2);
    }
    if (fd?.text || (fd && w.has(id, 'focus'))) {
      font(g, w, id, u);
      g.fillStyle = '#d7dbe2';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      const t = (fd.text as string).replace(/_/g, ' ');
      let bar = w.has(id, 'focus') ? '|' : '';
      /*rows*/if (fd.lines > 1) many(g, w, id, fd, t, bar, r);
      else {/*/rows*/
      /*caret*/if (bar) {
        // The selection behind the text, the caret a line where it is.
        const [a, b, c] = span(fd, t.length), at = (i: number): number => x + u * 0.2 + g.measureText(t.slice(0, i)).width;
        g.fillStyle = '#3d6fb0';
        g.fillRect(at(a), y + rh * 0.2, at(b) - at(a), rh * 0.6);
        g.fillStyle = '#d7dbe2';
        g.fillRect(at(c), y + rh * 0.2, 2, rh * 0.6);
        bar = '';
      }/*/caret*/
      g.fillText(t + bar, x + u * 0.2, y + rh / 2);
      /*rows*/}/*/rows*/
    }
    if (w.has(id, 'focus')) {
      g.lineWidth = 2;
      g.strokeStyle = lk?.focus || '#f0c040';
      g.strokeRect(x - 3, y - 3, rw + 6, rh + 6);
    }
  }
  for (const id of w.query('meter', 'tally', 'box')) if (!w.has(id, 'label')) meter(g, w, id, rect(id));
  for (const id of w.query('grid')) {
    const gr: Vals = w.get(id, 'grid')!, r = rect(id), c = cells(w, id);
    if (!(gr.show > 0) || c.rows <= gr.show || !(r[2] > 0)) continue;
    const bw = Math.max(3, r[4] * 0.1), h = r[3] - 4;
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(r[0] + r[2] - bw - 2, r[1] + 2, bw, h);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(r[0] + r[2] - bw - 2, r[1] + 2 + (h * c.top) / c.rows, bw, (h * gr.show) / c.rows);
  }
}

/** A slider's value where the pointer is along it. */
const along = (w: World, id: number, r: number[], x: number): string => {
  const s: Vals = w.get(id, 'slider')!, k = Math.max(0, Math.min(1, (x - r[0]) / r[2]));
  return ((s.min + (s.max - s.min) * k) / ONE).toFixed(4).replace(/\.?0+$/, '');
};

/**
 * The pointer on the canvas and the keys typed into a field, made input: a press on a slider or a drag
 * along it sets its n, a press on a field takes the focus, the wheel or a drag over a grid that shows some
 * of its rows scrolls it. Each is recorded as `TICK NAME=VALUE tap` (or `TICK NAME tap`).
 */
export function hook(canvas: HTMLCanvasElement, world: () => World, rect: Rect, press: Press, wake: () => void): void {
  const set = (id: number, v: string): void => { wake(); press(`tap:${world().names[id]}=${v}`, true); };
  const scroll = (id: number, top: number): void => {
    const w = world(), gr: Vals = w.get(id, 'grid')!, c = cells(w, id), t = Math.max(0, Math.min(c.rows - gr.show, top));
    if (t !== c.top) set(id, `${t}`);
  };
  const scrolled = (x: number, y: number): number | undefined => world().query('grid').filter((id) => world().get(id, 'grid')!.show > 0 && inside(rect(id), x, y)).pop();
  canvas.addEventListener('pointerdown', (e) => {
    const w = world();
    Object.assign(pointer, { x: e.offsetX, y: e.offsetY, down: true, drag: -1 });
    for (const id of w.query('slider')) if (inside(rect(id), e.offsetX, e.offsetY)) { pointer.drag = id; set(id, along(w, id, rect(id), e.offsetX)); return; }
    for (const id of w.query('field')) if (inside(rect(id), e.offsetX, e.offsetY)) { /*net*/if (pointer.on !== id) pointer.typed[0] = -9; pointer.on = id;/*/net*/ wake(); press(`tap:${w.names[id]}`/*edit*/ + hit(canvas.getContext('2d')!, w, id, rect(id), e.offsetX, e.offsetY)/*/edit*/, true); return; }
    const g = scrolled(e.offsetX, e.offsetY);
    if (g !== undefined && !controls(w).some((id) => inside(rect(id), e.offsetX, e.offsetY))) Object.assign(pointer, { drag: g, from: e.offsetY, top: cells(w, g).top });
  });
  canvas.addEventListener('pointermove', (e) => {
    const w = world(), id = pointer.drag;
    pointer.x = e.offsetX;
    pointer.y = e.offsetY;
    if (!pointer.down || id < 0 || w.names[id] == null) return;
    /*edit*/if (w.has(id, 'field')) { wake(); return dragged(canvas.getContext('2d')!, w, id, rect(id), e.offsetX, e.offsetY, press); }/*/edit*/
    if (w.has(id, 'slider')) {
      const v = along(w, id, rect(id), e.offsetX);
      if (Math.round(Number(v) * ONE) !== w.get(id, 'slider')!.n) set(id, v);
    } else if (w.has(id, 'grid')) {
      const rowPx = rect(id)[3] / Math.max(1, w.get(id, 'grid')!.show) || 1;
      scroll(id, pointer.top - Math.round((e.offsetY - pointer.from) / rowPx));
    }
  });
  addEventListener('pointerup', () => { pointer.down = false; pointer.drag = -1; });
  canvas.addEventListener('pointerleave', () => { pointer.x = pointer.y = -1; });
  canvas.addEventListener('wheel', (e) => {
    const g = scrolled(e.offsetX, e.offsetY);
    /*rows*/const f = world().query('field').find((id) => world().get(id, 'field')!.lines > 1 && inside(rect(id), e.offsetX, e.offsetY));
    if (f !== undefined) { e.preventDefault(); wake(); return roll(world(), f, world().get(f, 'field')!.top + Math.sign(e.deltaY), press); }/*/rows*/
    if (g === undefined) return;
    e.preventDefault();
    scroll(g, cells(world(), g).top + Math.sign(e.deltaY));
  }, { passive: false });
  /*edit*/
  // Copy, cut and paste in a field with edit: the page's clipboard. A cut is a Delete of the selection, a paste is typed a
  // character at a time: recorded as typing is, so a replay needs no clipboard.
  for (const k of ['copy', 'cut', 'paste']) document.addEventListener(k, (e) => {
    const w = world(), f = typing(w)!, fd: Vals | undefined = w.get(f, 'field'), p = (e as ClipboardEvent).clipboardData!;
    if (!ed(fd) || /INPUT|TEXTAREA/.test((e.target as Element).tagName)) return;
    e.preventDefault();
    wake();
    const [t, a, b] = now(w, fd!), many = fd!.lines > 1;
    if (k > 'p') for (const c of p.getData('text').replace(/\r?\n/g, many ? '|' : ' ').replace(/\s/g, ' ')) key(w, c, press);
    else if (a < b) {
      p.setData('text/plain', t.slice(a, b).replace(/_/g, ' ').replace(/\|/g, many ? '\n' : '|'));
      if (k > 'cp') key(w, 'Delete', press);
    }
  });/*/edit*/
}

/**
 * A key typed while a field has the focus goes into its text at its caret (Backspace takes one off, Delete the one after), recorded as
 * `TICK NAME=TEXT tap`; true when it did, so it is not also pressed as a key. Enter, tab and the arrows are keys.
 */
export function type(w: World, e: KeyboardEvent, press: Press): boolean {
  const f = typing(w);
  /*edit*/if (f !== undefined && keyed(w, f, e, press)) return true;/*/edit*/
  if (f === undefined || e.ctrlKey || e.metaKey || e.altKey || !(e.key.length === 1 || e.key === 'Backspace'/*caret*/ || e.key === 'Delete'/*/caret*/)) return false;
  e.preventDefault();
  const fd: Vals = w.get(f, 'field')!, again = fresher(w), was = again ? pointer.typed[1] : (fd.text as string), key = e.key === ' ' || e.key === '#' ? '_' : e.key;
  let text = (e.key === 'Backspace' ? was.slice(0, -1) : was + key).slice(0, Math.max(0, fd.max)), c = 0;
  /*caret*/
  // At the caret, in place of the selection; a backspace takes the character before it, a delete the one after.
  let [a, b] = again ? [pointer.typed[2], pointer.typed[2]] : span(fd, was.length);
  if (a === b && e.key === 'Backspace') a = Math.max(0, a - 1);
  if (a === b && e.key === 'Delete') b = Math.min(was.length, b + 1);
  const put = key.length > 1 ? '' : key;
  text = was.slice(0, a) + put + was.slice(b);
  if (text.length > fd.max) return true;
  c = a + put.length;/*/caret*/
  pointer.typed = [w.tick, text, c];
  if (text !== was) press(`tap:${w.names[f]}=${text}`, true);
  return true;
}

/*edit*/
/**
 * `NAME@N`, a field with edit: its caret to character N (a click, Home, End, up or down in the player); with shift held it selects from where it was.
 * `NAME@A-N` selects from A with the caret at N (a drag), `NAME^N` scrolls a field of lines to show row N first (the wheel, a drag of its bar).
 */
function place(w: World, id: number, [, , k, n, m]: string[]): void {
  const fd: Vals | undefined = w.get(id, 'field'), len = (fd?.text as string)?.length;
  if (!fd) return;
  /*rows*/if (k === '^') { fd.top = +n; return; }/*/rows*/
  fd.sel = m ? Math.min(+n, len) : w.pressed.has('shift') ? (fd.sel < 0 ? span(fd, len)[2] : fd.sel) : -1;
  fd.at = Math.min(+(m ?? n), len);
  if (fd.sel === fd.at) fd.sel = -1;
}

/**
 * A field's rows as drawn: [start, end] each in its text, | ending a line (lines > 1); with wrap a line longer than its box
 * holds (in characters CW wide) breaks after its last space that fits, or where it fills the row (Godot's TextEdit wrap).
 */
export function rows(w: World, id: number, fd: Vals, t: string): number[][] {
  const out: number[][] = []/*rows*/, b: Vals | undefined = w.get(id, 'box'), cols = fd.wrap && b ? Math.max(1, Math.floor((b.w / ONE - 0.4) / CW / big(w, id))) : Infinity/*/rows*/;
  for (let s = 0, e = 0; s <= t.length; s = e + 1) {
    e = fd.lines > 1 ? t.indexOf('|', s) : -1;
    if (e < 0) e = t.length;
    /*rows*/while (e - s > cols) {
      const sp = Math.max(t.lastIndexOf('_', s + cols - 1), t.lastIndexOf(' ', s + cols - 1)), k = sp >= s ? sp + 1 : s + cols;
      out.push([s, k]);
      s = k;
    }/*/rows*/
    out.push([s, e]);
  }
  return out;
}

/** The row caret c is on: the last that starts at or before it (a caret where a row wraps is at the start of the next). */
export const rowOf = (r: number[][], c: number): number => r.findLastIndex((q) => q[0] <= c);

/** The last place for a caret on row i: its end, or before it where the row wraps on to the next. */
const last = (r: number[][], i: number): number => (r[i + 1]?.[0] === r[i][1] ? r[i][1] - 1 : r[i][1]);

/*rows*//**
 * Once the text or the caret of a field of lines changed, its first row shown (`top`) keeps the caret's row in sight; after a
 * scroll (`scrolled`) it is only kept within its rows (Godot's scroll_vertical: the caret may be out of sight).
 */
function sight(w: World, id: number, scrolled: boolean): void {
  const fd: Vals | undefined = w.get(id, 'field');
  if (!(fd?.lines > 1)) return;
  const t = fd.text as string, r = rows(w, id, fd, t), i = rowOf(r, span(fd, t.length)[2]);
  if (!scrolled) fd.top = Math.min(i, Math.max(fd.top, i - fd.lines + 1));
  fd.top = Math.max(0, Math.min(fd.top, r.length - fd.lines));
}/*/rows*/

/** Whether a field has edit (lines > 1 has it too). */
const ed = (fd?: Vals): boolean => fd?.edit || fd?.lines > 1;

/** A field's text, its selection a to b and its caret, as typed so far this tick (the step has not yet seen it). */
const now = (w: World, fd: Vals): [string, number, number, number] => {
  const p = pointer.typed, c = p[2];
  return (fresher(w) ? [p[1], c, c, c] : [fd.text, ...span(fd, (fd.text as string).length)]) as never;
};

/** A key typed as if pressed: a character, or Delete. */
const key = (w: World, k: string, press: Press): boolean => type(w, { key: k, preventDefault() {} } as KeyboardEvent, press);

/** The caret to n, recorded as `NAME@N tap` (the step selects with shift held); `NAME@A-N` with a, selected from a. */
function to(w: World, f: number, press: Press, t: string, n: number, a = -1): string {
  pointer.typed = [w.tick, t, n];
  press(`tap:${w.names[f]}@${a < 0 ? '' : `${a}-`}${n}`, true);
  return '';
}

/**
 * The keys of a field with edit that the player makes input: Home and End to the start and end of the caret's row;
 * with lines > 1 up and down to the row before or after (past the first or last, the focus moves) and enter a new
 * line (|, typed). Ctrl or Cmd with C, X or V are the page's copy, cut and paste (`hook`). True when it took the key.
 */
function keyed(w: World, f: number, e: KeyboardEvent, press: Press): boolean {
  const fd: Vals = w.get(f, 'field')!, [t, , , c] = now(w, fd), r = rows(w, f, fd, t), i = rowOf(r, c), k = e.key;
  if (!ed(fd) || e.altKey) return false;
  if (e.ctrlKey || e.metaKey) return /^[cxv]$/i.test(k);
  /*rows*/const j = fd.lines < 2 ? -1 : k === 'ArrowUp' ? i - 1 : k === 'ArrowDown' ? i + 1 : -1;
  if (fd.lines > 1 && k === 'Enter') return key(w, '|', press);/*/rows*/
  if (k === 'Home' || k === 'End') to(w, f, press, t, k < 'F' ? last(r, i) : r[i][0]);
  /*rows*/else if (r[j]) to(w, f, press, t, Math.min(r[j][0] + c - r[i][0], last(r, j)));/*/rows*/
  else return false;
  e.preventDefault();
  return true;
}

/** A field's rows as drawn in its box r from its top: [where it starts in the text, its text, the y of its middle, the line height, its last caret place] each. */
const shown = (g: CanvasRenderingContext2D, w: World, id: number, fd: Vals, t: string, [, y, , rh, u]: number[]): [number, string, number, number, number][] => {
  const n = Math.max(1, fd.lines), lh = (font(g, w, id, u) * LH) / 0.42, top = /*rows*/n > 1 ? fd.top : /*/rows*/0, r = rows(w, id, fd, t);
  return r.slice(top, top + n).map(([s, e], l) => [s, t.slice(s, e), y + rh / 2 + (l - (n - 1) / 2) * lh, lh, last(r, top + l)]);
};

/** Where a pointer at px, py in a field's box r puts its caret: on the nearest row shown, between the nearest two characters. */
function spot(g: CanvasRenderingContext2D, w: World, id: number, r: number[], px: number, py: number): number {
  const fd: Vals = w.get(id, 'field')!, d = (q: number): number => Math.abs(q - py);
  const [s, row, , , m] = shown(g, w, id, fd, now(w, fd)[0], r).reduce((p, q) => (d(q[2]) < d(p[2]) ? q : p));
  let n = 0;
  for (let i = 0, x = Infinity; i <= m - s; i++) {
    const dx = Math.abs(r[0] + r[4] * 0.2 + g.measureText(row.slice(0, i)).width - px);
    if (dx < x) { x = dx; n = i; }
  }
  return s + n;
}

/** Where a click in a field's box puts its caret: `@N`, or nothing when that is where it is and nothing is selected; a drag from there selects. */
function hit(g: CanvasRenderingContext2D, w: World, id: number, r: number[], px: number, py: number): string {
  const fd: Vals = w.get(id, 'field')!, [t, a, b, c] = now(w, fd);
  if (!ed(fd)) return '';
  const n = spot(g, w, id, r, px, py);
  Object.assign(pointer, { drag: id, from: n, top: fd.top });
  // On its scroll bar, a drag scrolls (Godot's VScrollBar).
  /*rows*/if ((bar = fd.lines > 1 && rows(w, id, fd, t).length > fd.lines && px > r[0] + r[2] - Math.max(3, r[4] * 0.1) - 4)) { pointer.from = py; return ''; }/*/rows*/
  return a === b && n === c ? '' : to(w, id, () => {}, t, n) + `@${n}`;
}

/*rows*//** Whether the drag in a field is of its scroll bar. */
let bar = false;

/** A field of lines scrolled to show row n first, recorded as `NAME^N` (the wheel, a drag of its bar or of a selection past its box). */
function roll(w: World, id: number, n: number, press: Press): void {
  const fd: Vals = w.get(id, 'field')!, top = Math.max(0, Math.min(n, rows(w, id, fd, now(w, fd)[0]).length - fd.lines));
  if (fd.lines > 1 && top !== fd.top) press(`tap:${w.names[id]}^${top}`, true);
}/*/rows*/

/** The pointer moved while held in a field with edit: its bar scrolls it; past the top or bottom of its box it scrolls a row; the rest selects from where it went down. */
function dragged(g: CanvasRenderingContext2D, w: World, id: number, r: number[], px: number, py: number, press: Press): void {
  const fd: Vals = w.get(id, 'field')!, [t, , , c] = now(w, fd);
  /*rows*/if (bar) return roll(w, id, pointer.top + Math.round(((py - pointer.from) / r[3]) * rows(w, id, fd, t).length), press);
  if (py < r[1] || py > r[1] + r[3]) roll(w, id, fd.top + (py < r[1] ? -1 : 1), press);/*/rows*/
  const n = spot(g, w, id, r, px, py);
  if (n !== c) to(w, id, press, t, n, pointer.from);
}

/*rows*//** A field of lines, drawn: the selection behind its rows, the caret a line where it is, a scroll bar when it has more rows than it shows. */
function many(g: CanvasRenderingContext2D, w: World, id: number, fd: Vals, t: string, bar: string, r: number[]): void {
  const [a, b, c] = span(fd, t.length), x = r[0] + r[4] * 0.2, all = rows(w, id, fd, t).length;
  for (const [s, row, ly, lh, m] of shown(g, w, id, fd, t, r)) {
    const at = (i: number): number => x + g.measureText(row.slice(0, Math.max(0, Math.min(i, s + row.length) - s))).width;
    if (bar) {
      g.fillStyle = '#3d6fb0';
      g.fillRect(at(a), ly - lh / 2, at(b) - at(a), lh);
      g.fillStyle = '#d7dbe2';
      if (c >= s && c <= m) g.fillRect(at(c), ly - lh / 2, 2, lh);
    }
    g.fillText(row, x, ly);
  }
  if (all > fd.lines) {
    const bw = Math.max(3, r[4] * 0.1), h = r[3] - 4;
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(r[0] + r[2] - bw - 2, r[1] + 2, bw, h);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(r[0] + r[2] - bw - 2, r[1] + 2 + (h * fd.top) / all, bw, (h * fd.lines) / all);
  }
}/*/rows*//*/edit*/
