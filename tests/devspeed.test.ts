import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commands, gone, testNames } from '../lab/devspeed/checks.ts';
import { newest } from '../lab/devspeed/mainqueue.ts';
import { leftOut } from '../scripts/cios.mjs';
import { finish } from '../lab/devspeed/queue.ts';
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

test('ci.yml: made faster without a check less: every check on three OSes, and only a replaced pull request head is stopped while it runs', () => {
  const y = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const jobs = new Map(y.slice(y.indexOf('\njobs:\n')).split(/^ {2}(?=[\w-]+:\n)/m).slice(1).map((j) => [j.split(':')[0], j]));
  const all = { test: ['scripts/testparts.ts --part', 'node --test '], package: ['scripts/hashes.ts --check', 'scripts/evidence.ts --out', 'tests/desktop.test.ts', 'tests/package.test.ts', "KILN_ELECTRON_TEST: '1'", 'scripts/npxcheck.ts', '--engine --out', './.github/actions/bundlecheck'] };
  for (const [name, checks] of Object.entries(all)) {
    const j = jobs.get(name)!;
    for (const os of ['ubuntu', 'macos', 'windows']) assert.match(j, new RegExp(`os: .*${os}-latest`), `${name} ${os}`);
    for (const c of checks) assert.ok(j.includes(c), `${name}: ${c}`);
  }
  assert.ok(jobs.get('same-build')!.includes('scripts/evidence.ts --same') && jobs.get('same-build')!.includes('scripts/testparts.ts --join'));
  // The parts are 1..N of N, each once, on every OS; only what cios.mjs says is left out. Ubuntu's and macOS's are the
  // matrix itself: an `include` line for macOS would bring back what `exclude` took out.
  const t = jobs.get('test')!, w = [...t.matchAll(/windows-latest, part: (\d+), of: (\d+)/g)].map((m) => [+m[1], +m[2]]);
  assert.deepEqual(w, w.map((_, i) => [i + 1, w.length]));
  assert.ok(w.length > 1);
  const [, part, of] = /\n {8}os: \[ubuntu-latest, macos-latest\]\n(?: {8}#.*\n)* {8}part: \[(.*)\]\n {8}of: \[(\d+)\]\n/.exec(t)!;
  assert.deepEqual(part.split(', ').map(Number), Array.from({ length: +of }, (_, i) => i + 1));
  assert.ok(!/\{ os: (?:ubuntu|macos)/.test(t) && t.includes('--part ${{ matrix.part }} --of ${{ matrix.of }} '));
  assert.equal(y.match(/exclude: .*/g)!.join('\n'), Array(2).fill('exclude: ${{ fromJSON(needs.scope.outputs.skip) }}').join('\n'));
  assert.ok(jobs.get('same-build')!.includes('--oses ${{ needs.scope.outputs.oses }}'));
  // Main's pushes share a group in which nothing that runs is stopped; a run started again, and a train, are apart from it.
  assert.ok(y.includes("\n  group: ci-${{ github.event.pull_request.number || (github.ref == 'refs/heads/main' && github.run_attempt == 1 && 'main') || github.sha }}\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n"));
  assert.ok(!y.includes('continue-on-error'));
  // A job that hangs is stopped, in every workflow a pull request runs.
  for (const w of ['ci', 'images', 'physgate', 'triage', 'prbody']) {
    const t = readFileSync(new URL(`../.github/workflows/${w}.yml`, import.meta.url), 'utf8');
    assert.equal(t.match(/^ {4}timeout-minutes: \d+/gm)?.length, t.match(/^ {4}runs-on:/gm)!.length, w);
  }
});

test('checks.ts sees a command dropped on one OS, and not that jobs were joined', () => {
  const job = (name: string, oses: string, steps: string): string => `  ${name}:\n    strategy:\n      matrix:\n        os: [${oses}]\n    runs-on: \${{ matrix.os }}\n    steps:\n${steps}`;
  const a = '      - run: node a.ts\n', b = "      - name: b\n        run: |\n          x=1\n          node b.ts\n        env:\n          K: '1'\n", w = "      - if: runner.os == 'Windows'\n        run: node w.ts\n";
  const three = 'ubuntu-latest, macos-latest, windows-latest', head = 'on: push\n\njobs:\n';
  const apart = commands(head + job('one', three, a) + job('two', three, b + w)), joined = commands(head + job('all', three, a + b + w));
  assert.equal(apart.size, 7);
  assert.deepEqual(gone(apart, joined), []);
  assert.deepEqual(gone(apart, commands(head + job('one', three, a) + job('two', 'ubuntu-latest, windows-latest', b + w))), ["macos | x=1 ; node b.ts [K: '1']"]);
  assert.deepEqual([...testNames("2026-12-22T00:00:00.1Z ✔ one: a (b) (12.5ms)\n✖ two (3ms)\n﹣ three (0.1ms) # SKIP\nℹ pass 1\n")], ['one: a (b)', 'two', 'three']);
});

test('the queue: jobs wait for places; one pull request alone ends with its longest job', () => {
  const plan = [{ os: 'macos' as const, min: 10 }, { os: 'windows' as const, min: 4 }];
  assert.deepEqual(finish(plan, 1, { total: 20, macos: 5 }), [10]);
  assert.deepEqual(finish(plan, 3, { total: 20, macos: 1 }), [10, 20, 30]);
});

test("main's queue: the run that runs ends, the newest that waits is next and answers for those before it", () => {
  assert.deepEqual(newest([0, 2, 4, 6, 100], 10), { merges: [1, 3, 1], waits: [10, 18, 16, 14, 10] });
  assert.deepEqual(newest([0, 5, 12], 10), { merges: [1, 1, 1], waits: [10, 15, 18] });
});

test('cios: only a pull request leaves an OS out, only macOS, and not when it touches what fails there alone', () => {
  assert.deepEqual(leftOut('pull_request', ['src/solve.ts', 'web/player.ts', 'docs/STATE.md']), ['macos-latest']);
  assert.deepEqual(leftOut('push', ['src/solve.ts']), []);
  assert.deepEqual(leftOut('push', []), []);
  for (const f of ['backends/box2d/index.ts', 'src/chrome.ts', 'src/package.ts', 'src/window.cjs', 'web/gpu.ts', 'web/gl.ts', '.github/workflows/ci.yml', '.github/actions/bundlecheck/action.yml', 'scripts/cios.mjs']) assert.deepEqual(leftOut('pull_request', ['README.md', f]), [], f);
  const say = (event: string, files: string): string => execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/cios.mjs', import.meta.url)), event], { input: files, encoding: 'utf8' });
  assert.equal(say('pull_request', 'src/solve.ts\n'), 'skip=[{"os":"macos-latest"}]\noses=ubuntu-latest,windows-latest\n');
  assert.equal(say('push', ''), 'skip=[]\noses=ubuntu-latest,macos-latest,windows-latest\n');
});
