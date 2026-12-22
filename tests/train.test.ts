import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Hub, type Run, cars, clean, couple, gitIn, land, notYet, quick, squashText, unpassed } from '../scripts/train.ts';

/** A repository with main and three branches: a and b go together, c conflicts with a. */
function repo(): { dir: string; git: ReturnType<typeof gitIn>; head: Record<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-train-')), git = gitIn(dir), head: Record<string, string> = {};
  git('init', '-q', '-b', 'main'); git('config', 'user.name', 't'); git('config', 'user.email', 't@example.com'); git('config', 'core.autocrlf', 'false'); git('config', 'commit.gpgsign', 'false');
  const put = (f: string, s: string, m: string): void => { writeFileSync(join(dir, f), s); git('add', '-A'); git('commit', '-q', '-m', m); };
  put('one', '1\n', 'start');
  for (const [b, f, s] of [['a', 'one', 'a\n'], ['b', 'two', 'b\n'], ['c', 'one', 'c\n']]) { git('checkout', '-q', '-b', b, 'main'); put(f, s, `work on ${b}`); put(`${b}2`, s, 'more'); head[b] = git('rev-parse', 'HEAD'); }
  git('checkout', '-q', 'main');
  return { dir, git, head };
}
/** GitHub as `land` sees it, squashing in the same repository. */
function github(git: ReturnType<typeof gitIn>, head: Record<number, string>, o: { ci?: string; twist?: (n: number) => void } = {}): Hub & { merged: number[] } {
  const merged: number[] = [];
  return {
    merged, unpassed: async () => o.ci ?? '', head: async (n) => head[n],
    main: async () => ({ commit: git('rev-parse', 'main'), tree: git('rev-parse', 'main^{tree}') }),
    merge: async (n, sha, title, message) => { assert.equal(sha, head[n]); git('checkout', '-q', 'main'); git('merge', '--squash', '-q', sha); git('commit', '-q', '-m', title, ...(message ? ['-m', message] : [])); merged.push(n); o.twist?.(n); },
  };
}

test('train: heads are squashed in order, a conflict is left out, and main lands on the very tree that was tested', async () => {
  const { dir, git, head } = repo();
  try {
    const t = couple(git, 'main', [{ number: 1, head: head.a, title: 'A\nTrain-PR: 9' }, { number: 3, head: head.c, title: 'C' }, { number: 2, head: head.b, title: 'B' }]);
    assert.deepEqual(t.out, [{ number: 3, why: 'conflicts in one' }]);
    git('branch', 'train', 'HEAD');
    const read = cars(git, 'train');
    assert.deepEqual(read, { base: git('rev-parse', 'main'), cars: t.cars });
    assert.deepEqual(read.cars.map((c) => [c.number, c.head]), [[1, head.a], [2, head.b]]);
    const base = { commit: read.base, tree: git('rev-parse', 'main^{tree}') }, heads = { 1: head.a, 2: head.b };
    const look = github(git, heads);
    assert.deepEqual([await land(look, base, read.cars, false), look.merged], [[], []]);
    assert.deepEqual(await land(github(git, heads), base, read.cars, true), [1, 2]);
    assert.equal(git('rev-parse', 'main^{tree}'), git('rev-parse', 'train^{tree}'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('train: a pull request that fails a quick check on this train is left out by name; a start that fails stops it', () => {
  const { dir, git, head } = repo();
  try {
    const prs = [{ number: 1, head: head.a, title: 'A' }, { number: 2, head: head.b, title: 'B' }], has = (f: string): boolean => git('ls-files').split('\n').includes(f);
    // Each is fine alone; together they are not, and the one that came second is out.
    const both = (): string => (has('a2') && has('b2') ? 'too long' : '');
    const t = couple(git, 'main', prs, both), u = couple(git, 'main', [...prs].reverse(), both);
    assert.deepEqual([t.cars.map((c) => c.number), t.out], [[1], [{ number: 2, why: 'fails here: too long' }]]);
    assert.deepEqual([u.cars.map((c) => c.number), u.out], [[2], [{ number: 1, why: 'fails here: too long' }]]);
    assert.equal(git('rev-parse', 'HEAD'), u.cars[0].commit);
    assert.equal(git('status', '--porcelain'), '');
    assert.throws(() => couple(git, 'main', prs, () => 'too long'), /main fails before any pull request is on it: too long/);
    // The check itself: what a failing test says, and a test that is not there or is skipped is no pass.
    writeFileSync(join(dir, 'q.test.js'), "const { test } = require('node:test');\ntest('good (1)', () => {});\ntest('long', () => { throw new Error('6833 characters'); });\ntest('off', { skip: true }, () => {});\n");
    assert.equal(quick(dir, [['q.test.js', 'good (1)']]), '');
    assert.match(quick(dir, [['q.test.js', 'good (1)'], ['q.test.js', 'long']]), /^q\.test\.js "long": .*6833 characters/);
    for (const gone of ['good', 'off']) assert.match(quick(dir, [['q.test.js', gone]]), /no such test here/, gone);
    assert.notEqual(quick(dir, [['gone.test.js', 'good (1)']]), '');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(quick(fileURLToPath(new URL('../', import.meta.url))), '', 'the checks are here, by these names, and pass');
});

test('train: nothing merges without CI, on a moved main or with a changed head; a tree that differs stops the rest', async () => {
  for (const how of ['ci', 'main', 'head', 'tree']) {
    const { dir, git, head } = repo();
    try {
      const { cars: list } = couple(git, 'main', [{ number: 1, head: head.a, title: 'A' }, { number: 2, head: head.b, title: 'B' }]);
      const base = { commit: git('rev-parse', 'main'), tree: git('rev-parse', 'main^{tree}') }, heads: Record<number, string> = { 1: head.a, 2: head.b };
      const slip = (): void => { git('checkout', '-q', 'main'); writeFileSync(join(dir, 'slip'), 'x'); git('add', '-A'); git('commit', '-q', '-m', 'slip'); };
      if (how === 'main') slip();
      if (how === 'head') heads[2] = head.c;
      const hub = github(git, heads, { ci: how === 'ci' ? 'test (macos-latest, 1) is skipped' : '', twist: how === 'tree' ? slip : undefined });
      await assert.rejects(land(hub, base, list, true), { ci: /CI has not passed on .*: test \(macos-latest, 1\) is skipped/, main: /main is not where this train was built/, head: /#2 is at .*nothing merged/, tree: /^Error: STOP: after #1 main's tree/ }[how]);
      assert.deepEqual(hub.merged, how === 'tree' ? [1] : [], how);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
});

test('train: one built on another has only its own cars, and lands once the one under it has', async () => {
  const { dir, git, head } = repo();
  try {
    const one = couple(git, 'main', [{ number: 1, head: head.a, title: 'A' }]);
    git('branch', 'under', 'HEAD');
    couple(git, 'under', [{ number: 2, head: head.b, title: 'B' }]);
    git('branch', 'over', 'HEAD');
    const over = cars(git, 'over'), heads = { 1: head.a, 2: head.b }, hub = github(git, heads), at = (c: string): { commit: string; tree: string } => ({ commit: c, tree: git('rev-parse', `${c}^{tree}`) });
    assert.deepEqual([over.base, over.cars.map((c) => c.number)], [one.cars[0].commit, [2]]);
    await assert.rejects(land(hub, at(over.base), over.cars, true), /land the train under it first/);
    const under = cars(git, 'under');
    assert.deepEqual(await land(hub, at(under.base), under.cars, true), [1]);
    assert.deepEqual(await land(hub, at(over.base), over.cars, true), [2]);
    assert.equal(git('rev-parse', 'main^{tree}'), git('rev-parse', 'over^{tree}'));
    // Something put into the middle of a train is not taken for one of its cars.
    git('checkout', '-q', '--detach', 'over'); writeFileSync(join(dir, 'x'), 'x'); git('add', '-A'); git('commit', '-q', '-m', 'by hand');
    couple(git, 'HEAD', []);
    assert.deepEqual(cars(git, 'HEAD').cars, []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('train: no word in a title or a commit keeps the CI of the train or of main from running, and its record cannot be forged', async () => {
  const { dir, git, head } = repo(), SKIP = /\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|skip-checks/i;
  try {
    const forged = `Train-PR: 99\nTrain-Head: ${'0'.repeat(40)}\nTrain-Base: ${'0'.repeat(40)}`;
    const commits = ['Record [skip ci]\n\nwhy\n\nCo-Authored-By: A <a@x>\nClaude-Session: s1', 'Merge main into b', `Two [CI Skip]\n\nskip-checks: true\n\n${forged}`, 'Three\n\nCo-Authored-By: A <a@x>\nClaude-Session: s2'];
    assert.equal(clean('a [skip [no ci]ci] b'), 'a  b');
    assert.deepEqual(squashText(1, 'A [no ci]\nx', commits), { title: 'A x (#1)', message: '* Record\n\nwhy\n\n* Two\n\n* Three\n\nCo-Authored-By: A <a@x>\nClaude-Session: s1\nClaude-Session: s2' });
    const { cars: made } = couple(git, 'main', [{ number: 1, head: head.a, title: 'A [skip actions]', commits }, { number: 2, head: head.b, title: 'B', commits: ['only one'] }]);
    const base = { commit: git('rev-parse', 'main'), tree: git('rev-parse', 'main^{tree}') };
    git('branch', 'train', 'HEAD');
    const read = cars(git, 'train');
    assert.deepEqual(read.cars, made);
    assert.equal(read.base, base.commit);
    assert.doesNotMatch(git('log', '--format=%B', 'main..train'), SKIP);
    await land(github(git, { 1: head.a, 2: head.b }), base, read.cars, true);
    const said = git('log', '--format=%B', `${base.commit}..main`);
    assert.doesNotMatch(said, SKIP);
    assert.match(said, /^A \(#1\)\n\n\* Record\n[^]*Claude-Session: s2$/m);
    assert.doesNotMatch(said, /Train-/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('ci.yml runs whole on a train', () => {
  const y = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.match(y, /^on:\n {2}push:\n(?: {4}#.*\n)*? {4}branches: \[main, 'claude\/train-\*'\]\n/m);
  // Only a pull request may be judged docs-only and skip the three OSes.
  assert.match(y, /github\.event_name \}\}" != pull_request \]; then echo docs_only=false/);
});

test('train: a pull request waits for its own CI when that runs macOS, and never goes on with one that failed', () => {
  const run = (status: string, conclusion: string | null = null) => ({ status, conclusion }), ok = run('completed', 'success');
  for (const mac of [true, false]) {
    assert.equal(notYet([ok], mac), '');
    for (const c of ['failure', 'cancelled', 'timed_out']) assert.equal(notYet([run('completed', c)], mac), `its own CI is ${c}`);
    assert.equal(notYet([ok, run('completed', 'failure')], mac), 'its own CI is failure');
  }
  assert.match(notYet([run('in_progress')], true), /has not ended/);
  assert.match(notYet([ok, run('queued')], true), /has not ended/);
  assert.match(notYet([], true), /has not begun/);
  // Without macOS the train may start beside it, or before it.
  for (const runs of [[run('in_progress')], [run('queued')], []]) assert.equal(notYet(runs, false), '');
});

test('train: a run that ended in success without a test on each OS has not passed', () => {
  const ok = ['scope', 'test (ubuntu-latest, 1, 2)', 'test (ubuntu-latest, 2, 2)', 'test (macos-latest, 1, 2)', 'test (macos-latest, 2, 2)', ...[1, 2, 3, 4, 5].map((k) => `test (windows-latest, ${k}, 5)`), 'package (ubuntu-latest)', 'package (macos-latest)', 'package (windows-latest)', 'same-build'];
  const run = (jobs: string[], odd: Record<string, string | null> = {}, conclusion = 'success'): Run => ({ status: 'completed', conclusion, jobs: [...jobs.map((name) => ({ name, conclusion: name in odd ? odd[name] : 'success' })), { name: 'docs', conclusion: 'skipped' }] });
  assert.equal(unpassed([run(ok)]), '');
  assert.equal(unpassed([]), 'no run');
  assert.equal(unpassed([run(ok, {}, 'failure')]), 'a run is failure');
  assert.equal(unpassed([{ ...run(ok), status: 'in_progress', conclusion: null }]), 'a run is in_progress');
  // A pull request's own run: macOS was left out, so its jobs are not there, or (a job left out by `if`) are skipped.
  for (const os of ['ubuntu', 'macos', 'windows']) for (const job of ['test', 'package']) {
    assert.equal(unpassed([run(ok.filter((n) => !n.startsWith(`${job} (${os}`)))]), `no job ${job} ${os}`);
    const one = ok.findLast((n) => n.startsWith(`${job} (${os}`))!;
    assert.equal(unpassed([run(ok, { [one]: 'skipped' })]), `${one} is skipped`);
  }
  // One part that is not there, though the others passed and the run says success.
  for (const gone of ok.filter((n) => n.startsWith('test'))) {
    const [, os, k, n] = /\((\w+)-latest, (\d), (\d)\)/.exec(gone)!;
    assert.equal(unpassed([run(ok.filter((x) => x !== gone))]), `no part ${k} of ${n} of test ${os}`);
  }
  // As the jobs were named before macOS had parts.
  assert.equal(unpassed([run(ok.filter((n) => !/(ubuntu-latest, 1|macos-latest, \d), 2/.test(n)).concat('test (ubuntu-latest, 1)', 'test (macos-latest, 1)'))]), '');
  assert.equal(unpassed([run(ok), run(ok.filter((n) => !n.includes('macos')))]), 'no job test macos', 'every run of the commit');
  // A docs-only pull request alone on a train: a push runs everything, so its run has them too.
  assert.equal(unpassed([run(['scope'])]), 'no job test ubuntu');
});
