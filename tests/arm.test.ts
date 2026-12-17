// The camera's arm (web/arm.ts, the part `arm`): where `eye wall=1` lets the camera stand.
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { clear, reach } from '../web/arm.ts';
import type { Box3 } from '../web/mesh.ts';
import { loadBackend } from '../src/physics.ts';
import { run } from '../src/run.ts';

const rapier = existsSync(new URL('../backends/rapier/node_modules', import.meta.url)) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!rapier) await loadBackend('rapier'); });

const wall = (p: number[], s: number[], q?: number[]): Box3 => ({ p, s, color: [1, 1, 1], wall: true, q });
// A quarter turn about the upright axis.
const QUARTER = [0, Math.SQRT1_2, 0, Math.SQRT1_2];

test('arm: an unturned wall stops the camera a tenth short, as before; one the entity is inside or a box that is not solid does not', () => {
  // From the origin along +z to 6: a wall from z 3 to 3.5 is met at a half.
  assert.equal(reach([wall([-5, -5, 3], [10, 10, 0.5])], [0, 0, 0], [0, 0, 6], 0), 0.45);
  assert.equal(reach([wall([-5, -5, -1], [10, 10, 4])], [0, 0, 0], [0, 0, 6], 0), 1);
  assert.equal(reach([{ ...wall([-5, -5, 3], [10, 10, 0.5]), wall: false }], [0, 0, 0], [0, 0, 6], 0), 1);
  // A face in line with the start on an axis the segment does not move along: the least counts, the greatest not.
  assert.equal(reach([wall([0, -5, 3], [5, 10, 0.5])], [0, 0, 0], [0, 0, 6], 0), 0.45);
  assert.equal(reach([wall([-5, -5, 3], [5, 10, 0.5])], [0, 0, 0], [0, 0, 6], 0), 1);
});

test('arm: a solid turned by its rot or quat is met as it stands, not as its unturned box', () => {
  // Long in x and thin in z, its middle at x 2: across the line unturned; a quarter turn makes it long in z beside it.
  const across = [-1, -3, 2.75], long = [6, 6, 0.5];
  assert.ok(reach([wall(across, long)], [0, 0, 0], [0, 0, 6], 0) < 0.5);
  assert.equal(reach([wall(across, long, QUARTER)], [0, 0, 0], [0, 0, 6], 0), 1, 'a wall turned out of the line still stopped the camera');
  // Thin in x beside the line unturned; turned a quarter it lies across it, from z 0 to 6 wide... and is met at z 2.75.
  const beside = [1.75, -3, 0], deep = [0.5, 6, 6];
  assert.equal(reach([wall(beside, deep)], [0, 0, 0], [0, 0, 6], 0), 1);
  const t = reach([wall(beside, deep, QUARTER)], [0, 0, 0], [0, 0, 6], 0);
  assert.ok(Math.abs(t - 0.9 * (2.75 / 6)) < 1e-9, `a wall turned into the line was met at ${t}`);
});

test('arm: under a ceiling the height the camera keeps stays under it', () => {
  // The camera 3 up and 6 back (y grows down); a wall right behind leaves no room, a ceiling 1 up.
  const behind = wall([-5, -10, 1], [10, 20, 0.5]), ceiling = wall([-5, -1.5, -5], [10, 0.5, 10]);
  const off = [0, -3, 6];
  const [n0, h0] = clear([behind], [0, 0, 0], off, 0);
  assert.ok(n0 < 0.2 && h0 === 0.5, `${n0} ${h0}`);
  const [near, hold] = clear([behind, ceiling], [0, 0, 0], off, 0);
  const y = off[1] * Math.max(near, hold);
  assert.ok(y > -1 && y < 0, `the camera is at y ${y}, inside the ceiling from -1.5 to -1`);
  // Beside the height kept it is held short of the wall behind as well.
  assert.ok(off[2] * near < 1, `${near}`);
});

test('arm: with ease a wall that comes between draws the camera in over a span, never at once; the same on every run', () => {
  // A post 1 wide crosses the line from the origin to (0, 0, 6) at z 3, moved in steps of a hundredth of a unit.
  const at = (x: number, ease: number): number => reach([wall([x, -5, 3], [1, 10, 1])], [0, 0, 0], [0, 0, 6], ease);
  const steps = (ease: number): number[] => Array.from({ length: 601 }, (_, i) => at(-4 + i / 100, ease));
  const most = (a: number[]): number => Math.max(...a.slice(1).map((v, i) => Math.abs(v - a[i])));
  const hard = steps(0), soft = steps(1);
  assert.ok(most(hard) > 0.5, `without ease the camera should jump: ${most(hard)}`);
  assert.ok(most(soft) < 0.05, `with ease=1 the camera jumped by ${most(soft)} in a hundredth of a unit`);
  // In the line it stands before the post as without ease, or nearer; well clear of it it is all the way out.
  assert.ok(at(-0.5, 1) <= at(-0.5, 0) && at(-0.5, 1) > 0.3);
  assert.equal(at(-3, 1), 1);
  assert.deepEqual(steps(1), soft);
});

// The arrow keys over a view turned off a quarter: the player records `TICK walk X Z` (tests/browser.test.ts), and the step walks by it.
const HERO = 'world hz=60\nentity hero\n  pos 0 0 0\n  box 1 1 1\n  vel\n  ctrl 4 0 xz\n  eye 0 -2 6 turn=45\n';
test('arm: `walk X Z` walks player 1\'s ctrl that way at its speed, until `walk 0 0`; the same hash on every run', () => {
  const input = '1 left down\n1 walk -0.71 -0.71\n31 left up\n31 walk 0 0\n';
  const a = run(HERO, { input, ticks: 40 }), b = run(HERO, { input, ticks: 40 });
  const p = a.world.get(a.world.ids.get('hero')!, 'pos')!;
  // 30 ticks at 4 a second, 0.71 of it each way.
  assert.ok(Math.abs((p.x as number) / 65536 + 1.42) < 0.01 && p.x === p.z, `walked to ${(p.x as number) / 65536}, ${(p.z as number) / 65536}`);
  assert.equal(a.hash, b.hash);
  // Without the walk line the left key alone walks -x.
  const q = run(HERO, { input: '1 left down\n31 left up\n', ticks: 40 }).world;
  assert.equal(q.get(q.ids.get('hero')!, 'pos')!.z, 0);
  assert.throws(() => run(HERO, { input: '1 walk x 0\n', ticks: 2 }), /TICK walk X Y/);
});

test('arm: `walk X Z` pushes player 1\'s drive that way', { skip: rapier }, () => {
  const scene = 'world hz=60 physics=rapier\nentity ball\n  pos 0 0 0\n  box 1 1 1\n  rigid ball\n  drive 14\n  eye 0 -2 6 turn=45\n';
  const w = run(scene, { input: '1 left down\n1 walk -0.71 -0.71\n', ticks: 30 }).world, p = w.get(w.ids.get('ball')!, 'pos')!;
  assert.ok((p.x as number) < -0.1 * 65536 && Math.abs((p.x as number) - (p.z as number)) < 0.01 * 65536, `pushed to ${(p.x as number) / 65536}, ${(p.z as number) / 65536}`);
});
