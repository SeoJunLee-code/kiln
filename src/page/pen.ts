// A canvas's 2D context where there is no browser: it keeps what is painted as shapes, and tells which colour the player sees at each pixel.
// Not a picture to look at (that is Chrome's, from the same calls: `calls`), but the answer to "where is something red": what lies on top
// counts, edges are not smoothed, a letter is a row of thin strokes in its box, and a gradient counts as the mean of its colours.
import { cos, PI, sin } from './exact.ts';
import { H, W } from './kit.ts';
import type { Eye, Meshes, Solid } from './kit.ts';

type M = [number, number, number, number, number, number];
const ONE: M = [1, 0, 0, 1, 0, 0];
const NAMED: Record<string, string> = { black: '#000', white: '#fff', red: '#f00', green: '#008000', blue: '#00f', yellow: '#ff0', orange: '#ffa500', cyan: '#0ff', magenta: '#f0f', gray: '#808080', grey: '#808080', silver: '#c0c0c0', purple: '#800080', brown: '#a52a2a', pink: '#ffc0cb', gold: '#ffd700', lime: '#0f0', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', darkgray: '#a9a9a9', lightgray: '#d3d3d3', dimgray: '#696969', whitesmoke: '#f5f5f5', transparent: '#0000' };
const known = new Map<string, [number, number, number, number]>();
/** A colour as red, green, blue (0 to 255) and how solid it is (0 to 1). One this does not know is a grey. */
export function rgba(s: string): [number, number, number, number] {
  const had = known.get(s); if (had) return had;
  let out: [number, number, number, number] = [128, 128, 128, 1];
  const t = NAMED[s.trim().toLowerCase()] ?? s.trim().toLowerCase(), hex = /^#([\da-f]{3,8})$/.exec(t), f = /^(rgb|hsl)a?\(([^)]*)\)/.exec(t);
  if (hex) { const h = hex[1].length < 5 ? [...hex[1]].map((c) => c + c).join('') : hex[1]; out = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1) as typeof out; } else if (f) {
    const v = f[2].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? (parseFloat(x) / 100) * (f[1] === 'rgb' ? 255 : 1) : parseFloat(x))), a = v[3] === undefined ? 1 : /%\s*$/.test(f[2]) && f[1] === 'rgb' ? v[3] / 255 : v[3];
    if (f[1] === 'rgb') out = [v[0], v[1], v[2], a]; else { const [h, sat, l] = v, k = (n: number): number => (n + h / 30) % 12, g = (n: number): number => 255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))); out = [g(0), g(8), g(4), a]; }
  }
  known.set(s, out); return out;
}
/** Hue in degrees, and how far from grey (0 to 1). */
export const hueOf = ([r, g, b]: number[]): [number, number] => { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; return [d ? ((hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60) : 0, hi ? d / hi : 0]; };

/** Something to see: a colour's own number for each pixel (`ids`), and those colours. From `SOLID` up they are of the 3D view. */
export const SOLID = 2048;
interface Shape { subs: number[][]; id: number; odd?: boolean; clip?: number }
/** Words as they are on the screen, in its pixels: the middle of the box they take. */
export interface Said { text: string; x: number; y: number; w: number; h: number; color: string; /** The number of its colour. */ id: number }
/** Every call on the pen and every value set, to be done again on a real canvas. */
export type Call = [string, ...unknown[]];

/** How wide a letter is in a plain sans-serif, in its size. */
const wide = (c: string): number => (/[ilj.,:;'!|]/.test(c) ? 0.27 : /[ftrI ()[\]-]/.test(c) ? 0.33 : /[mwMW@%]/.test(c) ? 0.88 : /[A-Z]/.test(c) ? 0.68 : c > '\u2e80' ? 1 : 0.56);
const FIELDS = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'lineJoin', 'miterLimit', 'globalAlpha', 'font', 'textAlign', 'textBaseline', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'globalCompositeOperation', 'filter', 'lineDashOffset', 'letterSpacing', 'imageSmoothingEnabled', 'direction'] as const;
const FRESH: Record<string, unknown> = { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, globalAlpha: 1, font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, globalCompositeOperation: 'source-over', filter: 'none', lineDashOffset: 0, letterSpacing: '0px', imageSmoothingEnabled: true, direction: 'ltr' };

class Fade { stops: string[] = []; readonly n: number; private pen: Pen; constructor(pen: Pen, n: number) { this.pen = pen; this.n = n; } addColorStop(at: number, color: string): void { this.stops.push(color); this.pen.calls.push(['stop', this.n, at, color]); } }

export class Pen {
  readonly canvas = { width: W, height: H };
  calls: Call[] = []; shapes: Shape[] = []; said: Said[] = []; colors: string[] = [];
  private ids = new Uint16Array(W * H); private fresh = false;
  private clips: number[][][] = [];
  private state: Record<string, unknown> = { ...FRESH }; private m: M = ONE; private clipped: number | undefined;
  private stack: { state: Record<string, unknown>; m: M; clipped: number | undefined }[] = [];
  private subs: number[][] = []; private at: [number, number] = [0, 0]; private fades = 0;

  reset(): void { this.calls = [['reset']]; this.shapes = []; this.said = []; this.colors = []; this.clips = []; this.state = { ...FRESH }; this.m = ONE; this.clipped = undefined; this.stack = []; this.subs = []; this.fresh = false; this.fades = 0; }
  get(name: string): unknown { return this.state[name]; }
  set(name: string, v: unknown): void { this.state[name] = v; this.calls.push(['=', name, v instanceof Fade ? { fade: v.n } : v]); }
  save(): void { this.calls.push(['save']); this.stack.push({ state: { ...this.state }, m: this.m, clipped: this.clipped }); }
  restore(): void { this.calls.push(['restore']); const s = this.stack.pop(); if (s) { this.state = s.state; this.m = s.m; this.clipped = s.clipped; } }

  private to(x: number, y: number): [number, number] { const m = this.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  private by(n: M): void { const m = this.m; this.m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]; }
  translate(x: number, y: number): void { this.calls.push(['translate', x, y]); this.by([1, 0, 0, 1, x, y]); }
  scale(x: number, y: number): void { this.calls.push(['scale', x, y]); this.by([x, 0, 0, y, 0, 0]); }
  rotate(a: number): void { this.calls.push(['rotate', a]); this.by([cos(a), sin(a), -sin(a), cos(a), 0, 0]); }
  transform(...n: M): void { this.calls.push(['transform', ...n]); this.by(n); }
  setTransform(...n: M): void { const v = (typeof n[0] === 'object' && n[0] ? [(n[0] as { a: number }).a, (n[0] as { b: number }).b, (n[0] as { c: number }).c, (n[0] as { d: number }).d, (n[0] as { e: number }).e, (n[0] as { f: number }).f] : n.length ? n : ONE) as M; this.calls.push(['setTransform', ...v]); this.m = v; }
  getTransform(): object { const [a, b, c, d, e, f] = this.m; return { a, b, c, d, e, f }; }
  resetTransform(): void { this.calls.push(['resetTransform']); this.m = ONE; }

  beginPath(): void { this.calls.push(['beginPath']); this.subs = []; }
  private point(x: number, y: number): void { const p = this.to(x, y); if (!this.subs.length) this.subs.push([]); this.subs.at(-1)!.push(p[0], p[1]); this.at = [x, y]; }
  moveTo(x: number, y: number): void { this.calls.push(['moveTo', x, y]); this.subs.push([]); this.point(x, y); }
  lineTo(x: number, y: number): void { this.calls.push(['lineTo', x, y]); this.point(x, y); }
  closePath(): void { this.calls.push(['closePath']); const s = this.subs.at(-1); if (s && s.length > 2) { s.push(s[0], s[1]); this.subs.push([s[0], s[1]]); } }
  private round(x: number, y: number, rx: number, ry: number, turn: number, from: number, to: number, back = false): void {
    const full = 2 * PI; let d = to - from; if (!back && d >= full) d = full; else if (back && d <= -full) d = -full; else { d %= full; if (!back && d < 0) d += full; if (back && d > 0) d -= full; }
    const n = Math.max(4, Math.min(48, Math.ceil(Math.abs(d) * Math.sqrt(Math.max(rx, ry) * Math.max(Math.abs(this.m[0]) + Math.abs(this.m[1]), 0.01)) * 0.9))), c = cos(turn), s = sin(turn);
    for (let i = 0; i <= n; i++) { const a = from + (d * i) / n, px = rx * cos(a), py = ry * sin(a); this.point(x + px * c - py * s, y + px * s + py * c); }
  }
  arc(x: number, y: number, r: number, from: number, to: number, back = false): void { if (r < 0) throw new Error(`arc: a radius of ${r}`); this.calls.push(['arc', x, y, r, from, to, back]); this.round(x, y, r, r, 0, from, to, back); }
  ellipse(x: number, y: number, rx: number, ry: number, turn: number, from: number, to: number, back = false): void { if (rx < 0 || ry < 0) throw new Error(`ellipse: a radius of ${Math.min(rx, ry)}`); this.calls.push(['ellipse', x, y, rx, ry, turn, from, to, back]); this.round(x, y, rx, ry, turn, from, to, back); }
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void { this.calls.push(['arcTo', x1, y1, x2, y2, r]); this.point(x1, y1); this.at = [x1, y1]; }
  rect(x: number, y: number, w: number, h: number): void { this.calls.push(['rect', x, y, w, h]); this.box(x, y, w, h); }
  private box(x: number, y: number, w: number, h: number): void { this.subs.push([]); this.point(x, y); this.point(x + w, y); this.point(x + w, y + h); this.point(x, y + h); this.point(x, y); this.subs.push([...this.to(x, y)]); }
  roundRect(x: number, y: number, w: number, h: number, r: number | number[] = 0): void {
    this.calls.push(['roundRect', x, y, w, h, r]); const q = Math.min(Array.isArray(r) ? r[0] : r, Math.abs(w) / 2, Math.abs(h) / 2); this.subs.push([]);
    this.round(x + w - q, y + q, q, q, 0, -PI / 2, 0); this.round(x + w - q, y + h - q, q, q, 0, 0, PI / 2); this.round(x + q, y + h - q, q, q, 0, PI / 2, PI); this.round(x + q, y + q, q, q, 0, PI, 1.5 * PI); const s = this.subs.at(-1)!; s.push(s[0], s[1]);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void { this.calls.push(['quadraticCurveTo', cx, cy, x, y]); const [a, b] = this.at; for (let i = 1; i <= 10; i++) { const t = i / 10, u = 1 - t; this.point(u * u * a + 2 * u * t * cx + t * t * x, u * u * b + 2 * u * t * cy + t * t * y); } }
  bezierCurveTo(c1: number, d1: number, c2: number, d2: number, x: number, y: number): void { this.calls.push(['bezierCurveTo', c1, d1, c2, d2, x, y]); const [a, b] = this.at; for (let i = 1; i <= 14; i++) { const t = i / 14, u = 1 - t; this.point(u * u * u * a + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t * t * t * x, u * u * u * b + 3 * u * u * t * d1 + 3 * u * t * t * d2 + t * t * t * y); } }

  /** The number of the colour a style paints with; -1: it cannot be seen. */
  private ink(style: unknown): number {
    const s = style instanceof Fade ? mean(style.stops) : String(style), c = rgba(s);
    if (c[3] * (this.state.globalAlpha as number) < 0.5 || this.state.globalCompositeOperation !== 'source-over') return -1;
    let i = this.colors.indexOf(s); if (i < 0) i = this.colors.push(s) - 1; return i + 1;
  }
  private put(subs: number[][], style: unknown, odd?: boolean): void {
    for (const s of subs) for (const v of s) if (!Number.isFinite(v)) throw new Error('something is drawn at a place that is not a number (NaN)');
    const id = this.ink(style); this.fresh = false; if (id > 0) this.shapes.push({ subs, id, odd, clip: this.clipped });
  }
  fill(rule?: string): void { this.calls.push(rule ? ['fill', rule] : ['fill']); this.put(this.subs.map((s) => s.slice()), this.state.fillStyle, rule === 'evenodd'); }
  clip(rule?: string): void { this.calls.push(rule ? ['clip', rule] : ['clip']); this.clips.push(this.subs.map((s) => s.slice())); this.clipped = this.clips.length - 1; }
  stroke(): void {
    this.calls.push(['stroke']); const k = Math.sqrt(Math.abs(this.m[0] * this.m[3] - this.m[1] * this.m[2])), w = Math.max(1, (this.state.lineWidth as number) * k) / 2, cap = this.state.lineCap !== 'butt';
    for (const s of this.subs) for (let i = 0; i + 3 < s.length; i += 2) {
      const [x1, y1, x2, y2] = s.slice(i, i + 4), l = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2) || 1, dx = ((x2 - x1) / l) * w, dy = ((y2 - y1) / l) * w, e = cap || i > 0 ? 0.7 : 0, f = cap || i + 5 < s.length ? 0.7 : 0;
      this.put([[x1 - dy - dx * e, y1 + dx - dy * e, x2 - dy + dx * f, y2 + dx + dy * f, x2 + dy + dx * f, y2 - dx + dy * f, x1 + dy - dx * e, y1 - dx - dy * e]], this.state.strokeStyle);
    }
  }
  private quad(x: number, y: number, w: number, h: number): number[] { return [...this.to(x, y), ...this.to(x + w, y), ...this.to(x + w, y + h), ...this.to(x, y + h)]; }
  fillRect(x: number, y: number, w: number, h: number): void { this.calls.push(['fillRect', x, y, w, h]); this.put([this.quad(x, y, w, h)], this.state.fillStyle); }
  strokeRect(x: number, y: number, w: number, h: number): void { this.calls.push(['strokeRect', x, y, w, h]); const n = this.calls.length, was = this.subs; this.subs = []; this.box(x, y, w, h); this.stroke(); this.subs = was; this.calls.length = n; }
  clearRect(x: number, y: number, w: number, h: number): void { this.calls.push(['clearRect', x, y, w, h]); this.shapes.push({ subs: [this.quad(x, y, w, h)], id: 0 }); }
  setLineDash(d: number[]): void { this.calls.push(['setLineDash', d]); }
  getLineDash(): number[] { return []; }
  createLinearGradient(...a: number[]): Fade { this.calls.push(['linear', ++this.fades, ...a]); return new Fade(this, this.fades); }
  createRadialGradient(...a: number[]): Fade { this.calls.push(['radial', ++this.fades, ...a]); return new Fade(this, this.fades); }
  createConicGradient(...a: number[]): Fade { this.calls.push(['conic', ++this.fades, ...a]); return new Fade(this, this.fades); }
  private get size(): number { return parseFloat(/([\d.]+)px/.exec(this.state.font as string)?.[1] ?? '10'); }
  measureText(s: string): object { const w = [...String(s)].reduce((a, c) => a + wide(c), 0) * this.size, z = this.size; return { width: w, actualBoundingBoxAscent: z * 0.73, actualBoundingBoxDescent: z * 0.2, fontBoundingBoxAscent: z * 0.9, fontBoundingBoxDescent: z * 0.22, actualBoundingBoxLeft: 0, actualBoundingBoxRight: w }; }
  fillText(s: unknown, x: number, y: number, most?: number): void { this.calls.push(most === undefined ? ['fillText', String(s), x, y] : ['fillText', String(s), x, y, most]); this.write(String(s), x, y, this.state.fillStyle); }
  strokeText(s: unknown, x: number, y: number): void { this.calls.push(['strokeText', String(s), x, y]); }
  private write(s: string, x: number, y: number, style: unknown): void {
    const z = this.size, w = (this.measureText(s) as { width: number }).width, al = this.state.textAlign, base = this.state.textBaseline;
    let at = al === 'center' ? x - w / 2 : al === 'right' || al === 'end' ? x - w : x; const top = base === 'middle' ? y - z * 0.36 : /top|hanging/.test(base as string) ? y + z * 0.1 : base === 'bottom' ? y - z * 0.92 : y - z * 0.72;
    const mid = this.to(at + w / 2, top + z * 0.36), k = Math.abs(this.m[0]) + Math.abs(this.m[1]);
    if (!s.trim()) return;
    const id = this.ink(style); if (id > 0) this.said.push({ id, text: s, x: mid[0], y: mid[1], w: w * k, h: z * 0.72 * k, color: String(style) });
    const strokes: number[][] = [];
    for (const c of s) { const a = wide(c) * z; if (c.trim()) { const t = Math.max(1, z * 0.09); strokes.push(this.quad(at + a * 0.12, top, t, z * 0.72)); if (a > z * 0.3) strokes.push(this.quad(at + a * 0.72, top, t, z * 0.72)); } at += a; }
    if (strokes.length) this.put(strokes, style);
  }
  drawImage(): void { throw new Error('drawImage: a game of one file has no pictures of its own: draw with shapes'); }
  createPattern(): void { throw new Error('createPattern: not here: draw with shapes'); }
  getImageData(): void { throw new Error('getImageData: the game cannot read its own screen'); }
  isPointInPath(): boolean { throw new Error('isPointInPath: use hits(a, b)'); }

  /** The number of the colour seen at each pixel: 0 none, n: colors[n - 1]; the 3D view's solids below what is painted, SOLID + n: solids[n]. */
  look(solids: Solid[], eye: Eye | undefined, meshes: Meshes): Uint16Array {
    if (this.fresh) return this.ids;
    const ids = this.ids; ids.fill(0);
    if (eye) render(ids, solids, eye, meshes);
    const masks = new Map<number, Uint8Array>();
    for (const s of this.shapes) {
      let mask: Uint8Array | undefined;
      if (s.clip !== undefined) { mask = masks.get(s.clip); if (!mask) { mask = new Uint8Array(W * H); scan(this.clips[s.clip], false, (y, a, b) => mask!.fill(1, y * W + a, y * W + b)); masks.set(s.clip, mask); } }
      if (mask) scan(s.subs, !!s.odd, (y, a, b) => { for (let i = y * W + a; i < y * W + b; i++) if (mask![i]) ids[i] = s.id; }); else scan(s.subs, !!s.odd, (y, a, b) => ids.fill(s.id, y * W + a, y * W + b));
    }
    this.fresh = true; return ids;
  }
  /** The words a player can read now: within the view by more than half, and not painted over. After look(). */
  read(): Said[] {
    return this.said.filter((s) => {
      const [a, b, c, d] = [Math.max(0, Math.floor(s.x - s.w / 2)), Math.max(0, Math.floor(s.y - s.h / 2)), Math.min(W, Math.ceil(s.x + s.w / 2)), Math.min(H, Math.ceil(s.y + s.h / 2))];
      if (c - a <= s.w / 2 || d - b <= s.h / 2) return false; let n = 0; for (let y = b; y < d; y++) for (let i = y * W + a; i < y * W + c; i++) if (this.ids[i] === s.id) n++; return n > 0.04 * (c - a) * (d - b);
    });
  }
  /** The middle of the one shape that a patch is, not rounded to pixels. */
  middle(s: Spot): number[] | undefined {
    for (const { subs } of this.shapes) { let [a, b, c, d] = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of subs) for (let i = 0; i < q.length; i += 2) { a = Math.min(a, q[i]); c = Math.max(c, q[i]); b = Math.min(b, q[i + 1]); d = Math.max(d, q[i + 1]); } if (Math.abs(a - s.x) < 1 && Math.abs(b - s.y) < 1 && Math.abs(c - s.x - s.w) < 1 && Math.abs(d - s.y - s.h) < 1) return [(a + c) / 2, (b + d) / 2]; }
    return undefined;
  }
  /** Something else than this pen changed what is to be seen (the solids). */
  stale(): void { this.fresh = false; }
  /** What was painted is what was there before. */
  keep(): void { this.fresh = true; }
}
for (const f of FIELDS) Object.defineProperty(Pen.prototype, f, { get(this: Pen) { return this.get(f); }, set(this: Pen, v) { this.set(f, v); } });

function mean(stops: string[]): string { const c = stops.map(rgba); return c.length ? `rgba(${[0, 1, 2, 3].map((i) => { const v = c.reduce((a, x) => a + x[i], 0) / c.length; return i < 3 ? Math.round(v) : v; }).join(',')})` : '#000'; }

/** The runs of pixels whose middle is inside the outline, row by row. */
function scan(subs: number[][], odd: boolean, run: (y: number, from: number, to: number) => void): void {
  // A box that stands straight is most of what is drawn.
  if (subs.length === 1 && subs[0].length === 8) { const [a, b, c, d, e, f, g, h] = subs[0]; if (b === d && c === e && f === h && a === g) { const x0 = Math.max(0, Math.ceil(Math.min(a, c) - 0.5)), x1 = Math.min(W, Math.ceil(Math.max(a, c) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(b, f) - 0.5)), y1 = Math.min(H, Math.ceil(Math.max(b, f) - 0.5)); if (x1 > x0) for (let y = y0; y < y1; y++) run(y, x0, x1); return; } }
  let lo = Infinity, hi = -Infinity;
  for (const s of subs) for (let i = 1; i < s.length; i += 2) { if (s[i] < lo) lo = s[i]; if (s[i] > hi) hi = s[i]; }
  const y0 = Math.max(0, Math.ceil(lo - 0.5)), y1 = Math.min(H, Math.ceil(hi - 0.5)); if (!(y1 > y0)) return;
  const rows: number[][] = Array.from({ length: y1 - y0 }, () => []);
  for (const s of subs) for (let i = 0, n = s.length; i < n && n > 4; i += 2) {
    const x1 = s[i], b1 = s[i + 1], x2 = s[(i + 2) % n], b2 = s[(i + 3) % n]; if (b1 === b2) continue;
    const down = b1 < b2, top = down ? b1 : b2, end = down ? b2 : b1, k = (x2 - x1) / (b2 - b1);
    for (let y = Math.max(y0, Math.ceil(top - 0.5)), last = Math.min(y1, Math.ceil(end - 0.5)); y < last; y++) rows[y - y0].push(x1 + (y + 0.5 - b1) * k, down ? 1 : -1);
  }
  for (let r = 0; r < rows.length; r++) {
    const e = rows[r], n = e.length / 2; if (n < 2) continue;
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => e[2 * a] - e[2 * b]);
    let wind = 0;
    for (let i = 0; i < n - 1; i++) { wind += odd ? 1 : e[2 * order[i] + 1]; if (odd ? wind % 2 : wind) { const a = Math.max(0, Math.ceil(e[2 * order[i]] - 0.5)), b = Math.min(W, Math.ceil(e[2 * order[i + 1]] - 0.5)); if (b > a) run(r + y0, a, b); } }
  }
}

const SIDES = 14;
const shapesOf = new WeakMap<number[][], number[][][]>();
const CUBE = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]].map((f) => f.map((p) => p.map((v) => v / 2)));
/** A turned outline as faces in the box from -1/2 to 1/2. */
export function facesOf(profile: number[][], sides = SIDES): number[][][] {
  const had = sides === SIDES ? shapesOf.get(profile) : undefined; if (had) return had;
  const r = Math.max(...profile.map((p) => p[0])) || 1, lo = Math.min(...profile.map((p) => p[1])), hi = Math.max(...profile.map((p) => p[1])), out: number[][][] = [];
  const at = (p: number[], i: number): number[] => { const a = (2 * PI * i) / sides; return [(p[0] / r / 2) * cos(a), (p[1] - lo) / (hi - lo || 1) - 0.5, (p[0] / r / 2) * sin(a)]; };
  for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i < sides; i++) out.push([at(profile[k], i), at(profile[k + 1], i), at(profile[k + 1], i + 1), at(profile[k], i + 1)]);
  if (sides === SIDES) shapesOf.set(profile, out); return out;
}
/** The eye's own axes, and a point as the screen has it: x and y in pixels, then how far in front. */
export function view(eye: Eye): (p: number[]) => [number, number, number] {
  const f = [0, 1, 2].map((i) => eye.look[i] - eye.at[i]), fl = Math.sqrt(f[0] ** 2 + f[1] ** 2 + f[2] ** 2) || 1; f.forEach((v, i) => { f[i] = v / fl; });
  let r = [-f[2], 0, f[0]]; const rl = Math.sqrt(r[0] ** 2 + r[2] ** 2); r = rl < 1e-9 ? [1, 0, 0] : r.map((v) => v / rl);
  const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], half = (eye.fov * PI) / 360, k = (H / 2) * (cos(half) / sin(half));
  return (p) => { const d = [p[0] - eye.at[0], p[1] - eye.at[1], p[2] - eye.at[2]], z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; return [W / 2 + (k * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2])) / z, H / 2 - (k * (d[0] * u[0] + d[1] * u[1] + d[2] * u[2])) / z, z]; };
}
const depth = new Float32Array(W * H);
/** The solids as the eye sees them, nearest first: which one is at each pixel. */
function render(ids: Uint16Array, solids: Solid[], eye: Eye, meshes: Meshes): void {
  depth.fill(0); const see = view(eye), NEAR = 0.05, half = (eye.fov * PI) / 360, slope = sin(half) / cos(half);
  solids.forEach((s, n) => {
    // Wholly behind the eye, or beside what it sees: a ball round the thing is.
    const [mx, my, mz] = see(s.p), big = Math.sqrt(s.size[0] ** 2 + s.size[1] ** 2 + s.size[2] ** 2) / 2;
    if (mz < NEAR - big) return;
    if (mz > big + NEAR) { const k = H / 2 / slope / mz, r = (big * k * Math.sqrt(1 + slope * slope * (W * W / H / H + 1)) * mz) / (mz - big) + 2; if (mx + r < 0 || mx - r > W || my + r < 0 || my - r > H) return; }
    const q = s.rot, faces = s.mesh ? facesOf(meshes.get(s.mesh)!) : CUBE, [sx, sy, sz] = s.size, [px, py, pz] = s.p;
    const put = (p: number[]): number[] => { let x = p[0] * sx, y = p[1] * sy, z = p[2] * sz; if (q) { const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); x += q[3] * tx + q[1] * tz - q[2] * ty; y += q[3] * ty + q[2] * tx - q[0] * tz; z += q[3] * tz + q[0] * ty - q[1] * tx; } return [x + px, y + py, z + pz]; };
    for (const face of faces) {
      const pts = face.map(put); let v = pts.map(see), behind = 0; for (const p of v) if (p[2] < NEAR) behind++;
      if (behind === v.length) continue;
      if (behind) { const cut: number[][] = []; pts.forEach((p, i) => { const j = (i + 1) % pts.length, a = v[i][2], b = v[j][2]; if (a >= NEAR) cut.push(p); if ((a >= NEAR) !== (b >= NEAR)) { const t = (NEAR - a) / (b - a); cut.push(p.map((w, k) => w + (pts[j][k] - w) * t)); } }); v = cut.map(see); }
      for (let i = 1; i + 1 < v.length; i++) triangle(ids, v[0], v[i], v[i + 1], SOLID + n);
    }
  });
}
function triangle(ids: Uint16Array, a: number[], b: number[], c: number[], id: number): void {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-9) return;
  const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(H, Math.ceil(Math.max(a[1], b[1], c[1]) - 0.5)), ia = 1 / a[2], ib = 1 / b[2], ic = 1 / c[2];
  const dx = ((ib - ia) * (c[1] - a[1]) - (ic - ia) * (b[1] - a[1])) / area, dy = ((ic - ia) * (b[0] - a[0]) - (ib - ia) * (c[0] - a[0])) / area, P = [a, b, c];
  for (let y = y0; y < y1; y++) {
    let lo = Infinity, hi = -Infinity; const m = y + 0.5;
    for (let i = 0; i < 3; i++) { const p = P[i], q = P[(i + 1) % 3]; if ((p[1] <= m) === (q[1] <= m)) continue; const x = p[0] + ((m - p[1]) * (q[0] - p[0])) / (q[1] - p[1]); if (x < lo) lo = x; if (x > hi) hi = x; }
    const x0 = Math.max(0, Math.ceil(lo - 0.5)), x1 = Math.min(W, Math.ceil(hi - 0.5));
    let d = ia + (x0 + 0.5 - a[0]) * dx + (m - a[1]) * dy;
    for (let x = x0, i = y * W + x0; x < x1; x++, i++, d += dx) if (d > depth[i]) { depth[i] = d; ids[i] = id; }
  }
}

export interface Spot { x: number; y: number; w: number; h: number; /** Its middle. */ cx: number; cy: number; /** Pixels. */ n: number }
/** Whether a painted colour is the one asked for: the same to the eye. In the 3D view light changes how bright it is, not its hue. */
export function same(color: string, asked: string, solid: boolean): boolean {
  const a = rgba(color), b = rgba(asked);
  if (!solid) return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= 40;
  const [h, s] = hueOf(a), [H2, S2] = hueOf(b); if (S2 < 0.25) return s < 0.25 && Math.abs(Math.max(...a.slice(0, 3)) - Math.max(...b.slice(0, 3))) < 60;
  const d = Math.abs(h - H2); return s > 0.4 && Math.min(d, 360 - d) < 12;
}
/** The patches of pixels for which `is` holds, from left to right. Specks under 12 pixels are left out. */
export function spots(ids: Uint16Array, is: (id: number) => boolean, area = [0, 0, W, H]): Spot[] {
  const yes = new Map<number, boolean>(), test = (id: number): boolean => { let v = yes.get(id); if (v === undefined) yes.set(id, v = is(id)); return v; };
  const runs: number[][] = [], up: number[] = [], root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const [ax, ay] = [Math.max(0, Math.round(area[0])), Math.max(0, Math.round(area[1]))], bx = Math.min(W, Math.round(area[0] + area[2])), by = Math.min(H, Math.round(area[1] + area[3]));
  let before = 0, begun = 0;
  for (let y = ay; y < by; y++) {
    const start = runs.length; let p = before;
    for (let x = ax, i = y * W + ax; x < bx;) {
      const id = ids[i]; let e = x + 1, j = i + 1; const on = test(id); while (e < bx && (ids[j] === id || test(ids[j]) === on)) { e++; j++; }
      if (on) { const n = runs.push([y, x, e]) - 1; up.push(n); while (p < begun && runs[p][2] < x) p++; for (let q = p; q < begun && runs[q][1] <= e; q++) up[root(q)] = root(n); }
      x = e; i = j;
    }
    before = start; begun = runs.length;
  }
  const by2 = new Map<number, number[]>();
  runs.forEach(([y, a, b], i) => { const r = root(i), o = by2.get(r); if (o) { o[0] = Math.min(o[0], a); o[2] = Math.max(o[2], b); o[3] = y + 1; o[4] += b - a; } else by2.set(r, [a, y, b, y + 1, b - a]); });
  return [...by2.values()].filter((o) => o[4] >= 12).map(([x, y, r, b, n]) => ({ x, y, w: r - x, h: b - y, cx: (x + r) / 2, cy: (y + b) / 2, n })).sort((a, b) => a.x - b.x || a.y - b.y);
}
