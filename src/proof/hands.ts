// The threads that play a game's cases (hand.ts), a job at a time each. A thread that gets no tick done for a while
// hangs (a change can make a script loop for ever, and loops.ts counts only the script's own loops): it is ended, and
// another takes its place.
import { Worker } from 'node:worker_threads';
import type { Job, Reply } from './hand.ts';

const now = (): number => performance.timeOrigin + performance.now();
export class Hands {
  private busy = new Map<Worker, (r?: Reply) => void>();
  private beats = new Map<Worker, Int32Array>();
  private free: Worker[] = [];
  private wait: ((w: Worker) => void)[] = [];
  private closing: Promise<number>[] = [];
  private n = 0;
  private id = 0;
  private closed = false;
  private data: { dir: string; tmp: string };
  /** How many times longer than on an idle machine a thread may be silent before it counts as hanging. */
  private slow: number;
  constructor(dir: string, tmp: string, threads: number, slow = 1) { this.data = { dir, tmp }; this.slow = slow; for (let i = 0; i < threads; i++) this.add(); }
  private add(): void {
    const beat = new Int32Array(new SharedArrayBuffer(4)), w = new Worker(new URL('./hand.ts', import.meta.url), { workerData: { ...this.data, n: this.n++, beat }, stdout: true, stderr: true });
    this.beats.set(w, beat);
    w.on('message', (r: Reply) => this.busy.get(w)?.(r));
    w.on('error', () => this.busy.get(w)?.());
    this.give(w);
  }
  private give(w: Worker): void { const f = this.wait.shift(); if (f) f(w); else this.free.push(w); }
  /** The answer, or nothing: the thread hung, or it is closed. `quiet`: ms without a tick that count as hanging. */
  async do(j: Omit<Job, 'id'>, quiet = 1000): Promise<Reply | undefined> {
    if (this.closed) return undefined;
    const w = this.free.pop() ?? (await new Promise<Worker>((ok) => this.wait.push(ok))), beat = this.beats.get(w)!;
    if (this.closed) return undefined;
    // It waited for a thread until its time was up.
    if (now() > j.until) { this.give(w); return { id: -1, played: [], late: true }; }
    return new Promise((ok) => {
      let last = Atomics.load(beat, 0), since = now();
      const end = (r?: Reply): void => {
        clearInterval(timer);
        this.busy.delete(w);
        if (r) this.give(w); else { this.beats.delete(w); this.closing.push(w.terminate()); if (!this.closed) this.add(); }
        ok(r);
      };
      const timer = setInterval(() => { const n = Atomics.load(beat, 0); if (n !== last || n === 0) { last = n; since = now(); } else if (now() - since > quiet * this.slow) end(); }, 50);
      this.busy.set(w, end);
      w.postMessage({ ...j, id: this.id++ });
    });
  }
  async close(): Promise<void> {
    this.closed = true;
    for (const f of [...this.busy.values()]) f();
    for (const f of this.wait.splice(0)) f(undefined as never);
    for (const w of this.beats.keys()) this.closing.push(w.terminate());
    await Promise.all(this.closing);
  }
}
