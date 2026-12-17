// The optional parts grade, fog and dof (tests/parts/NAME): colour grading and vignette in post's `tone`, height fog
// with sun scatter in the main shader, depth of field as a pass of post. All three are WebGPU only. Their maths against
// hand-worked values (each part exports the shader's own maths, marked, as a CPU function), their scene fields written
// back, check's warning (K348), and a build without the part carrying none of its code.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build, usedParts } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { heightFog } from '../web/gpu.ts';
import { coc, grade } from '../web/post.ts';

const here = (part: string): string => fileURLToPath(new URL(`parts/${part}/${part}.kiln`, import.meta.url));
const near = (a: number[], b: number[], what: string): void => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-5, `${what}: ${a} against ${b}`));

test('grade: brightness, contrast, saturation and vignette against hand-worked values', () => {
  const g = [1.1, 1.3, 0.5, 0.6];
  // Mid grey: (0.5 * 1.1 - 0.5) * 1.3 + 0.5 = 0.565; grey keeps its luminance whatever sat is.
  near(grade([0.5, 0.5, 0.5], [0.5, 0.5], g), [0.565, 0.565, 0.565], 'grey in the middle');
  // In a corner the vignette takes 0.6 of it: 0.565 * 0.4; at the middle of a side half that: 0.565 * 0.7.
  near(grade([0.5, 0.5, 0.5], [0, 0], g), [0.226, 0.226, 0.226], 'grey in a corner');
  near(grade([0.5, 0.5, 0.5], [0, 0.5], g), [0.3955, 0.3955, 0.3955], 'grey at the side');
  // Red: 1.28, -0.15, -0.15 after contrast; luminance 1.28 * 0.2126 - 0.15 * 0.7874 = 0.154018; half way back to it.
  near(grade([1, 0, 0], [0.5, 0.5], g), [0.717009, 0.002009, 0.002009], 'red');
  // sat=0 is grey; the neutral values change nothing; out of range is cut.
  near(grade([0.2, 0.6, 0.4], [0.5, 0.5], [1, 1, 0, 0]), Array(3).fill(0.2 * 0.2126 + 0.6 * 0.7152 + 0.4 * 0.0722), 'sat=0');
  near(grade([0.2, 0.6, 0.4], [0.3, 0.9], [1, 1, 1, 0]), [0.2, 0.6, 0.4], 'neutral');
  near(grade([0.9, 0.1, 0.5], [0.5, 0.5], [2, 2, 1, 0]), [1, 0, 1], 'cut');
});

test('fog: height fog thins upwards, against hand-worked values', () => {
  // Level at height 1, fogheight 2: the plain fog (10 / 20) times e^(-1/2).
  assert.ok(Math.abs(heightFog([0, 1, 0], [10, 1, 0], 20, 2) - 0.5 * Math.exp(-0.5)) < 1e-9);
  // Up 4 over 5: e^(-1/2) * (1 - e^-2) / 2 = 0.262222 of the plain 5 / 20.
  assert.ok(Math.abs(heightFog([0, 1, 0], [3, 5, 0], 20, 2) - 0.25 * 0.262222) < 1e-6);
  // Down is thicker than level, which is thicker than up; a very tall fog is the plain one; at most 0.6.
  assert.ok(heightFog([0, 1, 0], [3, -3, 0], 20, 2) > heightFog([0, 1, 0], [5, 1, 0], 20, 2));
  assert.ok(Math.abs(heightFog([0, 0, 0], [30, 0, 0], 60, 1e9) - 0.5) < 1e-6);
  assert.equal(heightFog([0, 0, 0], [500, 0, 0], 60, 2), 0.6);
});

test('dof: the circle of confusion against hand-worked values', () => {
  // dof=8 dofrange=1.5 dofblur=8: sharp from 6.5 to 9.5 ahead, all 8 pixels at 5 and nearer, 11 and further.
  assert.deepEqual([8, 7, 6.5, 9.5, 10.25, 11, 30, 5.75, 4, 0.1].map((z) => +coc(z, 8, 1.5, 8).toFixed(6)), [0, 0, 0, 0, 4, 8, 8, 4, 8, 8]);
  assert.equal(coc(12, 10, 4, 6), 0);
  assert.equal(coc(16, 10, 4, 6), 3);
});

test('grade, fog, dof: the sky fields are written back as given, and a scene naming one brings its part', () => {
  for (const part of ['grade', 'fog', 'dof']) {
    const text = readFileSync(here(part), 'utf8'), w = parseScene(text).world, again = serialize(w);
    const sky = (x: typeof w) => x.get(x.query('sky')[0], 'sky');
    // Each field given is written back (`sky COLOR LIGHT FOG field=...`: the first ones by place) and read as it was.
    for (const [k, v] of [...text.matchAll(/\s(\w+)=(\S+)/g)].map((m) => [m[1], m[2]])) if (!['hz', 'fog', 'light'].includes(k)) assert.ok(again.includes(` ${k}=${v}`), `${part}: ${k}=${v} in\n${again}`);
    assert.deepEqual(sky(parseScene(again).world), sky(w));
    assert.equal(serialize(parseScene(again).world), again);
    assert.ok(usedParts(`${part}.kiln`, text).includes(part), part);
  }
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  sky fogheight=0 dof=0.0\n'), []);
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  sky sat=0\n'), ['grade', 'post']);
  assert.deepEqual(usedParts('a.ts', "w.set(id, 'sky', 'fogheight', 3)"), ['fog']);
});

test('grade, fog, dof: check warns of values out of range (K348)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-post-check-')), file = join(dir, 'bad.kiln');
  writeFileSync(file, 'world hz=60\n\nentity a\n  box 1 1 1\n  eye 0 -3 6\n  sky bright=-1 vignette=2 fogheight=-3 dof=5 dofrange=0 dofblur=40\n');
  const said = (await command('check', { file })).text.split('\n').filter((l) => l.includes('K348'));
  assert.equal(said.length, 1, said.join('\n'));
  assert.match(said[0], /'sky' on 'a' has bright=-1 fogheight=-3 vignette=2 dofrange=0 dofblur=40: /);
  writeFileSync(file, 'world hz=60\n\nentity a\n  box 1 1 1\n  eye 0 -3 6\n  sky bright=1.2 vignette=1 fogheight=3 dof=5\n');
  assert.ok(!(await command('check', { file })).text.includes('K348'));
});

test('grade, fog, dof: a game without the part carries none of its code', () => {
  const has = (o: string, f: string, s: string): boolean => readFileSync(join(o, `engine/${f}`), 'utf8').includes(s);
  const marks: Record<string, [string, string][]> = {
    grade: [['web/post.js', 'fn grade'], ['web/view3.js', 'vignette'], ['src/world.js', 'vignette']],
    fog: [['web/gpu.js', 'far.w'], ['web/view3.js', 'fogheight'], ['src/world.js', 'fogheight']],
    dof: [['web/post.js', 'fn dof'], ['web/view3.js', 'dofblur'], ['src/world.js', 'dofblur']],
  };
  for (const [part, want] of Object.entries(marks)) {
    const out = mkdtempSync(join(tmpdir(), `kiln-${part}-`)), b = build(here(part), out);
    assert.ok(b.parts.includes(part), `${part}: ${b.parts}`);
    // The same scene with glow instead: post without the part (fog: no post at all).
    const dir = mkdtempSync(join(tmpdir(), `kiln-${part}-plain-`));
    writeFileSync(join(dir, `${part}.kiln`), readFileSync(here(part), 'utf8').replace(/^(\s+sky \S+).*$/m, '$1 bloom=0.5'));
    const bare = mkdtempSync(join(tmpdir(), `kiln-${part}-out-`)), c = build(join(dir, `${part}.kiln`), bare);
    assert.deepEqual(c.parts, ['3d', 'post']);
    assert.deepEqual(want.map(([f, s]) => has(out, f, s)), want.map(() => true), part);
    assert.deepEqual(want.map(([f, s]) => has(bare, f, s)), want.map(() => false), part);
    for (const o of [out, bare]) for (const f of ['web/post.js', 'web/gpu.js', 'web/view3.js', 'src/world.js']) {
      if (o === out && part === 'fog' && f === 'web/post.js') continue; // the fog game has no post
      execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(o, `engine/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
    }
  }
});
