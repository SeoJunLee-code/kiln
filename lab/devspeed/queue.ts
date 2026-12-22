// How long a pull request waits for its CI when several are pushed at once, for ways of cutting ci.yml into jobs.
// A first-in first-out queue: `total` jobs at a time, `macos` of them on macOS.
//
//   node lab/devspeed/queue.ts            the table for 1, 3 and 6 pull requests pushed together
//   node lab/devspeed/queue.ts --train    the same for trains, macOS's tests in 1, 2 and 3 parts
//   node lab/devspeed/queue.ts --seen F   the most jobs seen running at once in a record of collect.ts
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type Plan = { os: 'macos' | 'windows' | 'ubuntu'; min: number }[];

/** Minutes until each pull request's last job ends, all pushed at 0; jobs start in order when there is a place. */
export function finish(plan: Plan, prs: number, places: { total: number; macos: number }): number[] {
  const queue = Array.from({ length: prs }, (_, pr) => plan.map((j) => ({ ...j, pr }))).flat();
  const running: { end: number; os: string; pr: number }[] = [], ends = Array(prs).fill(0);
  let now = 0;
  while (queue.length || running.length) {
    for (let i = 0; i < queue.length;) {
      const j = queue[i], mac = running.filter((r) => r.os === 'macos').length;
      if (running.length >= places.total) break;
      if (j.os === 'macos' && mac >= places.macos) { i++; continue; }
      running.push({ end: now + j.min, os: j.os, pr: j.pr }); queue.splice(i, 1);
    }
    running.sort((a, b) => a.end - b.end);
    const r = running.shift()!; now = r.end; ends[r.pr] = Math.max(ends[r.pr], now);
  }
  return ends;
}

// Minutes from main's run 50915444985 and the ledger: tests 18.4 / 10.7 / 8.4, the evidence record and hashes
// 3.1 / 2.3 / 2.2, getting ready 0.6 / 0.5 / 0.3, the package job 4.5 / 3.0 / 2.0 (its three jobs' medians, one start).
const T = { windows: 18.4, macos: 10.7, ubuntu: 8.4 }, E = { windows: 3.1, macos: 2.3, ubuntu: 2.2 }, S = { windows: 0.6, macos: 0.5, ubuntu: 0.3 }, P = { windows: 4.5, macos: 3, ubuntu: 2 };
// A part is not a perfect share: Windows measured by file, 5 parts packed by time 221 s of 1103 s.
const LOSS = 1.05;
/** Tests in n[os] parts; `apart`: the record goes to the package job, beside the tests, instead of after them. */
export function cut(n: Record<keyof typeof T, number>, apart: boolean): Plan {
  return (['macos', 'windows', 'ubuntu'] as const).flatMap((os) => [
    ...Array.from({ length: n[os] }, () => ({ os, min: S[os] + (T[os] / n[os]) * (n[os] > 1 ? LOSS : 1) + (apart ? 0 : E[os]) })),
    { os, min: P[os] + (apart ? E[os] : 0) },
  ]);
}
export const PLANS: [string, Plan][] = [
  ['before #359 (3 macOS package jobs)', [...cut({ macos: 1, windows: 1, ubuntu: 1 }, false).filter((j) => ![4.5, 3, 2].includes(j.min)), ...(['macos', 'windows', 'ubuntu'] as const).flatMap((os) => [1, 1, 1].map((x) => ({ os, min: P[os] / 3 + 0.2 * x })))]],
  ['#359', cut({ macos: 1, windows: 1, ubuntu: 1 }, false)],
  ['Windows 5', cut({ macos: 1, windows: 5, ubuntu: 1 }, true)],
  ['Windows 5, Ubuntu 3', cut({ macos: 1, windows: 5, ubuntu: 3 }, true)],
  ['Windows 5, Ubuntu 3, macOS 2', cut({ macos: 2, windows: 5, ubuntu: 3 }, true)],
  ['Windows 5, Ubuntu 3, macOS 3', cut({ macos: 3, windows: 5, ubuntu: 3 }, true)],
];
// A train or a push to main since #420, the only runs that ask for macOS: minutes of train 51040916918 (macOS tests 13.1, package
// 5.0; then Windows and Ubuntu), macOS's tests in `n` parts, each with its own half a minute to get ready.
export const train = (n: number): Plan => [
  ...Array.from({ length: n }, () => ({ os: 'macos' as const, min: n > 1 ? 0.5 + (12.6 / n) * LOSS : 13.1 })), { os: 'macos', min: 5 },
  ...[6.9, 5.6, 4.3, 3.6, 3.3, 3.2].map((min) => ({ os: 'windows' as const, min })), ...[6.3, 4.2, 3.7].map((min) => ({ os: 'ubuntu' as const, min })),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--seen');
  if (at > 0) {
    const { prs } = JSON.parse(readFileSync(process.argv[at + 1], 'utf8'));
    const jobs = prs.flatMap((p: any) => p.runs).flatMap((r: any) => r.jobs).filter((j: any) => j.started && j.completed && j.conclusion !== 'skipped');
    for (const os of ['macos', '']) {
      const ev = jobs.filter((j: any) => j.name.includes(os)).flatMap((j: any) => [[Date.parse(j.started), 1], [Date.parse(j.completed), -1]]).sort((a: number[], b: number[]) => a[0] - b[0] || a[1] - b[1]);
      let n = 0, max = 0; for (const [, d] of ev) { n += d; max = Math.max(max, n); }
      console.log(`${os || 'all'} at once: ${max}`);
    }
  } else if (process.argv.includes('--train')) {
    for (const macos of [3, 5]) for (const runs of [1, 2, 3, 4]) console.log(`macOS places ${macos}, ${runs} at once: ${[1, 2, 3].map((n) => `${n} part(s) ${finish(train(n), runs, { total: 40, macos }).map((x) => x.toFixed(1)).join('/')}`).join(' | ')}`);
  } else for (const macos of [3, 4, 5]) {
    // The account's own limit is not known: with a job waiting, 2 to 5 of these macOS jobs ran at once, 6 to 8 for
    // moments (2026-12-14..21), beside jobs of other workflows this record does not hold.
    console.log(`\nmacOS places: ${macos}, 20 in all. Minutes to the end of a PR's CI, median and last, with 1, 3, 6 PRs at once; runner minutes a run`);
    for (const [name, plan] of PLANS) {
      const cell = (n: number): string => { const e = finish(plan, n, { total: 20, macos }).sort((a, b) => a - b); return `${e[n >> 1].toFixed(1).padStart(5)} /${e[n - 1].toFixed(1).padStart(5)}`; };
      const sum = (os?: string): string => plan.filter((j) => !os || j.os === os).reduce((s, j) => s + j.min, 0).toFixed(1);
      console.log(`  ${name.padEnd(36)} ${[1, 3, 6].map(cell).join('   ')}   ${sum()} min (macOS ${sum('macos')})`);
    }
  }
}
