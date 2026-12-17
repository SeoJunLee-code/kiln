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
import { BIND, DONE, END, EPOCH, FAIL, FLAGS, FLATZ, GEN, HZ, INP, INV, JOB, LANES, LATE, MISS, MO, N0, OP, OV, STOP, TICK, bind, coastRange, cut, free } from './lane.ts';
import type { Fault } from './lane.ts';

const CT = new Int32Array(new SharedArrayBuffer(64 * 4));
const F = new Float64Array(new SharedArrayBuffer(8 * 8));
const SS = new Int8Array(new SharedArrayBuffer(1024));
const EMPTY = new Int32Array(new SharedArrayBuffer(0));
/**
 * The most threads `run --threads K` takes. A fixed number, not the machine's cores, so that the same command is
 * taken or refused on every machine (the hash does not depend on K); past the cores more threads only cost (each is
 * a V8 of its own, megabytes and milliseconds to start), and 256 is past the cores of any machine this runs on.
 */
export const MOST = 256;
/**
 * The shortest run that is split by default: under it, the wait for the threads costs more than they save. Measured
 * 2026-12-17 (bench/crowd.ts --least N, 4 cores; PR #214): a higher bar (8,192 to 65,536) loses the gain of `fall` at
 * 30,000 to 100,000 movers and of `drift` from 4,000. The cost of this bar is `fall` with fewer movers: at 4 threads,
 * 4,000 / 10,000 / 20,000 movers run 120 / 85 / 34% slower than one thread (verifier, PR #214). That loss is the wait
 * and wake of each split, not the shared columns: with a bar of 65,536 it is gone. (Threads on with nothing split
 * measured 5 to 15% slower for `fall` and `floor3d` on a loaded machine.) A separate bar for `coast` is left open.
 */
export const LEAST = 2048;

let workers: Worker[] = [], ports: MessagePort[] = [];
let k = 1, min = LEAST, bindGen = 0, epoch = 0, rate = 0, patience = 30000;
// A thread that ended or threw between jobs (its 'exit' or 'error' event), and the ends of threads let go after one failed.
let lost: Error | undefined, ending: Promise<unknown> = Promise.resolve();
/** How many runs, and places in them, went over the threads, all told (tests look that the split happened). */
export const tally = { runs: 0, places: 0 };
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
  if (lost) broke(lost.message);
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
  // Spin, then sleep a millisecond at a time. A thread whose share threw says so in FAIL; one that ended without a
  // word (out of memory, ended from outside) is given up on after `patience` sleeps with no thread done.
  for (let d = Atomics.load(CT, DONE), i = 0, idle = 0; d < k - 1;) {
    if (++i > 4096) {
      if (Atomics.load(CT, FAIL)) broke(`thread ${Atomics.load(CT, FAIL)} failed in its share of a run`);
      if (Atomics.wait(CT, DONE, d, 1) === 'timed-out' && ++idle > patience) broke(`no thread finished its share in ${patience} ms`);
    }
    const e = Atomics.load(CT, DONE);
    if (e !== d) { d = e; idle = 0; }
  }
  lanes.miss = own + Atomics.load(CT, MISS);
  tally.runs++; tally.places += end - n0;
  return end;
}

/**
 * A thread failed: back to one thread at once (the threads are ended; `stopThreads` waits for them), and the tick
 * that asked fails. The world it was stepping is half a tick on and is not to be used.
 */
function broke(why: string): never {
  const ws = workers, ps = ports;
  off();
  Atomics.store(CT, STOP, 1);
  Atomics.add(CT, GEN, 1);
  Atomics.notify(CT, GEN);
  ending = Promise.allSettled(ws.map((w) => w.terminate()));
  for (const p of ps) p.close();
  throw new Error(`--threads: ${why}; back to one thread`);
}

const off = (): void => { lanes.run = undefined; mem.shared = false; k = 1; workers = []; ports = []; lost = undefined; };

/** Why `threads` is not a number of threads to use, or undefined if it is one (a whole number from 1 to MOST). */
export const badThreads = (threads: number): string | undefined =>
  Number.isSafeInteger(threads) && threads >= 1 && threads <= MOST ? undefined : `threads must be a whole number from 1 to ${MOST}, not ${threads}`;

/**
 * Moves the kernel's plain runs over `threads` threads from now on (1: one thread, as without this). Call it before
 * the world is made: only columns made after it are in shared memory (others are moved on one thread). `least`:
 * a run shorter than this many places stays on one thread (tests set 1 to split every run). `test`: for tests, how
 * many idle milliseconds the main thread waits for a thread that ended without a word, and a fault to put in lane 1.
 * Throws for a bad number of threads, and if a thread fails to start (then it is one thread again).
 */
export async function useThreads(threads: number, least = LEAST, test?: { patience?: number; fault?: Fault }): Promise<void> {
  const bad = badThreads(threads);
  if (bad) throw new RangeError(bad);
  await stopThreads();
  min = Math.max(1, least);
  patience = test?.patience ?? 30000;
  if (threads === 1) return;
  k = threads;
  mem.shared = true;
  CT.fill(0);
  SENT.fill(EMPTY);
  bindGen = 0; rate = 0; epoch++;
  try {
    for (let j = 1; j < k; j++) {
      const { port1, port2 } = new MessageChannel();
      const w = new Worker(new URL('./lane.ts', import.meta.url), { workerData: { ct: CT.buffer, f: F.buffer, ss: SS.buffer, port: port2, lane: j, fault: j === 1 ? test?.fault : undefined }, transferList: [port2] });
      workers.push(w); ports.push(port1);
      // Seen between ticks (the next run fails at once) or after the run; a share that throws also sets FAIL.
      w.on('error', (e) => { if (workers.includes(w)) lost ??= e; });
      w.on('exit', (code) => { if (workers.includes(w)) lost ??= new Error(`thread ${j} ended (code ${code})`); });
    }
    await Promise.all(workers.map((w) => new Promise<void>((ok, fail) => {
      w.once('message', () => ok());
      w.once('error', fail);
      w.once('exit', (code) => fail(new Error(`a thread ended before it was ready (code ${code})`)));
    })));
  } catch (e) {
    await stopThreads();
    throw e;
  }
  for (const w of workers) w.unref();
  lanes.run = run;
}

/** Back to one thread: the workers end, and columns made from now on are not shared. */
export async function stopThreads(): Promise<void> {
  const ws = workers, ps = ports;
  off();
  if (ws.length) {
    Atomics.store(CT, STOP, 1);
    Atomics.add(CT, GEN, 1);
    Atomics.notify(CT, GEN);
    await Promise.all(ws.map((w) => w.terminate()));
    for (const p of ps) p.close();
  }
  await ending;
}
