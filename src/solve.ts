// Because a run is fully determined by scene + input, the engine can search the input
// space itself: over "which keys are held for the next few ticks", nearest-to-a-goal
// first, with identical states merged. A result is a proof that the level can be finished, as an
// input script that `kiln test` replays.
import { evalTick, finish, gap, parseExpects } from './expect.ts';
import type { Expect } from './expect.ts';
import { fmtFx } from './fx.ts';
import { run } from './run.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { fmt, parseSets, writeSets } from './set.ts';
import { freeLink, restoreLink, saveLink } from './physics.ts';
import type { SavedLink } from './physics.ts';
import { round, step, tileRows } from './sim.ts';
import type { Block } from './sim.ts';
import type { Table } from './store.ts';
import { World, registry } from './world.ts';

/** Independent copy of a world. Script systems are shared, so scripts must keep their state in components. */
export function cloneWorld(w: World): World {
  const c = new World();
  c.tick = w.tick; c.hz = w.hz; c.players = w.players; c.gx = w.gx; c.gy = w.gy; c.gz = w.gz; c.seed = w.seed; c.physics = w.physics; c.origin = w.origin;
  c.names = [...w.names];
  c.ids = new Map(w.ids);
  // Each table's columns copied as they are: no object per component.
  for (const [name, m] of w.comps) c.comps.set(name, m.clone());
  c.pressed = new Set(w.pressed);
  c.pointer = w.pointer && { ...w.pointer };
  c.overlaps = new Set(w.overlaps);
  c.events = [...w.events];
  c.pre = w.pre;
  c.post = w.post;
  return c;
}

// `phys` is the physics backend's state at this node: null before physics has started,
// undefined when it is not held (no physics, or dropped from the cache).
export interface Node { w: World; ex: Expect[]; parent: Node | null; keys: string[]; done: number; depth: number; f: number; seq: number; phys?: SavedLink | null }

/** The decimal digits of each number below 10,000, as bytes packed into an int, the first in the lowest byte. */
const DIGITS = new Int32Array(10000);
for (let v = 0; v < 10000; v++) { const t = String(v); let d = 0; for (let i = t.length - 1; i >= 0; i--) d = (d << 8) | t.charCodeAt(i); DIGITS[v] = d; }

/**
 * The states a search has seen, each by its key: the text a state is told apart by (see `key` in
 * `search`). The text is not made as a string: it is written as bytes into one buffer (a character
 * below 255 as one byte, any other as 255 and its two bytes, so two texts are equal exactly when
 * their bytes are), and a key that is new is kept in one arena, found again by a hash of its bytes.
 * The hash only says where to look: two keys are one state when all their bytes are the same.
 */
class Seen {
  /** The key being written: `n` bytes, then zeros to the end of its last 4-byte word. */
  b = new Uint8Array(4096);
  n = 0;
  /** How many keys are kept. */
  size = 0;
  private words = new Int32Array(this.b.buffer);
  private arena = new Int32Array(1 << 16);
  private top = 0;
  private at = new Int32Array(1024);
  private len = new Int32Array(1024);
  private hash = new Int32Array(1024);
  private slots = new Int32Array(2048).fill(-1);

  /** Room for `k` more bytes. */
  room(k: number): void {
    if (this.n + k + 4 <= this.b.length) return;
    let cap = this.b.length * 2;
    while (this.n + k + 4 > cap) cap *= 2;
    const b = new Uint8Array(cap);
    b.set(this.b.subarray(0, this.n));
    this.b = b;
    this.words = new Int32Array(b.buffer);
  }

  ch(c: number): void {
    this.room(3);
    if (c < 255) this.b[this.n++] = c;
    else { this.b[this.n++] = 255; this.b[this.n++] = c >> 8; this.b[this.n++] = c & 255; }
  }

  str(s: string): void {
    this.room(3 * s.length);
    const b = this.b;
    let n = this.n;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 255) b[n++] = c;
      else { b[n++] = 255; b[n++] = c >> 8; b[n++] = c & 255; }
    }
    this.n = n;
  }

  /** A whole number as `String` writes it (-0 as 0). */
  int(v: number): void {
    this.room(12);
    const b = this.b;
    let n = this.n;
    if (v < 0) { b[n++] = 45; v = -v; }
    if (v < 10000) {
      const d = DIGITS[v];
      // The digits of a number below 10,000, packed four to an int from the first: as many as it has.
      b[n++] = d & 255;
      if (v >= 10) { b[n++] = (d >> 8) & 255; if (v >= 100) { b[n++] = (d >> 16) & 255; if (v >= 1000) b[n++] = d >>> 24; } }
    } else {
      let e = n + 5;
      for (let p = 100000; p <= v; p *= 10) e++;
      n = e;
      do { const q = Math.floor(v / 10); b[--e] = 48 + v - q * 10; v = q; } while (v > 0);
    }
    this.n = n;
  }

  /** Any value as `',' + v` writes it after the comma. */
  val(v: unknown): void {
    if (typeof v === 'number' && (v | 0) === v) this.int(v);
    else this.str(typeof v === 'string' ? v : '' + v);
  }

  /** Keeps the key whose bytes are `src[off, off + len)` (written in another thread, src/solvethreads.ts), if it is new; whether it was. */
  addBytes(src: Uint8Array, off: number, len: number): boolean {
    this.n = 0;
    this.room(len);
    this.b.set(src.subarray(off, off + len));
    this.n = len;
    return this.add();
  }

  /** Keeps the key just written, if it is new; whether it was. The next key is written from the start. */
  add(): boolean {
    const n = this.n, w = (n + 3) >> 2, words = this.words, b = this.b;
    this.n = 0;
    for (let i = n; i < w * 4; i++) b[i] = 0;
    let h = n | 0;
    for (let i = 0; i < w; i++) { h = Math.imul(h ^ words[i], 0x5bd1e995); h ^= h >>> 13; }
    const slots = this.slots, mask = slots.length - 1, arena = this.arena;
    let s = h & mask;
    for (let e = slots[s]; e >= 0; e = slots[(s = (s + 1) & mask)]) {
      if (this.hash[e] !== h || this.len[e] !== n) continue;
      const a = this.at[e];
      let i = 0;
      while (i < w && arena[a + i] === words[i]) i++;
      if (i === w) return false;
    }
    const e = this.size++;
    if (e === this.at.length) {
      const grow = (x: Int32Array): Int32Array => { const y = new Int32Array(x.length * 2); y.set(x); return y; };
      this.at = grow(this.at); this.len = grow(this.len); this.hash = grow(this.hash);
    }
    if (this.top + w > this.arena.length) {
      let cap = this.arena.length * 2;
      while (this.top + w > cap) cap *= 2;
      const y = new Int32Array(cap);
      y.set(this.arena.subarray(0, this.top));
      this.arena = y;
    }
    this.arena.set(words.subarray(0, w), this.top);
    this.at[e] = this.top; this.len[e] = n; this.hash[e] = h;
    this.top += w;
    slots[s] = e;
    if (this.size * 2 > slots.length) {
      const more = new Int32Array(slots.length * 2).fill(-1), m = more.length - 1;
      for (let i = 0; i < this.size; i++) { let j = this.hash[i] & m; while (more[j] >= 0) j = (j + 1) & m; more[j] = i; }
      this.slots = more;
    }
    return true;
  }
}

/** The decimal digits of each number below 10,000, as bytes packed into an int, the first in the lowest byte. */
const DIGITS = new Int32Array(10000);
for (let v = 0; v < 10000; v++) { const t = String(v); let d = 0; for (let i = t.length - 1; i >= 0; i--) d = (d << 8) | t.charCodeAt(i); DIGITS[v] = d; }

/**
 * The states a search has seen, each by its key: the text a state is told apart by (see `key` in
 * `search`). The text is not made as a string: it is written as bytes into one buffer (a character
 * below 255 as one byte, any other as 255 and its two bytes, so two texts are equal exactly when
 * their bytes are), and a key that is new is kept in one arena, found again by a hash of its bytes.
 * The hash only says where to look: two keys are one state when all their bytes are the same.
 */
class Seen {
  /** The key being written: `n` bytes, then zeros to the end of its last 4-byte word. */
  b = new Uint8Array(4096);
  n = 0;
  /** How many keys are kept. */
  size = 0;
  private words = new Int32Array(this.b.buffer);
  private arena = new Int32Array(1 << 16);
  private top = 0;
  private at = new Int32Array(1024);
  private len = new Int32Array(1024);
  private hash = new Int32Array(1024);
  private slots = new Int32Array(2048).fill(-1);

  /** Room for `k` more bytes. */
  room(k: number): void {
    if (this.n + k + 4 <= this.b.length) return;
    let cap = this.b.length * 2;
    while (this.n + k + 4 > cap) cap *= 2;
    const b = new Uint8Array(cap);
    b.set(this.b.subarray(0, this.n));
    this.b = b;
    this.words = new Int32Array(b.buffer);
  }

  ch(c: number): void {
    this.room(3);
    if (c < 255) this.b[this.n++] = c;
    else { this.b[this.n++] = 255; this.b[this.n++] = c >> 8; this.b[this.n++] = c & 255; }
  }

  str(s: string): void {
    this.room(3 * s.length);
    const b = this.b;
    let n = this.n;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 255) b[n++] = c;
      else { b[n++] = 255; b[n++] = c >> 8; b[n++] = c & 255; }
    }
    this.n = n;
  }

  /** A whole number as `String` writes it (-0 as 0). */
  int(v: number): void {
    this.room(12);
    const b = this.b;
    let n = this.n;
    if (v < 0) { b[n++] = 45; v = -v; }
    if (v < 10000) {
      const d = DIGITS[v];
      // The digits of a number below 10,000, packed four to an int from the first: as many as it has.
      b[n++] = d & 255;
      if (v >= 10) { b[n++] = (d >> 8) & 255; if (v >= 100) { b[n++] = (d >> 16) & 255; if (v >= 1000) b[n++] = d >>> 24; } }
    } else {
      let e = n + 5;
      for (let p = 100000; p <= v; p *= 10) e++;
      n = e;
      do { const q = Math.floor(v / 10); b[--e] = 48 + v - q * 10; v = q; } while (v > 0);
    }
    this.n = n;
  }

  /** Any value as `',' + v` writes it after the comma. */
  val(v: unknown): void {
    if (typeof v === 'number' && (v | 0) === v) this.int(v);
    else this.str(typeof v === 'string' ? v : '' + v);
  }

  /** Keeps the key just written, if it is new; whether it was. The next key is written from the start. */
  add(): boolean {
    const n = this.n, w = (n + 3) >> 2, words = this.words, b = this.b;
    this.n = 0;
    for (let i = n; i < w * 4; i++) b[i] = 0;
    let h = n | 0;
    for (let i = 0; i < w; i++) { h = Math.imul(h ^ words[i], 0x5bd1e995); h ^= h >>> 13; }
    const slots = this.slots, mask = slots.length - 1, arena = this.arena;
    let s = h & mask;
    for (let e = slots[s]; e >= 0; e = slots[(s = (s + 1) & mask)]) {
      if (this.hash[e] !== h || this.len[e] !== n) continue;
      const a = this.at[e];
      let i = 0;
      while (i < w && arena[a + i] === words[i]) i++;
      if (i === w) return false;
    }
    const e = this.size++;
    if (e === this.at.length) {
      const grow = (x: Int32Array): Int32Array => { const y = new Int32Array(x.length * 2); y.set(x); return y; };
      this.at = grow(this.at); this.len = grow(this.len); this.hash = grow(this.hash);
    }
    if (this.top + w > this.arena.length) {
      let cap = this.arena.length * 2;
      while (this.top + w > cap) cap *= 2;
      const y = new Int32Array(cap);
      y.set(this.arena.subarray(0, this.top));
      this.arena = y;
    }
    this.arena.set(words.subarray(0, w), this.top);
    this.at[e] = this.top; this.len[e] = n; this.hash[e] = h;
    this.top += w;
    slots[s] = e;
    if (this.size * 2 > slots.length) {
      const more = new Int32Array(slots.length * 2).fill(-1), m = more.length - 1;
      for (let i = 0; i < this.size; i++) { let j = this.hash[i] & m; while (more[j] >= 0) j = (j + 1) & m; more[j] = i; }
      this.slots = more;
    }
    return true;
  }
}

/** How many bytes of physics snapshots a search keeps before it drops the oldest. */
const PHYSICS_CACHE = 256 * 1024 * 1024;

export interface SolveResult {
  ok: boolean;
  /** input script that satisfies the goals when ok; otherwise the input of the attempt that got furthest */
  input: string;
  tick: number;
  states: number;
  note: string;
  /** Physics scenes only: search steps that had to be simulated again because their snapshot had left the cache. */
  resimulated?: number;
  /** When not ok, what ended the search: its time, its states, or (none) every input it could try. */
  end?: 'time' | 'states' | 'none';
  /** When not ok: how many goals the furthest attempt met, and how far it still was (less is nearer). */
  met?: number;
  far?: number;
}

const GOALS = ['reach', 'gone', 'event'];

/**
 * Search for an input script that satisfies every reach/gone/event expectation without
 * breaking a `never` or a `count NAME == 0 at N`, and with which every `at` and `count` line
 * holds at its tick: a run that is past such a tick with the line false is dropped, and one that
 * has met the goals is the answer only if the lines still to come hold when the keys are let go
 * and the game runs on to the last of them, as `test` runs it. Nothing pulls the search toward
 * what such a line asks for: it is found when a run that meets the goals, or one that goes on
 * from there, happens to pass it.
 *   stepTicks  how long each key choice is held (smaller = finer control, larger search)
 *   maxStates  give up after this many distinct states (each way of the plan may use as many)
 *   budgetMs   give up after this long; the furthest attempt is reported as with maxStates
 *   rounds     a scene that is tried with several holds: the first round gives each hold this
 *              many states, each round after it twice as many, up to maxStates (see solvePlan)
 *   physicsCache  bytes of physics snapshots to keep (physics scenes only)
 *   scripts  the text of the scene's `use` files: an action they name ('a', 'b') is tried too
 * When no way is cut short by the clock the answer depends on nothing but the scene: the same
 * on every machine, however fast, and however many of the plan's ways are run at once (see solvePick).
 */
export interface SolveOptions { file?: string; mods?: Mods; stepTicks?: number; maxStates?: number; physicsCache?: number; scripts?: string; budgetMs?: number; rounds?: number }

// A body the keys push has inertia: it cannot change its course every few ticks, and a search
// that tries to makes a great many states that differ by nothing a player could do. So such a
// scene is searched with long holds first, and with shorter ones only if that finds nothing.
// One who walks a 3D floor is in the same place: five ways to go (ten with a jump) on three
// axes, and at five ticks a hold a flight of stairs is past any number of states.
const HOLDS = [20, 10, 5], SHARES = [0.25, 0.25, 0.5];
const COARSER = ', --step N for coarser moves';

/**
 * The ways `solve` tries a scene, in the order their answers count: how long each holds a key
 * choice, and either its share of a time budget when the ways are run one after another, or
 * (`rounds`) the states it may use. `kind` says what makes the scene one that is tried several
 * ways ('' for one that is tried one way).
 *
 * Without `rounds` a hold that finds nothing runs until its share of the time is gone: level 3
 * of the proof game spent 15 of its 16 seconds on holds of 20 ticks, and holds of 10 then
 * solved it in under one. With `rounds: N` the plan goes round the holds instead: each gets N
 * states, then 2N, 4N and so on up to maxStates, a hold that has no more to try dropping out.
 * What a round costs is a count of states, not of seconds, so the plan and its answer are the
 * same wherever it runs.
 */
export interface SolvePlan { tries: { stepTicks: number; share: number; maxStates?: number }[]; kind: '' | 'a rolled ball' | 'a 3D walker'; rounds: boolean }
export function solvePlan(sceneText: string, opts: SolveOptions = {}): SolvePlan {
  const first = parseScene(sceneText, opts.file).world;
  const kind = first.query('drive').length ? 'a rolled ball' : first.query('ctrl').some((id) => first.get(id, 'ctrl')!.plane === 'xz') ? 'a 3D walker' : '';
  // A hold the caller chose is the only one tried.
  if (!kind || opts.stepTicks) return { tries: [{ stepTicks: opts.stepTicks ?? 5, share: 1 }], kind, rounds: false };
  if (!opts.rounds || opts.rounds < 1) return { tries: HOLDS.map((stepTicks, i) => ({ stepTicks, share: SHARES[i] })), kind, rounds: false };
  const tries: SolvePlan['tries'] = [], most = opts.maxStates ?? 200000;
  for (let n = Math.floor(opts.rounds), last = 0; last < most; n *= 2) {
    last = Math.min(n, most);
    for (const stepTicks of HOLDS) tries.push({ stepTicks, share: 1, maxStates: last });
  }
  return { tries, kind, rounds: true };
}

/**
 * One way of the plan, alone: `index` counts from 0. `budgetMs` is this way's own, and so is
 * `maxStates` unless the plan gives the way one. Everything it is given but `mods` and
 * everything it returns is plain data, so a way can be run in a thread of its own (which loads
 * `mods` and the physics backend as the command does).
 */
export function solveTry(sceneText: string, opts: SolveOptions = {}, index = 0, plan: SolvePlan = solvePlan(sceneText, opts)): SolveResult {
  const t = plan.tries[index];
  return search(sceneText, { ...opts, stepTicks: t.stepTicks, maxStates: t.maxStates ?? opts.maxStates });
}

/**
 * What the ways tried so far decide. `results[i]` is what way i gave, or null while it is not
 * known. The answer is the first success in the order of the plan, never the first to finish:
 * a way counts only once every way before it is known to have failed. So one thread and many
 * give the same answer, to the letter, as long as no way is cut short by the clock.
 *   done    the answer stands (`result`); nothing still running can change it
 *   drop    ways not yet known that can no longer matter: whoever runs them may stop them, or
 *           never start them. A hold that has tried every input it has (it ended by neither
 *           states nor time) is not tried again with more states: its later ways are dropped.
 *   over    the clock has run out and the ways not known never will be: the first success
 *           known is the answer (which that is may then depend on the machine), or else the
 *           failure is told from what is known
 * The states of every result given are added up, so give it only results of ways not in `drop`:
 * one that finished on another thread before an earlier way made it needless is left out, or a
 * pool reports more states than one thread would.
 */
export function solvePick(plan: SolvePlan, results: (SolveResult | null | undefined)[], opts: SolveOptions = {}, over = false): { done: boolean; result?: SolveResult; drop: number[] } {
  const n = plan.tries.length, drop: number[] = [];
  // Nothing to look for is an end that is not a matter of how the keys are held.
  const final = (r: SolveResult): boolean => r.ok || (!r.input && !r.states);
  // What stands for each way: its own result, or that of the same hold where it ran out of inputs.
  const known: (SolveResult | null)[] = [];
  for (let i = 0; i < n; i++) {
    let r = results[i] ?? null;
    for (let j = 0; j < i && !r; j++) if (plan.tries[j].stepTicks === plan.tries[i].stepTicks && results[j] && !results[j]!.ok && results[j]!.end === 'none') r = results[j]!;
    known.push(r);
    if (r && !results[i]) drop.push(i);
  }
  const settled = known.findIndex((r) => r && final(r));
  if (settled >= 0) for (let i = settled + 1; i < n; i++) if (!known[i]) drop.push(i);
  let states = 0;
  for (let i = 0; i < n; i++) {
    const r = known[i];
    if (!r) { if (over) continue; return { done: false, drop }; }
    if (results[i]) states += r.states;
    if (final(r)) return { done: true, result: r.ok && n > 1 ? { ...r, states } : r, drop };
  }
  const all = known.filter((r): r is SolveResult => !!r), last = all[all.length - 1];
  const holds = [...new Set(plan.tries.map((t) => t.stepTicks))];
  const tried = holds.length > 1 ? `, holding keys for ${holds.slice(0, -1).join(', ')} and ${holds[holds.length - 1]} ticks` : '';
  const late = `gave up after ${Math.round((opts.budgetMs ?? 0) / 1000)} s (${states} states${tried}; --budget SECONDS for longer${tried ? '' : COARSER})`;
  if (!last) return { done: true, result: { ok: false, input: '', tick: 0, states: 0, note: late, end: 'time' }, drop };
  if (n === 1) {
    // The line that sends others to --step must not send one who chose a hold there again.
    const note = plan.kind && opts.stepTicks ? last.note.replace(COARSER, `; without --step ${plan.kind} is tried with holds of ${HOLDS.slice(0, -1).join(', ')} and ${HOLDS[HOLDS.length - 1]} ticks`) : last.note;
    return { done: true, result: { ...last, note }, drop };
  }
  // The furthest attempt of them all: most goals met, then nearest; the later way when two are level.
  let best = last;
  for (let i = all.length - 2; i >= 0; i--) {
    const r = all[i], m = r.met ?? 0, bm = best.met ?? 0;
    if (m > bm || (m === bm && (r.far ?? Infinity) < (best.far ?? Infinity))) best = r;
  }
  // Why it ended is said of the last way, the finest hold, which tries all that the others do. What was still open, of the furthest.
  const cut = (note: string): number => { const i = note.indexOf('; best run met'); return i < 0 ? note.length : i; };
  const timed = over || last.end === 'time';
  const why = timed ? late : last.note.slice(0, cut(last.note)).replace(COARSER, '');
  return { done: true, result: { ...best, states, end: timed ? 'time' : last.end, note: why + best.note.slice(cut(best.note)) }, drop };
}

/**
 * The ways of the plan one after another. A time budget is shared out among them, and what
 * one leaves unused goes to those after it; in rounds each way may use all the time there
 * still is, and the search is over when one is cut short by it.
 */
export function solve(sceneText: string, opts: SolveOptions = {}): SolveResult {
  const plan = solvePlan(sceneText, opts), results: (SolveResult | null)[] = plan.tries.map(() => null);
  const began = performance.now();
  let shares = plan.tries.reduce((s, t) => s + t.share, 0);
  for (let i = 0; i < plan.tries.length; i++) {
    const t = plan.tries[i], left = opts.budgetMs && Math.max(1, opts.budgetMs - (performance.now() - began));
    const budgetMs = left && (plan.rounds ? left : (left * t.share) / shares);
    shares -= t.share;
    // A way the ways before it have made needless is not run.
    if (!solvePick(plan, results, opts).drop.includes(i)) results[i] = solveTry(sceneText, { ...opts, budgetMs }, i, plan);
    const picked = solvePick(plan, results, opts, plan.rounds && results[i]?.end === 'time');
    if (picked.done) return picked.result!;
  }
  return solvePick(plan, results, opts, true).result!;
}

// A cell of the way-finding grid against a solid whose outline is not its box (`round`, `poly`,
// `poly turned`): the engine's own overlap test is asked, of the solid's components and a box
// for the cell, alone in a world of their own, so that no world of the search is touched.
const lab = new World(), labCell = lab.spawn('cell'), labWall = lab.spawn('wall');
const labPos = lab.add(labCell, 'pos', { x: 0, y: 0, z: 0 }), labBox = lab.add(labCell, 'box', { w: 0, h: 0, d: 0 });
const SHAPE = ['pos', 'box', 'solid', 'round', 'poly', 'rot', 'quat'], AXES = ['x', 'y', 'z'], SIZES = ['w', 'h', 'd'];
// What a field is made from (see `guard` in `prepare`): the outline of each wall, crate and pacing floor, and how it paces.
const GEO = [...SHAPE, 'pace'];

/**
 * Told, by a search spread over threads, of each field a thread makes or finds again: its key and a hash of what
 * the asking world has that the field is made from (src/solvethreads.ts). `saw` throws when two worlds differ there.
 */
export interface Guard { saw(key: string, geo: number, kept: boolean): void }

/**
 * A search that a caller may stop between nodes to go on with elsewhere (src/solvethreads.ts): when `now(timely, heap, seq)` says so
 * at the top of the search's loop, the search puts what it has in `state` and returns `CUT`.
 */
export interface Cut { now(timely: boolean, heap: Node[], seq: number): boolean; state?: Cutoff }
export interface Cutoff { p: Prep; heap: Node[]; seq: number; root: Node; best: Node; bestF: number; near: { n: Node; why: Expect }[]; holds: boolean; timely: boolean; began: number; before: number }
export const CUT: SolveResult = { ok: false, input: '', tick: 0, states: 0, note: 'cut' };

/**
 * What a search of a scene works with, made from the scene alone: its key choices, how a node goes
 * on (`advance`), its key (`key`, into `seen`), its order (`rank`), what `test` would say once
 * the keys are let go (`after`). The same in every thread that makes it, so a node can be gone on
 * from in any of them (src/solvethreads.ts). `timely`: the tick is part of a state (see where the
 * search ends). A scene with nothing to solve gives its failure instead.
 */
export function prepare(sceneText: string, opts: SolveOptions & { guard?: Guard }, timely: boolean) {
  const { world, expects: raw } = parseScene(sceneText, opts.file);
  if (opts.mods) { world.pre = opts.mods.pre; world.post = opts.mods.post; }
  const parsed = parseExpects(raw, world, opts.file);
  // `at` and `count` lines are read at one tick each. Those whose tick is still to come go with
  // every run (one that is behind the start, when the search goes on from an input, is not this search's to keep).
  const reads = (e: Expect): boolean => e.kind === 'at' || e.kind === 'count';
  const expects = parsed.filter((e) => !reads(e) || e.by >= world.tick);
  const lastRead = expects.reduce((m, e) => (reads(e) ? Math.max(m, e.by) : m), -1);
  // `count NAME == 0 at N` says an event must not happen up to tick N. The search treats it like
  // `never`: a run that emits NAME by then is dropped.
  const forbidden = parsed.filter((e) => e.kind === 'count' && ((e.val === 0 && (e.op === '==' || e.op === '<=')) || (e.val === 1 && e.op === '<')));
  const goals = expects.filter((e) => GOALS.includes(e.kind)).length;
  const stepTicks = opts.stepTicks ?? 5, maxStates = opts.maxStates ?? 200000;
  const fail = (note: string, tick = 0, states = 0): SolveResult => ({ ok: false, input: '', tick, states, note });
  if (!goals) return fail('nothing to solve: the scene has no reach, gone or event expectation');
  const limit = Math.max(...expects.filter((e) => GOALS.includes(e.kind)).map((e) => e.by));

  // Key choices: jumping controllers need up combined with a direction; 4-way ones do not.
  const ctrls = world.query('ctrl').map((id) => world.get(id, 'ctrl')!);
  const jumper = ctrls.some((c) => (c.jump as number) > 0), ground = ctrls.some((c) => c.plane === 'xz') || world.query('drive').some((id) => world.get(id, 'drive')!.plane !== 'xy');
  // A body the keys push is steered on the diagonals too: it has no other way round a corner at speed.
  const walk = world.query('drive').length ? [[], ['right'], ['left'], ['down'], ['up'], ['up', 'right'], ['up', 'left'], ['down', 'right'], ['down', 'left']] : [[], ['right'], ['left'], ['down'], ['up']];
  const choices = ground
    ? (jumper ? [...walk, ...walk.map((k) => ['a', ...k])] : walk)
    : jumper ? [[], ['right'], ['left'], ['up'], ['up', 'right'], ['up', 'left']] : walk;
  // `a` and `b` do nothing to the engine's own movement (except the 3D jump above), so they are
  // tried only when something reads them: a script that names one, or a button with that key.
  const keyed = world.query('button').map((id) => world.get(id, 'button')!.key);
  const waited = new Set([...parsed.filter((e) => e.kind === 'event' || e.kind === 'count').map((e) => e.a), ...world.query('when').map((id) => world.get(id, 'when')!.event as string), ...world.query('tally').map((id) => world.get(id, 'tally')!.event as string)]);
  // A field says its event on enter: the search types into it (below) and presses enter.
  if (world.query('field').some((id) => waited.has(world.get(id, 'field')!.event as string))) keyed.push('enter');
  const extra = ['a', 'b', 'enter'].filter((k) => !(ground && jumper && k === 'a') && (keyed.includes(k) || new RegExp(`['"\`]${k}['"\`]`).test(opts.scripts ?? '')));
  const moves = [...choices];
  for (const k of extra) choices.push(...moves.map((m) => [...m, k]));
  // A button no key presses is tapped (`TICK NAME tap`), when the scene has anything that could
  // answer: an action of its own, a line or a goal that waits for its event, or a script. One
  // that does nothing is left alone. Only a script makes a button later (a reset brings back what
  // the scene began with), so with one the buttons are looked for in each world the search reaches,
  // under whatever name the script gave them: a run makes the same names every time, and `test`
  // checks such a tap at its tick. (Not a name an input line cannot hold: one with a space or `#`.)
  const scripted = world.pre.length + world.post.length > 0;
  const tappable = (w: World, id: number): boolean => {
    const b = w.get(id, 'button');
    return !!b && /^[^\s#]+$/.test(w.names[id]!) && !choices.some((c) => c.includes(b.key as string)) && (b.action !== 'none' || waited.has(b.event as string) || scripted);
  };
  const tapped = world.query('button').filter((id) => tappable(world, id));
  // A control whose event something waits for is set, as a drag, a click or typing would (`TICK NAME=VALUE tap`,
  // src/ui.ts and src/widgets.ts): a slider to its least, middle and most, a field to a letter, a tab or an item of a
  // list (the first 8) picked, a link of rich text followed.
  const sets: string[] = [];
  for (const id of new Set(['slider', 'field', 'tabs', 'list', 'rich'].flatMap((c) => world.query(c)))) {
    const name = world.names[id]!, set = (v: string | number): void => { sets.push(`tap:${name}=${v}`); };
    if (!/^[^\s#]+$/.test(name)) continue;
    const sl = world.get(id, 'slider'), fd = world.get(id, 'field'), tb = world.get(id, 'tabs'), ls = world.get(id, 'list'), rc = world.get(id, 'rich');
    if (sl && waited.has(sl.event as string)) for (const v of [sl.min, ((sl.min as number) + (sl.max as number)) / 2, sl.max]) set(fmtFx(Math.round(v as number)));
    if (fd && waited.has(fd.event as string)) set('a');
    if (tb && waited.has(tb.event as string)) for (let i = 0; i < Math.min(8, world.query('page').filter((p) => world.get(p, 'page')!.tabs === name).length); i++) set(i);
    if (ls && waited.has(ls.event as string)) for (let i = 0; i < Math.min(8, String(ls.items).split('|').length); i++) set(i);
    if (rc && waited.has(rc.event as string)) for (const m of String(world.get(id, 'label')?.text).matchAll(/\[url=([^\]\s#]+)\]/g)) set(m[1]);
  }
  const taps = tapped.length > 0 || sets.length > 0 || scripted;
  const isTap = (k: string): boolean => k[3] === ':';
  /** What a node may do next: the key choices, and each button still there tapped, with the keys let go and with them held as they are. */
  const options = (n: Node): string[][] => {
    if (!taps) return choices;
    const out = [...choices], held = n.keys.filter((k) => !isTap(k));
    for (const id of scripted ? n.w.query('button') : tapped) {
      if (n.w.names[id] == null || !tappable(n.w, id)) continue;
      out.push([`tap:${n.w.names[id]}`]);
      if (held.length) out.push([...held, `tap:${n.w.names[id]}`]);
    }
    for (const s of sets) out.push([s]);
    return out;
  };

  const count = (ex: Expect[]): number => ex.filter((e) => GOALS.includes(e.kind) && e.ok).length;
  // Two states count as the same when every non-static entity matches to 1/64 of a unit.
  // Exact positions differ by rounding dust depending on the tick phase, which would make
  // almost every state unique. The merge is therefore approximate, and that is safe:
  // an answer is only reported after it has been replayed exactly.
  const fxFields = new Map<string, Set<string>>();
  for (const def of registry.values()) fxFields.set(def.name, new Set(def.fields.filter((f) => f.type === 'fx').map((f) => f.name)));
  // A wall that is as the scene wrote it says nothing about a state, and there are many of them.
  // One that moves, or that a script changes or takes away, does.
  const walls0 = world.query('solid').filter((id) => !world.has(id, 'push') && !world.has(id, 'vel') && !world.has(id, 'tiles'));
  // By columns (src/store.ts): no object is made for a component of a copied world to be read.
  // (A field a script added to a view is put in a column when its world is copied, src/store.ts `absorb`; one added
  // since the last copy is not in the key until the next. A key only merges states, and a win is replayed exactly.)
  for (const t of world.comps.values()) t.absorb();
  const asWritten = (w: World, id: number): boolean => {
    for (const [comp, m] of w.comps) {
      const was = world.comps.get(comp), r = m.at(id), wr = was ? was.at(id) : -1;
      if ((r < 0) !== (wr < 0)) return false;
      if (r < 0) continue;
      for (let k = 0; k < m.cols.length || k < was!.cols.length; k++) if (m.cols[k]?.[r] !== was!.cols[k]?.[wr]) return false;
    }
    return true;
  };
  const still = new Set(walls0);
  // A line that only forbids an event says nothing a state does not: a run that breaks it is gone.
  const told = expects.map((e) => !forbidden.includes(e));
  // Lines that read a tick before the goals run out: a run has to be at the right place at that tick.
  const early = expects.map((e, i) => told[i] && reads(e) && e.by < limit);
  const keyMaps: Table[] = [], keyFx: (boolean[] | undefined)[] = [];
  // For each component, whether each column is fixed-point (made again only when a field is added to it).
  const fxCols = new Map<string, boolean[]>();
  const fxOf = (comp: string, fields: string[]): boolean[] | undefined => {
    const fx = fxFields.get(comp);
    if (!fx) return undefined;
    let b = fxCols.get(comp);
    if (!b || b.length !== fields.length) fxCols.set(comp, (b = fields.map((f) => fx.has(f))));
    return b;
  };
  // The key of a state, written into `seen` (see Seen): the same text a string made of these parts in this order would be.
  const seen = new Seen();
  const key = (n: Node): void => {
    const K = seen;
    for (let i = 0; i < n.ex.length; i++) if (told[i]) { const ok = n.ex[i].ok; if (ok === undefined) K.ch(63); else K.val(+ok!); }
    // When it matters (see `timely` below): the same place at another tick is another state.
    if (timely) for (let i = 0; i < n.ex.length; i++) if (early[i] && n.ex[i].ok === undefined) { K.ch(64); K.val(n.w.tick); break; }
    if (n.w.gx !== world.gx || n.w.gy !== world.gy || n.w.gz !== world.gz) { K.ch(103); K.val(n.w.gx); K.ch(44); K.val(n.w.gy); K.ch(44); K.val(n.w.gz); }
    for (const id of walls0) if (n.w.names[id] == null) { K.ch(45); K.val(id); }
    // Held or not is the same world, but only one of the two can press a button's key next.
    for (const k of keyed) if (n.w.pressed.has(k as string)) { K.ch(94); K.str(`${k}`); }
    // The component maps and their fixed-point fields once per state, not once per entity.
    const w = n.w, names = w.names, tiles = w.comps.get('tiles');
    let c = 0;
    for (const [comp, m] of w.comps) { keyMaps[c] = m; keyFx[c++] = fxOf(comp, m.schema.fields); }
    for (let id = 0; id < names.length; id++) {
      const name = names[id];
      // Maps never change.
      if (name == null || tiles?.has(id) || (still.has(id) && asWritten(w, id))) continue;
      K.ch(124); K.val(name);
      for (let j = 0; j < c; j++) {
        const t = keyMaps[j], r = t.at(id);
        if (r < 0) continue;
        const fx = keyFx[j], cols = t.cols;
        // Each field's column at the entity's row; fixed-point ones to 1/64 of a unit.
        for (let k = 0; k < cols.length; k++) {
          const col = cols[k];
          if (col === undefined) continue;
          K.ch(44);
          // (By the kind of column: one place that reads all three kinds is slow.)
          if (col instanceof Int32Array) K.int(fx !== undefined && fx[k] ? col[r] >> 10 : col[r]);
          else if (col instanceof Float64Array) { const v = col[r]; if (fx !== undefined && fx[k]) K.int(v >> 10); else K.val(v); }
          else { const v = col[r]; if (fx !== undefined && fx[k]) K.int((v as number) >> 10); else K.val(v); }
        }
      }
    }
  };

  // Distance still to cover for the nearest open goal, in fixed-point units.
  const nearest = (w: World, ids: number[], others: number[]): number => {
    let m = Infinity;
    for (const i of ids) for (const o of others) {
      const g = i === o ? null : gap(w, i, o);
      if (g !== null) m = Math.min(m, Math.max(g, 0));
    }
    return m;
  };
  // Distance along the way round the walls. A straight line points through walls, and through a
  // door that is still closed. The grid lies on the plane the steered things walk on: x and y,
  // or x and z for a 3D scene (a floor plan). With tile maps it takes the first map's cell size
  // and covers every map that sits on it (rooms side by side); walls are their solid tiles plus
  // every solid thing that cannot move. A scene with no map gets a grid of half units over
  // everything that has a place (in 2D of whole units or more when the scene is too wide for
  // that). Gravity is not looked at in 2D: a way through the air counts, so for
  // a jumping game this is still closer to the truth than the straight line, no more. The field
  // for a cell is found once per set of walls (a removed door changes the set).
  const V = ground ? 'z' : 'y', VS = ground ? 'd' : 'h';
  const maps = world.query('tiles', 'pos').filter((id) => world.get(id, 'tiles')!.plane === (ground ? 'xz' : 'xy'));
  // In 3D a solid is a wall only where it stands in a body's way: the floor under the feet is
  // not one, nor a ledge a body steps up. One who jumps is stopped only by what is as tall as it.
  const steered = [...world.query('ctrl', 'pos', 'box'), ...world.query('drive', 'pos', 'box')];
  const span = !ground || !steered.length ? null : (() => {
    let top = -Infinity, feet = Infinity;
    for (const id of steered) {
      const p = world.get(id, 'pos')!, b = world.get(id, 'box')!, up = (world.get(id, 'body')?.step as number | undefined) ?? 0;
      const lo = p.y as number, hi = lo + (b.h as number);
      // y grows the way gravity pulls; with gravity the other way the feet are at the small end.
      if (world.gy >= 0) { top = Math.max(top, lo); feet = Math.min(feet, jumper ? lo + 1 : hi - up); }
      else { top = Math.max(top, jumper ? hi - 1 : lo + up); feet = Math.min(feet, hi); }
    }
    return { lo: top, hi: feet };
  })();
  // A ball the keys push meets a turned solid as the ramp it is; the grid cannot tell where that lets it through.
  const rolled = world.query('drive').length > 0;
  // How far up one of the steered gets from where it stands: the top of its jump (a tick's worth
  // short of the sum, as the engine steps it), or the ledge it walks up. 0 when heights are not looked at.
  // `leap`: how far it gets across on the way up to that top, which is as far as a gap may be wide.
  let rise = 0, leap = 0, climbs = false;
  if (span && !rolled && world.gy > 0 && !maps.length) for (const id of steered) {
    const c = world.get(id, 'ctrl'), jump = (c?.jump as number | undefined) ?? 0, up = (world.get(id, 'body')?.step as number | undefined) ?? 0;
    if (!world.has(id, 'body')) continue;
    // `body step` is what takes a body up a slope (without it a slope stops it like a wall).
    if (up > 0) climbs = true;
    rise = Math.max(rise, up, 1, Math.floor((jump * jump) / (2 * world.gy) - jump / (2 * world.hz)));
    leap = Math.max(leap, Math.floor((((c?.speed as number | undefined) ?? 0) * jump) / world.gy));
  }
  const laid = (() => {
    if (!maps.length) {
      // In 2D only where something is steered past walls that stay put; a scene of menus has neither.
      if (!ground && (!steered.length || !walls0.length)) return null;
      const all = world.query('pos', 'box');
      if (!all.length) return null;
      let size = 32768;
      let x0 = Infinity, v0 = Infinity, x1 = -Infinity, v1 = -Infinity;
      for (const id of all) {
        const p = world.get(id, 'pos')!, b = world.get(id, 'box')!;
        x0 = Math.min(x0, p.x as number); x1 = Math.max(x1, (p.x as number) + (b.w as number));
        v0 = Math.min(v0, p[V] as number); v1 = Math.max(v1, (p[V] as number) + (b[VS] as number));
      }
      // Room to jump above the highest thing and to step past the outermost.
      if (!ground) { x0 -= 4 * 65536; v0 -= 4 * 65536; x1 += 4 * 65536; v1 += 4 * 65536; }
      while (!ground && size < 1 << 19 && Math.ceil((x1 - x0) / size + 1) * Math.ceil((v1 - v0) / size + 1) > 1 << 18) size *= 2;
      x0 = Math.floor(x0 / size) * size; v0 = Math.floor(v0 / size) * size;
      const w = Math.ceil((x1 - x0) / size), h = Math.ceil((v1 - v0) / size);
      if (w < 1 || h < 1 || w * h > 1 << 18) return null;
      return { x: x0, y: v0, size, walls: new Uint8Array(w * h), w, h, exact: false };
    }
    const size = world.get(maps[0], 'tiles')!.size as number, p0 = world.get(maps[0], 'pos')!;
    const on = maps.map((id) => {
      const tl = world.get(id, 'tiles')!, p = world.get(id, 'pos')!;
      return { c: ((p.x as number) - (p0.x as number)) / size, r: ((p[V] as number) - (p0[V] as number)) / size, rows: tileRows(tl), solid: tl.solid as string, fits: tl.size === size };
    }).filter((m) => m.fits && Number.isInteger(m.c) && Number.isInteger(m.r));
    const c0 = Math.min(...on.map((m) => m.c)), r0 = Math.min(...on.map((m) => m.r));
    const w = Math.max(...on.map((m) => m.c + Math.max(...m.rows.map((r) => r.length)))) - c0;
    const h = Math.max(...on.map((m) => m.r + m.rows.length)) - r0;
    // Rooms far apart would make a field too large to be worth it.
    if (w * h > 1 << 18) return null;
    const walls = new Uint8Array(w * h);
    for (const m of on) m.rows.forEach((row, r) => { for (let c = 0; c < row.length; c++) if (m.solid.includes(row[c])) walls[(m.r - r0 + r) * w + m.c - c0 + c] = 1; });
    return { x: (p0.x as number) + c0 * size, y: (p0[V] as number) + r0 * size, size, walls, w, h, exact: true };
  })();
  // Under gravity a way has to have ground under it: where no solid that stays put lies below
  // the feet there is nothing to walk on, and the shortest way round a wall is often off the edge.
  const grid = (() => {
    if (!laid || rise || !span || !world.gy || !steered.some((id) => world.has(id, 'body') || world.has(id, 'drive'))) return laid;
    const floors = world.query('solid', 'pos', 'box').filter((id) => {
      if (world.has(id, 'push') || world.has(id, 'vel') || world.has(id, 'tiles')) return false;
      const y = world.get(id, 'pos')!.y as number, h = world.get(id, 'box')!.h as number;
      // A ball goes where its ramps take it, up or down: for it whatever is not a wall is ground.
      if (rolled) return world.has(id, 'rot') || world.has(id, 'quat') || !(y < span.hi && y + h > span.lo);
      return world.gy > 0 ? y >= span.hi : y + h <= span.lo;
    });
    if (!floors.length) return laid;
    const ground = new Uint8Array(laid.w * laid.h);
    for (const id of floors) {
      const p = world.get(id, 'pos')!, b = world.get(id, 'box')!, half = laid.size >> 1;
      const c0 = Math.max(0, Math.ceil(((p.x as number) - laid.x - half) / laid.size)), c1 = Math.min(laid.w - 1, Math.floor(((p.x as number) + (b.w as number) - laid.x - half) / laid.size));
      const r0 = Math.max(0, Math.ceil(((p[V] as number) - laid.y - half) / laid.size)), r1 = Math.min(laid.h - 1, Math.floor(((p[V] as number) + (b[VS] as number) - laid.y - half) / laid.size));
      for (let r = r0; r <= r1; r++) ground.fill(1, r * laid.w + c0, r * laid.w + c1 + 1);
    }
    for (let c = 0; c < ground.length; c++) if (!ground[c]) laid.walls[c] = 1;
    return laid;
  })();
  const fields = new Map<string, Int32Array | null>();
  // With heights: the height of each cell of a field, kept with it, and what can be shoved to
  // where it makes a step (a crate, rigid or pushed, no taller than a jump).
  const tops = new Map<string, Float64Array>();
  const stones = (w: World): number[] => (rise ? w.query('pos', 'box').filter((id) => (w.has(id, 'rigid') || w.has(id, 'push')) && !steered.includes(id) && (w.get(id, 'box')!.h as number) <= rise) : []);
  const stoneSig = (w: World, ids: number[]): string => ids.map((id) => { const p = w.get(id, 'pos')!; return `${cellOf(w, id)}:${(p.y as number) >> 14}`; }).join(',');
  // A ball the keys push keeps going. Where it is says little about where it can still get to:
  // one that rolls at an edge faster than it can brake is as good as over it, many key choices
  // before it falls, and with short holds a search that cannot see that tries every way of
  // falling first. So such a ball is looked up where it would come to rest with the keys held
  // against it. How hard the keys brake is asked of the scene once: a copy is pushed for a few ticks.
  const BRAKE_TICKS = 10;
  const brake = !rolled || !grid ? 0 : (() => {
    const w = cloneWorld(world);
    let most = 0;
    try {
      w.pressed = new Set(['right']);
      for (let i = 0; i < BRAKE_TICKS; i++) step(w);
      for (const id of w.query('drive', 'vel')) most = Math.max(most, Math.abs(w.get(id, 'vel')!.x as number));
      if (world.physics) freeLink(w);
    } catch { return 0; }
    // Speed gained in a second of pushing.
    return Math.floor((most * world.hz) / BRAKE_TICKS);
  })();
  const rest = (v: number): number => Math.trunc((v * Math.abs(v)) / (2 * brake));
  const cellOf = (w: World, id: number, coast = false): number => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    if (!grid || !p || !b) return -1;
    const v = coast && brake ? w.get(id, 'vel') : undefined;
    const px = (p.x as number) + (v ? rest(v.x as number) : 0), pv = (p[V] as number) + (v ? rest(v[V] as number) : 0);
    const cx = Math.floor((px + ((b.w as number) >> 1) - grid.x) / grid.size), cy = Math.floor((pv + ((b[VS] as number) >> 1) - grid.y) / grid.size);
    // In 2D with no map nothing bounds the level: one who is past the grid is at its edge.
    if (!ground && !grid.exact) return Math.max(0, Math.min(grid.h - 1, cy)) * grid.w + Math.max(0, Math.min(grid.w - 1, cx));
    return cx < 0 || cy < 0 || cx >= grid.w || cy >= grid.h ? -1 : cy * grid.w + cx;
  };
  // The cells an outline fills, kept by what it is and where it stands: walls seldom change, and a field is asked for often.
  const shapes = new Map<string, number[]>();
  const AV = ground ? 2 : 1, AO = ground ? 1 : 2, HELD: Block = [0, 0, 0, 0, 0, 0, 0];
  /**
   * The same for a solid whose outline is not its box: each cell whose middle the outline
   * reaches (the middle half on the finer grid; a box fills a cell by the same measure). A ramp,
   * a pillar or a wall that stands turned so leave open the cells their boxes cover and they do not.
   */
  const shaped = (w: World, id: number): boolean => !!round.meets && (w.has(id, 'round') || w.has(id, 'poly'));
  const shapeKey = (w: World, id: number): string => {
    let k = '';
    for (const c of SHAPE) { const d = w.get(id, c); k += ';'; if (d) for (const f in d) k += `${d[f]},`; }
    return k;
  };
  /** Stands the solid in the lab, and fills HELD with the box that holds it there: one that stands turned reaches out of its own. */
  const stand = (w: World, id: number): void => {
    for (const c of SHAPE) { const d = w.get(id, c); if (d) lab.add(labWall, c, d); else lab.drop(labWall, c); }
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
    for (let i = 0; i < 3; i++) { HELD[i] = p[AXES[i]] as number; HELD[i + 3] = b[SIZES[i]] as number; }
    round.grow?.(lab, labWall, HELD);
  };
  const shape = (w: World, id: number, into: Uint8Array): void => {
    const k = shapeKey(w, id);
    let cells = shapes.get(k);
    if (!cells) {
      if (shapes.size > 4096) shapes.clear();
      shapes.set(k, (cells = []));
      stand(w, id);
      const size = grid!.size;
      // Across the plane of the grid a cell is as tall as those who walk it (a 3D floor plan), or as the solid itself.
      const tall = !!span && span.hi > span.lo;
      labPos[AXES[AO]] = tall ? span!.lo : HELD[AO]; labBox[SIZES[AO]] = tall ? span!.hi - span!.lo : HELD[AO + 3];
      const meets = (cell: number, inset: number): boolean => {
        const cx = cell % grid!.w;
        labPos.x = grid!.x + cx * size + inset; labPos[V] = grid!.y + ((cell - cx) / grid!.w) * size + inset;
        labBox.w = labBox[VS] = size - 2 * inset;
        return round.meets!(lab, labCell, labWall);
      };
      const c0 = Math.max(0, Math.floor((HELD[0] - grid!.x) / size)), c1 = Math.min(grid!.w - 1, Math.floor((HELD[0] + HELD[3] - 1 - grid!.x) / size));
      const r0 = Math.max(0, Math.floor((HELD[AV] - grid!.y) / size)), r1 = Math.min(grid!.h - 1, Math.floor((HELD[AV] + HELD[AV + 3] - 1 - grid!.y) / size));
      const inset = grid!.exact ? (size >> 1) - 1 : size >> 2;
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (meets(r * grid!.w + c, inset)) cells.push(r * grid!.w + c);
      // One too thin to reach the middle of any cell stands in the cell under its own middle, where it is in that one at all.
      const mid = cellOf(w, id);
      if (!cells.length && mid >= 0 && meets(mid, 0)) cells.push(mid);
    }
    for (let i = 0; i < cells.length; i++) into[cells[i]] = 1;
  };
  // With heights: where an outline stands over the middle of a cell, and how high its top is
  // there (cell and y, one after the other): a ramp is as high as it has come by that cell, not
  // as high as its box. Found by lowering a thin column from the top of the box that holds it
  // until it meets, to a sixteenth of a unit.
  const peaks = new Map<string, number[]>();
  const peak = (w: World, id: number): number[] => {
    const k = shapeKey(w, id);
    let out = peaks.get(k);
    if (out) return out;
    if (peaks.size > 4096) peaks.clear();
    peaks.set(k, (out = []));
    stand(w, id);
    const size = grid!.size, half = size >> 1;
    const c0 = Math.max(0, Math.ceil((HELD[0] - grid!.x - half) / size)), c1 = Math.min(grid!.w - 1, Math.floor((HELD[0] + HELD[3] - grid!.x - half) / size));
    const r0 = Math.max(0, Math.ceil((HELD[2] - grid!.y - half) / size)), r1 = Math.min(grid!.h - 1, Math.floor((HELD[2] + HELD[5] - grid!.y - half) / size));
    labBox.w = labBox.d = 2;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      labPos.x = grid!.x + c * size + half - 1; labPos.z = grid!.y + r * size + half - 1; labPos.y = HELD[1]; labBox.h = HELD[4];
      if (!round.meets!(lab, labCell, labWall)) continue;
      let clear = 0, hit = HELD[4];
      while (hit - clear > 4096) {
        const h = (clear + hit) >> 1;
        labBox.h = h;
        if (round.meets!(lab, labCell, labWall)) hit = h; else clear = h;
      }
      out.push(r * grid!.w + c, HELD[1] + clear);
    }
    return out;
  };
  /** Mark the cells a solid fills: the one under its middle, and each it covers half of (a quarter on the finer grid of a scene with no map). */
  const cover = (w: World, id: number, into: Uint8Array): void => {
    if (!grid) return;
    if (shaped(w, id)) return shape(w, id, into);
    const mid = cellOf(w, id);
    if (mid >= 0) into[mid] = 1;
    const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, part = grid.size >> (grid.exact ? 1 : 2);
    const ax = (p.x as number) - grid.x, av = (p[V] as number) - grid.y, bw = b.w as number, bv = b[VS] as number;
    const c0 = Math.max(0, Math.floor(ax / grid.size)), c1 = Math.min(grid.w - 1, Math.floor((ax + bw - 1) / grid.size));
    const r0 = Math.max(0, Math.floor(av / grid.size)), r1 = Math.min(grid.h - 1, Math.floor((av + bv - 1) / grid.size));
    for (let r = r0; r <= r1; r++) {
      if (Math.min(av + bv, (r + 1) * grid.size) - Math.max(av, r * grid.size) < Math.min(part, bv)) continue;
      for (let c = c0; c <= c1; c++) if (Math.min(ax + bw, (c + 1) * grid.size) - Math.max(ax, c * grid.size) >= Math.min(part, bw)) into[r * grid.w + c] = 1;
    }
  };
  const fixed = (w: World): number[] => w.query('solid', 'pos', 'box').filter((id) => {
    if (w.has(id, 'push') || w.has(id, 'vel') || w.has(id, 'tiles')) return false;
    // With heights every solid that stays put is ground at the height of its top.
    if (!span || rise) return true;
    if (rolled && (w.has(id, 'rot') || w.has(id, 'quat'))) return false;
    const y = w.get(id, 'pos')!.y as number;
    return y < span.hi && y + (w.get(id, 'box')!.h as number) > span.lo;
  });
  // A field is kept by its walls and where it leads to, and made from the first world that asks for it: a wall a script
  // moved, or a crate somewhere else in the same cell, is not told apart. One thread asks in the order of the search;
  // threads that share a search out (src/solvethreads.ts) each in their own. Their fields are the same as long as
  // every world that asks for one has what it is made from where the first had it: `guard` is told that, as a hash.
  const guard = opts.guard;
  const geo = (w: World, to: number, walls: number[]): number => {
    let a = to | 0, b = 0x2545f491 ^ to;
    const mix = (v: number): void => { a = Math.imul(a ^ v, 0x5bd1e995); a ^= a >>> 15; b = Math.imul(b + v, 0x27d4eb2d); b ^= b >>> 13; };
    // (Where `to` is matters only for its cell, which is in the key; with heights, also for the top of a cell with nothing under it.)
    const ids = rise ? [...walls, to, ...w.query('solid', 'pace', 'pos', 'box'), ...stones(w)] : walls;
    for (const id of ids) {
      mix(id);
      for (const c of GEO) {
        const t = w.comps.get(c), r = t ? t.at(id) : -1;
        if (r < 0) { mix(-1); continue; }
        for (const col of t!.cols) {
          const v = col?.[r];
          if (typeof v === 'number') { mix(v | 0); mix((v * 4096) | 0); } else if (typeof v === 'string') { mix(v.length); for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i)); } else mix(v === undefined ? -2 : v === null ? -3 : v === true ? -4 : v === false ? -5 : -6);
        }
      }
    }
    return (a >>> 0) + (b & 0x1fffff) * 2 ** 32;
  };
  /** Steps from every cell to the cell of `to`; null when `to` is walled in or off the map. */
  const field = (w: World, to: number, walls: number[], sig: string): Int32Array | null => {
    const start = cellOf(w, to);
    if (!grid || start < 0) return null;
    const k = `${sig}|${start}`;
    const had = fields.get(k);
    if (guard) guard.saw(k, geo(w, to, walls), had !== undefined);
    if (had !== undefined) return had;
    let out: Int32Array | null = null;
    if (rise) {
      // A 3D level where things are jumped onto: each cell has the height of the highest solid under
      // its middle, and a step leads from a cell to the next only where that is no more than `rise`
      // up (down is always a way). A cell with nothing under it is no place to stand, but a jump
      // crosses as many of them as `leap` covers, and whatever else lies lower than both its ends.
      const top = new Float64Array(grid.w * grid.h).fill(Infinity), half = grid.size >> 1;
      // Which outline the height of a cell is the height of (its id and one; 0: a box, or nothing).
      const slope = new Int32Array(grid.w * grid.h);
      const lay = (x0: number, x1: number, z0: number, z1: number, y: number): void => {
        const c0 = Math.max(0, Math.ceil((x0 - grid.x - half) / grid.size)), c1 = Math.min(grid.w - 1, Math.floor((x1 - grid.x - half) / grid.size));
        const r0 = Math.max(0, Math.ceil((z0 - grid.y - half) / grid.size)), r1 = Math.min(grid.h - 1, Math.floor((z1 - grid.y - half) / grid.size));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (y < top[r * grid.w + c]) { top[r * grid.w + c] = y; slope[r * grid.w + c] = 0; }
      };
      for (const id of walls) {
        if (id === to) continue;
        if (shaped(w, id)) {
          const at = peak(w, id);
          for (let i = 0; i < at.length; i += 2) if (at[i + 1] < top[at[i]]) { top[at[i]] = at[i + 1]; slope[at[i]] = id + 1; }
          continue;
        }
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
        lay(p.x as number, (p.x as number) + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
      }
      // A platform that paces across is ground, some of the time, all along where it goes.
      for (const id of w.query('solid', 'pace', 'pos', 'box')) {
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, c = w.get(id, 'pace')!, lo = c.min as number, hi = c.max as number;
        if (c.axis === 'x') lay(lo, hi + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
        else if (c.axis === 'z') lay(p.x as number, (p.x as number) + (b.w as number), lo, hi + (b.d as number), p.y as number);
      }
      // A crate is ground where it lies now: it can be stood on, and jumped on from.
      for (const id of stones(w)) {
        if (id === to) continue;
        const p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
        lay(p.x as number, (p.x as number) + (b.w as number), p.z as number, (p.z as number) + (b.d as number), p.y as number);
      }
      tops.set(k, top);
      // What hangs over nothing is got to from the height it is at.
      if (top[start] === Infinity) top[start] = (w.get(to, 'pos')!.y as number) + (w.get(to, 'box')!.h as number);
      out = new Int32Array(grid.w * grid.h).fill(-1);
      out[start] = 0;
      // The foot of a slope and its head. A height is that of the middle of a cell: the first cell
      // of a slope is as far above the floor as the slope has risen by its middle, and the last as
      // far under the ledge the slope leads to, which for a steep one is more than a step. One
      // who climbs walks on and off all the same. So between a cell of an outline and the cell
      // beside it that is not, in the line of two cells of that outline, a step may be as much
      // higher as the outline rises from one of its cells to the next. (`c` is the cell stepped to, from `nb`.)
      const ends = (c: number, nb: number, dx: number, dy: number): boolean => {
        const cx = c % grid.w, cy = (c - cx) / grid.w;
        const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < grid.w && y < grid.h;
        // Onto the slope at `c`, which goes on up to the cell past it.
        if (slope[c] && slope[nb] !== slope[c] && inside(cx - dx, cy - dy)) {
          const on = (cy - dy) * grid.w + cx - dx;
          if (slope[on] === slope[c] && top[nb] - top[c] <= rise + Math.max(0, top[c] - top[on])) return true;
        }
        // Off the slope at `nb`, which came up from the cell behind it.
        if (slope[nb] && slope[nb] !== slope[c] && inside(cx + 2 * dx, cy + 2 * dy)) {
          const from = (cy + 2 * dy) * grid.w + cx + 2 * dx;
          if (slope[from] === slope[nb] && top[nb] - top[c] <= rise + Math.max(0, top[from] - top[nb])) return true;
        }
        return false;
      };
      // Steps of several cells: the cells are taken in the order of their distance, a list for each.
      const far = Math.max(1, Math.floor(leap / grid.size)), rings: number[][] = [[start]];
      for (let d = 0; d < rings.length; d++) for (const c of rings[d] ?? []) {
        if (out[c] !== d) continue;
        const cx = c % grid.w, cy = (c - cx) / grid.w;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let n = 1; n <= far; n++) {
          const x = cx + n * dx, y = cy + n * dy, nb = y * grid.w + x;
          if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) break;
          // Up a slope there is no step to take: one who climbs at all walks from a cell of an outline to the next cell of it.
          if (top[nb] !== Infinity && (top[nb] - top[c] <= rise || (n === 1 && climbs && ((slope[c] && slope[nb] === slope[c]) || ends(c, nb, dx, dy)))) && (out[nb] < 0 || out[nb] > d + n)) { out[nb] = d + n; (rings[d + n] ??= []).push(nb); }
          // What stands more than a jump higher than here is a wall across any jump to here.
          if (top[nb] < top[c] - rise) break;
        }
      }
      fields.set(k, out);
      return out;
    }
    const blocked = grid.walls.slice();
    for (const id of walls) if (id !== to) cover(w, id, blocked);    // What stands on a wall's cell without being one (a gem on a ledge) is still a place to get to.
    if (!grid.exact) blocked[start] = 0;
    if (!blocked[start]) {
      out = new Int32Array(grid.w * grid.h).fill(-1);
      out[start] = 0;
      const queue = [start];
      for (let i = 0; i < queue.length; i++) {
        const c = queue[i], cx = c % grid.w;
        for (const nb of [cx > 0 ? c - 1 : -1, cx < grid.w - 1 ? c + 1 : -1, c - grid.w, c + grid.w]) {
          if (nb < 0 || nb >= blocked.length || blocked[nb] || out[nb] >= 0) continue;
          out[nb] = out[c] + 1;
          queue.push(nb);
        }
      }
    }
    fields.set(k, out);
    return out;
  };

  // What the scene's own lines say takes a wall away: a trigger whose action despawns something,
  // itself or through the events it sets off (`when`, a tally's `then`). The search reads them
  // so that a shut door pulls toward its key instead of toward the door.
  const heard = new Map<string, string[]>();
  const hears = (event: string, action: string): void => { if (event) heard.set(event, [...(heard.get(event) ?? []), action]); };
  for (const id of world.query('when')) { const c = world.get(id, 'when')!; hears(c.event as string, c.action as string); }
  for (const id of world.query('tally')) { const c = world.get(id, 'tally')!; if (c.then) hears(c.event as string, `emit:${c.then}`); }
  const removes = (event: string, action: string): string[] => {
    const refs: string[] = [], done = new Set<string>();
    const hear = (ev: string): void => {
      if (!ev || done.has(ev)) return;
      done.add(ev);
      for (const a of heard.get(ev) ?? []) act(a);
    };
    const act = (a: string): void => {
      for (const part of a.split('+')) {
        if (part.startsWith('despawn:')) refs.push(part.slice(8));
        else if (part.startsWith('emit:')) hear(part.slice(5));
      }
    };
    act(action);
    hear(event);
    return refs;
  };
  // `who` has to come to the opener: its trigger's target, or (null) whoever is steered.
  interface Opener { id: number; refs: string[]; who: string | null }
  const openers: Opener[] = world.query('trigger', 'pos', 'box')
    .map((id) => { const t = world.get(id, 'trigger')!; return { id, refs: removes(t.event as string, t.action as string), who: t.target as string }; })
    .filter((o) => o.refs.length);
  // What opens from anywhere: a timer that is running, a button whose key the search presses.
  // Nothing has to be walked to, so the goal pulls along the way that will be there.
  const free: string[] = [];
  for (const id of world.query('timer')) { const t = world.get(id, 'timer')!; if (t.on) free.push(...removes(t.event as string, t.action as string)); }
  for (const id of world.query('button')) { const b = world.get(id, 'button')!; if (tapped.includes(id) || choices.some((c) => c.includes(b.key as string))) free.push(...removes(b.event as string, b.action as string)); }

  // A script says nothing the search can read, so it is asked: once, before the search, a copy
  // of the scene has the steered entity put on each thing it could touch, and the walls that
  // are gone a few ticks later are what that thing opens. When walls go only after several
  // things were touched (every gem), each of those the walls need is a key to them. This is
  // a guess about the level, like the rest of the distance: it orders the search, no more.
  const PROBE_TICKS = 3, PROBE_MOST = 48;
  const probe = (): void => {
    const hero = steered[0];
    const cands = world.query('pos', 'box').filter((id) => !steered.includes(id) && !world.has(id, 'tiles') && !world.has(id, 'solid')).slice(0, PROBE_MOST);
    if (hero === undefined || !cands.length) return;
    const visit = (w: World, c: number): void => {
      const p = w.get(hero, 'pos'), b = w.get(hero, 'box'), cp = w.get(c, 'pos'), cb = w.get(c, 'box');
      if (!p || !b || !cp || !cb) return;
      p.x = (cp.x as number) + (((cb.w as number) - (b.w as number)) >> 1);
      p.y = (cp.y as number) + (((cb.h as number) - (b.h as number)) >> 1);
      if (ground) p.z = (cp.z as number) + (((cb.d as number) - (b.d as number)) >> 1);
      w.pressed = new Set();
      for (let i = 0; i < PROBE_TICKS; i++) step(w);
    };
    /** The walls gone after the steered entity went to each of `seq` in turn (or stood still as long). */
    const tour = (seq: number[], still = false): { gone: Set<number>; w: World; at: Map<number, number> } => {
      const w = cloneWorld(world), gone = new Set<number>(), at = new Map<number, number>();
      // On a round of several the others' triggers are left out: a guard met on the way would end it.
      if (seq.length > 1 && !still) for (const id of w.query('trigger')) if (!seq.includes(id)) w.drop(id, 'trigger');
      seq.forEach((c, n) => {
        if (still) { w.pressed = new Set(); for (let i = 0; i < PROBE_TICKS; i++) step(w); } else if (w.names[c] != null) visit(w, c);
        for (const id of walls0) if (w.names[id] == null && !gone.has(id)) { gone.add(id); at.set(id, n); }
      });
      if (world.physics) freeLink(w);
      return { gone, w, at };
    };
    const add = (c: number, door: number): void => {
      const ref = world.names[door]!;
      let op = openers.find((o) => o.id === c);
      if (!op) openers.push(op = { id: c, refs: [], who: null });
      if (!op.refs.includes(ref)) op.refs.push(ref);
    };
    const idle = tour(cands, true).gone, known = new Set<number>(), taken: number[] = [];
    for (const c of cands) {
      const t = tour([c]);
      if (t.w.names[c] == null) taken.push(c);
      for (const d of t.gone) if (!idle.has(d)) { known.add(d); add(c, d); }
    }
    // A backend that keeps its own bodies does not see an entity moved under it, so only the first visit of a copy is trusted there.
    if (world.physics || taken.length < 2) return;
    const all = tour(taken);
    for (const [door, n] of all.at) {
      if (idle.has(door) || known.has(door)) continue;
      let need = taken.slice(0, n + 1);
      for (const c of [...need]) {
        const rest = need.filter((x) => x !== c);
        if (tour(rest).gone.has(door)) need = rest;
      }
      for (const c of need) add(c, door);
    }
  };
  if (grid && walls0.length && (world.pre.length || world.post.length)) {
    // A script that cannot bear being asked this way leaves the search as it was.
    const before = openers.length;
    try { probe(); } catch { openers.length = before; }
  }

  // A goal with no way to it yet still pulls, but less than any goal that can be walked to. One
  // whose way a trigger would open pulls toward that trigger, between the two.
  const NO_WAY = 2 ** 27, OPENS = 2 ** 26, LEVEL = 2 ** 24, KEY = 2 ** 22, STEP = 2 ** 25;
  /**
   * A ledge too high to jump to, and a crate that would make a step of it: how far the crate is
   * from the nearest cell where it would (beside a cell the way goes on from, and no more than a
   * jump under it once the crate is there), with how far `who` are from where they could shove it
   * that way (behind it, going round it when they are on the wrong side), as the lesser part.
   * Infinity when no crate would do.
   */
  const stepped = (w: World, f: Int32Array, top: Float64Array, who: number[]): number => {
    let best = Infinity;
    for (const s of stones(w)) {
      const h = w.get(s, 'box')!.h as number, at = cellOf(w, s);
      if (at < 0) continue;
      const sx = at % grid!.w, sy = (at - sx) / grid!.w;
      let near = Infinity, tx = 0, ty = 0;
      for (let c = 0; c < f.length; c++) {
        if (f[c] < 0) continue;
        const cx = c % grid!.w, cy = (c - cx) / grid!.w;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = cx + dx, y = cy + dy, nb = y * grid!.w + x;
          if (x < 0 || y < 0 || x >= grid!.w || y >= grid!.h || f[nb] >= 0 || top[nb] === Infinity) continue;
          if (top[nb] - h - top[c] > rise || top[nb] - h < top[c]) continue;
          const far = Math.abs(x - sx) + Math.abs(y - sy);
          if (far < near) { near = far; tx = x - sx; ty = y - sy; }
        }
      }
      if (near === Infinity) continue;
      let come = Infinity;
      // The axis the crate has to go along, and which way: 0 when it is there already.
      const a = Math.abs(tx) >= Math.abs(ty) ? 'x' : V, o2 = a === 'x' ? V : 'x', way = Math.sign(a === 'x' ? tx : ty);
      const sp = w.get(s, 'pos')!, sb = w.get(s, 'box')!, len = (n: string): string => (n === 'x' ? 'w' : VS);
      for (const o of who) {
        const g = o === s ? null : gap(w, s, o), p = w.get(o, 'pos'), b = w.get(o, 'box');
        if (g === null || !p || !b) continue;
        if (!way) { come = Math.min(come, Math.max(g, 0)); continue; }
        // From the middle of the crate to the middle of the one who shoves, along and across.
        const along = ((p[a] as number) + ((b[len(a)] as number) >> 1) - (sp[a] as number) - ((sb[len(a)] as number) >> 1)) * way;
        const side = Math.abs((p[o2] as number) + ((b[len(o2)] as number) >> 1) - (sp[o2] as number) - ((sb[len(o2)] as number) >> 1));
        const clear = ((b[len(a)] as number) + (sb[len(a)] as number)) >> 1, wide = ((b[len(o2)] as number) + (sb[len(o2)] as number)) >> 1;
        // Ahead of it and in its way: out to the side first, and back in behind it.
        come = Math.min(come, Math.abs(along + clear) + side + (along > -clear && side < wide ? 2 * (wide - side) : 0));
      }
      if (come === Infinity) continue;
      best = Math.min(best, near * grid!.size * 16 + come);
    }
    return best;
  };
  /** From `i` to the nearest of `others`. `shut` is filled with those of them no way leads to. */
  const toward = (w: World, i: number, others: number[], walls: number[], level: number, chain: number[], shut?: number[]): number => {
    const lie = stones(w), sig = lie.length ? `${walls.join(',')}/${stoneSig(w, lie)}` : walls.join(',');
    const f = field(w, i, walls, sig);
    const from = cellOf(w, i), closed: number[] = [], high = rise ? tops.get(`${sig}|${from}`) : undefined;
    let m = Infinity;
    for (const o of others) {
      if (i === o) continue;
      const g = gap(w, i, o);
      if (g === null) continue;
      // The straight gap, plus the cells the walls add to the way: smooth where nothing is in
      // the way, and right about which side of a wall is nearer.
      const at = cellOf(w, o, rolled && w.has(o, 'drive'));
      let steps = f && at >= 0 ? f[at] : -1;
      // On the finer grid a body beside a wall, or at the edge of its floor, can have its middle in a cell that is not part of the way: the cell next to it will do.
      if (steps < 0 && f && at >= 0 && !grid!.exact) for (const nb of [at - 1, at + 1, at - grid!.w, at + grid!.w]) if (f[nb] >= 0 && (steps < 0 || f[nb] + 1 < steps) && (!high || high[at] === Infinity || high[at] - high[nb] <= rise)) steps = f[nb] + 1;
      if (steps < 0) { closed.push(o); m = Math.min(m, Math.max(g, 0) + NO_WAY); continue; }
      const direct = Math.abs((from % grid!.w) - (at % grid!.w)) + Math.abs(Math.floor(from / grid!.w) - Math.floor(at / grid!.w));
      m = Math.min(m, Math.max(g, 0) + Math.max(0, steps - direct) * grid!.size);
    }
    if (m < NO_WAY || !closed.length) return m;
    shut?.push(i);
    if (f && lie.length && level === 0) {
      const d = stepped(w, f, high!, closed);
      if (d !== Infinity) return STEP + Math.min(d, STEP - 1);
    }
    if (level >= 3) return m;
    const live = openers.filter((op) => w.names[op.id] != null && !chain.includes(op.id) && op.id !== i);
    const doors = (ops: typeof openers): Set<number> => {
      const out = new Set<number>();
      for (const op of ops) for (const r of op.refs) for (const id of w.match(r)) if (walls.includes(id)) out.add(id);
      return out;
    };
    const opens = (ops: typeof openers): boolean => {
      const gone = doors(ops);
      if (!gone.size) return false;
      const rest = walls.filter((id) => !gone.has(id)), f2 = field(w, i, rest, rest.join(','));
      return !!f2 && closed.some((o) => { const at = cellOf(w, o); return at >= 0 && f2[at] >= 0; });
    };
    let keys = live.filter((op) => opens([op]));
    // Two doors in a row: no one key is enough, all of them together are.
    if (!keys.length && live.length > 1 && opens(live)) keys = live.filter((op) => doors([op]).size);
    let best = Infinity;
    for (const op of keys) best = Math.min(best, toward(w, op.id, op.who === null ? steered.filter((id) => w.names[id] != null) : w.match(op.who), walls, level + 1, [...chain, op.id]));
    // Each key taken has to bring the goal nearer, though the next one is further off than this one was.
    if (best < OPENS) best += Math.min(keys.length - 1, 3) * KEY;
    if (best >= NO_WAY) {
      if (!free.length) return m;
      const gone = new Set<number>();
      for (const r of free) for (const id of w.match(r)) if (walls.includes(id)) gone.add(id);
      if (!gone.size) return m;
      best = toward(w, i, others, walls.filter((id) => !gone.has(id)), level + 1, chain);
      if (best >= NO_WAY) return m;
    }
    return best >= OPENS ? best + LEVEL : OPENS + Math.min(best, LEVEL - 1);
  };
  const walked = (w: World, ids: number[], others: number[], shut?: number[]): number => {
    if (!grid) return nearest(w, ids, others);
    const walls = fixed(w);
    let m = Infinity;
    for (const i of ids) m = Math.min(m, toward(w, i, others, walls, 0, [], shut));
    return m;
  };
  /** Who has to meet whom for a goal: pairs of (those waited at, those who come). */
  const meetings = (w: World, e: Expect): [number[], number[]][] => {
    if (e.kind === 'reach') return [[w.match(e.b), w.match(e.a)]];
    // gone: whoever the entity's own trigger waits for. event: the triggers that emit it.
    const ids = e.kind === 'gone' ? w.match(e.a) : w.query('trigger').filter((id) => w.get(id, 'trigger')!.event === e.a);
    return ids.filter((id) => w.has(id, 'trigger')).map((id) => [[id], w.match(w.get(id, 'trigger')!.target as string)]);
  };
  // A goal that comes about by itself (a bolt that flies to its mark, a puck the gate sweeps into
  // its pen) gets nearer with every tick whatever the keys do. Were it to pull like the others,
  // the nearest goal would be that one, and a run that stands still would look as good as any
  // until it is met, with the time the steered one needed long gone (turnstile: 200,000 states
  // and no answer; 356 now). So while a goal is open that the steered one, or something it can
  // shove, has to come to, only such goals pull.
  const ours = (w: World, id: number): boolean => steered.includes(id) || w.has(id, 'push') || w.has(id, 'rigid');
  const heuristic = (n: Node): number => {
    let h = Infinity, own = Infinity;
    for (const e of n.ex) {
      if (e.ok || !GOALS.includes(e.kind)) continue;
      let d = Infinity;
      for (const [at, who] of meetings(n.w, e)) d = Math.min(d, walked(n.w, at, who));
      if (e.kind === 'reach') {
        // When the thing that has to arrive is not steered directly (a crate), getting the
        // steered entity next to it comes first; that is a much weaker pull than the goal itself.
        const ctrl = n.w.query('ctrl'), movers = n.w.match(e.a).filter((id) => !ctrl.includes(id));
        if (movers.length) { const c = walked(n.w, movers, ctrl); if (c !== Infinity) d = d * 16 + c; }
      } else if (d !== Infinity) {
        // The same when a trigger waits for a crate: nothing brings the two together until the
        // steered entity is at the crate, so that pulls first.
        const ctrl = n.w.query('ctrl'), crates: number[] = [];
        for (const [at, who] of meetings(n.w, e)) for (const id of [...at, ...who]) if (n.w.has(id, 'push') && !ctrl.includes(id) && !crates.includes(id)) crates.push(id);
        if (crates.length && ctrl.length) { const c = walked(n.w, crates, ctrl); if (c !== Infinity) d = d * 16 + c; }
      }
      h = Math.min(h, d);
      if (d < own && meetings(n.w, e).some(([at, who]) => at.some((id) => ours(n.w, id)) || who.some((id) => ours(n.w, id)))) own = d;
    }
    if (own !== Infinity) h = own;
    return h === Infinity ? 0 : h;
  };
  /** Said with a failure when the walls, not the search, are why: nothing in the scene opens a way to the goal. */
  const walledIn = (w: World, e: Expect): string => {
    if (!grid?.exact) return '';
    const shut: number[] = [];
    let d = Infinity;
    for (const [at, who] of meetings(w, e)) d = Math.min(d, walked(w, at, who, shut));
    if (d < NO_WAY || !shut.length) return '';
    return `; the walls leave no way to ${[...new Set(shut.map((id) => w.names[id]))].slice(0, 3).join(', ')}, and no trigger in the scene takes one of them away`;
  };
  // Order: fewer open goals first, then nearer to one, then shorter inputs; ties by age.
  // All integers, so the search order (and the answer) is the same on every machine.
  // A `gone #tag` goal is met one member at a time: each one still there counts, below a whole goal.
  const left = (n: Node): number => n.ex.reduce((s, e) => s + (e.kind === 'gone' && !e.ok ? Math.min(n.w.match(e.a).length, 63) : 0), 0);
  const rank = (n: Node): number => (goals - n.done) * 2 ** 36 + left(n) * 2 ** 29 + heuristic(n) + n.depth * 2048;

  // Physics scenes. A backend's state is too large to keep at every node, so snapshots
  // live in a cache with a byte budget. A node whose snapshot was dropped gets it back by
  // restoring the nearest ancestor that still has one and running the inputs between
  // them again; a restored snapshot continues exactly, so that gives the same state.
  const physics = !!world.physics, held: Node[] = [];
  let heldBytes = 0;
  const keep = (n: Node, saved: SavedLink | null): void => {
    n.phys = saved;
    if (!saved) return;
    held.push(n);
    heldBytes += saved.bytes;
    while (heldBytes > (opts.physicsCache ?? PHYSICS_CACHE) && held.length > 1) {
      const old = held.shift()!;
      heldBytes -= old.phys!.bytes;
      old.phys = undefined;
    }
  };
  // How many runs each `at` or `count` line ended, to say so when nothing is found.
  const cutBy = new Map<string, number>();
  // Whether a line that reads a tick before the goals run out ended a run; steps simulated again (physics).
  const st = { cutEarly: false, resimulated: 0 };
  /** Advance a copy of a node's world by one key choice. Returns false if a `never` broke, or a line that reads this tick is false. */
  const advance =(w: World, ex: Expect[], keys: string[]): boolean => {
    // A button answers a key going down, not one held, so the search says which went down, as the input it writes will.
    // A tap is not held: it goes down with the first tick of the choice and is over.
    const down = keyed.length || taps ? keys.filter((k) => isTap(k) || (keyed.includes(k) && !w.pressed.has(k))) : [];
    w.pressed = new Set(taps ? keys.filter((k) => !isTap(k)) : keys);
    for (let i = 0; i < stepTicks; i++) {
      if (!i && down.length) step(w, new Map([[w.tick, down.map((k): [string, boolean] => [k, true])]]));
      else step(w);
      evalTick(w, ex);
      const broke = ex.findIndex((e) => e.ok === false);
      if (broke >= 0) {
        if (reads(ex[broke]) && told[broke]) { cutBy.set(ex[broke].text, (cutBy.get(ex[broke].text) ?? 0) + 1); if (ex[broke].by < limit) st.cutEarly = true; }
        return false;
      }
      let over = false;
      for (let j = w.events.length - 1; j >= 0 && w.events[j].tick === w.tick; j--) {
        if (forbidden.some((f) => f.a === w.events[j].name && w.tick <= f.by)) return false;
        if (w.events[j].name === 'load' && w.events[j].a) over = true;
      }
      // A trigger that loads another scene ends this one: whatever is still open stays open.
      if (over) return count(ex) === goals;
    }
    return true;
  };
  const physicsAt = (n: Node): SavedLink | null => {
    if (n.phys !== undefined) return n.phys;
    const path: Node[] = [];
    let from: Node = n;
    while (from.phys === undefined) { path.unshift(from); from = from.parent!; }
    const w = cloneWorld(from.w);
    restoreLink(w, from.phys);
    const ex = from.ex.map((e) => ({ ...e }));
    for (const p of path) advance(w, ex, p.keys);
    st.resimulated += path.length;
    const saved = saveLink(w);
    freeLink(w);
    keep(n, saved);
    return saved;
  };

  /**
   * What `test` goes on to do once the input has ended: every key is let go, and the game runs on
   * to the last tick a line reads (or until the scene loads another). The first `at` or `count`
   * line that is false then, or null: only a run for which it is null is an answer. (`never`
   * lines are not looked at here: one that breaks after the goals is told by the command.)
   * `hold`: the keys the run ends with are kept down to that last tick instead, as an input that
   * never lets go of them does. Holding on walks further, so then a `never` may not break either.
   */
  const after = (n: Node, hold = false): Expect | null => {
    if (!n.ex.some((e) => reads(e) && e.ok === undefined)) return null;
    const ex = n.ex.filter((e) => e.ok === undefined && (reads(e) || (hold && e.kind === 'never'))).map((e) => ({ ...e }));
    const w = cloneWorld(n.w);
    let load: string | undefined;
    for (let j = w.events.length - 1; j >= 0 && w.events[j].tick === w.tick; j--) if (w.events[j].name === 'load' && w.events[j].a) load = String(w.events[j].a);
    if (load === undefined) {
      if (physics) restoreLink(w, physicsAt(n));
      w.pressed = new Set(hold ? n.keys.filter((k) => !isTap(k)) : []);
      while (w.tick < lastRead && load === undefined && !ex.some((e) => e.ok === false)) {
        const heard = w.events.length;
        step(w);
        evalTick(w, ex);
        for (let i = heard; i < w.events.length && load === undefined; i++) if (w.events[i].name === 'load' && w.events[i].a) load = String(w.events[i].a);
      }
      if (physics) freeLink(w);
    }
    finish(ex, w, load);
    return ex.find((e) => e.ok === false) ?? null;
  };
  evalTick(world, expects);
  return { world, expects, goals, limit, lastRead, stepTicks, maxStates, taps, isTap, choices, told, reads, options, count, key, seen, rank, advance, after, walledIn, physics, physicsAt, keep, cutBy, st, fail };
}
export type Prep = Exclude<ReturnType<typeof prepare>, SolveResult>;

/**
 * One way of searching a scene. `timely`, `began` and `before` are for the second pass a scene
 * with `at` lines may need (see where the search ends): the tick is then part of a state, the
 * clock is the first pass's, and the states of the first pass are counted with this one's.
 */
function search(sceneText: string, opts: SolveOptions & { guard?: Guard }, timely = false, began = performance.now(), before = 0, cut?: Cut): SolveResult {
  const p = prepare(sceneText, opts, timely);
  if ('ok' in p) return p;
  const { world, expects, goals, limit, lastRead, maxStates, options, count, key, seen, rank, advance, after, physics, physicsAt, keep, isTap, st } = p;
  const heap: Node[] = [];
  const less = (a: Node, b: Node): boolean => a.f < b.f || (a.f === b.f && a.seq < b.seq);
  const push = (n: Node): void => {
    let i = heap.push(n) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!less(heap[i], heap[up])) break;
      [heap[i], heap[up]] = [heap[up], heap[i]];
      i = up;
    }
  };
  const pop = (): Node => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };

  let seq = 0;
  const root: Node = { w: world, ex: expects, parent: null, keys: [], done: count(expects), depth: 0, f: 0, seq: seq++, phys: physics ? null : undefined };
  key(root);
  seen.add();
  push(root);
  // The first run that met every goal and then failed a line that reads a later tick, and that line.
  const near: { n: Node; why: Expect }[] = [];
  // Whether the answer keeps its last keys down to the last tick a line reads (letting go failed one, holding on does not).
  let holds = false;
  const settled = (n: Node): boolean => {
    const why = after(n);
    if (!why) return true;
    if (n.keys.some((k) => !isTap(k)) && !after(n, true)) return (holds = true);
    if (!near.length) near.push({ n, why });
    return false;
  };
  // Furthest attempt so far: fewest open goals, then nearest to the next one.
  let best = root, bestF = Infinity, goal: Node | null = root.done === goals && settled(root) ? root : null;

  // The time is counted from where this search began: reading the scene and asking it about its
  // doors is part of what the caller waits for. It is looked at between key choices too, since
  // in a physics scene one node's choices can take a good part of a second.
  const deadline = opts.budgetMs ? began + opts.budgetMs : Infinity;
  let late = false;
  search: while (heap.length && !goal && seen.size <= maxStates) {
    if (cut && cut.now(timely, heap, seq)) { cut.state = { p, heap, seq, root, best, bestF, near, holds, timely, began, before }; return CUT; }
    if (performance.now() > deadline) { late = true; break; }
    const n = pop();
    // A run that has met the goals goes on only for the lines that read a later tick.
    if (n.w.tick >= (n.done === goals ? Math.max(limit, lastRead) : limit)) continue;
    for (const keys of options(n)) {
      if (performance.now() > deadline) { late = true; break search; }
      const c: Node = { w: cloneWorld(n.w), ex: n.ex.map((e) => ({ ...e })), parent: n, keys, done: 0, depth: n.depth + 1, f: 0, seq: seq++ };
      if (physics) restoreLink(c.w, physicsAt(n));
      const alive = advance(c.w, c.ex, keys);
      if (alive) key(c);
      const fresh = alive && seen.add();
      if (physics) {
        if (fresh) keep(c, saveLink(c.w));
        freeLink(c.w);
      }
      if (!fresh) continue;
      c.done = count(c.ex);
      if (c.done === goals) {
        if (settled(c)) { goal = c; break; }
        // A scene that has loaded another is over: no key can mend what it left false.
        if (c.w.events.some((e) => e.tick === c.w.tick && e.name === 'load' && e.a)) continue;
      }
      c.f = rank(c);
      if (c.f - c.depth * 2048 < bestF) { best = c; bestF = c.f - c.depth * 2048; }
      push(c);
    }
  }

  return conclude(p, { root, goal, best, bestF, near, holds, late }, seen.size + before, () => search(sceneText, opts, true, began, seen.size + before, cut), timely, opts);
}

/** `search`, which `cut` may stop between nodes (see Cut). `opts` as `solveTry` gives it: one hold, its states. */
export const searchCut = (sceneText: string, opts: SolveOptions & { guard?: Guard }, cut: Cut, timely = false, began = performance.now(), before = 0): SolveResult => search(sceneText, opts, timely, began, before, cut);

/** A node as `conclude` reads it: its world and lines when it is told of (best, near), the keys of the way to it. */
export interface Ended { w: World; ex: Expect[]; parent: Ended | null; keys: string[]; done: number }

/**
 * What a search that has stopped says: the answer (`goal`), or else the furthest attempt
 * (`best`, or `near`: met every goal and then failed a later line). `again`: the second pass
 * with the tick in a state (see below), when this one may need it.
 */
export function conclude<R>(p: Prep, s: { root: Ended; goal: Ended | null; best: Ended; bestF: number; near: { n: Ended; why: Expect }[]; holds: boolean; late: boolean }, states: number, again: () => R, timely: boolean, opts: SolveOptions): SolveResult | R {
  const { goals, limit, lastRead, maxStates, stepTicks, taps, isTap, cutBy, walledIn, fail, physics, st, seen } = p;
  const { root, goal, best, bestF, near, holds, late } = s;
  // Walk back to the root and write key changes as an input script.
  const script = (end: Ended, heldTo = 0): string => {
    const path: Ended[] = [];
    for (let n: Ended | null = end; n && n.parent; n = n.parent) path.unshift(n);
    const lines: string[] = [];
    let held: string[] = [], t = root.w.tick;
    for (const n of path) {
      const keys = taps ? n.keys.filter((k) => !isTap(k)) : n.keys;
      for (const a of held) if (!keys.includes(a)) lines.push(`${t} ${a} up`);
      for (const a of keys) if (!held.includes(a)) lines.push(`${t} ${a} down`);
      for (const a of n.keys) if (isTap(a)) lines.push(`${t} ${a.slice(4)} tap`);
      held = keys;
      t += stepTicks;
    }
    for (const a of held) lines.push(`${Math.max(t, heldTo)} ${a} up`);
    return lines.join('\n') + (lines.length ? '\n' : '');
  };

  if (!goal) {
    const end = late ? 'time' : seen.size > maxStates ? 'states' : 'none';
    // Two runs that come to the same place are one state, whichever tick each is at: that is what
    // keeps a search small, and it is wrong for a line that reads an early tick (`at 60
    // hero.pos.y > 5`), which the run that came first may fail and one that came later, or that
    // waited, pass. So when such a line has ended runs and nothing was found, the scene is
    // searched once more with the tick as part of a state for as long as such a line is open.
    if (!timely && st.cutEarly && !late) return again();
    const gaveUp = late ? `gave up after ${Math.round(opts.budgetMs! / 1000)} s (${states} states; --budget SECONDS for longer, --step N for coarser moves)` : seen.size > maxStates ? `gave up after ${maxStates} states` : '';
    // Lines that read a tick and ended runs: the one that ended most is named, since it may be why nothing was found.
    const worst = [...cutBy].sort((a, b) => b[1] - a[1])[0];
    const cut = worst ? `; ${worst[1]} run${worst[1] > 1 ? 's' : ''} ended at: ${worst[0]}` : '';
    if (near.length) {
      // The goals were met, and a line that reads a later tick was false with every way of going on that was tried.
      const { n, why: e } = near[0];
      return { ...fail(`${gaveUp || `no input meets the goals and every line that reads a tick, by tick ${Math.max(limit, lastRead)}`}; best run met ${goals}/${goals} at tick ${n.w.tick}, and then fails: ${e.text}${e.note ? ` (${e.note})` : ''}${cut}`, n.w.tick, states), input: script(n), end, met: goals, far: 0 };
    }
    const open = best.ex.find((e) => GOALS.includes(e.kind) && !e.ok)!;
    return { ...fail(`${gaveUp || `no input reaches the goals by tick ${limit}`}; best run met ${best.done}/${goals}, still open: ${open.text}${open.note ? ` (${open.note})` : ''}${walledIn(best.w, open)}${cut}`, best.w.tick, states), input: script(best), end, met: best.done, far: bestF };
  }

  return { ok: true, input: script(goal, holds ? lastRead : 0), tick: goal.w.tick, states, note: '', ...(physics ? { resimulated: st.resimulated } : {}) };
}

/**
 * `tune`: a number of the scene is looked for instead of an input. One field of one entity is
 * given each value of a range in turn, written into the scene as `set` and `--write` write it,
 * and the scene is run as `test` runs it (or solved, with `solve`); a value passes when every
 * expect does.
 *   what       ENTITY.COMP.FIELD, as an `expect at` line names a field (a number, not a text)
 *   min, max   the range, as numbers are written in a scene
 *   step       the grain of the answer (default 0.01; 1 for a whole-number field)
 *   cuts       how many stretches the range is first cut into (default 16)
 *   input, inputFile, ticks   as for a run: the input the scene is played with
 *   solve      a value passes when `solve` finds an input for it (maxStates each, default 20000;
 *              no clock, so the answer is the same on every machine). stepTicks, scripts: as for solve
 * How: the ends of the stretches are tried in order (17 runs). Of the runs of neighbours that
 * pass, the widest is taken (the first of equals), each of its two ends is found to the grain
 * by halving, and the answer is its middle: the value with the most room on both sides, so
 * that the next change to the scene is least likely to break it. A stretch that passes but is
 * narrower than a cut can be missed; a narrower range or more cuts finds it.
 */
export interface TuneOptions {
  file?: string; mods?: Mods; input?: string; inputFile?: string; ticks?: number;
  what: string; min: string | number; max: string | number; step?: string | number; cuts?: number;
  solve?: boolean; maxStates?: number; stepTicks?: number; scripts?: string;
}
export interface TuneResult {
  ok: boolean;
  /** The value found, as it is written in a scene; '' when none passes. */
  value: string;
  /** The stretch of values around it that pass, as written. */
  from: string;
  to: string;
  /** The value the scene has now ('' when the entity has no such component), and whether it lies in that stretch. */
  was: string;
  wasIn: boolean;
  /** The line that makes the change when given to `set`: `0 ball vel y=-3.47`. */
  set: string;
  /** The scene with the value written into it ('' when none passes). */
  scene: string;
  /** How many times the scene was run or solved. */
  runs: number;
  /** Every value tried, in the order of the values, and what it gave: '' when it passed, else the first expect that failed. */
  tried: { value: string; ok: boolean; why: string }[];
  /** '' when ok; else why not, as one line. */
  note: string;
  /** With `solve`: the input found for `value`. */
  input?: string;
}
export function tune(sceneText: string, opts: TuneOptions): TuneResult {
  const none = (note: string, runs = 0, tried: TuneResult['tried'] = [], was = ''): TuneResult => ({ ok: false, value: '', from: '', to: '', was, wasIn: false, set: '', scene: '', runs, tried, note });
  const [name, comp, field, more] = opts.what.trim().split(/[.\s]+/);
  if (!name || !comp || !field || more !== undefined) return none(`'${opts.what}' must be ENTITY.COMP.FIELD (e.g. ball.vel.y)`);
  const fd = registry.get(comp)?.fields.find((f) => f.name === field);
  if (!fd) return none(`unknown field '${comp}.${field}'`);
  if (fd.type === 'str') return none(`${comp}.${field} is a text, not a number`);
  // The values tried are decimal numbers of so many places, counted as whole numbers of the last place.
  const num = /^-?\d+(?:\.(\d+))?$/, texts = [String(opts.min), String(opts.max), String(opts.step ?? (fd.type === 'int' ? 1 : 0.01))];
  const bad = texts.find((t) => !num.test(t));
  if (bad !== undefined) return none(`'${bad}' is not a number`);
  const places = Math.max(...texts.map((t) => num.exec(t)![1]?.length ?? 0));
  if (places > (fd.type === 'int' ? 0 : 4)) return none(fd.type === 'int' ? `${comp}.${field} is a whole number: min, max and step must be too` : 'min, max and step take four decimal places at most');
  const unit = 10 ** places, [lo, hi, grain] = texts.map((t) => Math.round(Number(t) * unit));
  if (grain < 1) return none('step must be above 0');
  if (hi < lo) return none(`min ${texts[0]} is above max ${texts[1]}`);
  const last = Math.floor((hi - lo) / grain);
  const written = (k: number): string => {
    const v = lo + k * grain, a = Math.abs(v), frac = places ? String(a % unit).padStart(places, '0').replace(/0+$/, '') : '';
    return `${v < 0 ? '-' : ''}${Math.floor(a / unit)}${frac ? `.${frac}` : ''}`;
  };
  // The scene's own checks see each value: one it cannot hold (a box of no size) fails like any other.
  const line = (k: number): string => `0 ${name} ${comp} ${field}=${written(k)}`;
  const put = (k: number): { text: string; why: string } => {
    try {
      const read = parseSets(line(k)), w = read.diags.length ? null : writeSets(sceneText, read.sets, opts.file ?? 'scene');
      const diag = read.diags[0] ?? w!.diags[0];
      return diag ? { text: '', why: fmt(diag) } : { text: w!.text, why: '' };
    } catch (e) { return { text: '', why: (e as Error).message.split('\n')[0] }; }
  };
  let start: ReturnType<typeof parseScene>;
  try { start = parseScene(sceneText, opts.file); } catch (e) { return none((e as Error).message.split('\n')[0]); }
  const id = start.world.ids.get(name), now = id === undefined ? undefined : start.world.get(id, comp)?.[field];
  if (id === undefined) return none(`no entity '${name}' in the scene`);
  const was = now === undefined ? '' : fd.type === 'fx' ? fmtFx(now as number) : String(now);
  // A fault that is not about the value (an entity a tile map spawned has no lines to write to) is the same for every value.
  const first = put(0);
  if (first.why && put(last).why === first.why) return none(first.why.replace(/^E K\d+ \S+ /, ''), 0, [], was);

  let runs = 0;
  const seen = new Map<number, { ok: boolean; why: string; input?: string }>();
  const at = (k: number): boolean => {
    let r = seen.get(k);
    if (!r) {
      const p = put(k);
      if (p.why) r = { ok: false, why: p.why };
      else {
        runs++;
        try {
          if (opts.solve) {
            const s = solve(p.text, { file: opts.file, mods: opts.mods, scripts: opts.scripts, stepTicks: opts.stepTicks, maxStates: opts.maxStates ?? 20000 });
            r = { ok: s.ok, why: s.ok ? '' : s.note, input: s.input };
          } else {
            const g = run(p.text, { input: opts.input, inputFile: opts.inputFile, file: opts.file, mods: opts.mods, ticks: opts.ticks });
            if (g.world.physics) freeLink(g.world);
            const broke = g.expects.find((e) => !e.ok);
            r = { ok: g.ok && g.expects.length > 0, why: broke ? `${broke.text}${broke.note ? ` -- ${broke.note}` : ''}` : g.expects.length ? '' : 'the scene has no expect to pass' };
          }
        } catch (e) { r = { ok: false, why: (e as Error).message.split('\n')[0] }; }
      }
      seen.set(k, r);
    }
    return r.ok;
  };
  const tried = (): TuneResult['tried'] => [...seen.keys()].sort((a, b) => a - b).map((k) => ({ value: written(k), ok: seen.get(k)!.ok, why: seen.get(k)!.why }));

  // The ends of the cuts, in order.
  const cuts = Math.max(1, Math.min(last, Math.floor(opts.cuts ?? 16))), marks: number[] = [];
  for (let j = 0; j <= cuts; j++) { const k = Math.round((j * last) / cuts); if (marks[marks.length - 1] !== k) marks.push(k); }
  for (const k of marks) {
    at(k);
    // Nothing to pass, or nothing to look for: no value changes that.
    if (/^(the scene has no expect to pass|nothing to solve)/.test(seen.get(k)!.why)) return none(seen.get(k)!.why, runs, tried(), was);
  }
  // The widest run of neighbours that pass; the first of equals.
  let a = -1, b = -1;
  for (let i = 0; i < marks.length; i++) {
    if (!at(marks[i])) continue;
    let j = i;
    while (j + 1 < marks.length && at(marks[j + 1])) j++;
    if (a < 0 || marks[j] - marks[i] > marks[b] - marks[a]) { a = i; b = j; }
    i = j;
  }
  if (a < 0) {
    const ends = marks.length > 1 ? `at ${written(0)}: ${seen.get(0)!.why}; at ${written(last)}: ${seen.get(last)!.why}` : seen.get(0)!.why;
    return none(`no value of ${name}.${comp}.${field} from ${written(0)} to ${written(last)} passes (${marks.length} tried): ${ends}`, runs, tried(), was);
  }
  // Each end to the grain: between the last that fails and the first that passes.
  const edge = (pass: number, fail: number): number => {
    while (Math.abs(pass - fail) > 1) { const mid = (pass + fail) >> 1; if (at(mid)) pass = mid; else fail = mid; }
    return pass;
  };
  const from = a > 0 ? edge(marks[a], marks[a - 1]) : marks[a], to = b < marks.length - 1 ? edge(marks[b], marks[b + 1]) : marks[b];
  // The middle of it, or (should a gap in the stretch lie just there) the mark nearest the middle.
  let k = (from + to) >> 1;
  if (!at(k)) k = marks.slice(a, b + 1).reduce((m, x) => (Math.abs(2 * x - from - to) < Math.abs(2 * m - from - to) ? x : m), marks[a]);
  const own = now === undefined ? NaN : ((now as number) / (fd.type === 'fx' ? 65536 : 1)) * unit;
  return { ok: true, value: written(k), from: written(from), to: written(to), was, wasIn: own >= lo + from * grain && own <= lo + to * grain, set: line(k), scene: put(k).text, runs, tried: tried(), note: '', ...(opts.solve ? { input: seen.get(k)!.input } : {}) };
}
