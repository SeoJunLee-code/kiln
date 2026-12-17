// The part `gltfx` (src/build.ts): the glTF extensions EXT_texture_webp, KHR_mesh_quantization,
// KHR_materials_emissive_strength, KHR_materials_unlit, KHR_texture_transform and KHR_lights_punctual. Each one's effect
// on the test game's model (tests/parts/gltfx, written by make.ts) against values worked by hand; that a model which uses
// one brings the part and others do not; that a build without it carries none of it, and reads such a model as before.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, modelParts } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { buildModel, loadGltf } from '../web/gltf.ts';
import { aimAt } from '../web/mesh.ts';
import type { Model } from '../web/gltf.ts';
import { gltfx } from './parts/gltfx/make.ts';

const here = (name: string): string => fileURLToPath(new URL(`parts/gltfx/${name}`, import.meta.url));
const none = async (): Promise<Uint8Array> => { throw new Error('no files here'); };
const near = (got: number[] | Float64Array, want: number[], what: string): void => {
  assert.equal(got.length, want.length, what);
  got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-9, `${what}: [${[...got]}] against [${want}]`));
};
const lit = (): Promise<Model> => loadGltf(new Uint8Array(readFileSync(here('lit.gltf'))), none);

test('gltfx: the test model is what make.ts writes', () => {
  assert.equal(readFileSync(here('lit.gltf'), 'utf8'), gltfx());
});

test('gltfx: each extension read against hand-worked values', async () => {
  const m = await lit();
  // Nothing is said lost: only that the directional light is a lamp.
  assert.deepEqual(m.warnings, ['a directional light is drawn as a lamp at its node that reaches twice across the model']);
  // KHR_mesh_quantization: 16-bit positions scaled by their node (0.01), byte normals and uv as fractions.
  const floor = m.rig.pieces[0];
  assert.deepEqual([...floor.position], [-100, 0, -100, 100, 0, -100, -100, 0, 100, 100, 0, 100]);
  near(floor.normal, [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 'normals');
  near(m.size, [2, 2, 2], 'size');
  // In the unit cube, y down: (-1, 0, -1) at (0, 1, 0), the normal up the model is (0, -1, 0) as drawn.
  near([...m.parts[0].data.subarray(0, 6)], [0, 1, 0, 0, -1, 0], 'first corner');
  // KHR_texture_transform, offset (0.25, 0.5), a quarter turn, scale (2, 3): u' = 3v + 0.25, v' = 0.5 - 2u.
  near(floor.uv, [0.25, 0.5, 0.25, -1.5, 3.25, 0.5, 3.25, -1.5], 'uv');
  // EXT_texture_webp: the texture's WebP image, not its PNG.
  assert.deepEqual([m.textures[0].image, m.images[0].mime, m.images[1].mime], [0, 'image/webp', 'image/png']);
  // KHR_materials_emissive_strength 4 on (1, 0.5, 0.25); KHR_materials_unlit on the wall's material only.
  assert.deepEqual(m.materials.map((x) => [x.emissive, x.unlit]), [[[0, 0, 0], false], [[4, 2, 1], true]]);
  // KHR_lights_punctual, in the unit cube (box x -1..1, y 0..2, z -1..1; y down), reach as a share of the side 2:
  //   bulb: the arm at y = 1 turned a quarter about y takes (1, 0, 0) to (0, 1, -1); 9 cd, no range: reach (8/3) 3 = 8, power 1
  //   spot: (1, 2, 1), 2 cd, range 4: power 64 * 2 / (9 * 16) = 8/9
  //   sun:  (-1, 0, -1), 0.5 lux: power 0.5, reach twice the side, 4
  const lights = m.lights!;
  assert.equal(lights.length, 3);
  near(lights.map((l) => l.p).flat(), [0.5, 0.5, 0, 1, 0, 1, 0, 1, 0], 'places');
  near(lights.map((l) => l.color).flat(), [1, 0.2, 0.1, 0.2 * 8 / 9, 8 / 9, 0.3 * 8 / 9, 0.5, 0.5, 0.5], 'colours');
  near(lights.map((l) => l.range), [4, 2, 2], 'reach');
  // The spot (the part `spot`): its node turned -45 degrees about x takes -z to (0, -1, -1) / sqrt 2; in the cube (side 2,
  // y down) (0, 1, -1) / (2 sqrt 2). Outer angle 0.5 rad: 1 rad across, 180 / pi degrees; inner 0.2: soft 1 - 0.2 / 0.5.
  near(lights[1].d!, [0, Math.SQRT1_2 / 2, -Math.SQRT1_2 / 2], 'way');
  near([lights[1].cone!, lights[1].soft!], [180 / Math.PI, 0.6], 'cone');
  assert.deepEqual([lights[0].d, lights[2].d], [undefined, undefined]);
  // As the GPU reads it (y up), from a box that stretches it alike: k = 1 / (cos 0.2 - cos 0.5), the cone's edge cos 0.5.
  const k = 1 / (Math.cos(0.2) - Math.cos(0.5));
  near(aimAt([0, Math.SQRT1_2, -Math.SQRT1_2], lights[1].cone!, lights[1].soft!), [0, -Math.SQRT1_2 * k, -Math.SQRT1_2 * k, Math.cos(0.5) * k], 'aim');
});

test('gltfx: required extensions load; a WebP-only texture; textures with different transforms are said', () => {
  const tri = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0]).buffer);
  const json = (more: object): any => ({
    asset: { version: '2.0' }, extensionsUsed: ['EXT_texture_webp', 'KHR_texture_transform'], extensionsRequired: ['EXT_texture_webp', 'KHR_texture_transform'],
    buffers: [{ byteLength: 64 }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 24 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }], nodes: [{ mesh: 0 }],
    textures: [{ extensions: { EXT_texture_webp: { source: 0 } } }], images: [{ mimeType: 'image/webp' }], ...more,
  });
  const image = [{ mime: 'image/webp', bytes: new Uint8Array(4) }];
  const one = buildModel(json({ materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { offset: [1, 2] } } } } }] }), [tri], image);
  assert.deepEqual([one.warnings, one.materials[0].colorTex, one.textures[0].image], [[], 0, 0]);
  near(one.rig.pieces[0].uv, [1, 2, 2, 2, 1, 3], 'offset uv');
  // The base colour texture's transform is used; the emissive texture without one reads the same uv.
  const two = buildModel(json({ materials: [{ emissiveTexture: { index: 0 }, pbrMetallicRoughness: { baseColorTexture: { index: 0, extensions: { KHR_texture_transform: { scale: [2, 2] } } } } }] }), [tri], image);
  assert.deepEqual(two.warnings, ['textures of one material have different KHR_texture_transform: the first is used for all']);
  near(two.rig.pieces[0].uv, [0, 0, 2, 0, 0, 2], 'scaled uv');
  // Without the base colour's, the first other texture's.
  const three = buildModel(json({ materials: [{ emissiveTexture: { index: 0, extensions: { KHR_texture_transform: { rotation: Math.PI } } } }] }), [tri], image);
  near(three.rig.pieces[0].uv, [0, 0, -1, 0, 0, -1], 'turned uv');
});

test('gltfx: a model that uses one brings the part, and a game without it carries none of it', async () => {
  const only = (e: string): Uint8Array => new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: [e] }));
  assert.deepEqual(modelParts(readFileSync(here('lit.gltf'))), ['gltf', 'gltfx', 'spot']);
  for (const e of ['EXT_texture_webp', 'KHR_mesh_quantization', 'KHR_materials_emissive_strength', 'KHR_materials_unlit', 'KHR_texture_transform', 'KHR_lights_punctual']) assert.deepEqual(modelParts(only(e)), ['gltf', 'gltfx'], e);
  assert.deepEqual(modelParts(only('KHR_materials_clearcoat')), ['gltf']);

  const out = mkdtempSync(join(tmpdir(), 'kiln-gltfx-')), b = build(here('gltfx.kiln'), out);
  assert.deepEqual(b.parts, ['3d', 'gltf', 'gltfx', 'spot']);
  // The same game with a model that names no extension: the reader, the renderer and the 3D view without the part.
  const dir = mkdtempSync(join(tmpdir(), 'kiln-gltfx-plain-')), plain = JSON.parse(readFileSync(here('lit.gltf'), 'utf8'));
  delete plain.extensionsUsed;
  delete plain.extensionsRequired;
  writeFileSync(join(dir, 'lit.gltf'), JSON.stringify(plain));
  writeFileSync(join(dir, 'gltfx.kiln'), readFileSync(here('gltfx.kiln')));
  const bare = mkdtempSync(join(tmpdir(), 'kiln-gltfx-out-')), c = build(join(dir, 'gltfx.kiln'), bare);
  assert.deepEqual(c.parts, ['3d', 'gltf']);
  const has = (o: string, f: string, s: string): boolean => readFileSync(join(o, `engine/web/${f}`), 'utf8').includes(s);
  const marks: [string, string][] = [['gltf.js', 'GLTFX'], ['gltf.js', 'KHR_lights_punctual'], ['gltf.js', 'KHR_texture_transform'], ['gltf.js', 'EXT_texture_webp'], ['gltf.js', 'emissiveStrength'], ['gpu.js', 'kind.y'], ['gpu.js', 'unlit'], ['view3.js', 'glows']];
  assert.deepEqual(marks.map(([f, s]) => has(out, f, s)), marks.map(() => true));
  assert.deepEqual(marks.map(([f, s]) => has(bare, f, s)), marks.map(() => false));
  // With its lights all round (no spot), the part without the spot's cone, which is marked inside it.
  const pointy = mkdtempSync(join(tmpdir(), 'kiln-gltfx-point-')), points = JSON.parse(readFileSync(here('lit.gltf'), 'utf8'));
  points.extensions.KHR_lights_punctual.lights[1].type = 'point';
  writeFileSync(join(pointy, 'lit.gltf'), JSON.stringify(points));
  writeFileSync(join(pointy, 'gltfx.kiln'), readFileSync(here('gltfx.kiln')));
  const round = mkdtempSync(join(tmpdir(), 'kiln-gltfx-out-')), d = build(join(pointy, 'gltfx.kiln'), round);
  assert.deepEqual(d.parts, ['3d', 'gltf', 'gltfx']);
  assert.deepEqual([has(out, 'gltf.js', 'outerConeAngle'), has(out, 'view3.js', 'aimAt'), has(round, 'gltf.js', 'outerConeAngle'), has(round, 'view3.js', 'aimAt'), has(round, 'view3.js', 'glows')], [true, true, false, false, true]);
  assert.ok(c.engineBytes < d.engineBytes && d.engineBytes < b.engineBytes, `${c.engineBytes}, ${d.engineBytes}, ${b.engineBytes}`);
  for (const o of [out, bare, round]) for (const f of ['gltf.js', 'gpu.js', 'view3.js']) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(o, `engine/web/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
  assert.ok(c.engineBytes < b.engineBytes, `${c.engineBytes} against ${b.engineBytes}`);

  // A built reader without the part reads such a model as a reader without these extensions would, and says so.
  const reader = await import(pathToFileURL(join(bare, 'engine/web/gltf.js')).href);
  const m: Model = await reader.loadGltf(new Uint8Array(readFileSync(here('lit.gltf'))), none);
  assert.deepEqual([m.lights, m.materials[1].emissive, m.materials[1].unlit, m.textures[0].image], [undefined, [1, 0.5, 0.25], undefined, 1]);
  assert.ok(m.warnings.includes('requires extension KHR_mesh_quantization, which is not supported: the model may be wrong or empty'), String(m.warnings));
  assert.ok(m.warnings.includes('uses extension KHR_lights_punctual, which is ignored'), String(m.warnings));
});

test('gltfx: check no longer reports these extensions as lost', async () => {
  const said = (await command('check', { file: here('gltfx.kiln') })).text.split('\n').filter((l) => /K315/.test(l));
  assert.deepEqual(said.map((l) => l.replace(/^W K315 \S+ /, '')), [
    "mesh 'lit.gltf': a directional light is drawn as a lamp at its node that reaches twice across the model",
  ]);
});
