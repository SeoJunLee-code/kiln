// The raw record of how pull requests went, from GitHub's API (through `gh`): every PR merged into
// main in a window, its reviews, comments, commits and force-pushes, and every ci.yml run on its
// branch with each job's times. Written once to a file, so what follows (stages.ts) can be run
// again on the same numbers.
//
//   node lab/devspeed/collect.ts --since 2026-12-18T00:00:00Z --until 2026-12-21T23:46:33Z --out FILE
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { promisify } from 'node:util';

const run = promisify(execFile), argv = process.argv.slice(2);
const flag = (n: string): string => { const v = argv[argv.indexOf(n) + 1]; if (!argv.includes(n) || !v) throw new Error(`needs ${n}`); return v; };
const REPO = 'repos/seojunlee-code/kiln', since = flag('--since'), until = flag('--until');

async function get(path: string): Promise<any> {
  for (let i = 0; ; i++) {
    try { return JSON.parse((await run('gh', ['api', `${REPO}/${path}`], { maxBuffer: 1 << 28 })).stdout); } catch (e) {
      if (i === 3) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** i));
    }
  }
}
async function pages(path: string, key?: string, stop?: (x: any) => boolean): Promise<any[]> {
  const out: any[] = [];
  for (let p = 1; ; p++) {
    const r = await get(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${p}`), xs = key ? r[key] : r;
    out.push(...xs);
    if (xs.length < 100 || (stop && stop(xs.at(-1)))) return out;
  }
}
/** At most six calls at a time: GitHub limits bursts. */
async function each<T, R>(xs: T[], f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => { while (next < xs.length) { const i = next++; out[i] = await f(xs[i]); } }));
  return out;
}

const closed = await pages('pulls?state=closed&base=main&sort=updated&direction=desc', undefined, (x) => x.updated_at < since);
const inWindow = closed.filter((p) => p.merged_at && p.merged_at >= since && p.merged_at <= until).sort((a, b) => a.merged_at.localeCompare(b.merged_at));
// --also 325,322: pull requests outside the count whose rounds are looked at too.
const also = argv.includes('--also') ? await each(flag('--also').split(',').filter((n) => !inWindow.some((p) => p.number === +n)), (n) => get(`pulls/${n}`)) : [];
const merged = [...inWindow, ...also];
console.log(`merged ${inWindow.length} also ${also.length}`);
const prs = await each(merged, async (p) => {
  const [reviews, comments, commits, events, runs] = await Promise.all([
    pages(`pulls/${p.number}/reviews`), pages(`issues/${p.number}/comments`), pages(`pulls/${p.number}/commits`), pages(`issues/${p.number}/events`),
    pages(`actions/workflows/ci.yml/runs?branch=${encodeURIComponent(p.head.ref)}`, 'workflow_runs'),
  ]);
  const mine = runs.filter((r) => r.event === 'pull_request' && r.created_at <= (p.merged_at ?? until));
  const jobs = await each(mine, (r) => pages(`actions/runs/${r.id}/jobs?filter=all`, 'jobs'));
  return {
    number: p.number, title: p.title, branch: p.head.ref, head: p.head.sha, merge: p.merge_commit_sha, created: p.created_at, merged: p.merged_at, base: p.base.ref, body: p.body ?? '',
    reviews: reviews.map((r) => ({ at: r.submitted_at, state: r.state, commit: r.commit_id, body: r.body })),
    comments: comments.map((c) => ({ at: c.created_at, body: c.body })),
    commits: commits.map((c) => ({ sha: c.sha, at: c.commit.committer.date, message: c.commit.message })),
    events: events.filter((e) => /head_ref|reopen|closed|merged|ready|draft/.test(e.event)).map((e) => ({ at: e.created_at, event: e.event })),
    runs: mine.map((r, i) => ({ id: r.id, sha: r.head_sha, created: r.created_at, attempt: r.run_attempt, conclusion: r.conclusion,
      jobs: jobs[i].map((j) => ({ name: j.name, attempt: j.run_attempt, created: j.created_at, started: j.started_at, completed: j.completed_at, conclusion: j.conclusion })) })),
  };
});
writeFileSync(flag('--out'), JSON.stringify({ since, until, collected: new Date().toISOString(), prs }));
console.log(`ok prs=${prs.length} runs=${prs.reduce((n, p) => n + p.runs.length, 0)}`);
