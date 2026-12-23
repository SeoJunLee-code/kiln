// Rigid bodies in a 2D scene (nothing has `eye`): the 3D backend's bodies kept on the x/y plane,
// moving along x and y and turning about z only (src/flat.ts). The backend is an optional package;
// without it these are skipped.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash, restoreLink, saveLink } from '../src/physics.ts';
import type { Link } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

const at = (w: World, name: string, comp: string, field: string): number => (w.get(w.ids.get(name)!, comp)![field] as number) / ONE;
// The right arrow held for three seconds, then let go.
const HOLD_RIGHT = new Map([[0, [['right', true]] as [string, boolean][]], [180, [['right', false]] as [string, boolean][]]]);

// A room of solid tiles. A crate starts turned by `rot` and falls on a corner; a ball rolls down a
// rigid wedge; a pendulum swings on a hinge about z; a heavy block lies on a light one; the hero walks
// right into a crate and shoves it. Written as a 2D scene is: two numbers for a place and a size.
// (tests/fixtures/flat/room.kiln)
const ROOM = readFileSync(root('tests/fixtures/flat/room.kiln'), 'utf8');
const BODIES = ['crate', 'wedge', 'ball', 'bob', 'under', 'over'];
// Hash of ROOM after 400 ticks (the right arrow held for the first 180). CI compares it on three OSes.
const PINNED = 'e58afffe';

/** Every body is still on the plane z = 0 and turned about z only, exactly. */
function flat(w: World, tick: number): void {
  for (const b of BODIES) {
    const id = w.ids.get(b)!, p = w.get(id, 'pos')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
    assert.deepEqual([p.z, q.x, q.y, v.z, q.sx, q.sy], [0, 0, 0, 0, 0, 0], `tick ${tick}: ${b} left the plane`);
  }
  // In the backend too, exactly where it was put, not only rounded to fixed-point in the components.
  const link = w.link as Link, out = new Float64Array(13);
  for (const b of BODIES) {
    link.world.read(w.ids.get(b)!, out);
    assert.deepEqual([out[2], out[3], out[4], out[9], out[10], out[11]], [0.5, 0, 0, 0, 0, 0], `tick ${tick}: ${b} in the backend`);
  }
}

test('rigid 2D: bodies keep to the x/y plane, turn about z only, rest by friction, and are shoved by the hero', { skip }, () => {
  const w = parseScene(ROOM).world;
  // Where the crate and what the hero pushed are, as the backend has them, not rounded.
  const out = new Float64Array(13);
  const places = (): number[][] => ['crate', 'under'].map((b) => { (w.link as Link).world.read(w.ids.get(b)!, out); return [...out.slice(0, 3)]; });
  let rest: number[][] = [];
  for (let t = 1; t <= 400; t++) {
    step(w, HOLD_RIGHT);
    flat(w, t);
    // Friction stops them: from tick 300 on they stay in one place, to the bit. (Their speed may be 1/65536, the least there
    // is, by the last digits of a stack that lies still.)
    if (t === 300) rest = places();
    if (t > 300) assert.deepEqual(places(), rest, `tick ${t}: something still slides`);
  }
  // The crate started turned 30 degrees and came down on a face: turned a quarter, a half or not at all.
  const turn = Math.abs((Math.atan2(at(w, 'crate', 'quat', 'z'), at(w, 'crate', 'quat', 'w')) * 360) / Math.PI) % 90;
  assert.ok(turn < 1 || turn > 89, `the crate rests turned ${turn} degrees`);
  // It rests on the floor (top of the bottom row, y 9), and so does what the hero pushed.
  for (const b of ['crate', 'under']) {
    assert.ok(Math.abs(at(w, b, 'pos', 'y') + 1 - 9) < 0.01, `${b} lies at y ${at(w, b, 'pos', 'y')}`);
  }
  // The hero walked into the crate and shoved it right, and the ball rolled down the wedge's slope, which falls to the left.
  assert.ok(at(w, 'crate', 'pos', 'x') > 4.5, `crate at ${at(w, 'crate', 'pos', 'x')}`);
  assert.ok(at(w, 'ball', 'pos', 'x') < 9, `ball at ${at(w, 'ball', 'pos', 'x')}`);
  // The pendulum swings about its pin, two units left of its middle: it stays that far from it.
  const dx = at(w, 'bob', 'pos', 'x') + 0.3 - 13.3, dy = at(w, 'bob', 'pos', 'y') + 0.3 - 3.3;
  assert.ok(Math.abs(Math.hypot(dx, dy) - 2) < 0.02, `the bob is ${Math.hypot(dx, dy)} from its pin`);
  // The heavy block still lies on the light one.
  assert.ok(Math.abs(at(w, 'over', 'pos', 'y') + 1 - at(w, 'under', 'pos', 'y')) < 0.01);
  assert.equal(`${hash(w)}`, PINNED);
  freeLink(w);
});

test('rigid 2D: a crate given a speed along the floor slides to a stop', { skip }, () => {
  // The backend's own locks on z and on turning about x and y take friction away altogether: with them it slides on for ever.
  const scene = 'world gravity=0,30 physics=rapier\nentity floor\n  pos 0 10\n  box 40 1\n  solid\nentity crate\n  pos 5 9\n  box 1 1\n  rigid\n  vel 6 0\n';
  const w = run(scene, { ticks: 120 }).world;
  // Friction 0.5 under gravity 30 takes 15 units/s a second: stopped in 0.4 s, after 1.2 units.
  assert.equal(at(w, 'crate', 'vel', 'x'), 0);
  assert.ok(Math.abs(at(w, 'crate', 'pos', 'x') - 6.2) < 0.15, `crate at ${at(w, 'crate', 'pos', 'x')}`);
  freeLink(w);
});

test('rigid 2D: bodies that start deep inside each other come apart along x and y', { skip }, () => {
  // Along z the overlap is only their depth: a 3D backend left alone pushes them apart that way, out of the scene.
  const scene = 'world gravity=0,30 physics=rapier\nentity floor\n  pos 0 10\n  box 20 1\n  solid\n' +
    'entity a\n  pos 5 5\n  box 3 3\n  rigid\nentity b\n  pos 5.2 5.3\n  box 3 3\n  rigid\nentity c\n  pos 5.5 5\n  box 2 2\n  rigid ball\n';
  const w = run(scene, { ticks: 600 }).world;
  for (const b of ['a', 'b', 'c']) {
    assert.equal(at(w, b, 'pos', 'z'), 0);
    assert.ok(at(w, b, 'pos', 'y') > 0 && at(w, b, 'pos', 'y') < 9, `${b} at y ${at(w, b, 'pos', 'y')}`);
  }
  freeLink(w);
});

test('rigid 2D: a saved state continues exactly', { skip }, () => {
  const w = parseScene(ROOM).world;
  for (let t = 0; t < 60; t++) step(w, HOLD_RIGHT);
  const copy = cloneWorld(w), saved = saveLink(w);
  for (let t = 60; t < 300; t++) step(w, HOLD_RIGHT);
  restoreLink(copy, saved);
  for (let t = 60; t < 300; t++) step(copy, HOLD_RIGHT);
  assert.equal(hash(copy), hash(w));
  assert.equal(physicsHash(copy), physicsHash(w));
  for (const x of [w, copy]) freeLink(x);
});

test('rigid 2D: a scene with an eye, or placed along z, is 3D as before', { skip }, () => {
  // A box pushed along z by a body that overlaps it there goes along z; on the plane it would not.
  const scene = (more: string): string => `world gravity=0,30 physics=rapier\n${more}entity floor\n  pos 0 10 -10\n  box 20 1 20\n  solid\n` +
    'entity a\n  pos 5 8 0\n  box 1 1 1\n  rigid\n  vel 0 0 2\n';
  for (const more of ['entity view\n  pos 0 0 0\n  eye 0 -5 10\n', '']) {
    const w = run(scene(more), { ticks: 30 }).world;
    assert.ok(at(w, 'a', 'pos', 'z') > 0.5, `${more ? 'with' : 'without'} an eye: z ${at(w, 'a', 'pos', 'z')}`);
    assert.equal((w.link as Link).flat, false);
    freeLink(w);
  }
});

test('rigid 2D: a built 2D game with rigid bodies carries the part, a 3D one and one without physics do not', () => {
  const game = (name: string, text: string): string[] => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-flat-'));
    writeFileSync(join(dir, `${name}.kiln`), text);
    return build(join(dir, `${name}.kiln`), mkdtempSync(join(tmpdir(), 'kiln-out-'))).parts;
  };
  assert.ok(game('room', ROOM).includes('flat'));
  assert.ok(!game('tumble', `${ROOM}entity view\n  pos 0 0\n  eye 0 -5 10\n`).includes('flat'));
  assert.ok(!game('plain', 'world gravity=0,30\nentity a\n  pos 0 0\n  box 1 1\n  solid\n').includes('flat'));
});
