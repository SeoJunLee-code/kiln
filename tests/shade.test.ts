// Lamps' shadows (`light shadow=1`, the part `shade`, web/shade.ts): the scene says them and writes
// them back; which lamps cast, at most CASTERS, nearest what the camera looks at; their matrices (a
// spot's one, the six faces of a cube) against points worked by hand; the face the shader picks is
// the face whose matrix holds the point; the shadow shader of a layer; and a game without the part
// carries none of it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { build, usedParts } from '../src/build.ts';
import { aimOf } from '../web/mesh.ts';
import type { Lamp } from '../web/mesh.ts';
import { CASTERS, LAYERS, casters, lampDepth, views, WIDEST } from '../web/shade.ts';

// A point through a column-major 4x4 matrix, divided by w: x and y across the map (-1..1), depth (0..1).
const project = (m: Float32Array, p: number[]): number[] => {
  const c = [0, 1, 2, 3].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  return [c[0] / c[3], c[1] / c[3], c[2] / c[3], c[3]];
};
const close = (a: number, b: number, what: string, eps = 1e-4): void => assert.ok(Math.abs(a - b) < eps, `${what}: ${a} is not ${b}`);

test('shade: a light says it casts, and is written back so', () => {
  const s = parseScene('entity lamp\n  pos 0 -4 0\n  light white shadow=1\n');
  assert.equal(s.world.get(s.world.ids.get('lamp')!, 'light')!.shadow, 1);
  const text = serialize(s.world);
  assert.match(text, /^ {2}light white 6 1 0 0\.2 1$/m);
  assert.equal(serialize(parseScene(text).world), text);
  // As written back the line still brings the part (by its sixth value), and `spot` (by its fourth).
  assert.deepEqual(usedParts('a.kiln', text), ['spot', 'shade']);
});

test('shade: the lamps that cast are those that ask, the nearest what the camera looks at first, at most four', () => {
  const lamp = (x: number, cast: number): Lamp => ({ p: [x, -1, 0], color: [1, 1, 1], range: 5, cast });
  const lamps = [lamp(9, 1), lamp(-3, 1), lamp(1, 0), lamp(3, 1), lamp(-6, 1), lamp(6, 1), lamp(-3, 1)];
  assert.equal(CASTERS, 4);
  // From x = 0: 3 and -3 (twice) are nearest, in the order given among equals (-3 at 1, 3 at 3, -3 at 6); then -6 or 6, the first given.
  assert.deepEqual(casters(lamps, [0, -1, 0]).map((l) => lamps.indexOf(l)), [1, 3, 6, 4]);
  // From x = 8: 9, 6, 3, -3.
  assert.deepEqual(casters(lamps, [8, -1, 0]).map((l) => lamps.indexOf(l)), [0, 5, 3, 1]);
  assert.deepEqual(casters(lamps.slice(2, 3), [0, 0, 0]), [], 'one that does not ask never casts');
});

test('shade: a lamp that shines all round has six faces, each 90 degrees from just past its box to its reach', () => {
  // At (1, -2, 3) in the simulation, (1, 2, 3) in the GPU's axes; its box 0.2 across (half diagonal 0.17321), reach 5.
  const l: Lamp = { p: [1, -2, 3], color: [1, 1, 1], range: 5, r: Math.hypot(0.2, 0.2, 0.2) / 2 };
  const m = views(l), c = [1, 2, 3], n = 0.17321 * 1.01;
  assert.equal(m.length, 6);
  [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach((d, face) => {
    // 2 out along the face's axis: the middle of the map, at depth (2 - n) f / (2 (f - n)) = 0.98448.
    const p = project(m[face], c.map((v, i) => v + d[i] * 2));
    close(p[0], 0, `face ${face} x`); close(p[1], 0, `face ${face} y`); close(p[2], ((2 - n) * 5) / (2 * (5 - n)), `face ${face} depth`);
    // At its near plane depth 0, at its reach 1; 45 degrees out, the map's edge.
    close(project(m[face], c.map((v, i) => v + d[i] * n))[2], 0, `face ${face} near`);
    close(project(m[face], c.map((v, i) => v + d[i] * 5))[2], 1, `face ${face} far`);
    const side = d[0] ? [0, 1, 0] : [1, 0, 0], q = project(m[face], c.map((v, i) => v + d[i] + side[i]));
    close(Math.max(Math.abs(q[0]), Math.abs(q[1])), 1, `face ${face} edge`);
    // The other way along its axis is behind it.
    assert.ok(project(m[face], c.map((v, i) => v - d[i]))[3] < 0, `face ${face}: what is behind the lamp`);
  });
  // Without a box, the maps start 0.05 out.
  close(project(views({ ...l, r: 0 })[0], [1.05, 2, 3])[2], 0, 'near plane without a box');
});

test('shade: a spot has one map, as wide as its cone and along its way; a spot wider than 120 degrees six', () => {
  // Unturned, it shines down: -y in the GPU's axes. 60 across: a point 30 degrees off its way is at the map's edge.
  const l: Lamp = { p: [0, -4, 0], color: [1, 1, 1], range: 8, a: aimOf([0, 0, 0, 1], 60, 0.2), r: 0 };
  const [m, ...rest] = views(l);
  assert.equal(rest.length, 0);
  const mid = project(m, [0, 1, 0]);
  close(mid[0], 0, 'x'); close(mid[1], 0, 'y'); close(mid[2], ((3 - 0.05) * 8) / (3 * (8 - 0.05)), 'depth 3 below');
  const t = Math.tan(Math.PI / 6), edge = project(m, [3 * t, 1, 0]);
  close(Math.max(Math.abs(edge[0]), Math.abs(edge[1])), 1, 'the cone\'s edge');
  // Tipped a quarter turn about x (down to +z): what is 3 along +z is the middle.
  const tipped = views({ ...l, a: aimOf([Math.SQRT1_2, 0, 0, Math.SQRT1_2], 60, 0.2) })[0], p = project(tipped, [0, 4, 3]);
  close(p[0], 0, 'tipped x'); close(p[1], 0, 'tipped y');
  assert.equal(WIDEST, 120);
  assert.equal(views({ ...l, a: aimOf([0, 0, 0, 1], 120, 0) }).length, 1);
  assert.equal(views({ ...l, a: aimOf([0, 0, 0, 1], 121, 0) }).length, 6);
});

// The shader's face pick (web/gpu.ts `shadowed`), here as the same sums: `to` is from the point to the lamp.
const face = (to: number[]): number => {
  const a = to.map(Math.abs);
  return a[0] > Math.max(a[1], a[2]) ? +(to[0] > 0) : a[1] > a[2] ? 2 + +(to[1] > 0) : 4 + +(to[2] > 0);
};

test('shade: the face the shader takes for a point is the one whose map holds it, and the frame packs where each lamp\'s layers are', () => {
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  assert.ok(gpu.includes('let n = i32(abs(k)) - 1 + select(0, select(select(4 + i32(to.z > 0.0), 2 + i32(to.y > 0.0), a.y > a.z), i32(to.x > 0.0), a.x > max(a.y, a.z)), k > 0.0);'), 'the shader picks the face as `face` here does');
  assert.ok(gpu.includes(`var<uniform> lampViews: array<mat4x4f, ${LAYERS}>;`) && gpu.includes(`size: ${LAYERS * 64}, usage: USAGE.UNIFORM`), 'the shader and its stand-in hold LAYERS matrices');
  const l: Lamp = { p: [0, -2, 0], color: [1, 1, 1], range: 6 }, m = views(l);
  let seed = 3;
  const rand = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let k = 0; k < 500; k++) {
    const d = [rand(), rand(), rand()], len = Math.hypot(...d), at = d.map((v, i) => [0, 2, 0][i] + (v / len) * 3);
    const p = project(m[face(d.map((v) => -v))], at);
    assert.ok(p[3] > 0 && Math.abs(p[0]) <= 1 + 1e-6 && Math.abs(p[1]) <= 1 + 1e-6 && p[2] >= 0 && p[2] <= 1, `a point ${d} out is outside its face's map: ${p}`);
  }
  // A lamp's k (color.w): six layers from n, n + 1; one, -(n + 1); none, 0 (web/shade.ts makeShade `frame`).
  assert.match(gpu, /\.\.\.l\.color, \/\*shade\*\/l\.k \|\|\/\*\/shade\*\/ 0/);
  assert.match(readFileSync(new URL('../web/shade.ts', import.meta.url), 'utf8'), /l\.k = \(m\.length > 1 \? 1 : -1\) \* \(used\.length \+ 1\);/);
});

test('shade: a layer\'s shadow shader is the renderer\'s with that layer\'s matrix, written and built', async () => {
  const { squeeze } = await import('../src/squeeze.ts');
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  for (const text of [gpu, squeeze(gpu)]) {
    const get = (name: string): string => new RegExp(`const ${name} ?= ?(?:/\\*shader\\*/ )?\`([^\`]*)\`;`).exec(text)![1];
    const depth = get('DEPTH').replace('${FRAME}', get('FRAME').replace('${MAX_LAMPS}', '32'));
    const out = lampDepth(depth);
    assert.match(out, new RegExp(`@group\\(0\\) @binding\\(0\\) var<uniform> views: array<mat4x4f, ${LAYERS}>;\\n@group\\(0\\) @binding\\(1\\) var<uniform> layer: u32;`));
    assert.match(out, /return views\[layer\] \* \(mat4x4f/);
    assert.doesNotMatch(out, /var<uniform> frame/);
    assert.throws(() => lampDepth(depth.replace('frame.light[0]', 'frame.light')), /no longer has/);
  }
});

test('shade: check says when more lamps cast than can', async () => {
  const lamps = [0, 1, 2, 3, 4].map((i) => `entity l${i}\n  pos ${i} -3 0\n  light white shadow=1\n`).join('');
  const text = (await command('check', { scene: `entity cam\n  pos 0 0 0\n  eye 0 -5 5\n${lamps}` })).text;
  assert.match(text, /^W K354 scene 5 lights have shadow=1, but only the 4 nearest what the eye looks at cast shadows in a frame/m);
  assert.match((await command('check', { scene: 'entity cam\n  pos 0 0 0\n  eye 0 -5 5\nentity l\n  pos 0 -3 0\n  light white shadow=2\n' })).text, /^W K354 scene light on 'l' has cone=0 soft=0\.2 shadow=2: .* shadow 0 or 1/m);
});

test('shade: the part comes with a light that names shadow=, and a game without it carries none of its code', () => {
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light red shadow=1\n'), ['shade']);
  assert.deepEqual(usedParts('a.ts', "export default (w) => { w.get(1, 'light').shadow = 1; };"), ['shade']);
  assert.deepEqual(usedParts('a.kiln', 'entity a\n  light red range=4\n'), []);
  const built = (dir: string, scene: string) => {
    const out = mkdtempSync(join(tmpdir(), 'kiln-shade-'));
    const b = build(join(dir, scene), out);
    const read = (f: string): string => readFileSync(join(out, 'engine', f), 'utf8');
    return { parts: b.parts, written: b.written, gpu: read('web/gpu.js'), view: read('web/view3.js'), cluster: b.written.includes('engine/web/cluster.js') ? read('web/cluster.js') : '', world: read('src/world.js') };
  };
  const game = mkdtempSync(join(tmpdir(), 'kiln-shade-game-'));
  cpSync(new URL('./parts/shade', import.meta.url), game, { recursive: true });
  const both = built(game, 'shade.kiln');
  assert.deepEqual(both.parts, ['3d', 'shade', 'spot']);
  assert.ok(both.written.includes('engine/web/shade.js') && both.gpu.includes('fn shadowed') && both.gpu.includes('lamp.aim.w') && both.view.includes("import('./shade.js')"));
  // Shadows without a spot: the cube's faces alone, no cone.
  const cube = mkdtempSync(join(tmpdir(), 'kiln-shade-cube-'));
  writeFileSync(join(cube, 'cube.kiln'), 'entity cam\n  pos 0 0 0\n  eye 0 -5 5\n  light orange range=6 shadow=1\n');
  const only = built(cube, 'cube.kiln');
  assert.deepEqual(only.parts, ['3d', 'shade']);
  assert.ok(only.gpu.includes('fn shadowed') && !/aim: vec4f|lamp\.aim/.test(only.gpu) && /f\('shadow'/.test(only.world) && !/f\('cone'/.test(only.world));
  // Neither: lamps as they were.
  const plain = mkdtempSync(join(tmpdir(), 'kiln-shade-plain-'));
  writeFileSync(join(plain, 'plain.kiln'), 'entity cam\n  pos 0 0 0\n  eye 0 -5 5\n  light orange range=6\nentity sky\n  sky lamps=40\n');
  const none = built(plain, 'plain.kiln');
  assert.deepEqual(none.parts, ['3d', 'cluster']);
  assert.ok(!none.written.includes('engine/web/shade.js'));
  for (const text of [none.gpu, none.view, none.cluster]) assert.ok(!/shadowed|lampMap|lampViews|shade\.js|makeShade|l\.k\b|cast\b/.test(text), 'a game without the part has some of it');
  assert.ok(!/f\('shadow'/.test(none.world));
});
