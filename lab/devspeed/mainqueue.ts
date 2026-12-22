// Main's CI when of the waiting runs only the newest is kept, by calculation from the pushes that happened: how many
// runs are left, how many merges one run answers for, how long from a push to an answer about it.
//
//   node lab/devspeed/mainqueue.ts --since T --until T [--min 20,40,60]     needs gh
import { execFileSync } from 'node:child_process';

/** Pushes at `at` (minutes, in order), a run takes `min`: one runs at a time, and it takes every push that waits. */
export function newest(at: number[], min: number): { merges: number[]; waits: number[] } {
  const merges: number[] = [], waits: number[] = [];
  let end = -Infinity, wait: number[] = [];
  const start = (t: number): void => { end = t + min; merges.push(wait.length); for (const p of wait) waits.push(end - p); wait = []; };
  for (const t of at) {
    if (wait.length && end <= t) start(end);
    wait.push(t);
    if (end <= t) start(t);
  }
  if (wait.length) start(end);
  return { merges, waits };
}

if (import.meta.main) {
  const flag = (n: string, or = ''): string => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : or);
  const since = flag('--since'), until = flag('--until', new Date().toISOString()), at: string[] = [];
  const q = (xs: number[], p: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  for (let page = 1; ; page++) {
    const { workflow_runs: rs } = JSON.parse(execFileSync('gh', ['api', `repos/{owner}/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&per_page=100&page=${page}`], { encoding: 'utf8', maxBuffer: 1 << 28 }));
    at.push(...rs.map((r: any) => r.created_at));
    if (rs.length < 100 || at.at(-1)! < since) break;
  }
  const ts = at.filter((t) => Date.parse(t) >= Date.parse(since) && Date.parse(t) <= Date.parse(until)).map((t) => Date.parse(t) / 60000).sort((a, b) => a - b);
  if (!ts.length) throw new Error('no push to main in that time');
  for (const min of flag('--min', '20,40,60').split(',').map(Number)) {
    const { merges, waits } = newest(ts, min);
    console.log(`run=${min}min pushes=${ts.length} runs=${merges.length} merges/run mean=${(ts.length / merges.length).toFixed(1)} p90=${q(merges, 0.9)} max=${Math.max(...merges)} push->answer median=${q(waits, 0.5).toFixed(0)} p90=${q(waits, 0.9).toFixed(0)}`);
  }
}
