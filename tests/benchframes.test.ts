// bench/frames.ts picks the proof game it measures (--game, default the Lite one), its levels,
// where the result goes and whether the page gets ?quality=N, without opening a browser.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { game, levelsOf } from '../bench/frames.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

test('frames: the levels are the levelN.kiln that have a recorded levelN.input, in number order', () => {
  assert.deepEqual(levelsOf(['level10.kiln', 'level10.input', 'level2.kiln', 'level2.input', 'level1.kiln', 'level1.input', 'level3.kiln', 'test_door.kiln', 'test_door.input', 'level1.fall.input', 'win.kiln', 'win.input']), ['level1', 'level2', 'level10']);
});

test('frames: the default is the Lite game, 2D, written where it always was', () => {
  const g = game();
  assert.deepEqual(g.levels, ['level1', 'level2', 'level3']);
  assert.equal(g.is3d, false);
  assert.equal(g.prefix, 'lite-');
  assert.equal(g.title, 'Lite');
  assert.equal(g.out, join(root, 'proof/lite/FPS.md'));
});

test('frames: --game proof/standard/game measures its three levels in 3D at the asked quality, apart from Lite', () => {
  const g = game('proof/standard/game', '2');
  assert.deepEqual(g.levels, ['level1', 'level2', 'level3']);
  assert.equal(g.is3d, true);
  assert.equal(g.quality, 2);
  assert.equal(g.prefix, 'standard-');
  assert.equal(g.out, join(root, 'proof/standard/FPS.md'));
  assert.equal(game('proof/standard/game').quality, 0);
  assert.throws(() => game('proof/standard/game', '-1'), /--quality/);
  assert.throws(() => game('proof/standard', '0'), /no levelN\.kiln/);
});
