// One harness process of the physics gate, with a time limit. A child that does not exit in time is killed and
// reported (which tick it had reached, its stderr tail) instead of holding the CI job until the runner's limit
// (the 2D gate once sat 2 to 6 hours on Windows and macOS: a Box2D worker had died holding a task).
//
// The tick comes from the child's stderr: kiln.ts writes `tick N` there after each step when KILN_BENCH_PROGRESS=1.
import { spawnSync } from 'node:child_process';

export interface ChildRun {
  status: number | null; stdout: string; stderr: string; wallS: number;
  /** Killed at the time limit. */
  timedOut: boolean;
  /** The last tick the child reported (`tick N` on stderr), or -1 if it reported none. */
  tick: number;
}

export function runChild(bin: string, args: string[], timeoutMs = 0): ChildRun {
  const t = Date.now();
  const r = spawnSync(bin, args, {
    encoding: 'utf8', maxBuffer: 1 << 28,
    ...(timeoutMs > 0 ? { timeout: timeoutMs, killSignal: 'SIGKILL' as const, env: { ...process.env, KILN_BENCH_PROGRESS: '1' } } : {}),
  });
  const stderr = r.stderr ?? '';
  const ticks = stderr.match(/^tick \d+$/gm);
  return {
    status: r.status, stdout: r.stdout ?? '', stderr, wallS: (Date.now() - t) / 1000,
    timedOut: (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT',
    tick: ticks ? Number(ticks[ticks.length - 1].slice(5)) : -1,
  };
}

/** The child's stderr without its progress lines, last `n` characters. */
export const stderrTail = (r: ChildRun, n = 2000) => r.stderr.replace(/^tick \d+\n/gm, '').slice(-n);

/** One line for the log: what was killed, at which tick, after how long. */
export const timeoutLine = (label: string, threads: number, r: ChildRun, timeoutMs: number) =>
  `TIMEOUT ${label}: ${threads} thread${threads > 1 ? 's' : ''}, ${r.tick >= 0 ? `stuck in tick ${r.tick + 1} (tick ${r.tick} done)` : 'stuck before its first tick ended'}, killed after ${Math.round(timeoutMs / 1000)} s`;
