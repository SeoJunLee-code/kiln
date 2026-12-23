// Rigid bodies shaped by a model (rigid hull, rigid mesh) and joints that break under load
// (joint ... break=F). The backend is an optional package; without it these are skipped.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend, restoreLink, saveLink } from '../src/physics.ts';
import { MODELS, shapeModels } from '../src/shapes.ts';
import { run } from '../src/run.ts';
import { KilnFail, parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import type { World } from '../src/world.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

// The models of tests/fixtures/shapes. bowl.obj is a hemisphere of radius 1, open at the top: OBJ has y up,
// so its pole is at y=0 and its rim at y=1; 8 rings of 16 sides. tetra.obj is a tetrahedron with a right-angled
// corner at the origin and its apex up: in the scene's y-down space its corners are, in the unit cube,
// O (0,1,0), A (1,1,0), B (0,1,1) along the bottom and C (0,0,0) on top.
const TETRA_CORNERS = [[0, 1, 0], [1, 1, 0], [0, 1, 1], [0, 0, 0]];
const fixture = (name: string): string => root(`tests/fixtures/shapes/${name}`);
const dir = mkdtempSync(join(tmpdir(), 'kiln-rigidmesh-'));
for (const f of ['bowl.obj', 'tetra.obj']) copyFileSync(fixture(f), join(dir, f));
/** Write a scene beside the models, load what it needs, and parse it. */
async function load(scene: string): Promise<World> {
  const file = join(dir, 'scene.kiln');
  writeFileSync(file, scene);
  await loadBackend('rapier', file, scene);
  return parseScene(scene, file).world;
}
before(async () => { if (!skip) await loadBackend('rapier'); });

const at = (w: World, name: string, comp: string, field: string): number => (w.get(w.ids.get(name)!, comp)![field] as number) / ONE;
const FLOOR = 'entity floor\n  pos -10 0 -10\n  box 20 1 20\n  solid\n';
// A bowl of radius 2: its box spans x and z from -2 to 2, y from -2 (the rim) to 0 (the bottom).
const BOWL = 'entity bowl\n  pos -2 -2 -2\n  box 4 2 4\n  rigid mesh\n  sprite mesh=bowl.obj\n';
const BALL = (x: number): string => `entity ball\n  pos ${x - 0.5} -5 -0.5\n  box 1 1 1\n  rigid ball damp=2 spin=2\n`;
const codes = (fn: () => unknown): string[] => {
  try { fn(); } catch (e) { if (e instanceof KilnFail) return e.diags.map((d) => d.code); throw e; }
  return [];
};

test('rigid mesh: a ball dropped into a bowl of triangles rolls to its bottom and settles there', { skip }, async () => {
  // Dropped off the middle, it lands on the inside of the slope, rolls through and back, and comes to rest at the bottom:
  // its centre 2 - 0.5 below the sphere's centre (0, -2, 0), so its corner at (-0.5, -1, -0.5). The facets lie up to
  // 0.01 inside the sphere (a chord of 11.25 degrees at radius 2), which lifts it by about 0.003.
  const w = await load(`world gravity=0,30 physics=rapier\n${BOWL}${BALL(0.7)}`);
  let lowest = -Infinity;
  for (let t = 0; t < 600; t++) { step(w); lowest = Math.max(lowest, at(w, 'ball', 'pos', 'y')); }
  assert.ok(Math.abs(at(w, 'ball', 'pos', 'y') + 1) < 0.005, `rests at y=${at(w, 'ball', 'pos', 'y')}`);
  for (const f of ['x', 'z']) assert.ok(Math.abs(at(w, 'ball', 'pos', f) + 0.5) < 0.01, `rests at ${f}=${at(w, 'ball', 'pos', f)}`);
  // It never went below the bottom, and the bowl itself stands still, with nothing of a moving body added to it.
  assert.ok(lowest < -0.99, `went down to ${lowest}`);
  assert.deepEqual(['x', 'y', 'z'].map((f) => at(w, 'bowl', 'pos', f)), [-2, -2, -2]);
  assert.ok(!w.has(w.ids.get('bowl')!, 'vel') && !w.has(w.ids.get('bowl')!, 'quat'));
  freeLink(w);
  // As a box (no mesh), the same ball stops on the bowl's top, its rim: 2 units higher.
  const flat = await load(`world gravity=0,30 physics=rapier\n${BOWL.replace('rigid mesh\n', 'solid\n')}${BALL(0.7)}`);
  for (let t = 0; t < 120; t++) step(flat);
  assert.ok(Math.abs(at(flat, 'ball', 'pos', 'y') + 3) < 0.01, `on the box at y=${at(flat, 'ball', 'pos', 'y')}`);
  freeLink(flat);
});

/** The corners of the tetrahedron model as they stand now (body `name`, box 2x2x2). */
function corners(w: World, name: string): number[][] {
  const c = ['x', 'y', 'z'].map((f) => at(w, name, 'pos', f) + 1);
  const [x, y, z, q] = ['x', 'y', 'z', 'w'].map((f) => at(w, name, 'quat', f));
  const n = Math.sqrt(x * x + y * y + z * z + q * q), [qx, qy, qz, qw] = [x / n, y / n, z / n, q / n];
  return TETRA_CORNERS.map((u) => {
    const v = u.map((k) => (k - 0.5) * 2);
    // v + 2w(r x v) + 2 r x (r x v), r the quaternion's vector part.
    const t = [2 * (qy * v[2] - qz * v[1]), 2 * (qz * v[0] - qx * v[2]), 2 * (qx * v[1] - qy * v[0])];
    return [v[0] + qw * t[0] + (qy * t[2] - qz * t[1]) + c[0], v[1] + qw * t[1] + (qz * t[0] - qx * t[2]) + c[1], v[2] + qw * t[2] + (qx * t[1] - qy * t[0]) + c[2]];
  });
}

test('rigid hull: a body shaped as the hull of its model, dropped upside down on its tip, tips over and rests on a face', { skip }, async () => {
  // Turned half round x, it falls on its tip; the floor's top is y=0.
  const w = await load(`world gravity=0,30 physics=rapier\n${FLOOR}entity t\n  pos -1 -4 -1\n  box 2 2 2\n  rigid hull\n  quat 1 0 0 0\n  sprite mesh=tetra.obj\n`);
  for (let t = 0; t < 300; t++) step(w);
  const ys = corners(w, 't').map((p) => p[1]).sort((a, b) => b - a);
  // Three corners on the floor (a face down), the fourth well above it: no corner in the floor, none of a box's.
  for (const y of ys.slice(0, 3)) assert.ok(Math.abs(y) < 0.02, `corners at ${ys}`);
  assert.ok(ys[3] < -0.8, `corners at ${ys}`);
  assert.deepEqual(['x', 'y', 'z'].map((f) => at(w, 't', 'vel', f)), [0, 0, 0]);
  freeLink(w);
  // As a box, the same body lands flat on what is then its top face, its apex corner on the floor and the other three 2 above.
  const box = await load(`world gravity=0,30 physics=rapier\n${FLOOR}entity t\n  pos -1 -4 -1\n  box 2 2 2\n  rigid\n  quat 1 0 0 0\n  sprite mesh=tetra.obj\n`);
  for (let t = 0; t < 300; t++) step(box);
  const flat = corners(box, 't').map((p) => p[1]).sort((a, b) => b - a);
  assert.ok(Math.abs(flat[0]) < 0.02 && Math.abs(flat[1] + 2) < 0.02, `corners at ${flat}`);
  freeLink(box);
});

test('rigid hull: a glTF model gives its hull too, and rests with its lowest corner on the floor', { skip }, async () => {
  const scene = `world gravity=0,30 physics=rapier\n${FLOOR}entity rock\n  pos -1 -4 -1\n  box 2 1.5 2\n  rigid hull\n  sprite mesh=rock.glb\n`;
  assert.deepEqual(shapeModels(scene), ['rock.glb']);
  await loadBackend('rapier', root('examples/rocks.kiln'), scene);
  const model = MODELS.get('rock.glb')!;
  assert.ok(model.pts.length > 30 && model.tris.length > 30, `${model.pts.length / 3} corners`);
  for (const x of model.pts) assert.ok(x >= 0 && x <= 1);
  const w = parseScene(scene).world;
  for (let t = 0; t < 300; t++) step(w);
  // Its corners where it rests, in the scene: the lowest on the floor's top (y=0).
  const c = ['x', 'y', 'z'].map((f) => at(w, 'rock', 'pos', f));
  const [qx, qy, qz, qw] = ['x', 'y', 'z', 'w'].map((f) => at(w, 'rock', 'quat', f)), size = [2, 1.5, 2];
  let low = -Infinity;
  for (let i = 0; i < model.pts.length; i += 3) {
    const v = [0, 1, 2].map((k) => (model.pts[i + k] - 0.5) * size[k]);
    const t = [2 * (qy * v[2] - qz * v[1]), 2 * (qz * v[0] - qx * v[2]), 2 * (qx * v[1] - qy * v[0])];
    low = Math.max(low, v[1] + qw * t[1] + (qz * t[0] - qx * t[2]) + c[1] + size[1] / 2);
  }
  assert.ok(Math.abs(low) < 0.03, `the lowest corner is at y=${low}`);
  assert.deepEqual(['x', 'y', 'z'].map((f) => at(w, 'rock', 'vel', f)), [0, 0, 0]);
  freeLink(w);
});

// A chain of two links (0.5 x 1 x 0.5, density 1: mass 0.25 each) under a point in the world, and a weight
// (1 x 1 x 1) on its end. The top joint holds the whole chain: (0.25 + 0.25 + density) x 30.
const chain = (density: number, top: string, rest = ''): string => `world gravity=0,30 physics=rapier
entity l1\n  pos -0.25 0 -0.25\n  box 0.5 1 0.5\n  rigid\n  joint ball world 0 -0.5 0 ${top}
entity l2\n  pos -0.25 1 -0.25\n  box 0.5 1 0.5\n  rigid\n  joint ball l1 0 -0.5 0${rest}
entity weight\n  pos -0.5 2 -0.5\n  box 1 1 1\n  rigid density=${density}\n  joint ball l2 0 -0.5 0${rest}
`;
const snaps = (w: World): string[] => w.events.filter((e) => e.name === 'snap').map((e) => `${e.tick} ${e.a} ${e.b}`);

test('joint break: a chain holds a light weight, a heavy one breaks it once, and the event says which', { skip }, async () => {
  // Light: 45 on the top joint, held, also through the jolt of taking it at the start (up to about 58).
  const light = await load(chain(1, 'break=70'));
  for (let t = 0; t < 300; t++) step(light);
  assert.deepEqual(snaps(light), []);
  assert.ok(Math.abs(at(light, 'weight', 'pos', 'y') - 2) < 0.02, `the weight hangs at ${at(light, 'weight', 'pos', 'y')}`);
  freeLink(light);
  // Heavy: 105. The top joint lets go on the first tick it bears that, once; the rest falls together.
  const heavy = await load(chain(3, 'break=70'));
  for (let t = 0; t < 120; t++) step(heavy);
  assert.deepEqual(snaps(heavy), ['1 l1 world']);
  assert.ok(!heavy.has(heavy.ids.get('l1')!, 'joint') && heavy.has(heavy.ids.get('l2')!, 'joint'));
  assert.ok(at(heavy, 'weight', 'pos', 'y') > 30, `fell only to ${at(heavy, 'weight', 'pos', 'y')}`);
  assert.ok(Math.abs(at(heavy, 'weight', 'pos', 'y') - at(heavy, 'l2', 'pos', 'y') - 1) < 0.05, 'the rest of the chain came apart');
  freeLink(heavy);
});

test('joint break: what a joint holds is worked out to the hand-worked weight it carries', { skip }, async () => {
  // Hanging still, the top joint holds 1.5 x 30 = 45. Set just above, it holds; just below, it breaks on the next tick.
  const w = await load(chain(1, ''));
  for (let t = 0; t < 120; t++) step(w);
  const j = w.get(w.ids.get('l1')!, 'joint')!;
  j.break = Math.round(45.5 * ONE);
  for (let t = 0; t < 120; t++) step(w);
  assert.deepEqual(snaps(w), []);
  j.break = Math.round(44.5 * ONE);
  step(w);
  assert.deepEqual(snaps(w), [`${w.tick - 1} l1 world`]);
  freeLink(w);
  // The lowest joint holds the weight alone, 30, and is weighed from the free end: 29.5 breaks it, 30.5 does not.
  for (const [most, broke] of [[30.5, 0], [29.5, 1]]) {
    const x = await load(chain(1, ''));
    for (let t = 0; t < 120; t++) step(x);
    x.get(x.ids.get('weight')!, 'joint')!.break = Math.round(most * ONE);
    for (let t = 0; t < 10; t++) step(x);
    assert.equal(snaps(x).length, broke, `break=${most}`);
    freeLink(x);
  }
  // A body that rests on the floor is held up by it: its slack rope holds nothing and does not break.
  const rest = await load(`world gravity=0,30 physics=rapier\n${FLOOR}entity crate\n  pos -0.5 -1 -0.5\n  box 1 1 1\n  rigid density=2\n  joint rope world 0 -3 0 length=5 break=1\n`);
  for (let t = 0; t < 120; t++) step(rest);
  assert.deepEqual(rest.events, []);
  freeLink(rest);
});

// A plank (mass 2) hangs from a rope that breaks above 100; a heavy rock falls on it and snaps it. Beside them a
// marble falls into a bowl and a tetrahedron tips over on the floor; a bell goes when the rope snaps.
const BRIDGE = readFileSync(fixture('bridge.kiln'), 'utf8');
// The scene above after 300 ticks. CI compares it on three OSes: models read, hulls and triangle meshes
// made and the joint broken the same way everywhere.
const PINNED = '7028798f';

test('rigid hull, mesh and break: the same scene gives the same state on every OS, and a saved state continues exactly', { skip }, async () => {
  const w = await load(BRIDGE);
  for (let t = 0; t < 30; t++) step(w);
  assert.deepEqual(snaps(w), [], 'broke before the rock came');
  const copy = cloneWorld(w), saved = saveLink(w);
  restoreLink(copy, saved);
  for (let t = 30; t < 300; t++) { step(w); step(copy); }
  assert.equal(snaps(w).length, 1, `${snaps(w)}`);
  assert.deepEqual(snaps(copy), snaps(w));
  assert.ok(!w.ids.has('bell'), 'the when did not hear the snap');
  assert.equal(hash(copy), hash(w));
  assert.equal(hash(w), PINNED);
  // Run as a file through the command line, as an agent runs it: the models are read beside it.
  writeFileSync(join(dir, 'bridge.kiln'), BRIDGE);
  const r = await command('run', { file: join(dir, 'bridge.kiln'), ticks: 300 });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, new RegExp(`hash=${PINNED}`));
  for (const x of [w, copy]) freeLink(x);
});

test('rigid hull, mesh and break: mistakes are errors', { skip }, async () => {
  const one = 'world physics=rapier\nentity a\n  pos 0 0 0\n  box 1 1 1\n';
  assert.deepEqual(codes(() => parseScene(`${one}  rigid hull\n`)), ['K105']);
  assert.deepEqual(codes(() => parseScene(`${one}  rigid mesh\n  sprite color=red\n`)), ['K105']);
  assert.deepEqual(codes(() => parseScene(`${one}  rigid\n  joint rope world break=-1\n`)), ['K104']);
  assert.deepEqual(codes(() => parseScene(`${one}  rigid\n  joint rope world event=a:b\n`)), ['K104']);
  // A model that is not there is said when it is loaded; one that was never loaded, when the body is made.
  const missing = `${one}  rigid hull\n  sprite mesh=nowhere.obj\n`;
  await assert.rejects(loadBackend('rapier', join(dir, 'scene.kiln'), missing), (e: unknown) => e instanceof KilnFail && /model 'nowhere.obj'/.test(e.message));
  const unread = `${one}  rigid hull\n  sprite mesh=unread.obj\n`;
  assert.throws(() => run(unread, { ticks: 1 }), /K130 .*its model 'unread.obj' is not loaded/);
  // check reads the models too, and knows that a joint that may break emits its event (the bell's `when` hears it).
  const lint = await command('check', { file: fixture('bridge.kiln') });
  assert.equal(lint.code, 0, lint.text);
  assert.doesNotMatch(lint.text, /K335|K130/);
});

// Until 2026-12-23 every edge between two triangles of a flat floor was met as a corner: a ball at speed 3 was off its way over one solid by up to
// 0.4 of its speed. And on Box3D a sheet stopped what came at the front of its triangles alone: a ball fell through a bowl modelled the other way about.
for (const phys of ['box3d', 'rapier']) {
  const away = phys === 'rapier' ? skip : false;
  const put = async (scene: string): Promise<World> => { const file = join(dir, `${phys}.kiln`); writeFileSync(file, scene); await loadBackend(phys, file, scene); return parseScene(scene, file).world; };
  test(`${phys}: what goes over a floor of triangles goes as over one solid, with its corners shared or not, and with a back to each face`, { skip: away }, async () => {
    const n = 20, corner = (i: number, j: number): string => `v ${i / n} 1 ${j / n}\n`;
    let v = '', f = '', apart = '', k = 0;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) v += corner(i, j);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (const three of [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]]) {
      f += `f ${three.map(([a, b]) => a! * (n + 1) + b! + 1).join(' ')}\n`;
      apart += three.map(([a, b]) => corner(a!, b!)).join('') + `f ${k + 1} ${k + 2} ${k + 3}\n`; k += 3;
    }
    // (A corner at the bottom, so that the model's box is as high as the floor's.)
    writeFileSync(join(dir, 'shared.obj'), `${v}v 0 0 0\nv 0 0 0.001\nv 0.001 0 0\n${f}f ${(n + 1) ** 2 + 1} ${(n + 1) ** 2 + 3} ${(n + 1) ** 2 + 2}\n`);
    writeFileSync(join(dir, 'apart.obj'), `${apart}v 0 0 0\nv 0 0 0.001\nv 0.001 0 0\nf ${k + 1} ${k + 3} ${k + 2}\n`);
    writeFileSync(join(dir, 'both.obj'), `${readFileSync(join(dir, 'shared.obj'), 'utf8')}${f.replace(/^f (\S+) (\S+) (\S+)$/gm, 'f $3 $2 $1')}`);
    const speeds = async (ground: string, shape: string): Promise<number[]> => {
      const w = await put(`world gravity=0,30 physics=${phys}\nentity g\n  pos -20 0 -20\n  box 40 2 40\n${ground}entity b\n  pos -15 -0.9 -6\n  box 0.9 0.9 0.9\n  vel 2.9 0 0.9\n  rigid ${shape}\n`), o: number[] = [];
      for (let t = 0; t < 150; t++) { step(w); o.push(Math.hypot(at(w, 'b', 'vel', 'x'), at(w, 'b', 'vel', 'y'), at(w, 'b', 'vel', 'z'))); }
      freeLink(w); return o;
    };
    for (const shape of ['ball', 'box friction=0.05']) {
      const solid = await speeds('  solid\n', shape);
      for (const m of ['shared', 'apart', 'both']) {
        const off = Math.max(...(await speeds(`  rigid mesh\n  sprite mesh=${m}.obj\n`, shape)).map((s, i) => Math.abs(s - solid[i]!))) / 3;
        assert.ok(off < 0.03, `${shape} over ${m}: ${off.toFixed(3)} of its speed off`);
      }
    }
  });
  test(`${phys}: a bowl of one sheet holds a ball whichever way its triangles go round`, { skip: away }, async () => {
    const bowl = readFileSync(fixture('bowl.obj'), 'utf8');
    writeFileSync(join(dir, 'inside.obj'), bowl.replace(/^f (\S+) (\S+) (\S+)$/gm, 'f $3 $2 $1'));
    assert.notEqual(readFileSync(join(dir, 'inside.obj'), 'utf8'), bowl);
    for (const m of ['bowl', 'inside']) {
      const w = await put(`world gravity=0,30 physics=${phys}\n${BOWL.replace('bowl.obj', `${m}.obj`)}${BALL(0.7)}`);
      for (let t = 0; t < 600; t++) step(w);
      assert.ok(Math.abs(at(w, 'ball', 'pos', 'y') + 1) < 0.02 && Math.abs(at(w, 'ball', 'pos', 'x') + 0.5) < 0.02, `${m}: at ${at(w, 'ball', 'pos', 'x')} ${at(w, 'ball', 'pos', 'y')}`);
      freeLink(w);
    }
  });
  // Drawn, a face is seen from both sides, so that a model saved inside out looks like any other.
  test(`${phys}: a solid block of triangles holds a ball on it whichever way they go round`, { skip: away }, async () => {
    const block = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nf 1 3 2\nf 1 4 3\nf 5 6 7\nf 5 7 8\nf 1 2 6\nf 1 6 5\nf 4 7 3\nf 4 8 7\nf 1 5 8\nf 1 8 4\nf 2 3 7\nf 2 7 6\n';
    writeFileSync(join(dir, 'out.obj'), block);
    writeFileSync(join(dir, 'in.obj'), block.replace(/^f (\S+) (\S+) (\S+)$/gm, 'f $3 $2 $1'));
    for (const m of ['out', 'in']) {
      const w = await put(`world gravity=0,30 physics=${phys}\nentity g\n  pos 30 0 30\n  box 4 4 4\n  rigid mesh\n  sprite mesh=${m}.obj\nentity ball\n  pos 31 -3 31.2\n  box 1 1 1\n  rigid ball damp=0.9 spin=0.9\n`);
      for (let t = 0; t < 200; t++) step(w);
      assert.ok(Math.abs(at(w, 'ball', 'pos', 'y') + 1) < 0.02, `${m}: at y=${at(w, 'ball', 'pos', 'y')}`);
      freeLink(w);
    }
  });
}
