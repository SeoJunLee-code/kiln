// The last day's merged pull requests through a merge train, by calculation: how many macOS minutes and how long from
// "everything but macOS is green" to merged, against what happened. From a record of collect.ts.
//
//   node lab/devspeed/trainsim.ts FILE --since T --until T [--main RUNS]     RUNS: ci.yml runs on main in the window
import { readFileSync } from 'node:fs';

const argv = process.argv.slice(2), flag = (n: string, or = ''): string => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : or);
const { prs } = JSON.parse(readFileSync(argv[0], 'utf8')) as { prs: any[] };
const ms = (t: string): number => Date.parse(t) / 60000, since = ms(flag('--since')), until = ms(flag('--until'));
const q = (xs: number[], p: number): string => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : '-'; };

// What happened. Docs-only pull requests run no macOS job and gain nothing.
const mac = (r: any): any[] => r.jobs.filter((j: any) => j.name.includes('macos') && j.started && j.completed && j.conclusion !== 'skipped');
const other = (r: any): any[] => r.jobs.filter((j: any) => /ubuntu|windows/.test(j.name) && j.started && j.completed && j.conclusion !== 'skipped');
const inDay = prs.flatMap((p) => p.runs).filter((r) => ms(r.created) >= since && ms(r.created) <= until);
const minutes = (js: any[]): number => js.reduce((n, j) => n + ms(j.completed) - ms(j.started), 0);
const before = minutes(inDay.flatMap(mac));
// #359 stops the run of a replaced head; the day began before it, so its share is taken out of "before".
let stale = 0;
for (const p of prs) {
  const rs = [...p.runs].sort((a: any, b: any) => ms(a.created) - ms(b.created));
  rs.forEach((r: any, i: number) => { if (i + 1 < rs.length && inDay.includes(r)) for (const j of mac(r)) stale += Math.max(0, ms(j.completed) - Math.max(ms(j.started), ms(rs[i + 1].created))); });
}
const merged = prs.filter((p) => p.merged && ms(p.merged) >= since && ms(p.merged) <= until);
const ready: { n: number; at: number; merged: number }[] = [];
for (const p of merged) {
  const last = [...p.runs].sort((a: any, b: any) => ms(b.created) - ms(a.created)).find((r: any) => mac(r).length && r.conclusion !== 'cancelled');
  if (last) ready.push({ n: p.number, at: Math.max(...other(last).map((j) => ms(j.completed))), merged: ms(p.merged) });
}
ready.sort((a, b) => a.at - b.at);
const waited = ready.map((r) => Math.max(0, r.merged - r.at));
console.log(`merged=${merged.length} with macOS=${ready.length}; before: macOS minutes=${before.toFixed(0)} on pull requests, ${(before - stale).toFixed(0)} without replaced heads (#359); others green -> merged median=${q(waited, 0.5)} p90=${q(waited, 0.9)} min`);

/** Trains one after another: each takes all that are ready; one that fails is halved until the bad one is found (its own changes, or a flake). */
function run(o: { min: number; test: number; bad: number; flake: number; seed: number; max: number }): { waits: number[]; runs: number; trains: number; cars: number } {
  let x = o.seed; const rnd = (): number => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 2 ** 32; };
  const bad = new Set(ready.filter(() => rnd() < o.bad).map((r) => r.n)), left = [...ready], waits: number[] = [];
  let now = 0, runs = 0, trains = 0, cars = 0;
  while (left.length) {
    now = Math.max(now, left[0].at);
    let car = left.filter((r) => r.at <= now).slice(0, o.max);
    trains++; cars += car.length;
    const go = (c: typeof ready): boolean => { runs++; now += o.test; return !c.some((r) => bad.has(r.n)) && rnd() >= o.flake; };
    // The good half merges as soon as it is known to be good; a single one that fails twice is put out.
    const sort = (c: typeof ready, again = false): void => {
      if (go(c)) { for (const r of c) { waits.push(now - r.at); left.splice(left.indexOf(r), 1); } return; }
      if (c.length === 1) { if (again) { left.splice(left.indexOf(c[0]), 1); } else sort(c, true); return; }
      const h = c.length >> 1; sort(c.slice(0, h)); sort(c.slice(h));
    };
    sort(car);
  }
  return { waits, runs, trains, cars };
}
// A run of ci.yml's macOS part: `test` and `package` side by side, measured on 2026-12-22: 13.4 and 4.9 min.
const TEST = 14, MAC = 13.4 + 4.9, mains = Number(flag('--main', '0'));
console.log(`main's own runs: ${mains}, about ${(mains * MAC).toFixed(0)} macOS minutes; needed no more when main's tree is the train's`);
for (const [name, bad, flake] of [['nothing fails', 0, 0], ['1% bad, 4% flakes (as seen)', 0.01, 0.04], ['5% bad, 10% flakes', 0.05, 0.1]] as const) for (const max of [4, 8, 99]) {
  const all = Array.from({ length: 200 }, (_, i) => run({ min: 0, test: TEST, bad, flake, seed: i + 1, max }));
  const waits = all.flatMap((a) => a.waits), runs = all.reduce((n, a) => n + a.runs, 0) / all.length;
  console.log(`train of ${String(max).padStart(2)}, ${name.padEnd(28)} macOS minutes=${(runs * MAC).toFixed(0).padStart(5)} (${(100 * runs * MAC / (before - stale)).toFixed(0)}%) runs=${runs.toFixed(1)} PRs a train=${(all.reduce((n, a) => n + a.cars / a.trains, 0) / all.length).toFixed(1)}; green -> merged median=${q(waits, 0.5)} p90=${q(waits, 0.9)} min`);
}

/** Trains that do not wait for the one before: each is built on it, `lanes` at most at a time, and they merge in order. Nothing fails. */
function overlapped(lanes: number): { waits: number[]; runs: number } {
  const ends: number[] = [], waits: number[] = []; let i = 0, runs = 0, last = 0;
  while (i < ready.length) {
    // A lane is free when fewer than `lanes` of the trains started so far are still running.
    let start = ready[i].at;
    const busy = ends.filter((e) => e > start).sort((a, b) => a - b);
    if (busy.length >= lanes) start = busy[busy.length - lanes];
    let k = i; while (k < ready.length && ready[k].at <= start) k++;
    const end = start + TEST; ends.push(end); runs++; last = Math.max(last, end);
    for (; i < k; i++) waits.push(last - ready[i].at);
  }
  return { waits, runs };
}
for (const lanes of [1, 2, 3]) { const o = overlapped(lanes); console.log(`trains at once ${lanes}, nothing fails: macOS minutes=${(o.runs * MAC).toFixed(0)} (${(100 * o.runs * MAC / (before - stale)).toFixed(0)}%) runs=${o.runs}; green -> merged median=${q(o.waits, 0.5)} p90=${q(o.waits, 0.9)} min`); }
