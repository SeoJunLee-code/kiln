// The move stage's kernel (mission B3, docs/RUNTIME-2026-12-09.ko.md §8): movers that are plain boxes, or no
// box at all, among solids that stand still during the stage. It reads and writes the columns (src/store.ts)
// itself, with the arithmetic of the general loop in `moveAll` (src/sim.ts): the same values, so the same state
// and hash. What it does not do, it hands back: `boxMoves` returns the first mover it cannot move, `moveAll`
// moves that one the general way and asks the kernel again from the next. Whole ticks go the general way where
// the world has what the kernel leaves out (`boxReady`).
//
// Sliders. A body that came to rest this tick on a solid that stands still (gravity on +y only), with nothing
// else of its own that moves it (no friction, pace, ctrl, nav, step), does the same every tick while it stays
// clear of every other solid and on the one it stands on: gravity gives it a speed down, the solid takes it all
// away again where it stands (a `bounce` keeps nothing below `rest`, which that speed is under), and it goes on along
// x and z at its own speed. How many ticks that holds for sure is worked out once from the solids near it (`horizon`);
// for those ticks its move is pos += share of vel and its speed down 0, with no look at the index.
// Flyers. A mover with nothing in reach goes all the way: for how many ticks that holds for sure is worked out from
// bounds on where its box can be (`flight`); for those ticks its move is pos += share of vel (a body taking gravity).
// Sliders and flyers are moved in a loop of their own (`coast`). Anything that could make them untrue between two
// ticks ends every one at once (`boxReady`): another world or tick, an entity or component coming or going, a value
// written from outside the step's own loops (`Table.writes`), a solid that moved, a change of gravity or rate.
// `probe.check` moves every slider and flyer the general way too and fails on any difference.
//
// Outlines (`round`, `poly`): where the world has them, a mover goes through the kernel only where nothing it could
// meet this tick is one, and a round mover only where it meets nothing at all (`region`); a round body that rests on
// a plain box with its middle over the top can slide (it meets the top as a box would). Others are handed back.
//
// Left to the general way: a physics backend, tile maps, solids that move (their pushes and rides), crates (`push`), one-way solids, what goes through what (`pass`), ground that is slippery or bounces (`surface`), movers that say what stopped them (`blocked`),
// a body with `step`, one that rides a thing with `vel`, a mover with a `poly`, a second of more than 1024 ticks, and
// position or speed columns that are not int32.
import { isqrt, mul, tickShare } from './fx.ts';
import type { SolidIndex } from './sim.ts';
import { FOUND, gather, reach, stopped } from './sim.ts';
/*play*/import { probe } from './sim.ts';/*/play*/
import { changes } from './store.ts';
import type { Table } from './store.ts';
/*play*/import { mem, sab } from './store.ts';/*/play*/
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
// Whether nothing the sliders and flyers were worked out from has changed since the last stage (`sliding` adds that
// the world can have sliders).
let stable = false;
// Whether any place of UNTIL may be set.
let some = false;
// How the movers' tables' rows go with the answer (`Ask.al` in src/sim.ts): read in step where they are.
let AL: number[] = [];
// This tick's gravity along y where bodies take it in the move stage (`late` in src/sim.ts), else NaN.
let lateGy = NaN;
// Flat along z (`zFlat`): every mover has no speed along z and is inside the edge, so the stage leaves z alone and
// does not read it. `zLook`: to be looked at in this tick's first `boxMoves`. `kZ`, `kZW`: the ctrl and pace tables then.
let zFlat = false, zLook = false;
// The world has outlines that are not boxes (`round`, `poly`): a mover goes through the kernel only where nothing it could
// meet this tick is one (and, if it is round itself, where it meets nothing at all), else it is handed back (`clearOf`).
let shapes = false;
const kZ: (Table | undefined)[] = [undefined, undefined], kZW = [-1, -1];

/**
 * Whether the kernel can take this tick's movers (with what `moveAll` already knows: no backend, no outlines,
 * no maps, no solid moved, `probe.scan` off), and if so, set it up for the tick: the share of a second, the
 * index's big boxes as they stand, and whether the sliders still hold. `C`: the columns of `moveCols`, `mt` the
 * movers' tables (pos, vel, box, solid, body, ...), `count` how many movers there are.
 */
export function boxReady(w: World, index: SolidIndex, k: number, C: Col[], mt: (Table | undefined)[], count: number, al: number[], late: number, shaped: boolean): boolean {
  shapes = shaped;
  if (w.hz > SHARE.length || !(w.hz > 0) || (w.hz | 0) !== w.hz) return false;
  if (w.comps.get('push')?.size/*oneway*/ || w.comps.get('oneway')?.size/*/oneway*//*pass*/ || w.comps.get('pass')?.size/*/pass*//*surface*/ || w.comps.get('surface')?.size/*/surface*//*blocked*/ || w.comps.get('blocked')?.size/*/blocked*/) return false;
  for (let i = 0; i < 6; i++) if (!(C[i] instanceof Int32Array)) return false;
  // (A friction that is not a whole number takes the long way in `part`.)
  if (!(C[12] instanceof Int32Array) && C[12].length) return false;
  if (khz !== w.hz || kinv !== 1 / w.hz) { khz = w.hz; kinv = 1 / w.hz; }
  for (let r = 0; r < khz; r++) SHARE[r] = tickShare(r, k, khz);
  if (memo && miss > count / 8) memoOff = 64;
  // (With fewer movers than the table has places, clearing it every tick costs more than it saves.)
  memo = memoOff ? (memoOff--, false) : count >= 4096;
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
  gX = index.gx; gY = index.gy; gW = index.gw; gH = index.gh; gAx = index.ax; gIds = index.ids;
  if (flat) { gAt = index.flatAt!; occupied(index); }
  // The sliders hold while nothing they were worked out from can have changed since (see the top of this file).
  const gp = Math.floor(Math.abs(w.gy) / w.hz);
  slides = w.gx === 0 && w.gz === 0 && w.gy > 0 && Math.floor(gp / w.hz) >= 1;
  dyMost = Math.floor((gp + 1) / w.hz) + 1;
  let same = kWorld === w && w.tick === kTick + 1 && w.version === kVersion && changes.n === kChanges && index === kIndex && index.gen === kGen
    && w.gx === kGx && w.gy === kGy && w.gz === kGz && w.hz === kHz && nBig === kNBig;
  for (let i = 0; same && i < 5; i++) same = mt[i] === kTabs[i] && (mt[i] ? mt[i]!.writes : -1) === kWrites[i];
  for (let e = 0; same && e < nBig * 8; e++) same = BIG[e] === kBig[e];
  if (UNTIL.length < count/*play*/ || mem.shared && !(UNTIL.buffer instanceof SharedArrayBuffer)/*/play*/) { UNTIL = /*play*/mem.shared ? sab(Int32Array, Math.max(64, 2 * count)) : /*/play*/new Int32Array(Math.max(64, 2 * count)); some = false; }
  else if (!same && some) { UNTIL.fill(0); some = false; }
  stable = same; sliding = same && slides;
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
    ca = x0 - gX; cb = Math.max(x0, (h0 - 1) >> 18) - gX; ya = y0 - gY; yb = Math.max(y0, (ha - 1) >> 18) - gY;
    if (ca < 0 || cb >= gW || ya < 0 || yb >= gH) {
      // Off the grid: where nothing is outside it, only the part on it (if any) is looked at.
      if (!gAll) return NaN;
      if (ca < 0) ca = 0; if (cb >= gW) cb = gW - 1; if (ya < 0) ya = 0; if (yb >= gH) yb = gH - 1;
    }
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
let C11: Col = [], BW: Col = [], BH: Col = [], BD: Col = [], BG: Col = [], BR: Col = [], FK: Col = [], PA: Col = [], KP: Col = [];
let R0 = PX, R1 = PX, R2 = PX, R4 = PX, R5 = PX, R6 = PX, R7 = PX, R9 = PX;
// The `round` and `poly` tables, where the world has outlines (`shapes`).
let rt: Table | undefined, pt: Table | undefined;

/**
 * Moves the movers of `ids` from place `from` on, as `moveAll`'s loop would, while each is one the kernel
 * moves. Returns the place of the first it does not (or `ids.length`): nothing of that one has been changed.
 * `rows` and `C` are `moveAll`'s (MOVERS.r and `moveCols`).
 */
export function boxMoves(w: World, from: number, ids: number[], rows: Int32Array[], C: Col[], index: SolidIndex): number {
  PX = C[0] as Int32Array; PY = C[1] as Int32Array; PZ = C[2] as Int32Array; VX = C[3] as Int32Array; VY = C[4] as Int32Array; VZ = C[5] as Int32Array;
  C11 = C[11]; BW = C[6]; BH = C[7]; BD = C[8]; BG = C[9]; BR = C[10]; FK = C[12]; PA = C[13]; KP = C[14];
  R0 = rows[0]; R1 = rows[1]; R2 = rows[2]; R4 = rows[4]; R5 = rows[5]; R6 = rows[6]; R7 = rows[7]; R9 = rows[9];
  rt = shapes ? w.comps.get('round') : undefined; pt = shapes ? w.comps.get('poly') : undefined;
  const R3 = rows[3], BS = C[11], tick = w.tick, until = UNTIL, slide = sliding /*play*/&& !probe.check/*/play*/, fly = stable /*play*/&& !probe.check/*/play*/;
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
    /*play*/if (lanes.run && lanes.run(0, 0, ids.length, lc(), SHARE, khz, tick, +mo, 0, oP, oV) >= 0) { miss += lanes.miss; return ids.length; }/*/play*/
    freeRun(px, py, vxs, vys, ids.length, oP, oV, mo);
    return ids.length;
  }
  let rode = '', rodeOk = true;
  for (let n = from; n < ids.length; n++) {
    if (!noSolid && R3[n] >= 0) continue;
    const pr = inP ? n + oP : R0_[n], vr = inV ? n + oV : R1_[n];
    // A run of sliders and flyers: in a loop of its own (`coast`).
    if (until[n] !== 0 && (slide || fly)) {
      /*play*/if (lanes.run) {
        const m = lanes.run(1, n, ids.length, lc(), SHARE, khz, tick, +mo | +slide << 1 | +fly << 2 | +(late && !noBody) << 3 | +flatZ << 4, gy, inP ? oP : NaN, inV ? oV : NaN);
        if (m > n) { miss += lanes.miss; n = m - 1; continue; }
      }/*/play*/
      const m = coast(n, ids.length, tick, slide, fly, late && !noBody, gy, flatZ, inP ? oP : NaN, inV ? oV : NaN);
      if (m > n) { miss += coastMiss; n = m - 1; continue; }
    }
    // A slider: along x and z at its own speed, its speed down taken away (see the top of this file).
    if (slide && until[n] > tick) {
      px[pr] = (px[pr] + by(vxs[vr])) | 0;
      // (Gravity given in the pass before the stage is taken away again; given here, it is not given at all.)
      if (!late) vys[vr] = 0;
      if (!flatZ) { const vz = vzs[vr]; if (vz) pz[pr] = (pz[pr] + by(vz)) | 0; }
      continue;
    }
    // A flyer: nothing it could reach before then, so it goes all the way (see `flight`).
    if (fly && -until[n] > tick) {
      if (late && !noBody && R4[n] >= 0) fall(vxs, vys, vzs, vr, gy);
      px[pr] = (px[pr] + by(vxs[vr])) | 0;
      py[pr] = (py[pr] + by(vys[vr])) | 0;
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
        // (A solid with `poly turned` may spin, and what stands on it goes round with it: the general way.)
        if (on !== rode) { rode = on; const pid = w.ids.get(on); rodeOk = pid === undefined || !w.has(pid, 'vel') && !(shapes && w.has(pid, 'poly')); }
        if (!rodeOk) return n;
      }
    }
    /*play*/if (sliding && until[n] > tick) { checkSlider(w, n, ids[n], index); continue; }
    if (stable && -until[n] > tick) { checkFlyer(w, n, ids[n], index); continue; }/*/play*/
    if (shapes && R7[n] >= 0) return n;
    // (Without outlines, `region` pays only for one that may become a flyer; with no solid at all, nothing is in reach.)
    const g = shapes ? region(index, n, !!rt && rt.at(ids[n]) >= 0) : !nBig && !cellsToo ? 0 : R5[n] < 0 && R6[n] < 0 ? region(index, n, false) : 1;
    if (g === 2) return n;
    const ride = full(w, n, ids[n], index, g === 0);
    until[n] = 0;
    if (ride >= 0) rested(w, n, ids[n], index, ride);
    else if (g === 0 && R5[n] < 0 && R6[n] < 0) flight(w, n, ids[n], index);
  }
  return ids.length;
}

/**
 * Moves the sliders and flyers from place n0 on while they are such (see `boxMoves`), and returns the place of the
 * first that is not. A function of its own, as `freeRun`, so that V8 compiles this loop alone. `late`: bodies take
 * their gravity here (gy); `oP`, `oV`: the offsets of rows in step with the answer, NaN where they are not.
 */
let coastMiss = 0;
function coast(n0: number, end: number, tick: number, slide: boolean, fly: boolean, late: boolean, gy: number, flatZ: boolean, oP: number, oV: number): number {
  const until = UNTIL, px = PX, py = PY, pz = PZ, vx = VX, vy = VY, vz = VZ, R0_ = R0, R1_ = R1, R4_ = R4;
  const hz = khz, inv = kinv, S = SHARE, K = KEY, KV = VAL, mo = memo, inP = oP === oP, inV = oV === oV;
  let n = n0, misses = 0;
  for (; n < end; n++) {
    const u = until[n], slider = u > tick;
    if (slider ? !slide : !(fly && -u > tick)) break;
    const pr = inP ? n + oP : R0_[n], vr = inV ? n + oV : R1_[n];
    if (!slider && late && R4_[n] >= 0) {
      // (`fall`)
      if (vx[vr] === -2147483648) vx[vr] = -2147483647;
      const y = vy[vr] + gy;
      vy[vr] = y > 2147483647 ? 2147483647 : y < -2147483647 ? -2147483647 : y;
      if (vz[vr] === -2147483648) vz[vr] = -2147483647;
    }
    // Along x, then y (a flyer; a slider's speed down is taken away), then z unless all stand still along z: as `mpart`.
    let v = vx[vr], d = 0, h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * inv), r = v - q * hz;
      if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
      d = (q + S[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    px[pr] = (px[pr] + d) | 0;
    if (slider) { if (!late) vy[vr] = 0; }
    else {
      v = vy[vr]; h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
      if (mo && K[h] === v) d = KV[h];
      else {
        let q = Math.floor(v * inv), r = v - q * hz;
        if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
        d = (q + S[r]) | 0;
        if (mo) { K[h] = v; KV[h] = d; misses++; }
      }
      py[pr] = (py[pr] + d) | 0;
    }
    if (!flatZ && (v = vz[vr]) !== 0) {
      let q = Math.floor(v * inv), r = v - q * hz;
      if (r < 0) { q--; r += hz; } else if (r >= hz) { q++; r -= hz; }
      pz[pr] = (pz[pr] + q + S[r]) | 0;
    }
  }
  coastMiss = misses;
  return n;
}

/*play*/
/**
 * Threads that share the runs of `freeRun` (job 0) and `coast` (job 1): src/lanes.ts sets `run` for `run --threads K`
 * (node only); unset otherwise, and a built game does not carry it. `run` moves the places from n0 as that loop would,
 * split over the threads, and gives the place where the loop would have stopped, or -1 where it moved nothing (a run
 * too short to be worth it, or a column not in shared memory); `miss` is then the memo's misses. The columns go in
 * `lc()`: pos x y z, vel x y z, UNTIL, then the rows of pos, vel and body by place (MOVERS.r).
 */
export const lanes: { run?: (job: number, n0: number, end: number, C: Int32Array[], S: Int8Array, hz: number, tick: number, flags: number, gy: number, oP: number, oV: number) => number; miss: number } = { miss: 0 };
const LC: Int32Array[] = [];
const lc = (): Int32Array[] => {
  LC[0] = PX; LC[1] = PY; LC[2] = PZ; LC[3] = VX; LC[4] = VY; LC[5] = VZ; LC[6] = UNTIL; LC[7] = R0; LC[8] = R1; LC[9] = R4;
  return LC;
};
/*/play*/

// How many ticks ahead `flight` looks at most.
const FLY = 32;

/**
 * After the mover at place n (id `id`) went all the way this tick, with nothing near: for how many ticks from the
 * next it is sure to meet nothing, so that its move is its tick's share of its speed and nothing else (a flyer). Its
 * speed along x and z stays; along y a body takes gravity every tick, its share of a second either way of the true
 * one. Bounds on where its corner can be after j ticks (`fly`: wider than the shares can make it, by 2 a tick) give
 * the region its box can sweep; the first tick at which any solid of the index is in that region ends the run (any
 * solid: a flyer meets nothing, round or not). Not one with friction, pace, keys, a path to follow, a `step`, an
 * outline of its own (`poly`), nor where gravity is along x or z. Marked in UNTIL as minus the tick it ends before.
 */
function flight(w: World, n: number, id: number, index: SolidIndex): void {
  const pr = R0[n], vr = R1[n], br = R2[n], bo = R4[n], body = bo >= 0;
  const vx = VX[vr], vy = VY[vr], vz = VZ[vr];
  if (R5[n] >= 0 || R6[n] >= 0 || R7[n] >= 0 || body && C11[bo] || vx === -2147483648 || vz === -2147483648) return;
  if (body && (w.gx || w.gz)) return;
  const ctrl = w.comps.get('ctrl'), nav = w.comps.get('nav');
  if (ctrl && ctrl.has(id) || nav && nav.has(id)) return;
  // A speed is per second: a tick's gravity is within 1 of gy/hz of it, and moves the corner that over hz more a tick.
  const inv = kinv, g = body ? w.gy * inv : 0, gl = (g - 1) * inv, gh = (g + 1) * inv;
  if (Math.abs(vy) + (FLY + 1) * (Math.abs(g) + 1) > 2147483647) return;
  const x = PX[pr], y = PY[pr], z = PZ[pr], sw = BW[br], sh = BH[br], sd = BD[br];
  const ux = vx * inv, uy = vy * inv, uz = vz * inv;
  let T = FLY;
  // Not near the world's edge within the run, where something would stop it.
  span(T, x, ux, 0, 0); if (SL <= -EDGE || SH >= EDGE) return;
  const l0 = SL - 1, h0 = SH + sw + 1;
  span(T, y, uy, gl, gh); if (SL <= -EDGE || SH >= EDGE) return;
  const l1 = SL - 1, h1 = SH + sh + 1;
  span(T, z, uz, 0, 0); if (SL <= -EDGE || SH >= EDGE) return;
  const l2 = SL - 1, h2 = SH + sd + 1;
  const found = look(index, l0, l1, l2, h0, h1, h2);
  for (let i = 0; i < found && T > 1; i++) {
    const r = index.box[KF[i]];
    // The first tick whose region so far has it (the regions only grow, so it is found by halves): the run is the ticks before.
    if (!within(r, T, x, y, z, ux, uy, uz, gl, gh, sw, sh, sd)) continue;
    let lo = 0, hi = T;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (within(r, m, x, y, z, ux, uy, uz, gl, gh, sw, sh, sd)) hi = m; else lo = m; }
    T = hi - 1;
  }
  if (T > 1) { UNTIL[n] = -(w.tick + 1 + T); some = true; }
}
/** Whether the box r is in the region a flyer's box can sweep over ticks 0 to j (see `flight`). */
function within(r: number[], j: number, x: number, y: number, z: number, ux: number, uy: number, uz: number, gl: number, gh: number, sw: number, sh: number, sd: number): boolean {
  span(j, x, ux, 0, 0);
  if (!(r[0] < SH + sw + 1 && r[0] + r[3] > SL - 1)) return false;
  span(j, y, uy, gl, gh);
  if (!(r[1] < SH + sh + 1 && r[1] + r[4] > SL - 1)) return false;
  span(j, z, uz, 0, 0);
  return r[2] < SH + sd + 1 && r[2] + r[5] > SL - 1;
}
// `span`'s answer: the least and most a corner can be at.
let SL = 0, SH = 0;
/**
 * The least and most a corner at p can be at over ticks 0 to j, where its speed over hz is u now and gains between gl
 * and gh a tick. Each tick's share is within 1 of the speed then over hz, so after i ticks it is no less than
 * L(i) = p + i(u − 1) + gl·i(i+1)/2 and no more than H(i) = p + i(u + 1) + gh·i(i+1)/2. Each of those is a parabola in
 * i: its least (most) over 0..j is at an end or at the whole numbers either side of its turn. Rounded outwards, and 1
 * more for the rounding of the floats.
 */
function span(j: number, p: number, u: number, gl: number, gh: number): void {
  const al = gl / 2, bl = u - 1 + gl / 2, ah = gh / 2, bh = u + 1 + gh / 2;
  let lo = Math.min(0, j * (bl + al * j)), hi = Math.max(0, j * (bh + ah * j));
  if (al > 0) { const t = -bl / (2 * al); if (t > 0 && t < j) { const f = Math.floor(t), c = f + 1; lo = Math.min(lo, f * (bl + al * f), c * (bl + al * c)); } }
  if (ah < 0) { const t = -bh / (2 * ah); if (t > 0 && t < j) { const f = Math.floor(t), c = f + 1; hi = Math.max(hi, f * (bh + ah * f), c * (bh + ah * c)); } }
  SL = Math.floor(p + lo) - 1; SH = Math.ceil(p + hi) + 1;
}

/**
 * What the mover at place n could meet this tick: the region it could sweep along the three axes (a little wider)
 * is looked at once. 0: nothing there, so it goes all the way along every axis and the sweeps need not be made. 1:
 * only boxes, which the sweeps meet. 2: hand it back to the general way, in a world with outlines that are not
 * boxes (`shapes`), where something there is round or a polygon, or the mover is round itself (`round`) and anything
 * at all is there: a circle meets a box as a box does only on its flat side, and with nothing met the two go alike.
 */
function region(index: SolidIndex, n: number, round: boolean): number {
  const pr = R0[n], vr = R1[n], br = R2[n], x = PX[pr], y = PY[pr], z = PZ[pr];
  let vy = VY[vr];
  if (R4[n] >= 0 && lateGy === lateGy) { const t = vy + lateGy; vy = t > 2147483647 ? 2147483647 : t < -2147483647 ? -2147483647 : t; }
  const dx = part(VX[vr]), dy = part(vy), dz = part(VZ[vr]);
  const l0 = Math.min(x, x + dx) - 1, l1 = Math.min(y, y + dy) - 1, l2 = Math.min(z, z + dz) - 1;
  const h0 = Math.max(x, x + dx) + BW[br] + 1, h1 = Math.max(y, y + dy) + BH[br] + 1, h2 = Math.max(z, z + dz) + BD[br] + 1;
  let got = 0;
  for (let e = 0, end = nBig * 8; e < end; e += 8) {
    if (!(l0 < BIG[e] + BIG[e + 3] && h0 > BIG[e] && l1 < BIG[e + 1] + BIG[e + 4] && h1 > BIG[e + 1] && l2 < BIG[e + 2] + BIG[e + 5] && h2 > BIG[e + 2])) continue;
    if (round || shapes && shaped(BIG[e + 7])) return 2;
    got = 1;
  }
  if (!cellsToo) return got;
  const f = flat, la = gAx === 1 ? l1 : l2, ha = gAx === 1 ? h1 : h2;
  const x0 = l0 >> 18, y0 = la >> 18;
  const ca = x0 - gX, cb = Math.max(x0, (h0 - 1) >> 18) - gX, ya = y0 - gY, yb = Math.max(y0, (ha - 1) >> 18) - gY;
  let c0 = ca, c1 = cb, r0 = ya, r1 = yb;
  if (f && gAll) { if (c0 < 0) c0 = 0; if (c1 >= gW) c1 = gW - 1; if (r0 < 0) r0 = 0; if (r1 >= gH) r1 = gH - 1; }
  if (!f || c0 < 0 || c1 >= gW || r0 < 0 || r1 >= gH) {
    // Cells off the laid-out grid, or the grid not laid out this tick: the general look.
    const found = look(index, l0, l1, l2, h0, h1, h2);
    for (let i = 0; i < found; i++) if (round || shapes && shaped(index.box[KF[i]][6])) return 2;
    return found ? 1 : got;
  }
  const at = gAt, gh = gH, ids = gIds, occ = OCC;
  /*play*/sq++;/*/play*/
  for (let cx = c0; cx <= c1; cx++) for (let cy = r0; cy <= r1; cy++) {
    const c = cx * gh + cy;
    if (!(occ[c >> 5] & (1 << (c & 31)))) continue;
    const stop = at[c + 1] * 8;
    /*play*/sc++; st += at[c + 1] - at[c];/*/play*/
    for (let e = at[c] * 8; e < stop; e += 8) {
      if (!(l0 < f[e + 2] + f[e + 5] && h0 > f[e + 2] && l1 < f[e + 3] + f[e + 6] && h1 > f[e + 3] && l2 < f[e + 4] + f[e + 7] && h2 > f[e + 4])) continue;
      if (round || shapes && shaped(ids[f[e]])) return 2;
      got = 1;
    }
  }
  return got;
}
// The index's laid-out grid, read once a tick (`boxReady`): its first cell, size, axis across x, lists and ids. And
// which of its cells hold anything, a bit each (10^5 cells in 12.5 kB, near at hand where the lists are not), kept
// for the lay-out it was made from.
let gX = 0, gY = 0, gW = 0, gH = 0, gAx = 1, gAt = new Int32Array(0), gIds: number[] = [];
let gAll = false;
let OCC = new Int32Array(0), occAt: Int32Array | undefined, occIndex: SolidIndex | undefined, occGen = -1;
function occupied(index: SolidIndex): void {
  const at = index.flatAt!;
  if (occIndex === index && occAt === at && occGen === index.flatGen) return;
  const cells = index.gw * index.gh, words = (cells + 31) >> 5;
  if (OCC.length < words) OCC = new Int32Array(words); else OCC.fill(0, 0, words);
  for (let c = 0; c < cells; c++) if (at[c + 1] > at[c]) OCC[c >> 5] |= 1 << (c & 31);
  // Whether every list of the index's cells is in the grid: then a cell outside it holds nothing.
  let held = 0;
  index.cells.forEach((list) => { held += list.length; });
  gAll = held === at[cells];
  occIndex = index; occAt = at; occGen = index.flatGen;
}

/** Whether entity `id` (-1: none) has an outline that is not a box. */
const shaped = (id: number): boolean => id >= 0 && (!!rt && rt.at(id) >= 0 || !!pt && pt.at(id) >= 0);

/**
 * After a body at place n (id `id`) came to rest on `ride` this tick, the kernel's way or the general one: whether
 * it is a slider from the next tick, and for how many (`horizon`). Not one with friction, pace, keys or a path to
 * follow, nor where gravity is not on +y alone. (A `bounce` does not stop one: what gravity gives it in a tick is
 * less than the speed below which a stop keeps nothing, `rest`.) In a world with outlines: not one that stands on
 * something round or a polygon, and if it is round itself, only a circle (as wide as high) standing with its middle
 * on the solid's top, where it meets it as a box would.
 */
export function rested(w: World, n: number, id: number, index: SolidIndex, ride: number): void {
  const pr = R0[n], vr = R1[n];
  if (!slides || VX[vr] === -2147483648 || VZ[vr] === -2147483648 || R5[n] >= 0 || R6[n] >= 0 || VY[vr] !== 0) return;
  const ctrl = w.comps.get('ctrl'), nav = w.comps.get('nav');
  if (ctrl && ctrl.has(id) || nav && nav.has(id) || C11[R4[n]] || w.has(ride, 'vel')) return;
  if (PX[pr] >= EDGE || PX[pr] <= -EDGE || PY[pr] >= EDGE || PY[pr] <= -EDGE || PZ[pr] >= EDGE || PZ[pr] <= -EDGE) return;
  let round = false;
  if (shapes) {
    if (R7[n] >= 0 || rt && rt.at(ride) >= 0 || pt && pt.at(ride) >= 0) return;
    round = !!rt && rt.at(id) >= 0;
    if (round && BW[R2[n]] !== BH[R2[n]]) return;
  }
  const t = horizon(index, n, ride, round);
  if (t > 1) { UNTIL[n] = w.tick + 1 + t; some = true; }
}

/**
 * The general move of the box mover at place n (id `id`), as `moveAll` does it for one in a world the kernel
 * takes: swept along x, y and z among the index's boxes, what stops it takes its speed (or turns it round, or
 * bounces it), friction, the world's edge. The entity it now stands on (a body that landed), or -1.
 */
function full(w: World, n: number, id: number, index: SolidIndex, open = false): number {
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
    let to = open ? free : sweep(index, a, d, at0, size, free, l0, l1, l2, h0, h1, h2), on = open ? -1 : sRide;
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
function horizon(index: SolidIndex, n: number, ride: number, round: boolean): number {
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
      // A circle: its middle (doubled) no further out than the top's ends, so that it stands on the flat of it.
      if (round) {
        const c = 2 * x + sw;
        if (c < 2 * r[0] || c > 2 * (r[0] + r[3])) return 0;
        if (mx) t = Math.min(t, Math.floor((c - 2 * r[0]) / (2 * mx)), Math.floor((2 * (r[0] + r[3]) - c) / (2 * mx)));
      }
    }
  }
  // A round one that stops slow is asked, a step of its speed further along x, whether it is wedged (`wedged` in
  // src/round.ts): that look reaches a tick ahead of where it is, so one tick fewer.
  return under ? Math.max(0, round ? t - 1 : t) : 0;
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
function checkFlyer(w: World, n: number, id: number, index: SolidIndex): void {
  const pr = R0[n], vr = R1[n], bo = R4[n];
  let vy = VY[vr];
  if (bo >= 0 && lateGy === lateGy) vy = Math.max(-2147483647, Math.min(2147483647, vy + lateGy));
  const vx = VX[vr], vz = VZ[vr], sx = (PX[pr] + part(vx)) | 0, sy = (PY[pr] + part(vy)) | 0, sz = (PZ[pr] + part(vz)) | 0;
  full(w, n, id, index);
  if (PX[pr] !== sx || PY[pr] !== sy || PZ[pr] !== sz || VX[vr] !== vx || VY[vr] !== vy || VZ[vr] !== vz || bo >= 0 && (BG[bo] !== 0 || BR[bo] !== '')) {
    throw new Error(`cache check failed at tick ${w.tick}: flyer ${w.names[id]} moved to ${PX[pr]},${PY[pr]},${PZ[pr]} the general way, ${sx},${sy},${sz} as a flyer`);
  }
}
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
