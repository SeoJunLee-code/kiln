// solve, one search shared out over threads (`solve` of a scene searched one way: 2D, or a hold given with --step).
// Tools only: a built game does not carry it.
//
// Going on from a node (its key choices, each run for a hold, the key of what each leads to, its rank) depends on
// nothing but the node, so the threads do it: each keeps the worlds of the nodes it made, under an id, and goes on
// from those it is given. This thread keeps only what the order of the search needs (keys, ranks, ticks) and takes
// the threads' answers in exactly the order one thread would: nodes as the heap of `search` would give them (rank,
// then age), and in a node its choices in order; a state is new or seen at that moment, the first to the goal ends
// it there, the states are counted at the same places. So the input, the states and every line said are the same
// for any number of threads (tests/solvethreads.test.ts). Nodes that will be gone on from soon are given out ahead
// (WINDOW); what they give is kept until its turn, and thrown away if the search ends first.
//
// This thread searches alone (src/solve.ts `searchCut`) while the threads start and make the scene ready, and goes on
// with them from where it is: the worlds of its heap are copied to them (`pack`, `unpack`: what `cloneWorld` copies).
// A world stays in the thread that made it, unless that thread has more nodes waiting than another by MOVE_SLACK:
// then it is copied to that other, thread to thread. What a search says at its end about a node (its tick, the line
// still open, the walls) is worked out here by running the keys of the way to it again from the start, as one
// thread made it. A search that goes deep, not wide (DEEP), stays alone: its next node is mostly the child of the
// last, and would wait for the threads each time.
//
// One thread searches it all when the threads could not give the same: a physics scene (the backend's state is in
// no column), a script that adds fields to components (their order would be each thread's own), a field of the
// way-finding grid that two worlds with walls in different places ask for (see `guard` in src/solve.ts). Found
// before the threads take over, the search goes on alone; found after (or any error in a thread), it is searched
// again from the start in this thread.
import { availableParallelism } from 'node:os';
import { PerformanceObserver } from 'node:perf_hooks';
import { MessageChannel, Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import type { Expect } from './expect.ts';
import type { Mods } from './run.ts';
import { parseScene } from './scene.ts';
import { cloneWorld, conclude, prepare, searchCut, solve, solvePlan, solveTry } from './solve.ts';
import type { Cut, Cutoff, Ended, Guard, Node, Prep, SolveOptions, SolveResult } from './solve.ts';
import { Table } from './store.ts';
import type { Schema } from './store.ts';
import { World, registry } from './world.ts';

/**
 * Nodes given out and not answered, per thread, at most; and how far ahead of the turn they are taken: a node is given
 * out when fewer than this many a thread, given out before, come before it in the order of the search. (Until
 * 2026-12-22 the bound was on answers kept, 8,192: where the children of a node come before most that wait, they
 * piled up unused to that, and from then on each node was sent only at its turn and waited for, alone.)
 */
const WINDOW = 96;
/** A thread with this many more nodes waiting than the least busy one gives its new ones away. */
const MOVE_SLACK = 6;
/** Fields per child in a thread's answer (see `expand`). */
const CH = 10;

/** A hash of a state's key (`b[off, off + n)`), 31 bits and never 0: see `lazy`. */
const hashKey = (b: Uint8Array, off: number, n: number): number => {
  let h = n | 0;
  for (let i = off, end = off + n; i < end; i++) h = Math.imul(h ^ b[i], 0x5bd1e995) ^ (h >>> 15);
  return (h & 0x7fffffff) | 1;
};

/**
 * Which children a thread keeps without their worlds (see `lazy`): those whose state is likely seen (`some`, as
 * `solve` does), none (bench/solvecost.ts --lazy none: as before 2026-12-17), or all (tests: each new one is made again).
 */
type Lazy = 'some' | 'none' | 'all';
export const handTest: { lazy: Lazy } = { lazy: 'some' };

/**
 * The states the threads have made, by a hash of the key (`h`, 31 bits, never 0), with the first in the order of the
 * search of the nodes that made one (`f` and `s - 1`: its rank and age; `j`: which of its children), shared by all
 * threads (see `lazy`). `n[0]`: how many are kept; past half full, no more are put in.
 */
interface Made { h: Int32Array; f: Float64Array; s: Int32Array; j: Int32Array; n: Int32Array }
const madeFor = (maxStates: number): Made => {
  let size = 1 << 12;
  while (size < 16 * (maxStates + 1) && size < 1 << 21) size *= 2;
  const sab = (k: number): SharedArrayBuffer => new SharedArrayBuffer(k * size);
  return { h: new Int32Array(sab(4)), f: new Float64Array(sab(8)), s: new Int32Array(sab(4)), j: new Int32Array(sab(4)), n: new Int32Array(new SharedArrayBuffer(4)) };
};

/** Why the threads cannot search this scene as one thread would: one thread searches it instead. */
class Fallback extends Error {}

// ---- worlds from thread to thread ----

/** A world as plain data: what `cloneWorld` copies. Number columns go in one buffer. */
export interface Packed { m: unknown[]; b: ArrayBuffer }

const plainOnly = (a: unknown[]): boolean => {
  for (let i = 0; i < a.length; i++) { const v = a[i]; if (v !== null && (typeof v === 'object' || typeof v === 'function')) return false; }
  return true;
};

/**
 * `w` as plain data, or null when it holds something a copy would share with it (an object a script put in a
 * field, an event that is not one): such a world stays where it is.
 */
export function pack(w: World): Packed | null {
  let bytes = 0;
  const arrays: (Int32Array | Float64Array)[] = [], at: number[] = [];
  const put = (a: Int32Array | Float64Array): number => { const o = bytes; arrays.push(a); at.push(o); bytes += (a.byteLength + 7) & ~7; return o; };
  const tabs: unknown[] = [];
  for (const [name, t] of w.comps) {
    t.absorb();
    const cols: unknown[] = [];
    for (let k = 0; k < t.cols.length; k++) {
      const c = t.cols[k];
      if (c === undefined) cols.push(0);
      else if (c instanceof Int32Array) cols.push(1, c.length, put(c));
      else if (c instanceof Float64Array) cols.push(2, c.length, put(c));
      else { if (!plainOnly(c)) return null; cols.push(3, c); }
    }
    tabs.push(name, t.n, t.size, t.ids.length, put(t.ids), t.row.length, put(t.row), cols);
  }
  const ev: unknown[] = [];
  for (const e of w.events) {
    if (Object.keys(e).length !== 4) return null;
    ev.push(e.tick, e.name, e.a, e.b);
  }
  if (!plainOnly(ev) || !plainOnly(w.names)) return null;
  const b = new ArrayBuffer(bytes), u = new Uint8Array(b);
  for (let i = 0; i < arrays.length; i++) u.set(new Uint8Array(arrays[i].buffer, arrays[i].byteOffset, arrays[i].byteLength), at[i]);
  const ids: unknown[] = [];
  for (const [k, v] of w.ids) ids.push(k, v);
  return { m: [w.tick, w.hz, w.players, w.gx, w.gy, w.gz, w.seed, w.physics, w.origin, w.names, ids, [...w.pressed], w.pointer, [...w.overlaps], ev, tabs, w.paused, w.substeps], b };
}

/** The world `pack` made, with the scripts of `like`. */
export function unpack(p: Packed, like: World): World {
  const [tick, hz, players, gx, gy, gz, seed, physics, origin, names, ids, pressed, pointer, overlaps, ev, tabs, paused, substeps] = p.m as [number, number, number, number, number, number, number, string, string | undefined, (string | null)[], unknown[], string[], { x: number; y: number } | null, string[], unknown[], unknown[], number, number];
  const w = new World();
  w.tick = tick; w.hz = hz; w.players = players; w.gx = gx; w.gy = gy; w.gz = gz; w.seed = seed; w.physics = physics; w.substeps = substeps; w.origin = origin; w.paused = paused;
  w.names = names;
  for (let i = 0; i < ids.length; i += 2) w.ids.set(ids[i] as string, ids[i + 1] as number);
  w.pressed = new Set(pressed);
  w.pointer = pointer;
  w.overlaps = new Set(overlaps);
  for (let i = 0; i < ev.length; i += 4) w.events.push({ tick: ev[i] as number, name: ev[i + 1] as string, a: ev[i + 2] as string, b: ev[i + 3] as string });
  w.pre = like.pre;
  w.post = like.post;
  w.prefabs = like.prefabs;
  for (let i = 0; i < tabs.length; i += 8) {
    const t = new Table(tabs[i] as string, 0), spec = tabs[i + 7] as unknown[];
    t.n = tabs[i + 1] as number; t.size = tabs[i + 2] as number;
    t.ids = new Int32Array(p.b, tabs[i + 4] as number, tabs[i + 3] as number);
    t.row = new Int32Array(p.b, tabs[i + 6] as number, tabs[i + 5] as number);
    const cols: Table['cols'] = [];
    for (let j = 0; j < spec.length;) {
      const kind = spec[j++] as number;
      if (kind === 0) cols.push(undefined as never);
      else if (kind === 1) { cols.push(new Int32Array(p.b, spec[j + 1] as number, spec[j] as number)); j += 2; }
      else if (kind === 2) { cols.push(new Float64Array(p.b, spec[j + 1] as number, spec[j] as number)); j += 2; }
      else cols.push(spec[j++] as unknown[]);
    }
    t.cols = cols;
    w.comps.set(tabs[i] as string, t);
  }
  return w;
}

// ---- what the threads say to each other ----

type Plain = Omit<SolveOptions, 'mods'>;
type ToHand =
  | { t: 'init'; text: string; modsText: string; file: string; opts: Plain; timely: boolean; known: Int32Array; made: Made; lazy: Lazy }
  | { t: 'adopt'; items: unknown[] }
  | { t: 'x'; ids: number[]; at: Float64Array; hurry: number[] }
  | { t: 'drop'; ids: number[] }
  | { t: 'mv'; ids: number[]; to: number[] };
/** One flush of answers: per node [id, children, extra], per child CH numbers (see `expand`); key bytes in `kb`. */
interface Answers { t: 'r'; g: number; nums: Float64Array; kb: Uint8Array; extra: string[][][]; whys: { text: string; note?: string }[]; geo: (string | number)[]; busy: number; packMs: number; cpu: number; idle: number; moved: number; gc: number; lazy: number; redone: number }
type FromHand =
  | { t: 'ready'; g: number; key: Uint8Array; cpu: number }
  | Answers
  | { t: 'bounce'; g: number; ids: number[] }
  | { t: 'err'; why: string };

// ---- this thread's side ----

/** A node as this thread knows it: no world, only what the order of the search and its end need. */
interface M {
  parent: M | null; keys: string[]; done: number; depth: number; f: number; seq: number; tick: number;
  /** The thread that has its world, and its id there. */
  owner: number; id: number;
  /** Given out; skipped when its turn comes (as `search` does past the last tick it looks at); counted in `load`. */
  sent: boolean; skip: boolean; hurried: boolean; counted?: boolean;
  /** Where its answer is, once it has come. */
  res?: { a: Answers; at: number; from: number };
  /** The node itself, with its world, when this thread made it (before the threads went on) or made it again (see carry). */
  e?: Ended;
}
/** No id: a child no thread keeps (gone, or the end of the search). Ids of nodes this thread handed over are below it, the threads' above. */
const NONE = 0;

const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
const less = (a: M, b: M): boolean => a.f < b.f || (a.f === b.f && a.seq < b.seq);

/**
 * How many threads `solve` shares a search of one way over when not told: one per core, at most 8. Not the cores
 * free less the load, as worker.ts does for the ways of a plan: here no thread's answer is waited for alone, and a
 * busy machine only makes each thread slower. (Measured on 4 cores only, 2026-12-17: 4 threads beat 3, the full
 * dodge search 9.2 s and 11.2 s. This thread's own part, putting the answers in order, was 6% of the time there.)
 */
export const solveThreadsFor = (): number => Math.max(1, Math.min(8, availableParallelism()));

/**
 * What a search over threads did, for the bench (bench/solvecost.ts --threads). `started`: the nodes this thread had taken
 * when it started them; `sent`, `taken`: nodes given out to the threads, and those whose turn came.
 */
export interface ThreadProfile { threads?: number; handedAt?: { ms: number; states: number }; deep?: number; again?: boolean; waitMs: number; commitMs: number; busyMs: number[]; packMs: number[]; cpuMs: number[]; idleMs: number[]; moved: number; messages: number; fallback?: string; readyCpuMs?: number[]; gcMs?: number[]; lazy?: number; redone?: number; started?: number; sent?: number; taken?: number }

// A thread is started with what this process was (as by default), less what only its own first script reads
// (`node --input-type=module -e ...`, which a thread refuses).
const ARGV = ((kept) => (kept.length === process.execArgv.length ? undefined : kept))(process.execArgv.filter((a, i, all) => !/^(--input-type|-e|--eval|-p|--print)(=|$)/.test(a) && !/^(-e|--eval|-p|--print)$/.test(all[i - 1] ?? '')));

class Pool {
  hands: Worker[] = [];
  handlers: ((i: number, m: FromHand) => void)[] = [];
  /**
   * How many threads are ready for the search of this generation, and how many found it is not theirs to share (a
   * script added fields as the scene was made ready): they count themselves, as this thread may be busy searching.
   */
  ready = new Int32Array(new SharedArrayBuffer(8));
  /** Counts the searches the threads were made ready for: what they say of an earlier one is not listened to. */
  gen = 0;
  /** Each thread's key of the start of this search, once it is ready. */
  keys: (Uint8Array | undefined)[] = [];
  /** Each thread's CPU (ms) when it was ready: its start, for the bench. */
  readyCpu: number[] = [];
  stopped = false;
  /** Why a thread failed, if one did. */
  failed?: string;
  readonly n: number;
  constructor(n: number) {
    this.n = n;
    const ports: MessagePort[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const c = new MessageChannel(); ports[i][j] = c.port1; ports[j][i] = c.port2; }
    for (let i = 0; i < n; i++) {
      const mine = ports[i].map((p, j) => (p ? j : -1)).filter((j) => j >= 0);
      const w = new Worker(new URL(import.meta.url), { execArgv: ARGV, workerData: { solveHand: true, index: i, n, ready: this.ready, peers: mine, ports: mine.map((j) => ports[i][j]) }, transferList: mine.map((j) => ports[i][j]) });
      w.on('message', (m: FromHand) => {
        if (m.t === 'err') this.failed ??= m.why;
        if (m.t !== 'err' && m.g !== this.gen) return;
        if (m.t === 'ready') { this.keys[i] = m.key; this.readyCpu[i] = m.cpu; }
        for (const h of this.handlers) h(i, m);
      });
      w.on('error', (e: Error) => { this.failed ??= e.message; for (const h of this.handlers) h(i, { t: 'err', why: e.message }); });
      w.on('exit', (code) => { if (!this.stopped) { this.failed ??= `exit ${code}`; for (const h of this.handlers) h(i, { t: 'err', why: `a thread stopped, exit ${code}` }); } });
      this.hands.push(w);
    }
  }
  post(i: number, m: ToHand, transfer: ArrayBuffer[] = []): void { this.hands[i].postMessage(m, transfer); }
  timely = false;
  known = new Int32Array(0);
  init(text: string, modsText: string, opts: SolveOptions & { file: string }, timely: boolean): void {
    const { mods: _m, ...plain } = opts;
    this.timely = timely;
    Atomics.store(this.ready, 0, 0);
    Atomics.store(this.ready, 1, 0);
    this.gen++;
    this.keys = new Array(this.n).fill(undefined);
    // (The states this thread has found new, by hash: see `lazy`. Half full at most.)
    let size = 1 << 12;
    while (size < 2 * ((opts.maxStates ?? 200000) + 1) && size < 1 << 22) size *= 2;
    this.known = new Int32Array(new SharedArrayBuffer(4 * size));
    const made = madeFor(opts.maxStates ?? 200000);
    for (let i = 0; i < this.n; i++) this.post(i, { t: 'init', text, modsText, file: opts.file, opts: plain, timely, known: this.known, made, lazy: handTest.lazy });
  }
  stop(): void { this.stopped = true; for (const w of this.hands) void w.terminate(); }
}

/**
 * A search that is still going after this long is shared out by default (`solve` without --threads): the threads
 * are started then, and are ready about 0.2 s later (4 cores, 2026-12-17), while this thread goes on alone. Most
 * examples are solved before that (scripts/solveall.ts) and never start one.
 */
export const SHARE_AFTER_MS = 300;

/**
 * `solve` with its one way searched over `threads` threads; a plan of several ways, a physics scene, or one thread is
 * `solve` itself. This thread searches alone while the threads start (after `after` ms of it: a small search is over
 * before any is started; below 0, the threads are waited for and take the search from its start), then goes on with
 * them from where it is. The answer is `solve`'s to the letter as long as the clock does not end the search (see the
 * top of this file). `modsText` is the scene whose scripts the threads load (the command's own file when `text` goes
 * on from an input). `prof`, when given, is filled in (bench/solvecost.ts).
 */
export async function solveThreads(text: string, opts: SolveOptions & { file: string }, threads: number, modsText = text, after = 0, prof?: ThreadProfile): Promise<SolveResult> {
  const plan = solvePlan(text, opts);
  if (threads <= 1 || plan.tries.length !== 1 || parseScene(text, opts.file).world.physics) return solve(text, opts);
  const way = plan.tries[0], o = { ...opts, stepTicks: way.stepTicks, maxStates: way.maxStates ?? opts.maxStates };
  const began = performance.now();
  let pool: Pool | undefined;
  // (Called between nodes of the search in this thread: a thread starts on its own, and counts itself ready in shared memory.)
  const start = (timely: boolean): Pool => {
    pool = new Pool(threads);
    pool.init(text, modsText, o, timely);
    return pool;
  };
  if (after <= 0) start(false);
  // (Tests: the threads take the search from its first node, however small it is.)
  for (let waited = 0; after < 0 && waited < 30000 && Atomics.load(pool!.ready, 0) < threads && !Atomics.load(pool!.ready, 1) && !pool!.failed; waited += 5) await new Promise((r) => setTimeout(r, 5));
  // The fields of the way-finding grid made so far, and from what (see Guard in src/solve.ts). While this thread
  // searches alone its own are the search's, and one asked for again by a world with its walls elsewhere says the
  // threads would not make the same (`shifted`). Once they go on, a field this thread makes from walls elsewhere is not.
  const made = new Map<string, number>();
  let shared = false, shifted = false;
  const guard: Guard = {
    saw(k, h, kept) {
      const had = made.get(k);
      if (had === undefined) made.set(k, h);
      else if (had !== h) {
        if (!shared) shifted = true;
        else if (!kept) throw new Fallback(WALLS);
      }
    },
  };
  // Not shared out, and gone on with here: such walls, or a component with more fields than it was declared with (a
  // script added one: the threads would have them in orders of their own).
  let alone = false;
  // How often the next node is one the last made (a search that goes deep), of late: such a search is not shared
  // out, as each node then waits for the last to come back from a thread (see DEEP).
  let deep = 0, seen = 0, lastSeq = 0, second = false;
  const wide = (): boolean => after < 0 || (seen >= 256 && deep <= DEEP);
  const cut: Cut = {
    now(timely, heap, seq) {
      // (The second pass is a search of its own.)
      if (timely !== second) { second = timely; deep = 0; seen = 0; lastSeq = 0; if (prof) prof.again = true; }
      deep += ((heap.length && heap[0].seq >= lastSeq ? 1 : 0) - deep) / Math.min(++seen, 256);
      lastSeq = seq;
      if (prof) prof.deep = deep;
      if (alone) return false;
      if (!pool) {
        // (A search that goes deep would not be given to them: started, they only take the cores from it.)
        if (performance.now() - began >= after && wide()) { start(timely); if (prof) prof.started = seen; }
        return false;
      }
      // Made ready for the other pass: made ready again.
      if (pool.timely !== timely) { pool.init(text, modsText, o, timely); return false; }
      if (Atomics.load(pool.ready, 0) < threads || !wide()) return false;
      const added = Atomics.load(pool.ready, 1) > 0 || heap.some((n) => [...n.w.comps.values()].some((t) => t.schema.fields.length !== declared(t.schema)));
      alone = added || shifted;
      if (alone && prof) prof.fallback = added ? ADDED : WALLS;
      return !alone;
    },
  };
  if (prof) prof.threads = threads;
  try {
    let r = searchCut(text, { ...o, guard }, cut);
    while (cut.state) {
      const s = cut.state;
      cut.state = undefined;
      shared = true;
      if (prof) prof.handedAt ??= { ms: performance.now() - began, states: s.p.seen.size };
      const went = await carry(pool!, s, o, made, prof);
      if (went.ok !== 'again') return went.r;
      // The second pass, with the tick in a state (see conclude): alone again until the threads have made it ready.
      made.clear();
      shared = false;
      r = searchCut(text, { ...o, guard }, cut, true, began, went.states);
    }
    return r;
  } catch (e) {
    if (!(e instanceof Fallback)) throw e;
    if (prof) prof.fallback = e.message;
    return solveTry(text, { ...opts, budgetMs: opts.budgetMs && Math.max(1, opts.budgetMs - (performance.now() - began)) }, 0, plan);
  } finally {
    pool?.stop();
  }
}

/**
 * A search goes on alone while more than this share of its last 256 nodes were made by the node just before (it goes
 * deep, not wide), and until it has taken 256: the threads would wait on each other. Measured 2026-12-17, 4 cores,
 * the examples searched to 5,000 states: dodge 0.05% of its nodes (wide: 15,000 states in 3.3 s on 4 threads, 6.2 s
 * on one), ferry 22% (1.9 s on 4 threads, 1.0 s on one), maze 30%, sokoban 20%, bounce 13%, cave 36%.
 */
const DEEP = 0.05;

const WALLS = 'a field of the way-finding grid asked for by worlds with walls in different places';
const ADDED = 'a script that adds fields to components';
/** The fields a component is declared with (src/store.ts schemaOf). */
const declared = (s: Schema): number => (registry.get(s.name)?.fields.length ?? 0) + (s.name === 'tiles' ? 1 : 0);

/**
 * Goes on with the search `s` that this thread began alone, over the threads: the nodes of its heap go to them (each
 * world packed), and from then on this thread keeps only nodes without worlds. `made`: the fields of the grid made
 * so far (see Guard), which the threads' fields are held to.
 */
async function carry(pool: Pool, s: Cutoff, opts: SolveOptions, made: Map<string, number>, prof?: ThreadProfile): Promise<{ ok: true; r: SolveResult } | { ok: 'again'; states: number }> {
  const T = pool.n, { p, timely, began, before } = s, known = pool.known;
  const { goals, limit, lastRead, maxStates, choices, seen, st, cutBy, expects } = p;
  let bad: string | undefined = pool.failed;
  const saw = (k: string, h: number): void => {
    const had = made.get(k);
    if (had === undefined) made.set(k, h);
    else if (had !== h) bad ??= WALLS;
  };

  // Answers, as they come.
  const inflight = new Map<number, M>();
  let waitFor: M | null = null, wake: (() => void) | undefined;
  const busy = new Array(T).fill(0), packMs = new Array(T).fill(0), cpu = new Array(T).fill(0), idle = new Array(T).fill(0), gcMs = new Array(T).fill(0), lazy = new Array(T).fill(0), redone = new Array(T).fill(0);
  const keys = pool.keys;
  let messages = 0, moved = 0, allReady: (() => void) | undefined;
  pool.handlers = [(i, m) => {
    messages++;
    if (m.t === 'err') { bad ??= m.why; wake?.(); allReady?.(); return; }
    if (m.t === 'ready') { if (!keys.includes(undefined)) allReady?.(); return; }
    if (m.t === 'bounce') { bounced(m.ids); return; }
    busy[i] = m.busy; packMs[i] = m.packMs; cpu[i] = m.cpu; idle[i] = m.idle; gcMs[i] = m.gc; lazy[i] = m.lazy; redone[i] = m.redone; moved += m.moved;
    for (let g = 0; g < m.geo.length; g += 2) saw(m.geo[g] as string, m.geo[g + 1] as number);
    const nums = m.nums;
    for (let at = 0; at < nums.length;) {
      const node = inflight.get(nums[at]);
      if (node) { node.res = { a: m, at, from: i }; inflight.delete(nums[at]); out--; }
      at += 3 + nums[at + 1] * CH;
    }
    if (bad || (waitFor && waitFor.res)) wake?.();
    // While this thread waits, the threads are given more to do as they finish.
    else if (waitFor) { fill(); flush(); }
  }];
  // The threads are ready (their counter said so), but their 'ready' may still be on its way.
  if (keys.includes(undefined) && !bad) await new Promise<void>((r) => { allReady = r; });
  if (bad) throw new Fallback(bad);
  // Each thread's start is this thread's, to the byte: their keys are this search's keys.
  p.key(s.root);
  const own = p.seen.b.slice(0, p.seen.n);
  p.seen.n = 0;
  for (const k of keys) if (k!.length !== own.length || k!.some((b, j) => b !== own[j])) throw new Fallback('threads that see the start differently');

  // The search, as `search` does it (src/solve.ts), but over nodes without worlds.
  const heap: M[] = [];
  const push = (n: M): void => {
    let i = heap.push(n) - 1;
    while (i > 0) { const up = (i - 1) >> 1; if (!less(heap[i], heap[up])) break; [heap[i], heap[up]] = [heap[up], heap[i]]; i = up; }
  };
  const pop = (): M => {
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
  // Taken from the heap ahead of their turn, in order (children pushed since may come before them).
  const ahead: M[] = [];
  const toAhead = (m: M): void => {
    let lo = 0, hi = ahead.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (less(ahead[mid], m)) lo = mid + 1; else hi = mid; }
    ahead.splice(lo, 0, m);
  };
  // Per thread: nodes to give out (and to hurry), worlds to go elsewhere, worlds no longer needed. `load`: nodes waiting there.
  const asks: number[][] = Array.from({ length: T }, () => []), hurries: number[][] = Array.from({ length: T }, () => []);
  const moves: number[][] = Array.from({ length: T }, () => []), movesTo: number[][] = Array.from({ length: T }, () => []);
  const drops: number[][] = Array.from({ length: T }, () => []);
  const load = new Array(T).fill(0);
  // Nodes given out whose answer has not come.
  let out = 0, moving = true, sent = 0, taken = 0;
  const from = new Map<number, number>();
  const send = (m: M, hurry: boolean): void => {
    m.sent = true;
    sent++;
    inflight.set(m.id, m);
    asks[m.owner].push(m.id);
    if (hurry) { hurries[m.owner].push(m.id); m.hurried = true; }
    out++;
  };
  const flush = (): void => {
    for (let i = 0; i < T; i++) {
      if (moves[i].length) { pool.post(i, { t: 'mv', ids: moves[i], to: movesTo[i] }); moves[i] = []; movesTo[i] = []; }
      if (drops[i].length) { pool.post(i, { t: 'drop', ids: drops[i] }); drops[i] = []; }
      if (asks[i].length || hurries[i].length) {
        // (With each node, where it is in the order of the search: see `lazy`.)
        const ids = asks[i], at = new Float64Array(2 * ids.length);
        for (let k = 0; k < ids.length; k++) { const m = inflight.get(ids[k])!; at[2 * k] = m.f; at[2 * k + 1] = m.seq; }
        pool.post(i, { t: 'x', ids, at, hurry: hurries[i] }, [at.buffer]);
        asks[i] = []; hurries[i] = [];
      }
    }
  };
  // A thread could not take a world (see pack): it is gone on from where it is, and no more are moved.
  const bounced = (ids: number[]): void => {
    moving = false;
    for (const id of ids) {
      const m = inflight.get(id), back = from.get(id);
      if (!m || back === undefined) continue;
      load[m.owner]--; m.owner = back; load[back]++;
      asks[back].push(id);
      if (m.hurried) hurries[back].push(id);
    }
    flush();
  };
  // Nodes ahead of their turn, up to WINDOW a thread, and of those only the next in the order: one further on may wait
  // for good, as children made since come before it.
  const fill = (): void => {
    const most = WINDOW * T;
    while (out < most && heap.length && (ahead.length < most || less(heap[0], ahead[most - 1]))) {
      const m = pop();
      toAhead(m);
      if (!m.skip) send(m, false);
    }
  };
  /** A node `search` skips when its turn comes: past the last tick it looks at. */
  const past = (m: M): boolean => m.tick >= (m.done === goals ? Math.max(limit, lastRead) : limit);

  // What this thread had: its nodes, as nodes without worlds (the way back to the start keeps its worlds), and the
  // worlds of those still to go on from, to the threads in turn.
  const wrapped = new Map<Node, M>();
  const wrap = (n: Node): M => {
    let m = wrapped.get(n);
    if (!m) wrapped.set(n, (m = { parent: n.parent && wrap(n.parent), keys: n.keys, done: n.done, depth: n.depth, f: n.f, seq: n.seq, tick: n.w.tick, owner: 0, id: 0, sent: false, skip: false, hurried: false, e: n }));
    return m;
  };
  const adopt: unknown[][] = Array.from({ length: T }, () => []), bufs: ArrayBuffer[][] = Array.from({ length: T }, () => []);
  let next = 0;
  for (const n of s.heap) {
    const m = wrap(n);
    m.skip = past(m);
    if (!m.skip) {
      const packed = pack(n.w);
      if (!packed) throw new Fallback('a world that cannot be copied to another thread');
      m.owner = next++ % T;
      m.id = -next;
      adopt[m.owner].push(m.id, packed, n.ex, [n.keys, n.depth]);
      bufs[m.owner].push(packed.b);
      load[m.owner]++;
      m.counted = true;
    }
    heap.push(m);
  }
  for (let i = 0; i < T; i++) if (adopt[i].length) pool.post(i, { t: 'adopt', items: adopt[i] }, bufs[i]);
  let seq = s.seq, holds = s.holds, bestF = s.bestF, best = wrap(s.best);
  const near = s.near.map((x) => ({ n: wrap(x.n), why: x.why }));
  let goal: M | null = null;

  const deadline = opts.budgetMs ? began + opts.budgetMs : Infinity;
  let late = false, waitMs = 0, since = 0;
  const tc = performance.now();
  search: while ((heap.length || ahead.length) && !goal && seen.size <= maxStates) {
    if (bad) throw new Fallback(bad);
    if (performance.now() > deadline) { late = true; break; }
    const n = ahead.length && (!heap.length || less(ahead[0], heap[0])) ? ahead.shift()! : pop();
    if (n.skip) continue;
    if (!n.sent) send(n, true);
    fill();
    if (++since >= 4) { flush(); since = 0; }
    if (!n.res) {
      if (!n.hurried) { hurries[n.owner].push(n.id); n.hurried = true; }
      flush();
      const w0 = performance.now();
      waitFor = n;
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((r) => {
        wake = r;
        if (deadline !== Infinity) timer = setTimeout(r, Math.max(0, deadline - performance.now()) + 1);
      });
      clearTimeout(timer);
      waitFor = null; wake = undefined;
      waitMs += performance.now() - w0;
      if (bad) throw new Fallback(bad);
      if (!n.res) { late = true; break; }
    }
    taken++;
    if (n.counted) load[n.owner]--;
    const { a, at, from: owner } = n.res;
    const nums = a.nums, count = nums[at + 1], ex = nums[at + 2] >= 0 ? a.extra[nums[at + 2]] : null;
    n.res = undefined;
    for (let j = 0, c0 = at + 3; j < count; j++, c0 += CH) {
      if (performance.now() > deadline) { late = true; break search; }
      const cseq = seq++;
      if (!nums[c0]) {
        // Gone: a `never` broke, or a line that reads this tick is false (counted, as `advance` counts it).
        const cut = nums[c0 + 1];
        if (cut >= 0) { const e = expects[cut]; cutBy.set(e.text, (cutBy.get(e.text) ?? 0) + 1); if (e.by < limit) st.cutEarly = true; }
        continue;
      }
      const id = nums[c0 + 7];
      if (!seen.addBytes(a.kb, nums[c0 + 2], nums[c0 + 3])) { if (id !== NONE) drops[owner].push(id); continue; }
      // Told to the threads: a child they make with this state from now on is seen when its turn comes.
      if (seen.size * 2 <= known.length) { const h = hashKey(a.kb, nums[c0 + 2], nums[c0 + 3]); let j = h & (known.length - 1); while (known[j]) j = (j + 1) & (known.length - 1); Atomics.store(known, j, h); }
      const c: M = { parent: n, keys: j < choices.length ? choices[j] : ex![j - choices.length], done: nums[c0 + 4], depth: n.depth + 1, f: 0, seq: cseq, tick: nums[c0 + 6], owner, id, sent: false, skip: false, hurried: false };
      if (c.done === goals) {
        const settle = nums[c0 + 8];
        if (settle === 1) { goal = c; break search; }
        if (settle === 2) { holds = true; goal = c; break search; }
        if (!near.length) near.push({ n: c, why: a.whys[settle - 3] as Expect });
        // A scene that has loaded another is over: no key can mend what it left false.
        if (nums[c0 + 9]) { if (id !== NONE) drops[owner].push(id); continue; }
      }
      c.f = nums[c0 + 5];
      if (c.f - c.depth * 2048 < bestF) { best = c; bestF = c.f - c.depth * 2048; }
      if (past(c)) { c.skip = true; if (id !== NONE) drops[owner].push(id); }
      else {
        // To the thread with the fewest nodes waiting, when this one has too many more.
        let least = owner;
        for (let i = 0; i < T; i++) if (load[i] < load[least]) least = i;
        if (moving && load[owner] - load[least] > MOVE_SLACK) { moves[owner].push(id); movesTo[owner].push(least); from.set(id, owner); c.owner = least; }
        load[c.owner]++;
        c.counted = true;
      }
      push(c);
    }
  }
  if (prof) { prof.waitMs += waitMs; prof.commitMs += performance.now() - tc - waitMs; prof.busyMs = busy; prof.packMs = packMs; prof.cpuMs = cpu; prof.idleMs = idle; prof.gcMs = gcMs; prof.readyCpuMs = pool.readyCpu; prof.lazy = sum(lazy); prof.redone = sum(redone); prof.moved += moved; prof.messages += messages; prof.sent = (prof.sent ?? 0) + sent; prof.taken = (prof.taken ?? 0) + taken; }
  if (bad) throw new Fallback(bad);

  // The nodes the end tells of, made again from the start as one thread made them (or as it had them).
  const ended = (m: M): Ended => {
    if (m.e) return m.e;
    const up = ended(m.parent!), w = cloneWorld(up.w), ex2 = up.ex.map((x) => ({ ...x }));
    p.advance(w, ex2, m.keys);
    return (m.e = { w, ex: ex2, parent: up, keys: m.keys, done: m.done });
  };
  const states = seen.size + before;
  const r = conclude(p, { root: s.root, goal: goal && ended(goal), best: ended(best), bestF, near: near.map((x) => ({ n: ended(x.n), why: x.why })), holds, late }, states, () => 'again' as const, timely, opts);
  if (bad) throw new Fallback(bad);
  return r === 'again' ? { ok: 'again', states } : { ok: true, r };
}

// ---- a thread's side ----

/**
 * A node a thread keeps. `up`: its world is not kept, but made again from its parent's (`up`) and its keys when it is
 * asked for (see `lazy`); `w` and `ex` are then null.
 */
interface HandNode { w: World | null; ex: Expect[] | null; keys: string[]; depth: number; up?: { w: World; ex: Expect[] } }

if (!isMainThread && (workerData as { solveHand?: boolean } | null)?.solveHand) {
  const { index, n: T, ready, peers, ports } = workerData as { index: number; n: number; ready: Int32Array; peers: number[]; ports: MessagePort[] };
  const peer = new Map<number, MessagePort>(peers.map((j, k) => [j, ports[k]]));
  let P: Prep | undefined, mods: Promise<Mods> | undefined, gen = 0;
  const store = new Map<number, HandNode>();
  let nextId = 0;
  const newId = (): number => (++nextId) * T + index;
  // Waiting to be gone on from: those hurried first. `parked`: asked for before their world came; `nomove`: worlds that could not come.
  let urgent: number[] = [], normal: number[] = [], queued = new Set<number>(), parked = new Set<number>(), nomove = new Set<number>();
  // Where each node asked for is in the order of the search: rank and age (see `lazy`).
  const order = new Map<number, [number, number]>();
  // The schemas of the components this thread has met, with the fields each was declared with: one that has more (a
  // script added a field) has them in this thread's own order, and the search goes back to one thread.
  const fieldsOf = new Map<Schema, number>();
  const note = (w: World): void => { for (const t of w.comps.values()) if (!fieldsOf.has(t.schema)) fieldsOf.set(t.schema, declared(t.schema)); };
  const grown = (): boolean => { for (const [s, k] of fieldsOf) if (s.fields.length !== k) return true; return false; };
  // Fields of the grid this thread made, and from what (see Guard in src/solve.ts); those not yet told.
  const geoSeen = new Map<string, number>();
  let geo: (string | number)[] = [];
  const guard: Guard = {
    saw(k, h) {
      const had = geoSeen.get(k);
      // (A field this thread keeps was made here, from the first world that asked: the same walls, or not the same field.)
      if (had === undefined) { geoSeen.set(k, h); geo.push(k, h); }
      else if (had !== h) throw new Fallback('a field of the way-finding grid asked for by worlds with walls in different places');
    },
  };

  // Answers not yet sent.
  let nums = new Float64Array(4096), nn = 0, kb = new Uint8Array(1 << 16), kn = 0;
  // GC pauses in this thread, for the bench.
  let gcMs = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) gcMs += e.duration; }).observe({ entryTypes: ['gc'] });
  let extra: string[][][] = [], whys: { text: string; note?: string }[] = [], busy = 0, packMs = 0, moved = 0, last = performance.now(), held = 0, idle = 0, idleFrom = 0;
  const num = (v: number): void => {
    if (nn === nums.length) { const b = new Float64Array(nums.length * 2); b.set(nums); nums = b; }
    nums[nn++] = v;
  };
  const send = (): void => {
    if (!nn && !geo.length) return;
    const cpu = process.threadCpuUsage();
    const a: Answers = { t: 'r', g: gen, nums: nums.slice(0, nn), kb: kb.slice(0, kn), extra, whys, geo, busy, packMs, cpu: (cpu.user + cpu.system) / 1000, idle, moved, gc: gcMs, lazy: lazies, redone };
    parentPort!.postMessage(a, [a.nums.buffer, a.kb.buffer]);
    nn = 0; kn = 0; extra = []; whys = []; geo = []; moved = 0; held = 0;
    last = performance.now();
  };
  // Children whose state will be seen when its turn comes: one the search has taken as new (`known`, by a hash of its
  // key: the first thread puts each in as it takes it, so before any child made from then on comes to its turn), or one
  // that a node before this one in the order of the search made too (`made`, by any thread: rank, then age, then which
  // child). A node before another is taken before it: both are out (given to a thread), so when the later one's turn
  // comes the earlier one, first in the heap, has been taken, and with it that state. Their worlds would be kept only
  // to be dropped: such a child keeps its parent's world and its keys instead, and is made again if it is new after all
  // (`real`: two keys with one hash, or a thread that read the table as another wrote it). A world kept until this
  // thread hears is copied by every young-generation collection on the way, and promoted: with a world kept for every
  // child, 4 threads copied 4 times the bytes one thread does (dodge, 15,000 states, 2026-12-17). What is said back is
  // the same. (Before, `met`: one this thread made before, by wall time: 31,700 children without worlds at 15,000
  // states; with `made` 40,000, none made again.)
  let known = new Int32Array(1), made: Made = madeFor(0), mode: Lazy = 'some', lazies = 0, redone = 0;
  /** Whether child `j` of the node at `f`, `seq` in the order of the search, its key `b[off, off + n)`, will be seen. */
  const lazy = (b: Uint8Array, off: number, n: number, f: number, seq: number, j: number): boolean => {
    if (mode !== 'some') return mode === 'all';
    const h = hashKey(b, off, n);
    let mask = known.length - 1, i = h & mask;
    for (let e = Atomics.load(known, i); e; e = Atomics.load(known, (i = (i + 1) & mask))) if (e === h) return true;
    const H = made.h, F = made.f, S = made.s, J = made.j;
    mask = H.length - 1; i = h & mask;
    for (;;) {
      let e = Atomics.load(H, i);
      if (e === 0) {
        if (Atomics.load(made.n, 0) * 2 > H.length) return false;
        e = Atomics.compareExchange(H, i, 0, h);
        if (e === 0) { F[i] = f; J[i] = j; Atomics.store(S, i, seq + 1); Atomics.add(made.n, 0, 1); return false; }
      }
      if (e === h) break;
      i = (i + 1) & mask;
    }
    const s1 = Atomics.load(S, i) - 1, f1 = F[i];
    // (Not yet written: as if this one were first.)
    if (s1 >= 0 && (f1 < f || (f1 === f && (s1 < seq || (s1 === seq && J[i] < j))))) return true;
    F[i] = f; J[i] = j; Atomics.store(S, i, seq + 1);
    return false;
  };
  /** The node with its world, made again if it was not kept (the same world: the step is deterministic). */
  const real = (n: HandNode): HandNode & { w: World; ex: Expect[] } => {
    if (n.up) {
      const w = cloneWorld(n.up.w), ex = n.up.ex.map((e) => ({ ...e }));
      P!.advance(w, ex, n.keys);
      n.w = w; n.ex = ex; n.up = undefined;
      redone++;
    }
    return n as HandNode & { w: World; ex: Expect[] };
  };
  const fail = (e: unknown): void => {
    parentPort!.postMessage({ t: 'err', why: String((e as Error)?.message ?? e) } satisfies FromHand);
    urgent = []; normal = []; queued = new Set();
  };

  /** Goes on from node `id`: per child (in the order of the node's options) CH numbers. */
  const expand = (id: number): void => {
    const t0 = performance.now(), p = P!, n = real(store.get(id)!);
    store.delete(id);
    const node = { w: n.w, ex: n.ex, parent: null, keys: n.keys, done: 0, depth: n.depth, f: 0, seq: 0 };
    const os = p.options(node);
    num(id); num(os.length);
    if (os.length > p.choices.length) { num(extra.length); extra.push(os.slice(p.choices.length)); } else num(-1);
    const at = order.get(id)!;
    order.delete(id);
    let cj = -1;
    for (const keys of os) {
      cj++;
      const c = { w: cloneWorld(n.w), ex: n.ex.map((e) => ({ ...e })), parent: null, keys, done: 0, depth: n.depth + 1, f: 0, seq: 0 };
      const alive = p.advance(c.w, c.ex, keys);
      if (!alive) {
        const broke = c.ex.findIndex((e) => e.ok === false);
        num(0); num(broke >= 0 && p.reads(c.ex[broke]) && p.told[broke] ? broke : -1);
        for (let k = 2; k < CH; k++) num(0);
        continue;
      }
      note(c.w);
      const s = p.seen;
      p.key(c);
      if (kn + s.n > kb.length) { let cap = kb.length * 2; while (kn + s.n > cap) cap *= 2; const b = new Uint8Array(cap); b.set(kb.subarray(0, kn)); kb = b; }
      kb.set(s.b.subarray(0, s.n), kn);
      const off = kn, len = s.n;
      kn += len; s.n = 0;
      c.done = p.count(c.ex);
      let settle = 0, loaded = 0, kept = true;
      if (c.done === p.goals) {
        const why = p.after(c);
        if (!why) settle = 1;
        else if (c.keys.some((k) => !p.isTap(k)) && !p.after(c, true)) settle = 2;
        else { settle = 3 + whys.length; whys.push({ text: why.text, note: why.note }); }
        loaded = c.w.events.some((e) => e.tick === c.w.tick && e.name === 'load' && e.a) ? 1 : 0;
        if (settle === 1 || settle === 2 || loaded) kept = false;
      }
      const f = kept ? p.rank(c) : 0;
      const cid = kept ? newId() : NONE;
      if (kept) {
        if (lazy(kb, off, len, at[0], at[1], cj)) { store.set(cid, { w: null, ex: null, keys, depth: c.depth, up: n }); lazies++; }
        else store.set(cid, { w: c.w, ex: c.ex, keys, depth: c.depth });
      }
      num(1); num(-1); num(off); num(len); num(c.done); num(f); num(c.w.tick); num(cid); num(settle); num(loaded);
    }
    if (grown()) throw new Fallback(ADDED);
    busy += performance.now() - t0;
    held++;
  };

  let scheduled = false;
  const step = (): void => {
    scheduled = false;
    try {
      for (;;) {
        const first = urgent.length > 0, id = first ? urgent.shift()! : normal.shift();
        if (id === undefined) break;
        if (!queued.has(id)) continue;
        if (!store.has(id)) {
          if (nomove.has(id)) { queued.delete(id); parentPort!.postMessage({ t: 'bounce', g: gen, ids: [id] } satisfies FromHand); continue; }
          parked.add(id);
          continue;
        }
        queued.delete(id);
        expand(id);
        // What is waited for goes at once; the rest a few at a time.
        if (first || held >= 8 || performance.now() - last > 4) send();
        // Let what has come in (hurries, worlds, moves) be heard.
        if (urgent.length || normal.length) { scheduled = true; setImmediate(step); return; }
      }
      send();
      idleFrom = performance.now();
    } catch (e) { fail(e); }
  };
  const wakeUp = (): void => {
    if (idleFrom) { idle += performance.now() - idleFrom; idleFrom = 0; }
    if (!scheduled) { scheduled = true; setImmediate(step); }
  };

  const arrive = (items: unknown[]): void => {
    for (let i = 0; i < items.length; i += 4) {
      const id = items[i] as number;
      if (items[i + 1] === null) { nomove.add(id); }
      else store.set(id, { w: unpack(items[i + 1] as Packed, P!.world), ex: items[i + 2] as Expect[], keys: (items[i + 3] as [string[], number])[0], depth: (items[i + 3] as [string[], number])[1] });
      if (parked.delete(id)) { urgent.push(id); }
    }
    wakeUp();
  };
  for (const port of peer.values()) port.on('message', (m: { g: number; items: unknown[] }) => { if (m.g === gen) { try { arrive(m.items); } catch (e) { fail(e); } } });

  /** Worlds to other threads, at once (before any node waiting here). */
  const give = (ids: number[], to: number[]): void => {
    const t0 = performance.now(), by = new Map<number, unknown[]>();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], kept = store.get(id);
      if (!kept) continue;
      const node = real(kept), packed = pack(node.w);
      let items = by.get(to[i]);
      if (!items) by.set(to[i], (items = []));
      if (!packed) { items.push(id, null, null, null); continue; }
      store.delete(id); order.delete(id);
      items.push(id, packed, node.ex, [node.keys, node.depth]);
      moved++;
    }
    for (const [k, items] of by) {
      const bufs = items.filter((x): x is Packed => !!x && typeof x === 'object' && 'b' in (x as object)).map((x) => x.b);
      peer.get(k)!.postMessage({ g: gen, items }, bufs);
    }
    packMs += performance.now() - t0;
  };

  parentPort!.on('message', (m: ToHand): void => {
    if (m.t === 'init') {
      gen++;
      store.clear(); urgent = []; normal = []; queued = new Set(); parked = new Set(); nomove = new Set(); geoSeen.clear(); geo = []; nextId = 0; order.clear(); known = m.known; made = m.made; mode = m.lazy; lazies = 0; redone = 0;
      void (async () => {
        try {
          if (!mods) mods = (await import('./load.ts')).loadMods(m.modsText, m.file);
          const p = prepare(m.text, { ...m.opts, mods: await mods, guard }, m.timely);
          if ('ok' in p) throw new Fallback('nothing to search');
          P = p;
          note(p.world);
          if (grown()) Atomics.add(ready, 1, 1);
          const root = { w: p.world, ex: p.expects, parent: null, keys: [], done: 0, depth: 0, f: 0, seq: 0 };
          p.key(root);
          const key = p.seen.b.slice(0, p.seen.n);
          p.seen.n = 0;
          const cpu = process.threadCpuUsage();
          parentPort!.postMessage({ t: 'ready', g: gen, key, cpu: (cpu.user + cpu.system) / 1000 } satisfies FromHand);
          Atomics.add(ready, 0, 1);
          idleFrom = performance.now(); idle = 0;
        } catch (e) { fail(e); }
      })();
      return;
    }
    if (m.t === 'drop') { for (const id of m.ids) store.delete(id); return; }
    if (m.t === 'adopt') { try { arrive(m.items); } catch (e) { fail(e); } return; }
    if (m.t === 'mv') { try { give(m.ids, m.to); } catch (e) { fail(e); } return; }
    for (let k = 0; k < m.ids.length; k++) { const id = m.ids[k]; queued.add(id); normal.push(id); order.set(id, [m.at[2 * k], m.at[2 * k + 1]]); }
    for (const id of m.hurry) if (queued.has(id)) { urgent.push(id); parked.delete(id); }
    wakeUp();
  });
}
