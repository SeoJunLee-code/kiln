import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byKind, cause, changed, series, thinkingBy, ways } from '../scripts/makecost.ts';

const S = 'proof/ttvg/v12/S4-kiln-2/build-0.jsonl';

test('makecost: the pieces of a recorded run add up to what it was billed', () => {
  const [r] = series([S]);
  assert.ok(Math.abs(r.usd - r.billed) < 1e-6 * r.billed + 1e-6, `${r.usd} against ${r.billed}`);
  const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum(byKind([r])) - r.billed) < 1e-6);
  assert.equal(Object.values(thinkingBy([r])).reduce((n, v) => n + v[0], 0), r.reqs.length, 'every request once');
  for (const [k, [most, least]] of Object.entries(ways([r]))) assert.ok(least <= most + 1e-9 && most <= r.billed, k);
});

test('makecost: a line diff counts what changed and the places', () => {
  assert.deepEqual(changed('a\nb\nc', 'a\nb\nc'), { added: 0, removed: 0, hunks: 0 });
  assert.deepEqual(changed('a\nb\nc\nd', 'a\nB\nc\nd\ne'), { added: 4, removed: 2, hunks: 2 });
});

test('makecost: an answer is told by its worst line, and guide prose about an error is not one', () => {
  assert.equal(cause('answer apply', 'wrote 2 files\nlife.kiln E K109 game/life.kiln:5 a prefab', true), 'an error (E K)');
  assert.equal(cause('answer test', 'FAIL a.kiln:4 gone coin by 240\nfail tick=240', false), 'an expect failed');
  assert.equal(cause('answer solve', 'fail gave up after 60 s\nfail tick=3 states=9', false), 'solve found nothing');
  assert.equal(cause('guide', 'the reply has a line E K137 if a part is left over', false), 'guide or a file read');
});
