// The box2d backend (backends/box2d): Box2D v3 WebAssembly, 2D only, and the mirror that reads its
// bodies in one block (src/rigid.ts `mirrorPlane`). The same room as tests/rigid2d.test.ts, run on it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash, restoreLink, saveLink } from '../src/physics.ts';
import type { Link } from '../src/physics.ts';
import { run } from '../src/run.ts';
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
const PINNED = 'a9a65549';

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

// Box2D's shape cast stops its linear slop (0.005) short of contact, meets bodies that far beyond the sweep and any it
// passes nearer than that, and gives a body it starts within 0.00625 of as an overlap with no normal; the backend hands
// src/rigid.ts the distance to contact, as Rapier does (as backends/box3d, #302), and kb/glue.c meets a body it starts
// at only if the box goes on into it. A unit box centred at (0, 0.5) goes +x; its front is at x = 0.5.
test('box2d: a cast gives the distance to contact, from touching to the end of its reach, and passes by a body beside it', { skip }, () => {
  const H = [0.5, 0.5, 0.5], THINNER = [0.5, 0.5 - 1 / 256, 0.5], AT = [0, 0.5, 0.5], X1 = [1, 0, 0];
  /** The cast's distance (null: nothing met) with the given bodies (boxes: corner x y, size w h), no gravity. */
  const cast = (bodies: number[][], max: number, half = H, dir = X1): number | null => {
    const r = run(`world physics=box2d gravity=0,0\n${bodies.map(([x, y, w = 1, h = 1], i) => `entity b${i}\n  pos ${x} ${y} 0\n  box ${w} ${h} 1\n  rigid\n`).join('')}`, { ticks: 1 });
    try { return (r.world.link as Link).world.cast(half, AT, dir, max)?.dist ?? null; } finally { freeLink(r.world); }
  };
  const near = (got: number | null, want: number, what: string): void => assert.ok(got !== null && Math.abs(got - want) < 1e-4, `${what}: ${got}`);
  // Ahead, from far to touching: Box2D's own cast gives 1.495, 0.045, and nothing for a gap under 0.00625.
  near(cast([[2, 0]], 3), 1.5, 'gap 1.5');
  near(cast([[2, 0]], 1.5), 1.5, 'gap 1.5 at the end of the reach');
  assert.equal(cast([[2, 0]], 1.497), null, 'gap 1.5 beyond a reach of 1.497');
  for (const g of [0.05, 0.006, 0.003, 0.0002, 0]) near(cast([[0.5 + g, 0]], 0.05), g, `gap ${g}`);
  near(cast([[0.501, 0]], 0.001), 0.001, 'gap 0.001 at the end of a reach of 0.001');
  // Pressed into the box ahead (a crate pushed back into it from a wall): met at once.
  for (const p of [0.001, 0.005, 0.015, 0.05]) near(cast([[0.5 - p, 0]], 0.05), 0, `pressed in ${p}`);
  // Beside the box's way, as on main and on Rapier, also by the thinner cast src/rigid.ts makes for a body beside it:
  // below it (y from -1 - g to -g), its near side d behind the box's front;
  for (const g of [0, 0.002, 0.006]) for (const d of [0.001, 0.005, 0.01]) {
    assert.equal(cast([[0.5 - d, -1 - g]], 0.05), null, `below, g ${g}, d ${d}`);
    assert.equal(cast([[0.5 - d, -1 - g]], 0.05, THINNER), null, `below, g ${g}, d ${d}, thinner`);
  }
  // sunk into its side by o (a box under its front half, a step, one over it): the contact's normal is across the way.
  for (const o of [0.002, 0.005, 0.01, 0.05]) for (const [what, b] of [['box', [0.05, -0.4 + o, 0.4, 0.4]], ['step', [0.2, -0.4 + o, 1, 0.4]], ['over', [0.2, 1 - o, 0.3, 0.3]]] as const) {
    assert.equal(cast([[...b]], 0.05), null, `${what} sunk ${o}`);
    assert.equal(cast([[...b]], 0.05, THINNER), null, `${what} sunk ${o}, thinner`);
  }
  // Of two it starts at, the nearer is met, whichever was made first: going down, 0.004 onto a crate it leaves and on one.
  for (const order of [[[-1.496, 1.0001], [-0.496, 1.0001]], [[-0.496, 1.0001], [-1.496, 1.0001]]]) near(cast(order, 0.05, H, [0, 1, 0]), 0.0001, 'two underfoot');
  // One just ahead is met though one below is passed over; one the box leaves (it overlaps its left side) is not met.
  near(cast([[0.5 - 0.005, -1 - 0.001], [0.503, 0]], 0.05), 0.003, 'ahead 0.003 with one below');
  assert.equal(cast([[-1.49, 0]], 0.05, [0.51, 0.51, 0.5], [0.6, 0.8, 0]), null, 'left behind');
});

// Box2D's contacts act ahead of time across 0.02, so a mover walking straight struck the corner of each crate it passed
// over: the row went crooked, and the next crate's corner then stopped the walker for good (#325's third review). On
// main a hero put exactly on the crates fell through them (`touching` pointed the blow into the body). Seeded counts of
// both: bench/physbench/movergate.ts.
test('box2d: a hero walks over a row of touching crates, dropped on it or put exactly on it, and stays on top', { skip }, () => {
  const room = readFileSync(root('bench/physbench/swap2d/row.kiln'), 'utf8').replace('gravity=0,30', 'gravity=0,30 physics=box2d');
  for (const [x, y] of [[4, 6], [4, 7], [5.9324, 7], [3.7931, 5.1724]]) {
    const r = run(room.replace('pos 4 6', `pos ${x} ${y}`), { ticks: 400, input: '2 right down\n', each: (w) => {
      if (w.tick < 30) return;
      const hx = at(w, 'hero', 'pos', 'x'), feet = at(w, 'hero', 'pos', 'y') + 1;
      if (hx + 0.8 > 3 && hx < 10.9) assert.ok(feet < 8.02, `from ${x} ${y}, tick ${w.tick}: feet at ${feet}, in the crates at x ${hx}`);
    } });
    assert.ok(at(r.world, 'hero', 'pos', 'x') > 18, `from ${x} ${y}: stopped at x ${at(r.world, 'hero', 'pos', 'x')}`);
    freeLink(r.world);
  }
});

test('box2d: a crate asleep on a hero\'s head goes with it and comes down, and presses on it downwards', { skip }, () => {
  const scene = 'world gravity=0,30 physics=box2d\nentity floor\n  pos -5 9\n  box 40 1\n  solid\nentity hero\n  pos 3 8\n  box 1 1\n  vel\n  body\n  ctrl 4 12\nentity c\n  pos 3 6.99\n  box 1 1\n  rigid\n';
  let press = 0;
  const w = run(scene, { ticks: 420, input: '300 right down\n360 right up\n', each: (v) => {
    if (v.tick === 290) press = (v.link as Link).world.touching(v.ids.get('hero')!)[0]?.j[1] ?? 0;
  } }).world;
  assert.ok(press > 0, `the crate's weight on the hero: ${press} (down is +y)`);
  assert.ok(at(w, 'c', 'pos', 'x') > 3.3, `carried to x ${at(w, 'c', 'pos', 'x')}`);
  assert.ok(Math.abs(at(w, 'c', 'pos', 'y') - 8) < 0.02, `came down to y ${at(w, 'c', 'pos', 'y')}`);
  freeLink(w);
});

test('box2d: a body asleep and joined to a hero comes along when it walks off, by every kind of joint', { skip }, () => {
  const hero = (y: number): string => `entity hero\n  pos 5 ${y}\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
  const towed = (y: number, joint: string): string => `entity c\n  pos 3 ${y}\n  box 0.6 0.6\n  rigid\n  joint ${joint}\n`;
  // On a flat floor; and off a ledge onto a crate, whose corner the hero is put past.
  const scenes = [(j: string) => `entity floor\n  pos -9 9\n  box 60 1\n  solid\n${hero(8)}${towed(8.4, j)}`,
    (j: string) => `entity floor\n  pos -9 9\n  box 60 1\n  solid\nentity ledge\n  pos -8 8\n  box 13.85 1\n  solid\nentity next\n  pos 5.9 8.01\n  box 1 0.99\n  rigid\n${hero(6.9)}${towed(7.4, j)}`];
  for (const [joint, most] of [['rope hero 0 0 length=3', 3.7], ['spring hero 0 0 length=2 stiff=40 damp=2', 3.7], ['hinge hero', 2.9], ['ball hero', 2.9], ['fixed hero', 2.9], ['slider hero axis=x min=-3 max=3', 5.8]] as const) for (const go of [30, 120]) for (const scene of scenes) {
    const w = run(`world gravity=0,30 physics=box2d\n${scene(joint)}`, { ticks: go + 150, input: `${go} right down\n` }).world;
    const far = Math.hypot(at(w, 'c', 'pos', 'x') - at(w, 'hero', 'pos', 'x') - 0.1, at(w, 'c', 'pos', 'y') - at(w, 'hero', 'pos', 'y') - 0.2);
    assert.ok(at(w, 'hero', 'pos', 'x') > 5.5 && far < most, `${joint}, walking at ${go}, scene ${scenes.indexOf(scene)}: hero at ${at(w, 'hero', 'pos', 'x')}, ${far} apart`);
    freeLink(w);
  }
});

test('box2d: a platform that is not solid carries a crate up and down', { skip }, () => {
  for (const speed of [0.94, 1.36, 3]) {
    const w = run(`world gravity=0,30 physics=box2d\nentity lift\n  pos 5 6\n  box 2 1\n  vel\n  pace y 4 8 ${speed}\nentity c\n  pos 5.3 4.99\n  box 1 1\n  rigid\n`, { ticks: 600, each: (v) => {
      const gap = at(v, 'lift', 'pos', 'y') - at(v, 'c', 'pos', 'y') - 1;
      assert.ok(gap > -0.1 && gap < 0.8, `speed ${speed}, tick ${v.tick}: ${gap} above the platform`);
    } }).world;
    freeLink(w);
  }
});

// Put rather than moved, a platform has no speed to carry its load with: one that carries a load is never put, whichever
// way it goes and however far out it is (#325's fifth review).
test('box2d: a platform keeps its load far from the origin, on two axes, and past a crate on a ledge', { skip }, () => {
  const ledge = 'entity ledge\n  pos 7.03 8\n  box 3 1\n  solid\nentity beside\n  pos 7.009 7\n  box 1 1\n  rigid\n';
  for (const [what, lift, c, more] of [
    ['x 300.3', 'pos 300.3 6\n  box 2 1\n  vel\n  pace y 4 8 2', '300.8 4.995', ''], ['x 255.3', 'pos 255.3 6\n  box 2 1\n  vel\n  pace y 4 8 2', '255.8 4.995', ''],
    ['two axes', 'pos 5 6\n  box 2 1\n  vel 1 0\n  pace y 4 8 1', '5.5 4.995', ''], ['past a crate', 'pos 5 8\n  box 2 1\n  vel\n  pace y 3 8 3.25', '5.6867 6.995', ledge],
  ] as const) {
    let from = NaN;
    const w = run(`world gravity=0,30 physics=box2d\n${more}entity lift\n  ${lift}\nentity c\n  pos ${c}\n  box 1 1\n  rigid\n`, { ticks: 600, each: (v) => {
      const along = at(v, 'c', 'pos', 'x') - at(v, 'lift', 'pos', 'x'), sunk = at(v, 'c', 'pos', 'y') + 1 - at(v, 'lift', 'pos', 'y');
      if (Number.isNaN(from)) from = along;
      // A crate thrown up at a turn lands up to a tick's fall inside, on main as here; 0.1 is beyond that at these speeds.
      assert.ok(sunk < 0.1 && sunk > -1 && Math.abs(along - from) < 0.15, `${what}, tick ${v.tick}: ${sunk} into the platform, ${along - from} along it`);
    } }).world;
    freeLink(w);
  }
});
