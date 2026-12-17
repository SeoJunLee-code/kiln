// One share of the kernel's plain runs (`freeRun`, `coast` in src/kernel.ts), as a thread of `run --threads K` moves
// it (src/lanes.ts): the same arithmetic over the places [a, b), reading and writing the columns in shared memory.
// Each place is one entity's own rows, so the shares touch nothing in common, and any split gives the values one
// thread gives (tests/lanes.test.ts holds the hash). Node only; a built game does not carry it.
//
// Run as a worker (`workerData.lane`), it waits for a job on the control block (`CT`), does its share and counts
// itself done. The main thread runs share 0 with the same functions.
import { isMainThread, parentPort, receiveMessageOnPort, workerData } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';

/** The control block's places (an Int32Array over a SharedArrayBuffer). */
export const GEN = 0, DONE = 1, JOB = 2, N0 = 3, END = 4, HZ = 5, TICK = 6, FLAGS = 7, OP = 8, OV = 9, EPOCH = 10, BIND = 11, MISS = 12, LANES = 13, STOP = 14, FAIL = 15;
/** FLAGS: the memo is on; (coast) a body takes gravity here; all stand still along z; rows of pos, vel in step. */
export const MO = 1, LATE = 8, FLATZ = 16, INP = 32, INV = 64;

const EDGE = 30000 * 65536;
const NONE = new Int32Array(0);
let PX = NONE, PY = NONE, PZ = NONE, VX = NONE, VY = NONE, VZ = NONE, UN = NONE, R0 = NONE, R1 = NONE, R4 = NONE;
let S = new Int8Array(0), hz = 1, inv = 1;
// The memo of `mpart` (src/kernel.ts), this thread's own: it only saves time. Cleared when the shares change (EPOCH).
const KEY = new Int32Array(4096), VAL = new Int32Array(4096);
let seen = -1;

/** The columns (as `lc()` in src/kernel.ts gives them) and this tick's shares, for the calls that follow. */
export function bind(C: Int32Array[], shares: Int8Array, rate: number): void {
  PX = C[0]; PY = C[1]; PZ = C[2]; VX = C[3]; VY = C[4]; VZ = C[5]; UN = C[6]; R0 = C[7]; R1 = C[8]; R4 = C[9];
  S = shares;
  if (hz !== rate) { hz = rate; inv = 1 / rate; }
}

const memo = (epoch: number): void => {
  if (seen !== epoch) { KEY.fill(0); VAL.fill(0); seen = epoch; }
};

/** `freeRun` over places [a, b): rows a + oP (pos), a + oV (vel). Gives the memo's misses. */
export function free(a: number, b: number, oP: number, oV: number, mo: boolean, epoch: number): number {
  if (mo) memo(epoch);
  const px = PX, py = PY, vx = VX, vy = VY, h0 = hz, iv = inv, Sh = S, K = KEY, KV = VAL;
  let misses = 0;
  for (let n = a; n < b; n++) {
    const pr = n + oP, vr = n + oV;
    let v = vx[vr], d = 0, h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * iv), r = v - q * h0;
      if (r < 0) { q--; r += h0; } else if (r >= h0) { q++; r -= h0; }
      d = (q + Sh[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    let x = px[pr] + d;
    if (x >= EDGE) { if (v > 0) vx[vr] = 0; x = EDGE; } else if (x <= -EDGE) { if (v < 0) vx[vr] = 0; x = -EDGE; }
    px[pr] = x;
    v = vy[vr]; h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * iv), r = v - q * h0;
      if (r < 0) { q--; r += h0; } else if (r >= h0) { q++; r -= h0; }
      d = (q + Sh[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    let y = py[pr] + d;
    if (y >= EDGE) { if (v > 0) vy[vr] = 0; y = EDGE; } else if (y <= -EDGE) { if (v < 0) vy[vr] = 0; y = -EDGE; }
    py[pr] = y;
  }
  return misses;
}

/**
 * `coast` over places [a, b), every one of which is a slider or a flyer this tick (src/lanes.ts looked: UN[n] > tick
 * a slider, else a flyer). Gives the memo's misses.
 */
export function coastRange(a: number, b: number, tick: number, flags: number, gy: number, oP: number, oV: number, epoch: number): number {
  const mo = (flags & MO) !== 0, late = (flags & LATE) !== 0, flatZ = (flags & FLATZ) !== 0, inP = (flags & INP) !== 0, inV = (flags & INV) !== 0;
  if (mo) memo(epoch);
  const until = UN, px = PX, py = PY, pz = PZ, vx = VX, vy = VY, vz = VZ, R0_ = R0, R1_ = R1, R4_ = R4;
  const h0 = hz, iv = inv, Sh = S, K = KEY, KV = VAL;
  let misses = 0;
  for (let n = a; n < b; n++) {
    const slider = until[n] > tick;
    const pr = inP ? n + oP : R0_[n], vr = inV ? n + oV : R1_[n];
    if (!slider && late && R4_[n] >= 0) {
      if (vx[vr] === -2147483648) vx[vr] = -2147483647;
      const y = vy[vr] + gy;
      vy[vr] = y > 2147483647 ? 2147483647 : y < -2147483647 ? -2147483647 : y;
      if (vz[vr] === -2147483648) vz[vr] = -2147483647;
    }
    let v = vx[vr], d = 0, h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
    if (mo && K[h] === v) d = KV[h];
    else {
      let q = Math.floor(v * iv), r = v - q * h0;
      if (r < 0) { q--; r += h0; } else if (r >= h0) { q++; r -= h0; }
      d = (q + Sh[r]) | 0;
      if (mo) { K[h] = v; KV[h] = d; misses++; }
    }
    px[pr] = (px[pr] + d) | 0;
    if (slider) { if (!late) vy[vr] = 0; }
    else {
      v = vy[vr]; h = (v ^ (v >> 12) ^ (v >> 24)) & 4095;
      if (mo && K[h] === v) d = KV[h];
      else {
        let q = Math.floor(v * iv), r = v - q * h0;
        if (r < 0) { q--; r += h0; } else if (r >= h0) { q++; r -= h0; }
        d = (q + Sh[r]) | 0;
        if (mo) { K[h] = v; KV[h] = d; misses++; }
      }
      py[pr] = (py[pr] + d) | 0;
    }
    if (!flatZ && (v = vz[vr]) !== 0) {
      let q = Math.floor(v * iv), r = v - q * h0;
      if (r < 0) { q--; r += h0; } else if (r >= h0) { q++; r -= h0; }
      pz[pr] = (pz[pr] + q + Sh[r]) | 0;
    }
  }
  return misses;
}

/** Share j of K of the places [n0, end): its first place. */
export const cut = (n0: number, end: number, j: number, k: number): number => n0 + Math.floor(((end - n0) * j) / k);

/** For tests only (tests/lanes.test.ts): lane 1 fails at start, or at its job `job` by throwing or by ending at once. */
export type Fault = { how: 'start' | 'throw' | 'exit'; job?: number };

// How many times a thread looks for the next job before it sleeps until woken (a tick can ask more than once).
const SPIN = 20000;

if (!isMainThread && workerData?.lane) {
  const { ct, f, ss, port, lane, fault } = workerData as { ct: SharedArrayBuffer; f: SharedArrayBuffer; ss: SharedArrayBuffer; port: MessagePort; lane: number; fault?: Fault };
  const CT = new Int32Array(ct), F = new Float64Array(f), SS = new Int8Array(ss);
  let gen = Atomics.load(CT, GEN), bound = -1, cols: Int32Array[] = [], jobs = 0;
  if (fault?.how === 'start') throw new Error(`lane ${lane}: a fault asked for by a test, at start`);
  parentPort!.postMessage('ready');
  for (;;) {
    let g = Atomics.load(CT, GEN);
    for (let i = 0; g === gen && i < SPIN; i++) g = Atomics.load(CT, GEN);
    while (g === gen) { Atomics.wait(CT, GEN, gen); g = Atomics.load(CT, GEN); }
    gen = g;
    if (CT[STOP]) break;
    // A test's fault: ending at once says nothing (as running out of memory would); throwing is caught below.
    const faulty = fault !== undefined && ++jobs === fault.job;
    if (faulty && fault.how === 'exit') process.exit(3);
    // A share that throws ends this thread, but first says so in FAIL: the main thread is blocked in its wait for
    // DONE and sees no event until it returns, so it looks at FAIL there and stops waiting (src/lanes.ts).
    try {
      if (faulty) throw new Error(`lane ${lane}: a fault asked for by a test, at job ${jobs}`);
      // The columns grew, or are other columns: the main thread posted them before it asked (receiveMessageOnPort).
      while (bound !== CT[BIND]) {
        const m = receiveMessageOnPort(port);
        if (m) { bound = m.message.gen; cols = m.message.cols; }
      }
      const job = CT[JOB], n0 = CT[N0], end = CT[END], k = CT[LANES], rate = CT[HZ];
      bind(cols, SS, rate);
      const a = cut(n0, end, lane, k), b = cut(n0, end, lane + 1, k), flags = CT[FLAGS];
      const misses = job === 0 ? free(a, b, CT[OP], CT[OV], (flags & MO) !== 0, CT[EPOCH]) : coastRange(a, b, CT[TICK], flags, F[0], CT[OP], CT[OV], CT[EPOCH]);
      if (misses) Atomics.add(CT, MISS, misses);
    } catch (e) {
      Atomics.store(CT, FAIL, lane);
      Atomics.notify(CT, DONE);
      throw e;
    }
    Atomics.add(CT, DONE, 1);
    Atomics.notify(CT, DONE);
  }
}
