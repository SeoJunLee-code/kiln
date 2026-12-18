// Tabs and their pages, lists (a pop-up, a tree), tweens, nine-slice images and rich text: the part `widgets`, which
// brings the part `ui` (src/build.ts). Only a game that names one of these carries this module.
//
// As in src/ui.ts, what changes the game is state and input: a tab shown, an item picked, a tree's branches shut, a
// pop-up open and a tween's place are components, set by input lines (`TICK NAME=VALUE tap`, what a click records)
// and by the step, so a replay ends on the same hash. A tween eases in whole numbers (fx), alike on every machine.
// Drawing reads the world, never writes it.
import { ONE/*chain*/, fmtFx, parseFx/*/chain*/ } from './fx.ts';
/*chain*/import { checks } from './scene.ts';/*/chain*/
import { labelText, ui } from './sim.ts';
import { ext, linesOf, plain } from './ui.ts';
import { defineComponent, registry } from './world.ts';
import type { Comp, Field, Vals, World } from './world.ts';

defineComponent('tabs', 'pages (entities with page NAME, in scene order) shown one at a time, their titles on its box; n the one shown. A click, or left right with focus, changes it and emits event (b: the title)',
  [{ name: 'n', type: 'int', def: 0 }, { name: 'event', type: 'str', def: '' }], 'widgets');
defineComponent('page', 'drawn, with what is in it, only while its tabs shows it; title on its tab',
  [{ name: 'tabs', type: 'str' }, { name: 'title', type: 'str', def: '' }], 'widgets');
defineComponent('list', 'items a|b|c in rows over its box (show N from top); n the one picked by a click or up down with focus, emitting event (b: the item). -item: a child (a tree, shut=1,4). pop=1: a pop-up, open=1 while open',
  [{ name: 'items', type: 'str', def: '' }, { name: 'n', type: 'int', def: 0 }, { name: 'event', type: 'str', def: '' }, { name: 'show', type: 'int', def: 0 }, { name: 'top', type: 'int', def: 0 },
    { name: 'pop', type: 'int', def: 0 }, { name: 'open', type: 'int', def: 0 }, { name: 'shut', type: 'str', def: '' }], 'widgets');
defineComponent('tween', 'eases what (pos.x) to `to` over time seconds after wait. ease in out inout linear, curve quad cubic back. on=EVENT: starts on it. loop N: back again (-1: always). Ends emitting event. t: ticks (-1: not begun)'/*chain*/ + '. More tween lines: each after the one before (with=1: along with it), loop runs them all again'/*/chain*/,
  [{ name: 'what', type: 'str' }, { name: 'to', type: 'fx', def: 0 }, { name: 'time', type: 'fx', def: ONE }, { name: 'ease', type: 'str', def: 'inout' }, { name: 'curve', type: 'str', def: 'quad' },
    { name: 'wait', type: 'fx', def: 0 }, { name: 'on', type: 'str', def: '' }, { name: 'loop', type: 'int', def: 0 }, { name: 'event', type: 'str', def: '' }, { name: 't', type: 'int', def: -1 }, { name: 'from', type: 'fx', def: 0 }/*chain*/,
    { name: 'with', type: 'int', def: 0 }, { name: 'more', type: 'str', def: '', hide: true }/*/chain*/], 'widgets');
defineComponent('slice', 'its sprite image in nine: corners l t r b pixels of the image (-1: as l) kept, the rest stretched',
  [{ name: 'l', type: 'int', def: 8 }, { name: 't', type: 'int', def: -1 }, { name: 'r', type: 'int', def: -1 }, { name: 'b', type: 'int', def: -1 }], 'widgets');
defineComponent('rich', 'its label in BBCode: [b] [i] [u] [color=C] [url=NAME]; a click on a link emits event (b: NAME)',
  [{ name: 'event', type: 'str', def: 'link' }], 'widgets');

const emit = (w: World, name: string, id: number, b = ''): void => { if (name) w.events.push({ tick: w.tick, name, a: w.names[id]!, b }); };
const int = (v: string): boolean => /^\d+$/.test(v);

// ---- Tabs ----

/** The pages of a tabs, in scene order. */
export const pages = (w: World, t: number): number[] => w.query('page').filter((id) => w.get(id, 'page')!.tabs === w.names[t]);

/** Hidden: on a page its tabs does not show, or in a grid that is. */
export function hid(w: World, id: number): boolean {
  for (let d = 0, i: number | undefined = id; d < 9 && i !== undefined; d++) {
    const p: Vals | undefined = w.get(i, 'page'), t = p && w.ids.get(p.tabs);
    if (t !== undefined && w.has(t, 'tabs') && pages(w, t).indexOf(i) !== w.get(t, 'tabs')!.n) return true;
    i = w.ids.get(w.get(i, 'in')?.grid as string);
  }
  return false;
}

/** Show page n of a tabs (kept to its pages); a change emits its event. */
function show(w: World, id: number, n: number): void {
  const t: Vals = w.get(id, 'tabs')!, ps = pages(w, id);
  n = Math.max(0, Math.min(ps.length - 1, n));
  if (n === t.n || n < 0) return;
  t.n = n;
  emit(w, t.event, id, w.get(ps[n], 'page')!.title);
}

// ---- Lists, pop-ups and trees ----

export interface Item { d: number; s: string; i: number }
/** A list's items: how deep each is (its leading dashes), its text and its place. */
export const items = (l: Vals): Item[] => (l.items ? String(l.items).split('|') : []).map((x, i) => {
  const d = /^-*/.exec(x)![0].length;
  return { d, s: x.slice(d).replace(/_/g, ' '), i };
});
const shut = (l: Vals): Set<number> => new Set(String(l.shut).split(',').filter(int).map(Number));
/** Has children: the next item is deeper. */
const branch = (all: Item[], i: number): boolean => (all[i + 1]?.d ?? -1) > (all[i]?.d ?? 0);

/** The rows a list shows: its items, but none under one that is shut. */
export function rows(l: Vals): Item[] {
  const all = items(l), s = shut(l), out: Item[] = [];
  let under = Infinity;
  for (const it of all) {
    if (it.d > under) continue;
    under = Infinity;
    out.push(it);
    if (s.has(it.i) && branch(all, it.i)) under = it.d;
  }
  return out;
}

/** Pick item n (kept to its items); the rows shown scroll to it, and a change emits the event. */
function pick(w: World, id: number, n: number): void {
  const l: Vals = w.get(id, 'list')!, all = items(l), r = rows(l).findIndex((x) => x.i === n);
  if (!all.length) return;
  n = Math.max(0, Math.min(all.length - 1, n));
  if (l.show > 0 && r >= 0) l.top = r < l.top ? r : r >= l.top + l.show ? r - l.show + 1 : l.top;
  if (n === l.n) return;
  l.n = n;
  emit(w, l.event, id, all[n].s);
}

/** Open or shut a branch of a tree. */
function fold(l: Vals, i: number): void {
  const s = shut(l);
  if (!branch(items(l), i)) return;
  if (!s.delete(i)) s.add(i);
  l.shut = [...s].sort((a, b) => a - b).join(',');
}

/** What `NAME=VALUE` sets: a tab, an item (a pop-up shuts), a branch (~N), a list's first row (^N), a link; `NAME` alone opens or shuts a pop-up. */
ext.set = (w: World, id: number, v: string): void => {
  const l: Vals | undefined = w.get(id, 'list'), rc: Vals | undefined = w.get(id, 'rich');
  if (l) {
    if (!v) l.open = l.pop ? 1 - l.open : 0;
    else if (v[0] === '~' && int(v.slice(1))) fold(l, +v.slice(1));
    else if (v[0] === '^' && int(v.slice(1))) l.top = Math.max(0, Math.min(+v.slice(1), rows(l).length - (l.show || 1)));
    else if (int(v)) { pick(w, id, +v); l.open = 0; }
  }
  if (w.has(id, 'tabs') && int(v)) show(w, id, +v);
  if (rc && v) emit(w, rc.event, id, v);
};

/** The keys a tabs or a list with the focus takes: true when it took one, so the focus stays. */
ext.key = (w: World, f: number, k: string): boolean => {
  const l: Vals | undefined = w.get(f, 'list'), side = k === 'left' ? -1 : k === 'right' ? 1 : 0, go = k === 'enter' || k === 'a';
  if (w.has(f, 'tabs')) {
    if (side) show(w, f, w.get(f, 'tabs')!.n + side);
    return side !== 0;
  }
  if (!l) return false;
  if (l.pop && (l.open ? go || k === 'escape' : go)) {
    l.open = 1 - l.open;
    return true;
  }
  if (l.pop && !l.open) return false;
  const vis = rows(l), at = vis.findIndex((x) => x.i === l.n), d = k === 'up' ? -1 : k === 'down' ? 1 : 0;
  if (d) {
    if (!vis[at + d]) return l.pop > 0;
    pick(w, f, vis[at + d].i);
    return true;
  }
  const all = items(l), it = all[l.n];
  if (!side || !it || !all.some((x) => x.d)) return false;
  // A tree: right opens a branch, left shuts it, or from a leaf or a shut branch goes up to the item above it.
  if (branch(all, l.n) && shut(l).has(l.n) === side > 0) fold(l, l.n);
  else if (side < 0 && it.d) pick(w, f, all.slice(0, l.n).findLastIndex((x) => x.d < it.d));
  return true;
};

ext.hid = hid;
/** What a page its tabs does not show hides: itself and what is in it, out of the layout. */
ext.hide = (w: World, out: Map<number, number[]>): void => {
  for (const id of [...out.keys(), ...w.query('page')]) if (hid(w, id)) out.set(id, []);
};
/** What a label shows at %: a list's item, a tabs' title. */
ext.shown = (w: World, id: number): string | undefined => {
  const l: Vals | undefined = w.get(id, 'list'), t: Vals | undefined = w.get(id, 'tabs');
  if (l) return items(l)[l.n]?.s ?? '';
  if (t) { const p = pages(w, id)[t.n]; return p === undefined ? '' : w.get(p, 'page')!.title; }
  return undefined;
};

// ---- Tweens ----

/** A curve at p (0 to ONE), in whole numbers: quad, cubic, back (overshoots below 0 first) or linear. */
const curve = (c: string, p: number): number => {
  const sq = Math.floor((p * p) / ONE);
  return c === 'linear' ? p : c === 'cubic' ? Math.floor((sq * p) / ONE) : c === 'back' ? Math.floor((sq * (Math.floor((177050 * p) / ONE) - 111514)) / ONE) : sq;
};
/** How far along a tween is at p: eased in (slow, then fast), out, in and out, or linear. */
export const ease = (how: string, c: string, p: number): number =>
  how === 'in' ? curve(c, p) : how === 'out' ? ONE - curve(c, ONE - p) : how === 'inout' ? (p < ONE / 2 ? Math.floor(curve(c, 2 * p) / 2) : ONE - Math.floor(curve(c, 2 * (ONE - p)) / 2)) : p;

/** Ticks a tween waits, and lasts (at least one). */
const span = (w: World, tw: Vals): number[] => [Math.round((tw.wait * w.hz) / ONE), Math.max(1, Math.round((tw.time * w.hz) / ONE))];
// Where this step's events begin (sim.ts): a script system before the tick emits with the tick before, yet it is this step's.
let from = 0;
/** Whether an event of that name was emitted this step, as a tally or a `when` hears it. */
const heard = (w: World, on: string): boolean | void => {
  for (let i = from; on && i < w.events.length; i++) if (w.events[i].name === on) return true;
};

/** A tween a tick on: its field moved, if the entity has it as a number; at its end it emits its event. True then. */
function move(w: World, id: number, tw: Vals): boolean | void {
  const [c, f] = String(tw.what).split('.'), v: Vals | undefined = w.get(id, c), [wait, dur] = span(w, tw), k = tw.t - wait;
  const whole = registry.get(c)?.fields.find((x) => x.name === f)?.type === 'int';
  if (k >= dur) return;
  tw.t++;
  if (k < 0 || typeof v?.[f] !== 'number') return;
  // From where the field is as it begins; at the end of its first tick a tick's way along, at its last there.
  if (!k) tw.from = whole ? v[f] * ONE : v[f];
  const x = tw.from + Math.floor(((tw.to - tw.from) * ease(tw.ease, tw.curve, Math.floor(((k + 1) * ONE) / dur))) / ONE);
  v[f] = whole ? Math.round(x / ONE) : x;
  if (k + 1 < dur) return;
  emit(w, tw.event, id);
  return true;
}

/*chain*/
// ---- Chains: more than one tween line on an entity (the part `chain`) ----
// The lines after the first are kept on the first, in `more` (each line's fields, : between them, | between lines),
// with their own t and from: state, so they are saved, hashed and replayed like the rest.
const FIELDS = (): Field[] => registry.get('tween')!.fields.slice(0, -1);
/** The lines after the first, read. */
export const steps = (tw: Vals): Vals[] => (tw.more ? String(tw.more).split('|') : []).map((s) => {
  const p = s.split(':'), o: Vals = {};
  FIELDS().forEach((fd, i) => { o[fd.name] = p[i] === undefined ? fd.def : fd.type === 'str' ? p[i] : fd.type === 'fx' ? parseFx(p[i]) ?? 0 : +p[i] || 0; });
  return o;
});
const keep = (s: Vals): string => FIELDS().map((fd) => (fd.type === 'fx' ? fmtFx(s[fd.name]) : s[fd.name])).join(':');

/** A second tween line on an entity (src/scene.ts): the one just read goes after those it has. */
checks.again = (w: World, id: number, was: Comp): void => {
  const s = w.read(id, 'tween');
  if (s) was.more = [was.more, keep(s)].filter(Boolean).join('|');
  w.add(id, 'tween', was);
};

/**
 * A chain a tick on. Its lines run one after another, a line with with=1 along with the one before it; the first
 * line's on= starts it all again and its loop runs it all again (-1: always). Each line emits its event at its end.
 */
function chain(w: World, id: number, tw: Vals): void {
  const s = [tw, ...steps(tw)], done = (x: Vals): boolean => x.t >= span(w, x)[0] + span(w, x)[1];
  if (heard(w, tw.on)) for (const x of s) x.t = -1;
  else if (tw.t < 0 && tw.on) return;
  for (let n = 0; n < 2; n++) {
    let a = s.findIndex((x) => !done(x));
    if (a < 0) {
      if (!tw.loop) break;
      if (tw.loop > 0) tw.loop--;
      for (const x of s) x.t = -1;
      continue;
    }
    while (a && s[a].with) a--;
    for (let i = a; i === a || s[i]?.with; i++) {
      if (s[i].t < 0) s[i].t = 0;
      move(w, id, s[i]);
    }
    break;
  }
  tw.more = s.slice(1).map(keep).join('|');
}
/*/chain*/

/** The step's end (sim.ts; at: where its events begin): each tween moves its field a tick on, starts on its event, and at its end emits one. */
ui.tick = (w: World, at: number): void => {
  from = at;
  for (const id of w.query('tween')) {
    const tw: Vals = w.get(id, 'tween')!, [c, f] = String(tw.what).split('.');
    /*chain*/if (tw.more) { chain(w, id, tw); continue; }/*/chain*/
    if (typeof w.get(id, c)?.[f] !== 'number') continue;
    if (heard(w, tw.on)) tw.t = 0;
    else if (tw.t < 0) {
      if (tw.on) continue;
      tw.t = 0;
    }
    // Back again: from where it is, to where it began.
    if (move(w, id, tw) && tw.loop) {
      if (tw.loop > 0) tw.loop--;
      tw.to = tw.from;
      tw.t = span(w, tw)[0];
    }
  }
};

// ---- Rich text ----

export interface Run { s: string; b: boolean; i: boolean; u: boolean; color: string; url: string }
/** Rich text in runs of one look: [b] bold, [i] italic, [u] underlined, [color=C], [url=NAME]; a tag may hold another. */
export function runs(text: string): Run[] {
  const out: Run[] = [], on = { b: 0, i: 0, u: 0 }, color: string[] = [], url: string[] = [];
  for (const part of text.split(/(\[\/?(?:b|i|u|color|url)(?:=[^\]]*)?\])/)) {
    const tag = /^\[(\/?)(b|i|u|color|url)(?:=([^\]]*))?\]$/.exec(part);
    if (!tag) {
      if (part) out.push({ s: part, b: on.b > 0, i: on.i > 0, u: on.u > 0, color: color.at(-1) ?? '', url: url.at(-1) ?? '' });
      continue;
    }
    const [, end, name, arg = ''] = tag;
    if (name === 'color' || name === 'url') (name === 'url' ? url : color)[end ? 'pop' : 'push'](arg.replace(/ /g, '_'));
    else on[name as 'b'] += end ? (on[name as 'b'] > 0 ? -1 : 0) : 1;
  }
  return out;
}

// ---- In the player: drawing and the pointer (web/player.ts calls these where it is marked `widgets`). ----

type Rect = (id: number) => number[];
type Press = (key: string, down: boolean) => void;
const face = (g: CanvasRenderingContext2D, px: number, b = true, i = false): void => { g.font = `${i ? 'italic ' : ''}${b ? 600 : 400} ${px}px ui-monospace, Consolas, monospace`; };
const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, u: number, color = '#d7dbe2', align: CanvasTextAlign = 'left'): void => {
  face(g, Math.max(11, u * 0.42));
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
};
/** Where the links of rich text are drawn this frame, and were drawn the last (what a click finds): left, top, width, height, the entity, the link. */
const links: [number, number, number, number, number, string][] = [];
let drawn = links.slice();

/**
 * A list's rows as drawn: the rows it shows from the first, each h high from y; a shut pop-up shows its item in its
 * box, an open one its rows below it.
 */
function geo(w: World, id: number, r: number[]): { vis: Item[]; y: number; h: number; top: number } {
  const l: Vals = w.get(id, 'list')!, vis = rows(l);
  if (l.pop) return { vis: l.open ? vis : [], y: r[1] + r[3], h: r[3], top: 0 };
  const n = l.show > 0 ? l.show : Math.max(1, vis.length), top = Math.max(0, Math.min(l.top, vis.length - n));
  return { vis: vis.slice(top, top + n), y: r[1], h: r[3] / n, top };
}

/** The 9 pieces of an image iw by ih with corners m (left, top, right, bottom) over a box: [sx, sy, sw, sh, dx, dy, dw, dh] each. */
export function nine(iw: number, ih: number, m: number[], x: number, y: number, w: number, h: number): number[][] {
  const [l, t, r, b] = m.map((v, i) => Math.max(0, Math.min(v, (i % 2 ? ih : iw) / 2)));
  // Corners as they are, but no more than half the box.
  const k = Math.min(1, w / Math.max(1, l + r), h / Math.max(1, t + b));
  const sx = [0, l, iw - r, iw], sy = [0, t, ih - b, ih], dx = [x, x + l * k, x + w - r * k, x + w], dy = [y, y + t * k, y + h - b * k, y + h], out: number[][] = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (sx[i + 1] > sx[i] && sy[j + 1] > sy[j]) out.push([sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]]);
  return out;
}

/** An image in nine pieces, when the entity has `slice` and the image its size; false when it is not drawn so. */
export function slice(g: CanvasRenderingContext2D, w: World, id: number, im: HTMLImageElement, x: number, y: number, rw: number, rh: number): boolean {
  const s: Vals | undefined = w.get(id, 'slice');
  if (!s || !im.naturalWidth) return false;
  for (const q of nine(im.naturalWidth, im.naturalHeight, [s.l, s.t, s.r, s.b].map((v) => (v < 0 ? s.l : v)), x, y, rw, rh)) g.drawImage(im, q[0], q[1], q[2], q[3], q[4], q[5], q[6], q[7]);
  return true;
}

/** A rich label: its runs, each in its look, a line at a time, centred in its box or over its place. True when it drew one. */
export function rich(g: CanvasRenderingContext2D, w: World, id: number, r: number[], cell: boolean): boolean {
  if (!w.has(id, 'rich')) return false;
  const [x, y, rw, rh, u] = r, px = Math.max(11, u * 0.42), lh = px / 0.7, all = runs(labelText(w, id)), flat = plain(labelText(w, id)), lines = linesOf(w, id);
  const boxed = cell || w.has(id, 'box'), l: Vals = w.get(id, 'label')!;
  let at = 0, y0 = boxed ? y + rh / 2 - ((lines.length - 1) * lh) / 2 : y - 3 - (lines.length - 0.5) * lh;
  // Each character's run, to cut the runs where the lines break.
  const of: number[] = [];
  all.forEach((run, k) => of.push(...Array<number>(run.s.length).fill(k)));
  for (const line of lines) {
    const from = flat.indexOf(line, at);
    at = from + line.length;
    let cx = x + rw / 2, k = from;
    face(g, px);
    cx -= g.measureText(line).width / 2;
    while (k < at) {
      let e = k;
      while (e < at && of[e] === of[k]) e++;
      const run = all[of[k]], s = flat.slice(k, e);
      face(g, px, run.b || !!run.url, run.i);
      const sw = g.measureText(s).width;
      g.fillStyle = run.url ? '#6fa8ff' : run.color || (l.color === 'white' ? '#d7dbe2' : l.color);
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(s, cx, y0);
      if (run.u || run.url) g.fillRect(cx, y0 + px * 0.55, sw, Math.max(1, px / 12));
      if (run.url) links.push([cx, y0 - lh / 2, sw, lh, id, run.url]);
      cx += sw;
      k = e;
    }
    y0 += lh;
  }
  return true;
}

/** Drawn over the rest: the tabs of a tabs, a list's rows and the one picked, a tree's arrows, a pop-up open. */
export function over(g: CanvasRenderingContext2D, w: World, rect: Rect): void {
  drawn = links.splice(0);
  for (const id of w.query('tabs')) {
    const r = rect(id), t: Vals = w.get(id, 'tabs')!, ps = pages(w, id), tw = r[2] / Math.max(1, ps.length);
    if (!(r[2] > 0)) continue;
    ps.forEach((p, i) => {
      g.fillStyle = i === t.n ? '#4a5263' : '#2a2f38';
      g.fillRect(r[0] + i * tw + 1, r[1], tw - 2, r[3]);
      if (i === t.n) { g.fillStyle = '#f0c040'; g.fillRect(r[0] + i * tw + 1, r[1] + r[3] - 3, tw - 2, 3); }
      text(g, w.get(p, 'page')!.title.replace(/_/g, ' '), r[0] + (i + 0.5) * tw, r[1] + r[3] / 2, r[4], '#d7dbe2', 'center');
    });
  }
  for (const id of w.query('list')) {
    const r = rect(id), l: Vals = w.get(id, 'list')!, all = items(l), s = shut(l);
    if (!(r[2] > 0)) continue;
    const { vis, y, h } = geo(w, id, r), u = r[4];
    if (l.pop) {
      g.fillStyle = '#3a404b';
      g.fillRect(r[0], r[1], r[2], r[3]);
      text(g, `${all[l.n]?.s ?? ''}`, r[0] + u * 0.2, r[1] + r[3] / 2, u);
      text(g, l.open ? '▴' : '▾', r[0] + r[2] - u * 0.2, r[1] + r[3] / 2, u, '#d7dbe2', 'right');
      if (vis.length) { g.fillStyle = '#23272f'; g.fillRect(r[0], y, r[2], h * vis.length); }
    }
    vis.forEach((it, k) => {
      const ry = y + k * h, ind = r[0] + u * (0.2 + 0.5 * it.d);
      if (it.i === l.n) { g.fillStyle = '#3d6fb0'; g.fillRect(r[0], ry, r[2], h); }
      if (branch(all, it.i)) text(g, s.has(it.i) ? '▸' : '▾', ind, ry + h / 2, u);
      text(g, it.s, ind + u * 0.4, ry + h / 2, u);
    });
  }
}

/**
 * The pointer made input: a click on a tab shows it, on a list's row picks it, on a tree's arrow opens or shuts it, on
 * a pop-up opens it (and off it shuts it), on a link emits its event; the wheel over a list that shows some of its rows
 * scrolls it. Each is recorded as `TICK NAME=VALUE tap` (or `TICK NAME tap`). Called before src/ui.ts hooks its own,
 * so an open pop-up takes a click over another control.
 */
export function hook(canvas: HTMLCanvasElement, world: () => World, rect: Rect, press: Press, wake: () => void): void {
  const tap = (id: number, v?: string): void => { wake(); press(`tap:${world().names[id]}${v === undefined ? '' : `=${v}`}`, true); };
  const at = (r: number[], x: number, y: number): boolean => r[2] > 0 && x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
  canvas.addEventListener('pointerdown', (e) => {
    const w = world(), x = e.offsetX, y = e.offsetY, took = (): void => e.stopImmediatePropagation();
    for (const id of w.query('list')) {
      const l: Vals = w.get(id, 'list')!, r = rect(id), { vis, y: y0, h } = geo(w, id, r);
      if (!(r[2] > 0)) continue;
      const k = Math.floor((y - y0) / h), it = vis[k];
      if (l.pop && l.open) { tap(id, `${it && x >= r[0] && x < r[0] + r[2] ? it.i : l.n}`); return took(); }
      if (!at(r, x, y)) continue;
      if (l.pop) { tap(id); return took(); }
      if (it) tap(id, branch(items(l), it.i) && x < r[0] + r[4] * (0.45 + 0.5 * it.d) ? `~${it.i}` : `${it.i}`);
      return took();
    }
    for (const id of w.query('tabs')) {
      const r = rect(id);
      if (at(r, x, y)) { tap(id, `${Math.floor(((x - r[0]) / r[2]) * pages(w, id).length)}`); return took(); }
    }
    for (const [lx, ly, lw, lh, id, url] of drawn) if (at([lx, ly, lw, lh], x, y)) { tap(id, url); return took(); }
  });
  canvas.addEventListener('wheel', (e) => {
    const w = world(), id = w.query('list').find((i) => w.get(i, 'list')!.show > 0 && at(rect(i), e.offsetX, e.offsetY));
    if (id === undefined) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    tap(id, `^${Math.max(0, geo(w, id, rect(id)).top + Math.sign(e.deltaY))}`);
  }, { passive: false });
}
