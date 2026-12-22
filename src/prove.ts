// kiln prove: judge a game by its spec's screen checks, without a person and without a browser.
//
// A check is written once per spec, from the spec alone, as a small TypeScript module. It
// cannot see the game's entities or components: only what a person has, keys and the mouse
// going in, and what the screen shows coming out (src/screen.ts, held to the real picture by
// tests/screen.test.ts). The engine plays the game the way the player page does — the same
// keys, the player's own keys (P pauses the page, R restarts it, M mutes), clicks that only
// reach buttons, scenes that open 0.6 s after a trigger asks — and, being deterministic and
// cheap to copy, it can try many plays where a person tries one: a check asks for a play that
// makes something show (`search`) and gets one, or the word that none was found in the range
// it was given. Every verdict carries what was done, tick by tick, and the state hash it led to:
// `kiln prove --replay` plays it again, and each scene's part runs with `kiln run --input`.
//
// docs/PROVE-2026-12-09.ko.md: the design, the check format, what was measured.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ONE } from './fx.ts';
import { cloneWorld } from './solve.ts';
import { listen, meant } from './letters.ts';
import { startScene } from './gamemap.ts';
import { loadMods } from './load.ts';
import { freeLink, loadBackend, physicsOf, restoreLink, saveLink } from './physics.ts';
import type { SavedLink } from './physics.ts';
import type { Mods } from './run.ts';
import { kept, parseScene, take } from './scene.ts';
import { at as seenAt, boundsOf, colorIn, css, rgbOf, screenOf } from './screen.ts';
import { decodePng } from './png.ts';
import type { Bounds, Item, Screen, View, Pointer } from './screen.ts';
import { hash, parseInput, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import type { World } from './world.ts';
import './nav.ts';
import './round.ts';
import './rules.ts';
import './car.ts';
import './clips.ts';
import { arrive, back, more, stored, write } from './stay.ts';
import type { Store } from './stay.ts';

/** The player page's keys (web/player.ts KEYS; tests/prove.test.ts holds the two the same). */
export const KEYS: Record<string, string> = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  a: 'left', d: 'right', w: 'up', s: 'down', z: 'a', ' ': 'a', x: 'b', Enter: 'enter',
};
/**
 * Which player page the model follows. 'v2' (the default) is the page since #146 (2026-12-09):
 * every key reaches the game, as its action and by its own name (src/sim.ts KEY_NAMES); the page
 * takes none (pause, restart and mute are its buttons); the pointer and the mouse button are input
 * for a game whose scripts read them; a key let go in the tick it went down is let go at the next.
 * 'v1' is the page before it (2026-12-03 to 12-09), which the pilot games were made and judged with:
 * only the table above reaches the game, and P, R, M are the page's.
 */
export type Page = 'v1' | 'v2';
export const KEYS_V2: Record<string, string> = { ...KEYS, b: 'b' };
/** The page's own names for keys that are not letters (web/player.ts NAMED). */
export const NAMED: Record<string, string> = { ' ': 'space', Escape: 'escape', Tab: 'tab', Shift: 'shift', Backspace: 'backspace', Delete: 'delete', '-': 'minus', '_': 'minus', '+': 'plus', '=': 'plus', ',': 'comma', '.': 'period', '/': 'slash' };
const named = (key: string): string | undefined => NAMED[key] ?? (/^[c-zC-Z0-9]$/.test(key) ? key.toLowerCase() : undefined);

/** Names a check may use for a key, besides the browser's own (KeyboardEvent.key). */
const ALIAS: Record<string, string> = { Space: ' ', Spacebar: ' ', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Esc: 'Escape', Return: 'Enter', Minus: '-', Plus: '+' };
/** After a trigger asks for another scene the page waits this long, then opens it (player.ts). */
const LEAVE_MS = 600;

// ---------------------------------------------------------------- the game

interface SceneFile { file: string; text: string; mods: Mods; mouse: boolean }
/** A game folder, read once. */
export class Game {
  scenes = new Map<string, SceneFile>();
  dir: string;
  entry: string;
  private looks = new Map<string, { color: string; grid?: string[] } | undefined>();
  /** A picture's main colour, read once from the game folder (src/screen.ts ImageLook). */
  look = (path: string): { color: string; grid?: string[] } | undefined => {
    if (!this.looks.has(path)) this.looks.set(path, imageLook(join(this.dir, path)));
    return this.looks.get(path);
  };
  /** Warnings and errors `kiln check` gives for the folder: what starting it would print. */
  warnings: string[] = [];
  problems: string[] = [];
  constructor(dir: string, entry: string) { this.dir = dir; this.entry = entry; }
  static async open(dir: string, entry?: string): Promise<Game> {
    const files = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort();
    if (!files.length) throw new Error(`no .kiln scene in ${dir}`);
    // Where the game starts, as `kiln play DIR` starts it: kiln.json's scene, else the folder's first.
    const start = startScene(dir);
    if (!entry && start.error) throw new Error(start.error);
    const g = new Game(dir, entry ?? start.scene!);
    // What `kiln check` says of the folder: its warnings are what a person starting it would be shown.
    const { command } = await import('./commands.ts');
    const checked = await command('check', { file: dir });
    g.warnings = checked.text.split('\n').filter((l) => /^W /.test(l));
    if (checked.code === 2) g.problems = checked.text.split('\n').filter((l) => /^E /.test(l));
    for (const f of files) {
      const text = readFileSync(join(dir, f), 'utf8');
      await loadBackend(physicsOf(text), f, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
      // The page sends the pointer and the mouse button only to a game whose scripts read them (v2).
      const mouse = [...text.matchAll(/^use\s+(\S+)\s*$/gm)].some((m) => { try { return /\bpointer\b|['"`]mouse['"`]/.test(readFileSync(join(dir, m[1]), 'utf8')); } catch { return false; } });
      g.scenes.set(f, { file: f, text, mods: await loadMods(text, join(dir, f)), mouse });
    }
    return g;
  }
}

/**
 * A picture's main colour as a person sees it from afar: the colour seen at most points of an
 * SVG (rect, circle, ellipse; a polygon or path by its box; later shapes over earlier), or a PNG's
 * mean colour over its opaque pixels. Undefined when the file cannot be read.
 */
export function imageLook(file: string): { color: string; grid?: string[] } | undefined {
  let bytes: Buffer;
  try { bytes = readFileSync(file); } catch { return undefined; }
  if (/\.png$/i.test(file)) {
    try {
      const p = decodePng(bytes);
      const mean = (x0: number, y0: number, x1: number, y1: number): string => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * p.width + x) * 4; if (p.rgba[i + 3] > 127) { r += p.rgba[i]; g += p.rgba[i + 1]; b += p.rgba[i + 2]; n++; } }
        if (!n) return 'transparent';
        const h = (v: number): string => Math.round(v / n).toString(16).padStart(2, '0');
        return `#${h(r)}${h(g)}${h(b)}`;
      };
      const grid: string[] = [];
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
        const x0 = Math.floor((i * p.width) / 16), y0 = Math.floor((j * p.height) / 16);
        grid.push(mean(x0, y0, Math.max(x0 + 1, Math.floor(((i + 1) * p.width) / 16)), Math.max(y0 + 1, Math.floor(((j + 1) * p.height) / 16))));
      }
      return { color: mean(0, 0, p.width, p.height), grid };
    } catch { return undefined; }
  }
  if (!/\.svg$/i.test(file)) return undefined;
  // Sampled on a 16 x 16 grid over the view box: at each point the last shape that covers it (a
  // later shape is drawn over an earlier one); the colour seen at most points wins.
  const text = bytes.toString('utf8'), vb = /viewBox\s*=\s*["']([^"']+)["']/.exec(text)?.[1].trim().split(/[\s,]+/).map(Number);
  const [vx, vy, vw, vh] = vb && vb.length === 4 ? vb : [0, 0, Number(/\swidth\s*=\s*["']?([\d.]+)/.exec(text)?.[1] ?? 100), Number(/\sheight\s*=\s*["']?([\d.]+)/.exec(text)?.[1] ?? 100)];
  const shapes: { c: string; hit: (x: number, y: number) => boolean }[] = [];
  for (const m of text.matchAll(/<(rect|circle|ellipse|polygon|path)\b([^>]*)>/g)) {
    const at = (n: string, d = NaN): number => { const v = Number(new RegExp(`\\s${n}\\s*=\\s*["']?(-?[\\d.]+)`).exec(m[2])?.[1]); return Number.isFinite(v) ? v : d; };
    const fill = /\sfill\s*=\s*["']([^"']+)["']/.exec(m[2])?.[1] ?? /fill\s*:\s*([^;"']+)/.exec(m[2])?.[1] ?? 'black';
    if (fill === 'none' || fill === 'transparent') continue;
    const c = css(fill.trim());
    if (m[1] === 'rect') { const x = at('x', 0), y = at('y', 0), w = at('width', vw), h = at('height', vh); shapes.push({ c, hit: (px, py) => px >= x && px < x + w && py >= y && py < y + h }); }
    else if (m[1] === 'circle') { const cx = at('cx', 0), cy = at('cy', 0), r = at('r', 0); shapes.push({ c, hit: (px, py) => (px - cx) ** 2 + (py - cy) ** 2 <= r * r }); }
    else if (m[1] === 'ellipse') { const cx = at('cx', 0), cy = at('cy', 0), rx = at('rx', 0), ry = at('ry', 0); shapes.push({ c, hit: (px, py) => rx > 0 && ry > 0 && ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 <= 1 }); }
    else {
      // A polygon or path: the box of its numbers (a path's commands are not followed).
      const nums = (/\s(?:points|d)\s*=\s*["']([^"']+)["']/.exec(m[2])?.[1].match(/-?[\d.]+/g) ?? []).map(Number);
      const xs = nums.filter((_, i) => !(i % 2)), ys = nums.filter((_, i) => i % 2);
      if (xs.length < 2) continue;
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      shapes.push({ c, hit: (px, py) => px >= x0 && px <= x1 && py >= y0 && py <= y1 });
    }
  }
  const seen = new Map<string, number>(), grid: string[] = [];
  for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
    const x = vx + ((i + 0.5) * vw) / 16, y = vy + ((j + 0.5) * vh) / 16;
    let c: string | undefined;
    for (const sh of shapes) if (sh.hit(x, y)) c = sh.c;
    grid.push(c ?? 'transparent');
    if (c) seen.set(c, (seen.get(c) ?? 0) + 1);
  }
  const main = [...seen].sort((x, y) => y[1] - x[1])[0]?.[0];
  return main ? { color: main, grid } : undefined;
}

// ---------------------------------------------------------------- what the screen shows

/** One frame as a person sees it, with ways to read it. Pixels, origin top left. */
export class Seen {
  raw: Screen;
  constructor(raw: Screen) { this.raw = raw; }
  get width(): number { return this.raw.width; }
  get height(): number { return this.raw.height; }
  get mode(): '2d' | '3d' { return this.raw.mode; }
  /** Everything drawn, in draw order (later covers earlier). Text included (kind 'text'). */
  get items(): Item[] { return this.raw.items; }
  /** The sounds that started on this frame (only once a key or a click has woken the page's sound). */
  get heard(): { tone: number }[] { return this.raw.heard; }
  /** Drawn things that are not text and lie at least partly on the screen. */
  shapes(): Item[] { return this.raw.items.filter((i) => i.kind !== 'text' && onScreen(i, this.raw)); }
  /** Lines of text on the screen (whose box is at least half on it), in draw order. */
  texts(): Item[] { return this.raw.items.filter((i) => i.kind === 'text' && i.text!.trim() !== '' && onScreen(i, this.raw, 0.5)); }
  /** All visible text, one line per item, top to bottom then left to right. */
  read(): string { return this.texts().slice().sort((a, b) => a.y - b.y || a.x - b.x).map((t) => t.text).join('\n'); }
  /** The first visible text that matches (a string matches a whole word or phrase inside the text, case-sensitive). */
  text(m: string | RegExp): Item | undefined { return this.texts().find((t) => match(t.text!, m)); }
  /** Every visible text that matches. */
  all(m: string | RegExp): Item[] { return this.texts().filter((t) => match(t.text!, m)); }
  has(m: string | RegExp): boolean { return !!this.text(m); }
  /** The number in the first visible text that matches `m` (its first group if it has one, else the first number in it). */
  number(m: string | RegExp): number | undefined {
    for (const t of this.all(m)) {
      const g = typeof m === 'string' ? undefined : m.exec(t.text!);
      const s = g && g[1] !== undefined ? g[1] : (/-?\d+(?:\.\d+)?/.exec(typeof m === 'string' ? t.text!.slice(t.text!.indexOf(m) + m.length) : t.text!) ?? /-?\d+(?:\.\d+)?/.exec(t.text!))?.[0];
      if (s !== undefined && !isNaN(+s)) return +s;
    }
    return undefined;
  }
  /** What is seen at a pixel (not text): the top item in 2D, the nearest box along the ray in 3D. */
  at(x: number, y: number): Item | undefined { return seenAt(this.raw, x, y); }
  /** The colour seen at a pixel (the background where nothing is drawn). */
  colorAt(x: number, y: number): string { const it = this.at(x, y); return it ? colorIn(it, x, y) : this.raw.background; }
  /** Things a click would reach: buttons, with the text drawn on or over each when there is one. */
  buttons(): (Item & { label?: string })[] {
    const texts = this.texts();
    return this.raw.items.filter((i) => i.button && i.kind !== 'text' && onScreen(i, this.raw)).map((b) => {
      const t = texts.find((t) => contains(b, t.x + t.w / 2, t.y + t.h / 2));
      return t ? { ...b, label: t.text } : b;
    });
  }
  /** The background colour of the view (what shows where nothing is drawn). */
  get background(): string { return this.raw.background; }
  /** Items of this frame inside a rectangle of the screen (their middles). */
  within(x: number, y: number, w: number, h: number): Item[] { return this.raw.items.filter((i) => contains({ x, y, w, h }, i.x + i.w / 2, i.y + i.h / 2)); }
  /** The colour that covers most of the screen (sampled on a 16 x 10 grid). */
  dominant(): string {
    const n = new Map<string, number>();
    for (let j = 0; j < 10; j++) for (let i = 0; i < 16; i++) { const c = this.colorAt(((i + 0.5) * this.width) / 16, ((j + 0.5) * this.height) / 10); n.set(c, (n.get(c) ?? 0) + 1); }
    return [...n].sort((a, b) => b[1] - a[1])[0][0];
  }
  /**
   * The largest board on the screen: shapes of one size laid on a regular grid (cells of a
   * board, keys of a keypad). `cell(c, r)` is the shape at column c, row r from the top left, or
   * undefined where the grid has a gap. Undefined when no grid of at least `least` cells is drawn.
   */
  lattice(least = 4): Lattice | undefined {
    const groups = new Map<string, Item[]>();
    for (const i of this.shapes()) {
      if (i.w < 2 || i.h < 2 || i.depth !== undefined) continue;
      const k = `${Math.round(i.w * 4)}x${Math.round(i.h * 4)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(i);
    }
    let best: Lattice | undefined;
    for (const list of groups.values()) {
      if (list.length < least || (best && list.length <= best.cols * best.rows)) continue;
      // Columns and rows from the exact places (within half a pixel is one line), and the pitch as the
      // median step between neighbouring lines, refined over the whole span so it does not drift.
      const lines = (v: number[]): number[] => { const o: number[][] = []; for (const x of v.slice().sort((a, b) => a - b)) { const l = o[o.length - 1]; if (l && x - l[l.length - 1] <= 0.5) l.push(x); else o.push([x]); } return o.map((l) => l.reduce((a, b) => a + b, 0) / l.length); };
      const pitch = (v: number[], size: number): number => {
        if (v.length < 2) return size;
        const steps = v.slice(1).map((x, i) => x - v[i]).sort((a, b) => a - b), step = steps[steps.length >> 1];
        return (v[v.length - 1] - v[0]) / Math.max(1, Math.round((v[v.length - 1] - v[0]) / step));
      };
      const xs = lines(list.map((i) => i.x)), ys = lines(list.map((i) => i.y));
      const dx = pitch(xs, list[0].w), dy = pitch(ys, list[0].h), x0 = xs[0], y0 = ys[0];
      const cols = Math.round((xs[xs.length - 1] - x0) / dx) + 1, rows = Math.round((ys[ys.length - 1] - y0) / dy) + 1;
      const at = new Map<number, Item>();
      for (const i of list) at.set(Math.round((i.y - y0) / dy) * cols + Math.round((i.x - x0) / dx), i);
      if (at.size < least || at.size < (cols * rows) / 2) continue;
      best = { cols, rows, x: x0, y: y0, dx, dy, w: list[0].w, h: list[0].h, cell: (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? undefined : at.get(r * cols + c)), middle: (c, r) => [x0 + c * dx + list[0].w / 2, y0 + r * dy + list[0].h / 2] };
    }
    return best;
  }
  /** Each thing drawn in both frames (same id), and how far it moved from `before` to this one, in pixels. */
  moved(before: Seen): { item: Item; dx: number; dy: number; dw: number; dh: number }[] {
    const was = new Map(before.raw.items.filter((i) => i.kind !== 'text').map((i) => [i.id, i]));
    return this.raw.items.filter((i) => i.kind !== 'text' && was.has(i.id)).map((i) => { const b = was.get(i.id)!; return { item: i, dx: i.x - b.x, dy: i.y - b.y, dw: i.w - b.w, dh: i.h - b.h }; });
  }
  /** Things drawn now that were not drawn in `before` (by id), and things drawn then that are gone now. */
  changes(before: Seen): { came: Item[]; gone: Item[] } {
    const a = new Set(before.raw.items.map((i) => i.id)), b = new Set(this.raw.items.map((i) => i.id));
    return { came: this.raw.items.filter((i) => i.kind !== 'text' && !a.has(i.id)), gone: before.raw.items.filter((i) => i.kind !== 'text' && !b.has(i.id)) };
  }
  /** A short summary for evidence: the visible text and a count of shapes. */
  summary(): { tick: number; texts: string[]; shapes: number } { return { tick: this.raw.tick, texts: this.texts().map((t) => t.text!), shapes: this.shapes().length }; }
}

/** A board found on the screen (Seen.lattice). Pixels. */
export interface Lattice { cols: number; rows: number; x: number; y: number; dx: number; dy: number; w: number; h: number; cell(c: number, r: number): Item | undefined; middle(c: number, r: number): [number, number] }

const match = (s: string, m: string | RegExp): boolean => (typeof m === 'string' ? new RegExp(`(^|[^A-Za-z0-9])${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9])`).test(s) : m.test(s));
const contains = (b: { x: number; y: number; w: number; h: number }, x: number, y: number): boolean => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
function onScreen(i: Item, s: Screen, share = 0): boolean {
  const w = Math.max(0, Math.min(i.x + i.w, s.width) - Math.max(i.x, 0)), h = Math.max(0, Math.min(i.y + i.h, s.height) - Math.max(i.y, 0));
  if (i.w <= 0 || i.h <= 0) return i.x >= 0 && i.x <= s.width && i.y >= 0 && i.y <= s.height;
  return share ? (w * h) / (i.w * i.h) >= share : w > 0 && h > 0;
}

/** How far apart two colours are, 0..441 (straight line in r, g, b). */
export const colorDistance = (a: string, b: string): number => { const x = rgbOf(a), y = rgbOf(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

// ---------------------------------------------------------------- the player

/** What a person did, at what time since the program started (ms). The evidence's first half. */
export type Act = { t: number; e: 'down' | 'up'; key: string; code?: string } | { t: number; e: 'click' | 'move' | 'press' | 'release'; x: number; y: number } | { t: number; e: 'restart' };
/** One scene's stretch of a play: its input as the engine reads it (`kiln run SCENE --input`), and where it ended. */
export interface Segment { scene: string; keep?: string; input: string; ticks: number; hash: string }
export interface Evidence { game: string; start: string; view: View; page?: Page; acts: Act[]; segments: Segment[]; end: { ms: number; tick: number; hash: string; texts: string[] } }

/**
 * The game as the player page runs it, without the page. Time goes by in the world's ticks;
 * while the page is paused (P) time goes by and the world does not.
 */
export class Player {
  /** Those made or taken up again since it was set, so that the end of a row can lay them by (`proveQuiet`). */
  static made?: Set<Player>;
  private here!: World;
  private laidBy?: SavedLink | null;
  /** The game's world. One laid by gets its physics back as it was the moment it is looked at. */
  get world(): World {
    if (this.laidBy !== undefined) { const s = this.laidBy; this.laidBy = undefined; restoreLink(this.here, s); Player.made?.add(this); }
    return this.here;
  }
  set world(w: World) { this.here = w; }
  /** ms since the program was started */
  ms = 0;
  private scene = '';
  private handed: string | undefined;
  /** What `save` entities wrote (src/stay.ts); the program starts with nothing saved. */
  private store: Store = new Map();
  private bounds!: Bounds;
  private script: InputScript = new Map();
  private log: string[] = [];
  private held = new Set<string>();
  private down = new Set<string>();
  /** What each key that is down gave (web/player.ts `downs`), and what the scripts ask for (src/letters.ts). */
  private gave = new Map<string, string[]>();
  private asks = new Set<string>();
  private paused = false;
  private muted = false;
  private awake = false;
  private leaving: { at: number; scene: string; keep: string; end: { ticks: number; hash: string } } | null = null;
  private seen: Seen | undefined;
  private heardFrom = 0;
  private pointer: Pointer | undefined;
  acts: Act[] = [];
  segments: Segment[] = [];
  /** Errors the page would show or print: a script that throws, a scene that cannot be read. */
  errors: string[] = [];
  game: Game;
  view: View;
  page: Page = 'v2';
  private constructor(game: Game, view: View) { this.game = game; this.view = view; }

  /** The program as it opens. */
  static open(game: Game, view: View = { width: 960, height: 540 }, page: Page = 'v2'): Player {
    const p = new Player(game, view);
    Player.made?.add(p);
    p.page = page;
    p.reset(game.entry, undefined);
    return p;
  }

  private reset(scene: string, handed: string | undefined): void {
    if (this.world?.physics) freeLink(this.world);
    const s = this.game.scenes.get(scene);
    if (!s) { this.errors.push(`E K001 cannot read scene '${scene}'`); throw new Error(`cannot read scene '${scene}'`); }
    this.scene = scene;
    this.handed = handed;
    const parsed = parseScene(back(s.text, scene, handed), scene);
    this.world = parsed.world;
    this.asks = new Set();
    listen(this.here, this.asks);
    arrive(this.world, handed);
    this.store = stored(handed);
    if (handed) take(this.world, handed);
    this.world.pre = s.mods.pre;
    this.world.post = s.mods.post;
    this.script = new Map();
    this.log = [];
    this.held.clear();
    this.bounds = boundsOf(this.world);
    this.seen = undefined;
    this.heardFrom = this.world.events.length;
    this.leaving = null;
  }

  /** Close the segment of the scene being left (or the whole play), for the evidence. */
  private close(): Segment {
    // A scene that asked for another ends, for the engine, at that tick (kiln run stops there too);
    // the page goes on showing it a moment, and nothing of that moment carries over.
    const end = this.leaving?.end ?? { ticks: this.world.tick, hash: hash(this.world) };
    return { scene: this.scene, ...(this.handed ? { keep: this.handed } : {}), input: this.log.join('\n') + (this.log.length ? '\n' : ''), ...end };
  }

  private press(action: string, down: boolean): void {
    const tap = action[3] === ':';
    if (!tap && this.held.has(action) === down) return;
    // v2: let go in the tick it went down, it is let go at the next, so the game sees it.
    const t = this.page === 'v2' && !tap && !down && this.script.get(this.world.tick)?.some(([a, d]) => a === action && d) ? this.world.tick + 1 : this.world.tick;
    if (tap) this.log.push(`${t} ${action.slice(4)} tap`);
    else {
      if (down) this.held.add(action); else this.held.delete(action);
      this.log.push(`${t} ${action} ${down ? 'down' : 'up'}`);
    }
    if (!this.script.has(t)) this.script.set(t, []);
    this.script.get(t)!.push([action, down]);
  }

  /** One tick of time: the world steps unless the page is paused; a scene asked for opens when its moment comes. */
  frame(): void {
    const hz = this.world.hz;
    this.ms += 1000 / hz;
    this.seen = undefined;
    if (!this.paused) {
      const before = this.world.events.length;
      this.heardFrom = before;
      try { step(this.world, this.script); } catch (e) { this.errors.push(`${(e as Error).message.split('\n')[0]}`); throw e; }
      write(this.world, before, this.store);
      for (let i = before; i < this.world.events.length; i++) {
        const ev = this.world.events[i];
        if (ev.name === 'load' && ev.a && !this.leaving) this.leaving = { at: this.ms + LEAVE_MS, scene: ev.a, keep: kept(this.world) + more(this.world, this.scene, this.handed, this.store), end: { ticks: this.world.tick, hash: hash(this.world) } };
      }
    } else this.heardFrom = this.world.events.length;
    if (this.leaving && this.ms >= this.leaving.at) {
      const { scene, keep } = this.leaving, held = [...this.held];
      // What was pressed after the scene asked to go never reached the engine's record of it.
      this.log = this.log.filter((l) => parseInt(l) < this.leaving!.end.ticks);
      this.segments.push(this.close());
      this.reset(scene, keep || undefined);
      // A key still held goes on repeating, and the new page takes the first repeat as a press.
      for (const a of held) this.press(a, true);
    }
  }

  // ---- what a person does

  /** A key goes down (browser key name: 'Enter', ' ' or 'Space', 'ArrowUp', 'p', 'Escape', '-', ...); `code`: its place on the keyboard, when its character is not Latin or Shift changes it. */
  keyDown(key: string, code = ''): this {
    const k = ALIAS[key] ?? key;
    if (this.down.has(code || k)) return this;
    this.down.add(code || k);
    this.acts.push({ t: this.ms, e: 'down', key: k, ...(code && { code }) });
    this.seen = undefined;
    if (this.page === 'v2') {
      this.awake = true;
      const c = k[1] ? k : k.toLowerCase(), at = KEYS_V2[c] || named(c) ? c : code.replace(/Key|Digit/, '').toLowerCase();
      const gives = meant(at, [KEYS_V2[at], named(at)!].filter(Boolean), this.world, this.asks);
      this.gave.set(code || k, gives);
      for (const a of gives) this.press(a, true);
      return this;
    }
    // The page's own keys come first: R starts the scene again, P pauses the page, M mutes it.
    if (k === 'r' || k === 'R') { const s = this.scene, h = this.handed; this.segments.push(this.close()); this.reset(s, h); return this; }
    if (k === 'p' || k === 'P') { this.paused = !this.paused; return this; }
    if (k === 'm' || k === 'M') { this.muted = !this.muted; return this; }
    this.awake = true;
    const a = KEYS[k];
    if (a) this.press(a, true);
    return this;
  }
  keyUp(key: string, code = ''): this {
    const k = ALIAS[key] ?? key;
    if (!this.down.delete(code || k)) return this;
    this.acts.push({ t: this.ms, e: 'up', key: k, ...(code && { code }) });
    if (this.page === 'v2') {
      const id = code || k, gives = this.gave.get(id) ?? [];
      this.gave.delete(id);
      for (const a of gives) if (![...this.gave.values()].flat().includes(a)) this.press(a, false);
      return this;
    }
    const a = KEYS[k];
    if (a) this.press(a, false);
    return this;
  }
  /** Press and let go a moment later (`ms`, default 100). */
  tap(key: string, ms = 100): this { this.keyDown(key); this.wait(ms / 1000); return this.keyUp(key); }
  /** Hold a key for some seconds. */
  hold(key: string, seconds: number): this { this.keyDown(key); this.wait(seconds); return this.keyUp(key); }

  /**
   * A left click at a pixel of the game view, or on an item (its middle), or on the visible text
   * that matches. Like the page: it reaches every button whose box is there, and nothing else.
   */
  click(x: number | Item | string | RegExp, y?: number): this {
    let px: number, py: number;
    if (typeof x === 'number') { px = x; py = y!; }
    else if (typeof x === 'object' && !(x instanceof RegExp)) { px = x.x + x.w / 2; py = x.y + x.h / 2; }
    else {
      const t = this.screen().text(x);
      if (!t) throw new Unseen(`no text ${x} on the screen to click`);
      px = t.x + t.w / 2; py = t.y + t.h / 2;
    }
    const r = (v: number): number => Math.round(v * 10) / 10;
    if (this.page === 'v2') {
      // The page: the pointer moves there, the button goes down (the pointer and `mouse`, and a tap
      // on every button there), and comes up at once.
      this.acts.push({ t: this.ms, e: 'click', x: r(px), y: r(py) });
      this.over(px, py);
      this.point(px, py);
      this.pressAt(px, py);
      if (this.game.scenes.get(this.scene)!.mouse) this.press('mouse', false);
      return this;
    }
    this.acts.push({ t: this.ms, e: 'click', x: r(px), y: r(py) });
    this.pressAt(px, py);
    return this;
  }
  /** The button goes down at a pixel: a tap on every button whose box is there (and, v2, `mouse` down). */
  private pressAt(px: number, py: number): void {
    const s = this.screen().raw;
    if (this.page === 'v2') { this.awake = true; if (this.game.scenes.get(this.scene)!.mouse) { this.point(px, py); this.press('mouse', true); } }
    // Over a 3D view with no screen layer the 2D canvas is hidden and takes no clicks.
    if (s.mode === '3d' && !this.world.query('pin').length) return;
    for (const b of s.items) if (b.button && b.kind !== 'text' && contains(b, px, py) && b.id >= 0) { this.awake = true; this.press(`tap:${this.world.names[b.id]}`, true); }
  }
  /**
   * v2: the pointer over the 2D view, in world units, as the page records it (at most one place a
   * tick, only for a game whose scripts read the pointer, not over a 3D view). The place the game
   * gets is the one written in the record, so a replay of the record is the same play.
   */
  private point(px: number, py: number): void {
    if (this.page !== 'v2' || !this.game.scenes.get(this.scene)!.mouse) return;
    const s = this.screen().raw, l = s.layout;
    if (s.mode === '3d' || !l || l.scale <= 0) return;
    const x = Math.round(((px - l.ox) / l.scale) * ONE), y = Math.round(((py - l.oy) / l.scale) * ONE);
    // A tick has one place for the pointer. The tick the button goes down in keeps the place it went
    // down at, and a move after it in that tick is the next tick's: else the press would be where the move ended.
    const tick = this.world.tick, t = tick + (this.script.get(tick)?.some(([a, d]) => a === 'mouse' && d) ? 1 : 0);
    const said = `${t} pointer ${(x / ONE).toFixed(5)} ${(y / ONE).toFixed(5)}`;
    const at = `@${Math.round(Number((x / ONE).toFixed(5)) * 65536)},${Math.round(Number((y / ONE).toFixed(5)) * 65536)}`;
    const place = (n: number): string | undefined => this.script.get(n)?.find((a) => a[0][0] === '@')?.[0], now = place(t) ?? place(tick);
    if (now ? now === at : this.world.pointer && `@${this.world.pointer.x},${this.world.pointer.y}` === at) return;
    this.log = this.log.filter((l2) => !l2.startsWith(`${t} pointer `));
    this.log.push(said);
    const list = (this.script.get(t) ?? []).filter((a) => a[0][0] !== '@');
    list.push([at, true]);
    this.script.set(t, list);
  }
  /** Where the pointer is on the page (v2: a control under it looks another way, in every game). */
  private over(x: number, y: number, down = this.pointer?.down ?? false): void { if (this.page === 'v2') { this.pointer = { x, y, down }; this.seen = undefined; } }
  /** The pointer moves to a pixel (v1: the page sent no pointer moves; v2: a game whose scripts read the pointer gets it). */
  move(x: number, y: number): this { this.acts.push({ t: this.ms, e: 'move', x, y }); this.over(x, y); this.point(x, y); return this; }
  /** Press at the first point, move through the rest, let go at the last (v1: the page sent the press as a click and nothing else). */
  drag(points: [number, number][], seconds = 0.5): this {
    if (this.page === 'v1') {
      this.click(points[0][0], points[0][1]);
      for (const [x, y] of points.slice(1)) { this.wait(seconds / Math.max(1, points.length - 1)); this.move(x, y); }
      return this;
    }
    const gap = seconds / Math.max(1, points.length - 1);
    this.mouseDown(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) { this.wait(gap); this.move(x, y); }
    // A hand lets go a moment after it reaches the last point, not in the same instant.
    this.wait(Math.max(gap, 1 / this.world.hz));
    const [x1, y1] = points[points.length - 1];
    return this.mouseUp(x1, y1);
  }
  /** v2: the left button goes down at a pixel and stays down (v1: the same as a click). */
  mouseDown(x: number, y: number): this {
    if (this.page === 'v1') return this.click(x, y);
    this.acts.push({ t: this.ms, e: 'press', x, y });
    this.over(x, y, true);
    this.point(x, y);
    this.pressAt(x, y);
    return this;
  }
  /** v2: the left button comes up (v1: nothing). */
  mouseUp(x: number, y: number): this {
    if (this.page === 'v1') return this;
    this.acts.push({ t: this.ms, e: 'release', x, y });
    this.over(x, y, false);
    if (this.game.scenes.get(this.scene)!.mouse) this.press('mouse', false);
    return this;
  }
  /** Let time go by. */
  wait(seconds: number): this {
    const end = this.ms + seconds * 1000 - 1e-6;
    while (this.ms < end) this.frame();
    return this;
  }
  /** Close the program and start it again. */
  restart(): this {
    this.acts.push({ t: this.ms, e: 'restart' });
    this.segments.push(this.close());
    this.down.clear();
    this.gave.clear();
    this.paused = false;
    this.muted = false;
    this.awake = false;
    this.pointer = undefined;
    this.reset(this.game.entry, undefined);
    return this;
  }

  // ---- what a person sees

  /** The screen now. */
  screen(): Seen {
    if (!this.seen) {
      const s = screenOf(this.world, this.bounds, this.view, this.heardFrom, this.game.look, this.pointer);
      if (!this.awake || this.muted) s.heard = [];
      this.seen = new Seen(s);
    }
    return this.seen;
  }
  /**
   * What starting the program showed besides the game: `kiln check`'s warnings and errors for the
   * folder, and anything the game threw so far. A person starting it sees these where it was started.
   */
  started(): string[] { return [...this.game.problems, ...this.game.warnings, ...this.errors]; }
  /** Seconds since the program started. */
  get seconds(): number { return this.ms / 1000; }
  /** Let time go by until `see` holds for the screen, at most `seconds`; says whether it did. */
  until(see: (s: Seen) => boolean, seconds: number): boolean {
    const end = this.ms + seconds * 1000;
    if (see(this.screen())) return true;
    while (this.ms < end) { this.frame(); if (see(this.screen())) return true; }
    return false;
  }
  /** Let time go by for `seconds`, showing each frame to `look` (return false to stop early). */
  watch(seconds: number, look: (s: Seen, ms: number) => boolean | void): this {
    const end = this.ms + seconds * 1000 - 1e-6;
    if (look(this.screen(), this.ms) === false) return this;
    while (this.ms < end) { this.frame(); if (look(this.screen(), this.ms) === false) break; }
    return this;
  }

  // ---- many plays

  /** An independent copy: what is done to it does not touch this one. Its evidence starts from the same program start. */
  fork(): Player {
    const c = Object.create(Player.prototype) as Player;
    Object.assign(c, this);
    c.world = cloneWorld(this.here);
    c.laidBy = undefined;
    if (this.here.physics) restoreLink(c.here, this.laidBy !== undefined ? this.laidBy : saveLink(this.here));
    Player.made?.add(c);
    c.script = new Map([...this.script].map(([t, a]) => [t, a.slice()]));
    c.log = this.log.slice();
    c.held = new Set(this.held);
    c.down = new Set(this.down);
    c.gave = new Map(this.gave);
    c.asks = new Set(this.asks);
    listen(c.here, c.asks);
    c.acts = this.acts.slice();
    c.segments = this.segments.slice();
    c.errors = this.errors.slice();
    c.leaving = this.leaving && { ...this.leaving };
    c.seen = undefined;
    return c;
  }
  /** Free what a copy holds outside the garbage collector (a physics world). */
  dispose(): void { Player.made?.delete(this); this.laidBy = undefined; if (this.here?.physics) freeLink(this.here); }
  /**
   * Keep its physics as a saved state, not as a world of the backend: Box2D and Box3D hold 128 at once, and a search keeps more
   * plays than that waiting. It can still be played on, copied and looked at.
   */
  layBy(): void { if (this.here?.physics && this.laidBy === undefined) { this.laidBy = saveLink(this.here); freeLink(this.here); } }

  /** The play so far, as evidence anyone can play again. */
  evidence(): Evidence {
    const s = this.screen();
    return { game: basename(this.game.dir), start: this.game.entry, view: this.view, page: this.page, acts: this.acts.slice(), segments: [...this.segments, this.close()], end: { ms: this.ms, tick: this.world.tick, hash: hash(this.world), texts: s.texts().map((t) => t.text!) } };
  }

  /** A short key for the state, for a search to tell plays apart (state hash, held keys, scene, pause). */
  stateKey(): string { return `${this.scene}|${this.paused}|${[...this.held].sort().join(',')}|${hash(this.world)}`; }

  /**
   * Look for a play, from here, after which `goal` holds on the screen. A play is a run of
   * choices; each choice holds some keys (none, one, or several) for `step` seconds. Plays are
   * tried breadth first, or best first when `score` is given (higher is better), plays that
   * reach a state seen before are dropped, and the search stops at `seconds` of game time
   * from here or `states` tried: both counts, so the same search on any machine, loaded or not,
   * tries the same plays and gives the same answer. Returns the player at the goal (its evidence
   * is the witness), or why none was found: a play in the range would have been tried, so "none"
   * is a finding about that range, not about every play. `budget` (wall-clock seconds) is only a
   * safety cap: past it the search throws OutOfTime and the row is 'unknown', never a verdict.
   */
  search(o: SearchOptions): Found {
    const t0 = performance.now(), choices = o.choices ?? [[], ...(o.keys ?? []).map((k) => [k])], stepS = o.step ?? 0.25;
    const maxStates = o.states ?? 20000, budget = (o.budget ?? 120) * 1000, horizon = this.ms + (o.seconds ?? 30) * 1000;
    const seen = new Set<string>([this.stateKey()]);
    let frontier: { p: Player; score: number }[] = [{ p: this.fork(), score: 0 }], tried = 0;
    if (o.goal(this.screen())) return { found: this.fork(), tried: 0, why: 'holds already' };
    // 'place': the engine spreads the search over where the keys move things (and what text shows),
    // read from the state, not the screen: it only steers which plays are tried; verdicts read the screen.
    const moved = o.novelty === 'place' ? this.keyed(choices) : [];
    const unit = (o.cell ?? 1) * ONE;
    const novel = o.novelty === 'place' ? (c: Player): string => moved.map((id) => { const q = c.world.get(id, 'pos'); return q ? `${Math.floor((q.x as number) / unit)},${Math.floor((q.y as number) / unit)},${Math.floor(((q.z as number) ?? 0) / unit)}` : '-'; }).join(';') + '|' + c.screen().read()
      : o.novelty ? (c: Player): string => (o.novelty as (s: Seen) => string)(c.screen()) : undefined;
    const cells = new Set<string>();
    while (frontier.length) {
      if (tried >= maxStates) break;
      const next: { p: Player; score: number }[] = [];
      for (const { p } of frontier) {
        for (const keys of choices) {
          if (tried >= maxStates) break;
          if (performance.now() - t0 > budget) { for (const q of frontier) q.p.dispose(); for (const q of next) q.p.dispose(); throw new OutOfTime(`a search ran past its ${o.budget ?? 120} s safety cap after ${tried} tries (of ${maxStates})`); }
          const c = p.fork();
          tried++;
          for (const k of [...c.down]) if (!keys.includes(k)) c.keyUp(k);
          for (const k of keys) c.keyDown(k);
          let hit = false;
          const end = c.ms + stepS * 1000 - 1e-6;
          while (c.ms < end && !hit) { c.frame(); hit = o.goal(c.screen()); }
          if (hit) { for (const q of frontier) q.p.dispose(); for (const q of next) q.p.dispose(); return { found: c, tried, why: `found after ${tried} tries` }; }
          const key = c.stateKey();
          if (seen.has(key) || c.ms >= horizon) { c.dispose(); continue; }
          seen.add(key);
          if (novel) { const cell = novel(c); if (cells.has(cell)) { c.dispose(); continue; } cells.add(cell); }
          next.push({ p: c, score: o.score ? o.score(c.screen()) : 0 });
          c.layBy();
        }
      }
      for (const q of frontier) q.p.dispose();
      if (o.score) next.sort((a, b) => b.score - a.score);
      const width = o.width ?? 64;
      for (const q of next.slice(width)) q.p.dispose();
      frontier = next.slice(0, width);
    }
    for (const q of frontier) q.p.dispose();
    const why = tried >= maxStates ? `no play found in ${tried} tries (the limit), ${stepS} s a choice, from ${choices.length} choices, up to ${o.seconds ?? 30} s of game time` : `every play up to ${o.seconds ?? 30} s of game time, ${stepS} s a choice, from ${choices.length} choices, tried (${tried}): none`;
    return { found: null, tried, why };
  }

  /** The entities the given keys move (held for half a second each, against holding none): what 'place' novelty follows. */
  keyed(choices: string[][]): number[] {
    const where = (p: Player): Map<number, string> => new Map(p.world.query('pos').map((id) => { const q = p.world.get(id, 'pos')!; return [id, `${q.x},${q.y},${q.z}`]; }));
    const base = this.fork();
    for (const k of [...base.down]) base.keyUp(k);
    base.wait(0.5);
    const was = where(base), out = new Set<number>();
    for (const keys of choices) {
      if (!keys.length) continue;
      const c = this.fork();
      for (const k of [...c.down]) c.keyUp(k);
      for (const k of keys) c.keyDown(k);
      c.wait(0.5);
      for (const [id, at] of where(c)) if (was.get(id) !== at) out.add(id);
      c.dispose();
    }
    base.dispose();
    return [...out].sort((a, b) => a - b).slice(0, 4);
  }

  // ---- verdicts

  pass(why: string): Verdict { return { v: 'pass', why, evidence: this.evidence() }; }
  fail(why: string): Verdict { return { v: 'fail', why, evidence: this.evidence() }; }
  unknown(why: string): Verdict { return { v: 'unknown', why, evidence: this.evidence() }; }
}

export interface SearchOptions {
  goal: (s: Seen) => boolean;
  /** Keys a choice may hold, one at a time (with "none" as a choice too). */
  keys?: string[];
  /** Or the choices in full: each the keys held together for one step ([] is "none"). */
  choices?: string[][];
  /** Seconds a choice lasts (default 0.25). */
  step?: number;
  /** Game seconds from here the search looks (default 30). */
  seconds?: number;
  /** Plays kept each round (default 64). */
  width?: number;
  /** Plays tried at most (default 20000): with `seconds`, what bounds the search. */
  states?: number;
  /** Wall-clock seconds, a safety cap only (default 120): past it the search throws OutOfTime (the row is 'unknown'). */
  budget?: number;
  /** Higher is closer: keeps the best plays each round instead of the first. Read from the screen. */
  score?: (s: Seen) => number;
  /** A play whose screen gives a key seen before is dropped (keeps the search spread out). */
  novelty?: ((s: Seen) => string) | 'place';
  /** With novelty 'place': the size of a place, in world units (default 1). */
  cell?: number;
}
export interface Found { found: Player | null; tried: number; why: string }
export interface Verdict { v: 'pass' | 'fail' | 'unknown' | 'human'; why: string; evidence?: Evidence }
/**
 * Thrown when a check ran out of wall-clock time (a safety cap, as a search's `budget`): the row is
 * 'unknown', never pass or fail, so no verdict depends on how fast the machine is. A check's own
 * search loop must be bounded by counts (tries, rounds, game seconds) and throw this, not judge,
 * when it uses a wall-clock cap.
 */
export class OutOfTime extends Error {}
/** Thrown by a check when what it reaches for is not on the screen; the row is failed with that reason. */
export class Unseen extends Error {}

// ---------------------------------------------------------------- checks

export type RowFn = (p: Player, c: Checks) => Verdict;
export interface Row { n: number; fn?: RowFn; human?: string }
/** What a check module's default export is given. */
export class Checks {
  rows: Row[] = [];
  private onceCache = new Map<unknown, Player>();
  game: Game;
  view: View;
  page: Page;
  constructor(game: Game, view: View, page: Page = 'v2') { this.game = game; this.view = view; this.page = page; }
  /** A row of the spec's check table: play from a freshly started program, return p.pass / p.fail / p.unknown. */
  row(n: number, fn: RowFn): void { this.rows.push({ n, fn }); }
  /** A row only a person can judge (sound quality, feel): counted apart, not played. */
  human(n: number, why: string): void { this.rows.push({ n, human: why }); }
  /** A fresh program, as it opens. */
  open(): Player { return Player.open(this.game, this.view, this.page); }
  /** A play made once and shared: each call gives a fork of it (the build runs on the first call). */
  once(build: (p: Player) => Player | void): Player {
    let p = this.onceCache.get(build);
    if (!p) { const q = this.open(); p = build(q) ?? q; this.onceCache.set(build, p); }
    return p.fork();
  }
}

export interface RowResult { n: number; v: Verdict['v']; why: string; ms: number; evidence?: Evidence }
export interface ProveResult { game: string; checks: string; ms: number; view: View; page: Page; printed?: number; rows: RowResult[]; error?: string; errors: string[] }

/**
 * What in a check module's text reaches past the keys and the screen: the world, the game's files,
 * Node, other modules than this one. A check that does so is not run (its verdicts would not be
 * about what a person sees). Comments are not read.
 */
export function reachesPast(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');
  const out: string[] = [];
  for (const m of code.matchAll(/^\s*import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)) if (!/(^|\/)src\/prove\.ts$/.test(m[1])) out.push(`imports ${m[1]}`);
  const bad: [RegExp, string][] = [[/\.world\b/, 'the world'], [/\bimport\s*\(/, 'a dynamic import'], [/\brequire\s*\(/, 'require'], [/\bprocess\b/, 'process'], [/\bglobalThis\b/, 'globalThis'], [/\.game\b/, 'the game folder'], [/\beval\s*\(|\bFunction\s*\(/, 'eval'], [/\.(segments|acts)\b/, 'the evidence'], [/\braw\.(solids|camera)\b/, 'the 3D boxes behind the screen']];
  for (const [re, what] of bad) if (re.test(code)) out.push(`reaches ${what} (${re.source})`);
  return out;
}

/** Run a check module against a game folder. */
export async function prove(dir: string, checksFile: string, o: { view?: View; only?: number[]; page?: Page } = {}): Promise<ProveResult> {
  // What a game's scripts print goes to the page's console, not to a person's screen: kept out of
  // the verdicts' output (and --json), and counted.
  const was = { log: console.log, info: console.info, debug: console.debug, warn: console.warn };
  let printed = 0;
  console.log = console.info = console.debug = console.warn = () => { printed++; };
  try {
    const r = await proveQuiet(dir, checksFile, o);
    if (printed) r.printed = printed;
    return r;
  } finally { Object.assign(console, was); }
}

async function proveQuiet(dir: string, checksFile: string, o: { view?: View; only?: number[]; page?: Page }): Promise<ProveResult> {
  const t0 = performance.now(), view = o.view ?? { width: 960, height: 540 }, page = o.page ?? 'v2';
  const out: ProveResult = { game: resolve(dir), checks: resolve(checksFile), ms: 0, view, page, rows: [], errors: [] };
  let game: Game;
  try { game = await Game.open(dir); } catch (e) {
    out.error = `the game does not open: ${(e as Error).message.split('\n')[0]}`;
    out.ms = performance.now() - t0;
    return out;
  }
  const past = reachesPast(readFileSync(checksFile, 'utf8'));
  if (past.length) { out.error = `the checks reach past the keys and the screen: ${past.join('; ')}`; out.ms = performance.now() - t0; return out; }
  const mod = await import(pathToFileURL(resolve(checksFile)).href);
  const c = new Checks(game, view, page);
  (mod.default as (c: Checks) => void)(c);
  for (const r of c.rows.sort((a, b) => a.n - b.n)) {
    if (o.only && !o.only.includes(r.n)) continue;
    const r0 = performance.now();
    if (r.human !== undefined) { out.rows.push({ n: r.n, v: 'human', why: r.human, ms: 0 }); continue; }
    let p: Player | undefined;
    const made = Player.made = new Set<Player>();
    try {
      p = c.open();
      const v = r.fn!(p, c);
      out.rows.push({ n: r.n, v: v.v, why: v.why, ms: performance.now() - r0, evidence: v.evidence });
    } catch (e) {
      // A check that reaches for something the screen does not show fails the row; a script that throws fails it too.
      const err = e as Error, ev = p?.evidence();
      if (e instanceof OutOfTime) out.rows.push({ n: r.n, v: 'unknown', why: `out of time: ${err.message}`, ms: performance.now() - r0, evidence: ev });
      else if (e instanceof Unseen) out.rows.push({ n: r.n, v: 'fail', why: err.message, ms: performance.now() - r0, evidence: ev });
      else if (p?.errors.length) out.rows.push({ n: r.n, v: 'fail', why: `the game threw: ${p.errors[0]}`, ms: performance.now() - r0, evidence: ev });
      else out.rows.push({ n: r.n, v: 'unknown', why: `the check itself failed: ${err.message.split('\n')[0]}`, ms: performance.now() - r0, evidence: ev });
    } finally {
      // A check may keep a play for a later row: it is laid by, not freed.
      Player.made = undefined;
      for (const q of made) q.layBy();
    }
  }
  out.ms = performance.now() - t0;
  return out;
}

/** Play evidence again and say whether every scene's stretch ends on the same hash. */
export async function replay(ev: Evidence, dir: string): Promise<{ ok: boolean; lines: string[] }> {
  const game = await Game.open(dir, ev.start), p = Player.open(game, ev.view, ev.page ?? 'v2'), lines: string[] = [];
  for (const a of ev.acts) {
    while (p.ms < a.t - 1e-6) p.frame();
    if (a.e === 'down') p.keyDown(a.key, a.code); else if (a.e === 'up') p.keyUp(a.key, a.code);
    else if (a.e === 'click') p.click(a.x, a.y); else if (a.e === 'move') p.move(a.x, a.y);
    else if (a.e === 'press') p.mouseDown(a.x, a.y); else if (a.e === 'release') p.mouseUp(a.x, a.y); else p.restart();
  }
  while (p.ms < ev.end.ms - 1e-6) p.frame();
  const got = p.evidence();
  let ok = got.segments.length === ev.segments.length;
  ev.segments.forEach((s, i) => {
    const g = got.segments[i], same = !!g && g.hash === s.hash && g.ticks === s.ticks && g.input === s.input;
    ok &&= same;
    lines.push(`${same ? 'ok  ' : 'FAIL'} ${s.scene} ticks=${s.ticks} hash=${s.hash}${g && !same ? ` (got ticks=${g.ticks} hash=${g.hash})` : ''}`);
  });
  return { ok, lines };
}

/** `kiln prove DIR CHECKS.ts`: one line a row, the verdicts, and evidence in --out. */
export async function proveCommand(args: string[]): Promise<{ text: string; code: number }> {
  const flag = (n: string): string | undefined => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const valued = ['--rows', '--out', '--size', '--page'];
  const pos = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && valued.includes(args[i - 1])));
  if (args.includes('--replay')) {
    const [dir, file] = pos;
    if (!dir || !file || !existsSync(file)) return { text: 'E K001 prove --replay GAMEDIR EVIDENCE.json\n', code: 2 };
    const ev = JSON.parse(readFileSync(file, 'utf8'));
    const r = await replay(ev.evidence ?? ev, dir);
    return { text: r.lines.join('\n') + `\n${r.ok ? 'ok' : 'fail'} replay\n`, code: r.ok ? 0 : 1 };
  }
  const [dir, checks] = pos;
  if (!dir || !checks) return { text: 'E K001 prove GAMEDIR CHECKS.ts [--rows 1,2] [--out DIR] [--json] [--size WxH] [--page v1|v2]\n', code: 2 };
  const size = flag('--size')?.split('x').map(Number), only = flag('--rows')?.split(',').map(Number);
  const pageArg = flag('--page') ?? 'v2';
  if (pageArg !== 'v1' && pageArg !== 'v2') return { text: `E K002 prove --page takes v1 or v2 (got '${pageArg}')\n`, code: 2 };
  const page: Page = pageArg;
  const r = await prove(dir, checks, { view: size ? { width: size[0], height: size[1] } : undefined, only, page });
  const outDir = flag('--out');
  if (outDir) {
    const { mkdirSync, writeFileSync } = await import('node:fs');
    mkdirSync(outDir, { recursive: true });
    for (const row of r.rows) if (row.evidence) writeFileSync(join(outDir, `row-${row.n}.json`), JSON.stringify(row, null, 1) + '\n');
  }
  if (args.includes('--json')) return { text: JSON.stringify({ ...r, rows: r.rows.map(({ evidence, ...x }) => ({ ...x, hash: evidence?.end.hash })) }, null, 1) + '\n', code: r.error ? 2 : 0 };
  const lines = r.error ? [`E ${r.error}`] : r.rows.map((x) => `${x.v.padEnd(7)} ${String(x.n).padStart(2)}  ${x.why}${x.evidence ? `  [tick ${x.evidence.end.tick} hash ${x.evidence.end.hash}]` : ''}`);
  const count = (v: string): number => r.rows.filter((x) => x.v === v).length;
  lines.push(`${r.error ? 'fail' : 'ok'} prove rows=${r.rows.length} pass=${count('pass')} fail=${count('fail')} unknown=${count('unknown')} human=${count('human')} ms=${Math.round(r.ms)}`);
  return { text: lines.join('\n') + '\n', code: r.error ? 2 : count('fail') || count('unknown') ? 1 : 0 };
}

export type { Item, Screen, View };
export { colorIn };
void parseInput;
