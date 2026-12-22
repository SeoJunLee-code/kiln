// Navigation: movers with `nav` walk to their target around whatever is solid.
//
// The way is found on a square grid by A*, in fixed-point and integers only, so every
// machine finds the same one. A mover plans one cell ahead: it picks the next cell,
// walks to its centre, and looks again, so a door that opens or a target that moves is
// noticed a cell later. What it is doing is in the component, so a saved state goes on
// the same way. Loaded when a game uses `nav`; others do not carry it.
import { ONE } from './fx.ts';
import { ask, blockers, boxOf, buildIndex, find, nav, now, round as outline, tileRows } from './sim.ts';
/*pass*/import { passKey } from './sim.ts';/*/pass*/
import type { Hits, SolidIndex } from './sim.ts';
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
// What `blockers` found, kept from call to call: a plan asks it of many cells, and makes nothing new.
const HITS: Hits = { list: [], tiles: [] };

/** Is anything solid in the way of the mover's box when its centre goes straight from one point to the other? */
function blocked(g: Ground, au: number, av: number, bu: number, bv: number): boolean {
  const hu = g.size[g.u] >> 1, hv = g.size[g.v] >> 1;
  LO[g.u] = Math.min(au, bu) - hu; HI[g.u] = Math.max(au, bu) - hu + g.size[g.u];
  LO[g.v] = Math.min(av, bv) - hv; HI[g.v] = Math.max(av, bv) - hv + g.size[g.v];
  LO[g.t] = g.third; HI[g.t] = g.third + g.size[g.t];
  return blockers(g.w, g.id, g.index, g.maps, LO, HI, HITS).length > 0;
}

/** Could the mover stand with its centre there? Clear of what is solid, and, where it would fall, with ground within a cell under it. */
function free(g: Ground, cu: number, cv: number): boolean {
  if (blocked(g, cu, cv, cu, cv)) return false;
  if (!g.fall) return true;
  LO[g.t] = g.fall > 0 ? g.third + g.size[g.t] : g.third - g.cell; HI[g.t] = LO[g.t] + g.cell;
  return blockers(g.w, g.id, g.index, g.maps, LO, HI, HITS).length > 0;
}

// A cell as one 32-bit number. Two cells share one only when 65536 cells apart along u, or as far along v as
// wraps the one before: never two in one search, which goes no more than LIMIT + 1 cells from its start.
const key = (cu: number, cv: number): number => (((cu + 32768) << 16) + (cv + 32768)) | 0;

/**
 * A set of cells, by `key`, each with two numbers: open addressing over one array that is kept, and
 * emptied all at once by moving on to a new `gen`. A cell's place holds, side by side, the gen it was
 * put in at, its key, its number, and its mark (in a search: whether the cell is open, 0 not yet asked,
 * 1 open, 2 not), so that looking for one reads one stretch of memory. One search makes no new memory,
 * where a Map and a Set of its own did, many times a tick.
 */
class Cells {
  data = new Int32Array(4 << 12);
  gen = 1; size = 0; shift = 32 - 12;
  clear(): void {
    this.size = 0;
    if (++this.gen > 1e9) { this.data.fill(0); this.gen = 1; }
  }
  /** Where `k` is (its gen; its number and mark are 2 and 3 on), put in with `none` and no mark if it was not there. Room is made first, with `reserve`. */
  find(k: number, none: number): number {
    const d = this.data, mask = d.length - 4, gen = this.gen;
    // The top bits of the product, which every bit of the key goes into (the low ones only see its low bits).
    let i = (Math.imul(k, 0x9e3779b1) >>> this.shift) << 2;
    while (d[i] === gen && d[i + 1] !== k) i = (i + 4) & mask;
    if (d[i] !== gen) { this.size++; d[i] = gen; d[i + 1] = k; d[i + 2] = none; d[i + 3] = 0; }
    return i;
  }
  /** Room for `n` more without growing (which moves what it holds, and replaces its array). */
  reserve(n: number): void {
    // Kept at most half full: past that it grows, and what it holds goes in again.
    while (8 * (this.size + n) > this.data.length) {
      const old = this.data, gen = this.gen;
      this.data = new Int32Array(2 * old.length); this.shift--; this.size = 0;
      for (let j = 0; j < old.length; j += 4) if (old[j] === gen) { const i = this.find(old[j + 1], old[j + 2]); this.data[i + 3] = old[j + 3]; }
    }
  }
}

// One search at a time: what it found, kept from one to the next. A cell found is a node, numbered in the
// order found: its cell, and the first step on the way to it (which way, 0..7 as in DU and DV; -1 for the start).
// Nodes come off in the order of one number each, NODE_K: the estimate through the node (cost + estimate
// left), then the estimate left, then the order found, in that order of weight. An order with no ties, so
// the search goes the same way however it is kept. Each part fits its 16 bits: no node is more than
// LIMIT + 1 steps from the start, each step costs at most 14 and changes the estimate left by at most 14,
// so (estimate through - that of the start) and (estimate left - that of the start + SPAN) are each in
// 0..2 * SPAN, all even (steps cost 10 and 14, estimates are 10 and 4 a cell), and halved below 2^16; a
// search finds at most 8 * LIMIT + 1 nodes. The key is below 2^48, so exact.
// The estimate through a node is never below that of the node it was found from (the estimate left falls
// by no more than a step costs), so the search takes the nodes of one estimate, a LEVEL, before any of the
// next. Only those of the level it is on are in the binary heap OPEN (with their keys in HEAP_K); those of
// later levels wait in a list each (LEVEL: the last found, NEXT: the one found before it), and go into the
// heap when it gets to theirs. Most are never got to: the search ends first.
// BEST: the lowest cost each cell has been found at; DONE: looked at.
let NODE_U = new Int32Array(1024), NODE_V = new Int32Array(1024), NODE_FIRST = new Int32Array(1024), NEXT = new Int32Array(1024), OPEN = new Int32Array(1024);
let NODE_K = new Float64Array(1024), HEAP_K = new Float64Array(1024);
const BEST = new Cells(), DONE = -1, UNSEEN = 2147483647, SPAN = 14 * (LIMIT + 1), LOW = 65536;
const LEVEL = new Int32Array(SPAN + 1), LEVEL_AT = new Int32Array(SPAN + 1);

/** Room for node `n` (and the heap to hold it). */
function room(n: number): void {
  if (n < NODE_U.length) return;
  const more = (a: Int32Array): Int32Array => { const b = new Int32Array(2 * a.length); b.set(a); return b; };
  const wider = (a: Float64Array): Float64Array => { const b = new Float64Array(2 * a.length); b.set(a); return b; };
  NODE_U = more(NODE_U); NODE_V = more(NODE_V); NODE_FIRST = more(NODE_FIRST); NEXT = more(NEXT); OPEN = more(OPEN);
  NODE_K = wider(NODE_K); HEAP_K = wider(HEAP_K);
}

/** Nodes found and in the heap; the cell sought; the estimate left from the start; this search's number; the level it is on, and the highest with a node waiting. */
let nodes = 0, heap = 0, tu = 0, tv = 0, h0 = 0, search = 0, level = 0, last = 0;

/** The estimate left from a cell: 10 a cell straight, 14 diagonally. */
function left(cu: number, cv: number): number {
  const du = Math.abs(cu - tu), dv = Math.abs(cv - tv);
  return du > dv ? 10 * du + 4 * dv : 10 * dv + 4 * du;
}

function push(cu: number, cv: number, cost: number, first: number): void {
  const h = left(cu, cv), e = nodes++;
  room(nodes);
  NODE_U[e] = cu; NODE_V[e] = cv; NODE_FIRST[e] = first;
  const at = (cost + h - h0) >> 1, k = (at * LOW + ((h - h0 + SPAN) >> 1)) * LOW + e;
  NODE_K[e] = k;
  if (at === level) { enter(k, e); return; }
  NEXT[e] = LEVEL_AT[at] === search ? LEVEL[at] : -1;
  LEVEL[at] = e; LEVEL_AT[at] = search;
  if (at > last) last = at;
}

/** Into the heap. */
function enter(k: number, e: number): void {
  const keys = HEAP_K, open = OPEN;
  let i = heap++;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (keys[up] <= k) break;
    keys[i] = keys[up]; open[i] = open[up];
    i = up;
  }
  keys[i] = k; open[i] = e;
}

/** The next node, or -1 when none is left: off the heap, or the heap filled from the next level that has any. */
function pop(): number {
  if (!heap) {
    do level++; while (level <= last && LEVEL_AT[level] !== search);
    if (level > last) return -1;
    for (let e = LEVEL[level]; e >= 0; e = NEXT[e]) enter(NODE_K[e], e);
  }
  const keys = HEAP_K, open = OPEN, top = open[0], n = --heap;
  if (n) {
    const k = keys[n], e = open[n];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && keys[c + 1] < keys[c]) c++;
      if (keys[c] >= k) break;
      keys[i] = keys[c]; open[i] = open[c];
      i = c;
    }
    keys[i] = k; open[i] = e;
  }
  return top;
}

/** Whether a cell is open: asked of `open` once a search, and what it said kept with the cell. */
const clear = (data: Int32Array, s: number, open: (cu: number, cv: number) => boolean, u: number, v: number): boolean => (data[s + 3] || (data[s + 3] = open(u, v) ? 1 : 2)) === 1;

const DU = [1, 0, -1, 0, 1, -1, -1, 1], DV = [0, 1, 0, -1, 1, 1, -1, -1];

/**
 * The way the search below goes while the cost through every cell it takes stays that of the start (its
 * first level), worked out without it: which way (0..7) its first step is, -1 when it starts at the cell
 * sought, -2 when that is not known this way. In that level the search takes, after each cell, the one of
 * its neighbours there with the least estimate left (the lowest way of those with the same): theirs is below
 * that of the cell, and the cell's was the least of all waiting. Nothing it looked at before could have
 * found them (a cell next to one taken earlier would cost less than the start's level allows), so each is
 * new and found from this cell. Down that chain the estimate falls at every step: it ends at the cell
 * sought, or at the limit with the last cell the closest, either way by the first step. Where a cell has
 * no such neighbour the search goes back to others: -2, and the search is run.
 */
function dive(open: (cu: number, cv: number) => boolean, cu: number, cv: number): number {
  let first = -1;
  // Of the eight ways, a step stays in the level only where the estimate left falls by what it costs: the
  // diagonal towards the cell sought, when that is off both axes (by 14), and the straight step along the
  // axis it is further off on, when it is further off on one (by 10). That diagonal leaves less, so it goes
  // first; each is one way, so there is no tie. (Asking which cells are open in another order says the same.)
  for (let looked = 0; ; looked++) {
    const du = tu - cu, dv = tv - cv;
    if ((du === 0 && dv === 0) || looked === LIMIT - 1) return first;
    const su = du > 0 ? 1 : du < 0 ? -1 : 0, sv = dv > 0 ? 1 : dv < 0 ? -1 : 0;
    let best = -1;
    if (su && sv && open(cu + su, cv + sv) && open(cu + su, cv) && open(cu, cv + sv)) best = su > 0 ? (sv > 0 ? 4 : 7) : sv > 0 ? 5 : 6;
    else {
      const au = su * du, av = sv * dv;
      if (au > av) { if (open(cu + su, cv)) best = su > 0 ? 0 : 2; }
      else if (av > au && open(cu, cv + sv)) best = sv > 0 ? 1 : 3;
    }
    if (best < 0) return -2;
    if (first < 0) first = best;
    cu += DU[best]; cv += DV[best];
  }
}

/**
 * The first cell after `from` on a shortest way to `to` (cells as [u, v]), or the way to
 * the closest cell to it that can be reached; null when no step gets any closer.
 */
export function firstStep(open: (cu: number, cv: number) => boolean, from: number[], to: number[]): number[] | null {
  const way = firstWay(open, from, to);
  return way >= 0 ? [from[0] + DU[way], from[1] + DV[way]] : null;
}

/** `firstStep` as the way the step goes (an index of DU, DV), or a number below 0 for none: nothing is made. */
function firstWay(open: (cu: number, cv: number) => boolean, from: number[], to: number[]): number {
  tu = to[0]; tv = to[1];
  h0 = left(from[0], from[1]);
  let way = dive(open, from[0], from[1]);
  // Most searches end in their first level: that goes first by itself, and all of it only where that runs out.
  if (way === -2) way = seek(open, from, true);
  if (way === -2) way = seek(open, from, false);
  return way;
}

/**
 * The search (A*): which way the first step goes (as `dive`), -1 for none. `first`: only the cells of the first
 * level are found, and -2 when it runs out before the cell sought or the limit. Until then the search takes those
 * cells as all of it does: the ones it finds of later levels wait and are not taken before, they do not change the
 * cost a cell of the first level is found at, and they come in between those in the order found but do not change
 * which of two of them came first.
 */
function seek(open: (cu: number, cv: number) => boolean, from: number[], first: boolean): number {
  nodes = 0; heap = 0; level = 0; last = 0;
  if (++search > 1e9) { LEVEL_AT.fill(0); search = 1; }
  let looked = 0;
  BEST.clear();
  BEST.reserve(1);
  BEST.data[BEST.find(key(from[0], from[1]), UNSEEN) + 2] = 0;
  push(from[0], from[1], 0, -1);
  let closest = 0, near = h0;
  for (;;) {
    const at = pop();
    if (at < 0) { if (first) return -2; break; }
    if (looked >= LIMIT) break;
    const cu = NODE_U[at], cv = NODE_V[at];
    // A cell and its eight neighbours, two cells beside each diagonal: no more than 25 new ones.
    BEST.reserve(25);
    const data = BEST.data, here = BEST.find(key(cu, cv), UNSEEN) + 2;
    if (data[here] === DONE) continue;
    data[here] = DONE;
    looked++;
    // Its estimate left, and its cost: the estimate through it, its level's, less that.
    const h = left(cu, cv);
    if (h < near) { near = h; closest = at; }
    if (h === 0) break;
    const way = NODE_FIRST[at], cost0 = 2 * level + h0 - h;
    // In the first level, of the eight ways only the two `dive` takes, in the same order: the straight one first.
    let ws = -1, wd = -1;
    if (first) {
      const du = tu - cu, dv = tv - cv, su = du > 0 ? 1 : du < 0 ? -1 : 0, sv = dv > 0 ? 1 : dv < 0 ? -1 : 0, au = su * du, av = sv * dv;
      ws = au > av ? (su > 0 ? 0 : 2) : av > au ? (sv > 0 ? 1 : 3) : -1;
      wd = su && sv ? (su > 0 ? (sv > 0 ? 4 : 7) : sv > 0 ? 5 : 6) : -1;
    }
    for (let j = 0, ways = first ? 2 : 8; j < ways; j++) {
      const i = first ? (j ? wd : ws) : j;
      if (i < 0) continue;
      const nu = cu + DU[i], nv = cv + DV[i], c = i < 4 ? 10 : 14;
      const s = BEST.find(key(nu, nv), UNSEEN), cost = cost0 + c, was = data[s + 2];
      if (was === DONE || cost >= was) continue;
      // A diagonal step needs both cells beside it: corners are not cut.
      if (!clear(data, s, open, nu, nv) || (i >= 4 && (!clear(data, BEST.find(key(nu, cv), UNSEEN), open, nu, cv) || !clear(data, BEST.find(key(cu, nv), UNSEEN), open, cu, nv)))) continue;
      data[s + 2] = cost;
      push(nu, nv, cost, way < 0 ? i : way);
    }
  }
  return NODE_FIRST[closest];
}

const cellOf = (x: number, size: number): number => Math.floor(x / size);
const centreOf = (c: number, size: number): number => c * size + (size >> 1);

/** The centre of a thing along one axis, from its pos and box: the middle of its box, or its pos. */
const middle = (p: Comp, b: Comp | undefined, a: number): number => (p[AXIS[a]] as number) + (((b?.[SIZE[a]] as number | undefined) ?? 0) >> 1);

/** How far apart two things are along one axis (pos and box of each): the gap between their boxes, 0 where they overlap. */
function apart(pa: Comp, ba: Comp | undefined, pb: Comp, bb: Comp | undefined, t: number): number {
  const lo = pa[AXIS[t]] as number, at = pb[AXIS[t]] as number;
  return Math.max(0, at - lo - ((ba?.[SIZE[t]] as number | undefined) ?? 0), lo - at - ((bb?.[SIZE[t]] as number | undefined) ?? 0));
}

/**
 * What a name or #tag stands for, as this tick's steering found it: the entities that have a pos, in the
 * order `match` gives, each with its pos, box and centre along each axis. Nothing moves while movers steer,
 * so every mover that heads for the same one asks the world once a tick (`aims`, emptied each tick).
 */
// (An Aim is kept from tick to tick and filled again on the first ask of a tick, `round`: a tick makes nothing new.
// `tag` is the name of a #tag without its #. The ids are found as `w.match` finds them, in its order.)
interface Aim { round: number; tag: string | undefined; ids: number[]; pos: Comp[]; box: (Comp | undefined)[]; mid: Float64Array }
const aims = new Map<string, Aim>();
let round = 0;
function aimOf(w: World, ref: string): Aim {
  let aim = aims.get(ref);
  if (aim && aim.round === round) return aim;
  if (!aim) {
    // (Refs a game names are few; a world that keeps making new ones lets go of the old.)
    if (aims.size >= 256) aims.clear();
    aims.set(ref, (aim = { round, tag: ref.startsWith('#') ? ref.slice(1) : undefined, ids: [], pos: [], box: [], mid: new Float64Array(12) }));
  }
  aim.round = round;
  let n = 0;
  if (aim.tag === undefined) {
    const t = w.ids.get(ref);
    if (t !== undefined) n = add(w, aim, t, n);
  } else {
    const tags = w.comps.get('tag'), names = tags?.cols[tags.schema.at.get('name')!];
    if (tags && names) for (let r = 0; r < tags.n; r++) if (names[r] === aim.tag && tags.ids[r] >= 0) n = add(w, aim, tags.ids[r], n);
  }
  // (Written in place and cut to length by popping: setting a shorter length can let the array's memory go, to be made again.)
  cut(aim.ids, n); cut(aim.pos, n); cut(aim.box, n);
  if (aim.tag === undefined) return aim;
  // In ascending ids, as `match` gives them: rows are mostly in that order already.
  let sorted = true;
  for (let k = 1; sorted && k < aim.ids.length; k++) sorted = aim.ids[k - 1] < aim.ids[k];
  if (!sorted) sortAim(aim);
  return aim;
}
function sortAim(aim: Aim): void {
  {
    const order = aim.ids.map((_, k) => k).sort((a, b) => aim!.ids[a] - aim!.ids[b]);
    const ids = order.map((k) => aim!.ids[k]), pos = order.map((k) => aim!.pos[k]), box = order.map((k) => aim!.box[k]), mid = new Float64Array(aim.mid.length);
    order.forEach((k, j) => mid.set(aim!.mid.subarray(3 * k, 3 * k + 3), 3 * j));
    aim.ids = ids; aim.pos = pos; aim.box = box; aim.mid = mid;
  }
}
/** Puts `t` at place `n` of the aim if it has a pos: the number of places filled after. */
function add(w: World, aim: Aim, t: number, n: number): number {
  const p = w.get(t, 'pos'), b = w.get(t, 'box');
  if (!p) return n;
  aim.ids[n] = t; aim.pos[n] = p; aim.box[n] = b;
  if (aim.mid.length < 3 * n + 3) { const more = new Float64Array(2 * aim.mid.length); more.set(aim.mid); aim.mid = more; }
  // (Each axis by its own name: a field read by a name that varies is slower and boxes the number it gives.)
  aim.mid[3 * n] = (p.x as number) + (((b?.w as number | undefined) ?? 0) >> 1);
  aim.mid[3 * n + 1] = (p.y as number) + (((b?.h as number | undefined) ?? 0) >> 1);
  aim.mid[3 * n + 2] = (p.z as number) + (((b?.d as number | undefined) ?? 0) >> 1);
  return n + 1;
}
function cut(list: unknown[], n: number): void { while (list.length > n) list.pop(); }

/** Of `aim`, the place of the nearest to (cu, cv) along u and v, `id` itself aside, or -1; ties go to the lowest id. */
function target(aim: Aim, id: number, cu: number, cv: number, u: number, v: number): number {
  let found = -1, near = Infinity;
  for (let k = 0; k < aim.ids.length; k++) {
    if (aim.ids[k] === id) continue;
    const du = (aim.mid[3 * k + u] - cu) / ONE, dv = (aim.mid[3 * k + v] - cv) / ONE;
    if (du * du + dv * dv < near) { near = du * du + dv * dv; found = k; }
  }
  return found;
}

/** Each walker with its nav, pos, vel and box: the same ids as the step's own list of walkers. */
const WALKERS = ask('nav', 'pos', 'vel');
WALKERS.also = ['nav', 'pos', 'vel', 'box'];

/**
 * Which cells are open, for one ground and one kind of mover (size, height, fall, cell, plane):
 * 0 not yet asked, 1 open, 2 not. In square pages of 32 cells a side, found by their corner; the
 * cells a search asks about lie together, so most of the time it is the page asked of last.
 */
class Known {
  pages = new Map<number, Int8Array>(); last = new Int8Array(0); lu = NaN; lv = NaN;
  page(cu: number, cv: number): Int8Array {
    const pu = cu >> 5, pv = cv >> 5;
    if (pu === this.lu && pv === this.lv) return this.last;
    // (Cells are within 2^25 of 0 every way: no two pages share a number.)
    const k = pu * 67108864 + pv;
    let p = this.pages.get(k);
    if (!p) this.pages.set(k, (p = new Int8Array(1024)));
    this.lu = pu; this.lv = pv;
    return (this.last = p);
  }
}

// What stands still: solids that do not move, and solid tiles. It is kept from tick to tick while every
// box of it and every map is as it was (nothing a step does moves it, but a script, a command or a load
// can), and with it what was found open on it, for each kind of mover (`kinds`, by the SIG it is asked by).
// A wary mover's ground holds what moves too, so what it finds is its own, and kept only while it searches.
// `more`: what side and mesh walkers found on it, by their kind.
// `lets`: what the solids and maps say of who goes through them (`pass`, and the tags one may list).
interface Still { w: World; index: SolidIndex; maps: number[]; tiles: unknown[]; kinds: Kind[]; more: Map<string, Side | Mesh>/*pass*/; lets: string/*/pass*/ }
/** What was found open for one kind of mover: SIG[1] to SIG[7] and SIG[9] when it was asked. */
interface Kind { sig: unknown[]; known: Known }
let STILL: Still | undefined;
const SIG: unknown[] = [], TILE_KEYS = ['rows', 'size', 'solid', 'plane', 'depth'], BOX_THEN: number[] = [0, 0, 0, 0, 0, 0, 0];
let KNOWN = new Known();

/** What tiles maps there are, and all of each that `blockers` reads, as one list (`out`, emptied first). */
function tilesOf(w: World, maps: number[], out: unknown[]): unknown[] {
  let n = 0;
  for (let i = 0; i < maps.length; i++) {
    const m = maps[i], t = w.get(m, 'tiles')!, mp = w.get(m, 'pos')!;
    out[n++] = m; out[n++] = mp.x; out[n++] = mp.y; out[n++] = mp.z;
    for (let k = 0; k < TILE_KEYS.length; k++) out[n++] = t[TILE_KEYS[k]];
  }
  cut(out, n);
  return out;
}

/** The still ground as it stands: last tick's, with what was found on it, if nothing of it has changed. */
// (The lists a tick reads it into, kept: `still` makes nothing new while the ground stays, and copies them when it does not.)
const SOLIDS = ask('solid', 'pos', 'box'), MAPS = ask('tiles', 'pos'), STANDING: number[] = [], TILES: unknown[] = [];
function still(w: World): Still {
  const found = find(w, SOLIDS), solids = STANDING;
  let n = 0;
  for (let i = 0; i < found.length; i++) if (!w.has(found[i], 'vel')) solids[n++] = found[i];
  cut(solids, n);
  const maps = find(w, MAPS), tiles = tilesOf(w, maps, TILES);
  /*pass*/const lets = w.comps.get('pass')?.size ? [...solids, ...maps].map((s) => `${w.get(s, 'pass')?.what ?? ''} #${w.get(s, 'tag')?.name ?? ''}`).join('\n') : '';/*/pass*/
  const old = STILL;
  let same = !!old && old.w === w && old.index.ids.length === solids.length && old.tiles.length === tiles.length/*pass*/ && old.lets === lets/*/pass*/;
  for (let i = 0; same && i < tiles.length; i++) same = old!.tiles[i] === tiles[i];
  for (let i = 0; same && i < solids.length; i++) {
    const r = old!.index.box[i], t = boxOf(w, solids[i], BOX_THEN);
    same = old!.index.ids[i] === solids[i] && r[0] === t[0] && r[1] === t[1] && r[2] === t[2] && r[3] === t[3] && r[4] === t[4] && r[5] === t[5];
  }
  if (same) {
    const index = old!.index;
    if (index.query > 1e9) { index.query = 0; index.seen.fill(0); }
    let kept = old!.maps.length === maps.length;
    for (let i = 0; kept && i < maps.length; i++) kept = old!.maps[i] === maps[i];
    if (!kept) old!.maps = maps.slice();
    return old!;
  }
  return (STILL = { w, index: buildIndex(w, solids), maps: maps.slice(), tiles: tiles.slice(), kinds: [], more: new Map()/*pass*/, lets/*/pass*/ });
}

/** Stops a walker: no speed along the floor, and not on its way to a cell. */
function stop(n: Comp, vel: Comp, v: number): void { vel.x = 0; vel[AXIS[v]] = 0; n.on = 0; }

// What one plan needs, kept from plan to plan: the walker's ground (G), its cell and its target's, the middle
// of its cell, and whether a cell is open, from what was found on this ground (KNOWN) or found now (`free`).
const G: Ground = { w: undefined as unknown as World, id: 0, index: undefined as unknown as SolidIndex, maps: [], cell: 0, u: 0, v: 0, t: 0, size: [0, 0, 0], third: 0, fall: 0 };
const FROM = [0, 0], TO = [0, 0], HOME = [0, 0];
function open(a: number, c: number): boolean {
  const page = KNOWN.page(a, c), at = ((a & 31) << 5) | (c & 31);
  let is = page[at];
  if (!is) page[at] = is = free(G, centreOf(a, G.cell), centreOf(c, G.cell)) ? 1 : 2;
  return is === 1;
}

function steer(w: World): void {
  let ground: Still | undefined, wary: { index: SolidIndex; maps: number[] } | undefined;
  // (A new tick: the ground is looked at again before anything found on it is used, and so is what each walker heads for.)
  SIG[0] = undefined;
  round = (round + 1) | 0;
  const ids = find(w, WALKERS), of = WALKERS.cols;
  // Each walker's speed along the floor before this tick's steering, for avoidance.
  if (WAS.length < 2 * ids.length) WAS = new Float64Array(4 * ids.length);
  for (let k = 0; k < ids.length; k++) {
    const vel = of[2][k]!;
    WAS[2 * k] = (vel.x as number) / ONE; WAS[2 * k + 1] = (vel[AXIS[of[0][k]!.plane === 'xz' ? 2 : 1]] as number) / ONE;
  }
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k], n = of[0][k]!, p = of[1][k]!, vel = of[2][k]!, b = of[3][k];
    if (!b) continue;
    const flat = n.plane === 'xz', u = 0, v = flat ? 2 : 1;
    // Seen from the side: gravity pulls it down the plane it walks on.
    const sideways = !flat && w.gy > 0 && w.has(id, 'body');
    const cu = middle(p, b, u), cv = middle(p, b, v);
    const aim = aimOf(w, n.to as string), at = target(aim, id, cu, cv, u, v);
    if (at < 0) { stop(n, vel, sideways ? 0 : v); n.there = 0; continue; }
    const goal = aim.ids[at], gu = aim.mid[3 * at + u], gv = aim.mid[3 * at + v];
    // Above or below counts too: a target on a shelf overhead has not been reached.
    const du = (gu - cu) / ONE, dv = (gv - cv) / ONE, dt = apart(p, b, aim.pos[at], aim.box[at], 3 - v) / ONE, reach = (n.reach as number) / ONE;
    if (du * du + dv * dv + dt * dt <= reach * reach) {
      if (!n.there && n.event) w.emit(n.event as string, w.names[id]!, w.names[goal]!);
      n.there = 1;
      stop(n, vel, sideways ? 0 : v);
      continue;
    }
    n.there = 0;
    if (sideways) {
      ground ??= still(w);
      const g: Ground = { w, id, ...ground, cell: n.cell as number, u, v, t: 2, size: [b.w as number, b.h as number, b.d as number], third: p.z as number, fall: 0 };
      const feet = (p.y as number) + (b.h as number), tp = aim.pos[at], tb = aim.box[at];
      sideWalk(w, id, n, vel, g, cu, feet, gu, (tp.y as number) + ((tb?.h as number | undefined) ?? 0), !!w.get(id, 'body')!.grounded, ground);
      continue;
    }

    // On its way, and something took its speed before it got there (a crate, a body, a door that
    // shut): it looks again, and for two seconds what can move is in its way like what cannot.
    if (n.on && ((cu !== n.nx && !vel.x) || (cv !== n.ny && !vel[AXIS[v]]))) { n.on = 0; n.wary = 2 * w.hz; }
    else if (n.wary) n.wary = (n.wary as number) - 1;
    // One that avoids others is pushed off its way by them, and seldom put on the middle of a cell: it looks again every tick.
    // On a mesh it heads for a place further on: it looks again there, or every ten ticks.
    if (n.mesh && n.link && takeLink(w, id, n, p, b, vel, u, v, 3 - v, cu, cv)) continue;
    if (n.mesh) {
      const by = Math.ceil((n.speed as number) / w.hz);
      if (n.on && ((Math.abs(cu - (n.nx as number)) <= by && Math.abs(cv - (n.ny as number)) <= by) || (w.tick + id) % 10 === 0)) n.on = 0;
    } else if (n.on && ((cu === n.nx && cv === n.ny) || (n.avoid as number) > 0)) n.on = 0;
    let wu = n.nx as number, wv = n.ny as number;
    if (n.mesh) {
      if (!n.on) {
        ground ??= still(w);
        if (n.wary) wary ??= { index: buildIndex(w, [...w.query('solid', 'pos', 'box'), ...w.query('rigid', 'pos', 'box')]), maps: ground.maps };
        const third = 3 - v, pull = [w.gx, w.gy, w.gz][third], tp = aim.pos[at], tb = aim.box[at];
        const g: Ground = {
          w, id, ...(n.wary ? wary! : ground), cell: n.cell as number, u, v, t: third, size: [b.w as number, b.h as number, b.d as number], third: p[AXIS[third]] as number,
          fall: pull && w.has(id, 'body') ? Math.sign(pull) : 0,
        };
        // The height the target stands at, as the corner of this walker's box would be beside it.
        const t1 = third === 1 && g.fall ? (tp.y as number) + ((tb?.h as number | undefined) ?? 0) - (b.h as number) : g.third;
        const next = meshNext(w, id, n, g, n.wary ? undefined : ground, cu, cv, gu, gv, t1);
        if (!next) { stop(n, vel, v); continue; }
        wu = next[0]; wv = next[1];
        n.on = 1; n.nx = wu; n.ny = wv;
      }
    } else if (!n.on) {
      ground ??= still(w);
      if (n.wary) wary ??= { index: buildIndex(w, [...w.query('solid', 'pos', 'box'), ...w.query('rigid', 'pos', 'box')]), maps: ground.maps };
      const cell = n.cell as number, third = 3 - v, pull = third === 0 ? w.gx : third === 1 ? w.gy : w.gz;
      // (One Ground for every walker, filled for this one: a plan makes nothing new.)
      const g = G, on = n.wary ? wary! : ground;
      g.w = w; g.id = id; g.index = on.index; g.maps = on.maps; g.cell = cell; g.u = u; g.v = v; g.t = third;
      g.size[0] = b.w as number; g.size[1] = b.h as number; g.size[2] = b.d as number; g.third = p[AXIS[third]] as number;
      g.fall = pull && w.has(id, 'body') ? Math.sign(pull) : 0;
      const from = FROM, to = TO;
      from[0] = cellOf(cu, cell); from[1] = cellOf(cv, cell); to[0] = cellOf(gu, cell); to[1] = cellOf(gv, cell);
      if (from[0] === to[0] && from[1] === to[1]) {
        // The last stretch: straight to the target. Not remembered, since the target may move.
        wu = gu; wv = gv;
      } else {
        // Whether a cell is open is the same for every mover of this size, at this height, on this ground:
        // what one found is kept for the next (that is every mover but a wary one, whose ground holds itself).
        // (`through`: what lets this walker through, where something goes through something.)
        const sig = SIG, through = /*pass*/passKey(w, id) || /*/pass*/'';
        if (sig[0] !== on || sig[1] !== g.size[0] || sig[2] !== g.size[1] || sig[3] !== g.size[2] || sig[4] !== g.third || sig[5] !== g.fall || sig[6] !== cell || sig[7] !== v || sig[8] !== (n.wary ? id : -1) || sig[9] !== through) {
          sig[0] = on; sig[1] = g.size[0]; sig[2] = g.size[1]; sig[3] = g.size[2]; sig[4] = g.third; sig[5] = g.fall; sig[6] = cell; sig[7] = v; sig[8] = n.wary ? id : -1; sig[9] = through;
          if (n.wary) KNOWN = new Known();
          else {
            let kind: Kind | undefined;
            for (let k = 0; !kind && k < ground.kinds.length; k++) {
              const ks = ground.kinds[k].sig;
              if (ks[0] === sig[1] && ks[1] === sig[2] && ks[2] === sig[3] && ks[3] === sig[4] && ks[4] === sig[5] && ks[5] === sig[6] && ks[6] === sig[7] && ks[7] === through) kind = ground.kinds[k];
            }
            // (A ground that stays for long lets go of what it holds past a million cells of a kind, or 64 kinds:
            // movers at ever new heights, say.)
            if (!kind) {
              if (ground.kinds.length >= 64) ground.kinds.length = 0;
              ground.kinds.push((kind = { sig: [...sig.slice(1, 8), through], known: new Known() }));
            } else if (kind.known.pages.size > 1024) kind.known = new Known();
            KNOWN = kind.known;
          }
        }
        const way = firstWay(open, from, to);
        if (way < 0) { stop(n, vel, v); continue; }
        wu = centreOf(from[0] + DU[way], cell); wv = centreOf(from[1] + DV[way], cell);
        // Off the middle of its own cell, the straight way to the next could clip a corner.
        const home = HOME;
        home[0] = centreOf(from[0], cell); home[1] = centreOf(from[1], cell);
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
    if ((n.avoid as number) > 0 || n.mesh) {
      // Straight at it, at full speed until the last tick: avoidance works with the speed it is meant to go.
      const fu = mu / ONE, fv = mv / ONE, d = Math.sqrt(fu * fu + fv * fv), go = d > 0 ? Math.min(speed / ONE, d * w.hz) / d : 0;
      vel.x = Math.round(fu * go * ONE) | 0;
      vel[AXIS[v]] = Math.round(fv * go * ONE) | 0;
      continue;
    }
    const most = mu && mv ? Math.floor((speed * DIAGONAL) / ONE) : speed;
    vel.x = Math.max(-most, Math.min(most, mu * w.hz)) | 0;
    vel[AXIS[v]] = Math.max(-most, Math.min(most, mv * w.hz)) | 0;
  }
  avoidAll(w, ids, of, WAS);
}
let WAS = new Float64Array(64);

// Avoidance: walkers with `avoid` keep clear of each other by optimal reciprocal collision avoidance
// (ORCA, van den Berg et al. 2011, as in the RVO2 library Godot uses). Each tick every walker has the
// velocity its path asks for; avoidance changes that, as little as it can, to one that touches no other
// walker within TAU seconds if both keep their velocities, each taking half the change (a walker without
// `avoid` does not give way: one that avoids it takes all of it). Everything is from the velocities of
// the tick before and is written only when all are worked out, so the order of walkers does not count.
// Doubles with + - * / and sqrt only: those round the same way on every machine.

/** Seconds ahead a walker looks, and how many of the nearest it heeds. */
const TAU = 1, NEAREST = 10, EPS = 1e-9;
/** Per walker this tick: centre and speed along the floor (the speed before this tick's steering), radius, top speed, whether it gives way. */
let AU = new Float64Array(64), AV = new Float64Array(64), VU = new Float64Array(64), VV = new Float64Array(64), AR = new Float64Array(64), AS = new Float64Array(64);
let OUT_U = new Float64Array(64), OUT_V = new Float64Array(64), BUCKET = new Int32Array(64), ORDER = new Int32Array(64);
// The lines of one walker's constraints, and those made for the third program: point, direction.
let LPU = new Float64Array(64), LPV = new Float64Array(64), LDU = new Float64Array(64), LDV = new Float64Array(64);
let PPU = new Float64Array(64), PPV = new Float64Array(64), PDU = new Float64Array(64), PDV = new Float64Array(64);
const NEAR = new Int32Array(NEAREST), NEAR_D = new Float64Array(NEAREST);
/** The result of the programs below. */
let RU = 0, RV = 0;

function grow(n: number): void {
  if (n <= AU.length) return;
  let m = AU.length;
  while (m < n) m *= 2;
  const f = (): Float64Array => new Float64Array(m);
  AU = f(); AV = f(); VU = f(); VV = f(); AR = f(); AS = f(); OUT_U = f(); OUT_V = f();
  BUCKET = new Int32Array(m); ORDER = new Int32Array(m);
}
function growLines(n: number): void {
  if (n <= LPU.length) return;
  const m = 2 * n, f = (): Float64Array => new Float64Array(m);
  LPU = f(); LPV = f(); LDU = f(); LDV = f(); PPU = f(); PPV = f(); PDU = f(); PDV = f();
}

/**
 * The velocity nearest `ou, ov` (or furthest along it, `dir`) on line `no`, within `radius` of no speed and on the
 * allowed side of the lines before it; false when there is none. Lines are (point, direction) in the four arrays.
 */
function program1(pu: Float64Array, pv: Float64Array, du: Float64Array, dv: Float64Array, no: number, radius: number, ou: number, ov: number, dir: boolean): boolean {
  const dot = pu[no] * du[no] + pv[no] * dv[no];
  const disc = dot * dot + radius * radius - (pu[no] * pu[no] + pv[no] * pv[no]);
  if (disc < 0) return false;
  const root = Math.sqrt(disc);
  let tl = -dot - root, tr = -dot + root;
  for (let i = 0; i < no; i++) {
    const den = du[no] * dv[i] - dv[no] * du[i];
    const num = du[i] * (pv[no] - pv[i]) - dv[i] * (pu[no] - pu[i]);
    if (Math.abs(den) <= EPS) {
      if (num < 0) return false;
      continue;
    }
    const t = num / den;
    if (den >= 0) { if (t < tr) tr = t; } else if (t > tl) tl = t;
    if (tl > tr) return false;
  }
  let t: number;
  if (dir) t = ou * du[no] + ov * dv[no] > 0 ? tr : tl;
  else {
    t = du[no] * (ou - pu[no]) + dv[no] * (ov - pv[no]);
    if (t < tl) t = tl; else if (t > tr) t = tr;
  }
  RU = pu[no] + t * du[no]; RV = pv[no] + t * dv[no];
  return true;
}

/** The velocity nearest `ou, ov` on the allowed side of the first `n` lines: the number of lines met, `n` when all were. */
function program2(pu: Float64Array, pv: Float64Array, du: Float64Array, dv: Float64Array, n: number, radius: number, ou: number, ov: number, dir: boolean): number {
  const len2 = ou * ou + ov * ov;
  if (dir) { RU = ou * radius; RV = ov * radius; }
  else if (len2 > radius * radius) { const l = Math.sqrt(len2); RU = (ou / l) * radius; RV = (ov / l) * radius; }
  else { RU = ou; RV = ov; }
  for (let i = 0; i < n; i++) {
    if (du[i] * (pv[i] - RV) - dv[i] * (pu[i] - RU) > 0) {
      const ku = RU, kv = RV;
      if (!program1(pu, pv, du, dv, i, radius, ou, ov, dir)) { RU = ku; RV = kv; return i; }
    }
  }
  return n;
}

/** When no velocity meets every line: the one that breaks the worst of them least, from line `begin` on. */
function program3(n: number, begin: number, radius: number): void {
  let distance = 0;
  for (let i = begin; i < n; i++) {
    if (LDU[i] * (LPV[i] - RV) - LDV[i] * (LPU[i] - RU) <= distance) continue;
    let m = 0;
    for (let j = 0; j < i; j++) {
      const det = LDU[i] * LDV[j] - LDV[i] * LDU[j];
      if (Math.abs(det) <= EPS) {
        // Parallel: the same way, nothing new; opposite, half way between.
        if (LDU[i] * LDU[j] + LDV[i] * LDV[j] > 0) continue;
        PPU[m] = 0.5 * (LPU[i] + LPU[j]); PPV[m] = 0.5 * (LPV[i] + LPV[j]);
      } else {
        const s = (LDU[j] * (LPV[i] - LPV[j]) - LDV[j] * (LPU[i] - LPU[j])) / det;
        PPU[m] = LPU[i] + s * LDU[i]; PPV[m] = LPV[i] + s * LDV[i];
      }
      const eu = LDU[j] - LDU[i], ev = LDV[j] - LDV[i], l = Math.sqrt(eu * eu + ev * ev);
      PDU[m] = eu / l; PDV[m] = ev / l;
      m++;
    }
    const ku = RU, kv = RV;
    if (program2(PPU, PPV, PDU, PDV, m, radius, -LDV[i], LDU[i], true) < m) { RU = ku; RV = kv; }
    distance = LDU[i] * (LPV[i] - RV) - LDV[i] * (LPU[i] - RU);
  }
}

/**
 * Walkers `ids` (the step's list) have their path's velocity in `vel`; `was` holds their velocity before steering,
 * two numbers each. Those with `avoid` get a velocity that keeps clear of the others.
 */
function avoidAll(w: World, ids: number[], of: (Comp | undefined)[][], was: Float64Array): void {
  const n = ids.length, hz = w.hz;
  grow(n);
  let reach = 0, any = false;
  for (let k = 0; k < n; k++) {
    const nv = of[0][k]!, p = of[1][k]!, b = of[3][k], v = nv.plane === 'xz' ? 2 : 1;
    AU[k] = middle(p, b, 0) / ONE; AV[k] = middle(p, b, v) / ONE;
    VU[k] = was[2 * k]; VV[k] = was[2 * k + 1];
    const r = (nv.avoid as number) / ONE;
    AR[k] = r > 0 ? r : Math.max((b?.w as number | undefined) ?? 0, (b?.[SIZE[v]] as number | undefined) ?? 0) / (2 * ONE);
    AS[k] = (nv.speed as number) / ONE;
    if (r > 0) any = true;
    const far = AS[k] * TAU + AR[k];
    if (far > reach) reach = far;
  }
  if (!any) return;
  // Into square buckets of twice the furthest any walker looks: a walker's neighbours are in its bucket or the eight round it.
  const size = 2 * reach || 1;
  for (let k = 0; k < n; k++) {
    const bu = Math.floor(AU[k] / size), bv = Math.floor(AV[k] / size);
    BUCKET[k] = key(bu, bv); ORDER[k] = k;
  }
  const order = ORDER.subarray(0, n).sort((a, c) => BUCKET[a] - BUCKET[c] || a - c);
  const firstOf = (bk: number): number => {
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (BUCKET[order[mid]] < bk) lo = mid + 1; else hi = mid; }
    return lo;
  };
  const dt = 1 / hz;
  for (let k = 0; k < n; k++) {
    const nv = of[0][k]!, vel = of[2][k]!, v = nv.plane === 'xz' ? 2 : 1;
    const pu = (vel.x as number) / ONE, pv = (vel[AXIS[v]] as number) / ONE;
    OUT_U[k] = pu; OUT_V[k] = pv;
    if (!((nv.avoid as number) > 0) || !of[3][k]) continue;
    // The nearest others, up to NEAREST, nearest first (ties to the lower place in the list).
    let near = 0;
    const bu = Math.floor(AU[k] / size), bv = Math.floor(AV[k] / size);
    for (let du = -1; du <= 1; du++) for (let dv = -1; dv <= 1; dv++) {
      const bk = key(bu + du, bv + dv);
      for (let i = firstOf(bk); i < n && BUCKET[order[i]] === bk; i++) {
        const o = order[i];
        if (o === k || !of[3][o] || (of[0][o]!.plane === 'xz') !== (v === 2)) continue;
        const ru = AU[o] - AU[k], rv = AV[o] - AV[k], d2 = ru * ru + rv * rv;
        const range = (AS[k] + AS[o]) * TAU + AR[k] + AR[o];
        if (d2 >= range * range) continue;
        let at = near < NEAREST ? near++ : NEAREST;
        if (at === NEAREST && (d2 > NEAR_D[NEAREST - 1] || (d2 === NEAR_D[NEAREST - 1] && o > NEAR[NEAREST - 1]))) continue;
        if (at === NEAREST) at = NEAREST - 1;
        while (at > 0 && (NEAR_D[at - 1] > d2 || (NEAR_D[at - 1] === d2 && NEAR[at - 1] > o))) { NEAR_D[at] = NEAR_D[at - 1]; NEAR[at] = NEAR[at - 1]; at--; }
        NEAR_D[at] = d2; NEAR[at] = o;
      }
    }
    growLines(near);
    for (let j = 0; j < near; j++) {
      const o = NEAR[j];
      const ru = AU[o] - AU[k], rv = AV[o] - AV[k];
      const vu = VU[k] - VU[o], vv = VV[k] - VV[o];
      const d2 = ru * ru + rv * rv, cr = AR[k] + AR[o], cr2 = cr * cr;
      let dirU: number, dirV: number, uu: number, uv: number;
      if (d2 > cr2) {
        // Not touching: the velocity obstacle is a cone cut off by a circle TAU seconds ahead.
        let wu = vu - ru / TAU, wv = vv - rv / TAU;
        // Head on, the cone is the same on both sides and the least change only slows the two down until they
        // stand face to face. Then each keeps to its right: w is turned a little that way, the same for both.
        const d = Math.sqrt(d2), cross = ru * wv - rv * wu, wl0 = Math.sqrt(wu * wu + wv * wv);
        if (Math.abs(cross) <= 0.01 * d * wl0) { wu += (rv / d) * 0.05 * wl0; wv -= (ru / d) * 0.05 * wl0; }
        const wl2 = wu * wu + wv * wv, dot1 = wu * ru + wv * rv;
        if (dot1 < 0 && dot1 * dot1 > cr2 * wl2) {
          const wl = Math.sqrt(wl2), xu = wu / wl, xv = wv / wl;
          dirU = xv; dirV = -xu;
          uu = (cr / TAU - wl) * xu; uv = (cr / TAU - wl) * xv;
        } else {
          const leg = Math.sqrt(d2 - cr2);
          if (ru * wv - rv * wu > 0) { dirU = (ru * leg - rv * cr) / d2; dirV = (ru * cr + rv * leg) / d2; }
          else { dirU = -(ru * leg + rv * cr) / d2; dirV = -(-ru * cr + rv * leg) / d2; }
          const dot2 = vu * dirU + vv * dirV;
          uu = dot2 * dirU - vu; uv = dot2 * dirV - vv;
        }
      } else {
        // Already touching: apart within one tick.
        const wu = vu - ru / dt, wv = vv - rv / dt, wl = Math.sqrt(wu * wu + wv * wv) || 1, xu = wu / wl, xv = wv / wl;
        dirU = xv; dirV = -xu;
        uu = (cr / dt - wl) * xu; uv = (cr / dt - wl) * xv;
      }
      // Each gives way by half; one whose other does not avoid gives way by all of it.
      const share = (of[0][o]!.avoid as number) > 0 ? 0.5 : 1;
      LPU[j] = VU[k] + share * uu; LPV[j] = VV[k] + share * uv; LDU[j] = dirU; LDV[j] = dirV;
    }
    const met = program2(LPU, LPV, LDU, LDV, near, AS[k], pu, pv, false);
    if (met < near) program3(near, met, AS[k]);
    OUT_U[k] = RU; OUT_V[k] = RV;
  }
  for (let k = 0; k < n; k++) {
    const nv = of[0][k]!, vel = of[2][k]!;
    if (!((nv.avoid as number) > 0) || !of[3][k]) continue;
    const most = nv.speed as number, ax = AXIS[nv.plane === 'xz' ? 2 : 1];
    vel.x = Math.max(-most, Math.min(most, Math.round(OUT_U[k] * ONE))) | 0;
    vel[ax] = Math.max(-most, Math.min(most, Math.round(OUT_V[k] * ONE))) | 0;
  }
}

// Side view: a walker that is a body under gravity on plane xy walks, falls and jumps (`jump`, the speed it
// leaves the ground at). Its way is planned over the cells it can stand in: the mover's box with its feet on the
// floor of the cell, its middle over the cell's, clear, and something solid under it. From each, an edge to the
// cell beside it on the same floor, and the arcs it can fly: a jump at a ninth of speeds from full left to full
// right, and a fall off the edge where there is no floor beside it. An arc is flown tick by tick as the engine
// moves a body (gravity into the speed, then the speed into the place), its box swept from place to place; it
// lands in a cell it can stand in, and is no edge if it hits a wall or a ceiling first. Costs are ticks. What a
// cell leads to is the same for every mover of one kind on one still ground, so it is kept with the ground.
// Doubles with + - * / only, rounded to fixed-point where a box is asked about.

/** What one kind of side walker found on one still ground: for each cell (by `key`), its edges, or null where it cannot stand. */
class Side {
  edges = new Map<number, Int32Array | null>();
}
/** An edge, five numbers: to (u, v), cost in ticks, kind (0 walk, 1 jump, 2 fall), and the speed along x it flies at. */
const EDGE = 5;
/** Speeds tried in the air, as quarters of full speed. */
const QUARTERS = [0, 1, -1, 2, -2, 3, -3, 4, -4];

interface SideGround { g: Ground; cell: number; speed: number; jump: number; gy: number; hz: number }

/** Where the box of a mover standing in cell (cu, cv) is: its corner on x and y. */
const standX = (s: SideGround, cu: number): number => centreOf(cu, s.cell) - (s.g.size[0] >> 1);
const standY = (s: SideGround, cv: number): number => (cv + 1) * s.cell - s.g.size[1];

/** Is the mover's box clear with its corner at (x, y), and swept from (x0, y0)? Corners in fixed-point. */
function sweptClear(s: SideGround, x0: number, y0: number, x: number, y: number): boolean {
  const g = s.g;
  LO[0] = Math.min(x0, x); HI[0] = Math.max(x0, x) + g.size[0];
  LO[1] = Math.min(y0, y); HI[1] = Math.max(y0, y) + g.size[1];
  LO[2] = g.third; HI[2] = g.third + g.size[2];
  return blockers(g.w, g.id, g.index, g.maps, LO, HI).length === 0;
}

function stands(s: SideGround, cu: number, cv: number): boolean {
  const x = standX(s, cu), y = standY(s, cv);
  if (!sweptClear(s, x, y, x, y)) return false;
  LO[0] = x; HI[0] = x + s.g.size[0];
  LO[1] = y + s.g.size[1]; HI[1] = LO[1] + 1;
  LO[2] = s.g.third; HI[2] = s.g.third + s.g.size[2];
  return blockers(s.g.w, s.g.id, s.g.index, s.g.maps, LO, HI).length > 0;
}

/**
 * Fly an arc: the box's corner from (x, y) at speed (vx, vy), until it lands in a cell it can stand in. That cell
 * and the ticks taken, written into `out`; false when it hits something first or falls for more than four seconds.
 */
function fly(s: SideGround, x: number, y: number, vx: number, vy: number, out: number[]): boolean {
  const h = s.g.size[1];
  let px = x, py = y;
  for (let t = 1; t <= 4 * s.hz; t++) {
    vy += s.gy / s.hz;
    const nx = px + vx / s.hz, ny = py + vy / s.hz;
    // Rows whose floor the feet go past, going down: the first it can stand in is where it lands.
    if (vy > 0) {
      const cu = cellOf(Math.round(nx + (s.g.size[0] >> 1)), s.cell);
      for (let cv = cellOf(Math.round(py + h), s.cell); (cv + 1) * s.cell <= Math.round(ny + h); cv++) {
        const land = (cv + 1) * s.cell - h;
        if (land < Math.round(py) - 1) continue;
        // Down to that floor, then along the rest of the way at its height.
        const lx = Math.round(px + (nx - px) * ((land - py) / (ny - py || 1)));
        if (!sweptClear(s, Math.round(px), Math.round(py), lx, land)) return false;
        if (stands(s, cu, cv)) { out[0] = cu; out[1] = cv; out[2] = t; return true; }
      }
    }
    if (!sweptClear(s, Math.round(px), Math.round(py), Math.round(nx), Math.round(ny))) return false;
    px = nx; py = ny;
  }
  return false;
}

/** The edges out of cell (cu, cv), or null where the mover cannot stand. */
function edgesOf(s: SideGround, side: Side, cu: number, cv: number): Int32Array | null {
  const k = key(cu, cv);
  const had = side.edges.get(k);
  if (had !== undefined) return had;
  if (!stands(s, cu, cv)) { side.edges.set(k, null); return null; }
  const out: number[] = [], to = [0, 0, 0];
  // The cheapest way to each cell: walking beside, else the arc of fewest ticks (the first tried of those).
  const add = (u: number, v: number, cost: number, kind: number, vx: number): void => {
    for (let i = 0; i < out.length; i += EDGE) if (out[i] === u && out[i + 1] === v) {
      if (cost < out[i + 2]) { out[i + 2] = cost; out[i + 3] = kind; out[i + 4] = vx; }
      return;
    }
    out.push(u, v, cost, kind, vx);
  };
  const walk = Math.ceil((s.cell * s.hz) / s.speed), x = standX(s, cu), y = standY(s, cv);
  for (const d of [1, -1]) {
    if (sweptClear(s, x, y, standX(s, cu + d), y)) {
      if (stands(s, cu + d, cv)) add(cu + d, cv, walk, 0, 0);
      else {
        // Off the edge: it walks on at a quarter, half, three quarters or all of its speed, and falls once its box
        // has left this cell.
        const off = d > 0 ? (cu + 1) * s.cell : cu * s.cell - s.g.size[0];
        for (let q = 1; q <= 4; q++) {
          const vx = (d * q * s.speed) / 4, lead = Math.ceil((Math.abs(off - x) * s.hz) / Math.abs(vx));
          if (fly(s, off, y, vx, 0, to)) add(to[0], to[1], lead + to[2], 2, Math.round(vx));
        }
      }
    }
  }
  if (s.jump > 0) for (const q of QUARTERS) {
    const vx = (q * s.speed) / 4;
    // A jump costs a little more than the ticks it takes: where walking is about as quick, it walks.
    if (fly(s, x, y, vx, -s.jump, to) && (to[0] !== cu || to[1] !== cv)) add(to[0], to[1], to[2] + (s.hz >> 2), 1, Math.round(vx));
  }
  const edges = Int32Array.from(out);
  side.edges.set(k, edges);
  return edges;
}

// The search over the cells a side walker stands in: Dijkstra, costs in ticks, ties to the cell found first.
let S_U = new Int32Array(256), S_V = new Int32Array(256), S_COST = new Int32Array(256), S_FIRST = new Int32Array(256), S_HEAP = new Int32Array(256);
const S_BEST = new Cells();

/** The first edge (its place in the edges of the start) on the cheapest way to (tu, tv), or to the cell nearest it found; -1 for none. */
function sideStep(s: SideGround, side: Side, from: number[], to: number[]): { edges: Int32Array; at: number } | null {
  const start = edgesOf(s, side, from[0], from[1]);
  if (!start) return null;
  let nodes = 0, heap = 0, looked = 0;
  S_BEST.clear();
  const less = (a: number, b: number): boolean => S_COST[a] < S_COST[b] || (S_COST[a] === S_COST[b] && a < b);
  const add = (u: number, v: number, cost: number, first: number): void => {
    if (nodes >= S_U.length) {
      const more = (a: Int32Array): Int32Array => { const b = new Int32Array(2 * a.length); b.set(a); return b; };
      S_U = more(S_U); S_V = more(S_V); S_COST = more(S_COST); S_FIRST = more(S_FIRST); S_HEAP = more(S_HEAP);
    }
    const e = nodes++;
    S_U[e] = u; S_V[e] = v; S_COST[e] = cost; S_FIRST[e] = first;
    let i = heap++;
    while (i > 0) { const up = (i - 1) >> 1; if (!less(e, S_HEAP[up])) break; S_HEAP[i] = S_HEAP[up]; i = up; }
    S_HEAP[i] = e;
  };
  const pop = (): number => {
    const top = S_HEAP[0], last = S_HEAP[--heap];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= heap) break;
      if (c + 1 < heap && less(S_HEAP[c + 1], S_HEAP[c])) c++;
      if (!less(S_HEAP[c], last)) break;
      S_HEAP[i] = S_HEAP[c]; i = c;
    }
    S_HEAP[i] = last;
    return top;
  };
  const far = (u: number, v: number): number => Math.abs(u - to[0]) + Math.abs(v - to[1]);
  add(from[0], from[1], 0, -1);
  let closest = 0, near = far(from[0], from[1]);
  while (heap && looked < LIMIT) {
    const at = pop(), u = S_U[at], v = S_V[at];
    S_BEST.reserve(1);
    const s0 = S_BEST.find(key(u, v), UNSEEN);
    if (S_BEST.data[s0 + 2] === DONE) continue;
    S_BEST.data[s0 + 2] = DONE;
    looked++;
    const d = far(u, v);
    if (d < near) { near = d; closest = at; }
    if (d === 0) break;
    const edges = edgesOf(s, side, u, v);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i += EDGE) {
      S_BEST.reserve(1);
      const s1 = S_BEST.find(key(edges[i], edges[i + 1]), UNSEEN), cost = S_COST[at] + edges[i + 2];
      if (S_BEST.data[s1 + 2] === DONE || cost >= S_BEST.data[s1 + 2]) continue;
      S_BEST.data[s1 + 2] = cost;
      add(edges[i], edges[i + 1], cost, at === 0 ? i : S_FIRST[at]);
    }
  }
  return { edges: start, at: S_FIRST[closest] };
}

/** One tick of a side walker: `cu` the middle of its box on x, `feet` the bottom of it. */
function sideWalk(w: World, id: number, n: Comp, vel: Comp, g: Ground, cu: number, feet: number, gu: number, gfeet: number, grounded: boolean, ground: Still): void {
  const cell = n.cell as number, speed = n.speed as number;
  if (!grounded) {
    // In the air: on the way to where it lands, at the speed it planned, until it is over the middle of that cell.
    if (n.on === 2) {
      n.ny = 0;
      const left = (n.nx as number) - cu, air = n.air as number;
      // Straight up: it keeps over the middle. Across: at its speed, and none once past the middle.
      if (!air) vel.x = Math.max(-speed >> 2, Math.min(speed >> 2, left * w.hz)) | 0;
      else vel.x = !left || (left > 0) !== (air > 0) ? 0 : (air > 0 ? 1 : -1) * Math.min(Math.abs(air), Math.abs(left) * w.hz);
    } else vel.x = 0;
    return;
  }
  if (n.on === 2 && !n.ny) n.on = 0;
  // At the middle of the next cell, or stopped short of it: it looks again.
  if (n.on === 1 && (cu === n.nx || !vel.x)) n.on = 0;
  if (n.on === 2) {
    // Walking off an edge at the speed it will fall at.
    vel.x = n.air as number;
    return;
  }
  const s: SideGround = { g, cell, speed, jump: n.jump as number, gy: w.gy, hz: w.hz };
  const kind = `side ${g.size.join(' ')} ${g.third} ${cell} ${speed} ${n.jump} ${w.gy} ${w.hz}`/*pass*/ + passKey(w, id)/*/pass*/;
  let side = ground.more.get(kind) as Side | undefined;
  if (!side || side.edges.size > 1 << 20) {
    if (ground.more.size >= 64) ground.more.clear();
    ground.more.set(kind, (side = new Side()));
  }
  const from = [cellOf(cu, cell), cellOf(feet - 1, cell)], to = [cellOf(gu, cell), cellOf(gfeet - 1, cell)];
  const found = sideStep(s, side, from, to);
  if (from[0] === to[0] && from[1] === to[1]) {
    // The last stretch: along the floor to it.
    vel.x = Math.max(-speed, Math.min(speed, (gu - cu) * w.hz)) | 0;
    return;
  }
  if (!found) { vel.x = 0; return; }
  // As near as it can get: it waits in the middle of the cell.
  if (found.at < 0) { vel.x = Math.max(-speed, Math.min(speed, (centreOf(from[0], cell) - cu) * w.hz)) | 0; return; }
  const e = found.edges, i = found.at, mid = centreOf(from[0], cell);
  if (e[i + 3] === 0) { n.on = 1; n.nx = centreOf(e[i], cell); }
  else if (e[i + 3] === 2) { n.on = 2; n.nx = centreOf(e[i], cell); n.ny = 1; n.air = e[i + 4]; vel.x = e[i + 4]; return; }
  else if (cu !== mid) { n.on = 1; n.nx = mid; }
  else {
    // Off the ground from the middle of its cell, as the arc was flown.
    n.on = 2; n.nx = centreOf(e[i], cell); n.ny = 0; n.air = e[i + 4];
    vel.x = e[i + 4]; vel.y = -(n.jump as number);
    return;
  }
  vel.x = Math.max(-speed, Math.min(speed, ((n.nx as number) - cu) * w.hz)) | 0;
}

// Navigation mesh (`mesh=1`): the ground a walker can stand on is baked from the still level, column by column
// of cells, and the way over it is cut straight. On a 3D floor under gravity (plane xz, a body) a column may hold
// several floors, one above another: the tops of what is solid there (of a slope, where its outline is under the
// box's footprint) with room for the walker's height over them. A floor joins the floor of the cell beside it,
// and across a corner when both cells round the corner join it too, when the two are no further apart in height
// than the body's `step` (as the engine climbs) and the box clears the way between at the higher of the two. Seen
// from above, and on a floor without gravity, each column has the one floor at the walker's height that the grid
// has. The way is found by A* over these floors (costs 10 a cell, 14 across a corner); then the walker heads for
// the furthest floor on it, up to 16 cells on, that it can walk to in a straight line: the floors under that line,
// looked at every half cell, follow one another within `step`, and its box clears each part of the line. It looks
// again on getting there, and every ten ticks.

/** The floors of a column, as the corner of the walker's box on the third axis, top first, and what each stands on (-1: no one thing). */
interface Floors { at: Int32Array; on: Int32Array }
/** What one kind of mesh walker found on one still ground: the floors of each column, and the height the level spans. */
class Mesh {
  cols = new Map<number, Floors>();
  top = 0; bottom = 0; spanned = false;
}
interface MeshGround { g: Ground; cell: number; climb: number; tall: boolean; mesh: Mesh | undefined; shaped: boolean; costs: Cost[]; links: Link[]; least: number }
/** A `navcost` box: its corner and far corner, and how many times a cell in it counts (in fixed-point). */
interface Cost { lo: number[]; hi: number[]; k: number }
/**
 * A `navlink` one way: the link entity's name (with '-' before it for the way back), the cells of its two ends,
 * the walker's corner on the third axis at each end (its box's bottom on the end's), and the event.
 */
interface Link { name: string; su: number; sv: number; st: number; eu: number; ev: number; et: number }

const NO_FLOORS: Floors = { at: new Int32Array(0), on: new Int32Array(0) };
const M_LO = [0, 0, 0], M_HI = [0, 0, 0], M_CUR = [0, 0, 0];

/** How far the level reaches on y: what a column of floors is looked for in. */
function span(m: MeshGround, mesh: Mesh): void {
  if (mesh.spanned) return;
  let top = Infinity, bottom = -Infinity;
  for (const r of m.g.index.box) { if (r[1] < top) top = r[1]; if (r[1] + r[4] > bottom) bottom = r[1] + r[4]; }
  for (const map of m.g.maps) {
    const t = m.g.w.get(map, 'tiles')!, mp = m.g.w.get(map, 'pos')!;
    const lo = mp.y as number, hi = t.plane === 'xz' ? lo + (t.depth as number) : lo + tileRows(t).length * (t.size as number);
    if (lo < top) top = lo; if (hi > bottom) bottom = hi;
  }
  mesh.top = top === Infinity ? 0 : top - m.g.size[1] - 1; mesh.bottom = bottom === -Infinity ? 0 : bottom + 1;
  mesh.spanned = true;
}

/** Is the box clear with its corner at `t0` on the third axis, swept from centre (au, av) to (bu, bv), but for `skip` and `skip2`? */
function clearAt(m: MeshGround, au: number, av: number, bu: number, bv: number, t0: number, skip: number, skip2: number): boolean {
  const g = m.g, hu = g.size[g.u] >> 1, hv = g.size[g.v] >> 1;
  M_LO[g.u] = Math.min(au, bu) - hu; M_HI[g.u] = Math.max(au, bu) - hu + g.size[g.u];
  M_LO[g.v] = Math.min(av, bv) - hv; M_HI[g.v] = Math.max(av, bv) - hv + g.size[g.v];
  M_LO[g.t] = t0; M_HI[g.t] = t0 + g.size[g.t];
  const hits = blockers(g.w, g.id, g.index, g.maps, M_LO, M_HI);
  let shapes: number[][] | undefined;
  for (let i = 0; i < hits.length; i++) {
    const r = hits[i], o = r[6];
    if (o >= 0 && (o === skip || o === skip2)) continue;
    // An outline (a slope) is in the way only where the box meets it, not its box: asked after the rest.
    if (m.shaped && o >= 0 && m.tall && (g.w.has(o, 'poly') || g.w.has(o, 'round'))) { (shapes ??= []).push(r.slice()); continue; }
    return false;
  }
  if (shapes) {
    const lo = M_LO.slice(), size = [M_HI[0] - M_LO[0], M_HI[1] - M_LO[1], M_HI[2] - M_LO[2]];
    for (const r of shapes) if (meets(g, r, lo, size)) return false;
  }
  return true;
}

/**
 * Does a box (corner `lo`, `size`) meet the outline whose box is `r`, as a mover would? It does when one coming
 * down from above that box and one coming up from under it are both stopped before they get there.
 */
function meets(g: Ground, r: number[], lo: number[], size: number[]): boolean {
  const was = now.w, t0 = lo[1];
  // (The outline reads the world it is in from where the step puts it; this is before the step moves anything.)
  now.w = g.w;
  M_CUR[0] = lo[0]; M_CUR[1] = r[1] - size[1] - 1; M_CUR[2] = lo[2];
  const down = outline.stop!(g.id, t0, 1, M_CUR, size, 1, r as never);
  M_CUR[0] = lo[0]; M_CUR[1] = r[1] + r[4] + 1; M_CUR[2] = lo[2];
  const up = down < t0 ? outline.stop!(g.id, t0, -1, M_CUR, size, 1, r as never) : t0;
  now.w = was;
  return down < t0 && up > t0;
}

/** The floors under a footprint centred on (cu, cv), anywhere: written into `at` and `on`, top first; how many. */
function floorsUnder(m: MeshGround, cu: number, cv: number, at: number[], on: number[], wide = false): number {
  const g = m.g;
  if (!m.tall) {
    // One floor: the walker's own height, where the grid would let it stand.
    if (!free(g, cu, cv)) return 0;
    at[0] = g.third; on[0] = -1;
    return 1;
  }
  const mesh = m.mesh ?? new Mesh();
  span(m, mesh);
  // A box holds it up where it is under the middle half of its footprint: a floor its box only just overlaps is
  // one it slips off on the way. A slope holds it up wherever it meets the box, as it meets one coming down.
  // (`wide`: anything under it, for where the walker stands now.)
  const h = g.size[1], qu = g.size[0] >> (wide ? 1 : 2), qv = g.size[2] >> (wide ? 1 : 2);
  M_LO[0] = cu - (g.size[0] >> 1); M_HI[0] = M_LO[0] + g.size[0]; M_LO[2] = cv - (g.size[2] >> 1); M_HI[2] = M_LO[2] + g.size[2];
  M_LO[1] = mesh.top; M_HI[1] = mesh.bottom;
  // (The list `blockers` gives is its own, written over by the next call: what is needed of it is taken first.)
  const hits = blockers(g.w, g.id, g.index, g.maps, M_LO, M_HI), tops: number[] = [], ids: number[] = [];
  for (let i = 0; i < hits.length; i++) {
    const r = hits[i], shape = m.shaped && r[6] >= 0 && (g.w.has(r[6], 'poly') || g.w.has(r[6], 'round'));
    if (!shape && !(r[0] < cu + qu + 1 && r[0] + r[3] > cu - qu && r[2] < cv + qv + 1 && r[2] + r[5] > cv - qv)) continue;
    let t0 = r[1] - h;
    if (shape) {
      // An outline: where the box, dropped onto it from just above its box, comes to rest.
      M_CUR[0] = cu - (g.size[0] >> 1); M_CUR[1] = r[1] - h - 1; M_CUR[2] = cv - (g.size[2] >> 1);
      const far = r[1] + r[4], was = now.w;
      // (It reads the world it is in from where the step put it; this is before the step moves anything.)
      now.w = g.w;
      t0 = outline.stop!(g.id, far, 1, M_CUR, g.size, 1, r);
      now.w = was;
      if (t0 >= far) continue;
    }
    tops.push(t0); ids.push(r[6]);
  }
  let n = 0;
  for (const k of tops.map((_, i) => i).sort((a, b) => tops[a] - tops[b] || ids[a] - ids[b])) {
    if (n >= 8 || (n && at[n - 1] === tops[k])) continue;
    if (!clearAt(m, cu, cv, cu, cv, tops[k], ids[k], ids[k])) continue;
    at[n] = tops[k]; on[n] = ids[k]; n++;
  }
  return n;
}

const F_AT: number[] = [], F_ON: number[] = [];
/** The floors of the column of cell (cu, cv), kept. */
function floorsOf(m: MeshGround, cu: number, cv: number): Floors {
  const k = key(cu, cv), had = m.mesh?.cols.get(k);
  if (had) return had;
  const n = floorsUnder(m, centreOf(cu, m.cell), centreOf(cv, m.cell), F_AT, F_ON);
  const f = n ? { at: Int32Array.from(F_AT.slice(0, n)), on: Int32Array.from(F_ON.slice(0, n)) } : NO_FLOORS;
  m.mesh?.cols.set(k, f);
  return f;
}

/** How many times the cell (cu, cv) counts for a walker at `t0` (fixed-point): the most of the `navcost` boxes its middle is in, else once. */
function costOf(m: MeshGround, cu: number, cv: number, t0: number): number {
  let k = -1;
  const g = m.g, mu = centreOf(cu, m.cell), mv = centreOf(cv, m.cell);
  for (const c of m.costs) {
    if (mu < c.lo[g.u] || mu >= c.hi[g.u] || mv < c.lo[g.v] || mv >= c.hi[g.v] || t0 >= c.hi[g.t] || t0 + g.size[g.t] <= c.lo[g.t]) continue;
    if (c.k > k) k = c.k;
  }
  return k < 0 ? ONE : k;
}

/** The floor of a column within `climb` of height `t0`, nearest it (the higher of two as near); -1 for none. */
function floorNear(f: Floors, t0: number, climb: number): number {
  let best = -1;
  for (let i = 0; i < f.at.length; i++) if (Math.abs(f.at[i] - t0) <= climb && (best < 0 || Math.abs(f.at[i] - t0) < Math.abs(f.at[best] - t0))) best = i;
  return best;
}

/** Can the walker go in a straight line from (au, av), standing at `t0` on what `on` is, to (bu, bv)? Where it ends: the height, or NaN. */
function straight(m: MeshGround, au: number, av: number, t0: number, on: number, bu: number, bv: number): number {
  const du = bu - au, dv = bv - av, len = Math.max(Math.abs(du), Math.abs(dv));
  // Every quarter cell: up a slope of 1 in 1 that is a quarter cell's rise at a time.
  const steps = Math.max(1, Math.ceil((4 * len) / m.cell));
  let pu = au, pv = av, pt = t0, pon = on;
  for (let s = 1; s <= steps; s++) {
    const qu = au + Math.round((du * s) / steps), qv = av + Math.round((dv * s) / steps);
    const n = floorsUnder(m, qu, qv, F_AT, F_ON);
    let best = -1;
    for (let i = 0; i < n; i++) if (Math.abs(F_AT[i] - pt) <= m.climb && (best < 0 || Math.abs(F_AT[i] - pt) < Math.abs(F_AT[best] - pt))) best = i;
    if (best < 0) return NaN;
    const qt = F_AT[best], qon = F_ON[best];
    if (!clearAt(m, pu, pv, qu, qv, Math.min(pt, qt), pon, qon)) return NaN;
    // A line does not cut across ground that counts more than once: the way went round it, or through it a cell at a time.
    for (const c of m.costs) if ((c.k > ONE || c.k <= 0) && qu >= c.lo[m.g.u] && qu < c.hi[m.g.u] && qv >= c.lo[m.g.v] && qv < c.hi[m.g.v] && qt < c.hi[m.g.t] && qt + m.g.size[m.g.t] > c.lo[m.g.t]) return NaN;
    pu = qu; pv = qv; pt = qt; pon = qon;
  }
  return pt;
}

// The search: nodes are floors, found in order; for each its cell, which floor of it, cost, estimate and the node before.
let M_U = new Int32Array(256), M_V = new Int32Array(256), M_F = new Int32Array(256), M_COST = new Int32Array(256), M_EST = new Int32Array(256), M_BACK = new Int32Array(256), M_HEAP = new Int32Array(256), M_LINK = new Int32Array(256);
const M_SEEN = new Map<number, number>();

/**
 * The way from floor `f0` of cell `from` to the floor of cell `to` nearest `t1`, or to the floor nearest it that can be
 * reached: four numbers a node, start first: its cell, which floor, and the link taken to it (-1 for none).
 */
function meshWay(m: MeshGround, from: number[], f0: number, to: number[], t1: number): number[] {
  const tf = floorsOf(m, to[0], to[1]), goal = tf.at.length ? floorNear(tf, t1, Infinity) : -1;
  // The estimate left, at the least any cell counts, so that it is never more than the cost (a link may still beat it).
  const least = m.least;
  const left = (u: number, v: number): number => {
    const du = Math.abs(u - to[0]), dv = Math.abs(v - to[1]);
    const h = du > dv ? 10 * du + 4 * dv : 10 * dv + 4 * du;
    return least >= ONE ? h : Math.floor((h * least) / ONE);
  };
  const less = (a: number, b: number): boolean => M_EST[a] < M_EST[b] || (M_EST[a] === M_EST[b] && a < b);
  let nodes = 0, heap = 0;
  M_SEEN.clear();
  const add = (u: number, v: number, f: number, cost: number, back: number, link = -1): void => {
    const k = key(u, v) * 8 + f, was = M_SEEN.get(k);
    if (was !== undefined && (was <= cost || was === -1)) return;
    M_SEEN.set(k, cost);
    if (nodes >= M_U.length) {
      const more = (a: Int32Array): Int32Array => { const b = new Int32Array(2 * a.length); b.set(a); return b; };
      M_U = more(M_U); M_V = more(M_V); M_F = more(M_F); M_COST = more(M_COST); M_EST = more(M_EST); M_BACK = more(M_BACK); M_HEAP = more(M_HEAP); M_LINK = more(M_LINK);
    }
    const e = nodes++;
    M_U[e] = u; M_V[e] = v; M_F[e] = f; M_COST[e] = cost; M_EST[e] = cost + left(u, v); M_BACK[e] = back; M_LINK[e] = link;
    let i = heap++;
    while (i > 0) { const up = (i - 1) >> 1; if (!less(e, M_HEAP[up])) break; M_HEAP[i] = M_HEAP[up]; i = up; }
    M_HEAP[i] = e;
  };
  const pop = (): number => {
    const top = M_HEAP[0], last = M_HEAP[--heap];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= heap) break;
      if (c + 1 < heap && less(M_HEAP[c + 1], M_HEAP[c])) c++;
      if (!less(M_HEAP[c], last)) break;
      M_HEAP[i] = M_HEAP[c]; i = c;
    }
    M_HEAP[i] = last;
    return top;
  };
  add(from[0], from[1], f0, 0, -1);
  let closest = 0, near = left(from[0], from[1]), looked = 0;
  while (heap && looked < LIMIT) {
    const at = pop(), u = M_U[at], v = M_V[at], fi = M_F[at];
    if (M_SEEN.get(key(u, v) * 8 + fi) !== M_COST[at]) continue;
    M_SEEN.set(key(u, v) * 8 + fi, -1);
    looked++;
    const h = left(u, v);
    if (h < near) { near = h; closest = at; }
    if (h === 0 && (goal < 0 || fi === goal)) { closest = at; break; }
    const here = floorsOf(m, u, v), t0 = here.at[fi], on = here.on[fi];
    for (let i = 0; i < 8; i++) {
      const nu = u + DU[i], nv = v + DV[i], there = floorsOf(m, nu, nv);
      let nf = floorNear(there, t0, m.climb);
      // Further up or down than a step from middle to middle: joined where it is a slope, walked a quarter cell at a time.
      if (nf < 0 && m.tall && i < 4) {
        const end = straight(m, centreOf(u, m.cell), centreOf(v, m.cell), t0, on, centreOf(nu, m.cell), centreOf(nv, m.cell));
        if (!Number.isNaN(end)) nf = floorNear(there, end, 0);
      }
      if (nf < 0) continue;
      const k = key(nu, nv) * 8 + nf;
      if (M_SEEN.get(k) === -1) continue;
      // Across a corner only where both cells beside it are floors at that height too.
      if (i >= 4 && (floorNear(floorsOf(m, nu, v), t0, m.climb) < 0 || floorNear(floorsOf(m, u, nv), t0, m.climb) < 0)) continue;
      const nt = there.at[nf];
      if (!clearAt(m, centreOf(u, m.cell), centreOf(v, m.cell), centreOf(nu, m.cell), centreOf(nv, m.cell), Math.min(t0, nt), on, there.on[nf])) continue;
      const times = m.costs.length ? costOf(m, nu, nv, nt) : ONE;
      if (times <= 0) continue;
      add(nu, nv, nf, M_COST[at] + (times === ONE ? (i < 4 ? 10 : 14) : Math.round(((i < 4 ? 10 : 14) * times) / ONE)), at);
    }
    // A link from here: to its other end, as one step.
    for (let l = 0; l < m.links.length; l++) {
      const ln = m.links[l];
      if (ln.su !== u || ln.sv !== v || Math.abs(ln.st - t0) > Math.max(m.climb, 1)) continue;
      const there = floorsOf(m, ln.eu, ln.ev), nf = floorNear(there, ln.et, Math.max(m.climb, m.cell));
      if (nf >= 0) add(ln.eu, ln.ev, nf, M_COST[at] + 10, at, l);
    }
  }
  const way: number[] = [];
  for (let e = closest; e >= 0; e = M_BACK[e]) way.push(M_U[e], M_V[e], M_F[e], M_LINK[e]);
  const out: number[] = [];
  for (let i = way.length - 4; i >= 0; i -= 4) out.push(way[i], way[i + 1], way[i + 2], way[i + 3]);
  return out;
}

/** Where a mesh walker heads next (the centre of a cell on the way, or the target itself on its last stretch), or null for nowhere. */
function meshNext(w: World, id: number, n: Comp, g: Ground, ground: Still | undefined, cu: number, cv: number, gu: number, gv: number, t1: number): number[] | null {
  const cell = n.cell as number, tall = g.t === 1 && g.fall !== 0;
  const climb = tall ? ((w.get(id, 'body')?.step as number | undefined) ?? 0) : 0;
  let mesh: Mesh | undefined;
  if (ground) {
    const kind = `mesh ${g.size.join(' ')} ${tall ? 'tall' : g.third} ${g.fall} ${cell} ${g.v} ${climb}`/*pass*/ + passKey(w, id)/*/pass*/;
    mesh = ground.more.get(kind) as Mesh | undefined;
    if (!mesh || mesh.cols.size > 1 << 20) {
      if (ground.more.size >= 64) ground.more.clear();
      ground.more.set(kind, (mesh = new Mesh()));
    }
  }
  const shaped = !!outline.stop && !!(w.comps.get('round')?.size || w.comps.get('poly')?.size);
  const m: MeshGround = { g, cell, climb, tall, mesh, shaped, costs: costsOf(w), links: linksOf(w, g, cell), least: ONE };
  for (const c of m.costs) if (c.k > 0 && c.k < m.least) m.least = c.k;
  const from = [cellOf(cu, cell), cellOf(cv, cell)], to = [cellOf(gu, cell), cellOf(gv, cell)];
  // Where it stands: the floor under its own footprint nearest its height. The way starts from the floor of its
  // cell joined to that, else from that of a cell beside it that it can walk straight to (the middle of its own
  // cell may be off the edge of the stair it is on).
  const fa: number[] = [], fo: number[] = [], na = floorsUnder(m, cu, cv, fa, fo, true);
  let a0 = -1;
  for (let i = 0; i < na; i++) if (a0 < 0 || Math.abs(fa[i] - g.third) < Math.abs(fa[a0] - g.third)) a0 = i;
  if (a0 < 0) return null;
  const t0 = fa[a0], on = fo[a0];
  let f0 = -1;
  for (let d = -1; d < 8 && f0 < 0; d++) {
    const su = from[0] + (d < 0 ? 0 : DU[d]), sv = from[1] + (d < 0 ? 0 : DV[d]), nf = floorNear(floorsOf(m, su, sv), t0, climb);
    if (nf >= 0 && (d < 0 || !Number.isNaN(straight(m, cu, cv, t0, on, centreOf(su, cell), centreOf(sv, cell))))) { from[0] = su; from[1] = sv; f0 = nf; }
  }
  if (f0 < 0) return null;
  const way = meshWay(m, from, f0, to, t1);
  let last = way.length / 4 - 1;
  const home = [centreOf(from[0], cell), centreOf(from[1], cell)];
  n.link = '';
  // A link on the way: it goes as far as the link's near end, into the link's box, and is put at the far end there.
  for (let j = 1; j <= last; j++) if (way[4 * j + 3] >= 0) {
    const ln = m.links[way[4 * j + 3]];
    if (j === 1) { n.link = ln.name; return linkMiddle(w, ln.name, g); }
    last = j - 1;
    break;
  }
  const reached = way[4 * last] === to[0] && way[4 * last + 1] === to[1];
  // The target itself, where the way ends at it and it is in a straight line; else the furthest of the next 16
  // on the way that is; else the first (it was joined to where the way starts), or that start.
  if (reached && !Number.isNaN(straight(m, cu, cv, t0, on, gu, gv))) return [gu, gv];
  for (let j = Math.min(last, 16); j >= 1; j--) {
    const fu = centreOf(way[4 * j], cell), fv = centreOf(way[4 * j + 1], cell);
    if (j === 1 || !Number.isNaN(straight(m, cu, cv, t0, on, fu, fv))) return [fu, fv];
  }
  return cu === home[0] && cv === home[1] ? null : home;
}

/** The `navcost` boxes of the world, as they stand this tick. */
function costsOf(w: World): Cost[] {
  const out: Cost[] = [];
  for (const id of w.query('navcost', 'pos', 'box')) {
    const t = boxOf(w, id, [0, 0, 0, 0, 0, 0, 0]);
    out.push({ lo: [t[0], t[1], t[2]], hi: [t[0] + t[3], t[1] + t[4], t[2] + t[5]], k: w.get(id, 'navcost')!.k as number });
  }
  return out;
}

/** The middle of an entity's box along the floor, for a walker on ground `g`. */
function middleOf(w: World, id: number, g: Ground): number[] {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box');
  return [middle(p, b, g.u), middle(p, b, g.v)];
}
/** The walker's corner on the third axis standing on the bottom of an entity's box (on the floor there), or its own height seen from above. */
function standOn(w: World, id: number, g: Ground): number {
  if (!(g.t === 1 && g.fall)) return g.third;
  const p = w.get(id, 'pos')!, b = w.get(id, 'box');
  return (p.y as number) + ((b?.h as number | undefined) ?? 0) - g.size[1];
}

/** The links of the world, each way it goes, as they stand this tick. */
function linksOf(w: World, g: Ground, cell: number): Link[] {
  const out: Link[] = [];
  for (const id of w.query('navlink', 'pos', 'box')) {
    const l = w.get(id, 'navlink')!, end = w.ids.get(l.to as string);
    if (end === undefined || !w.has(end, 'pos')) continue;
    const a = middleOf(w, id, g), b = middleOf(w, end, g), sa = standOn(w, id, g), sb = standOn(w, end, g);
    const name = w.names[id]!;
    out.push({ name, su: cellOf(a[0], cell), sv: cellOf(a[1], cell), st: sa, eu: cellOf(b[0], cell), ev: cellOf(b[1], cell), et: sb });
    if (!l.oneway) out.push({ name: `-${name}`, su: cellOf(b[0], cell), sv: cellOf(b[1], cell), st: sb, eu: cellOf(a[0], cell), ev: cellOf(a[1], cell), et: sa });
  }
  return out;
}

/** Where a walker heads to take link `name` (the middle of the box at its near end). */
function linkMiddle(w: World, name: string, g: Ground): number[] {
  const back = name.startsWith('-'), id = w.ids.get(back ? name.slice(1) : name)!;
  return middleOf(w, back ? w.ids.get(w.get(id, 'navlink')!.to as string)! : id, g);
}

/**
 * A walker that means to take link `n.link` and has its middle inside the box at the link's near end is put at
 * the far end: its middle on the middle of that box, standing on its floor. True when it was.
 */
function takeLink(w: World, id: number, n: Comp, p: Comp, b: Comp, vel: Comp, u: number, v: number, t: number, cu: number, cv: number): boolean {
  const name = n.link as string, back = name.startsWith('-'), lid = w.ids.get(back ? name.slice(1) : name);
  const l = lid === undefined ? undefined : w.get(lid, 'navlink'), other = l && w.ids.get(l.to as string);
  if (lid === undefined || !l || other === undefined) { n.link = ''; return false; }
  const near = back ? other : lid, far = back ? lid : other;
  const np = w.get(near, 'pos')!, nb = w.get(near, 'box'), size = [b.w as number, b.h as number, b.d as number];
  const inside = (c: number, a: number): boolean => c >= (np[AXIS[a]] as number) && c < (np[AXIS[a]] as number) + ((nb?.[SIZE[a]] as number | undefined) ?? 0);
  if (!inside(cu, u) || !inside(cv, v)) return false;
  const fp = w.get(far, 'pos')!, fb = w.get(far, 'box');
  p[AXIS[u]] = middle(fp, fb, u) - (size[u] >> 1);
  p[AXIS[v]] = middle(fp, fb, v) - (size[v] >> 1);
  // On a 3D floor under gravity it stands on the floor under the far end's box; seen from above it keeps its height.
  if (t === 1) p.y = (fp.y as number) + ((fb?.h as number | undefined) ?? 0) - size[1];
  vel.x = 0; vel.y = 0; vel.z = 0;
  n.link = ''; n.on = 0;
  if (l.event) w.emit(l.event as string, w.names[id]!, w.names[lid]!);
  return true;
}

nav.run = steer;
