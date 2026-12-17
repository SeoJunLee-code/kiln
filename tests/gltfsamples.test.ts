// The glTF reader on files other tools wrote: eighteen of Khronos's sample models (CC0, listed
// with their sources in tests/gltf-samples/README.md). What each holds was read from the file
// itself; these tests say the reader gets the same, and says what it leaves out.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { GPU_SWITCHES, look, modelScene } from '../src/look.ts';
import { summarize } from '../src/png.ts';
import { serve } from '../src/serve.ts';
import { loadGltf, poseModel, splitGlb } from '../web/gltf.ts';
import type { Model } from '../web/gltf.ts';

const dir = fileURLToPath(new URL('./gltf-samples/', import.meta.url));
const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(dir, name)));
const load = (name: string): Promise<Model> => loadGltf(bytes(name), async (uri) => bytes(uri));
/** The file's own JSON, to count from it what the reader should give. */
const json = (name: string): any => (/\.glb$/.test(name) ? splitGlb(bytes(name)).json : JSON.parse(new TextDecoder().decode(bytes(name))));

const MORPH: string[] = [];
// triangles, textures, animation names, warnings.
const SAMPLES: Record<string, [number, number, string[], string[]]> = {
  'Triangle.gltf': [1, 0, [], []],
  'TriangleWithoutIndices.gltf': [1, 0, [], []],
  'SimpleMeshes.gltf': [2, 0, [], []],
  'SimpleMaterial.gltf': [1, 0, [], []],
  'SimpleTexture.gltf': [2, 1, [], []],
  'SimpleSkin.gltf': [8, 0, ['0'], []],
  'SimpleMorph.gltf': [1, 0, ['0'], MORPH],
  'AnimatedTriangle.gltf': [1, 0, ['0'], []],
  'MultipleScenes.gltf': [2, 0, [], []],
  // A camera in a model is not part of how it looks: the scene's eye decides the view.
  'Cameras.gltf': [2, 0, [], []],
  'MeshPrimitiveModes.gltf': [186, 0, [], []],
  'BoxVertexColors.glb': [12, 0, [], []],
  'InterpolationTest.glb': [110, 1, ['Step Scale', 'Linear Scale', 'CubicSpline Scale', 'Step Rotation', 'CubicSpline Rotation', 'Linear Rotation', 'Step Translation', 'CubicSpline Translation', 'Linear Translation'], []],
  'TextureCoordinateTest.glb': [10, 1, [], []],
  'TextureEncodingTest.glb': [3844, 8, [], []],
  'TextureLinearInterpolationTest.glb': [642, 2, [], []],
  'AnimatedMorphCube.glb': [12, 0, ['Square'], MORPH],
  'Unicode❤♻Test.glb': [2, 1, [], []],
};

test('gltf samples: every one loads, with its triangles, textures and animations, and says what it leaves out', async () => {
  assert.deepEqual(readdirSync(dir).filter((f) => /\.(gltf|glb)$/.test(f)).sort(), Object.keys(SAMPLES).sort());
  for (const [name, [tris, textures, clips, warnings]] of Object.entries(SAMPLES)) {
    const m = await load(name);
    assert.deepEqual([m.triangles, m.textures.length, m.clips.map((c) => c.name), m.warnings], [tris, textures, clips, warnings], name);
  }
});

test('gltf samples: the scene the file names is drawn, a mesh two nodes use is drawn twice, strips and fans are triangles', async () => {
  // scene 1 holds mesh 1, a square; scene 0 holds mesh 0, one triangle.
  const scenes = json('MultipleScenes.gltf');
  assert.equal(scenes.scene, 1);
  assert.deepEqual(scenes.meshes.map((x: any) => scenes.accessors[x.primitives[0].indices].count / 3), [1, 2]);
  assert.equal((await load('MultipleScenes.gltf')).triangles, 2);
  // Triangles counted from the file: a list gives n / 3, a strip or a fan n - 2; a point 8 (an
  // octahedron), and each segment 6 (a tube): n / 2 of them for LINES, n - 1 for a strip, n for a loop.
  const modes = json('MeshPrimitiveModes.gltf');
  let want = 0;
  for (const node of modes.nodes) for (const p of modes.meshes[node.mesh].primitives) {
    const n = p.indices === undefined ? modes.accessors[p.attributes.POSITION].count : modes.accessors[p.indices].count, mode = p.mode ?? 4;
    want += mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : mode === 0 ? 8 * n : 6 * (mode === 1 ? n / 2 : mode === 2 ? n : n - 1);
  }
  assert.equal((await load('MeshPrimitiveModes.gltf')).triangles, want);
  // A triangle with an index list and one without are the same triangle.
  const a = await load('Triangle.gltf'), b = await load('TriangleWithoutIndices.gltf');
  assert.deepEqual([...a.parts[0].data], [...b.parts[0].data]);
});

test('gltf samples: materials, texture filters and inline images are as the file has them', async () => {
  const simple = (await load('SimpleMaterial.gltf')).materials[0];
  assert.deepEqual([simple.color.map((x) => +x.toFixed(3)), simple.metallic, simple.roughness], [[1, 0.766, 0.336, 1], 0.5, 0.1]);
  const tex = await load('SimpleTexture.gltf');
  assert.deepEqual([tex.textures[0].wrapS, tex.textures[0].wrapT, tex.images[0].mime, tex.materials[0].colorTex], ['mirror-repeat', 'mirror-repeat', 'image/png', 0]);
  // PNG bytes, decoded from the data URI.
  assert.deepEqual([...tex.images[0].bytes.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  // Emissive light from a texture, and a masked, two-sided material.
  const lin = await load('TextureLinearInterpolationTest.glb');
  assert.deepEqual(lin.materials.map((x) => [x.emissive, x.emissiveTex, x.colorTex, x.cutoff, x.doubleSided]), [
    [[0, 0.5, 0], -1, -1, 0, false],
    [[1, 1, 1], 0, -1, 0, false],
    [[1, 1, 1], 1, 1, 0.5, true],
  ]);
  assert.ok(lin.textures.every((t) => t.smooth));
  const enc = await load('TextureEncodingTest.glb');
  assert.deepEqual(enc.textures.map((t) => t.wrapS), ['repeat', 'repeat', 'repeat', 'repeat', 'repeat', 'repeat', 'clamp-to-edge', 'repeat']);
});

/** The middle of one node's vertices along an axis, posed at a time. */
const middle = (m: Model, clip: string, seconds: number, node: number, axis: number): number => {
  const out = m.parts.map((p) => new Float32Array(p.data.length));
  assert.ok(poseModel(m, clip, seconds, false, out), clip);
  const piece = (m.rig.pieces as { node: number; part: number; at: number; corners: number[] }[]).find((p) => p.node === node)!;
  const d = out[piece.part];
  let lo = Infinity, hi = -Infinity;
  for (let v = piece.at; v < piece.at + piece.corners.length; v++) { lo = Math.min(lo, d[v * 8 + axis]); hi = Math.max(hi, d[v * 8 + axis]); }
  return (lo + hi) / 2;
};

test('gltf samples: step, linear and cubic keys move a node as they should between two keys', async () => {
  const m = await load('InterpolationTest.glb');
  // Each translation clip moves one cube up 4 units between the keys at 0 and 0.5 s. How far it
  // has gone after a quarter of that: step not at all, linear a quarter, cubic with flat
  // tangents 3s^2 - 2s^3 of the way, 0.15625.
  const share = (clip: string, node: number): number => {
    const at = (t: number): number => middle(m, clip, t, node, 1);
    return +((at(0.125) - at(0)) / (at(0.5) - at(0))).toFixed(3);
  };
  assert.equal(share('Step Translation', 6), 0);
  assert.equal(share('Linear Translation', 8), 0.25);
  assert.equal(share('CubicSpline Translation', 7), 0.156);
  // Just before the next key a step still holds the last one.
  assert.equal(middle(m, 'Step Translation', 0.499, 6, 1), middle(m, 'Step Translation', 0, 6, 1));
});

test('gltf samples: a skin bends as its animation says, and its rest pose is what loads', async () => {
  const m = await load('SimpleSkin.gltf');
  assert.equal(m.clips[0].duration, 5.5);
  const at = (t: number): number[] => {
    const out = m.parts.map((p) => new Float32Array(p.data.length));
    poseModel(m, '0', t, false, out);
    return [...out[0]].map((x) => +x.toFixed(4) + 0);
  };
  assert.deepEqual(at(0), [...m.parts[0].data].map((x) => +x.toFixed(4) + 0));
  // At 1 s the upper bone has turned 45 degrees: the top of the strip has moved sideways, the foot has not.
  const rest = at(0), bent = at(1);
  assert.notDeepEqual(bent, rest);
  const foot = (d: number[]): number[] => d.filter((_, i) => i % 8 === 0).filter((_, v) => d[v * 8 + 1] > 0.99);
  assert.deepEqual(foot(bent), foot(rest));
});

test('gltf samples: morph targets move vertices by the file\'s weights at rest and by a clip\'s keys', async () => {
  // SimpleMorph: one triangle whose top corner (0.5, 0.5) has two targets, (-1, 1) and (1, 1).
  // The mesh's weights (0.5, 0.5) put it at (0.5, 1.5); the clip keys (0, 0), (0, 1), (1, 1) at 0, 1, 2 s.
  const m = await load('SimpleMorph.gltf');
  assert.deepEqual(m.size, [1, 1.5, 0]);
  // The top corner in model units (y up again): the box is fitted at rest, from (0, 0).
  const top = (d: Float32Array): number[] => [d[8] * 1, (1 - d[9]) * 1.5].map((x) => +x.toFixed(4));
  assert.deepEqual(top(m.parts[0].data), [0.5, 1.5]);
  const out = [new Float32Array(m.parts[0].data.length)];
  const at = (t: number): number[] => (poseModel(m, '0', t, false, out), top(out[0]));
  assert.deepEqual([at(0), at(1), at(2), at(0.5)], [[0.5, 0.5], [1.5, 1.5], [0.5, 2.5], [1, 1]]);
  // A cube whose clip only moves its weights: its node keeps its place and the shape changes.
  const cube = await load('AnimatedMorphCube.glb');
  const shape = (t: number): number[] => {
    const o = cube.parts.map((p) => new Float32Array(p.data.length));
    poseModel(cube, 'Square', t, false, o);
    return [...o[0]].map((x) => +x.toFixed(3));
  };
  assert.deepEqual(shape(0), [...cube.parts[0].data].map((x) => +x.toFixed(3)));
  assert.notDeepEqual(shape(1), shape(0));
});

test('gltf samples: vertex colours go with each corner drawn, as 16-bit fractions', async () => {
  // BoxVertexColors: a cube whose corners are red, green, blue, white and the rest; no texture, a white material.
  const m = await load('BoxVertexColors.glb'), part = m.parts[0];
  assert.equal(part.tint!.length, part.data.length / 2);
  const rgb = new Set<string>();
  for (let v = 0; v < part.tint!.length / 4; v++) rgb.add([0, 1, 2].map((a) => part.tint![v * 4 + a] / 65535).join());
  assert.ok(rgb.size >= 6 && [...rgb].every((c) => /^[01](,[01]){2}$/.test(c)), [...rgb].join(' '));
  // A model without them has none: the renderer gives it white.
  assert.equal((await load('Triangle.gltf')).parts[0].tint, undefined);
});

test('gltf samples: check, play and build take every one, with a file name that is not ASCII', async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-khronos-'));
  const names = Object.keys(SAMPLES);
  for (const n of names) writeFileSync(join(game, n), bytes(n));
  writeFileSync(join(game, 'all.kiln'), ['world hz=60', 'entity cam\n  pos 0 0 0\n  box 1 1 1\n  eye 0 -2 12',
    ...names.map((n, i) => `entity m${i}\n  pos ${(i % 6) * 3} ${-Math.floor(i / 6) * 3} 0\n  box 2 2 2\n  sprite mesh=${n}`)].join('\n') + '\n');
  const checked = await command('check', { file: join(game, 'all.kiln') });
  assert.equal(checked.code, 0, checked.text);
  // What is left out is said once per model, and nothing else.
  const said = checked.text.split('\n').filter((l) => /K315/.test(l)).map((l) => l.replace(/^W K315 \S+ /, ''));
  assert.deepEqual(said.sort(), Object.entries(SAMPLES).flatMap(([n, s]) => s[3].map((w) => `mesh '${n}': ${w}`)).sort());
  const server = await serve(join(game, 'all.kiln'), undefined, 0);
  try {
    const r = await fetch(`http://127.0.0.1:${server.port}/game/${encodeURIComponent('Unicode❤♻Test.glb')}`);
    assert.equal(r.status, 200);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()), bytes('Unicode❤♻Test.glb'));
  } finally { server.close(); }
  const { written, parts } = build(join(game, 'all.kiln'), join(game, 'out'));
  for (const n of names) assert.ok(written.includes(`game/${n}`), n);
  // Vertex colours (BoxVertexColors) and points and lines (MeshPrimitiveModes) are parts: only a model that has them brings them.
  assert.deepEqual([parts.includes('tint'), parts.includes('lines')], [true, true]);
  const { modelParts } = await import('../src/build.ts');
  assert.deepEqual(['BoxVertexColors.glb', 'MeshPrimitiveModes.gltf', 'Triangle.gltf'].map((n) => modelParts(bytes(n))), [['gltf', 'tint'], ['gltf', 'lines'], ['gltf']]);
  for (const f of ['web/gltf.js', 'web/gpu.js']) {
    const js = readFileSync(join(game, 'out/engine', f), 'utf8');
    assert.ok(!/\/\*\/?(tint|lines)\*\//.test(js) && js.includes('tint') && (f === 'web/gpu.js' || js.includes('thicken')), f);
  }
});

test('gltf samples: every one has its reference picture, and only those', () => {
  // scripts/images.ts draws each sample alone in WebGPU (tick 15 if it moves, else 0) and, on the
  // reference environment (Linux CI), fails when a picture drifts from tests/images/gltf.
  const refs = readdirSync(fileURLToPath(new URL('./images/gltf/', import.meta.url)));
  const moving = Object.entries(SAMPLES).filter(([, s]) => s[2].length).map(([n]) => n);
  assert.deepEqual(refs.sort(), Object.keys(SAMPLES).map((n) => `${n.replace(/\.\w+$/, '')}@${moving.includes(n) ? 15 : 0}.webgpu.png`).sort());
  // A sample is drawn where it is, not as a blank frame: each picture is a PNG of some size.
  for (const r of refs) assert.ok(readFileSync(fileURLToPath(new URL(`./images/gltf/${r}`, import.meta.url))).length > 2000, r);
});

test('look MODEL: a model alone is lit by a light room all around, so a metal shows what it reflects', async () => {
  // SimpleMaterial is half metal: with only the sun it read as dull khaki (tests/gltf-samples/README.md).
  const m = await modelScene(join(dir, 'SimpleMaterial.gltf'));
  try {
    assert.match(readFileSync(m.scene, 'utf8'), /\n {2}sky env=viewer\.env\.png backdrop=0\n/);
    assert.deepEqual(readFileSync(join(dirname(m.scene), 'viewer.env.png')), readFileSync(fileURLToPath(new URL('../examples/viewer.env.png', import.meta.url))));
  } finally { m.drop(); }
});

test('look MODEL: a model alone is drawn, with the files it names and its animation, and what it loses is said', { skip: findChrome() ? false : 'no Chrome or Edge on this machine' }, async () => {
  const browser = await launch({ args: GPU_SWITCHES });
  try {
    // The totem names a .bin and two images beside it.
    const totem = await look(fileURLToPath(new URL('../examples/totem.gltf', import.meta.url)), { browser });
    assert.deepEqual([totem.errors, totem.notes], [[], []]);
    const s = summarize(totem.picture);
    assert.ok(s.box && s.drawn > 0.02 && s.drawn < 0.6, `drawn ${s.drawn}`);
    // The frame holds the whole model: nothing touches the edges.
    assert.ok(s.box!.x0 > 0 && s.box!.y0 > 0 && s.box!.x1 < totem.picture.width - 1 && s.box!.y1 < totem.picture.height - 1, JSON.stringify(s.box));
    // An animated model plays its first clip: two ticks, two pictures (WebGPU draws models; WebGL2 their boxes).
    const tri = join(dir, 'AnimatedTriangle.gltf');
    const [a, b] = [await look(tri, { browser, tick: 0 }), await look(tri, { browser, tick: 15 })];
    if (a.renderer === 'webgpu') assert.notDeepEqual(a.png, b.png);
    const morph = await look(join(dir, 'AnimatedMorphCube.glb'), { browser });
    assert.deepEqual(morph.notes, MORPH);
  } finally { await browser.close(); }
});
