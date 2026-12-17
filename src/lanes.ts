// Parallel simulation inside a tick, opt-in: `kiln run --threads K` (and bench/crowd.ts --threads K). Node only;
// without it nothing here is loaded and the step is the one-thread code, unchanged. A built game does not carry it,
// and the browser stays on one thread (shared memory there needs the page to be cross-origin isolated).
//
// What is split: the kernel's plain runs (src/kernel.ts, `freeRun` and `coast`), where each mover is whole-number
// arithmetic on its own rows. The number columns are made in shared memory (`mem.shared` in src/store.ts); a run
// of places is cut into K shares, the main thread moves the first and K-1 workers (src/lane.ts) the others, and
// the main thread waits on a counter (Atomics) before it goes on. So the same rows get the same values as on one
// thread, and the hash is the same (tests/lanes.test.ts, on three OSes). The memo of shares is each thread's own.
// Columns that grew are new arrays: they are posted to the workers before the job that needs them.
import { Worker, MessageChannel } from 'node:worker_threads';
import type { MessagePort } from 'node:worker_threads';
import { lanes } from './kernel.ts';
import { mem } from './store.ts';
import { BIND, DONE, END, EPOCH, FLAGS, FLATZ, GEN, HZ, INP, INV, JOB, LANES, LATE, MISS, MO, N0, OP, OV, STOP, TICK, bind, coastRange, cut, free } from './lane.ts';

const CT = new Int32Array(new SharedArrayBuffer(64 * 4));
const F = new Float64Array(new SharedArrayBuffer(8 * 8));
const SS = new Int8Array(new SharedArrayBuffer(1024));
const EMPTY = new Int32Array(new SharedArrayBuffer(0));
let workers: Worker[] = [], ports: MessagePort[] = [];
let k = 1, min = 2048, bindGen = 0, epoch = 0, rate = 0;
const USE: Int32Array[] = new Array(10).fill(EMPTY), SENT: Int32Array[] = new Array(10).fill(EMPTY);

const shared = (c: Int32Array): boolean => c.buffer instanceof SharedArrayBuffer;

/**
 * Moves the places from n0 as the kernel's loop would, over the threads (see `lanes` in src/kernel.ts). Job 0:
 * `freeRun` over [n0, end). Job 1: `coast` from n0 to the first place that is not a slider or flyer.
 */
function run(job: number, n0: number, end: number, C: Int32Array[], S: Int8Array, hz: number, tick: number, flags: number, gy: number, oP: number, oV: number): number {
  if (job === 1) {
    // Where `coast` would stop: looked at first, so that no thread moves a place the loop would not.
    const until = C[6], slide = (flags & 2) !== 0, fly = (flags & 4) !== 0;
    let m = n0;
    for (; m < end; m++) { const u = until[m]; if (u > tick ? !slide : !(fly && -u > tick)) break; }
    end = m;
  }
  if (end - n0 < min) return -1;
  const inP = oP === oP, inV = oV === oV, late = (flags & LATE) !== 0, flatZ = (flags & FLATZ) !== 0;
  // The columns this job reads; one it does not is not posted (it may not be in shared memory).
  for (let i = 0; i < 10; i++) {
    const need = i === 0 || i === 1 || i === 3 || i === 4 || job === 1 && (i === 6 || (i === 2 || i === 5) && !flatZ || i === 5 && late || i === 7 && !inP || i === 8 && !inV || i === 9 && late);
    const c = C[i];
    if (need && !shared(c)) return -1;
    USE[i] = need ? c : EMPTY;
  }
  let changed = false;
  for (let i = 0; i < 10; i++) if (USE[i] !== SENT[i]) { changed = true; SENT[i] = USE[i]; }
  if (changed) {
    bindGen++;
    const cols = SENT.slice();
    for (const p of ports) p.postMessage({ gen: bindGen, cols });
    CT[BIND] = bindGen;
  }
  // This tick's shares, and a new epoch for the memos where they changed.
  let same = rate === hz;
  for (let r = 0; same && r < hz; r++) same = SS[r] === S[r];
  if (!same) { for (let r = 0; r < hz; r++) SS[r] = S[r]; rate = hz; epoch++; }
  const fl = flags & (MO | LATE | FLATZ) | (inP ? INP : 0) | (inV ? INV : 0), p = inP ? oP : 0, v = inV ? oV : 0;
  CT[JOB] = job; CT[N0] = n0; CT[END] = end; CT[HZ] = hz; CT[TICK] = tick; CT[FLAGS] = fl; CT[OP] = p; CT[OV] = v; CT[EPOCH] = epoch; CT[LANES] = k;
  F[0] = gy;
  Atomics.store(CT, DONE, 0);
  Atomics.store(CT, MISS, 0);
  Atomics.add(CT, GEN, 1);
  Atomics.notify(CT, GEN);
  bind(USE, SS, hz);
  const b = cut(n0, end, 1, k);
  const own = job === 0 ? free(n0, b, p, v, (fl & MO) !== 0, epoch) : coastRange(n0, b, tick, fl, gy, p, v, epoch);
  for (let d = Atomics.load(CT, DONE), i = 0; d < k - 1; d = Atomics.load(CT, DONE)) if (++i > 4096) Atomics.wait(CT, DONE, d, 1);
  lanes.miss = own + Atomics.load(CT, MISS);
  return end;
}

/**
 * Moves the kernel's plain runs over `threads` threads from now on (1: one thread, as without this). Call it before
 * the world is made: only columns made after it are in shared memory (others are moved on one thread). `least`:
 * a run shorter than this many places stays on one thread (tests set 1 to split every run).
 */
export async function useThreads(threads: number, least = 2048): Promise<void> {
  await stopThreads();
  min = Math.max(1, least);
  if (!(threads > 1)) return;
  k = threads | 0;
  mem.shared = true;
  CT.fill(0);
  SENT.fill(EMPTY);
  bindGen = 0; rate = 0; epoch++;
  for (let j = 1; j < k; j++) {
    const { port1, port2 } = new MessageChannel();
    const w = new Worker(new URL('./lane.ts', import.meta.url), { workerData: { ct: CT.buffer, f: F.buffer, ss: SS.buffer, port: port2, lane: j }, transferList: [port2] });
    workers.push(w); ports.push(port1);
  }
  await Promise.all(workers.map((w) => new Promise<void>((ok, fail) => { w.once('message', () => ok()); w.once('error', fail); })));
  for (const w of workers) w.unref();
  lanes.run = run;
}

/** Back to one thread: the workers end, and columns made from now on are not shared. */
export async function stopThreads(): Promise<void> {
  lanes.run = undefined;
  mem.shared = false;
  k = 1;
  if (!workers.length) return;
  Atomics.store(CT, STOP, 1);
  Atomics.add(CT, GEN, 1);
  Atomics.notify(CT, GEN);
  await Promise.all(workers.map((w) => w.terminate()));
  for (const p of ports) p.close();
  workers = []; ports = [];
}
