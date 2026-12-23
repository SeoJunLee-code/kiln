// bench/godotcheck: the layer on Godot. What needs no Godot is tested everywhere; the rest plays the race's right snake when there is one to
// play it with (GODOT names it, and on Linux Xvfb): CI has none, so there it is skipped and says so.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { changed, patches, places, run } from '../bench/godotcheck/check.ts';
import { written } from '../bench/godotcheck/cost.ts';

const picture = (w: number, h: number, at: (x: number, y: number) => [number, number, number]) => {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.set([...at(x, y), 255], (y * w + x) * 4);
  return { width: w, height: h, rgba };
};

test('patches: by hue, touching pixels together, the largest first, in the picture\'s pixels', () => {
  const p = picture(60, 40, (x, y) => (x >= 5 && x < 15 && y >= 5 && y < 15 ? [255, 224, 32] : x >= 30 && x < 50 && y >= 10 && y < 20 ? [128, 112, 16] : x > 55 ? [90, 90, 90] : [10, 10, 12]));
  // The second is the same yellow in shadow.
  assert.deepEqual(patches(p, 'yellow'), [{ x: 30, y: 10, w: 20, h: 10, cx: 40, cy: 15, area: 200 }, { x: 5, y: 5, w: 10, h: 10, cx: 10, cy: 10, area: 100 }]);
  assert.equal(patches(p, '#FFE020').length, 1);
  assert.equal(patches(p, 'green').length, 0);
  assert.throws(() => patches(p, 'grey'), /no colour 'grey'/);
});

test('the seven colours of the requests are told apart', () => {
  const all = { red: [255, 32, 32], orange: [255, 144, 32], yellow: [255, 224, 32], green: [32, 208, 64], cyan: [32, 208, 255], blue: [48, 80, 255], magenta: [255, 48, 208] } as const;
  for (const [name, c] of Object.entries(all)) for (const other of Object.keys(all)) assert.equal(patches(picture(10, 10, () => [...c]), other).length, other === name ? 1 : 0, `${name} seen as ${other}`);
});

test('changed: the line that is another, by its number, with what it was', () => {
  assert.deepEqual(changed({ 'a.gd': 'x\nconst N := 8\ny' }, { 'a.gd': 'x\nconst N := 10\ny' }), ['a.gd:2  const N := 10   (was: const N := 8)']);
  assert.deepEqual(changed({ 'a.gd': 'x\ny' }, { 'a.gd': 'x\nz\ny' }), ['a.gd:2-2  1 lines instead of 0   (was: )']);
  assert.deepEqual(changed({ 'a.gd': 'x' }, { 'a.gd': 'x' }), []);
});

test('places: the lines that write a colour, or a name it was given', () => {
  assert.deepEqual(places({ 'a.gd': 'const FOOD := Color("FF2020")\nfunc _draw():\n\tdraw_rect(r, FOOD)\n\tdraw_rect(r, Color("20d040"))' }, ['red', 'green']), ['a.gd:3  draw_rect(r, FOOD)   (red)', 'a.gd:4  draw_rect(r, Color("20d040"))   (green)']);
});

test('cost: what a request writes is split into game and check', () => {
  assert.deepEqual(written("cat > main.gd <<'E'\nabcd\nfunc _selftest():\nE\ncat > verify <<'E'\n12345\nE\n./verify"), { game: 5, check: 22 });
});

const godot = process.env.GODOT, can = godot && spawnSync(godot, ['--version'], { timeout: 60000 }).status === 0 && (process.platform !== 'linux' || spawnSync('sh', ['-c', 'command -v Xvfb']).status === 0);
test('a Godot game: right it holds and is the same twice, spoilt it is caught with the line that was changed', { skip: can ? false : 'no Godot here (GODOT names one; on Linux Xvfb too)' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'godotcheck-test-')), game = join(dir, 'game'), here = join(import.meta.dirname, '..', 'bench'), o = { checks: join(here, 'godotcheck', 'checks', 'snake.mjs'), request: join(here, 'versus3', 'requests', 'snake.md') };
  try {
    cpSync(join(here, 'versus3', 'refs', 'snake', 'godot'), game, { recursive: true });
    const right = await run(game, { ...o, twice: true });
    assert.equal(right.bad, 0, right.text);
    assert.equal(right.same.runs, right.results.length);
    const main = join(game, 'main.gd'), was = readFileSync(main, 'utf8'), now = was.replace('if n % 8 == 0', 'if n % 9 == 0'), line = was.slice(0, was.indexOf('if n % 8 == 0')).split('\n').length;
    assert.notEqual(now, was);
    writeFileSync(main, now);
    const spoilt = await run(game, o);
    assert.ok(spoilt.bad > 0, 'a cell every 9 steps is not seen');
    assert.match(spoilt.text, new RegExp(`main\\.gd:${line}  .*n % 9.*was: .*n % 8`));
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
});
