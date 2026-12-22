// `kiln find`: a sketch with holes and checks becomes an ordinary game (src/find.ts, src/sketch.ts,
// src/parts/). Same sketch, same bytes; checks the engine adds; errors with a line; the repair.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { find, fix } from '../src/find.ts';
import { parseHole, parseSketch, size, valueText, SketchError } from '../src/sketch.ts';
import { compileRules, keyAction, RuleError } from '../src/parts/rules.ts';
import { makeLevel } from '../src/parts/levels.ts';
import { topicText } from '../src/guide.ts';

const CASES = new URL('../bench/find/cases/', import.meta.url);
const sketch = (name: string): string => readFileSync(new URL(`${name}.sketch`, CASES), 'utf8');
/** One hash of a game's files (names and bytes, in name order): what "the same game" means. */
const digest = (files: Record<string, string>): string => createHash('sha256').update(Object.keys(files).sort().map((k) => `${k}\n${files[k]}`).join('\0')).digest('hex').slice(0, 16);
/** Change only with a reason in the commit: a new value means find makes a different game. */
const BYTES = { hills: 'e2b63b03028ff6a9', runner: '9d8e154a7df9de71' };

test('holes: ranges, steps and choices', () => {
  const a = parseHole('?20..45', 'h1', 1, 'scene');
  assert.equal(size(a), 26);
  assert.equal(valueText(a, 0), '20');
  const b = parseHole('?0.3..0.36/0.01', 'h2', 1, 'rule');
  assert.equal(size(b), 7);
  assert.equal(valueText(b, 3), '0.33');
  const c = parseHole('?red|blue', 'h3', 1, 'scene');
  assert.deepEqual([size(c), valueText(c, 1)], [2, 'blue']);
  assert.throws(() => parseHole('?5..2', 'h4', 3, 'scene'), SketchError);
});

test('keys: the seven actions, every other key by its name (Space and Z are two keys)', () => {
  assert.deepEqual(['space', 'z', 'x', 'enter', 'left', 'p', 'escape'].map(keyAction), ['space', 'z', 'x', 'enter', 'left', 'p', 'escape']);
});

test('rules: an error names its line', () => {
  assert.throws(() => compileRules([{ line: 7, text: 'each: dist += nope' }]), (e: unknown) => e instanceof RuleError && e.line === 7 && /nope/.test(e.message));
  assert.throws(() => parseSketch('game\n  var a\n  frobnicate a\ncheck x: at 2 game.vars.a == 0\n', 'x.sketch'), (e: unknown) => e instanceof SketchError && e.line === 3);
});

test('a sketch with a title, a start and a pause key gets the engine\'s own checks', () => {
  const sk = parseSketch(sketch('hills'), 'hills.sketch');
  assert.deepEqual(sk.checks.filter((c) => c.name.startsWith('auto-')).map((c) => c.name), ['auto-title', 'auto-start', 'auto-pause']);
});

test('rules: a pause keeps an every timer where it was (sealed S3, row 10: a pickup never came after a pause)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    // 50 ticks played, 100 paused, 14 more: 64 ticks of play, so a 1 s timer has fired once
    const sk = 'world hz=60\nentity hero: pos 1 1; box 1 1; sprite color=#fff\ngame\n  var n\n  start enter\n  pause p\n  every 1: n += 1\n  title "T" "Enter"\n'
      + 'check paused: 1 enter; 51 p; 151 p; at 165 game.vars.n == 1\n';
    const r = await find(sk, { file: join(dir, 'p.sketch'), out: dir });
    assert.ok(r.ok, r.text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rules: each takes a condition like any rule (each if COND: ...), as guide find says (S6 trial hit this)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const sk = 'world hz=60\nentity hero: pos 1 1; box 1 1; sprite color=#fff\ngame\n  var n on=1\n  start enter\n  each if on == 1: n += 1\n  press z: on = 0\n  title "T" "Enter"\n'
      + 'check gated: 1 enter; 11 z; at 60 game.vars.n == @20; at 20 game.vars.n > 5\n';
    const r = await find(sk, { file: join(dir, 'e.sketch'), out: dir });
    assert.ok(r.ok, r.text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('rules: a button hears its name emitted by press, each and every, which run before the tick is counted on; once each', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    // Before 2026-12-18 heard() looked only at events stamped with the new tick, so these emits (stamped with the one
    // before) were never heard: n stayed 0. A tap, emitted after the tick is counted on, was heard and still is, once.
    const sk = 'world hz=60\nentity hero: pos 1 1; box 1 1; sprite color=#fff\ngame\n  var n m e\n  press a: emit go\n'
      + '  each if m == 1: emit go, m = 2\n  press b: m = 1\n  every 1 while e == 1: emit go\n  press c: e = 1\n  button go "Go": n += 1\n'
      + 'check press: 10 a; at 20 game.vars.n == 1\ncheck each: 10 b; at 20 game.vars.n == 1\n'
      + 'check every: 10 c; at 69 game.vars.n == 0; at 71 game.vars.n == 1; at 100 game.vars.n == 1\ncheck tap: 10 go tap; at 20 game.vars.n == 1\n';
    const r = await find(sk, { file: join(dir, 'h.sketch'), out: dir });
    assert.ok(r.ok, r.text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('levels: the same arguments give the same text; a maze has its hero and exit', () => {
  const m = makeLevel('maze', { w: '15', h: '11', seed: '4', coins: '2' });
  assert.equal(m, makeLevel('maze', { w: '15', h: '11', seed: '4', coins: '2' }));
  assert.match(m, /@/); assert.match(m, /X/);
  assert.notEqual(m, makeLevel('maze', { w: '15', h: '11', seed: '5', coins: '2' }));
});

test('find: the life board passes its checks, check is clean, and twice gives the same bytes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const file = join(dir, 'life.sketch');
    writeFileSync(file, sketch('life'));
    const a = await find(sketch('life'), { file, out: dir });
    assert.ok(a.ok, a.text);
    assert.equal(a.rows.length, 12);
    const chk = await command('check', { file: join(dir, 'life.kiln') });
    assert.match(chk.text, /warnings=0/, chk.text);
    // a witness replays as test replays it
    const t = await command('test', { file: join(dir, 'life.kiln'), input: a.files['life.glider.input'], inputFile: 'life.glider.input' });
    assert.match(t.text, /^ok /m, t.text);
    const b = await find(sketch('life'), { file, out: dir });
    assert.deepEqual(b.files, a.files);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('find: the platformer finds a way to the flag (a solve check)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const file = join(dir, 'hills.sketch');
    const r = await find(sketch('hills'), { file, out: dir });
    assert.ok(r.ok, r.text);
    assert.ok(r.rows.find((x) => x.name === 'goal')?.ok);
    assert.equal(digest(r.files), BYTES.hills, 'the same sketch gives the same game on every machine');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('find: the runner passes its checks and gives the same bytes on every machine', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const r = await find(sketch('runner'), { file: join(dir, 'runner.sketch'), out: dir });
    assert.ok(r.ok, r.text);
    assert.equal(digest(r.files), BYTES.runner);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('find: a scene error is said before any search (a misspelt world setting)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const r = await find(sketch('hills').replace('gravity=', 'gravty='), { file: join(dir, 'hills.sketch'), out: dir });
    assert.equal(r.ok, false);
    assert.equal(r.evals, 0);
    assert.match(r.text, /K103 .*'gravty'/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('find --fix: a slower hero gets a new input; a check never changes; a removed goal is not fixed', async () => {
  const R = new URL('../bench/find/repair/', import.meta.url);
  const read = (n: string) => readFileSync(new URL(n, R), 'utf8');
  for (const name of ['value-boulders3d', 'value-stroll']) {
    const scene = read(`${name}.kiln`), meta = JSON.parse(read(`${name}.json`));
    const r = await fix(scene, { file: fileURLToPath(new URL(`${name}.kiln`, R)), input: read(`${name}.input`), keep: meta.keep });
    assert.ok(r.ok, `${name}: ${r.text}`);
    const exp = (s: string) => s.split('\n').filter((l) => /^\s*expect\b/.test(l)).join('\n');
    assert.equal(exp(r.scene), exp(scene));
    for (const n of meta.keep) assert.equal(r.scene.split('\n')[n - 1], scene.split('\n')[n - 1]);
  }
  const gone = await fix(read('corpus-cave-remove-goal.kiln'), { file: fileURLToPath(new URL('corpus-cave-remove-goal.kiln', R)), input: read('corpus-cave-remove-goal.input') });
  assert.equal(gone.ok, false);
  assert.match(gone.note, /disagree/);
});

test('guide find: its example sketch is a working one', async () => {
  const text = topicText('find'), ex = text.slice(text.indexOf('\nworld ', text.indexOf('EXAMPLE')) + 1);
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const r = await find(ex, { file: join(dir, 'ex.sketch'), out: dir });
    assert.ok(r.ok, r.text);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the command line: kiln find --fix GAME and kiln find SKETCH both reach find', () => {
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const R = fileURLToPath(new URL('../bench/find/repair/', import.meta.url));
  const fixed = spawnSync(process.execPath, [cli, 'find', '--fix', join(R, 'value-boulders3d.kiln'), '--keep', '15'], { encoding: 'utf8' });
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fixed.stdout, /^ok fix /m);
  const dir = mkdtempSync(join(tmpdir(), 'find-'));
  try {
    const file = join(dir, 'life.sketch');
    writeFileSync(file, sketch('life'));
    const made = spawnSync(process.execPath, [cli, 'find', file], { encoding: 'utf8' });
    assert.equal(made.status, 0, made.stdout + made.stderr);
    assert.match(made.stdout, /^ok find checks=12\/12/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
