// The platform boundary table (docs/ARCHITECTURE.md "Platform boundary") held to the code: every
// file it names exists, every file that branches on the operating system is named in it, and the
// shared modules it names import nothing from Node.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const doc = readFileSync(join(root, 'docs/ARCHITECTURE.md'), 'utf8');

/** The table's rows: boundary name and the files in its second cell. */
function rows(): { name: string; files: string[] }[] {
  const at = doc.indexOf('## Platform boundary');
  assert.ok(at >= 0, 'docs/ARCHITECTURE.md has a "Platform boundary" section');
  const section = doc.slice(at, doc.indexOf('\n## ', at + 1));
  return section.split('\n').filter((l) => l.startsWith('| ') && !/^\|[-| ]+\|$/.test(l) && !l.startsWith('| Boundary |')).map((l) => {
    const cells = l.split('|').slice(1, -1);
    return { name: cells[0].trim(), files: [...cells[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]) };
  });
}

/** Source files Kiln itself runs (not tests, benches or installed packages). */
function sources(): string[] {
  const out: string[] = [];
  const walk = (d: string, deep: boolean) => {
    for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) { if (deep && e.name !== 'node_modules') walk(p, deep); }
      else if (/\.(ts|cjs|mjs|js)$/.test(e.name)) out.push(p);
    }
  };
  walk('src', true);
  walk('web', true);
  for (const b of readdirSync(join(root, 'backends'))) if (existsSync(join(root, 'backends', b, 'index.ts'))) walk(`backends/${b}`, false);
  return out.sort();
}

test('boundary: the table names files that exist, eight boundaries or more', () => {
  const rs = rows();
  assert.ok(rs.length >= 8, `${rs.length} rows`);
  for (const r of rs) {
    assert.ok(r.files.length, `${r.name} names its files`);
    for (const f of r.files) assert.ok(existsSync(join(root, f)), `${r.name}: ${f} does not exist`);
  }
});

test('boundary: a file that branches on the operating system is named in the table', () => {
  const named = new Set(rows().flatMap((r) => r.files));
  const branching = sources().filter((f) => /process\.platform\b|\bplatform\(\)/.test(readFileSync(join(root, f), 'utf8')));
  assert.ok(branching.length >= 5, `found ${branching.length}: the search still finds them`);
  const missing = branching.filter((f) => !named.has(f));
  assert.deepEqual(missing, [], 'add these to the "Platform boundary" table in docs/ARCHITECTURE.md, or move the branch into a file that is there');
});

test('boundary: the shared modules import nothing from Node', () => {
  const shared = rows().find((r) => r.name === 'Node or browser');
  assert.ok(shared && shared.files.length >= 5);
  for (const f of shared.files) {
    const text = readFileSync(join(root, f), 'utf8');
    assert.doesNotMatch(text, /from ['"]node:|require\(['"]node:|import\(['"]node:/, f);
  }
});
