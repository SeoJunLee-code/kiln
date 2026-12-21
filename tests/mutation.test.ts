// The planted bugs (proof/mutation): the same from the same seed, one change each and never to the
// expects or the inputs, and what measure.ts writes goes into the evidence record.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KINDS, games, mutants } from '../proof/mutation/mutants.ts';
import { diff, disagreements, make, problems } from '../src/evidence.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

test('mutants: one seed gives one list, every kind is there, and no expect or input is touched', () => {
  const all = games(root), a = mutants(all, 1, 8), said = (ms: typeof a): string[] => ms.map((m) => `${m.id} ${m.game.name} ${m.what}`);
  assert.deepEqual(said(mutants(games(root), 1, 8)), said(a));
  assert.notDeepEqual(said(mutants(all, 2, 8)), said(a));
  assert.equal(new Set(said(a)).size, a.length);
  for (const k of Object.keys(KINDS)) assert.equal(a.filter((m) => m.kind === k).length, 8, k);
  const expects = (t: string): string[] => t.split(/\r?\n/).filter((l) => l.startsWith('expect '));
  for (const m of a) {
    assert.ok(Object.keys(m.put).length, m.id);
    for (const [f, now] of Object.entries(m.put)) {
      assert.ok(!/\.(input|md)$/.test(f), `${m.id} changes ${f}`);
      const from = join(m.game.from, f);
      if (now === null || !existsSync(from)) continue;
      const was = readFileSync(from);
      assert.ok(!was.equals(Buffer.from(now as string)), `${m.id} changes nothing in ${f}`);
      if (f.endsWith('.kiln')) assert.deepEqual(expects(now as string), expects(was.toString()), `${m.id} changes an expect`);
    }
  }
});

test('measure.ts scores each checker, the same twice, and the evidence record keeps it', { timeout: 240_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-mutation-test-'));
  try {
    const go = (out: string): string => {
      const r = spawnSync(process.execPath, ['proof/mutation/measure.ts', '--kind', 'reference', '--per', '3', '--json', join(dir, out)], { cwd: root, encoding: 'utf8' });
      assert.equal(r.status, 0, r.stdout + r.stderr);
      return readFileSync(join(dir, out), 'utf8');
    };
    const text = go('a.json'), e = make({ commit: 'a'.repeat(40), os: 'linux', mutation: text });
    assert.equal(go('b.json'), text, 'the same seed, another answer');
    assert.deepEqual(problems(e), []);
    assert.equal(e.mutation?.mutants, 3);
    // A misspelled name is what check is for: it says each of them.
    assert.deepEqual(e.mutation?.checkers.check, { caught: 3, of: 3 });
    assert.equal(e.mutation?.caught, 3);
    assert.deepEqual(disagreements([e, { ...e, os: 'darwin' }]).filter((l) => /mutation/.test(l)), []);
    const other = { ...e, os: 'win32', mutation: { ...e.mutation!, caught: 2, checkers: { ...e.mutation!.checkers, check: { caught: 2, of: 3 } }, digest: '0'.repeat(64) } };
    assert.match(diff(e, other).join('\n'), /mutation score: 3\/3 -> 2\/3 \(check 3\/3 -> 2\/3\)/);
    assert.match(disagreements([e, other]).join('\n'), /mutation score digest: linux=\w{12} win32=0{12}/);
    assert.match(disagreements([e, { ...e, os: 'darwin', mutation: null }]).join('\n'), /mutation score: missing on darwin/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  // Not run, or not its form: null, and the record is still a record.
  assert.equal(make({ commit: 'c', os: 'linux' }).mutation, null);
  assert.equal(make({ commit: 'c', os: 'linux', mutation: '{"kilnMutation":1}' }).mutation, null);
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /node proof\/mutation\/measure\.ts --json mutation\.json/);
  assert.match(ci, /--mutation mutation\.json/);
});
