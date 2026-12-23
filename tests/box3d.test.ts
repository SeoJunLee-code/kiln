// The box3d backend (backends/box3d): Box3D WebAssembly, 3D, and the mirror that reads its bodies in one block of
// fixed-point values (src/rigid.ts `mirrorSpace`). Scenes of the 3D tests run on it: with the cache check on,
// across thread counts, saved and restored, with joints, hulls and a triangle mesh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, physicsHash, restoreLink, saveLink } from '../src/physics.ts';
import type { Link } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/box3d/kbox3d.wasm')) ? false : 'the box3d backend is not built (bash backends/box3d/k3/build.sh)';
before(async () => { if (!skip) await loadBackend('box3d'); });

const at = (w: World, name: string, comp: string, field: string): number => (w.get(w.ids.get(name)!, comp)![field] as number) / ONE;

/** bench/physics.ts's rigid scene, small: a walled floor, crates and balls in layers, movers pacing under them. */
export function pile(n: number): string {
  let seed = 4242;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const side = Math.ceil(Math.sqrt(n / 4)), width = side * 1.25 + 2;
  const out = ['world hz=60 gravity=0,30 physics=box3d',
    `entity floor\n  pos 0 0 0\n  box ${width} 1 ${width}\n  solid`,
    `entity west\n  pos -1 -8 0\n  box 1 8 ${width}\n  solid`, `entity east\n  pos ${width} -8 0\n  box 1 8 ${width}\n  solid`,
    `entity north\n  pos 0 -8 -1\n  box ${width} 8 1\n  solid`, `entity south\n  pos 0 -8 ${width}\n  box ${width} 8 1\n  solid`];
  for (let i = 0; i < 2; i++) {
    const z = ((i + 0.5) * width) / 2;
    out.push(`entity mover${i}\n  pos ${1 + i} -1 ${z.toFixed(2)}\n  box 0.8 1 0.8\n  vel\n  body\n  pace x 0.5 ${(width - 1.5).toFixed(2)} 3`);
  }
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / (side * side)), cell = i % (side * side);
    const x = 1 + (cell % side) * 1.25 + rnd(20) / 100, z = 1 + Math.floor(cell / side) * 1.25 + rnd(20) / 100;
    out.push(`entity r${i}\n  pos ${x.toFixed(2)} ${(-2.5 - layer * 1.25).toFixed(2)} ${z.toFixed(2)}\n  box 0.8 0.8 0.8\n  rigid ${i % 3 === 0 ? 'ball' : 'box'}`);
  }
  return out.join('\n') + '\n';
}
const PILE = pile(60);

test('box3d: a pile with movers runs with the cache check on, and the check changes nothing', { skip }, () => {
  const plain = parseScene(PILE).world, checked = parseScene(PILE).world;
  for (let t = 0; t < 300; t++) step(plain);
  probe.check = true;
  try { for (let t = 0; t < 300; t++) step(checked); } finally { probe.check = false; }
  assert.equal(hash(checked), hash(plain));
  // Everything came to rest inside the walls.
  for (let i = 0; i < 60; i++) {
    const y = at(plain, `r${i}`, 'pos', 'y');
    assert.ok(y > -12 && y < 0.1, `r${i} at y ${y}`);
  }
  for (const w of [plain, checked]) freeLink(w);
});

test('box3d: one thread, two and four, the same build alone on a memory of its own, and the build without threads, give the same hash', { skip }, () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kiln-box3d-')), 'pile.kiln');
  writeFileSync(file, PILE);
  const runs = [{}, { KILN_PHYS_THREADS: '4', KILN_BOX3D_PAR_MIN: '1' }, { KILN_PHYS_THREADS: '2', KILN_BOX3D_PAR_MIN: '1' }, { KILN_PHYS_THREADS: '4', KILN_BOX3D_TRY: '2' }, { KILN_BOX3D_BUILD: 'alone' }, { KILN_BOX3D_BUILD: 'compat' }].map((extra) => {
    const r = spawnSync(process.execPath, [root('tests/fixtures/box3d-hash.ts'), file, '240'], { encoding: 'utf8', env: { ...process.env, ...extra } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  });
  assert.equal(new Set(runs).size, 1, runs.join(' '));
});

// 2026-12-22 (#498's review): a pile that fell on three threads stayed on them at rest, where each step was then slower than on one.
test('box3d: a world whose steps became short goes back to one thread and stays there, and gets more when they are long again', { skip }, () => {
  // (The second: a world that counts as big, timed as on a page.)
  // 2026-12-23: that one is never tried on one thread while it is busy: in Safari those steps were the slowest of a collapse.
  for (const [env, fewest] of [[{}, 1], [{ KILN_BOX3D_PAR_MIN: '600', KILN_BOX3D_TRY: '1' }, 2]] as const) {
    const r = spawnSync(process.execPath, [root('tests/fixtures/calm3d.ts')], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, KILN_PHYS_THREADS: '3', ...env } });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`^shared 2 \\d+ ${fewest}\\ncalm 1 0 1\\nbusy 3 \\d+ 1\\ncalm 1 0 1\\n$`));
  }
});

// 2026-12-22 (#498's review): a plain memory's arrays are empty once it is made anew, and a tick that kept one over a call into the
// module read nothing from then on: a page's game went another way than headless.
test('box3d: no array of the module\'s memory is kept over a call into it (made anew after every call, the same hash)', { skip }, () => {
  const of = (env: Record<string, string>): string => {
    const r = spawnSync(process.execPath, [root('tests/fixtures/shaken.ts'), 'box3d'], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const want = of({});
  assert.match(want, /^(\w{8}) \1$/, 'the run and one from its saved state');
  assert.equal(of({ KILN_BOX3D_BUILD: 'alone', SHAKE: '1' }), want);
});

test('box3d: a saved state continues exactly', { skip }, () => {
  const w = parseScene(PILE).world;
  for (let t = 0; t < 90; t++) step(w);
  const copy = cloneWorld(w), saved = saveLink(w);
  for (let t = 90; t < 300; t++) step(w);
  restoreLink(copy, saved);
  for (let t = 90; t < 300; t++) step(copy);
  assert.equal(hash(copy), hash(w));
  assert.equal(physicsHash(copy), physicsHash(w));
  // And again from the restored one: its own save is as good.
  const again = cloneWorld(copy), saved2 = saveLink(copy);
  restoreLink(again, saved2);
  for (let t = 0; t < 60; t++) { step(copy); step(again); }
  assert.equal(hash(again), hash(copy));
  for (const x of [w, copy, again]) freeLink(x);
});

test('box3d: a body whose components a script writes is put there, with that speed and spin', { skip }, () => {
  const w = parseScene('world gravity=0,30 physics=box3d\nentity floor\n  pos 0 10 0\n  box 40 1 40\n  solid\nentity crate\n  pos 5 9 5\n  box 1 1 1\n  rigid\n').world;
  for (let t = 0; t < 30; t++) step(w);
  const id = w.ids.get('crate')!, p = w.get(id, 'pos')!, v = w.get(id, 'vel')!, q = w.get(id, 'quat')!;
  p.x = 12 * ONE; p.y = 2 * ONE; v.z = 3 * ONE; q.sy = 90 * ONE;
  step(w);
  const link = w.link as Link, out = new Float64Array(13);
  link.world.read(id, out);
  assert.ok(Math.abs(out[0] - 12.5) < 0.06, `x ${out[0]}`);
  assert.ok(Math.abs(out[1] - 2.5) < 0.06, `y ${out[1]}`);
  assert.ok(Math.abs(out[9] - 3) < 0.05, `vz ${out[9]}`);
  assert.ok(Math.abs(out[11] - Math.PI / 2) < 0.05, `spin ${out[11]}`);
  // And the components say it again, from the backend.
  assert.ok(Math.abs(at(w, 'crate', 'pos', 'x') - 12) < 0.06);
  freeLink(w);
});

// tests/fixtures/shapes/bridge.kiln on box3d: hulls and a triangle mesh from models, a rope that breaks.
const dir = mkdtempSync(join(tmpdir(), 'kiln-box3d-bridge-'));
for (const f of ['bowl.obj', 'tetra.obj']) copyFileSync(root(`tests/fixtures/shapes/${f}`), join(dir, f));
const BRIDGE = readFileSync(root('tests/fixtures/shapes/bridge.kiln'), 'utf8').replace('physics=rapier', 'physics=box3d');
const snaps = (w: World): string[] => w.events.filter((e) => e.name === 'snap').map((e) => `${e.tick} ${e.a} ${e.b}`);

test('box3d: hulls, a triangle mesh and a rope that breaks, saved and restored', { skip }, async () => {
  const file = join(dir, 'bridge.kiln');
  writeFileSync(file, BRIDGE);
  await loadBackend('box3d', file, BRIDGE);
  const w = parseScene(BRIDGE, file).world;
  for (let t = 0; t < 30; t++) step(w);
  assert.deepEqual(snaps(w), [], 'broke before the rock came');
  const copy = cloneWorld(w), saved = saveLink(w);
  restoreLink(copy, saved);
  for (let t = 30; t < 300; t++) { step(w); step(copy); }
  assert.equal(snaps(w).length, 1, `${snaps(w)}`);
  assert.deepEqual(snaps(copy), snaps(w));
  assert.equal(hash(copy), hash(w));
  // The marble lies in the bowl (its rim is y 8..10 up to 6..8 across), the tetrahedron on the floor.
  const mx = at(w, 'marble', 'pos', 'x'), my = at(w, 'marble', 'pos', 'y');
  assert.ok(mx > 6 && mx < 10 && my > 7 && my < 10, `marble at ${mx} ${my}`);
  for (const x of [w, copy]) freeLink(x);
});

// A turn from fixed-point is a hair off length 1 (0.6, 0, 0, 0.8 comes as 0.600006, 0, 0, 0.800003), outside Box3D's
// tolerance: the glue makes it a unit quaternion, where before Box3D refused the body and the run hung.
test('box3d: a body turned by a quaternion from fixed-point is made, tips onto a face and rests', { skip }, () => {
  const scene = 'world gravity=0,30 physics=box3d\nentity floor\n  pos 0 10 0\n  box 40 1 40\n  solid\nentity crate\n  pos 5 8 5\n  box 1 1 1\n  rigid\n  quat 0.6 0 0 0.8\n';
  const { world: w } = run(scene, { ticks: 120 });
  // Turned 73.7 degrees about x, the cube falls on over its edge and comes to rest on a face: 90 degrees about x.
  const qx = at(w, 'crate', 'quat', 'x'), qy = at(w, 'crate', 'quat', 'y'), qz = at(w, 'crate', 'quat', 'z'), qw = at(w, 'crate', 'quat', 'w');
  assert.ok(Math.abs(Math.abs(qx) - Math.SQRT1_2) < 0.01 && Math.abs(Math.abs(qw) - Math.SQRT1_2) < 0.01 && Math.abs(qy) < 0.01 && Math.abs(qz) < 0.01, `turn ${qx} ${qy} ${qz} ${qw}`);
  assert.ok(Math.abs(at(w, 'crate', 'pos', 'y') - 9) < 0.05, `crate at y ${at(w, 'crate', 'pos', 'y')}`);
  freeLink(w);
});

test('box3d: examples/tumble3d.kiln (turned bodies) meets its expect with its input', { skip }, () => {
  const text = readFileSync(root('examples/tumble3d.kiln'), 'utf8').replace(/physics=rapier/g, 'physics=box3d');
  const r = run(text, { input: readFileSync(root('examples/tumble3d.input'), 'utf8'), ticks: 600 });
  assert.ok(r.expects.length > 0 && r.ok, `expects not met, hash ${r.hash}`);
  freeLink(r.world);
});

// A hero pressing a crate against a ledge, then going along it (proof/standard/game/level2 and the agent's run1): Box3D
// reports an overlap at the start of a cast (closer than its linear slop) with no normal. The glue used to read that
// as "moving away", so the hero walked into the crate and the crate shot out at about 20 units a second; read as
// "moving into it" whatever the axis, the hero could not slide along the crate. Both levels are won as on Rapier.
for (const game of ['proof/standard/game', 'proof/standard-agent/run1/game']) {
  test(`box3d: ${game}/level2 (push a crate against a ledge, climb it) is won with its input`, { skip }, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-box3d-level2-'));
    for (const f of readdirSync(root(game))) {
      const from = join(root(game), f);
      if (!statSync(from).isFile()) continue;
      writeFileSync(join(dir, f), f.endsWith('.kiln') ? readFileSync(from, 'utf8').replace(/physics=rapier/g, 'physics=box3d') : readFileSync(from));
    }
    const r = await command('test', { file: join(dir, 'level2.kiln'), inputFile: join(dir, 'level2.input') });
    assert.equal(r.code, 0, r.text);
    assert.match(r.text, /load=level3\.kiln/);
  });
}

// Box3D's shape cast stops its linear slop (0.005) short of contact and meets bodies that far beyond the sweep; the
// backend hands src/rigid.ts the distance to contact, as Rapier does. Before, a mover that passed a cone by 4 mm in
// TTVG S2's race struck it, and the recorded race did not finish (#290's check).
test('box3d: a cast gives the distance to contact, and misses a body just beyond its reach', { skip }, () => {
  const r = run('world physics=box3d\nentity c\n  pos 2 0 0\n  box 1 1 1\n  rigid\n', { ticks: 1 });
  const world = (r.world.link as Link).world;
  // An unturned unit box centred at x = 0 going +x: its front (x = 0.5) is 1.5 from the body's face (x = 2).
  const hit = world.cast([0.5, 0.5, 0.5], [0, 0.5, 0.5], [1, 0, 0], 3);
  assert.ok(hit && Math.abs(hit.dist - 1.5) < 1e-4, `dist ${hit?.dist}`);
  assert.equal(world.cast([0.5, 0.5, 0.5], [0, 0.5, 0.5], [1, 0, 0], 1.497), null);
  // From so near that Box3D takes it for touched, and touching.
  for (const gap of [0.004, 0.0009, 0]) {
    const near = world.cast([0.5, 0.5, 0.5], [1.5 - gap, 0.5, 0.5], [1, 0, 0], 0.1);
    assert.ok(near && Math.abs(near.dist - gap) < 1e-4, `gap ${gap}: ${near?.dist}`);
  }
  // Going along the body's top (y = 0; the box is over it) or its underside, or away from it, however near: nothing is ahead.
  for (const gap of [0.0002, 0.001, 0.004]) {
    assert.equal(world.cast([0.5, 0.5, 0.5], [1.2, -0.5 - gap, 0.5], [1, 0, 0], 3), null, `over it by ${gap}`);
    assert.equal(world.cast([0.5, 0.5, 0.5], [1.2, 1.5 + gap, 0.5], [1, 0, 0], 3), null, `under it by ${gap}`);
    assert.equal(world.cast([0.5, 0.5, 0.5], [1.5 - gap, 0.5, 0.5], [-1, 0, 0], 3), null, `away from it, ${gap}`);
  }
  freeLink(r.world);
});

// The same cast goes its slop into what is round: until 2026-12-22 a ball or a capsule was told 10 mm farther than it was, and a hero walked into it.
test('box3d: a cast finds a ball and a capsule where it finds a box', { skip }, () => {
  for (const kind of ['box', 'ball', 'capsule']) {
    const r = run(`world physics=box3d\nentity c\n  pos 2 0 0\n  box 1 ${kind === 'capsule' ? 2 : 1} 1\n  rigid ${kind}\n`, { ticks: 1 }), world = (r.world.link as Link).world;
    for (const gap of [1.5, 0.2, 0.02]) {
      const hit = world.cast([0.5, 0.5, 0.5], [1.5 - gap, 0.5, 0.5], [1, 0, 0], 3);
      assert.ok(hit && Math.abs(hit.dist - gap) < 5e-4, `${kind}, ${gap} off: ${hit?.dist}`);
    }
    assert.equal(world.cast([0.5, 0.5, 0.5], [0, 0.5, 0.5], [1, 0, 0], 1.497), null, kind);
    freeLink(r.world);
  }
});

test('box3d: TTVG S2\'s race (proof/ttvg/s2-min) finishes with its recorded input at the tick Rapier does', { skip }, async () => {
  const game = root('proof/ttvg/s2-min/game'), dir = mkdtempSync(join(tmpdir(), 'kiln-box3d-s2-'));
  for (const f of readdirSync(game)) writeFileSync(join(dir, f), f.endsWith('.kiln') ? readFileSync(join(game, f), 'utf8').replace(/physics=rapier/g, 'physics=box3d') : readFileSync(join(game, f)));
  const r = await command('test', { file: join(dir, 'race.kiln'), inputFile: join(dir, 'race.input') });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /event finish by 2500 -- tick 2472/);
});
