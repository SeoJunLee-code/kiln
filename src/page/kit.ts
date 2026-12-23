// What a game of one file is given (src/page/guide.ts says it in words), the same in the browser (web/page.ts) and headless
// (src/page/judge.ts). The file runs again from its top for each new game. Nothing here reads a clock or a random number that is not the game's.
import type { Backend } from '../physics.ts';
import { Bodies, gap } from './bodies.ts';
import type { Body } from './bodies.ts';
import { rgba } from './color.ts';
import { cos, mathOf, PI, rows, sin } from './exact.ts';
import { fontOf, widthOf } from './letters.ts';
import type { Ready } from './words.ts';

export const KEYS = ['left', 'right', 'up', 'down', 'space', 'enter', 'escape', 'shift', 'tab', 'backspace', ...'abcdefghijklmnopqrstuvwxyz0123456789'];
export const keyOf = (key: string): string => ({ arrowleft: 'left', arrowright: 'right', arrowup: 'up', arrowdown: 'down', ' ': 'space' } as Record<string, string>)[key.toLowerCase()] ?? key.toLowerCase();

/** A thing in the 3D view, in metres, y up. `size` is that of its box; a round thing has the shape's name in `mesh`. */
export interface Solid { p: number[]; size: number[]; color: string; rot?: number[]; mesh?: string }
export interface Eye { at: number[]; look: number[]; fov: number; sky: string }
/** Meshes by name: [radius, height] pairs from the bottom up, turned round y. */
export type Meshes = Map<string, number[][]>;

export interface Io {
  /** A canvas's 2D context, or what stands for one. */
  ctx: CanvasRenderingContext2D;
  seed: number;
  store: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  beep?(freq: number, secs: number, type: string, loud: number): void;
  backend?: Backend;
  /** Called at every turn of a loop: false ends it, or it throws. */
  go?(): boolean;
  at?: Uint8Array;
}
export interface Mouse { x: number; y: number; on: boolean; hit: boolean; up: boolean }
export interface Check { name: string; run: (p: unknown) => void }

export const W = 960, H = 540;
const TAU = 2 * PI;
export const quat = (r: number[] | undefined): number[] | undefined => {
  if (!r || r.length === 4) return r;
  const [a, b, c] = r.map((v) => v / 2), [x, X, y, Y, z, Z] = [sin(a), cos(a), sin(b), cos(b), sin(c), cos(c)];
  // About x, then y, then z, as three.js turns by default (XYZ).
  return [x * Y * Z + X * y * z, X * y * Z - x * Y * z, X * Y * z + x * y * Z, X * Y * Z - x * y * z];
};
const UNIT = { ball: Array.from({ length: 13 }, (_, i) => [0.5 * sin((PI * i) / 12), -0.5 * cos((PI * i) / 12)]), tube: [[0, -0.5], [0.5, -0.5], [0.5, 0.5], [0, 0.5]] };

export class Kit {
  page = 'title';
  /** Steps since the program was opened, and since this page was. */
  ticks = 0; since = 0;
  solids: Solid[] = []; eye: Eye | undefined;
  meshes: Meshes = new Map(Object.entries(UNIT));
  bodies: Bodies;
  checks: Check[] = [];
  mouse: Mouse = { x: W / 2, y: H / 2, on: false, hit: false, up: false };
  /** Said by a button drawn in this step: its words and its box. */
  buttons: { label: string; x: number; y: number; w: number; h: number }[] = [];
  readonly names: Record<string, unknown>;
  readonly io: Io;
  readonly three: boolean;
  random: () => number;
  private down = new Set<string>(); private hits = new Set<string>();
  private timers: { at: number; run: () => void }[] = [];
  private game!: { new: () => void; fn: Record<string, () => void>; get: () => Record<string, unknown> };
  private before = 'title'; private asked: string | undefined; private inStep = false;

  constructor(src: Ready, io: Io, three: boolean, compiled?: Function) {
    this.io = io; this.three = three; this.random = rows(io.seed); this.bodies = new Bodies(io.backend, three);
    this.names = this.tools();
    const make = compiled ?? compile(src, this.names);
    this.game = make(...Object.values(this.names));
    this.open_(io.seed);
    if (!this.game.fn.draw) throw new Error('there is no function draw() (it draws the game while it is played)');
  }
  get state(): Record<string, unknown> { return this.game.get(); }
  has(page: string): boolean { return page in this.game.fn; }

  /** As the program is when it is opened: the same functions, so that a check which holds them goes on with the new game. */
  open_(seed: number): void { this.random = rows(seed); this.begin(); this.page = this.game.fn.title ? 'title' : 'play'; this.ticks = this.since = 0; this.before = 'title'; }
  private begin(): void { this.timers = []; this.checks = []; this.bodies.free(); this.bodies.gravity = this.three ? [0, -9.8, 0] : [0, 0, 0]; this.solids = []; this.eye = undefined; this.game.new(); }
  private open(page: string): void {
    const to = page === 'back' ? this.before : page;
    if (to !== 'play' && !this.has(to)) throw new Error(`go('${page}'): there is no function ${to}()`);
    if (page === 'play') this.begin();
    if (page !== 'back') this.before = this.page;
    this.page = to; this.since = 0;
  }

  /** One step of 1/60 s. `down`: the keys held now; `hit`: those that went down since the last step. */
  step(down: Iterable<string>, hit: Iterable<string>, mouse: Mouse): void {
    this.down = new Set(down); this.hits = new Set(hit); Object.assign(this.mouse, mouse);
    this.ticks++; this.since++; this.asked = undefined; this.inStep = true;
    const page = this.page, fn = this.game.fn;
    try {
      const due = this.timers.filter((t) => --t.at <= 0); this.timers = this.timers.filter((t) => t.at > 0);
      for (const t of due) t.run();
      if (page === 'play') { fn.step?.(); this.bodies.step(); } else this.paint(page);
      if (!this.asked && (page === 'title' || page === 'over') && this.hits.has('enter')) this.asked = 'play';
      if (this.asked) this.open(this.asked);
    } finally { this.inStep = false; }
  }
  /** The picture as it is now. A page other than the game itself is drawn as it goes, so only when it has just been opened. */
  draw(): void { if (this.page === 'play') this.paint('draw'); else if (!this.since) { const m = { ...this.mouse }, h = this.hits; this.mouse.hit = false; this.hits = new Set(); try { this.paint(this.page); } finally { Object.assign(this.mouse, m); this.hits = h; } } }
  private paint(name: string): void {
    const c = this.io.ctx; this.solids = []; this.eye = undefined; this.buttons = [];
    c.reset(); c.fillStyle = '#000';
    this.game.fn[name]();
  }
  free(): void { this.bodies.free(); }

  private tools(): Record<string, unknown> {
    const kit = this, c = this.io.ctx, key = (k: string): string => { const n = keyOf(String(k)); if (!KEYS.includes(n)) throw new Error(`'${k}' is no key (${KEYS.slice(0, 10).join(' ')} a..z 0..9)`); return n; };
    const num = (what: string, ...v: unknown[]): void => { for (const x of v) if (typeof x !== 'number' || !Number.isFinite(x)) throw new Error(`${what}: ${v.map(String).join(', ')} (a number is missing or not finite)`); };
    const rect = (x: number, y: number, w: number, h: number, color: string, round = 0): void => { num('rect', x, y, w, h); c.fillStyle = color; if (round) { c.beginPath(); c.roundRect(x, y, w, h, round); c.fill(); } else c.fillRect(x, y, w, h); };
    const circle = (x: number, y: number, r: number, color: string): void => { num('circle', x, y, r); c.fillStyle = color; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); c.fill(); };
    const poly = (points: number[][], color: string): void => { c.fillStyle = color; c.beginPath(); for (const [x, y] of points) { num('poly', x, y); c.lineTo(x, y); } c.closePath(); c.fill(); };
    const line = (x1: number, y1: number, x2: number, y2: number, width: number, color: string): void => { num('line', x1, y1, x2, y2, width); c.strokeStyle = color; c.lineWidth = width; c.lineCap = 'round'; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
    const text = (s: unknown, x: number, y: number, size = 24, color = '#fff', align: CanvasTextAlign = 'center'): void => { num('text', x, y, size); c.fillStyle = color; c.font = fontOf(size); c.textAlign = align; c.textBaseline = 'middle'; c.fillText(String(s), x, y); };
    const camera = (x: number, y: number, z: number, lx: number, ly: number, lz: number, fov = 60): void => { num('camera', x, y, z, lx, ly, lz, fov); kit.eye = { at: [x, y, z], look: [lx, ly, lz], fov, sky: kit.eye?.sky ?? '#101418' }; };
    const solid = (p: number[], size: number[], color: string, rot?: number[], mesh?: string): void => { num(mesh ?? 'box', ...p, ...size); kit.solids.push({ p, size, color, rot: quat(rot), mesh }); };
    const lathe = (x: number, y: number, z: number, profile: number[][], color: string, rot?: number[]): void => {
      const name = `lathe ${JSON.stringify(profile)}`, r = Math.max(...profile.map((p) => p[0])), lo = Math.min(...profile.map((p) => p[1])), hi = Math.max(...profile.map((p) => p[1]));
      if (!kit.meshes.has(name)) kit.meshes.set(name, profile);
      const q = quat(rot), m = (lo + hi) / 2, up = q ? [2 * (q[0] * q[1] - q[3] * q[2]) * m, (1 - 2 * (q[0] * q[0] + q[2] * q[2])) * m, 2 * (q[1] * q[2] + q[3] * q[0]) * m] : [0, m, 0];
      solid([x + up[0], y + up[1], z + up[2]], [2 * r, hi - lo, 2 * r], color, q, name);
    };
    const show = (b: Body, color = b.color ?? '#888'): void => {
      if (kit.three) { if (b.profile) lathe(b.x, b.y, b.z!, b.profile, color, b.rot); else if (b.r !== undefined) solid([b.x, b.y, b.z!], b.h === undefined ? [2 * b.r, 2 * b.r, 2 * b.r] : [2 * b.r, b.h, 2 * b.r], color, b.rot, b.h === undefined ? 'ball' : 'tube'); else solid([b.x, b.y, b.z!], [b.w!, b.h ?? b.w!, b.d ?? b.w!], color, b.rot); return; }
      if (b.r !== undefined) { circle(b.x, b.y, b.r, color); return; }
      c.save(); c.translate(b.x, b.y); c.rotate(b.angle);
      if (b.points) poly(b.points, color); else if (b.line) { c.strokeStyle = color; c.lineWidth = b.thick ?? 8; c.lineCap = c.lineJoin = 'round'; c.beginPath(); for (const [x, y] of b.line) c.lineTo(x, y); c.stroke(); } else rect(-b.w! / 2, -b.h! / 2, b.w!, b.h!, color);
      c.restore();
    };
    type Shape = { x: number; y: number; w?: number; h?: number; r?: number };
    const hits = (a: Shape, b: Shape): boolean => {
      if (a.r !== undefined && b.r !== undefined) return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < (a.r + b.r) ** 2;
      if (a.r !== undefined) { const dx = a.x - Math.max(b.x, Math.min(a.x, b.x + b.w!)), dy = a.y - Math.max(b.y, Math.min(a.y, b.y + b.h!)); return dx * dx + dy * dy < a.r * a.r; }
      return b.r !== undefined ? hits(b, a) : a.x < b.x + b.w! && b.x < a.x + a.w! && a.y < b.y + b.h! && b.y < a.y + a.h!;
    };
    const random = (a?: number, b?: number): number => (a === undefined ? kit.random() : b === undefined ? kit.random() * a : a + kit.random() * (b - a));
    /** What stands on a page: its name large, a bar of a colour if there is one, lines, and which key goes on. The maker's backdrop goes on behind it, dimmed. */
    const card = (head: unknown, bar?: string, ...lines: unknown[]): void => {
      const name = String(head).toUpperCase(), said = lines.filter((l) => l !== undefined && l !== '').map(String), last = kit.page === 'over', fit = (s: string, most: number): number => Math.min(most, (most * 800) / Math.max(1, widthOf(s, most)));
      const size = fit(name, 104), big = said.map((l, i) => fit(l, last && !i ? 52 : 25)), high = size + 26 + (bar ? 80 : 14) + big.reduce((h, z) => h + z * 1.5, 0) + 74;
      const dim = c.createLinearGradient(0, 0, 0, H); for (const [at, a] of [[0, 0.2], [0.25, 0.49], [0.75, 0.49], [1, 0.2]]) dim.addColorStop(at, `rgba(6,8,12,${a})`); c.fillStyle = dim; c.fillRect(0, 0, W, H);
      const put = (s: string, y: number, z: number, color: string): void => { text(s, W / 2, y + Math.max(1.5, z * 0.05), z, 'rgba(0,0,0,0.45)'); text(s, W / 2, y, z, color); };
      let y = (H - high) / 2; put(name, y + size * 0.55, size, '#f4f5f7'); y += size + 26; if (bar) { rect(W / 2 - 170, y, 340, 44, bar); y += 80; } else y += 14;
      said.forEach((l, i) => { put(l, y + big[i] * 0.5, big[i], last && !i ? '#ffffff' : '#cdd2d9'); y += big[i] * 1.5; });
      const lit = 175 + Math.round(80 * Math.abs(((kit.since / 45) % 2) - 1)), go = last ? 'Press Enter to play again' : kit.page === 'title' ? 'Press Enter to start' : ''; if (go) put(go, y + 44, 27, `rgb(${lit},${lit},${lit})`);
    };
    const record = (v?: number, low = false): number => { const had = kit.io.store.getItem('record'), old = had === null ? undefined : Number(had); if (v === undefined || (old !== undefined && (low ? old <= v : old >= v))) return old ?? 0; num('record', v); kit.io.store.setItem('record', String(v)); return v; };
    const maths = mathOf(() => kit.random()), page = Object.freeze({ get name() { return kit.page; }, get t() { return kit.since; } });
    return {
      W, H, ctx: c, Math: maths, localStorage: kit.io.store, mouse: kit.mouse, page,
      on: (k: string) => kit.down.has(key(k)), hit: (k: string) => kit.hits.has(key(k)),
      go: (to: string) => { if (kit.inStep) kit.asked = to; else kit.open(to); },
      after: (steps: number, run: () => void) => { num('after', steps); kit.timers.push({ at: Math.max(1, Math.round(steps)), run }); },
      random, pick: (a: unknown[]) => a[Math.floor(kit.random() * a.length)], shuffle: (a: unknown[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(kit.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; },
      clamp: (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v)), hits,
      rect, circle, poly, line, text, card, record,
      button: (label: string, x: number, y: number, w: number, h: number, color = '#444') => {
        rect(x, y, w, h, color, 8); const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)); text(label, x + w / 2, y + h / 2, Math.min(h * 0.45, 30), color.length === 7 && r * 0.3 + g * 0.6 + b * 0.1 > 130 ? '#000' : '#fff');
        kit.buttons.push({ label, x, y, w, h }); const m = kit.mouse; return m.hit && m.x >= x && m.x < x + w && m.y >= y && m.y < y + h;
      },
      beep: (freq = 440, secs = 0.1, type = 'square', loud = 0.15) => { num('beep', freq, secs); kit.io.beep?.(freq, secs, type, loud); },
      gravity: (x: number, y: number, z = 0) => { num('gravity', x, y, z); kit.bodies.gravity = [x, y, z]; }, body: (o: Partial<Body>) => kit.bodies.add(o), bodies: kit.bodies.list, show, gap,
      camera, sky: (color: string) => { if (!kit.three) { const [r, g, b] = rgba(color), shade = (k: number): string => `rgb(${[r, g, b].map((v) => Math.round(Math.min(255, v * k + (k > 1 ? 10 : 0)))).join()})`, f = c.createLinearGradient(0, 0, 0, H); f.addColorStop(0, shade(1.25)); f.addColorStop(1, shade(0.6)); c.fillStyle = f; c.fillRect(0, 0, W, H); return; } kit.eye = { at: [0, 2, 5], look: [0, 0, 0], fov: 60, ...kit.eye, sky: color }; },
      box: (x: number, y: number, z: number, w: number, h: number, d: number, color: string, rot?: number[]) => solid([x, y, z], [w, h, d], color, rot),
      ball: (x: number, y: number, z: number, r: number, color: string) => solid([x, y, z], [2 * r, 2 * r, 2 * r], color, undefined, 'ball'),
      tube: (x: number, y: number, z: number, r: number, h: number, color: string, rot?: number[]) => solid([x, y, z], [2 * r, h, 2 * r], color, rot, 'tube'), lathe,
      check: (name: string, run: (p: unknown) => void) => { kit.checks.push({ name, run }); },
      Date: undefined, performance: undefined, setTimeout: undefined, setInterval: undefined, requestAnimationFrame: undefined, window: undefined, document: undefined, addEventListener: undefined, fetch: undefined, process: undefined, globalThis: undefined,
      __go: kit.io.go ?? (() => true), __at: kit.io.at ?? new Uint8Array(1), __pow: (x: number, y: number): number => (typeof x === 'bigint' ? x ** y : maths.pow(x, y)),
    };
  }
}
/** The names a game finds, in the order its function takes them. */
export function compile(src: Ready, names: Record<string, unknown>): Function {
  return new Function(...Object.keys(names), `return(()=>{${src.body}})()\n//# sourceURL=game.js`);
}
/** The game's line of an error in it, or 0. `body` starts on the third line of the function as engines count it; the file is there twice. */
export function lineOf(e: unknown, src: Ready): number {
  const m = /game\.js:(\d+)/.exec((e as Error)?.stack ?? '') ?? /<anonymous>:(\d+)/.exec((e as Error)?.stack ?? '');
  if (!m) return 0;
  const n = Number(m[1]) - 3;
  return n > src.lines ? n - src.lines - 1 : n;
}
/** The words of the call an error came from in the game, as `hero.y < 90`: all that stands in its brackets. */
export function callOf(e: unknown, src: Ready): string {
  const m = /game\.js:(\d+):(\d+)/.exec((e as Error)?.stack ?? ''); if (!m) return '';
  const line = src.body.split('\n')[Number(m[1]) - 3] ?? '', from = line.indexOf('(', Number(m[2]) - 1); if (from < 0) return '';
  let deep = 0, i = from; for (; i < line.length; i++) { if ('([{'.includes(line[i])) deep++; else if (')]}'.includes(line[i]) && !--deep) break; }
  const said = line.slice(from + 1, i).replace(/__at\[\d+\]=1;|__go\(\)&&|__(?=pow)/g, '').trim(); return said.length > 90 ? `${said.slice(0, 88)}..` : said;
}
/** Everything a game holds, as text: equal text, the same game. What a body touched is left out, and what holds itself. */
export function stateOf(kit: Kit): string {
  const over: unknown[] = [];
  const text = (v: unknown): string => {
    if (typeof v === 'number') return Object.is(v, -0) ? '0' : String(v); if (typeof v === 'function') return 'f'; if (typeof v !== 'object' || !v) return typeof v === 'string' ? JSON.stringify(v) : String(v);
    if (over.includes(v)) return '^'; over.push(v);
    try { if (v instanceof Map || v instanceof Set) return `<${[...v].map(text).join()}>`; if (Array.isArray(v)) return `[${v.map(text).join()}]`; return `{${Object.entries(v).filter(([k]) => k !== 'hits' && k !== 'remove').map(([k, x]) => `${k}:${text(x)}`).join()}}`; } finally { over.pop(); }
  };
  return `${kit.page} ${text(kit.state)}`;
}
