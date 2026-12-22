// Threads for the engine's commands, two ways:
// - one command in a thread of its own (workerData {cmd, args}: the MCP server, mcp.ts). Node
//   keeps an imported module for as long as the thread lives, so a long-lived server that
//   imported a game's scripts itself would go on running the first version of a script after
//   the file had changed.
// - a few threads that take jobs (workerData {hand: true}): the ways of solve's plan side by
//   side, fuzz's runs and vary's variants shared out (a command too, for a caller that wants one). Each thread loads
//   a scene's scripts and physics backend itself, as the command does, once per scene.
// A job's answer never depends on how many threads there are: the caller puts the answers back
// in the order one thread would have given them (solve: solvePick, the first success in the
// order of the plan; fuzz: the order of the runs). `test DIR` is not shared out: 2026-12-03,
// test examples/ took 1.27-1.32 s one after another and 1.34-1.48 s on 4 threads (34 scenes of
// about 30 ms each; a thread takes 0.1-0.3 s to start).
import { availableParallelism, loadavg } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { format } from 'node:util';
import type { CmdArgs } from './commands.ts';
import type { FuzzOptions, FuzzRuns } from './fuzz.ts';
import type { VaryJob } from './vary.ts';
import { KilnFail } from './scene.ts';
import type { Diag } from './scene.ts';
import type { Mods } from './run.ts';
import { betterRace, raceTry } from './racer.ts';
import type { RaceJob, Raced } from './racer.ts';
import { solve, solvePick, solvePlan, solveTry } from './solve.ts';
import type { SolveOptions, SolvePlan, SolveResult } from './solve.ts';

/** What a thread is given to do. `text` is what it runs; `modsText` (default `text`) is the scene whose scripts and backend it loads. */
export type Job =
  | { kind: 'solve'; text: string; modsText?: string; file: string; opts: Omit<SolveOptions, 'mods'>; index: number; plan: SolvePlan }
  | { kind: 'fuzz'; text: string; file: string; opts: Omit<FuzzOptions, 'mods' | 'explain'>; runs: number[]; began: number; again: boolean }
  | { kind: 'race'; text: string; modsText: string; file: string; job: RaceJob }
  | VaryJob
  | { kind: 'command'; cmd: string; args: CmdArgs };

/**
 * How many threads to use for `jobs` jobs: what was asked, else one per job up to the cores this
 * machine has free (its cores less the load of the last minute; Windows reports no load). Threads
 * on a machine that is busy already slow down the one whose answer is waited for: proof level 2,
 * solved by its first way, took 4.7 s alone and 8.8 s beside three more ways at a load of 5 on 4
 * cores (2026-12-03). The number of threads never changes an answer, only how soon it comes.
 */
export const threadsFor = (jobs: number, asked?: number): number =>
  Math.max(1, Math.min(jobs, asked ?? Math.max(1, Math.round(availableParallelism() - loadavg()[0]))));

/** One thread that does one job at a time. stop() ends it at once, whatever it is doing. */
export class Hand {
  private w: Worker;
  private wait?: { ok: (v: unknown) => void; fail: (e: Error) => void };
  private stopped = false;
  constructor() {
    this.w = new Worker(new URL(import.meta.url), { workerData: { hand: true } });
    this.w.on('message', (m: { ok: boolean; value?: unknown; error?: { message: string; stack?: string; diags?: Diag[] } }) => {
      const w = this.wait;
      this.wait = undefined;
      if (!w) return;
      if (m.ok) return w.ok(m.value);
      // What a job threw is thrown here again, as it would have been in this thread.
      const e = m.error!.diags ? new KilnFail(m.error!.diags) : new Error(m.error!.message);
      if (m.error!.stack) e.stack = m.error!.stack;
      w.fail(e);
    });
    const lost = (why: string): void => {
      const w = this.wait;
      this.wait = undefined;
      if (w) w.fail(new Error(this.stopped ? 'stopped' : why));
    };
    this.w.on('error', (e: Error) => lost(`a thread crashed: ${e.message.split('\n')[0]}`));
    this.w.on('exit', (code) => lost(`a thread stopped without an answer, exit ${code} (a script must not end the process)`));
  }
  do<T>(job: Job): Promise<T> {
    if (this.wait) throw new Error('a hand does one job at a time');
    return new Promise<T>((ok, fail) => {
      this.wait = { ok: ok as (v: unknown) => void, fail };
      this.w.postMessage(job);
    });
  }
  stop(): void {
    this.stopped = true;
    void this.w.terminate();
  }
}

/**
 * Every job on `threads` threads, each to the first that is free; the answers in the order of the
 * jobs. This thread is one of them when given `here` (how to do a job in it): it starts on a job
 * while the others are still starting (0.1-0.3 s each).
 */
export async function shareOut<T>(jobs: Job[], threads: number, here?: (job: Job) => Promise<T>): Promise<T[]> {
  const out: T[] = new Array(jobs.length), n = Math.min(threads, jobs.length);
  const hands = Array.from({ length: here ? n - 1 : n }, () => new Hand());
  let next = 0;
  const take = async (doIt: (job: Job) => Promise<T>): Promise<void> => {
    while (next < jobs.length) {
      const i = next++;
      out[i] = await doIt(jobs[i]);
    }
  };
  try {
    await Promise.all([...hands.map((h) => take((j) => h.do<T>(j))), ...(here ? [take(here)] : [])]);
  } finally {
    for (const h of hands) h.stop();
  }
  return out;
}

/**
 * solve with the ways of its plan side by side, in the order of the plan: the first way in this
 * thread (nothing comes before it, so it is never work thrown away, and the other threads start
 * meanwhile), each other way on the first free thread. Every answer that comes in is given to
 * solvePick, so the answer is the first success in the order of the plan, never the first to
 * finish: the same as `solve` gives, to the letter, as long as no way is cut short by the clock.
 * Ways that can no longer matter (solvePick's `drop`) are stopped, or never started; once the
 * answer stands, every thread is stopped. The budget is the wall clock of the whole search: each
 * way may use all of what is left of it when it starts (one after another, the clock plan gives
 * each a share). One thread, or a plan of one way: `solve` itself, in this thread. `started`, when
 * given, is told the number of each way as it starts (for tests).
 */
export async function solveInThreads(text: string, opts: SolveOptions & { file: string }, threads: number, modsText = text, started?: number[]): Promise<SolveResult> {
  const plan = solvePlan(text, opts), n = plan.tries.length;
  if (threads <= 1 || n <= 1) return solve(text, opts);
  const { mods: _mods, ...plain } = opts;
  const results: (SolveResult | null)[] = plan.tries.map(() => null);
  const began = performance.now(), budget = opts.budgetMs;
  const left = (): number | undefined => (budget === undefined ? undefined : budget - (performance.now() - began));
  const running = new Map<number, Hand>(), idle: Hand[] = [];
  let next = 1, ended = false, first = true, timer: ReturnType<typeof setTimeout> | undefined;
  return new Promise<SolveResult>((resolve, reject) => {
    const end = (r: SolveResult | Error): void => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      for (const h of [...running.values(), ...idle]) h.stop();
      if (r instanceof Error) reject(r); else resolve(r);
    };
    // The answers one thread would have had: a way that finished before an earlier one made it
    // needless (a later round of a hold that has run out of inputs) is left out, or the states
    // of a failure would count it with several threads and not with one.
    const kept = (): (SolveResult | null)[] => {
      const k: (SolveResult | null)[] = plan.tries.map(() => null);
      for (let i = 0; i < n; i++) if (results[i] && !solvePick(plan, k, opts).drop.includes(i)) k[i] = results[i];
      return k;
    };
    const over = (): void => end(solvePick(plan, kept(), opts, true).result!);
    // What an answer decides; in rounds, a way cut short by the clock ends the search, as it does one after another.
    const heard = (r: SolveResult): void => {
      const picked = solvePick(plan, kept(), opts, plan.rounds && r.end === 'time');
      if (picked.done) end(picked.result!); else fill();
    };
    const fill = (): void => {
      if (ended) return;
      const drop = solvePick(plan, kept(), opts).drop;
      for (const [i, h] of running) if (drop.includes(i)) { running.delete(i); h.stop(); }
      // This thread does the first way; the others take the rest.
      while (running.size < threads - (first ? 1 : 0) && next < n) {
        const i = next, time = left();
        if (drop.includes(i)) { next++; continue; }
        if (time !== undefined && time < 1) break;
        next++;
        started?.push(i);
        const h = idle.pop() ?? new Hand();
        running.set(i, h);
        h.do<SolveResult>({ kind: 'solve', text, modsText, file: opts.file, opts: { ...plain, budgetMs: time }, index: i, plan }).then((r) => {
          if (ended || running.get(i) !== h) return;
          running.delete(i);
          idle.push(h);
          results[i] = r;
          heard(r);
        }, (e: Error) => { if (!ended && running.get(i) === h) end(e); });
      }
      // Nothing running and nothing more to start: every way has had its turn, or the clock is out.
      if (!running.size && !first) over();
    };
    // A way ends by its own clock; one that does not (a long tick) is not waited for long after.
    if (budget !== undefined) timer = setTimeout(over, budget + 2000);
    fill();
    started?.push(0);
    try {
      results[0] = solveTry(text, { ...opts, budgetMs: left() }, 0, plan);
    } catch (e) { return end(e as Error); }
    first = false;
    heard(results[0]);
  });
}

/** The plain styles are tried first, in this thread; then so many drives to a seed. Where a seed finds an answer it is mostly early (docs/SOLVE-RACE-2026-12-22.ko.md). */
const PLAIN = 12, DRIVES = 100;

/**
 * A race driven (src/racer.ts): the plain styles, then seeds 1, 2, 3, ... on `threads` threads until the budget is out.
 * The answer is that of the first seed, in their order, that has one, so it does not depend on the number of threads.
 */
export async function raceInThreads(text: string, opts: { file: string; mods?: Mods; budgetMs: number; /** seeds after this one (to measure how much is chance) */ after?: number }, threads: number, modsText = text): Promise<Raced> {
  const began = performance.now(), left = (): number => opts.budgetMs - (performance.now() - began);
  const plain = raceTry(text, opts.file, opts.mods, { seed: 0, drives: PLAIN, budgetMs: left() });
  if (plain.ok) return plain;
  const got: Raced[] = [], hands = threads > 1 ? Array.from({ length: threads }, () => new Hand()) : [];
  let next = 1, first = Infinity, stop = (): void => {};
  // One that a long tick holds up is not waited for long after the clock is out.
  const early = new Promise<void>((ok) => { stop = ok; }), timer = setTimeout(stop, Math.max(0, left()) + 2000);
  const take = async (doIt: (job: RaceJob) => Promise<Raced>): Promise<void> => {
    // A seed after the first that has an answer cannot matter any more; one before it still can.
    while (next < first && left() > 0) {
      const seed = next++;
      got[seed] = await doIt({ seed: seed + (opts.after ?? 0), drives: DRIVES, budgetMs: left() });
      if (got[seed].ok) first = Math.min(first, seed);
      let all = 1;
      while (all < first && got[all]) all++;
      if (all === first) stop();
    }
  };
  try {
    const takers = Promise.all(hands.length ? hands.map((h) => take((job) => h.do<Raced>({ kind: 'race', text, modsText, file: opts.file, job }))) : [take(async (job) => raceTry(text, opts.file, opts.mods, job))]);
    takers.catch(() => {});
    await Promise.race([takers, early]);
  } finally {
    clearTimeout(timer);
    for (const h of hands) h.stop();
  }
  const won = got[first], heard = got.filter(Boolean);
  if (won) return { ...won, states: PLAIN + got.slice(1, first + 1).reduce((n, r) => n + (r?.states ?? 0), 0) };
  const best = heard.reduce((a, b) => (betterRace(b, a) ? b : a), plain), states = PLAIN + heard.reduce((n, r) => n + r.states, 0);
  return { ...best, states, note: `gave up after ${Math.round((performance.now() - began) / 1000)} s (${states} races driven, none that meets every expect; that does not say it cannot be done; --budget SECONDS for longer); ${best.note}` };
}

// ---- the thread's side ----
// No top-level await here: commands.ts imports this module, and a thread that is this module
// imports commands.ts. A module that awaited while doing so would wait for itself.

if (!isMainThread && (workerData as { hand?: boolean } | null)?.hand) {
  const loaded = new Map<string, Promise<Mods>>();
  const ready = async (text: string, file: string): Promise<Mods> => {
    const key = `${file}\n${text}`;
    if (!loaded.has(key)) loaded.set(key, (async () => {
      const { loadMods } = await import('./load.ts'), { loadBackend, physicsOf } = await import('./physics.ts');
      const m = await loadMods(text, file);
      await loadBackend(physicsOf(text), file, text);
      return m;
    })());
    return loaded.get(key)!;
  };
  const work = async (job: Job): Promise<unknown> => {
    if (job.kind === 'command') return (await import('./commands.ts')).command(job.cmd, job.args);
    const mods = await ready(job.kind === 'fuzz' ? job.text : job.modsText ?? job.text, job.file);
    if (job.kind === 'vary') return (await import('./vary.ts')).varyOne(job, mods);
    if (job.kind === 'solve') return (await import('./solve.ts')).solveTry(job.text, { ...job.opts, mods }, job.index, job.plan);
    if (job.kind === 'race') return raceTry(job.text, job.file, mods, job.job);
    const { runtimeError } = await import('./commands.ts'), { dirname } = await import('node:path');
    return (await import('./fuzz.ts')).fuzzRuns(job.text, { ...job.opts, mods, explain: (e) => runtimeError(e, dirname(job.file)) }, job.runs, job.began, job.again) satisfies FuzzRuns;
  };
  parentPort!.on('message', (job: Job) => {
    work(job).then((value) => parentPort!.postMessage({ ok: true, value }), (e: Error & { diags?: Diag[] }) => {
      parentPort!.postMessage({ ok: false, error: { message: String(e?.message ?? e), stack: e?.stack, diags: e instanceof KilnFail ? e.diags : undefined } });
    });
  });
} else if (!isMainThread && (workerData as { cmd?: string } | null)?.cmd) {
  // What a script prints goes into the reply, not into the server's protocol stream.
  const printed: string[] = [];
  let dropped = 0;
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    console[name] = (...parts: unknown[]) => {
      if (printed.length < 40) printed.push(`log: ${format(...parts).slice(0, 200)}`);
      else dropped++;
    };
  }
  const { cmd, args } = workerData as { cmd: string; args: CmdArgs };
  void (async () => {
    const reply = await (await import('./commands.ts')).command(cmd, args);
    if (dropped) printed.push(`log: (${dropped} more lines)`);
    // Printed lines go first: the last line of a reply is its verdict.
    parentPort!.postMessage({ text: printed.map((l) => `${l}\n`).join('') + reply.text, code: reply.code });
  })();
}
