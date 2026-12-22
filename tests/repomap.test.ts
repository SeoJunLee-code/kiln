// The map of the engine's source for the sessions that work on it: what a file declares and
// imports, an index read again only where a file changed, and the tests a change reaches.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { affected, failedFiles, index, missed, scan, task } from '../scripts/repomap.ts';
import type { Index } from '../scripts/repomap.ts';

test('repomap: top-level declarations and local imports are read from the text', () => {
  const e = scan('src/a.ts', [
    "import { b } from './b.ts';",
    "import type { C } from '../web/c.ts';",
    'export function run(x: number): void {}',
    'export const LIMIT = 3;',
    'class Hidden {}',
    "const w = new Worker(new URL('./worker.ts', import.meta.url));",
    "  const late = await import('./late.ts');",
    "import { x } from 'node:fs';",
  ].join('\n'));
  assert.deepEqual(e.imports, ['src/b.ts', 'src/late.ts', 'src/worker.ts', 'web/c.ts']);
  assert.deepEqual(e.symbols.map((s) => `${s.exported ? 'export ' : ''}${s.kind} ${s.name}:${s.line}`), ['export function run:3', 'export const LIMIT:4', 'class Hidden:5', 'const w:6']);
});

test('repomap: the index reads again only the files whose content changed', () => {
  const root = mkdtempSync(join(tmpdir(), 'kiln-repomap-')), cache = join(root, '.cache', 'map.json');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'a.ts'), 'export const A = 1;\n');
  writeFileSync(join(root, 'src', 'b.ts'), "import { A } from './a.ts';\n");
  assert.deepEqual([index(root, cache).read, index(root, cache).reused], [2, 2]);
  writeFileSync(join(root, 'src', 'b.ts'), "import { A } from './a.ts';\nexport const B = A;\n");
  const third = index(root, cache);
  assert.deepEqual([third.read, third.reused], [1, 1]);
  assert.deepEqual(third.idx.files['src/b.ts'].symbols.map((s) => s.name), ['B']);
});

test('repomap: a change reaches the tests that import it, start the CLI on it, open the player, or name it', () => {
  const entry = (imports: string[]): Index['files'][string] => ({ hash: '', lines: 1, imports, symbols: [] });
  const idx: Index = { version: 1, files: {
    'src/cli.ts': entry(['src/commands.ts']), 'src/commands.ts': entry(['src/sim.ts']), 'src/sim.ts': entry([]), 'src/png.ts': entry([]),
    'src/lonely.ts': entry([]),
    'tests/a.test.ts': entry(['src/commands.ts']), 'tests/b.test.ts': entry([]), 'tests/c.test.ts': entry(['src/png.ts']), 'tests/d.test.ts': entry([]),
  } };
  const text: Record<string, string> = { 'tests/a.test.ts': '', 'tests/b.test.ts': "spawn(node, [cli.ts, 'mcp'])", 'tests/c.test.ts': "read('docs/PARITY.md')", 'tests/d.test.ts': 'await launch({})' };
  const read = (f: string): string => text[f] ?? '';
  assert.deepEqual(affected(['src/sim.ts'], idx, read), ['tests/a.test.ts', 'tests/b.test.ts', 'tests/d.test.ts']);
  assert.deepEqual(affected(['docs/PARITY.md'], idx, read), ['tests/c.test.ts']);
  assert.deepEqual(affected(['tests/c.test.ts', 'README.md'], idx, read), ['tests/c.test.ts']);
  assert.deepEqual(affected(['src/png.ts'], idx, read), ['tests/c.test.ts', 'tests/d.test.ts']);
  assert.equal(affected(['package.json'], idx, read), null, 'a change no rule narrows runs everything');
  assert.equal(affected(['src/lonely.ts'], { ...idx, files: { ...idx.files, 'tests/d.test.ts': entry([]) } }, (f) => (f === 'tests/d.test.ts' ? '' : read(f))), null, 'engine code no test reaches runs everything');
  // A physics backend is imported by a name made while running: what reaches src/physics.ts reaches it (until 2026-12-22
  // a change to one chose 4 test files, none of them of physics).
  const phys: Index = { version: 1, files: { ...idx.files, 'src/sim.ts': entry(['src/physics.ts']), 'src/physics.ts': entry([]) } };
  assert.deepEqual(affected(['backends/box2d/index.ts'], phys, read), ['tests/a.test.ts', 'tests/b.test.ts', 'tests/d.test.ts']);
  assert.deepEqual(affected(['backends/box2d/kb/world.c'], phys, read), affected(['src/physics.ts'], phys, read));
  assert.deepEqual(affected(['examples/one.kiln'], idx, (f) => (f === 'tests/c.test.ts' ? "readdirSync('examples')" : read(f))), ['tests/c.test.ts'], 'a test of the whole folder');
  assert.equal(affected(['forge/one.kiln'], idx, read), null, 'a game the engine is held to that no test names runs everything');
  // ROADMAP N3: a test that reads a file the selection cannot see (here through a path it builds) is
  // left out on purpose; when it fails in the full run, missed names it.
  const log = 'ℹ tests 9\nℹ fail 2\n\n✖ failing tests:\n\ntest at tests/a.test.ts:12:1\n✖ reads the scoreboard (3ms)\n  AssertionError\n\ntest at tests/c.test.ts:4:1\n✖ parity (1ms)\n';
  assert.deepEqual(failedFiles(log), ['tests/a.test.ts', 'tests/c.test.ts']);
  assert.deepEqual(failedFiles(log.replace(/\n/g, '\r\n').replace(/\r\n/g, '\n')), ['tests/a.test.ts', 'tests/c.test.ts']);
  assert.deepEqual(failedFiles('ℹ tests 9\nℹ fail 0\n'), []);
  assert.deepEqual(missed(failedFiles(log), affected(['docs/PARITY.md'], idx, read)), ['tests/a.test.ts']);
  assert.deepEqual(missed(failedFiles(log), affected(['package.json'], idx, read)), [], 'everything was chosen: nothing missed');
});

test('repomap --task (N5): the definition with its comment, the uses outside it and outside tests, and the tests in two groups', () => {
  const text: Record<string, string> = {
    'src/a.ts': ['// the speed cap', '', '/** in tiles a tick */', 'export function limit(x: number): number {', '  return limit0(x);', '}', '', '// what comes next', 'export const OTHER = 1;'].join('\n'),
    'src/b.ts': "import { limit } from './a.ts';\nconst y = limit(3); // limiting\nconst limited = 1;",
    'tests/a.test.ts': "import { limit } from '../src/a.ts';\nlimit(1);",
    'tests/b.test.ts': "import { y } from '../src/b.ts';",
    'tests/c.test.ts': 'nothing',
  };
  const idx: Index = { version: 1, files: {} };
  for (const [f, t] of Object.entries(text)) idx.files[f] = { hash: '', ...scan(f, t) };
  const read = (f: string) => text[f] ?? '';
  const t = task('limit', idx, read);
  assert.equal(t.defs.length, 1);
  assert.deepEqual({ ...t.defs[0], text: undefined }, { file: 'src/a.ts', line: 4, from: 3, kind: 'function', exported: true, text: undefined, more: 0 });
  assert.deepEqual(t.defs[0].text, ['/** in tiles a tick */', 'export function limit(x: number): number {', '  return limit0(x);', '}'], 'its own comment, not the one above it that is a blank line away, nor the next one');
  assert.deepEqual(t.uses, ["src/b.ts:1 import { limit } from './a.ts';", 'src/b.ts:2 const y = limit(3); // limiting'], 'whole words; not in tests; not inside the definition');
  assert.deepEqual(t.tests, { naming: ['tests/a.test.ts'], reaching: ['tests/b.test.ts'] });
  assert.deepEqual(task('limit', idx, read, 1, 2).defs[0].more, 2);
  assert.equal(task('limit', idx, read, 1).usesMore, 1);
  assert.deepEqual(task('nothing', idx, read).tests.naming, [], 'no definition: no tests listed');
});

test('repomap --task on this repository: one answer, and a name it does not know fails', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const run = (name: string) => spawnSync(process.execPath, ['scripts/repomap.ts', '--task', name], { cwd: root, encoding: 'utf8' });
  const ok = run('disagreements');
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /^def src\/evidence\.ts:\d+ export function disagreements \(last commit /m);
  assert.match(ok.stdout, /^use scripts\/evidence\.ts:\d+ /m);
  assert.match(ok.stdout, /^tests naming it: .*tests\/evidence\.test\.ts/m);
  assert.match(ok.stdout, /^ok task disagreements defined=1 /m);
  const no = run('noSuchNameAnywhere');
  assert.equal(no.status, 1);
  assert.match(no.stdout, /^fail task noSuchNameAnywhere: no top-level definition/);
});
