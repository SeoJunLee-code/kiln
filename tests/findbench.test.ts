import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseline, written, TARGET } from '../scripts/findbench.ts';

test('findbench: lines written leave out blanks and comments', () => {
  assert.equal(written('a\n\n  # note\nb\n', '#'), 2);
  assert.equal(written('x\n// c\n  y\n', '//'), 2);
});

test('findbench: the 2026-12-03 baseline is read from the runs as they are', () => {
  const b = baseline();
  assert.deepEqual(b.map((r) => r.run), ['S1-1', 'S1-2', 'S1-3', 'S2-1', 'S2-2', 'S2-3', 'S4-1', 'S4-2', 'S4-3']);
  const s1 = b.find((r) => r.run === 'S1-1')!;
  assert.equal(s1.turns, 18);
  assert.equal(s1.judged, '10/12');
  assert.ok(b.every((r) => r.lines > TARGET.lines * 4), 'every hand-written game is several times the sketch target');
});
