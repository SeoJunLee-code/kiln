// The move stage's kernel (mission B3, docs/RUNTIME-2026-12-09.ko.md §8): movers that are plain boxes, or no
// box at all, among solids that stand still during the stage. It reads and writes the columns (src/store.ts)
// itself, with the arithmetic of the general loop in `moveAll` (src/sim.ts): the same values, so the same state
// and hash. What it does not do, it hands back: `boxMoves` returns the first mover it cannot move, `moveAll`
// moves that one the general way and asks the kernel again from the next. Whole ticks go the general way where
// the world has what the kernel leaves out (`boxReady`).
//
// Sliders. A body that came to rest this tick on a solid that stands still (gravity on +y only), with nothing
// else of its own that moves it (no friction, bounce, pace, ctrl, nav), does the same every tick while it stays
// clear of every other solid and on the one it stands on: gravity gives it a speed down, the solid takes it all
// away again where it stands, and it goes on along x and z at its own speed. How many ticks that holds for sure
// is worked out once from the solids near it (`horizon`); for those ticks its move is pos += share of vel and its
// speed down 0, with no look at the index. Anything that could make that untrue between two ticks ends every
// slider at once (`boxReady`): another world or tick, an entity or component coming or going, a value written
// from outside the step's own loops (`Table.writes`), a solid that moved, a change of gravity or rate.
// `probe.check` moves every slider the general way too and fails on any difference.
//
// Left to the general way: a physics backend, outlines that are not boxes (`round`, `poly`), tile maps, solids
// that move (their pushes and rides), crates (`push`), a body with `step`, one that rides a thing with `vel`,
// a second of more than 1024 ticks, and position or speed columns that are not int32.
import { isqrt, mul, tickShare } from './fx.ts';
import type { SolidIndex } from './sim.ts';
import { FOUND, gather, reach, stopped } from './sim.ts';
/*play*/import { probe } from './sim.ts';/*/play*/
import { changes } from './store.ts';
import type { Table } from './store.ts';
import type { World } from './world.ts';

type Col = Int32Array | Float64Array | any[];
const P = ['x', 'y', 'z'];
const EDGE = 30000 * 65536;

// This tick's share of a per-second amount (as `part` in src/sim.ts, its fast way): v = q*hz + r, the share is q
// and SHARE[r]. Set by `boxReady` for the tick.
let khz = 1, kinv = 1;
const SHARE = new Int8Array(1024);
const part = (v: number): number => {
  if (v === 0) return 0;
  let q = Math.floor(v * kinv), r = v - q * khz;
  if (r < 0) { q--; r += khz; } else if (r >= khz) { q++; r -= khz; }
  return (q + SHARE[r]) | 0;
};
// `part` for the tick, remembered by speed: a world's movers mostly go at a few speeds, and a look in a small table
// costs about half of working it out. Where most speeds are new (`miss` above an eighth of the movers in a tick)
// it is left off for 64 ticks. Cleared every tick (key 0 holds 0, which is the share of 0).
const KEY = new Int32Array(4096), VAL = new Int32Array(4096);
let miss = 0, memoOff = 0, memo = false;
const mpart = (v: number): number => {
  const h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
  if (KEY[h] === v) return VAL[h];
  miss++;
  const d = part(v);
  KEY[h] = v; VAL[h] = d;
  return d;
};

// The boxes of the index that cover many cells (`big`), laid out flat for the stage: x y z w h d, place and id.
let BIG = new Float64Array(64), nBig = 0, cellsToo = false, flat: Float64Array | undefined;
// What a look found: places in the index, in the order `gather` gives them (by place).
let KF = new Int32Array(64);
// Slower than this along an axis, a mover that is stopped has come to rest (as `moveAll`).
let rest0 = 0, rest1 = 0, rest2 = 0;
// The mover's corner and size, as arrays, for the few calls into the general code (`reach`, `stopped` deep inside).
const CUR = [0, 0, 0], SIZE = [0, 0, 0];

// Sliders: by place in the movers' answer, the tick before which each is one (0: not one).
let UNTIL = new Int32Array(64);
// What the sliders were worked out against, as of the end of the last stage the kernel ran (`boxEnd`).
let kWorld: World | undefined, kTick = -1, kVersion = -1, kChanges = -1, kIndex: SolidIndex | undefined, kGen = -1;
let kGx = 0, kGy = 0, kGz = 0, kHz = 0, kBig = new Float64Array(64), kNBig = -1;
const kTabs: (Table | undefined)[] = [], kWrites: number[] = [];
// Whether sliders may go as such this tick; whether this world can have them (gravity on +y only, strong
// enough that its share down is at least 1 every tick); the most a resting body's speed down moves it in a tick.
let sliding = false, slides = false, dyMost = 0;
// Whether any place of UNTIL may be set.
let some = false;
// How the movers' tables' rows go with the answer (`Ask.al` in src/sim.ts): read in step where they are.
let AL: number[] = [];
// This tick's gravity along y where bodies take it in the move stage (`late` in src/sim.ts), else NaN.
let lateGy = NaN;
// Flat along z (`zFlat`): every mover has no speed along z and is inside the edge, so the stage leaves z alone and
// does not read it. `zLook`: to be looked at in this tick's first `boxMoves`. `kZ`, `kZW`: the ctrl and pace tables then.
let zFlat = false, zLook = false;
const kZ: (Table | undefined)[] = [undefined, undefined], kZW = [-1, -1];

/**
 * Whether the kernel can take this tick's movers (with what `moveAll` already knows: no backend, no outlines,
 * no maps, no solid moved, `probe.scan` off), and if so, set it up for the tick: the share of a second, the
 * index's big boxes as they stand, and whether the sliders still hold. `C`: the columns of `moveCols`, `mt` the
 * movers' tables (pos, vel, box, solid, body, ...), `count` how many movers there are.
 */
export function boxReady(w: World, index: SolidIndex, k: number, C: Col[], mt: (Table | undefined)[], count: number, al: number[], late: number): boolean {
  if (w.hz > SHARE.length || !(w.hz > 0) || (w.hz | 0) !== w.hz) return false;
  if (w.comps.get('push')?.size) return false;
  for (let i = 0; i < 6; i++) if (!(C[i] instanceof Int32Array)) return false;
  // (A friction that is not a whole number takes the long way in `part`.)
  if (!(C[12] instanceof Int32Array) && C[12].length) return false;
  if (khz !== w.hz || kinv !== 1 / w.hz) { khz = w.hz; kinv = 1 / w.hz; }
  for (let r = 0; r < khz; r++) SHARE[r] = tickShare(r, k, khz);
  if (memo && miss > count / 8) memoOff = 64;
  memo = memoOff ? (memoOff--, false) : true;
  miss = 0;
  if (memo) { KEY.fill(0); VAL.fill(0); }
  rest0 = (2 * Math.abs(w.gx)) / w.hz; rest1 = (2 * Math.abs(w.gy)) / w.hz; rest2 = (2 * Math.abs(w.gz)) / w.hz;
  const big = index.big;
  if (BIG.length < big.length * 8) BIG = new Float64Array(big.length * 16);
  for (let i = 0, e = 0; i < big.length; i++, e += 8) {
    const r = index.box[big[i]];
    BIG[e] = r[0]; BIG[e + 1] = r[1]; BIG[e + 2] = r[2]; BIG[e + 3] = r[3]; BIG[e + 4] = r[4]; BIG[e + 5] = r[5]; BIG[e + 6] = big[i]; BIG[e + 7] = r[6];
  }
  nBig = big.length;
  cellsToo = big.length < index.ids.length;
  flat = index.flatGen === index.gen ? index.flat : undefined;
  // The sliders hold while nothing they were worked out from can have changed since (see the top of this file).
  const gp = Math.floor(Math.abs(w.gy) / w.hz);
  slides = w.gx === 0 && w.gz === 0 && w.gy > 0 && Math.floor(gp / w.hz) >= 1;
  dyMost = Math.floor((gp + 1) / w.hz) + 1;
  let same = slides && kWorld === w && w.tick === kTick + 1 && w.version === kVersion && changes.n === kChanges && index === kIndex && index.gen === kGen
    && w.gx === kGx && w.gy === kGy && w.gz === kGz && w.hz === kHz && nBig === kNBig;
  for (let i = 0; same && i < 5; i++) same = mt[i] === kTabs[i] && (mt[i] ? mt[i]!.writes : -1) === kWrites[i];
  for (let e = 0; same && e < nBig * 8; e++) same = BIG[e] === kBig[e];
  if (UNTIL.length < count) { UNTIL = new Int32Array(Math.max(64, 2 * count)); some = false; }
  else if (!same && some) { UNTIL.fill(0); some = false; }
  sliding = same;
  // Still along z: kept from the last tick while nothing could have given a mover a speed along z; else looked at
  // again (in `boxMoves`) where nothing in the world can give one in the stage.
  const zSame = zFlat && kWorld === w && w.tick === kTick + 1 && w.version === kVersion && changes.n === kChanges && w.gz === 0
    && mt[0] === kTabs[0] && mt[1] === kTabs[1] && (mt[0] ? mt[0]!.writes : -1) === kWrites[0] && (mt[1] ? mt[1]!.writes : -1) === kWrites[1]
    && unchanged(w.comps.get('ctrl'), 0) && unchanged(w.comps.get('pace'), 1);
  zLook = false;
  if (!zSame) { zFlat = false; zLook = w.gz === 0 && !zGuard(w); }
  AL = al; lateGy = late;
  return true;
}

/** At the end of a move stage the kernel ran: what the sliders were worked out against, for `boxReady` to hold the next tick to. */
/**
 * Whether anything besides a script (which writes through a view) could give a mover a speed along z in the stage:
 * a `ctrl` on the xz plane, a `pace` along z.
 */
function zGuard(w: World): boolean {
  const ctrl = w.comps.get('ctrl'), pace = w.comps.get('pace');
  if (ctrl && ctrl.size) { const c = ctrl.cols[ctrl.schema.at.get('plane')!]; for (let r = 0; r < ctrl.n; r++) if (ctrl.ids[r] >= 0 && c && c[r] === 'xz') return true; }
  if (pace && pace.size) { const c = pace.cols[pace.schema.at.get('axis')!]; for (let r = 0; r < pace.n; r++) if (pace.ids[r] >= 0 && c && c[r] === 'z') return true; }
  return false;
}
/** The `ctrl` (i 0) or `pace` (i 1) table is the one `boxEnd` saw, with no value written into it since. */
const unchanged = (t: Table | undefined, i: number): boolean => t === kZ[i] && (t ? t.writes : -1) === kZW[i];

export function boxEnd(w: World, index: SolidIndex, mt: (Table | undefined)[]): void {
  const ctrl = w.comps.get('ctrl'), pace = w.comps.get('pace');
  kZ[0] = ctrl; kZW[0] = ctrl ? ctrl.writes : -1; kZ[1] = pace; kZW[1] = pace ? pace.writes : -1;
  kWorld = w; kTick = w.tick; kVersion = w.version; kChanges = changes.n; kIndex = index; kGen = index.gen;
  kGx = w.gx; kGy = w.gy; kGz = w.gz; kHz = w.hz; kNBig = nBig;
  for (let i = 0; i < 5; i++) { kTabs[i] = mt[i]; kWrites[i] = mt[i] ? mt[i]!.writes : -1; }
  if (kBig.length < BIG.length) kBig = new Float64Array(BIG.length);
  kBig.set(BIG);
  /*play*/probe.n.queries += sq; probe.n.tested += st; probe.n.cells += sc; probe.n.found += sf; sq = st = sc = sf = 0;/*/play*/
}

/**
 * The places of the index's boxes that overlap lo..hi (half-open), as `gather` finds them for a mover that is
 * not in the index: by place. Laid-out cells and big boxes are read here; anything else asks `gather`.
 */
function look(index: SolidIndex, l0: number, l1: number, l2: number, h0: number, h1: number, h2: number): number {
  let n = 0;
  if (cellsToo) {
    const a = index.ax, la = a === 1 ? l1 : l2, ha = a === 1 ? h1 : h2;
    const x0 = l0 >> 18, x1 = Math.max(x0, (h0 - 1) >> 18), y0 = la >> 18, y1 = Math.max(y0, (ha - 1) >> 18);
    const gx0 = x0 - index.gx, gx1 = x1 - index.gx, gy0 = y0 - index.gy, gy1 = y1 - index.gy;
    if (!flat || gx0 < 0 || gx1 >= index.gw || gy0 < 0 || gy1 >= index.gh) {
      // Cells off the laid-out grid, or the grid not laid out this tick: the general look.
      LO[0] = l0; LO[1] = l1; LO[2] = l2; HI[0] = h0; HI[1] = h1; HI[2] = h2;
      n = gather(index, -1, LO, HI);
      if (KF.length < n) KF = new Int32Array(2 * n);
      for (let i = 0; i < n; i++) KF[i] = FOUND[i];
      return n;
    }
    const q = ++index.query, at = index.flatAt!, seen = index.seen, f = flat, gh = index.gh;
    /*play*/probe.n.queries++; probe.n.tested += nBig;/*/play*/
    for (let e = 0, end = nBig * 8; e < end; e += 8) {
      if (l0 < BIG[e] + BIG[e + 3] && h0 > BIG[e] && l1 < BIG[e + 1] + BIG[e + 4] && h1 > BIG[e + 1] && l2 < BIG[e + 2] + BIG[e + 5] && h2 > BIG[e + 2]) n = put(n, BIG[e + 6]);
    }
    for (let cx = gx0; cx <= gx1; cx++) for (let cy = gy0; cy <= gy1; cy++) {
      const c = cx * gh + cy, stop = at[c + 1] * 8;
      /*play*/probe.n.cells++; probe.n.tested += at[c + 1] - at[c];/*/play*/
      for (let e = at[c] * 8; e < stop; e += 8) {
        const i = f[e];
        if (!f[e + 1]) { if (seen[i] === q) continue; seen[i] = q; }
        if (l0 < f[e + 2] + f[e + 5] && h0 > f[e + 2] && l1 < f[e + 3] + f[e + 6] && h1 > f[e + 3] && l2 < f[e + 4] + f[e + 7] && h2 > f[e + 4]) n = put(n, i);
      }
    }
  } else {
    ++index.query;
    /*play*/probe.n.queries++; probe.n.tested += nBig;/*/play*/
    for (let e = 0, end = nBig * 8; e < end; e += 8) {
      if (l0 < BIG[e] + BIG[e + 3] && h0 > BIG[e] && l1 < BIG[e + 1] + BIG[e + 4] && h1 > BIG[e + 1] && l2 < BIG[e + 2] + BIG[e + 5] && h2 > BIG[e + 2]) n = put(n, BIG[e + 6]);
    }
  }
  // By place, as `gather` gives them: each put where it belongs among those before it.
  for (let i = 1; i < n; i++) {
    const x = KF[i];
    let j = i;
    for (; j > 0 && KF[j - 1] > x; j--) KF[j] = KF[j - 1];
    KF[j] = x;
  }
  /*play*/probe.n.found += n;/*/play*/
  return n;
}
const LO = [0, 0, 0], HI = [0, 0, 0];
function put(n: number, i: number): number {
  if (n === KF.length) { const more = new Int32Array(2 * n); more.set(KF); KF = more; }
  KF[n] = i;
  return n + 1;
}


// Set by `sweep` for a move down (+y): the entity it comes to rest on if it stops at the nearest face, as `onto` finds it.
let sRide = -1;
/*play*/let sq = 0, st = 0, sc = 0, sf = 0;/*/play*/

/**
 * Where a mover at `at0` going `d` along `a` (to `free` if nothing is in the way) stops among the index's boxes that
 * overlap the region l..h, in one pass in no order: each stops it at its face, and the nearest face wins, which is
 * so in any order while the mover is inside none of them. NaN where it is inside one, or the cells are not laid out
 * (the general way then). For a move down, `sRide`: the lowest id of those whose face is the nearest.
 */
function sweep(index: SolidIndex, a: number, d: number, at0: number, size: number, free: number, l0: number, l1: number, l2: number, h0: number, h1: number, h2: number): number {
  let near = d > 0 ? Infinity : -Infinity, low = -1, hits = 0, q = 0, ca = 0, cb = 0, ya = 0, yb = 0, f: Float64Array | undefined;
  if (cellsToo) {
    if (!(f = flat)) return NaN;
    const ax = index.ax, la = ax === 1 ? l1 : l2, ha = ax === 1 ? h1 : h2;
    const x0 = l0 >> 18, y0 = la >> 18;
    ca = x0 - index.gx; cb = Math.max(x0, (h0 - 1) >> 18) - index.gx; ya = y0 - index.gy; yb = Math.max(y0, (ha - 1) >> 18) - index.gy;
    if (ca < 0 || cb >= index.gw || ya < 0 || yb >= index.gh) return NaN;
    q = ++index.query;
  }
  for (let e = 0, end = nBig * 8; e < end; e += 8) {
    if (!(l0 < BIG[e] + BIG[e + 3] && h0 > BIG[e] && l1 < BIG[e + 1] + BIG[e + 4] && h1 > BIG[e + 1] && l2 < BIG[e + 2] + BIG[e + 5] && h2 > BIG[e + 2])) continue;
    hits++;
    if (d > 0) {
      const face = BIG[e + a] - size;
      if (at0 > face) return NaN;
      if (face < near) { near = face; low = BIG[e + 7]; } else if (face === near && BIG[e + 7] < low) low = BIG[e + 7];
    } else {
      const face = BIG[e + a] + BIG[e + a + 3];
      if (face > at0) return NaN;
      if (face > near) near = face;
    }
  }
  if (f) {
    const at = index.flatAt!, seen = index.seen, gh = index.gh, ids = index.ids;
    for (let cx = ca; cx <= cb; cx++) for (let cy = ya; cy <= yb; cy++) {
      const c = cx * gh + cy, stop = at[c + 1] * 8;
      /*play*/sc++; st += at[c + 1] - at[c];/*/play*/
      for (let e = at[c] * 8; e < stop; e += 8) {
        const i = f[e];
        if (!f[e + 1]) { if (seen[i] === q) continue; seen[i] = q; }
        if (!(l0 < f[e + 2] + f[e + 5] && h0 > f[e + 2] && l1 < f[e + 3] + f[e + 6] && h1 > f[e + 3] && l2 < f[e + 4] + f[e + 7] && h2 > f[e + 4])) continue;
        hits++;
        if (d > 0) {
          const face = f[e + 2 + a] - size;
          if (at0 > face) return NaN;
          const id = ids[i];
          if (face < near) { near = face; low = id; } else if (face === near && id < low) low = id;
        } else {
          const face = f[e + 2 + a] + f[e + 5 + a];
          if (face > at0) return NaN;
          if (face > near) near = face;
        }
      }
    }
  }
  /*play*/sq++; st += nBig; sf += hits;/*/play*/
  const to = d > 0 ? Math.min(free, near) : Math.max(free, near);
  sRide = d > 0 && near === to ? low : -1;
  return to;
}

/**
 * The move of `count` movers without a box whose rows are n + oP (pos) and n + oV (vel), still along z: each goes
 * by this tick's share of its speed along x and y, no further than the edge (as `edgeAt`). A function of its own so
 * that V8 compiles this loop alone, with nothing else around it.
 */
function freeRun(px: Int32Array, py: Int32Array, vx: Int32Array, vy: Int32Array, count: number, oP: number, oV: number, mo: boolean): void {
  const hz = khz, inv = kinv, S = SHARE, K = KEY, KV = VAL;
  let misses = 0;
  for (let n = 0; n < count; n++) {
    const pr = n + oP, vr = n + oV;
    let v = vx[vr], d = 0, h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * inv), r = v - q * hz;
      if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
      d = (q + S[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    let x = px[pr] + d;
    if (x >= EDGE) { if (v > 0) vx[vr] = 0; x = EDGE; } else if (x <= -EDGE) { if (v < 0) vx[vr] = 0; x = -EDGE; }
    px[pr] = x;
    v = vy[vr]; h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * inv), r = v - q * hz;
      if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
      d = (q + S[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    let y = py[pr] + d;
    if (y >= EDGE) { if (v > 0) vy[vr] = 0; y = EDGE; } else if (y <= -EDGE) { if (v < 0) vy[vr] = 0; y = -EDGE; }
    py[pr] = y;
  }
  miss += misses;
}

/** `fall` of src/sim.ts: gravity on y alone, for a body that takes it in the move stage. */
function fall(VX: Int32Array, VY: Int32Array, VZ: Int32Array, r: number, gy: number): void {
  if (VX[r] === -2147483648) VX[r] = -2147483647;
  const y = VY[r] + gy;
  VY[r] = y > 2147483647 ? 2147483647 : y < -2147483647 ? -2147483647 : y;
  if (VZ[r] === -2147483648) VZ[r] = -2147483647;
}

/** `edgeAt` of src/sim.ts: no further out than the world's edge, and stopped there. */
function edgeAt(x: number, vc: Int32Array, r: number): number {
  if (x >= EDGE) { if (vc[r] > 0) vc[r] = 0; return EDGE; }
  if (x <= -EDGE) { if (vc[r] < 0) vc[r] = 0; return -EDGE; }
  return x | 0;
}

// The stage's columns and rows, for `full` (set by `boxMoves`).
let PX = new Int32Array(0), PY = PX, PZ = PX, VX = PX, VY = PX, VZ = PX;
let BW: Col = [], BH: Col = [], BD: Col = [], BG: Col = [], BR: Col = [], FK: Col = [], PA: Col = [], KP: Col = [];
let R0 = PX, R1 = PX, R2 = PX, R4 = PX, R5 = PX, R6 = PX, R9 = PX;

/**
 * Moves the movers of `ids` from place `from` on, as `moveAll`'s loop would, while each is one the kernel
 * moves. Returns the place of the first it does not (or `ids.length`): nothing of that one has been changed.
 * `rows` and `C` are `moveAll`'s (MOVERS.r and `moveCols`).
 */
export function boxMoves(w: World, from: number, ids: number[], rows: Int32Array[], C: Col[], index: SolidIndex): number {
  PX = C[0] as Int32Array; PY = C[1] as Int32Array; PZ = C[2] as Int32Array; VX = C[3] as Int32Array; VY = C[4] as Int32Array; VZ = C[5] as Int32Array;
  BW = C[6]; BH = C[7]; BD = C[8]; BG = C[9]; BR = C[10]; FK = C[12]; PA = C[13]; KP = C[14];
  R0 = rows[0]; R1 = rows[1]; R2 = rows[2]; R4 = rows[4]; R5 = rows[5]; R6 = rows[6]; R9 = rows[9];
  const R3 = rows[3], BS = C[11], tick = w.tick, until = UNTIL, slide = sliding /*play*/&& !probe.check/*/play*/;
  const ctrl = w.comps.get('ctrl'), nav = w.comps.get('nav');
  // The hot loop reads only its own constants (V8 reloads and rechecks what lives outside the function on every use).
  const px = PX, py = PY, pz = PZ, vxs = VX, vys = VY, vzs = VZ, R0_ = R0, R1_ = R1, R2_ = R2, hz = khz, inv = kinv, S = SHARE, K = KEY, KV = VAL, mo = memo;
  const share = (v: number): number => {
    let q = Math.floor(v * inv), r = v - q * hz;
    if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
    return (q + S[r]) | 0;
  };
  // (`mpart` with the tables in hand.)
  const by = (v: number): number => {
    if (!mo) return share(v);
    const h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (K[h] === v) return KV[h];
    miss++;
    const d = share(v);
    K[h] = v; KV[h] = d;
    return d;
  };
  // Rows in step with the answer are read at n plus their offset, not looked up (`Ask.al`).
  const oP = AL[0], oV = AL[1], oB = AL[2], inP = oP === oP && oP !== Infinity, inV = oV === oV && oV !== Infinity;
  const noSolid = AL[3] === Infinity, noBox = oB === Infinity, noBody = AL[4] === Infinity, late = lateGy === lateGy, gy = lateGy;
  if (from === 0 && zLook) {
    // Whether every mover stands still along z, inside the edge (see `flat`).
    zLook = false;
    let still = true;
    for (let n = 0; still && n < ids.length; n++) {
      if (!noSolid && R3[n] >= 0) continue;
      const pr = inP ? n + oP : R0_[n], vr = inV ? n + oV : R1_[n], z = pz[pr];
      still = vzs[vr] === 0 && z < EDGE && z > -EDGE;
    }
    zFlat = still;
  }
  const flatZ = zFlat;
  // Every mover without a box, not solid, rows in step, still along z: one run over the columns (`freeRun`).
  if (from === 0 && noBox && noSolid && inP && inV && flatZ && (!late || noBody)) {
    freeRun(px, py, vxs, vys, ids.length, oP, oV, mo);
    return ids.length;
  }
  let rode = '', rodeOk = true;
  for (let n = from; n < ids.length; n++) {
    if (!noSolid && R3[n] >= 0) continue;
    const pr = inP ? n + oP : R0_[n], vr = inV ? n + oV : R1_[n];
    // A slider: along x and z at its own speed, its speed down taken away (see the top of this file).
    if (slide && until[n] > tick) {
      px[pr] = (px[pr] + by(vxs[vr])) | 0;
      // (Gravity given in the pass before the stage is taken away again; given here, it is not given at all.)
      if (!late) vys[vr] = 0;
      if (!flatZ) { const vz = vzs[vr]; if (vz) pz[pr] = (pz[pr] + by(vz)) | 0; }
      continue;
    }
    const br = noBox ? -1 : R2_[n];
    if (br < 0) {
      if (late && !noBody && R4[n] >= 0) fall(vxs, vys, vzs, vr, gy);
      // As `edgeAt` along each axis; with no speed along z and inside the edge it stays where it is, and is not written.
      let x = px[pr] + by(vxs[vr]), y = py[pr] + by(vys[vr]);
      if (x >= EDGE) { if (vxs[vr] > 0) vxs[vr] = 0; x = EDGE; } else if (x <= -EDGE) { if (vxs[vr] < 0) vxs[vr] = 0; x = -EDGE; }
      if (y >= EDGE) { if (vys[vr] > 0) vys[vr] = 0; y = EDGE; } else if (y <= -EDGE) { if (vys[vr] < 0) vys[vr] = 0; y = -EDGE; }
      px[pr] = x; py[pr] = y;
      if (!flatZ) { const vz = vzs[vr], z = pz[pr]; if (vz || z >= EDGE || z <= -EDGE) pz[pr] = edgeAt(z + share(vz), vzs, vr); }
      continue;
    }
    const bo = R4[n];
    if (bo >= 0) {
      if (BS[bo]) return n;
      // What it rides: nothing to do unless that has a speed, which the general way adds.
      const on = BR[bo];
      if (on) {
        if (on !== rode) { rode = on; const pid = w.ids.get(on); rodeOk = pid === undefined || !w.has(pid, 'vel'); }
        if (!rodeOk) return n;
      }
    }
    /*play*/if (sliding && until[n] > tick) { checkSlider(w, n, ids[n], index); continue; }/*/play*/
    const ride = full(w, n, ids[n], index);
    until[n] = 0;
    if (ride >= 0 && slides && vxs[vr] !== -2147483648 && vzs[vr] !== -2147483648 && R5[n] < 0 && R6[n] < 0 && R9[n] < 0 && VY[vr] === 0 && !(ctrl && ctrl.has(ids[n])) && !(nav && nav.has(ids[n]))) {
      const t = horizon(index, n, ride);
      if (t > 1) { until[n] = tick + 1 + t; some = true; }
    }
  }
  return ids.length;
}

/**
 * The general move of the box mover at place n (id `id`), as `moveAll` does it for one in a world the kernel
 * takes: swept along x, y and z among the index's boxes, what stops it takes its speed (or turns it round, or
 * bounces it), friction, the world's edge. The entity it now stands on (a body that landed), or -1.
 */
function full(w: World, n: number, id: number, index: SolidIndex): number {
  const pr = R0[n], vr = R1[n], br = R2[n], bo = R4[n], body = bo >= 0;
  if (body && lateGy === lateGy) fall(VX, VY, VZ, vr, lateGy);
  let x = PX[pr], y = PY[pr], z = PZ[pr];
  const sw = BW[br], sh = BH[br], sd = BD[br];
  const dx = part(VX[vr]), dy = part(VY[vr]), dz = part(VZ[vr]);
  let grounded = 0, ride = -1;
  for (let a = 0; a < 3; a++) {
    const d = a === 0 ? dx : a === 1 ? dy : dz;
    if (d === 0) continue;
    const at0 = a === 0 ? x : a === 1 ? y : z, size = a === 0 ? sw : a === 1 ? sh : sd;
    const go = at0 + d, free = go >= EDGE ? EDGE : go <= -EDGE ? -EDGE : go | 0;
    // The region swept along a, as `swept`: one pass over what is there, in no order (`sweep`); a mover found inside
    // one of them goes the general way, in the order the general look gives (`gather`), where that counts.
    const lo = Math.min(at0, free), hi = Math.max(at0, free) + size;
    const l0 = a === 0 ? lo : x, l1 = a === 1 ? lo : y, l2 = a === 2 ? lo : z, h0 = a === 0 ? hi : x + sw, h1 = a === 1 ? hi : y + sh, h2 = a === 2 ? hi : z + sd;
    let to = sweep(index, a, d, at0, size, free, l0, l1, l2, h0, h1, h2), on = sRide;
    if (to !== to) {
      to = free;
      const found = look(index, l0, l1, l2, h0, h1, h2);
      for (let i = 0; i < found; i++) {
        const r = index.box[KF[i]];
        // `stopped`: in front of it, at most as far as its face; inside it, the general rule.
        const face = d > 0 ? r[a] - size : r[a] + r[a + 3], deep = d > 0 ? at0 - face : face - at0;
        if (deep <= 0) to = d > 0 ? Math.min(to, face) : Math.max(to, face);
        else { CUR[0] = x; CUR[1] = y; CUR[2] = z; SIZE[0] = sw; SIZE[1] = sh; SIZE[2] = sd; to = stopped(to, d, CUR, SIZE, a, r); }
      }
      if ((to - at0) * d < 0) { CUR[0] = x; CUR[1] = y; CUR[2] = z; SIZE[0] = sw; SIZE[1] = sh; SIZE[2] = sd; to = reach(id, CUR, SIZE, a, to, -d); }
      // `onto`: the entity whose top it now rests on, the lowest id if several.
      on = -1;
      if (a === 1 && d > 0) for (let i = 0; i < found; i++) {
        const r = index.box[KF[i]];
        if (r[6] >= 0 && (on < 0 || r[6] < on) && r[1] - sh === to) on = r[6];
      }
    }
    if (to !== free) {
      const V = a === 0 ? VX : a === 1 ? VY : VZ, kr = R9[n], keep = kr >= 0 ? KP[kr] : 0, was = V[vr], pc = R6[n];
      const rest = a ? (a === 1 ? rest1 : rest2) : rest0;
      if (to === at0 && pc >= 0 && PA[pc] === P[a]) V[vr] = -was;
      else V[vr] = keep && Math.abs(was) > rest ? -mul(was, keep) : 0;
      if (a === 1 && d > 0) { grounded = 1; ride = on; }
    }
    if (a === 0) x = to; else if (a === 1) y = to; else z = to;
  }
  const fr = R5[n];
  if (fr >= 0 && (grounded || !body || !(w.gx | w.gy | w.gz))) {
    const vx = VX[vr], vy = VY[vr], vz = VZ[vr], l = isqrt(vx * vx + vy * vy + vz * vz), m = Math.max(0, l - part(FK[fr]));
    if (l) { VX[vr] = ((VX[vr] * m) / l) | 0; VY[vr] = ((VY[vr] * m) / l) | 0; VZ[vr] = ((VZ[vr] * m) / l) | 0; }
  }
  PX[pr] = edgeAt(x, VX, vr); PY[pr] = edgeAt(y, VY, vr); PZ[pr] = edgeAt(z, VZ, vr);
  if (!body) return -1;
  BG[bo] = grounded;
  const name = ride >= 0 ? w.names[ride]! : '';
  if (BR[bo] !== name) BR[bo] = name;
  return grounded && PX[pr] === x && PY[pr] === y && PZ[pr] === z ? ride : -1;
}

/**
 * For how many ticks from the next the body at place n, which has just come to rest on `ride`, is sure to slide:
 * its move along x and z hits no solid, and its move down stops where it stands on `ride` and nothing else of a
 * lower id. Worked out over the solids within a reach of REACH of its steps: each it must not run into (one level
 * with its body, or one it would stand on before `ride`), and `ride` it must not leave; its footprint is taken to
 * grow by its most in a tick along x and along z every tick, either way. 0 where any of that is not so now.
 */
function horizon(index: SolidIndex, n: number, ride: number): number {
  const pr = R0[n], vr = R1[n], br = R2[n];
  const x = PX[pr], y = PY[pr], z = PZ[pr], sw = BW[br], sh = BH[br], sd = BD[br], vx = VX[vr], vz = VZ[vr];
  const mx = vx ? Math.floor(Math.abs(vx) / khz) + 1 : 0, mz = vz ? Math.floor(Math.abs(vz) / khz) + 1 : 0;
  const reachX = REACH * mx, reachZ = REACH * mz;
  let t = 1 << 20;
  if (mx) t = Math.min(t, REACH, Math.floor((EDGE - 1 - x) / mx), Math.floor((x + EDGE - 1) / mx));
  if (mz) t = Math.min(t, REACH, Math.floor((EDGE - 1 - z) / mz), Math.floor((z + EDGE - 1) / mz));
  const found = look(index, x - reachX, y, z - reachZ, x + sw + reachX, y + sh + dyMost, z + sd + reachZ);
  let under = false;
  for (let i = 0; i < found && t > 0; i++) {
    const r = index.box[KF[i]], id = r[6];
    if (r[1] < y + sh && r[1] + r[4] > y || (r[1] === y + sh && id < ride)) t = Math.min(t, apart(r, x, z, sw, sd, mx, mz));
    else if (id === ride) {
      if (r[1] !== y + sh) return 0;
      under = true;
      // Still under it after t ticks, whichever way it went.
      if (mx) t = Math.min(t, Math.floor((r[0] + r[3] - 1 - x) / mx), Math.floor((x + sw - 1 - r[0]) / mx));
      if (mz) t = Math.min(t, Math.floor((r[2] + r[5] - 1 - z) / mz), Math.floor((z + sd - 1 - r[2]) / mz));
    }
  }
  return under ? Math.max(0, t) : 0;
}

/** For how many ticks a footprint at x, z (sw by sd) that grows by mx and mz a tick stays clear of the box r (any number if it never meets it, 0 if it overlaps it now). */
function apart(r: number[], x: number, z: number, sw: number, sd: number, mx: number, mz: number): number {
  const t = Math.max(gap(r[0] - (x + sw), mx), gap(x - (r[0] + r[3]), mx), gap(r[2] - (z + sd), mz), gap(z - (r[2] + r[5]), mz));
  return Math.max(0, t);
}
/** Ticks a gap of g closes in at m a tick no sooner than (-1: it is closed now). */
const gap = (g: number, m: number): number => (g < 0 ? -1 : m ? Math.floor(g / m) : 1 << 20);

/** How many of its steps ahead `horizon` looks: so many ticks at most between two looks for a slider. */
const REACH = 256;

/*play*/
/**
 * `probe.check` for a slider: its move worked out both ways, the general one kept, and any difference an error
 * naming the tick (the cache check, BORROW 47).
 */
function checkSlider(w: World, n: number, id: number, index: SolidIndex): void {
  const pr = R0[n], vr = R1[n], bo = R4[n];
  const x = PX[pr], y = PY[pr], z = PZ[pr], vx = VX[vr], vz = VZ[vr];
  const sx = (x + part(vx)) | 0, sz = (z + part(vz)) | 0, ride = BR[bo];
  full(w, n, id, index);
  if (PX[pr] !== sx || PY[pr] !== y || PZ[pr] !== sz || VY[vr] !== 0 || VX[vr] !== vx || VZ[vr] !== vz || BG[bo] !== 1 || BR[bo] !== ride) {
    throw new Error(`cache check failed at tick ${w.tick}: slider ${w.names[id]} moved to ${PX[pr]},${PY[pr]},${PZ[pr]} the general way, ${sx},${y},${sz} as a slider`);
  }
}
/*/play*/
