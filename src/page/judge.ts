// A game of one file, judged headless: its own checks, each on a game just opened; what no request has to ask for (nothing throws, whatever is
// pressed; words can be read); and which slips in the game its checks would not notice. It says what is wrong and what was not looked at.
// It never says a game is right.
import { callOf, keyOf, Kit, KEYS, compile, H, lineOf, stateOf, W } from './kit.ts';
import type { Mouse } from './kit.ts';
import type { Backend } from '../physics.ts';
import { rows } from './exact.ts';
import { hueOf, Pen, rgba, same, SOLID, spots } from './pen.ts';
import type { Call, Spot } from './pen.ts';
import { ready, slips } from './words.ts';
import type { Ready, Slip } from './words.ts';

/** What the player saw at a moment: the calls that paint it again on a real canvas, and the 3D view behind them. */
export interface Shot { of: string; calls: Call[]; solids: Kit['solids']; eye: Kit['eye']; meshes: [string, number[][]][] }
export interface Verdict { name: string; line: number; ok: boolean; why?: string; at?: number; steps: number; /** Not a fault: to be looked at (letters are measured by guess), or not come to in the time there was. */ note?: 'look' | 'late' }
export interface Judged { broken?: { line: number; why: string }; checks: Verdict[]; own: Verdict[]; shots: Shot[]; ms: number; blind: string[]; state: string; /** By check, which blocks of the game it went through. */ through: Uint8Array[] }

class No extends Error {}
const TURNS = 3e6, MOST = 60 * 60 * 5;
const store = (): Kit['io']['store'] => { const m = new Map<string, string>(); return { getItem: (k) => m.get(String(k)) ?? null, setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); } }; };
const said = (v: unknown): string => { if (typeof v === 'number') return String(Math.round(v * 1000) / 1000); if (v === undefined || typeof v === 'function') return String(v); let s: string | undefined; try { s = JSON.stringify(v); } catch { s = String(v); } return s && s.length > 90 ? `${s.slice(0, 88)}..` : String(s); };
const alike = (a: unknown, b: unknown): boolean => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-6 || Object.is(a, b) : typeof a === 'object' && a && b ? JSON.stringify(a) === JSON.stringify(b) : a === b);

export interface Game { src: string; ready: Ready; three: boolean; backend?: Backend; make: Function }
export function gameOf(src: string, backend: Backend | undefined, count = true): Game {
  const r = ready(src, count), names = Object.keys(new Kit({ ...ready('function draw(){}', false) }, { ctx: new Pen() as unknown as CanvasRenderingContext2D, seed: 1, store: store() }, false).names);
  return { src, ready: r, three: solidGame(r), backend, make: compile(r, Object.fromEntries(names.map((n) => [n, 0]))) };
}
/** Whether a game is seen in 3D: it calls camera(). Its bodies are then of the 3D physics. */
export const solidGame = (r: Ready): boolean => r.words.some((w, i) => w.t === 'camera' && r.words[i + 1]?.t === '(' && r.words[i - 1]?.t !== 'function' && r.words[i - 1]?.t !== '.');

/** Somebody at the game: keys, a mouse, eyes. The words of a check's `p`. */
export class Player {
  pen = new Pen(); kit!: Kit; steps = 0; at: Uint8Array; looked: Uint16Array | undefined;
  private down = new Set<string>(); private hit = new Set<string>(); private m: Mouse = { x: W / 2, y: H / 2, on: false, hit: false, up: false };
  private turns = 0; private readonly keep = store(); private seen = -1; private drawn = ''; private readonly game: Game; private seed: number;
  /** Until when (by performance.now) all of this may go on. */
  until = Infinity; quick = false;
  /** Turns of loops one step may take, and the most one took. */
  limit = TURNS; most = 0;
  /** Whether a check has asked anything of the game. */
  asked = false;
  /** Words that no game means to show, if some were seen. */
  odd: string | undefined;
  /** The colour the last look found nothing of. */
  none = '';
  /** The first end this player came to, as it was seen. */
  end: Shot | undefined;
  /** Moments a check looked at, each with its colours at 144 places. */
  views: { shot: Shot; at: string[] }[] = [];
  constructor(game: Game, seed: number, at: Uint8Array = new Uint8Array(Math.max(1, game.ready.blocks.length))) { this.game = game; this.seed = seed; this.at = at; this.reopen(); }
  reopen(): void {
    this.turns = 0; this.down.clear(); this.seen = -1; this.drawn = '';
    if (this.kit) { this.kit.open_(this.seed++); return; }
    const go = (): boolean => { if (!(++this.turns & 4095) && performance.now() > this.until) throw new Late(); if (this.turns > this.limit) throw new Error(`a loop here goes on and on (${this.limit.toLocaleString('en')} turns in one step)`); if (this.turns > this.most) this.most = this.turns; return true; };
    this.kit = new Kit(this.game.ready, { ctx: this.pen as unknown as CanvasRenderingContext2D, seed: this.seed++, store: this.keep, backend: this.game.backend, go, at: this.at }, this.game.three, this.game.make);
  }
  private step(): void {
    this.turns = 0; if (++this.steps > MOST) throw new No('this check goes on for more than five minutes of play'); if (!(this.steps & 63) && performance.now() > this.until) throw new Late();
    this.kit.step(this.down, this.hit, this.m); this.hit.clear(); this.m.hit = this.m.up = false;
    if (this.kit.page === 'over' && !this.end && !this.quick) this.end = this.shot('over');
  }
  private key(k: string): string { const n = keyOf(k); if (!KEYS.includes(n)) throw new No(`'${k}' is no key`); return n; }
  get page(): string { return this.kit.page; }
  wait(n = 1): void { for (let i = 0; i < n; i++) this.step(); }
  /** Each press is one step. `hold` with a function: the keys are down while it runs, for clicks and looks meanwhile. */
  press(k: string, n = 1): void { for (let i = 0; i < n; i++) this.hold(k, 1); }
  hold(keys: string, n: number | (() => void)): void { const ks = keys.split(' ').map((k) => this.key(k)); for (const k of ks) { this.down.add(k); this.hit.add(k); } try { if (typeof n === 'function') n(); else this.wait(n); } finally { for (const k of ks) this.down.delete(k); } }
  /** Until something is so; how many steps it took. */
  until_(is: () => unknown, most = 1800): number { for (let i = 0; i <= most; i++) { if (is()) return i; this.step(); } throw new No(`did not come about in ${most} steps: ${String(is).replace(/^\(\)\s*=>\s*/, '').replace(/__at\[\d+\]=1;|__go\(\)&&/g, '').slice(0, 80)}`); }
  click(x: number | Spot, y?: number): void { const [a, b] = typeof x === 'object' && x ? [x.cx, x.cy] : [x as number, y as number]; if (!Number.isFinite(a) || !Number.isFinite(b)) throw new No('click: there is no such place (nothing of that colour was seen?)'); this.m = { x: a, y: b, on: true, hit: true, up: false }; this.step(); this.m.on = false; this.m.up = true; }
  move(x: number, y: number): void { this.m.x = x; this.m.y = y; this.step(); }
  /** The screen as it is now: for each pixel the number of what is seen there. */
  screen(): Uint16Array {
    if (this.seen !== this.steps || this.kit.page === 'play') {
      // Painted again, for a check may have set something; looked over again only when that made another picture of it.
      this.turns = 0; this.kit.draw(); this.seen = this.steps; const drawn = JSON.stringify([this.pen.calls, this.kit.solids, this.kit.eye]);
      if (drawn === this.drawn && this.looked) this.pen.keep(); else this.pen.stale(); this.drawn = drawn;
      this.odd ??= this.pen.said.find((s) => /\bNaN\b|\bundefined\b|\[object /.test(s.text))?.text;
    }
    const ids = this.pen.look(this.kit.solids, this.kit.eye, this.kit.meshes); this.looked = ids; return ids;
  }
  /** What the screen looks like, in one number: its colours at every fourth pixel each way. */
  mark(vivid = false): number { const ids = this.screen(), names = this.names(vivid); let h = 0x811c9dc5; for (let y = 2; y < H; y += 4) for (let x = 2, i = y * W + 2; x < W; x += 4, i += 4) h = Math.imul(h ^ names[ids[i] < SOLID ? ids[i] : 4096 + ids[i] - SOLID], 0x01000193); return h >>> 0; }
  /** A number for each colour on the screen; `vivid`: for those that are no grey nor dull, the others all alike. */
  private names(vivid: boolean): number[] { const n: number[] = [0], hash = (s: string): number => { if (vivid) { const c = rgba(s); if (hueOf(c)[1] < 0.5 || Math.max(c[0], c[1], c[2]) < 140) return 0; } let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h; }; this.pen.colors.forEach((c, i) => { n[i + 1] = hash(c); }); this.kit.solids.forEach((s, i) => { n[4096 + i] = hash(s.color); }); return n; }
  see(color: string, area?: number[]): Spot[] {
    if (typeof color !== 'string') throw new No(`see: ${said(color)} is no colour`);
    const ids = this.screen(), is = (id: number): boolean => id > 0 && (id < SOLID ? same(this.pen.colors[id - 1], color, false) : same(this.kit.solids[id - SOLID].color, color, true)), there = this.pen.colors.some((_, i) => is(i + 1)) || this.kit.solids.some((_, i) => is(SOLID + i)), out = there ? spots(ids, is, area) : [];
    this.none = out.length ? '' : color; if (!this.quick) this.view(ids); return out;
  }
  private view(ids: Uint16Array): void {
    if (this.views.length > 40 || /^(title|over)$/.test(this.kit.page)) return;
    const at = Array.from({ length: 144 }, (_, i) => { const id = ids[(30 + 60 * Math.floor(i / 16)) * W + 30 + 60 * (i % 16)]; return id < SOLID ? this.pen.colors[id - 1] ?? '' : this.kit.solids[id - SOLID].color; });
    if (!this.views.some((v) => apart(v.at, at) < 4)) this.views.push({ shot: this.shot(''), at });
  }
  /** How fast a patch of the colour goes, in pixels a second: the one farthest from the edges that is still whole a few steps on. */
  speed(color: string, area = [0, 0, W, H]): { x: number; y: number } {
    const whole = (): (Spot & { at?: number[] })[] => this.see(color, area).filter((s) => s.x > area[0] + 1 && s.x + s.w < area[0] + area[2] - 1).map((s) => ({ ...s, at: this.pen.middle(s) })), alike = (a: Spot, b: Spot): boolean => Math.abs(a.w - b.w) + Math.abs(a.h - b.h) < 6;
    const N = 6; let a = whole();
    // One that is only coming in is waited for.
    for (let i = 0; i < 90 && !a.length; i++) { this.wait(1); a = whole(); }
    let best: { d: number; to: Spot & { at?: number[] }; from: Spot & { at?: number[] } } | undefined;
    // One that is still coming in at the top or the bottom is another size a little later: looked at again.
    for (let i = 0; i < 8 && !best; i++) { if (i) a = whole(); this.wait(N); for (const to of whole()) for (const from of a) { const d = Math.abs(to.cx - from.cx) + Math.abs(to.cy - from.cy); if (alike(from, to) && (!best || d < best.d)) best = { d, from, to }; } }
    if (!best) throw new No(`speed: no whole patch of ${color} is there for ${N} steps`);
    const { from, to } = best, part = from.at && to.at && [from, to].some((s) => s.at!.some((v) => Math.abs(2 * v - Math.round(2 * v)) > 1e-6));
    if (part) return { x: ((to.at![0] - from.at![0]) * 60) / N, y: ((to.at![1] - from.at![1]) * 60) / N };
    // Painted at whole pixels it says little in six steps: looked at for longer, as long as it goes on the same way.
    const [vx, vy] = [to.cx - from.cx, to.cy - from.cy]; let last: Spot = to, n = 1;
    for (; n < 5; n++) { this.wait(N); const next = whole().find((s) => alike(s, from) && Math.abs(s.cx - last.cx - vx) < 1.6 && Math.abs(s.cy - last.cy - vy) < 1.6); if (!next) break; last = next; }
    return { x: ((last.cx - from.cx) * 60) / (N * n), y: ((last.cy - from.cy) * 60) / (N * n) };
  }
  /** A number is a whole one: 10 is not in 100. */
  says(words: string): boolean {
    const all = this.words().toLowerCase(), w = String(words).toLowerCase(), digit = (c: string | undefined): boolean => c !== undefined && c >= '0' && c <= '9';
    for (let i = all.indexOf(w); i >= 0; i = all.indexOf(w, i + 1)) if (!(digit(w[0]) && digit(all[i - 1])) && !(digit(w.at(-1)) && digit(all[i + w.length]))) return true; return !w;
  }
  words(): string { this.screen(); return this.pen.read().map((s) => s.text).join(' '); }
  shot(of: string): Shot { this.screen(); const used = new Set(this.kit.solids.map((s) => s.mesh)); return { of, calls: this.pen.calls.slice(), solids: this.kit.solids.slice(), eye: this.kit.eye && { ...this.kit.eye }, meshes: [...this.kit.meshes].filter(([k]) => used.has(k)) }; }
  free(): void { this.kit.free(); }
}
export class Late extends Error {}
/** What a game holds after some steps, each key down from one step until another: what the page says of itself at `?steps=` (web/page.ts). */
export function stateAfter(src: string, backend: Backend | undefined, seed: number, steps: number, keys: [string, number, number][]): string {
  const p = new Player(gameOf(src, backend, false), seed), down = new Set<string>(), m = { x: W / 2, y: H / 2, on: false, hit: false, up: false };
  try { for (let i = 1; i <= steps; i++) { const hit = new Set<string>(); for (const [n, from, to] of keys) { if (i === from) { down.add(n); hit.add(n); } if (i === to) down.delete(n); } p.kit.step(down, hit, m); } return stateOf(p.kit); } finally { p.free(); }
}
/** At how many of the places two moments differ. */
const apart = (a: string[], b: string[]): number => a.reduce((n, v, i) => n + (v === b[i] ? 0 : 1), 0);

/** What a check is given. */
function hand(p: Player): object {
  const ok = (v: unknown, what?: string): void => { p.asked = true; if (!v) throw new No(what ?? `is ${said(v)}`); };
  /** The one patch of a colour, and whether it is what it should be: each number within `by`, or between two. */
  const one = (color: string, is: Record<string, number | number[]> = {}, by = 2, area?: number[]): Spot => {
    p.asked = true; const all = p.see(color, area); if (all.length !== 1) throw new No(`${all.length} patches of ${color}, should be one${all.length ? `: at ${all.slice(0, 4).map((s) => `${said(s.cx)}, ${said(s.cy)}`).join(' and ')}` : ''}`);
    for (const [k, v] of Object.entries(is)) { const got = (all[0] as unknown as Record<string, number>)[k]; if (got === undefined) throw new No(`a patch has x y w h cx cy n, no ${k}`); if (Array.isArray(v) ? got < v[0] || got > v[1] : Math.abs(got - v) > by) throw new No(`${color}: ${k} is ${said(got)}, should be ${Array.isArray(v) ? `${said(v[0])} to ${said(v[1])}` : `${said(v)}, give or take ${by}`}`); }
    return all[0];
  };
  return {
    get page() { return p.page; }, get steps() { return p.steps; }, wait: (n?: number) => p.wait(n), press: (k: string, n?: number) => p.press(k, n), hold: (k: string, n: number | (() => void)) => p.hold(k, n), until: (is: () => unknown, most?: number) => { p.asked = true; return p.until_(is, most); },
    click: (x: number | Spot, y?: number) => { if (x === undefined) throw new No('click: nothing is there to be clicked'); p.click(x, y); }, move: (x: number, y: number) => p.move(x, y), see: (c: string, a?: number[]) => p.see(c, a), speed: (c: string, a?: number[]) => p.speed(c, a), one, none: (...cs: string[]) => { p.asked = true; for (const c of cs.flat()) { const s = p.see(c); if (s.length) throw new No(`${c} is on the screen, at ${said(s[0].cx)}, ${said(s[0].cy)}`); } }, says: (s: string) => p.says(s), says_: (s: string) => { p.asked = true; if (!p.says(s)) { const all = p.words(); throw new No(`the screen says ${all ? `"${all.length > 90 ? `${all.slice(0, 88)}..` : all}"` : 'nothing'}`); } }, reopen: () => p.reopen(), ok,
    eq: (a: unknown, b: unknown, what?: string) => { p.asked = true; if (!alike(a, b)) throw new No(`${what ? `${what}: ` : ''}is ${said(a)}, should be ${said(b)}`); },
    near: (a: number, b: number, by: number, what?: string) => { p.asked = true; if (!(Math.abs(a - b) <= by)) throw new No(`${what ? `${what}: ` : ''}is ${said(a)}, should be ${said(b)}, give or take ${said(by)}`); },
  };
}

/** From the title to the game, as Enter goes: a check begins there unless its name says the title. */
const begin = (p: Player, name: string): void => { if (p.page === 'title' && !/\btitle\b/i.test(name)) p.press('enter'); };

/** What a check is called, before it has run. */
const nameOf = (g: Game, i: number): string => { const w = g.ready.words[(g.ready.shape.checks[i]?.[0] ?? -9) + 2]; return w?.k === 's' ? w.t.slice(1, -1) : `check ${i + 1}`; };

/** Run check `i`. `quick`: only whether it holds. */
export function check(g: Game, i: number, o: { at?: Uint8Array; until?: number; quick?: boolean; limit?: number } = {}): { v: Verdict; p?: Player } {
  let p: Player | undefined, name = nameOf(g, i);
  const line = g.ready.words[g.ready.shape.checks[i]?.[0] ?? 0]?.line ?? 0, v = (ok: boolean, why?: string, at?: number): { v: Verdict; p?: Player } => ({ v: { name, line, ok, why, at, steps: p?.steps ?? 0 }, p });
  try {
    p = new Player(g, 11 + i, o.at); p.until = o.until ?? Infinity; p.quick = !!o.quick; p.limit = o.limit ?? TURNS; const c = p.kit.checks[i]; if (!c) return v(true); name = String(c.name);
    begin(p, name); const held: unknown = p.kit.checks[i].run(hand(p)); if (held === false) throw new No('is false');
    if (p.odd) return v(false, `the screen says "${p.odd.slice(0, 60)}"`); if (!p.asked && held === undefined) return { v: { ...v(false, 'it asks nothing (p.eq, p.near, p.ok, p.says)').v, note: 'late' }, p }; return v(true);
  } catch (e) { if (e instanceof Late) throw e; const at = lineOf(e, g.ready); const none = p?.none && !(e instanceof No && !/undefined|NaN/.test(e.message)) ? ` (nothing of ${p.none} is on the screen, step ${p.steps}, page ${p.page})` : ''; const call = e instanceof No && at ? callOf(e, g.ready) : ''; return v(false, `${call ? `${call}: ` : ''}${e instanceof No || (e as Error).name === 'Error' ? '' : `${(e as Error).name}: `}${(e as Error).message}${none}`, at); }
}

/** What holds of any game: whatever is pressed nothing breaks, and what is written can be read. */
function own(g: Game, until: number, shots: Shot[]): Verdict[] {
  const out: Verdict[] = [], keys = [...new Set(g.ready.words.flatMap((w, i) => (w.k === 's' && /^(on|hit)$/.test(g.ready.words[i - 2]?.t ?? '') ? [keyOf(w.t.slice(1, -1))] : [])))].filter((k) => KEYS.includes(k)), mouse = g.ready.words.some((w) => w.t === 'mouse' || w.t === 'button');
  const put = (name: string, why: string, line = 0, at = 0): void => { if (!out.some((o) => o.why === why || (line && o.line === line))) out.push({ name, line, ok: false, why, steps: at, ...(name === READ ? { note: 'look' as const } : {}) }); };
  let over = false;
  for (let run = 0; run < 3 && performance.now() < until; run++) {
    const next = rows(77 + run), log: string[] = []; let p: Player | undefined;
    try {
      p = new Player(g, 40 + run); p.until = until; if (p.page === 'title') { if (!run) { p.wait(2); shots.push(p.shot('title')); words(p, put); } p.press('enter'); log.push('enter'); }
      if (!run && p.page === 'play') shots.push(p.shot('play, at the start'));
      for (let n = 0; p.steps < 1500; n++) {
        const was = p.page, k = keys.length && (!mouse || next() < 0.5) ? keys[Math.floor(next() * keys.length)] : undefined;
        if (k) { const long = next() < 0.4 ? Math.floor(next() * 50) : 1; p.hold(k, long + 1); log.push(k); } else if (mouse) { p.screen(); const b = p.kit.buttons, t = b[Math.floor(next() * b.length)]; if (t && next() < 0.6) p.click(t.x + t.w / 2, t.y + t.h / 2); else p.click(next() * W, next() * H); log.push('click'); }
        p.wait(Math.floor(next() * 12));
        if (!run && n === 9) { p.screen(); if (p.page === 'play') { shots.push(p.shot(`play, step ${p.steps}`)); words(p, put); } }
        if (p.page === 'over' && was !== 'over') { p.wait(2); if (!over) { if (p.end) shots.push(p.end); p.screen(); words(p, put); } over = true; p.press('enter'); }
      }
      p.screen(); if (p.odd) put('what is written means something', `the screen says "${p.odd.slice(0, 60)}"`);
    } catch (e) { if (!(e instanceof Late)) put('nothing breaks, whatever is pressed', `${(e as Error).message} (step ${p?.steps ?? 0}, after ${log.slice(-4).join(', ') || 'nothing'})`, lineOf(e, g.ready), p?.steps); } finally { p?.free(); }
  }
  return out;
}
const READ = 'words can be read';
function words(p: Player, put: (name: string, why: string) => void): void {
  const all = p.pen.said, page = p.page;
  for (const a of all) {
    if (a.x - a.w * 0.42 < 0 || a.x + a.w * 0.42 > W || a.y < 0 || a.y > H) put(READ, `"${a.text.slice(0, 40)}" goes over the edge of the screen (${page})`);
    for (const b of all) if (a !== b && all.indexOf(a) < all.indexOf(b) && a.text !== b.text && Math.abs(a.x - b.x) < (a.w + b.w) * 0.36 && Math.abs(a.y - b.y) < (a.h + b.h) * 0.36) put(READ, `"${a.text.slice(0, 30)}" and "${b.text.slice(0, 30)}" lie over each other (${page})`);
  }
}

/** What holds of any game is said once: not again for a line that a check already broke on. */
const news = (own: Verdict[], checks: Verdict[]): Verdict[] => own.filter((o) => !o.line || !checks.some((c) => c.at === o.line));
export function judge(src: string, backend: Backend | undefined, ms: number): Judged {
  const began = performance.now(), out: Judged = { checks: [], own: [], shots: [], ms: 0, blind: [], state: '', through: [], turns: 0 };
  let g: Game;
  try { g = gameOf(src, backend); new Player(g, 1).free(); } catch (e) { out.broken = { line: lineOf(e, ready(src, true)), why: `${(e as Error).name}: ${(e as Error).message}` }; return out; }
  const until = began + ms, views: { shot: Shot; at: string[] }[] = [];
  for (let i = 0; i < g.ready.shape.checks.length; i++) {
    const at = new Uint8Array(Math.max(1, g.ready.blocks.length));
    let r: ReturnType<typeof check>;
    try { r = check(g, i, { at, until: Math.max(until, performance.now() + 500) }); } catch { r = { v: { name: nameOf(g, i), line: g.ready.words[g.ready.shape.checks[i][0]].line, ok: false, why: 'there was no time to finish it', steps: 0, note: 'late' } }; }
    out.checks.push(r.v); out.through.push(at);
    if (r.p) { out.turns = Math.max(out.turns, r.p.most); for (const v of r.p.views) views.push({ ...v, shot: { ...v.shot, of: r.v.name } }); if (!r.v.ok && out.shots.length < 1 && r.v.why && !r.v.at) try { out.shots.push(r.p.shot(`where line ${r.v.line} fails`)); } catch { /* it breaks when drawn, which is said elsewhere */ } if (r.p.end && !out.shots.some((s) => s.of === 'over')) out.shots.push(r.p.end); r.p.free(); }
  }
  const seen: { shot: Shot; at: string[] }[] = [];
  const shots: Shot[] = []; out.own = news(own(g, until + 1000, shots), out.checks);
  for (const s of shots) if (!out.shots.some((x) => x.of === s.of)) out.shots.push(s);
  // Of all the checks looked at, the moments that are least alike, one of a check: what a maker has not thought of is seen there, if anywhere.
  while (views.length && seen.length < 3) { let best = 0, most = -1; views.forEach((v, i) => { const d = seen.length ? Math.min(...seen.map((x) => apart(x.at, v.at))) : v.at.filter((c, j, a) => a.indexOf(c) === j).length; if (d > most) { most = d; best = i; } }); if (most < 6 && seen.length) break; const [v] = views.splice(best, 1); seen.push(v); for (let i = views.length - 1; i >= 0; i--) if (views[i].shot.of === v.shot.of) views.splice(i, 1); }
  out.shots.push(...seen.map((v) => v.shot));
  if (out.checks.length) { const ran = out.through.reduce((a, t) => a.map((v, i) => v | t[i]), new Uint8Array(g.ready.blocks.length)); for (let i = 0; i < ran.length; i++) if (!ran[i] && !inCheck(g.ready, g.ready.blocks[i])) out.blind.push(String(g.ready.words[g.ready.blocks[i]].line)); }
  out.ms = performance.now() - began; return out;
}
const inCheck = (r: Ready, w: number): boolean => r.shape.checks.some(([a, b]) => w >= a && w <= b);

export interface Missed { line: number; how: string; /** The words around it. */ near: string; /** Share of the looks at a game played for a while that are another picture with it. */ other: number; /** 2: the game itself goes otherwise with it; 1: something in a strong colour or a number looks otherwise; 0: only greys and words do. */ rank: number }
/** The slip with what stands beside it on its line. */
const around = (src: string, s: Slip): string => { const from = src.lastIndexOf('\n', s.at - 1) + 1, e = src.indexOf('\n', s.at), to = e < 0 ? src.length : e; return src.slice(Math.max(from, s.at - 26), Math.min(to, Math.max(s.end, s.at + 26))).trim(); };
/** Break the game in one place after another; which of those does no check notice, though a player would see it? `part` of `parts` of them. */
export function missed(src: string, backend: Backend | undefined, j: Judged, part: number, parts: number, ms: number, most = Infinity): { tried: number; caught: number; same: number; missed: Missed[] } {
  const until = performance.now() + ms, g = gameOf(src, backend), out = { tried: 0, caught: 0, same: 0, missed: [] as Missed[] }, r = g.ready;
  // In an order of their own, so that when time runs out what was tried is spread over the file.
  const all = slips(src, r), next = rows(5), order = all.map((s) => [next(), s] as const).sort((a, b) => a[0] - b[0]).map(([, s]) => s).filter((_, i) => i % parts === part);
  // A slip that makes a loop run away is stopped sooner than the game itself would be: it is noticed either way.
  const limit = Math.min(TURNS, 20000 + 20 * j.turns);
  const holds = j.checks.map((c, i) => ({ i, c })).filter(({ c }) => c.ok).sort((a, b) => a.c.steps - b.c.steps);
  const blockOf = (s: Slip): number => { let best = -1; for (let i = 0; i < r.blocks.length; i++) if (r.blocks[i] < s.word && r.words[r.blocks[i]].pair > s.word) best = i; return best; };
  for (const s of order) {
    if (performance.now() > until || out.tried >= most) break;
    const block = blockOf(s), text = src.slice(0, s.at) + s.to + src.slice(s.end); let slipped: Game;
    try { slipped = gameOf(text, backend, false); } catch { continue; }
    let caught = false;
    try { for (const { i } of holds) { if (block >= 0 && !j.through[i][block]) continue; const { v, p } = check(slipped, i, { quick: true, until, limit }); p?.free(); if (!v.ok) { caught = true; break; } } if (!caught) { const o = differs(g, slipped, until, limit); if (!o) { out.same++; out.tried++; continue; } if (o < 0) caught = true; else out.missed.push({ line: s.line, how: s.how, near: around(src, s), other: o % 1 || 1, rank: Math.floor(o - 1e-9) }); } } catch (e) { if (e instanceof Late) break; throw e; }
    out.tried++; if (caught) out.caught++;
  }
  return out;
}
/** How a game played for a while differs with the slip: 0 not to be seen; else its `rank` and the share of looks that differ; below 0 it breaks (which `own` would say). */
function differs(g: Game, slipped: Game, until: number, limit: number): number {
  const keys = [...new Set(g.ready.words.flatMap((w, i) => (w.k === 's' && /^(on|hit)$/.test(g.ready.words[i - 2]?.t ?? '') ? [keyOf(w.t.slice(1, -1))] : [])))].filter((k) => KEYS.includes(k)), mouse = g.ready.words.some((w) => w.t === 'mouse' || w.t === 'button');
  const play = (x: Game): Look[] => {
    const next = rows(9), seen: Look[] = [], p = new Player(x, 40), look = (): void => { seen.push([p.mark(), stateOf(p.kit), `${p.mark(true)} ${p.pen.said.map((s) => s.text.replace(/\D+/g, ' ')).join()}`]); }; p.until = until; p.limit = limit;
    try {
      p.wait(1); look(); p.press('enter');
      for (let n = 0; n < 40; n++) {
        if (keys.length && (!mouse || n % 2)) p.hold(keys[Math.floor(next() * keys.length)], 1 + Math.floor(next() * 12)); else { p.screen(); const b = p.kit.buttons, t = b[Math.floor(next() * b.length)]; if (t && next() < 0.5) p.click(t.x + 5, t.y + 5); else p.click(next() * W, next() * H); }
        p.wait(3); if (n % 4 === 0) look(); if (p.page === 'over') { look(); p.press('enter'); }
      }
      return seen;
    } finally { p.free(); }
  };
  const a = kept.get(g) ?? play(g); kept.set(g, a);
  let b: Look[]; try { b = play(slipped); } catch (e) { if (e instanceof Late) throw e; return -1; }
  const looks = a.filter((v, i) => v[0] !== b[i]?.[0]).length / a.length; return looks && looks + (a.some((v, i) => v[1] !== b[i]?.[1]) ? 2 : a.some((v, i) => v[2] !== b[i]?.[2]) ? 1 : 0);
}
/** Its colours, all that it holds, and what counts most of what is seen: strong colours and numbers. */
type Look = [number, string, string];
const kept = new WeakMap<Game, Look[]>();
