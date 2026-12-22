// A 2D scene drawn in one style (`art KIND`): a backdrop with depth that moves by itself, ground with a surface and
// stones in it, things drawn as what their glyph says, and text with an outline. Only a game with an `art` carries this
// module (src/build.ts, the part `art`), and only drawing reads it: it changes no other component and no tick, so a game
// that gains the line plays as it did.
//
// Everything is drawn from the scene's own numbers (the tick, places, sizes, a hash of a cell's row and column): no file,
// no clock and no random number, so one tick is one picture. What an entity gives itself still wins: a colour is kept as
// the colour of the thing, an image is drawn as the image.
import { ONE } from './fx.ts';
import { defineComponent } from './world.ts';
import type { Vals, World } from './world.ts';

const str = (name: string): { name: string; type: 'str'; def: string } => ({ name, type: 'str', def: '' });
defineComponent('art', '2D: the scene drawn in one style. kind: hills forest city cave sea space dusk room. sky, land, lit: its colours, if not the kind\'s own',
  [{ name: 'kind', type: 'str' }, str('sky'), str('land'), str('lit')], 'art');

type G = CanvasRenderingContext2D;
type Far = 'hills' | 'trees' | 'city' | 'rocks' | 'waves' | 'stars' | 'tiles';
/** sky at the top, sky at the horizon, ground, light; what stands far off; what drifts by; whether the ground grows a top. */
interface Kind { sky: string; low: string; land: string; lit: string; far: Far; drift: 'clouds' | 'stars' | 'dust'; grass: boolean }
export const KINDS: Record<string, Kind> = {
  hills: { sky: '#5aa9e6', low: '#e3f4fb', land: '#8a5a3c', lit: '#6cc04a', far: 'hills', drift: 'clouds', grass: true },
  forest: { sky: '#6fb7a8', low: '#eef6d8', land: '#6b4a35', lit: '#4e9f4a', far: 'trees', drift: 'dust', grass: true },
  city: { sky: '#241c4a', low: '#e8788a', land: '#4a4470', lit: '#f6c65b', far: 'city', drift: 'stars', grass: false },
  cave: { sky: '#17121f', low: '#46364f', land: '#6e5a64', lit: '#f0b45c', far: 'rocks', drift: 'dust', grass: false },
  sea: { sky: '#3fa7d6', low: '#eaf8f2', land: '#d6ad68', lit: '#f7e3a1', far: 'waves', drift: 'clouds', grass: true },
  space: { sky: '#080a1c', low: '#33204f', land: '#5b6190', lit: '#7fe0e8', far: 'stars', drift: 'stars', grass: false },
  dusk: { sky: '#2a2857', low: '#f5a56e', land: '#4b3b52', lit: '#e8785a', far: 'hills', drift: 'stars', grass: true },
  room: { sky: '#25304d', low: '#4a5f8c', land: '#64759e', lit: '#ffcf5a', far: 'tiles', drift: 'dust', grass: false },
};

/** What a glyph is drawn as. A glyph not here is its letter on a tile. */
export const PICTURES: Record<string, string> = { '@': 'hero', '!': 'foe', 'o': 'coin', '*': 'gem', '^': 'spikes', '~': 'liquid', 'E': 'door', 'D': 'door', 'F': 'flag', 'k': 'key', '+': 'heart', '#': 'crate', '=': 'plank' };

const INK = '#1a1626';
const seen = new Map<string, number[]>();
/** A colour as r, g, b, asked of the canvas (any CSS colour) once. */
const rgb = (g: G, c: string): number[] => {
  let v = seen.get(c);
  if (!v) {
    const was = g.fillStyle;
    g.fillStyle = '#888888';
    g.fillStyle = c;
    const s = String(g.fillStyle);
    v = s[0] === '#' ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    g.fillStyle = was;
    seen.set(c, v);
  }
  return v;
};
/** `a` with the share `k` of `b` in it. */
const mix = (g: G, a: string, b: string, k: number): string => {
  const key = `${a} ${b} ${k}`, was = mixed.get(key);
  if (was) return was;
  const x = rgb(g, a), y = rgb(g, b), c = `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join()})`;
  if (mixed.size > 5000) mixed.clear();
  mixed.set(key, c);
  return c;
};
const mixed = new Map<string, string>();
const light = (g: G, c: string, k: number): string => mix(g, c, '#ffffff', k);
const dark = (g: G, c: string, k: number): string => mix(g, c, '#120c24', k);
/** A number from 0 to 1 that a pair of whole numbers always gives. */
const noise = (a: number, b: number): number => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** The colour of a picture that has none of its own. */
const OWN: Record<string, string> = { hero: '#ffb84d', foe: '#e2506a', coin: '#ffc93c', gem: '#43d3e8', heart: '#f2546b', key: '#ffc93c', spikes: '#c9d2dd', liquid: '#2f86c9', door: '#4fbf6b', flag: '#f2546b', crate: '#b9824c', plank: '#b9824c', panel: '#d7dbe2' };

// ---- What has to be seen stands apart from what is behind it by its own colour (scripts/contrast.ts holds it to 3) ----

/** How light a colour is to the eye, 0 to 1 (WCAG 2's relative luminance). */
const lum = (c: number[]): number => c.reduce((s, v, i) => s + [0.2126, 0.7152, 0.0722][i] * (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4), 0);
/** The ratio kept, a little over 3, and the darkest the backdrop goes for it: a colour too dark for that is lightened instead (`clear`). */
const APART = 4, FLOOR = 0.035, LEAST = APART * (FLOOR + 0.05) - 0.05;
/** Whether a player's eyes follow it: it moves or is met, and it is no pool or strip along the ground (5 units wide or more, standing). */
const met = (w: World, i: number): boolean => (!!w.has(i, 'vel') || (w.has(i, 'trigger') && w.get(i, 'box')!.w < 5 * ONE)) && !w.has(i, 'pin') && !w.has(i, 'solid') && !w.has(i, 'button');
/** What moves or is met in a scene as it begins, by its colour or its image: read once a scene, so the backdrop does not change as things go. */
const bodies = new WeakMap<World, { color?: string; image?: string; frames: number }[]>();
export function begin(w: World): void {
  bodies.set(w, w.query('pos', 'box').filter((i) => met(w, i)).map((i) => {
    const s: Vals | undefined = w.get(i, 'sprite'), n: Vals | undefined = w.get(i, 'anim');
    return s?.image ? { image: s.image, frames: n?.cols || n?.frames || 1 } : { color: s?.color && s.color !== 'white' ? s.color : OWN[pictureOf(w, i)] ?? '#d7dbe2', frames: 1 };
  }));
}
const pictures = new Map<string, number>();
/** How light the middle of an image is (of its first frame, for a sheet), once it is there. */
const lightOf = (im: HTMLImageElement, name: string, frames: number): number => {
  let v = pictures.get(name);
  if (v === undefined) {
    const c = document.createElement('canvas'), p = c.getContext('2d', { willReadFrequently: true })!, sum = [0, 0, 0, 0];
    c.width = c.height = 16;
    p.drawImage(im, 0, 0, 16 * frames, 16);
    const d = p.getImageData(4, 4, 8, 8).data;
    for (let i = 0; i < d.length; i += 4) { for (let k = 0; k < 3; k++) sum[k] += d[i + k] * d[i + 3]; sum[3] += d[i + 3]; }
    pictures.set(name, (v = lum(sum.slice(0, 3).map((x) => x / (sum[3] || 1)))));
  }
  return v;
};
/** A body's colour, lightened no further than it has to be to stand out from the darkest backdrop; one nearly black is left. */
export const clear = (g: G, c: string): string => {
  let k = 0;
  while (k < 0.45 && lum(rgb(g, light(g, c, k))) < LEAST) k += 0.05;
  return k && k < 0.45 ? light(g, c, k) : c;
};

// ---- Boards: forty boxes or more of one size, side by side, are cells to be read and not things to be dressed ----

interface Board { size: string; x: number; y: number; w: number; h: number; ends: number[]; at: string }
const boards = new WeakMap<World, { n: number; all: Board[]; first: number }>();
const sizeOf = (w: World, i: number): string => { const b: Vals = w.get(i, 'box')!; return `${b.w} ${b.h}`; };
/** Where a board's first and last cells are and how big: another string when it has moved or grown, its cells as many as they were. */
const endsAt = (w: World, ends: number[]): string => ends.map((i) => `${w.get(i, 'pos')?.x} ${w.get(i, 'pos')?.y} ${w.get(i, 'box')?.w} ${w.get(i, 'box')?.h}`).join();
/** The boards of a scene in units, and its first box in the world (`first`: the one all others are drawn over). Read again when boxes come or go, or a board moves. */
export function boardsOf(w: World): { all: Board[]; first: number } {
  const n = w.comps.get('box')?.size ?? 0, was = boards.get(w);
  if (was?.n === n && was.all.every((b) => endsAt(w, b.ends) === b.at)) return was;
  const by = new Map<string, number[]>(), ids = w.query('pos', 'box', 'sprite').filter((i) => !w.has(i, 'pin') && !w.has(i, 'solid') && !w.has(i, 'vel'));
  for (const i of ids) { const k = sizeOf(w, i); if (!by.has(k)) by.set(k, []); by.get(k)!.push(i); }
  const all: Board[] = [];
  for (const [size, of] of by) if (of.length >= 40) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, area = 0;
    for (const i of of) { const p: Vals = w.get(i, 'pos')!, b: Vals = w.get(i, 'box')!, x = p.x / ONE, y = p.y / ONE, bw = b.w / ONE, bh = b.h / ONE; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + bw); y1 = Math.max(y1, y + bh); area += bw * bh; }
    if (area > 0.5 * (x1 - x0) * (y1 - y0)) all.push({ size, x: x0, y: y0, w: x1 - x0, h: y1 - y0, ends: [of[0], of.at(-1)!], at: endsAt(w, [of[0], of.at(-1)!]) });
  }
  const now = { n, all, first: Math.min(...ids) };
  boards.set(w, now);
  return now;
}

/**
 * The words that are a scene's title, and how big they are, in units, though it asks for no size: the highest text of the
 * middle column with no number in it, when other words or a button stand under it. `across`: units the view is wide.
 */
export function titleOf(w: World, across: number, text: (id: number) => string): { id: number; size: number } | null {
  if (!w.query('art').length) return null;
  const at: { id: number; y: number; s: string; free: boolean }[] = [];
  for (const id of w.query('pin')) {
    const p: Vals = w.get(id, 'pin')!, b: Vals | undefined = w.get(id, 'box');
    if (/left|right/.test(p.where) || Math.abs(p.dx) > ONE / 2 || !w.has(id, 'label') || (w.has(id, 'menu') && !w.paused)) continue;
    const s = text(id).trim();
    if (!s) continue;
    at.push({ id, y: (p.where.includes('top') ? -6 : p.where.includes('bottom') ? 6 : 0) + p.dy / ONE, s, free: !b && !['font', 'wrap', 'in', 'tally', 'timer', 'rich', 'field'].some((c) => w.has(id, c)) });
  }
  at.sort((a, b) => a.y - b.y);
  const head = at[0], next = at[1];
  if (!next || !head.free || next.y - head.y > 6 || /\d/.test(head.s) || head.s.length < 3) return null;
  const nb: Vals | undefined = w.get(next.id, 'box');
  // As big as fits: the width of the view less a margin, and clear of what is under it.
  const size = Math.min(1.35, (across - 1) / (head.s.length * 0.62), 1.7 * (next.y - (nb ? nb.h / ONE / 2 : 0.25) - head.y));
  return size > 0.5 ? { id: head.id, size } : null;
}

export interface Art extends Kind { t: number }
/** The scene's style with its own colours in it, or none. `t`: seconds since it began. */
export function artOf(w: World, along = 0): Art | null {
  const id = w.query('art')[0], a: Vals | undefined = id === undefined ? undefined : w.get(id, 'art');
  if (!a) return null;
  const k = KINDS[a.kind] ?? KINDS.hills;
  return { ...k, sky: a.sky || k.sky, land: a.land || k.land, lit: a.lit || k.lit, t: (w.tick + along) / w.hz };
}

const blob = (g: G, x: number, y: number, rx: number, ry: number): void => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
const slab = (g: G, x: number, y: number, w: number, h: number, r: number): void => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };

/**
 * The backdrop toned down for what plays in front of it: as dark as its darkest body asks (each `APART` times lighter than
 * the lightest of the sky), keeping its hues. A scene with nothing to follow, a title, keeps its own light.
 */
function calm(g: G, a: Art, w: World, cw: number, ch: number, image: (path: string) => HTMLImageElement | null): void {
  if (!bodies.has(w)) begin(w);
  let most = 1;
  for (const b of bodies.get(w)!) {
    const im = b.image ? image(b.image) : null;
    if (b.image && !im) continue;
    most = Math.min(most, Math.max(FLOOR, ((im ? lightOf(im, b.image!, b.frames) : lum(rgb(g, clear(g, b.color!)))) + 0.05) / APART - 0.05));
  }
  const top = Math.max(lum(rgb(g, a.sky)), lum(rgb(g, a.low)), lum(rgb(g, mix(g, a.sky, light(g, a.lit, 0.5), 0.55))), a.drift === 'clouds' ? 0.95 : 0);
  if (most >= top) return;
  const m = Math.round(255 * (most / top) ** (1 / 2.2));
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = `rgb(${m},${m},${Math.min(255, Math.round(m * 1.12))})`;
  g.fillRect(0, 0, cw, ch);
  g.globalCompositeOperation = 'source-over';
}
/** Whether something plays in a scene: its backdrop is then calm, and a plate behind words need not hide what is under it. */
export const plays = (w: World): boolean => (bodies.get(w)?.length ?? 0) > 0;

/** Where a 3D camera looks, for the backdrop behind it: degrees about the upright axis, how far down the picture the horizon is, 0 to 1, and how many pixels a whole turn is. */
export interface Way { yaw: number; top: number; round: number }

/** What is behind everything: the sky, a light in it, three layers further and nearer, what drifts, darker corners. px, py: how far the camera has gone, in pixels. */
export function back(g: G, a: Art, cw: number, ch: number, px: number, py: number, w: World, image: (path: string) => HTMLImageElement | null, scale: number, ox: number, oy: number, way?: Way, part?: 'still' | 'drift'): void {
  // Turned once round, a thing drawn every `each` pixels comes back to where it was.
  const round = way?.round ?? 0, turn = way ? way.yaw / 360 : 0, moved = (k: number, each: number): number => (way ? turn * each * Math.max(1, Math.round(round / each)) : px * k);
  const low = a.low, u = Math.min(cw, ch) / 12, t = a.t;
  if (part !== 'drift') {
  const fill = g.createLinearGradient(0, 0, 0, ch);
  fill.addColorStop(0, a.sky);
  fill.addColorStop(1, low);
  g.fillStyle = fill;
  g.fillRect(0, 0, cw, ch);
  const sun = (x: number, y: number, r: number): void => {
    const s = g.createRadialGradient(x, y, 0, x, y, r), [p, q, b] = rgb(g, light(g, a.lit, 0.5));
    s.addColorStop(0, `rgba(${p},${q},${b},.55)`);
    s.addColorStop(0.18, `rgba(${p},${q},${b},.3)`);
    s.addColorStop(1, `rgba(${p},${q},${b},0)`);
    g.fillStyle = s;
    g.fillRect(0, 0, cw, ch);
  };
  sun(cw * 0.76, ch * 0.26, ch * 0.75);
  if (a.drift === 'stars') for (let i = 0; i < 90; i++) {
    const x = (((noise(i, 1) * cw * 1.2 - moved(0.03, cw * 1.1)) % (cw * 1.1)) + cw * 1.1) % (cw * 1.1), y = noise(i, 2) * ch * (a.far === 'stars' ? 1 : 0.6), r = (0.4 + noise(i, 3)) * u * 0.05;
    g.fillStyle = `rgba(255,250,235,${(0.35 + 0.45 * Math.sin(t * (1 + noise(i, 4) * 2) + i)).toFixed(2)})`;
    blob(g, x, y, r, r);
  }
  // Each layer: how far down it starts, how much of the camera's way it goes, how much of the sky is on it.
  for (let n = 0; n < 3; n++) {
    const k = 0.12 + n * 0.14, base = ch * ((way ? way.top : 0.52) + n * 0.14) - py * k * 0.4, c = mix(g, mix(g, low, a.sky, 0.25), a.far === 'tiles' || a.far === 'rocks' ? a.sky : dark(g, a.grass ? a.lit : a.land, 0.25), (a.far === 'city' ? 0.45 : 0.22) + n * 0.2);
    g.fillStyle = c;
    if (a.far === 'tiles') {
      const s = u * (5 - n), d = t * u * 0.12 * (n + 1) + moved(k, s), di = Math.floor(d / s), dj = Math.floor((d * 0.6) / s);
      g.globalAlpha = 0.16;
      for (let i = -1; i < cw / s + 2; i++) for (let j = -1; j < ch / s + 2; j++) if (noise(i + di + n * 40, j + dj) > 0.62) { slab(g, i * s - d + di * s, j * s - d * 0.6 + dj * s, s * 0.86, s * 0.86, s * 0.18); g.fill(); }
      g.globalAlpha = 1;
      continue;
    }
    if (a.far === 'stars') {
      const r0 = u * 2.3, all = round, at = cw * (0.2 + n * 0.33) - (way ? turn * all : px * k) + r0, x = (way ? ((at % all) + all) % all : at) - r0, y = ch * (0.72 - n * 0.27), r = u * (2.3 - n * 0.75);
      g.fillStyle = dark(g, n === 1 ? a.lit : a.land, 0.35);
      blob(g, x, y, r, r);
      g.save();
      g.clip();
      g.fillStyle = 'rgba(8,8,30,.45)';
      blob(g, x - r * 0.45, y + r * 0.35, r * 1.15, r * 1.15);
      g.restore();
      continue;
    }
    // `all`: how many steps there are in a whole turn (a multiple of what the outline repeats by), after which they come again.
    const wide = a.far === 'city' || a.far === 'trees' ? u * (1.5 - n * 0.2) : u * 0.25, by = a.far === 'rocks' ? 15 : a.far === 'hills' ? 14 - n * 2 : 1, all = way ? Math.max(1, Math.round(round / wide / by)) * by : 0;
    const step = all ? round / all : wide, off = all ? turn * round : px * k, first = Math.floor(off / step) - 1, at = (i: number): number => (all ? ((i % all) + all) % all : i), swell = all ? (2 * Math.PI * Math.round(all / 12.57)) / all : 0.5;
    const hill = (i: number, d: number, s: number): number => { const x = at(i) / d, j = Math.floor(x), f = x - j, q = f * f * (3 - 2 * f); return noise(j, s) * (1 - q) + noise(all ? (j + 1) % (all / d) : j + 1, s) * q; };
    g.beginPath();
    g.moveTo(-step, ch + 1);
    for (let i = first; (i - 1) * step - off < cw + step; i++) {
      const x = i * step - off;
      if (a.far === 'city') { const y = base - u * (0.4 + noise(at(i), 9 + n) * 3.2); g.lineTo(x, y); g.lineTo(x + step, y); } else if (a.far === 'trees') { const y = base - u * (1.4 + noise(at(i), 9 + n) * 2); g.lineTo(x, base); g.lineTo(x + step / 2, y); g.lineTo(x + step, base); } else g.lineTo(x, a.far === 'waves' ? base + u * (0.9 + 0.16 * Math.sin(i * swell + t * (1.2 - n * 0.2) + n * 2)) : base - u * (hill(i, a.far === 'rocks' ? 5 : 14 - n * 2, 5 + n) * (a.far === 'rocks' ? 3.4 : 3)));
    }
    g.lineTo(cw + step * 2, ch + 1);
    g.fill();
    if (a.far === 'rocks') { g.save(); g.translate(0, base * 0.62 - ch * 0.12 * n); g.scale(1, -1); g.beginPath(); g.moveTo(-step, 2 * ch); for (let i = first; (i - 1) * step - off < cw + step; i++) g.lineTo(i * step - off, u * hill(i, 3, 25 + n) * 2.6); g.lineTo(cw + step * 2, 2 * ch); g.fill(); g.restore(); }
    if (a.far === 'city') {
      g.fillStyle = mix(g, c, a.lit, 0.55);
      for (let i = first; (i - 1) * step - off < cw + step; i++) for (let j = 0; j < 7; j++) for (let m = 0; m < 3; m++) {
        const top = base - u * (0.4 + noise(at(i), 9 + n) * 3.2);
        if (noise(at(i) * 31 + m, j + n * 60) > 0.55) g.fillRect(i * step - off + step * (0.16 + m * 0.26), top + u * (0.3 + j * 0.5), step * 0.13, u * 0.22);
      }
    }
  }
  }
  // Over the picture that stands, a few of its stars that do not.
  if (part === 'drift' && a.drift === 'stars') for (let i = 0; i < 24; i++) {
    const x = (((noise(i, 61) * cw - moved(0, cw)) % cw) + cw) % cw, r = (0.6 + noise(i, 63)) * u * 0.05;
    g.fillStyle = `rgba(255,250,235,${Math.max(0, Math.sin(t * (1 + noise(i, 64) * 2) + i)).toFixed(2)})`;
    blob(g, x, noise(i, 62) * ch * 0.4, r, r);
  }
  if (part !== 'still' && a.drift === 'clouds') for (let i = 0; i < 5; i++) {
    const s = u * (0.55 + noise(i, 41) * 0.7), span = cw + s * 8, x = (((noise(i, 42) * span + t * u * (0.12 + i * 0.05) - moved(0.08, span)) % span) + span) % span - s * 4, y = ch * (0.08 + noise(i, 43) * 0.3);
    g.fillStyle = `rgba(255,255,255,${(0.55 + noise(i, 44) * 0.3) * (part ? 0.85 : 1)})`;
    for (const [dx, dy, r] of [[-1.3, 0.1, 0.75], [-0.4, -0.35, 1.05], [0.65, -0.1, 0.9], [1.6, 0.2, 0.6]]) blob(g, x + dx * s, y + dy * s, r * s, r * s * 0.72);
  }
  if (part !== 'still' && a.drift === 'dust') for (let i = 0; i < 26; i++) {
    const x = (((noise(i, 51) * cw + Math.sin(t * 0.5 + i) * u * 0.6 - moved(0.3, cw)) % cw) + cw) % cw, y = (((noise(i, 52) * ch - t * u * (0.15 + noise(i, 53) * 0.25)) % ch) + ch) % ch, r = u * (0.03 + noise(i, 54) * 0.05), [p, q, b] = rgb(g, a.lit);
    g.fillStyle = `rgba(${p},${q},${b},${(0.25 + 0.25 * Math.sin(t * 2 + i)).toFixed(2)})`;
    blob(g, x, y, r, r);
  }
  if (part === 'drift') return;
  if (!way) calm(g, a, w, cw, ch, image);
  else if (w.query('pos', 'box').length) {
    // Behind a 3D scene with things in it: lit things are neither light nor dark, so a day is paler than on its own, as
    // what is far off is, and a night deeper.
    g.fillStyle = lum(rgb(g, low)) > 0.3 ? 'rgba(244,250,255,.5)' : 'rgba(8,6,22,.45)';
    g.fillRect(0, 0, cw, ch);
  }
  if (way) return;
  // Its corners a little darker.
  const v = g.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.45, cw / 2, ch / 2, Math.hypot(cw, ch) * 0.56);
  v.addColorStop(0, 'rgba(10,6,30,0)');
  v.addColorStop(1, 'rgba(10,6,30,.38)');
  g.fillStyle = v;
  g.fillRect(0, 0, cw, ch);
  // A board has a plain sheet of its own behind it, so that its lines are one colour all over.
  for (const b of boardsOf(w).all) { g.fillStyle = '#14161a'; g.fillRect((b.x - 0.1) * scale + ox, (b.y - 0.1) * scale + oy, (b.w + 0.2) * scale, (b.h + 0.2) * scale); }
}

/**
 * A piece of ground, u pixels to the unit. `up` `down` `left` `right`: whether more of it goes on that way; an open top
 * has a surface (grass, a lip), an open side an edge. r, c: which piece, for its stones.
 */
export function ground(g: G, a: Art, x: number, y: number, w: number, h: number, u: number, color: string, r: number, c: number, up = false, down = false, left = false, right = false, grass = a.grass): void {
  g.fillStyle = color;
  g.fillRect(x, y, w + 0.5, h + 0.5);
  const cells = Math.min(400, Math.max(1, Math.round(w / u))), rows = Math.min(60, Math.max(1, Math.round(h / u))), cw = w / cells, rh = h / rows;
  for (let i = 0; i < cells; i++) for (let j = 0; j < rows; j++) for (let k = 0; k < 3; k++) {
    const n = noise((c + i) * 7 + k, (r + j) * 13), m = noise((r + j) * 5 + k, (c + i) * 11 + 3), s = cw * (0.13 + n * 0.17);
    g.fillStyle = k ? dark(g, color, 0.16) : light(g, color, 0.12);
    slab(g, x + Math.min((i + n * 0.78) * cw, w - s * 1.5), y + Math.min((j + 0.12 + m * 0.7) * rh, h - s), s * 1.5, s, s * 0.4);
    g.fill();
  }
  const e = Math.max(1, u * 0.07);
  g.fillStyle = dark(g, color, 0.38);
  if (!left) g.fillRect(x, y, e, h + 0.5);
  if (!right) g.fillRect(x + w - e, y, e, h + 0.5);
  if (!down) g.fillRect(x, y + h - e * 1.6, w + 0.5, e * 1.6);
  if (up) return;
  const top = grass ? a.lit : light(g, color, 0.3), lip = Math.min(h * 0.4, u * (grass ? 0.26 : 0.15));
  g.fillStyle = dark(g, top, 0.35);
  g.fillRect(x, y, w + 0.5, lip * 1.25);
  g.fillStyle = top;
  g.fillRect(x, y, w + 0.5, lip);
  if (grass) for (let i = 0, d = u / 4; i * d < w - d / 2; i++) blob(g, x + (i + 0.5) * d, y + lip, d * 0.55, lip * (0.35 + noise(c * 9 + i, r) * 0.55));
  g.fillStyle = light(g, top, 0.35);
  g.fillRect(x, y, w + 0.5, Math.max(1, lip * 0.28));
}

/** A cell nothing stands against, painted in a colour: a path, water, the floor of a room. */
export function floor(g: G, a: Art, x: number, y: number, size: number, color: string, r: number, c: number): void {
  if (!color) return;
  g.fillStyle = mix(g, color, a.low, noise(r, c) * 0.08);
  g.fillRect(x, y, size + 0.5, size + 0.5);
  g.fillStyle = noise(c, r) > 0.5 ? light(g, color, 0.12) : dark(g, color, 0.1);
  for (let k = 0; k < 3; k++) blob(g, x + size * (0.15 + noise(c * 3 + k, r) * 0.7), y + size * (0.15 + noise(r * 3 + k, c) * 0.7), size * 0.06, size * 0.04);
}

/** Filled as something with a light above it, and outlined. */
const body = (g: G, color: string, y: number, h: number, u: number): void => {
  const f = g.createLinearGradient(0, y, 0, y + h);
  f.addColorStop(0, light(g, color, 0.28));
  f.addColorStop(0.5, color);
  f.addColorStop(1, dark(g, color, 0.28));
  g.fillStyle = f;
  g.fill();
  g.lineWidth = Math.max(1.5, u * 0.06);
  g.strokeStyle = INK;
  g.stroke();
};

/** The picture an entity is drawn as: its glyph's; without one (or with a letter that is none), what it does says. */
export function pictureOf(w: World, id: number): string {
  const sp: Vals | undefined = w.get(id, 'sprite'), known = PICTURES[sp?.glyph];
  if (w.has(id, 'button') || w.has(id, 'slider') || w.has(id, 'field') || w.has(id, 'pin')) return 'panel';
  const b: Vals | undefined = w.get(id, 'box');
  // A wall written with # or = is ground, unless it is one crate or a thin plank.
  if (w.has(id, 'solid') && !w.has(id, 'push') && !w.has(id, 'poly') && (known === 'crate' || known === 'plank') && b && (known === 'crate' ? Math.max(b.w, b.h) > 1.5 * ONE : b.h > 0.7 * ONE)) return 'ground';
  if (known && !(w.has(id, 'ctrl') && known !== 'foe')) return known;
  if (w.has(id, 'poly')) return 'shape';
  if (w.has(id, 'ctrl')) return 'hero';
  if (w.has(id, 'round')) return 'shape';
  if (w.has(id, 'push')) return 'crate';
  if (w.has(id, 'solid')) return 'ground';
  if (w.has(id, 'pace') || w.has(id, 'nav')) return 'foe';
  if (String(w.get(id, 'trigger')?.action).includes('despawn-self')) return 'coin';
  // A long bar that stands still is ground too, though only a script says what it stops.
  if (b && !w.has(id, 'label') && b.w >= 8 * ONE && b.w >= 5 * b.h && b.h >= 0.4 * ONE && !w.has(id, 'trigger')) return 'ground';
  return 'panel';
}

/**
 * An entity's box with no image, drawn as `what` (pictureOf) in its own colour. x, y, bw, bh: its box in pixels, u: the
 * pixels of a unit. A shape (round, poly) is left to the player, whose path it is: false.
 */
export function thing(g: G, a: Art, w: World, id: number, what: string, x: number, y: number, bw: number, bh: number, u: number, color: string): boolean {
  if (what === 'shape') return false;
  const sp: Vals | undefined = w.get(id, 'sprite'), own = (sp?.color ?? 'white') !== 'white', cx = x + bw / 2, s = Math.min(bw, bh), t = a.t;
  // What moves or is met keeps clear of the backdrop (see `calm`).
  const kept = met(w, id);
  const pick = (d = OWN[what] ?? '#d7dbe2'): string => (kept ? clear(g, own ? color : d) : own ? color : d);
  if (what === 'ground') { ground(g, a, x, y, bw, bh, u, pick(a.land), Math.round(y / u), id); return true; }
  if (what === 'panel') {
    // A see-through colour is laid as it is written, with no outline: nothing, for one that shows nothing.
    g.fillStyle = color;
    if (String(g.fillStyle)[0] !== '#' || g.globalAlpha < 1) { slab(g, x, y, bw, bh, w.has(id, 'pin') ? Math.min(s * 0.24, u * 0.3) : 0); g.fill(); return true; }
    // A plain sheet over most of the picture, or one under all else, is a background the game laid itself: a tint, so that
    // the one behind shows. Under a board it is the board's own, and stays as it is; so does each cell.
    const bs = boardsOf(w);
    if (!w.has(id, 'pin') && bs.all.some((b) => b.size === sizeOf(w, id))) { g.fillStyle = color; g.fillRect(x, y, bw, bh); return true; }
    if (!w.has(id, 'pin') && !w.has(id, 'trigger') && !w.has(id, 'vel') && !sp?.glyph && (bw * bh > 0.45 * g.canvas.clientWidth * g.canvas.clientHeight || (id === bs.first && bw > 8 * u && bh > 5 * u))) {
      const p: Vals = w.get(id, 'pos')!, sheet = w.get(id, 'box')!, l = p.x / ONE, t0 = p.y / ONE, held = bs.all.some((b) => b.x + b.w / 2 > l && b.x + b.w / 2 < l + sheet.w / ONE && b.y + b.h / 2 > t0 && b.y + b.h / 2 < t0 + sheet.h / ONE), was = g.globalAlpha;
      g.globalAlpha = held ? was : was * 0.15; g.fillStyle = color; g.fillRect(x, y, bw, bh); g.globalAlpha = was;
      return true;
    }
    // Too small for an outline (a cell of a board): its colour alone, its corners a little round.
    if (s < 16) { slab(g, x, y, bw, bh, s * 0.2); g.fillStyle = pick(w.has(id, 'button') ? a.land : '#d7dbe2'); g.fill(); return true; }
    const press = w.has(id, 'button'), d = press ? Math.max(2, bh * 0.1) : 0, e = Math.min(s * 0.24, u * 0.3);
    if (press) { slab(g, x, y + d, bw, bh, e); g.fillStyle = dark(g, color, 0.55); g.fill(); }
    slab(g, x, y, bw, bh, e);
    // A button is darker than its colour says, so that its words stand out from it (scripts/contrast.ts).
    body(g, press ? dark(g, pick(a.land), 0.3) : pick('#d7dbe2'), y, bh, press ? u : u * 0.6);
    if (press) { slab(g, x + e * 0.5, y + bh * 0.1, bw - e, bh * 0.3, e * 0.6); g.fillStyle = 'rgba(255,255,255,.07)'; g.fill(); }
    if (sp?.glyph) { g.fillStyle = INK; g.font = `700 ${s * 0.58}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(sp.glyph, cx, y + bh / 2); }
    return true;
  }
  const v: Vals | undefined = w.get(id, 'vel'), vx = (v?.x ?? 0) / ONE, vy = (v?.y ?? 0) / ONE;
  // A shadow on the ground under it, but not under what is the ground's own.
  if (!['liquid', 'spikes', 'plank'].includes(what)) { g.fillStyle = 'rgba(12,8,30,.22)'; blob(g, cx, y + bh, bw * 0.44, s * 0.09); }
  if (what === 'hero' || what === 'foe') {
    // It stretches as it rises and falls and breathes as it stands; its eyes look where it goes.
    const air = Math.max(-1, Math.min(1, vy / 14)), walk = Math.abs(vx) > 0.1, k = walk ? Math.abs(Math.sin(t * 11 + id)) * 0.07 : Math.sin(t * 3 + id) * 0.025;
    const h = bh * (1 + Math.abs(air) * 0.1 + k), ww = bw * (1 - Math.abs(air) * 0.1 - k * 0.6), top = y + bh - h, left = cx - ww / 2, look = vx > 0.1 ? 1 : vx < -0.1 ? -1 : 0, c = pick();
    g.fillStyle = INK;
    for (const f of [-1, 1]) blob(g, cx + f * ww * 0.24 + (walk ? Math.sin(t * 11 + id + f) * ww * 0.1 : 0), y + bh - s * 0.05, ww * 0.17, s * 0.09);
    if (what === 'foe') { g.beginPath(); for (let i = 0; i <= 10; i++) { const n = (i / 10) * Math.PI + Math.PI, r = i % 2 ? 0.56 : 0.46; g.lineTo(cx + Math.cos(n) * ww * r, top + h * 0.46 + Math.sin(n) * h * r * 0.9); } g.lineTo(left + ww * 0.95, y + bh * 0.95); g.lineTo(left + ww * 0.05, y + bh * 0.95); g.closePath(); } else slab(g, left, top, ww, h * 0.95, ww * 0.38);
    body(g, c, top, h, u);
    if (what === 'hero') { g.fillStyle = light(g, c, 0.55); blob(g, cx + look * ww * 0.08, top + h * 0.74, ww * 0.24, h * 0.13); }
    const shut = (t + id * 0.7) % 3.4 < 0.12;
    for (const f of [-1, 1]) {
      const ex = cx + (f * 0.17 + look * 0.13) * ww, ey = top + h * 0.38;
      g.fillStyle = '#fff';
      blob(g, ex, ey, ww * 0.125, shut ? h * 0.02 : h * 0.14);
      g.fillStyle = INK;
      if (!shut) blob(g, ex + look * ww * 0.05, ey + h * 0.02, ww * 0.06, h * 0.08);
      if (what === 'foe') { g.save(); g.translate(ex, ey - h * 0.13); g.rotate(f * -0.45); g.fillRect(-ww * 0.14, -h * 0.05, ww * 0.28, h * 0.08); g.restore(); }
    }
    return true;
  }
  const bob = Math.sin(t * 3.2 + id) * s * 0.07, cy = y + bh / 2 + bob, r = s * 0.44;
  if (what === 'coin') {
    const c = pick(), turn = 0.72 + 0.28 * Math.cos(t * 3 + id * 0.6);
    g.beginPath(); g.ellipse(cx, cy, r * turn, r, 0, 0, 7);
    body(g, c, cy - r, 2 * r, u);
    g.strokeStyle = light(g, c, 0.55); g.lineWidth = Math.max(1, r * 0.14); g.beginPath(); g.ellipse(cx, cy, r * turn * 0.62, r * 0.62, 0, 0, 7); g.stroke();
  } else if (what === 'gem') {
    const c = pick();
    g.beginPath(); for (const [i, j] of [[-0.55, -0.8], [0.55, -0.8], [1, -0.25], [0, 1], [-1, -0.25]]) g.lineTo(cx + i * r, cy + j * r); g.closePath();
    body(g, c, cy - r, 2 * r, u);
    g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); for (const [i, j] of [[-0.45, -0.68], [0.1, -0.68], [-0.25, -0.2], [-0.8, -0.25]]) g.lineTo(cx + i * r, cy + j * r); g.fill();
  } else if (what === 'heart') {
    const k = r * (1 + 0.06 * Math.sin(t * 6));
    g.beginPath(); g.moveTo(cx, cy + k); g.bezierCurveTo(cx - k * 1.7, cy - k * 0.1, cx - k * 0.8, cy - k * 1.4, cx, cy - k * 0.45); g.bezierCurveTo(cx + k * 0.8, cy - k * 1.4, cx + k * 1.7, cy - k * 0.1, cx, cy + k);
    body(g, pick(), cy - k, 2 * k, u);
  } else if (what === 'key') {
    // Its outline first, then itself: a ring, a stem and two teeth.
    for (const [c, k] of [[INK, 0.86], [pick(), 0.56]] as [string, number][]) {
      g.strokeStyle = c; g.lineWidth = r * k; g.lineCap = 'round';
      g.beginPath(); g.arc(cx - r * 0.5, cy, r * 0.42, 0, 7); g.moveTo(cx - r * 0.05, cy); g.lineTo(cx + r * 0.95, cy); g.lineTo(cx + r * 0.95, cy + r * 0.4); g.moveTo(cx + r * 0.5, cy); g.lineTo(cx + r * 0.5, cy + r * 0.35); g.stroke();
    }
    g.lineCap = 'butt';
  } else if (what === 'spikes') {
    const n = Math.max(1, Math.round(bw / (Math.min(bh, u) * 0.6))), d = bw / n;
    g.beginPath(); g.moveTo(x, y + bh); for (let i = 0; i < n; i++) { g.lineTo(x + (i + 0.5) * d, y); g.lineTo(x + (i + 1) * d, y + bh); } g.closePath();
    body(g, pick(), y, bh, u * 0.7);
  } else if (what === 'liquid') {
    const c = pick(), wave = (o: number, k: number): void => { g.beginPath(); g.moveTo(x, y + bh); for (let i = 0; i <= bw; i += Math.max(3, u / 8)) g.lineTo(x + i, y + o + Math.sin(i / (u * 0.45) + t * k) * Math.min(u * 0.09, bh * 0.2)); g.lineTo(x + bw, y + bh); g.fill(); };
    g.fillStyle = light(g, c, 0.4); wave(0, 2);
    const f = g.createLinearGradient(0, y, 0, y + bh); f.addColorStop(0, c); f.addColorStop(1, dark(g, c, 0.4)); g.fillStyle = f; wave(Math.min(u * 0.14, bh * 0.25), 2.6);
  } else if (what === 'door') {
    const c = pick();
    g.beginPath(); g.moveTo(x, y + bh); g.lineTo(x, y + bw * 0.45); g.quadraticCurveTo(x, y, cx, y); g.quadraticCurveTo(x + bw, y, x + bw, y + bw * 0.45); g.lineTo(x + bw, y + bh); g.closePath();
    body(g, c, y, bh, u);
    const f = g.createRadialGradient(cx, y + bh * 0.62, 0, cx, y + bh * 0.62, bh * 0.6), [p, q, b] = rgb(g, light(g, c, 0.75));
    f.addColorStop(0, `rgba(${p},${q},${b},${0.8 + 0.2 * Math.sin(t * 3)})`); f.addColorStop(1, `rgba(${p},${q},${b},.1)`);
    g.fillStyle = f; slab(g, x + bw * 0.2, y + bh * 0.24, bw * 0.6, bh * 0.76, bw * 0.28); g.fill();
  } else if (what === 'flag') {
    const p = Math.max(2, bw * 0.12);
    g.fillStyle = INK; g.fillRect(x + p, y, p, bh);
    g.beginPath(); g.moveTo(x + p * 2, y + bh * 0.04); for (let i = 0; i <= 8; i++) g.lineTo(x + p * 2 + ((bw - p * 2) * i) / 8, y + bh * 0.06 + Math.sin(t * 5 - i * 0.7) * bh * 0.025); for (let i = 8; i >= 0; i--) g.lineTo(x + p * 2 + ((bw - p * 2) * i) / 8, y + bh * 0.68 + Math.sin(t * 5 - i * 0.7) * bh * 0.025); g.closePath();
    body(g, pick(), y, bh * 0.68, u * 0.7);
  } else {
    // A crate, or a plank.
    const c = pick(), e = Math.max(2, s * 0.13);
    slab(g, x, y, bw, bh, s * 0.1);
    body(g, c, y, bh, u);
    g.strokeStyle = dark(g, c, 0.4); g.lineWidth = Math.max(1, s * 0.05);
    g.beginPath();
    if (what === 'crate') { g.rect(x + e, y + e, bw - 2 * e, bh - 2 * e); g.moveTo(x + e, y + bh - e); g.lineTo(x + bw - e, y + e); } else for (let i = 1; i < bw / u; i++) { g.moveTo(x + i * u, y + bh * 0.1); g.lineTo(x + i * u, y + bh * 0.9); }
    g.stroke();
  }
  return true;
}

/** A shape's path, drawn by the player, filled and outlined as the rest. */
export const shape = (g: G, color: string, y: number, h: number, u: number): void => body(g, color, y, h, u);

/**
 * While `on`, whatever writes text on the canvas writes it with a dark edge, in a rounded face if its font names no file.
 * `glow`: and a soft shade round it, this deep, 0 to 1, so that it is read over any backdrop (a button is its own).
 * `size`: a title's size in pixels, in place of what its font says.
 */
export function ink(g: G, on: boolean, glow = 0, size = 0): void {
  const any = g as unknown as { fillText?: unknown };
  if (!on) { delete any.fillText; return; }
  const plain = CanvasRenderingContext2D.prototype.fillText;
  any.fillText = function (this: G, s: string, x: number, y: number, m?: number): void {
    const px = size || parseFloat(/([\d.]+)px/.exec(g.font)?.[1] ?? '12'), c = rgb(g, String(g.fillStyle));
    if (!g.font.includes('"')) g.font = `800 ${px}px "Arial Rounded MT Bold", "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
    // Dark text gets a light edge and a light shade.
    const lit = c[0] + c[1] + c[2] < 260;
    g.lineJoin = 'round';
    if (glow && s.trim()) {
      g.save();
      g.shadowColor = g.strokeStyle = lit ? `rgba(255,255,255,${glow})` : `rgba(20,14,38,${glow})`;
      g.shadowBlur = Math.min(26, Math.max(10, px * 0.5)) * (g.getTransform().a || 1);
      // A whole one is for words over a 3D view, whose sky may be of any light: a little wider.
      g.lineWidth = Math.max(glow < 1 ? 7 : 11, Math.min(px * 0.45, 9 + px * 0.1));
      g.strokeText(s, x, y, m);
      // Twice over a bright backdrop; once where something plays, which it must not hide.
      if (glow > 0.5) g.strokeText(s, x, y, m);
      g.restore();
    }
    g.strokeStyle = lit ? 'rgba(255,255,255,.75)' : INK;
    g.lineWidth = Math.max(2, px * 0.17);
    if (px > 26) { g.strokeText(s, x, y + px * 0.07, m); }
    g.strokeText(s, x, y, m);
    plain.call(g, s, x, y, m as number);
  };
}

// ---- Behind a 3D view: the same backdrop on a canvas of its own under the renderer's, which leaves clear what nothing is drawn on ----

/** `c`: what the page shows. `all`: a whole turn of the sky and the land in one wide picture, drawn once (`stood` says of what); the camera turning only slides it. */
interface Under { c: HTMLCanvasElement; all: HTMLCanvasElement; was: string; stood: string }
const under = new WeakMap<HTMLCanvasElement, Under>();
/** The wide picture is this much taller than the view, its horizon this far down it, so that it can also slide up and down; and at most so many pixels wide. */
const TALL = 1.4, LINE = 0.72, WIDEST = 4096;
/** The backdrop under a 3D canvas, or none (`a` null: hidden). `fov`: the camera's, in degrees from top to bottom. */
export function behind(over: HTMLCanvasElement, a: Art | null, w: World, yaw: number, top: number, fov: number): HTMLCanvasElement | null {
  let u = under.get(over);
  if (!a) { if (u) u.c.hidden = true; return null; }
  if (!u) { u = { c: document.createElement('canvas'), all: document.createElement('canvas'), was: '', stood: '' }; u.c.setAttribute('aria-hidden', 'true'); over.before(u.c); under.set(over, u); }
  const { c, all } = u, cw = over.clientWidth, ch = over.clientHeight, t = Math.floor(a.t * 20) / 20;
  c.hidden = false;
  if (!cw || !ch) return c;
  // A camera that looks far down would have its horizon over the top of the picture, and one colour behind it: kept in sight.
  top = Math.max(0.4, Math.min(LINE, top));
  const round = Math.round((Math.PI / Math.atan(Math.tan((fov * Math.PI) / 360) * (cw / ch))) * cw), stood = `${cw} ${ch} ${round} ${a.sky} ${a.low} ${a.land} ${a.lit} ${a.far} ${w.query('pos', 'box').length > 0}`, key = `${t} ${yaw.toFixed(2)} ${top.toFixed(3)} ${stood}`;
  if (key === u.was) return c;
  u.was = key;
  if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
  const none = (): null => null, high = Math.round(ch * TALL);
  if (u.stood !== stood) {
    u.stood = stood;
    const k = Math.min(1, WIDEST / round), g = ((all.width = Math.round(round * k)), (all.height = Math.round(high * k)), all.getContext('2d')!);
    g.scale(all.width / round, all.height / high);
    back(g, { ...a, t: 0 }, round, high, 0, 0, w, none, 1, 0, 0, { yaw: 0, top: LINE / TALL, round }, 'still');
  }
  const g = c.getContext('2d')!, x = -(((((yaw / 360) * round) % round) + round) % round), y = (top - LINE) * ch;
  g.drawImage(all, x, y, round, high);
  if (x + round < cw) g.drawImage(all, x + round, y, round, high);
  back(g, { ...a, t }, cw, ch, 0, 0, w, none, 1, 0, 0, { yaw, top, round }, 'drift');
  return c;
}
