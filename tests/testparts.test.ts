import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { make } from '../src/evidence.ts';
import { parts, testFiles, uncovered } from '../scripts/testparts.ts';

const root = fileURLToPath(new URL('../', import.meta.url)), script = join(root, 'scripts/testparts.ts');

test('parts hold every file once, balanced, whatever the table knows', () => {
  const files = ['a', 'b', 'c', 'd', 'e', 'new'], times = { a: 10, b: 6, c: 5, d: 4, e: 1, gone: 99 };
  for (const n of [1, 2, 3, 8]) assert.deepEqual(uncovered(parts(files, times, n), files), []);
  assert.deepEqual(parts(files, times, 2), [['a', 'c', 'e'], ['b', 'd', 'new']]);
  assert.deepEqual(parts([...files].reverse(), times, 2), parts(files, times, 2));
  assert.deepEqual(uncovered(parts(files, {}, 3), files), []);
  const all = testFiles();
  assert.ok(all.includes('tests/testparts.test.ts'));
  assert.deepEqual(uncovered([1, 2, 3, 4, 5].map((k) => execFileSync(process.execPath, [script, '--part', String(k), '--of', '5'], { encoding: 'utf8' }).trim().split('\n')), all), []);
});

test('a file no part ran, or two did, or a part that did not end, fails the join; the counts of all parts are the record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-parts-')), all = testFiles(), half = [all.slice(0, 80), all.slice(80)];
  const log = (n: number, end = true): string => `✔ x (1ms)\n${end ? `ℹ tests ${n}\nℹ suites 0\nℹ pass ${n - 1}\nℹ fail 0\nℹ cancelled 0\nℹ skipped 1\n` : ''}`;
  const lay = (lists: string[][], end = true): void => {
    rmSync(dir, { recursive: true, force: true });
    lists.forEach((l, i) => { const d = join(dir, 'parts', `tests-windows-latest-${i + 1}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'files.txt'), l.join('\n') + '\n'); writeFileSync(join(d, 'tests.log'), log(10 * (i + 1), end || i === 0)); });
    mkdirSync(join(dir, 'records', 'evidence-windows-latest'), { recursive: true });
    writeFileSync(join(dir, 'records', 'evidence-windows-latest', 'evidence.json'), JSON.stringify(make({ commit: 'c', os: 'win32' })));
  };
  const joined = (oses = 'windows-latest'): { code: number | null; out: string } => { const r = spawnSync(process.execPath, [script, '--join', join(dir, 'records'), join(dir, 'parts'), '--oses', oses], { encoding: 'utf8' }); return { code: r.status, out: r.stdout }; };
  try {
    lay(half);
    const ok = joined();
    assert.equal(ok.code, 0, ok.out);
    const e = JSON.parse(readFileSync(join(dir, 'records', 'evidence-windows-latest', 'evidence.json'), 'utf8'));
    assert.deepEqual(e.tests, { tests: 30, pass: 28, fail: 0, skipped: 2 });
    assert.equal(e.gates.tests.verdict, 'pass');
    lay([half[0], half[1].slice(1)]);
    assert.match(joined().out, new RegExp(`K904 windows-latest: ${all[80].replaceAll('.', '\\.')} ran in no part`));
    assert.equal(joined().code, 1);
    lay([half[0], [...half[1], all[0]]]);
    assert.match(joined().out, /ran in 2 parts/);
    lay([half[0]]); // a part whose artifact never came
    assert.equal(joined().code, 1);
    // An OS the run must have, of which nothing came: not a run with one OS less.
    lay(half);
    assert.match(joined('windows-latest,macos-latest').out, /K904 macos-latest: no tests-macos-latest-K folder/);
    assert.deepEqual([joined('windows-latest,macos-latest').code, joined('').code], [1, 1]);
    lay(half, false);
    assert.match(joined().out, /its tests did not end/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('filetimes.mjs gives a line for each test file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-times-'));
  try {
    writeFileSync(join(dir, 'a.test.mjs'), "import { test } from 'node:test'; test('t', () => {});");
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const out = execFileSync(process.execPath, ['--test', `--test-reporter=${new URL('scripts/filetimes.mjs', new URL('../', import.meta.url)).href}`, 'a.test.mjs'], { cwd: dir, encoding: 'utf8', env });
    const x = JSON.parse(out.trim());
    assert.equal(x.file, 'a.test.mjs');
    assert.ok(x.ms > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
