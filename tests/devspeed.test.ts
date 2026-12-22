import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type Job, type Pr, type Run, activeHours, chain, cutIdle, gaps, stagesOf } from '../lab/devspeed/stages.ts';

const at = (m: number): string => new Date(Date.UTC(2026, 11, 21) + m * 60000).toISOString();
const job = (name: string, created: number, started: number, completed: number): Job => ({ name, attempt: 1, created: at(created), started: at(started), completed: at(completed), conclusion: 'success' });
const run = (id: number, created: number, jobs: Job[]): Run => ({ id, sha: String(id), created: at(created), attempt: 1, conclusion: 'success', jobs });

test('a run is decided by the chain of jobs that ended last: each wait and run on it, nothing beside it', () => {
  const c = chain(run(1, 0, [job('scope', 0, 1, 2), job('test (macos)', 2, 20, 30), job('test (ubuntu)', 2, 2, 9), job('same-build', 30, 31, 32)]))!;
  assert.deepEqual(c.jobs.map((j) => [j.name, j.wait, j.run]), [['scope', 1, 1], ['test (macos)', 18, 10], ['same-build', 1, 1]]);
  assert.equal(c.wait + c.run, 32);
});

test("every minute of a pull request is in one stage, and a head replaced while its CI ran is work", () => {
  const pr: Pr = { number: 1, title: 't', branch: 'b', base: 'main', created: at(0), merged: at(100), commits: [], runs: [
    run(1, 0, [job('t', 0, 0, 30)]), // replaced at 10
    run(2, 10, [job('t', 10, 15, 25)]), // finished; the next head came at 40
    run(3, 40, [job('t', 40, 50, 70)]), // the last; merged at 100
  ] };
  const s = stagesOf(pr).stages;
  assert.deepEqual(s, { work: 10, ciWait: 15, ciRun: 30, rework: 15, mergeWait: 30 });
  assert.equal(Object.values(s).reduce((a, b) => a + b, 0), 100);
});

test('hours with nothing happening are not active, and cut out of the clock', () => {
  const h = 3600000, times = [1 * h, 2 * h, 12 * h];
  assert.equal(activeHours(times, 0, 13 * h), 3);
  assert.deepEqual(gaps(times, 0, 13 * h), [[2 * h, 12 * h]]);
  const x = cutIdle({ created: new Date(h).toISOString(), merged: new Date(12.5 * h).toISOString(), title: 'x' }, [[2 * h, 12 * h]]);
  assert.equal(Date.parse(x.merged) - Date.parse(x.created), 1.5 * h);
});

test('ci.yml: made faster without a check less: every check on three OSes, and only a replaced pull request head is stopped', () => {
  const y = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const jobs = new Map(y.slice(y.indexOf('\njobs:\n')).split(/^ {2}(?=[\w-]+:\n)/m).slice(1).map((j) => [j.split(':')[0], j]));
  const all = { test: ['tests/*.test.ts', 'scripts/hashes.ts --check', 'scripts/evidence.ts --out'], package: ['tests/desktop.test.ts', 'tests/package.test.ts', "KILN_ELECTRON_TEST: '1'", 'scripts/npxcheck.ts', '--engine --out', '--check'] };
  for (const [name, checks] of Object.entries(all)) {
    const j = jobs.get(name)!;
    assert.match(j, /os: \[ubuntu-latest, macos-latest, windows-latest\]/, name);
    for (const c of checks) assert.ok(j.includes(c), `${name}: ${c}`);
  }
  assert.ok(jobs.get('same-build')!.includes('scripts/evidence.ts --same'));
  assert.match(y, /group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.sha \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  assert.ok(!y.includes('continue-on-error'));
});
