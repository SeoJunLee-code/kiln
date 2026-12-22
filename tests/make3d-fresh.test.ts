// Specs written before the maker's code was read (bench/compare3d/fresh.json), made by the command and measured by
// two rulers that share no code: scripts/make3d/measure.ts and bench/compare3d/ruler2.ts.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { judge as judge2, make, wantAlt, type Bundle, type Entry } from '../bench/compare3d/ruler2.ts';
import { gaps, judge, measure, wantOf, type Want } from '../scripts/make3d/measure.ts';
import type { Spec } from '../scripts/make3d/spec.ts';

const load = (f: string): Bundle => JSON.parse(readFileSync(new URL(`../bench/compare3d/${f}`, import.meta.url), 'utf8'));
const fresh = load('fresh.json'), practice = load('practice.json').words.filter((w) => w.id.startsWith('p1-'));
const dir = mkdtempSync(join(tmpdir(), 'make3d-fresh-')), concurrency = Math.max(1, Math.min(8, availableParallelism()));
after(() => rmSync(dir, { recursive: true, force: true }));

// The command also writes the scene; what is measured here is object.glb alone.
async function twice(e: Entry, alt: boolean): Promise<void> {
  const spec = alt ? e.alt : e.spec, want = alt ? wantAlt(e) : e.want, made = await make(spec, join(dir, `${e.id}${alt ? '-alt' : ''}`));
  assert.ok(made.glb, `no object.glb: ${made.out}`);
  assert.doesNotMatch(made.out, /^fail /m);
  const m = measure(made.glb);
  assert.deepEqual(judge(m, want as Want[]).filter((v) => !v.ok), [], 'the first ruler');
  assert.ok(gaps(m) <= 0.02);
  assert.deepEqual(judge2(made.glb, e, alt).fails, [], 'the second ruler');
}

test('fresh specs measure right with both rulers', { concurrency }, async (t) => {
  await Promise.all([...fresh.words, ...practice].flatMap((e) => [false, true].map((alt) => t.test(`${e.id}${alt ? ' alt' : ''}`, () => twice(e, alt)))));
});

test('what a spec asks, read by hand and by the maker, is the same', () => {
  const plain = (l: unknown[]): string[] => l.map((w) => JSON.stringify(Object.entries(w as object).sort(([a], [b]) => (a < b ? -1 : 1)))).sort();
  for (const e of fresh.words) assert.deepEqual(plain(wantOf(e.spec as Spec)), plain(e.want), e.id);
});

test('wrong specs are refused by the right field', { concurrency }, async (t) => {
  await Promise.all(fresh.bad.map((b) => t.test(b.id, async () => {
    const made = await make(b.spec, join(dir, b.id)), first = made.out.split('\n').find((l) => l.startsWith('E ')) ?? '';
    assert.notEqual(made.code, 0);
    assert.equal(made.glb, null);
    assert.ok(b.fields.includes(first.split(' ')[1]), `${first} (wanted ${b.fields.join(' or ')})`);
  })));
});
