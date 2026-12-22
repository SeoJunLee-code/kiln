// Several reviewed pull requests through one CI run (a merge train). How the hub uses it: docs/HUB.ko.md "열차";
// the numbers behind it: docs/EXP-DEVSPEED-2026-12-22.ko.md.
//
//   node scripts/train.ts build 12 15 18 [--on COMMIT] [--push]   a branch claude/train-ID: main (or the train before) and each
//                                                                 PR squashed onto it in order, one commit each.
//                                                                 --push starts ci.yml on it. After each PR the quick
//                                                                 checks (QUICK) run; one that fails them is left out
//                                                                 One whose own CI failed, or runs macOS and has not
//                                                                 passed yet, is left out too; --anyway takes it
//   node scripts/train.ts halves BRANCH                           a train that failed: the two `build` commands to run next
//   node scripts/train.ts land BRANCH [--merge]                   after its CI passed: squash-merge its PRs in order
//
// What `land` holds to: the train's own CI passed on its last commit, with the tests on each of Ubuntu, macOS and Windows run
// and passed (a pull request's own CI leaves macOS out, scripts/cios.mjs, and a job left out does not make a run fail); main is where the train began; each pull request
// is still at the head that was built; and after every merge main's tree is, by its git hash, the train's tree at that
// step. A PR is merged with the text its commit on the train has, so main's CI is never skipped by a word in it. The first thing that is not so stops it, before the next merge. So the tree main ends on is the one CI passed.
// Without --merge it only checks and says what it would do.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { leftOut } from './cios.mjs';

export type Car = { number: number; head: string; commit: string; tree: string; title: string; message: string };
export type Git = (...args: string[]) => string;
export const gitIn = (cwd: string): Git => (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }).trim();

/** Without what makes GitHub leave out a push's CI (one "[skip ci]" in any commit of a pull request got into the squash's
 * text, and main's CI did not run), and without lines that look like a train's own record. */
export function clean(text: string): string {
  let was: string, now = text.replace(/\r\n?/g, '\n');
  // Again until nothing changes: taking one out can put another together.
  do { was = now; now = now.replace(/\[(?:skip ci|ci skip|no ci|skip actions|actions skip)\]/gi, '').replace(/^[ \t]*(?:skip-checks|train-(?:pr|head|base))[ \t]*:.*$/gim, ''); } while (now !== was);
  return now.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** The text a pull request is merged with: "title (#N)", its commits' messages, and at the end each co-author and session once. */
export function squashText(n: number, title: string, commits: string[]): { title: string; message: string } {
  const said: string[] = [], last: string[] = [];
  for (const c of commits) {
    const kept = clean(c).split('\n').filter((l) => { if (!/^(?:co-authored-by|claude-session|signed-off-by):/i.test(l)) return true; if (!last.includes(l)) last.push(l); return false; }).join('\n').trim();
    if (kept && !/^Merge (?:branch|remote-tracking branch|origin\/|main\b)/.test(kept)) said.push(commits.length > 1 ? `* ${kept}` : kept);
  }
  return { title: `${clean(title).replace(/\s+/g, ' ').slice(0, 200)} (#${n})`, message: [...said, last.join('\n')].filter(Boolean).join('\n\n') };
}

/**
 * Tests that take a second and have failed a train, by file and name: what two pull requests can break together though each
 * passed alone, on an older main. Add one when a train fails on it (2026-12-22: the guide's length, 6,833 of 6,800; 8 minutes lost).
 */
export const QUICK: [file: string, name: string][] = [['tests/m1.test.ts', 'guide: the core and its topics cover every component and command, and each stays small']];

/** What the quick checks say against the checkout at `dir`, or ''. One that is no longer there under its name says so: it would pass by running nothing. */
export function quick(dir: string, checks = QUICK): string {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  for (const [file, name] of checks) {
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, file], { cwd: dir, env, encoding: 'utf8', timeout: 30000 });
    if (r.status === 0 && /^ok \d+ - (?!.*# SKIP)/m.test(r.stdout) && r.stdout.includes(` - ${name}`)) continue;
    const why = r.error?.message ?? /^ +error: (.+)$/m.exec(r.stdout)?.[1] ?? (r.status === 0 ? 'no such test here' : `exit ${r.status}`);
    return `${file} "${name}": ${why}`;
  }
  return '';
}

/**
 * Squash each head onto `base` in the checkout `git` works in (detached). One that conflicts, or after which `check` has
 * something to say, is left out, and the rest go on.
 */
export function couple(git: Git, base: string, prs: { number: number; head: string; title: string; commits?: string[] }[], check: () => string = () => ''): { cars: Car[]; out: { number: number; why: string }[] } {
  git('checkout', '-q', '--detach', base);
  const from = git('rev-parse', 'HEAD'), before = check();
  if (before) throw new Error(`${base} fails before any pull request is on it: ${before}`);
  const cars: Car[] = [], out: { number: number; why: string }[] = [];
  for (const p of prs) {
    try { git('merge', '--squash', '-q', p.head); } catch {
      const files = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean);
      git('reset', '-q', '--hard');
      out.push({ number: p.number, why: files.length ? `conflicts in ${files.join(' ')}` : 'could not be merged' });
      continue;
    }
    if (!git('status', '--porcelain')) { out.push({ number: p.number, why: 'changes nothing here' }); continue; }
    // The text it will be merged with, then the record `land` reads back.
    const text = squashText(p.number, p.title, p.commits ?? []);
    git('commit', '-q', '--cleanup=verbatim', '-m', text.title, ...(text.message ? ['-m', text.message] : []), '-m', `Train-PR: ${p.number}\nTrain-Head: ${git('rev-parse', p.head)}\nTrain-Base: ${from}`);
    const why = check();
    if (why) { git('reset', '-q', '--hard', 'HEAD^'); out.push({ number: p.number, why: `fails here: ${why}` }); continue; }
    cars.push({ number: p.number, head: git('rev-parse', p.head), commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), ...text });
  }
  return { cars, out };
}

/** The cars of a train built by `couple`, in order, and the commit it was built on (which may be another train's last). */
export function cars(git: Git, branch: string): { base: string; cars: Car[] } {
  const list: Car[] = []; let at = git('rev-parse', branch), base = '';
  for (;;) {
    const m = at === base ? null : /^([^]*?)(?:^|\n\n)Train-PR: (\d+)\nTrain-Head: ([0-9a-f]{40})\nTrain-Base: ([0-9a-f]{40})$/.exec(git('log', '-1', '--format=%b', at));
    if (!m || (base && m[4] !== base)) { if (base && at !== base) throw new Error(`${branch} was changed since it was built`); return { base: at, cars: list.reverse() }; }
    base = m[4];
    list.push({ number: +m[2], head: m[3], commit: at, tree: git('rev-parse', `${at}^{tree}`), title: git('log', '-1', '--format=%s', at), message: m[1] });
    at = git('rev-parse', `${at}^`);
  }
}

export interface Run { status: string; conclusion: string | null; jobs: { name: string; conclusion: string | null }[] }
/**
 * What keeps a commit's ci.yml runs from having passed on all three OSes, or ''. A run whose macOS jobs were left out ends in
 * success all the same, so its jobs are looked at: `test` and `package` on each OS, every part, and the join of the parts.
 */
export function unpassed(runs: Run[]): string {
  if (!runs.length) return 'no run';
  for (const r of runs) {
    if (r.status !== 'completed' || r.conclusion !== 'success') return `a run is ${r.conclusion ?? r.status}`;
    for (const want of ['test (ubuntu', 'test (macos', 'test (windows', 'package (ubuntu', 'package (macos', 'package (windows', 'same-build']) {
      const js = r.jobs.filter((j) => j.name.startsWith(want));
      if (!js.length) return `no job ${want.replace('(', '').trim()}`;
      const bad = js.find((j) => j.conclusion !== 'success');
      if (bad) return `${bad.name} is ${bad.conclusion ?? 'not done'}`;
      // "test (OS, K, N)": parts 1..N, each there. One without N is the first, or the whole.
      const at = js.map((j) => /, (\d+)(?:, (\d+))?\)$/.exec(j.name)).filter((m) => m !== null), n = Math.max(0, ...at.map((m) => Number(m[2] ?? 1)));
      for (let k = 1; k <= n; k++) if (!at.some((m) => Number(m[1]) === k)) return `no part ${k} of ${n} of ${want.replace('(', '').trim()}`;
    }
  }
  return '';
}

/**
 * Why a pull request should not go on a train yet, or ''. `mac`: its own CI runs macOS (scripts/cios.mjs), as it touches what
 * has failed there alone; then all of that run must have passed on this head, for the train would only find it out later and
 * lose every other pull request's time (#479, 2026-12-22: 11 minutes, by a macOS part that was still running). One without
 * macOS goes on while its CI runs: the train runs all of that and more at the same time.
 */
export function notYet(runs: { status: string; conclusion: string | null }[], mac: boolean): string {
  const bad = runs.find((r) => r.status === 'completed' && r.conclusion !== 'success');
  if (bad) return `its own CI is ${bad.conclusion}`;
  if (!mac) return '';
  if (!runs.length) return 'its own CI, which runs macOS, has not begun';
  return runs.some((r) => r.status !== 'completed') ? 'its own CI, which runs macOS, has not ended' : '';
}

export interface Hub {
  /** What keeps this commit's CI from having passed on all three OSes (`unpassed`); '' when it has. */ unpassed(commit: string): Promise<string>;
  /** main's commit and its tree, as GitHub has them now. */ main(): Promise<{ commit: string; tree: string }>;
  /** The pull request's head commit now. */ head(n: number): Promise<string>;
  /** Squash-merge it with this text if its head is still `head`. */ merge(n: number, head: string, title: string, message: string): Promise<void>;
}

/** Merge the cars in order, checking before and after each; throws at the first thing that is not as built. */
export async function land(hub: Hub, base: { commit: string; tree: string }, list: Car[], write: boolean): Promise<number[]> {
  const last = list.at(-1);
  if (!last) throw new Error('the train is empty');
  const why = await hub.unpassed(last.commit);
  if (why) throw new Error(`CI has not passed on ${last.commit}: ${why}`);
  let want = base.tree;
  if ((await hub.main()).tree !== want) throw new Error('main is not where this train was built: build it again (or land the train under it first)');
  // All of them, before the first merge: half a train on main is a tree nobody tested.
  for (const c of list) { const now = await hub.head(c.number); if (now !== c.head) throw new Error(`#${c.number} is at ${now.slice(0, 7)}, the train has ${c.head.slice(0, 7)}: nothing merged`); }
  const done: number[] = [];
  if (!write) return done;
  for (const c of list) {
    if ((await hub.main()).tree !== want) throw new Error(`main moved during the merge, after ${done.map((n) => `#${n}`).join(' ') || 'none'}`);
    await hub.merge(c.number, c.head, c.title, c.message);
    done.push(c.number); want = c.tree;
    const { tree } = await hub.main();
    if (tree !== want) throw new Error(`STOP: after #${c.number} main's tree is ${tree}, the train's ${want}. Merged: ${done.map((n) => `#${n}`).join(' ')}. The next train starts from main as it is`);
  }
  return done;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, ...argv] = process.argv.slice(2), root = fileURLToPath(new URL('../', import.meta.url)), git = gitIn(root), repo = process.env.GITHUB_REPOSITORY ?? 'SeoJunLee-code/kiln';
  const api = (path: string, ...more: string[]): any => { const t = execFileSync('gh', ['api', `repos/${repo}/${path}`, ...more], { encoding: 'utf8', maxBuffer: 1 << 26 }); return t ? JSON.parse(t) : undefined; };
  try {
    if (cmd === 'build') {
      const numbers = argv.filter((a, i) => /^\d+$/.test(a) && argv[i - 1] !== '--on').map(Number), on = argv.includes('--on') ? argv[argv.indexOf('--on') + 1] : 'origin/main';
      if (!numbers.length) throw new Error('which pull requests?');
      if (git('status', '--porcelain')) throw new Error('this checkout has changes: use a worktree of its own');
      git('fetch', '-q', 'origin', 'main');
      const prs = numbers.map((n) => { const p = api(`pulls/${n}`); if (p.state !== 'open') throw new Error(`#${n} is ${p.state}`); git('fetch', '-q', 'origin', `refs/pull/${n}/head`); return { number: n, head: p.head.sha as string, title: p.title as string, commits: (api(`pulls/${n}/commits?per_page=100`) as any[]).map((c) => c.commit.message as string) }; });
      const early = argv.includes('--anyway') ? [] : prs.flatMap((p) => {
        const files = git('diff', '--name-only', `origin/main...${p.head}`).split('\n').filter(Boolean);
        const why = notYet(api(`actions/workflows/ci.yml/runs?event=pull_request&head_sha=${p.head}`).workflow_runs, !leftOut('pull_request', files).length);
        return why ? [{ number: p.number, why: `${why} (--anyway takes it)` }] : [];
      });
      // Back to where this checkout was, whatever happens: the script itself may not be on the train.
      let was = git('rev-parse', '--abbrev-ref', 'HEAD'); if (was === 'HEAD') was = git('rev-parse', 'HEAD');
      let t: ReturnType<typeof couple>, end = '';
      try { t = couple(git, on, prs.filter((p) => !early.some((e) => e.number === p.number)), () => quick(root)); end = git('rev-parse', 'HEAD'); } finally { git('checkout', '-q', was); }
      const name = `claude/train-${t.cars.map((c) => c.number).join('-').slice(0, 60)}-${end.slice(0, 7)}`;
      for (const o of [...early, ...t.out]) console.log(`left out #${o.number}: ${o.why}`);
      if (!t.cars.length) throw new Error('no car is left');
      git('branch', '-f', name, end);
      if (argv.includes('--push')) git('push', '-q', 'origin', name);
      console.log(`ok train ${name} cars=${t.cars.map((c) => `#${c.number}`).join(' ')} commit=${t.cars.at(-1)!.commit}${argv.includes('--push') ? '' : ' (not pushed)'}`);
    } else if (cmd === 'halves') {
      const t = cars(git, argv[0]).cars, h = Math.ceil(t.length / 2);
      if (t.length < 2) console.log(`#${t[0]?.number} fails alone: back to its author (or, if it passed before, find the flake)`);
      else for (const half of [t.slice(0, h), t.slice(h)]) console.log(`node scripts/train.ts build ${half.map((c) => c.number).join(' ')} --push`);
    } else if (cmd === 'land') {
      const t = cars(git, argv[0]), commitOf = (c: any): { commit: string; tree: string } => ({ commit: c.sha, tree: c.commit.tree.sha });
      const hub: Hub = {
        unpassed: async (c) => unpassed((api(`actions/workflows/ci.yml/runs?head_sha=${c}`).workflow_runs as any[]).map((r) => ({ status: r.status, conclusion: r.conclusion, jobs: api(`actions/runs/${r.id}/jobs?per_page=100`).jobs }))),
        main: async () => commitOf(api('commits/main')),
        head: async (n) => api(`pulls/${n}`).head.sha,
        merge: async (n, sha, title, message) => { api(`pulls/${n}/merge`, '-X', 'PUT', '-f', 'merge_method=squash', '-f', `sha=${sha}`, '-f', `commit_title=${title}`, '-f', `commit_message=${message}`); },
      };
      // How long this train waited for macOS runners: the numbers it was chosen by took that as 0.
      for (const r of api(`actions/workflows/ci.yml/runs?head_sha=${t.cars.at(-1)?.commit}`).workflow_runs) for (const j of api(`actions/runs/${r.id}/jobs?per_page=100`).jobs) if (j.name.includes('macos') && j.completed_at) {
        const m = (a: string, b: string): string => ((Date.parse(b) - Date.parse(a)) / 60000).toFixed(1);
        console.log(`${j.name}: waited ${m(j.created_at, j.started_at)} min, ran ${m(j.started_at, j.completed_at)} min`);
      }
      const write = argv.includes('--merge'), done = await land(hub, { commit: t.base, tree: git('rev-parse', `${t.base}^{tree}`) }, t.cars, write);
      console.log(write ? `ok landed ${done.map((n) => `#${n}`).join(' ')}: main's tree is the one CI passed` : `ok ready to land ${t.cars.map((c) => `#${c.number}`).join(' ')} (nothing merged: --merge)`);
    } else throw new Error('usage: build N... | halves BRANCH | land BRANCH (see the top of the file)');
  } catch (e) { console.log(`E train: ${(e as Error).message}`); process.exitCode = 1; }
}
