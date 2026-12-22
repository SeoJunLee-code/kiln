// make3d's scene: whatever the size of the thing, it stops a person walking right, the goal behind it is reached
// by going round and by nothing less, and the scene says nothing the engine warns of. Played by the engine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkScene } from '../scripts/make3d.ts';
import { writeGlb } from '../scripts/make3d/glb.ts';
import { sceneOf } from '../scripts/make3d/scene.ts';
import type { Spec } from '../scripts/make3d/spec.ts';
import { command } from '../src/commands.ts';
import { toNum } from '../src/fx.ts';
import { run } from '../src/run.ts';
import type { World } from '../src/world.ts';

type V3 = [number, number, number];
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const plain = (name = 'thing', color = 'gray'): Spec => ({ name, size: {}, parts: [{ role: 'body', count: 1, color }] });
const boxOf = (w: World, name: string): { lo: number[]; size: number[] } => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
  return { lo: [p.x, p.y, p.z].map((v) => toNum(v as number)), size: [b.w, b.h, b.d].map((v) => toNum(v as number)) };
};
async function folder<T>(then: (dir: string) => T | Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-make3d-'));
  try { return await then(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
/** A model that is one plain box standing at the origin. */
const block = ([w, h, d]: V3): Uint8Array => writeGlb([{
  part: 0, color: 'gray',
  positions: [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1 ? w : -w) / 2, i & 2 ? h : 0, (i & 4 ? d : -d) / 2]),
  triangles: [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5],
}]);

const SIZES: V3[] = [
  [0.05, 0.05, 0.05], [0.004, 0.002, 0.004], [0.08, 0.12, 0.001], // tiny
  [0.45, 0.9, 0.5], [1.5, 0.8, 0.45], // ordinary
  [1.2, 0.005, 0.8], [3, 0.02, 8], // flat: nothing to step over
  [0.1, 30, 0.1], [0.02, 2, 3], // high, and thin across the way
  [20, 12, 0.02], [0.02, 12, 20], [2, 3, 25], // wide, deep
  [60, 5, 60], [400, 50, 60], [1000, 300, 1000], // huge
];
for (const size of SIZES) test(`a thing of ${size.join(' x ')} stands in the way and is walked round`, () => folder(async (dir) => {
  const file = join(dir, 'scene.kiln'), text = sceneOf(size, plain());
  writeFileSync(file, text);
  writeFileSync(join(dir, 'object.glb'), block(size));
  const told = (await command('check', { file })).text.split('\n').filter((l) => /^[WE] /.test(l));
  assert.deepEqual(told, []);

  const start = run(text, { file, ticks: 0 }).world, it = boxOf(start, 'object');
  it.size.forEach((s, a) => assert.ok(Math.abs(s - size[a]) <= 0.01 * size[a] + 1e-9, `side ${a}: ${s}`));
  assert.ok(Math.abs(it.lo[1] + it.size[1]) < 1e-4, 'it stands on the floor');
  const by = Number(/^expect reach player goal by (\d+)$/m.exec(text)![1]);
  assert.ok(by <= 1800, `by ${by}`);

  // No key, then right alone, with the thing in the way and with it let through.
  const idle = run(text, { file, ticks: 1800 }), right = run(text, { file, input: '0 right down\n', ticks: 1800 });
  assert.notEqual(idle.expects[0].ok, true);
  assert.notEqual(right.expects[0].ok, true);
  const me = boxOf(right.world, 'player');
  assert.ok(Math.abs(me.lo[0] + me.size[0] - it.lo[0]) < 1e-3, `stopped at ${me.lo[0] + me.size[0]}, not ${it.lo[0]}`);
  const free = run(text, { file, input: '0 right down\n', ticks: 1800, each: (w) => { w.drop(w.ids.get('object')!, 'solid'); } });
  assert.equal(free.expects[0].ok, true, 'with nothing in the way right alone gets there');
  assert.ok(boxOf(free.world, 'player').lo[0] - me.lo[0] > me.size[0]);

  // Whichever way one walks for as long as a run lasts, one stays on the floor.
  for (const keys of ['left', 'up', 'down', 'right up', 'right down', 'left up', 'left down']) {
    const w = run(text, { file, input: keys.split(' ').map((k) => `0 ${k} down\n`).join(''), ticks: 1800 }).world, p = boxOf(w, 'player');
    assert.ok(Math.abs(p.lo[1] + p.size[1]) < 1e-3, `${keys}: feet at ${p.lo[1] + p.size[1]}`);
  }

  const solved = await command('solve', { file, budget: 20, bare: true });
  assert.equal(solved.code, 0, solved.text);
  // With time to spare: the way found takes less than half of what the expect allows.
  assert.ok(Number(/tick=(\d+)/.exec(solved.text)![1]) * 2 <= by, solved.text);
}));

test('the camera is where the engine draws the whole thing from', () => {
  for (const size of [...SIZES.filter((s) => Math.max(...s) < 100), [140, 60, 60] as V3]) {
    const w = run(sceneOf(size, plain()), { ticks: 0 }).world, e = w.get(w.ids.get('view')!, 'eye')!, [x, y, z] = [e.x, e.y, e.z].map((v) => toNum(v as number));
    const dist = Math.hypot(x, y, z), ball = Math.hypot(...size) / 2;
    assert.ok(dist - ball > 0.1 && dist + ball < 200, `${size.join(' x ')}: ${dist} away, radius ${ball}`);
    assert.ok(Math.asin(ball / dist) * 360 / Math.PI <= (e.fov as number), `${size.join(' x ')} is not all in view`);
  }
});

test('names do not matter to the scene, and a size that is none is refused', () => {
  const want = sceneOf([1, 1, 1], plain());
  for (const name of ['', 'a\nentity player\n  solid', '# x', '가'.repeat(5000), '"\\\u2028\u0000', '\ud800', 'physics=rapier']) assert.equal(sceneOf([1, 1, 1], plain(name)), want);
  for (const size of [[0, 1, 1], [1, NaN, 1], [1, 1, Infinity], [1e6, 1, 1]] as V3[]) assert.throws(() => sceneOf(size, plain()), RangeError);
  // The person and the goal are not the colour of the thing, whatever it is.
  for (const color of ['orange', 'blue', 'green', 'yellow']) assert.doesNotMatch(sceneOf([1, 1, 1], plain('', color)), color === 'orange' ? /#ff8000/ : color === 'green' ? /#00a000/ : /never/);
});

test('the state is the same on every OS', () => {
  const input = '0 up down\n40 right down\n90 up up\n130 down down\n';
  assert.deepEqual(([[0.05, 0.05, 0.05], [0.9, 1.8, 0.4275], [20, 12, 0.02]] as V3[]).map((s) => run(sceneOf(s, plain()), { input, ticks: 300 }).hash), HASHES);
});
const HASHES = ['197c8110', 'c1f1da40', 'dee4104d'];

test('the command leaves two files that work when the folder is moved, with only PATH and HOME set', () => folder(async (dir) => {
  const spec = { name: '이상한\n# 이름 "\\', size: { width: 0.05, height: 0.06 }, parts: [
    { role: '몸\nentity goal', count: 1, color: 'orange' },
    { role: 'cap', count: 1, color: 'green', size: { height: 0.01 }, place: [{ word: 'above', of: '몸\nentity goal' }] }] };
  const file = join(dir, 'spec.json'), out = join(dir, 'out'), moved = join(dir, 'else', 'where');
  writeFileSync(file, JSON.stringify(spec));
  const r = spawnSync(process.execPath, ['scripts/make3d.ts', file, '--out', out], { cwd: ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? dir } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.trim().split('\n').every((l) => l.startsWith('ok ')), r.stdout);
  assert.deepEqual(readdirSync(out, { recursive: true }).sort(), ['object.glb', 'scene.kiln']);
  assert.doesNotMatch(readFileSync(join(out, 'scene.kiln'), 'utf8'), /이상한|몸/);
  cpSync(out, moved, { recursive: true });
  rmSync(out, { recursive: true });
  const checks = await checkScene(moved);
  assert.deepEqual(checks.filter((c) => !c.ok), []);
  assert.deepEqual(readdirSync(moved).sort(), ['object.glb', 'scene.kiln']);
}));

test('a scene that does not do as it should is told', () => folder(async (dir) => {
  const text = sceneOf([1, 1, 1], plain()), failed = async (scene: string): Promise<string[]> => {
    writeFileSync(join(dir, 'scene.kiln'), scene);
    return (await checkScene(dir)).filter((c) => !c.ok).map((c) => c.line.split(' got ')[0]);
  };
  writeFileSync(join(dir, 'object.glb'), block([1, 1, 1]));
  assert.deepEqual(await failed(text), []);
  assert.deepEqual(await failed(text.replace('  solid\n  sprite mesh', '  sprite mesh')), ['scene.right stopped']);
  assert.deepEqual(await failed(text.replace('mesh=object.glb', 'mesh=other.glb')), ['check scene.kiln 0']);
}));
