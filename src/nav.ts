// Navigation: movers with `nav` walk to their target around whatever is solid.
//
// The way is found on a square grid by A*, in fixed-point and integers only, so every
// machine finds the same one. A mover plans one cell ahead: it picks the next cell,
// walks to its centre, and looks again, so a door that opens or a target that moves is
// noticed a cell later. What it is doing is in the component, so a saved state goes on
// the same way. Loaded when a game uses `nav`; others do not carry it.
import { ONE } from './fx.ts';
import { blockers, buildIndex, nav } from './sim.ts';
import type { SolidIndex } from './sim.ts';
import type { Comp, World } from './world.ts';

/** Cells looked at per plan, at most: past that the mover heads for the closest one it found. */
const LIMIT = 4096;
/** 1/√2 in fixed-point: a diagonal step covers no more ground per second than a straight one. */
const DIAGONAL = 46341;
// The eight neighbours: straight ones first, so that ties go to them. Costs are 10 and 14.
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

/** What one mover's planning needs to know about the ground. */
interface Ground {
  w: World; id: number; index: SolidIndex; maps: number[];
  cell: number;
  /** The two axes of the floor, and the third. */
  u: number; v: number; t: number;
  /** The mover's box: its size, and where it is on the third axis. */
  size: number[]; third: number;
  /** Which way along the third axis gravity pulls the mover (1, -1), or 0: it then needs ground under it. */
  fall: number;
}

const SIZE = ['w', 'h', 'd'], AXIS = ['x', 'y', 'z'];
const LO = [0, 0, 0], HI = [0, 0, 0];

/** Is anything solid in the way of the mover's box when its centre goes straight from one point to the other? */
function blocked(g: Ground, au: number, av: number, bu: number, bv: number): boolean {
  const hu = g.size[g.u] >> 1, hv = g.size[g.v] >> 1;
  LO[g.u] = Math.min(au, bu) - hu; HI[g.u] = Math.max(au, bu) - hu + g.size[g.u];
  LO[g.v] = Math.min(av, bv) - hv; HI[g.v] = Math.max(av, bv) - hv + g.size[g.v];
  LO[g.t] = g.third; HI[g.t] = g.third + g.size[g.t];
  return blockers(g.w, g.id, g.index, g.maps, LO, HI).length > 0;
}

/** Could the mover stand with its centre there? Clear of what is solid, and, where it would fall, with ground within a cell under it. */
function free(g: Ground, cu: number, cv: number): boolean {
  if (blocked(g, cu, cv, cu, cv)) return false;
  if (!g.fall) return true;
  LO[g.t] = g.fall > 0 ? g.third + g.size[g.t] : g.third - g.cell; HI[g.t] = LO[g.t] + g.cell;
  return blockers(g.w, g.id, g.index, g.maps, LO, HI).length > 0;
}

const key = (cu: number, cv: number): number => (cu + 32768) * 65536 + (cv + 32768);

/**
 * A set of cells, by `key`, each with a number: open addressing over arrays that are kept, and
 * emptied all at once by moving on to a new `gen`. One search (or one tick's worth of asking which
 * cells are open) makes no new memory, where a Map and a Set of its own did, many times a tick.
 */
class Cells {
  keys = new Float64Array(1 << 12); vals = new Int32Array(1 << 12); gens = new Int32Array(1 << 12);
  gen = 1; size = 0; shift = 32 - 12;
  clear(): void {
    this.size = 0;
    if (++this.gen > 1e9) { this.gens.fill(0); this.gen = 1; }
  }
  /** Where `k` is, or where it would go. */
  private slot(k: number): number {
    const mask = this.keys.length - 1, gens = this.gens, keys = this.keys, gen = this.gen;
    // The top bits of the product, which every bit of the key goes into (the low ones only see its low bits).
    // (`k | 0` and `k / 2^32` together are the whole key; equal keys hash alike.)
    let i = Math.imul((k | 0) ^ Math.floor(k / 4294967296), 0x9e3779b1) >>> this.shift;
    while (gens[i] === gen && keys[i] !== k) i = (i + 1) & mask;
    return i;
  }
  /** The number kept for `k`, or `none`. */
  get(k: number, none: number): number {
    const i = this.slot(k);
    return this.gens[i] === this.gen ? this.vals[i] : none;
  }
  set(k: number, x: number): void {
    // Kept at most half full: past that it grows, and what it holds goes in again.
    if (2 * (this.size + 1) > this.keys.length) {
      const keys = this.keys, vals = this.vals, gens = this.gens, gen = this.gen, n = 2 * keys.length;
      this.keys = new Float64Array(n); this.vals = new Int32Array(n); this.gens = new Int32Array(n); this.shift--;
      for (let j = 0; j < keys.length; j++) if (gens[j] === gen) { const i = this.slot(keys[j]); this.keys[i] = keys[j]; this.vals[i] = vals[j]; this.gens[i] = gen; }
    }
    const i = this.slot(k);
    if (this.gens[i] !== this.gen) { this.size++; this.gens[i] = this.gen; this.keys[i] = k; }
    this.vals[i] = x;
  }
}

// One search at a time: what it found, kept from one to the next. A cell found is a node, numbered in the
// order found: its estimate through it (cost + estimate left) and the estimate left as one number, NODE_F =
// estimate * 2^25 + estimate left (a way is at most LIMIT steps and no cell is 2^20 cells from another, so
// both are below 2^24 and it is exact), its cell, and the first step on the way to it (a cell; NO_FIRST for
// the start). OPEN: the nodes not yet looked at, a binary heap by NODE_F, then order found: an order with
// no ties, so any heap pops them in the same order. BEST: the lowest cost each cell has been found at; DONE: looked at.
let NODE_F = new Float64Array(1024), NODE_U = new Int32Array(1024), NODE_V = new Int32Array(1024);
let NODE_FU = new Int32Array(1024), NODE_FV = new Int32Array(1024), OPEN = new Int32Array(1024);
const BEST = new Cells(), DONE = -1, NO_FIRST = -2147483648, HIGH = 33554432;

/** Room for node `n` (and the heap to hold it). */
function room(n: number): void {
  if (n < NODE_F.length) return;
  const more = (a: Int32Array): Int32Array => { const b = new Int32Array(2 * a.length); b.set(a); return b; };
  const wider = new Float64Array(2 * NODE_F.length);
  wider.set(NODE_F);
  NODE_F = wider; NODE_U = more(NODE_U); NODE_V = more(NODE_V); NODE_FU = more(NODE_FU); NODE_FV = more(NODE_FV); OPEN = more(OPEN);
}

/** Whether node `a` comes off the heap before node `b`. */
const before = (a: number, b: number): boolean => (NODE_F[a] - NODE_F[b] || a - b) < 0;

/**
 * The first cell after `from` on a shortest way to `to` (cells as [u, v]), or the way to
 * the closest cell to it that can be reached; null when no step gets any closer.
 */
export function firstStep(open: (cu: number, cv: number) => boolean, from: number[], to: number[]): number[] | null {
  const tu = to[0], tv = to[1];
  let nodes = 0, heap = 0, looked = 0;
  const push = (cu: number, cv: number, cost: number, fu: number, fv: number): void => {
    const du = Math.abs(cu - tu), dv = Math.abs(cv - tv), h = 10 * Math.max(du, dv) + 4 * Math.min(du, dv), e = nodes++;
    room(nodes);
    NODE_F[e] = (cost + h) * HIGH + h; NODE_U[e] = cu; NODE_V[e] = cv; NODE_FU[e] = fu; NODE_FV[e] = fv;
    let i = heap++;
    for (let up = (i - 1) >> 1; i > 0 && before(e, OPEN[up]); up = (i - 1) >> 1) { OPEN[i] = OPEN[up]; i = up; }
    OPEN[i] = e;
  };
  const pop = (): number => {
    const top = OPEN[0], last = OPEN[--heap];
    if (heap) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap) break;
        if (c + 1 < heap && before(OPEN[c + 1], OPEN[c])) c++;
        if (!before(OPEN[c], last)) break;
        OPEN[i] = OPEN[c];
        i = c;
      }
      OPEN[i] = last;
    }
    return top;
  };

  BEST.clear();
  BEST.set(key(from[0], from[1]), 0);
  push(from[0], from[1], 0, NO_FIRST, 0);
  let closest = 0;
  while (heap && looked < LIMIT) {
    const at = pop(), cu = NODE_U[at], cv = NODE_V[at], k = key(cu, cv);
    if (BEST.get(k, 0) === DONE) continue;
    BEST.set(k, DONE);
    looked++;
    // Its estimate left, and its cost: what NODE_F holds less that.
    const f = NODE_F[at], h = f % HIGH;
    if (h < NODE_F[closest] % HIGH) closest = at;
    if (h === 0) break;
    const first = NODE_FU[at] !== NO_FIRST, cost0 = (f - h) / HIGH - h;
    for (let i = 0; i < 8; i++) {
      const dir = DIRS[i], nu = cu + dir[0], nv = cv + dir[1], nk = key(nu, nv);
      const cost = cost0 + (i < 4 ? 10 : 14), was = BEST.get(nk, 2147483647);
      if (was === DONE || cost >= was) continue;
      // A diagonal step needs both cells beside it: corners are not cut.
      if (!open(nu, nv) || (i >= 4 && (!open(nu, cv) || !open(cu, nv)))) continue;
      BEST.set(nk, cost);
      push(nu, nv, cost, first ? NODE_FU[at] : nu, first ? NODE_FV[at] : nv);
    }
  }
  return NODE_FU[closest] !== NO_FIRST ? [NODE_FU[closest], NODE_FV[closest]] : null;
}

const cellOf = (x: number, size: number): number => Math.floor(x / size);
const centreOf = (c: number, size: number): number => c * size + (size >> 1);

/** The centre of a thing along one axis: the middle of its box, or its pos. */
const middle = (w: World, id: number, a: number): number => (w.get(id, 'pos')![AXIS[a]] as number) + (((w.get(id, 'box')?.[SIZE[a]] as number | undefined) ?? 0) >> 1);

/** How far apart two things are along one axis: the gap between their boxes, 0 where they overlap. */
function apart(w: World, a: number, b: number, t: number): number {
  const lo = w.get(a, 'pos')![AXIS[t]] as number, at = w.get(b, 'pos')![AXIS[t]] as number;
  return Math.max(0, at - lo - ((w.get(a, 'box')?.[SIZE[t]] as number | undefined) ?? 0), lo - at - ((w.get(b, 'box')?.[SIZE[t]] as number | undefined) ?? 0));
}

/** The nearest entity the name or #tag stands for, itself aside; ties go to the lowest id. */
function target(w: World, id: number, ref: string, u: number, v: number): number | undefined {
  let found: number | undefined, near = Infinity;
  for (const t of w.match(ref)) {
    if (t === id || !w.has(t, 'pos')) continue;
    const du = (middle(w, t, u) - middle(w, id, u)) / ONE, dv = (middle(w, t, v) - middle(w, id, v)) / ONE;
    if (du * du + dv * dv < near) { near = du * du + dv * dv; found = t; }
  }
  return found;
}

/** Which cells are open, for the ground and mover SIG names: kept across movers, and never past one `steer`. */
const KNOWN = new Cells(), SIG: unknown[] = [];

function steer(w: World, ids: number[]): void {
  let ground: { index: SolidIndex; maps: number[] } | undefined, wary: typeof ground;
  // (A new tick, a new ground: nothing found before is kept.)
  SIG[0] = undefined;
  for (const id of ids) {
    const n: Comp = w.get(id, 'nav')!, p = w.get(id, 'pos')!, vel = w.get(id, 'vel')!, b = w.get(id, 'box');
    if (!b) continue;
    const flat = n.plane === 'xz', u = 0, v = flat ? 2 : 1;
    const cu = middle(w, id, u), cv = middle(w, id, v);
    const stop = (): void => { vel.x = 0; vel[AXIS[v]] = 0; n.on = 0; };
    const goal = target(w, id, n.to as string, u, v);
    if (goal === undefined) { stop(); n.there = 0; continue; }
    const gu = middle(w, goal, u), gv = middle(w, goal, v);
    // Above or below counts too: a target on a shelf overhead has not been reached.
    const du = (gu - cu) / ONE, dv = (gv - cv) / ONE, dt = apart(w, id, goal, 3 - v) / ONE, reach = (n.reach as number) / ONE;
    if (du * du + dv * dv + dt * dt <= reach * reach) {
      if (!n.there && n.event) w.emit(n.event as string, w.names[id]!, w.names[goal]!);
      n.there = 1;
      stop();
      continue;
    }
    n.there = 0;

    // On its way, and something took its speed before it got there (a crate, a body, a door that
    // shut): it looks again, and for two seconds what can move is in its way like what cannot.
    if (n.on && ((cu !== n.nx && !vel.x) || (cv !== n.ny && !vel[AXIS[v]]))) { n.on = 0; n.wary = 2 * w.hz; }
    else if (n.wary) n.wary = (n.wary as number) - 1;
    if (n.on && cu === n.nx && cv === n.ny) n.on = 0;
    let wu = n.nx as number, wv = n.ny as number;
    if (!n.on) {
      const maps = w.query('tiles', 'pos');
      // What stands still: solids that do not move, and solid tiles.
      ground ??= { index: buildIndex(w, w.query('solid', 'pos', 'box').filter((s) => !w.has(s, 'vel'))), maps };
      if (n.wary) wary ??= { index: buildIndex(w, [...w.query('solid', 'pos', 'box'), ...w.query('rigid', 'pos', 'box')]), maps };
      const cell = n.cell as number, third = 3 - v, pull = [w.gx, w.gy, w.gz][third];
      const g: Ground = {
        w, id, ...(n.wary ? wary! : ground), cell, u, v, t: third, size: [b.w as number, b.h as number, b.d as number], third: p[AXIS[third]] as number,
        fall: pull && w.has(id, 'body') ? Math.sign(pull) : 0,
      };
      const from = [cellOf(cu, cell), cellOf(cv, cell)], to = [cellOf(gu, cell), cellOf(gv, cell)];
      if (from[0] === to[0] && from[1] === to[1]) {
        // The last stretch: straight to the target. Not remembered, since the target may move.
        wu = gu; wv = gv;
      } else {
        // Whether a cell is open is the same for every mover of this size, at this height, on this ground:
        // what one found is kept for the next (that is every mover but a wary one, whose ground holds itself).
        const on = n.wary ? wary! : ground, sig = SIG;
        if (sig[0] !== on || sig[1] !== g.size[0] || sig[2] !== g.size[1] || sig[3] !== g.size[2] || sig[4] !== g.third || sig[5] !== g.fall || sig[6] !== cell || sig[7] !== v || sig[8] !== (n.wary ? id : -1)) {
          sig[0] = on; sig[1] = g.size[0]; sig[2] = g.size[1]; sig[3] = g.size[2]; sig[4] = g.third; sig[5] = g.fall; sig[6] = cell; sig[7] = v; sig[8] = n.wary ? id : -1;
          KNOWN.clear();
        }
        const open = (a: number, c: number): boolean => {
          const k = key(a, c);
          let is = KNOWN.get(k, -1);
          if (is < 0) KNOWN.set(k, is = free(g, centreOf(a, cell), centreOf(c, cell)) ? 1 : 0);
          return is === 1;
        };
        const next = firstStep(open, from, to);
        if (!next) { stop(); continue; }
        wu = centreOf(next[0], cell); wv = centreOf(next[1], cell);
        // Off the middle of its own cell, the straight way to the next could clip a corner.
        const home = [centreOf(from[0], cell), centreOf(from[1], cell)];
        // It goes back to the middle first, unless that is in the way as well (something that moves
        // has come to fill part of its own cell): then along one axis, where that way is clear.
        if ((cu !== home[0] || cv !== home[1]) && blocked(g, cu, cv, wu, wv)) {
          if (!blocked(g, cu, cv, home[0], home[1])) { wu = home[0]; wv = home[1]; }
          else if (!blocked(g, cu, cv, cu, wv)) wu = cu;
          else if (!blocked(g, cu, cv, wu, cv)) wv = cv;
          else { wu = home[0]; wv = home[1]; }
        }
        n.on = 1; n.nx = wu; n.ny = wv;
      }
    }

    const mu = wu - cu, mv = wv - cv, speed = n.speed as number;
    const most = mu && mv ? Math.floor((speed * DIAGONAL) / ONE) : speed;
    vel.x = Math.max(-most, Math.min(most, mu * w.hz)) | 0;
    vel[AXIS[v]] = Math.max(-most, Math.min(most, mv * w.hz)) | 0;
  }
}

nav.run = steer;
