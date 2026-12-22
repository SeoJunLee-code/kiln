// The box2d backend (backends/box2d): Box2D v3 WebAssembly, 2D only, and the mirror that reads its
// bodies in one block (src/rigid.ts `mirrorPlane`). The same room as tests/rigid2d.test.ts, run on it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash, restoreLink, saveLink } from '../src/physics.ts';
import type { Link } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { played } from '../src/proof/plays.ts';
import { KilnFail, parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/box2d/kbox2d.wasm')) ? false : 'the box2d backend is not built (bash backends/box2d/kb/build.sh)';
before(async () => { if (!skip) await loadBackend('box2d'); });

const at = (w: World, name: string, comp: string, field: string): number => (w.get(w.ids.get(name)!, comp)![field] as number) / ONE;
const HOLD_RIGHT = new Map([[0, [['right', true]] as [string, boolean][]], [180, [['right', false]] as [string, boolean][]]]);
const ROOM_FILE = root('tests/fixtures/flat/room.kiln');
const ROOM = readFileSync(ROOM_FILE, 'utf8').replace('physics=rapier', 'physics=box2d');
const BODIES = ['crate', 'wedge', 'ball', 'bob', 'under', 'over'];
// Hash of ROOM on box2d after 400 ticks (the right arrow held for the first 180): one thread, four, and the
// build without SIMD or threads (the one a page that is not cross-origin isolated loads) give it alike.
const PINNED = 'b3368481';

test('box2d: the room of tests/rigid2d.test.ts behaves alike, on the plane, with the cache check on', { skip }, () => {
  const w = parseScene(ROOM).world;
  probe.check = true;
  try {
    for (let t = 1; t <= 400; t++) {
      step(w, HOLD_RIGHT);
      for (const b of BODIES) {
        const id = w.ids.get(b)!, p = w.get(id, 'pos')!, q = w.get(id, 'quat')!, v = w.get(id, 'vel')!;
        assert.deepEqual([p.z, q.x, q.y, v.z, q.sx, q.sy], [0, 0, 0, 0, 0, 0], `tick ${t}: ${b} left the plane`);
      }
    }
  } finally { probe.check = false; }
  const turn = Math.abs((Math.atan2(at(w, 'crate', 'quat', 'z'), at(w, 'crate', 'quat', 'w')) * 360) / Math.PI) % 90;
  assert.ok(turn < 1 || turn > 89, `the crate rests turned ${turn} degrees`);
  for (const b of ['crate', 'under']) {
    assert.ok(Math.abs(at(w, b, 'pos', 'y') + 1 - 9) < 0.01, `${b} lies at y ${at(w, b, 'pos', 'y')}`);
    assert.equal(at(w, b, 'vel', 'x'), 0, `${b} still slides`);
  }
  assert.ok(at(w, 'crate', 'pos', 'x') > 4.5, `crate at ${at(w, 'crate', 'pos', 'x')}`);
  assert.ok(at(w, 'ball', 'pos', 'x') < 9, `ball at ${at(w, 'ball', 'pos', 'x')}`);
  const dx = at(w, 'bob', 'pos', 'x') + 0.3 - 13.3, dy = at(w, 'bob', 'pos', 'y') + 0.3 - 3.3;
  assert.ok(Math.abs(Math.hypot(dx, dy) - 2) < 0.02, `the bob is ${Math.hypot(dx, dy)} from its pin`);
  assert.ok(Math.abs(at(w, 'over', 'pos', 'y') + 1 - at(w, 'under', 'pos', 'y')) < 0.01);
  assert.equal(hash(w), PINNED);
  freeLink(w);
});

// A ball falls on a mover: the mover takes its share of the blow after the step, and gives the ball back the rest.
const PRESSED = `world hz=60 gravity=0,30 physics=box2d
entity floor
  pos 0 0
  box 20 1
  solid
entity walker
  pos 2 -1
  box 0.8 1
  vel
  body
  pace x 1 18 3
${Array.from({ length: 10 }, (_, i) => `entity ball${i}\n  pos ${2 + i * 1.6} -${4 + (i % 3)}\n  box 0.8 0.8\n  rigid ${i % 2 ? 'box' : 'ball'}\n`).join('')}`;

// Before 2026-12-22 the block still said the speed from before that push, so the components were a tick behind, here
// and in every hash, while a built game (no block mirror: each body is read) had the right one: the two hashes differed.
test('box2d: a body pushed back by a mover it ran into has its new speed the same tick, and a built game ends alike', { skip }, async () => {
  const w = parseScene(PRESSED).world;
  probe.check = true;
  try { for (let t = 0; t < 300; t++) step(w); } finally { probe.check = false; }
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pressed-'));
  writeFileSync(join(dir, 'pressed.kiln'), PRESSED);
  build(join(dir, 'pressed.kiln'), join(dir, 'out'));
  const from = (rel: string): Promise<any> => import(pathToFileURL(join(dir, 'out/engine/src', rel)).href);
  const scene = await from('scene.js'), sim = await from('sim.js'), physics = await from('physics.js');
  await physics.loadBackend('box2d', 'pressed.kiln', PRESSED);
  const b = scene.parseScene(PRESSED).world;
  for (let t = 0; t < 300; t++) sim.step(b);
  assert.equal(sim.hash(b), hash(w));
  // It reads the block too (since 2026-12-22; body by body before, two to three times as long a tick at 10,000 bodies);
  // a game on Rapier, which has none, does not carry that code.
  const rigid = (out: string): string => readFileSync(join(dir, out, 'engine/src/rigid.js'), 'utf8');
  writeFileSync(join(dir, 'pressed.kiln'), PRESSED.replace('physics=box2d', 'physics=rapier'));
  if (existsSync(root('backends/rapier/node_modules'))) { build(join(dir, 'pressed.kiln'), join(dir, 'rapier')); assert.ok(!rigid('rapier').includes('planarBlock')); }
  assert.ok(rigid('out').includes('planarBlock'));
});

// Box2D has no z: the step leaves a body's as it is, and only the cache check (`synctest`) looks at it. Before 2026-12-22
// the check cut half the depth to a whole number, where the backend was given all of it, and so called a body wrong whose
// depth is an odd number of 1/65536 (0.3 is): K164 at the first tick, with nothing wrong in the game.
test('box2d: synctest takes a body of any depth, wherever its z is put', { skip }, () => {
  for (const depth of ['0.3', '1', '2.7']) {
    const w = parseScene(`world hz=60 gravity=0,20 physics=box2d\nentity floor\n  pos -5 5\n  box 20 1\n  solid\nentity a\n  pos 0 0\n  box 0.3 0.3 ${depth}\n  rigid\n`).world;
    const p = w.get(w.ids.get('a')!, 'pos')!;
    probe.check = true;
    try {
      for (let t = 0; t < 60; t++) {
        if (t === 20) p.x = 65537;
        step(w);
        assert.equal(p.z, 0, `depth ${depth}, tick ${t}`);
      }
      // A z that did move would still be caught.
      p.z = 7;
      assert.throws(() => step(w), /cache check failed .*value 2/, `depth ${depth}`);
    } finally { probe.check = false; }
  }
});

// Four threads take a world from PAR_MIN dynamic bodies on (1000; 1 here, so the room's world moves onto them at its first step).
test('box2d: one thread and four, and the build without SIMD, give the same hash', { skip }, () => {
  const runs = [{}, { KILN_PHYS_THREADS: '4' }, { KILN_PHYS_THREADS: '4', KILN_BOX2D_PAR_MIN: '1' }, { KILN_BOX2D_BUILD: 'compat' }].map((extra) => {
    const r = spawnSync(process.execPath, [root('tests/fixtures/box2d-hash.ts'), ROOM_FILE, '400', '180'], { encoding: 'utf8', env: { ...process.env, ...extra } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  });
  assert.deepEqual(runs, [PINNED, PINNED, PINNED, PINNED]);
});

test('box2d: a crate given a speed along the floor slides to a stop', { skip }, () => {
  const scene = 'world gravity=0,30 physics=box2d\nentity floor\n  pos 0 10\n  box 40 1\n  solid\nentity crate\n  pos 5 9\n  box 1 1\n  rigid\n  vel 6 0\n';
  const w = run(scene, { ticks: 120 }).world;
  assert.equal(at(w, 'crate', 'vel', 'x'), 0);
  assert.ok(Math.abs(at(w, 'crate', 'pos', 'x') - 6.2) < 0.15, `crate at ${at(w, 'crate', 'pos', 'x')}`);
  freeLink(w);
});

test('box2d: bodies that start deep inside each other come apart along x and y', { skip }, () => {
  const scene = 'world gravity=0,30 physics=box2d\nentity floor\n  pos 0 10\n  box 20 1\n  solid\n' +
    'entity a\n  pos 5 5\n  box 3 3\n  rigid\nentity b\n  pos 5.2 5.3\n  box 3 3\n  rigid\nentity c\n  pos 5.5 5\n  box 2 2\n  rigid ball\n';
  // At 100 ticks they rest apart, stacked on the floor. (Later the ball, a disc in 2D, rolls off the box and off the floor's end.)
  const w = run(scene, { ticks: 100 }).world;
  for (const b of ['a', 'b', 'c']) {
    assert.equal(at(w, b, 'pos', 'z'), 0);
    assert.ok(at(w, b, 'pos', 'y') > 0 && at(w, b, 'pos', 'y') < 9, `${b} at y ${at(w, b, 'pos', 'y')}`);
  }
  assert.ok(at(w, 'b', 'pos', 'y') - at(w, 'a', 'pos', 'y') > 2.9, 'a stands on b');
  freeLink(w);
});

test('box2d: a saved state continues exactly', { skip }, () => {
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

test('box2d: a body whose components a script writes is put there, with that speed and turn', { skip }, () => {
  const w = parseScene('world gravity=0,30 physics=box2d\nentity floor\n  pos 0 10\n  box 40 1\n  solid\nentity crate\n  pos 5 9\n  box 1 1\n  rigid\n').world;
  for (let t = 0; t < 30; t++) step(w);
  const id = w.ids.get('crate')!, p = w.get(id, 'pos')!, v = w.get(id, 'vel')!, q = w.get(id, 'quat')!;
  p.x = 12 * ONE; p.y = 2 * ONE; v.x = 3 * ONE; q.sz = 90 * ONE;
  step(w);
  const link = w.link as Link, out = new Float64Array(13);
  link.world.read(id, out);
  assert.ok(Math.abs(out[0] - 12.55) < 0.06, `x ${out[0]}`);
  assert.ok(Math.abs(out[1] - 2.5) < 0.06, `y ${out[1]}`);
  assert.ok(Math.abs(out[7] - 3) < 0.05, `vx ${out[7]}`);
  assert.ok(Math.abs(out[12] - Math.PI / 2) < 0.05, `spin ${out[12]}`);
  // And the components say it again, from the backend.
  assert.ok(Math.abs(at(w, 'crate', 'pos', 'x') - 12.05) < 0.06);
  freeLink(w);
});

test('box2d: a 3D scene asking for it is told it is 2D only', { skip }, () => {
  const w = parseScene('world gravity=0,-10,0 physics=box2d\nentity eye\n  pos 0 2 8\n  eye 0 3 0\nentity crate\n  pos 0 3 0\n  box 1 1 1\n  rigid\n').world;
  assert.throws(() => step(w), (e: unknown) => e instanceof KilnFail && e.diags[0].code === 'K104' && /2D only/.test(e.diags[0].msg));
  freeLink(w);
});

test('box2d: a process that answers many calls lets go of each one’s world, and so does what done plays', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-worlds-')), file = join(dir, 'a.kiln');
  writeFileSync(file, 'world hz=60 physics=box2d\n\nentity floor\n  pos 0 8\n  box 20 1\n  solid\nentity ball\n  pos 2 1\n  box 1 1\n  rigid box\n\nexpect at 20 ball.pos.y > 0\n');
  // Box2D has room for 128 worlds in a thread: past it a body stayed where it was, or fell otherwise, and nobody was told.
  const first = await command('test', { file });
  assert.match(first.text, /hash=/);
  for (let i = 0; i < 135; i++) assert.equal((await command('test', { file })).text, first.text, `call ${i + 2}`);
  const text = readFileSync(file, 'utf8'), r = played(text, { file, ticks: 5 });
  assert.equal(r.world.link, undefined);
  assert.equal(r.world.tick, 5, 'what the world itself holds is still there to be read');
  let seen: World | undefined;
  assert.throws(() => played(text, { file, ticks: 5, each: (w) => { seen = w; if (w.tick === 2) throw new Error('stop'); } }), /stop/);
  assert.equal(seen!.link, undefined);
});
