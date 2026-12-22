// Where a pull request's time goes, from the record collect.ts wrote and the rules in rules.json.
//
//   node lab/devspeed/stages.ts lab/devspeed/base-eddb7ec.json.gz     (or collect.ts's own output)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export type Job = { name: string; attempt: number; created: string; started: string | null; completed: string | null; conclusion: string | null };
export type Run = { id: number; sha: string; created: string; attempt: number; conclusion: string | null; jobs: Job[] };
export type Pr = { number: number; title: string; branch: string; base: string; created: string; merged: string | null; runs: Run[]; commits: { at: string }[] };
export const STAGES = ['work', 'ciWait', 'ciRun', 'rework', 'mergeWait'] as const;
export type Stages = Record<(typeof STAGES)[number], number>;

const ms = (t: string): number => Date.parse(t), min = (x: number): number => x / 60000;
const zero = (): Stages => ({ work: 0, ciWait: 0, ciRun: 0, rework: 0, mergeWait: 0 });

/** The chain of jobs that decided when a run ended: back from the last to finish, each to the one whose end let it start. */
export function chain(run: Run): { wait: number; run: number; end: number; jobs: { name: string; wait: number; run: number }[] } | undefined {
  const jobs = run.jobs.filter((j) => j.started && j.completed && j.conclusion !== 'skipped');
  if (!jobs.length) return undefined;
  const begin = ms(run.created), out: { name: string; wait: number; run: number }[] = [];
  let job = jobs.reduce((a, b) => (ms(b.completed!) > ms(a.completed!) ? b : a));
  const end = ms(job.completed!);
  let at = end;
  for (;;) {
    const s = Math.max(begin, Math.min(at, ms(job.started!)));
    // The job before it: the last to end by the time this one was made (its need), within the run.
    const made = Math.min(s, Math.max(begin, ms(job.created)));
    const need = jobs.filter((j) => j !== job && ms(j.completed!) <= made + 5000 && ms(j.started!) < ms(job.started!)).sort((a, b) => ms(b.completed!) - ms(a.completed!))[0];
    const from = need && !out.some((o) => o.name === need.name) ? Math.min(s, ms(need.completed!)) : begin;
    out.unshift({ name: job.name, wait: min(s - from), run: min(at - s) });
    if (from === begin) break;
    job = need; at = from;
  }
  return { wait: out.reduce((n, j) => n + j.wait, 0), run: out.reduce((n, j) => n + j.run, 0), end, jobs: out };
}

/** Every minute from a PR's opening to `until` in one stage (rules.json "stages"). */
export function stagesOf(pr: Pr, until = pr.merged!): { stages: Stages; rounds: number; done: number; jobs: { name: string; wait: number; run: number }[] } {
  const s = zero(), jobs: { name: string; wait: number; run: number }[] = [], stop = ms(until);
  const runs = [...pr.runs].sort((a, b) => ms(a.created) - ms(b.created)).filter((r) => ms(r.created) < stop);
  let done = 0, at = ms(pr.created);
  runs.forEach((r, i) => {
    const from = Math.max(at, ms(r.created)), next = i + 1 < runs.length ? ms(runs[i + 1].created) : stop, last = i + 1 === runs.length;
    s.work += min(Math.max(0, from - at)); // between the opening and the first run
    const c = chain(r);
    if (!c || (c.end > next && !last)) s.work += min(next - from);
    else {
      // Merged before the last job ended (or a run that began before the PR): scaled to what was waited for.
      const span = Math.max(0, Math.min(c.end, next) - from), all = c.wait + c.run, k = all ? Math.min(1, min(span) / all) : 0;
      s.ciWait += c.wait * k; s.ciRun += c.run * k;
      for (const j of c.jobs) jobs.push({ name: j.name, wait: j.wait * k, run: j.run * k });
      s[last ? 'mergeWait' : 'rework'] += Math.max(0, min(next - from) - all * k);
      done++;
    }
    at = next;
  });
  if (!runs.length) s.mergeWait += min(stop - at);
  return { stages: s, rounds: runs.length, done, jobs };
}

/** Hours of the window that are not in a gap of over `gap` hours between events. */
export function activeHours(times: number[], since: number, until: number, gap = 3): number {
  const ts = [since, ...times.filter((t) => t > since && t < until).sort((a, b) => a - b), until];
  let h = 0;
  for (let i = 1; i < ts.length; i++) { const d = (ts[i] - ts[i - 1]) / 3600000; if (d <= gap) h += d; }
  return h;
}

/** The gaps activeHours leaves out. */
export function gaps(times: number[], since: number, until: number, gap = 3): number[][] {
  const ts = [since, ...times.filter((t) => t > since && t < until).sort((a, b) => a - b), until];
  return ts.slice(1).map((t, i) => [ts[i], t]).filter(([a, b]) => b - a > gap * 3600000);
}

/** The same record with those gaps cut out of the clock, so no stage holds a night. */
export function cutIdle<T>(x: T, idle: number[][]): T {
  const move = (t: number): number => t - idle.reduce((n, [a, b]) => n + Math.max(0, Math.min(t, b) - a), 0);
  return JSON.parse(JSON.stringify(x), (k, v) => (typeof v === 'string' && ['created', 'merged', 'started', 'completed', 'at'].includes(k) ? new Date(move(ms(v))).toISOString() : v));
}

export const quantile = (xs: number[], q: number): number => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rules = JSON.parse(readFileSync(new URL('rules.json', import.meta.url), 'utf8'));
  const raw = (JSON.parse((process.argv[2].endsWith('.gz') ? gunzipSync(readFileSync(process.argv[2])) : readFileSync(process.argv[2])).toString('utf8')) as { prs: Pr[] }).prs;
  const since = ms(rules.window.since), until = ms(rules.window.until);
  const times = raw.flatMap((p) => [p.created, ...(p.merged ? [p.merged] : []), ...p.commits.map((c) => c.at)]).map(ms);
  const idle = gaps(times, since, until), prs = cutIdle(raw, idle), real = new Map(raw.map((p) => [p.number, p]));
  const inWin = prs.filter((p) => { const m = real.get(p.number)!.merged; return p.base === 'main' && m && ms(m) >= since && ms(m) <= until; });
  const record = new RegExp(rules.recordTitle), cards = inWin.filter((p) => !record.test(p.title)), verified = cards.filter((p) => rules.verifiedEvidence[p.number]);
  const active = activeHours(times, since, until), wall = (until - since) / 3600000;
  const f = (x: number, d = 1): string => x.toFixed(d);
  console.log(`window ${rules.window.since}..${rules.window.until} wall=${f(wall)}h active=${f(active)}h`);
  console.log(`merged=${inWin.length} records=${inWin.length - cards.length} cards=${cards.length} verified=${verified.length}`);
  console.log(`speed verified/active=${f(verified.length / active, 3)} cards/active=${f(cards.length / active, 3)} verified/wall=${f(verified.length / wall, 3)} cards/wall=${f(cards.length / wall, 3)}`);
  const table = (name: string, set: Pr[]): void => {
    const rows = set.map((p) => ({ p, r: stagesOf(p) })), total = rows.reduce((n, x) => n + STAGES.reduce((m, k) => m + x.r.stages[k], 0), 0);
    console.log(`\n${name}: n=${set.length} hours=${f(total / 60)} per PR mean=${f(total / set.length)} median=${f(quantile(rows.map((x) => STAGES.reduce((m, k) => m + x.r.stages[k], 0)), 0.5))} min; heads=${rows.reduce((n, x) => n + x.r.rounds, 0)} with CI finished=${rows.reduce((n, x) => n + x.r.done, 0)}`);
    for (const k of [...STAGES].sort((a, b) => rows.reduce((n, x) => n + x.r.stages[b] - x.r.stages[a], 0))) {
      const xs = rows.map((x) => x.r.stages[k]), sum = xs.reduce((a, b) => a + b, 0);
      console.log(`  ${k.padEnd(10)} ${f(100 * sum / total).padStart(5)}%  mean ${f(sum / set.length).padStart(6)}  median ${f(quantile(xs, 0.5)).padStart(6)}  p90 ${f(quantile(xs, 0.9)).padStart(6)} min`);
    }
    const by = new Map<string, { wait: number; run: number; n: number }>();
    for (const x of rows) for (const j of x.r.jobs) { const b = by.get(j.name) ?? { wait: 0, run: 0, n: 0 }; b.wait += j.wait; b.run += j.run; b.n++; by.set(j.name, b); }
    for (const [n, b] of [...by].sort((a, b) => b[1].wait + b[1].run - a[1].wait - a[1].run).slice(0, 6)) console.log(`    last chain ${n.padEnd(24)} n=${b.n} wait=${f(b.wait / b.n)} run=${f(b.run / b.n)} min each`);
  };
  table('cards', cards);
  table('verified cards', verified);
  table('records', inWin.filter((p) => record.test(p.title)));
  // From the worker's session to the merge, for the cards whose session is known: what is left if stages were 0.
  const known = cards.filter((p) => rules.sessions[p.number]).map((p) => {
    const before = min(ms(p.created) - ms(cutIdle({ at: rules.sessions[p.number] as string }, idle).at)), s = stagesOf(p).stages;
    return { before, ...s, all: before + STAGES.reduce((m, k) => m + s[k], 0) };
  });
  const sum = (k: keyof (typeof known)[number]): number => known.reduce((n, x) => n + x[k], 0), T = sum('all');
  console.log(`\nfrom the worker's start: n=${known.length} mean=${f(T / known.length)} median=${f(quantile(known.map((x) => x.all), 0.5))} min; before the PR=${f(100 * sum('before') / T)}% ${STAGES.map((k) => `${k}=${f(100 * sum(k) / T)}%`).join(' ')}`);
  let left = T; const zeroed: string[] = [];
  for (const k of ['ciWait', 'ciRun', 'mergeWait', 'rework'] as const) { left -= sum(k); zeroed.push(k); console.log(`  ${zeroed.join('+')} at 0: ${f(T / left, 2)}x`); }
  console.log(`  20x needs ${f(T / known.length / 20)} min a card at the same number of workers; the work alone is ${f((sum('before') + sum('work')) / known.length)}`);
  console.log('\nreviewed in rounds (to the merge, or to the end of the window):');
  for (const n of [273, 276, 284, 285, 332, 322, 290, 325]) {
    const p = prs.find((x) => x.number === n); if (!p) continue;
    const r = stagesOf(p, p.merged ?? cutIdle({ at: rules.window.until as string }, idle).at);
    console.log(`  #${n} heads=${r.rounds} ${STAGES.map((k) => `${k}=${f(r.stages[k], 0)}`).join(' ')} min${p.merged ? '' : ' (not merged)'}`);
  }
  // CI itself: every full run that ended well.
  const full = prs.flatMap((p) => p.runs).filter((r) => r.conclusion === 'success' && r.jobs.some((j) => j.name === 'test (macos-latest)' && j.conclusion === 'success'));
  const wallOf = full.map((r) => min(Math.max(...r.jobs.filter((j) => j.completed).map((j) => ms(j.completed!))) - ms(r.created)));
  console.log(`\nfull CI runs that passed: n=${full.length} wall median=${f(quantile(wallOf, 0.5))} p90=${f(quantile(wallOf, 0.9))} max=${f(Math.max(...wallOf))} min`);
  for (const name of [...new Set(full.flatMap((r) => r.jobs.map((j) => j.name)))].sort()) {
    const js = full.flatMap((r) => r.jobs).filter((j) => j.name === name && j.started && j.completed && j.conclusion !== 'skipped');
    if (!js.length) continue;
    const w = js.map((j) => min(ms(j.started!) - ms(j.created))), u = js.map((j) => min(ms(j.completed!) - ms(j.started!)));
    console.log(`  ${name.padEnd(26)} n=${String(js.length).padStart(3)} wait median=${f(quantile(w, 0.5))} p90=${f(quantile(w, 0.9))}  run median=${f(quantile(u, 0.5))} p90=${f(quantile(u, 0.9))}`);
  }
  const all = prs.flatMap((p) => p.runs), beaten = prs.reduce((n, p) => { const rs = [...p.runs].sort((a, b) => ms(a.created) - ms(b.created)); return n + rs.filter((r, i) => i + 1 < rs.length && (chain(r)?.end ?? 0) > ms(rs[i + 1].created)).length; }, 0);
  console.log(`runs=${all.length} still going when a newer head came=${beaten} failed=${all.filter((r) => r.conclusion === 'failure').length} cancelled=${all.filter((r) => r.conclusion === 'cancelled').length}`);
  // Runner minutes spent on a head already replaced: what cancelling it would have given back.
  for (const os of ['macos', 'windows', 'ubuntu']) {
    let used = 0, stale = 0;
    for (const p of prs) { const rs = [...p.runs].sort((a, b) => ms(a.created) - ms(b.created)); rs.forEach((r, i) => { for (const j of r.jobs) if (j.name.includes(os) && j.started && j.completed && j.conclusion !== 'skipped') { const a = ms(j.started), b = ms(j.completed); used += min(b - a); if (i + 1 < rs.length) stale += min(Math.max(0, b - Math.max(a, ms(rs[i + 1].created)))); } }); }
    console.log(`  ${os} runner minutes on pull requests=${f(used, 0)}, on a head already replaced=${f(stale, 0)} (${f(100 * stale / used, 0)}%)`);
  }
  // Hub handovers: PR minutes spent green and waiting to be merged, near a handover and elsewhere.
  const greens = inWin.flatMap((p) => { const r = stagesOf(p); return [[ms(p.merged!) - r.stages.mergeWait * 60000, ms(p.merged!)]]; });
  const near = Object.values(rules.hubs as Record<string, string>).map((h) => ms(cutIdle({ at: h }, idle).at)).map((h) => [h - 15 * 60000, h + 15 * 60000]);
  const cut = (g: number[], n: number[]): number => Math.max(0, Math.min(g[1], n[1]) - Math.max(g[0], n[0]));
  const merged: number[][] = []; for (const n of near.sort((a, b) => a[0] - b[0])) { const l = merged.at(-1); if (l && n[0] <= l[1]) l[1] = Math.max(l[1], n[1]); else merged.push([...n]); }
  const nearMin = min(greens.reduce((s, g) => s + merged.reduce((m, n) => m + cut(g, n), 0), 0)), totalMin = min(greens.reduce((s, g) => s + g[1] - g[0], 0));
  console.log(`hub handovers=${near.length}: merge wait within 15 min of one=${f(nearMin)} of ${f(totalMin)} min, in ${f(min(merged.reduce((s, n) => s + n[1] - n[0], 0)))} min of clock (${f(100 * min(merged.reduce((s, n) => s + n[1] - n[0], 0)) / (active * 60))}% of active time)`);
}
