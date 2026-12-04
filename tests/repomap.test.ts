// The map of the engine's source for the sessions that work on it: what a file declares and
// imports, an index read again only where a file changed, and the tests a change reaches.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { affected, index, ownerOf, scan } from '../scripts/repomap.ts';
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
  assert.equal(ownerOf('src/sim.ts'), 'opus', 'every routed file is Opus\'s since 2026-12-03');
  assert.equal(ownerOf('src/session.ts'), 'opus');
  assert.equal(ownerOf('docs/x.md'), 'any');
});
