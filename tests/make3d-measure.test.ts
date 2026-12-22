// The ruler of bench/compare3d (scripts/make3d/measure.ts, scripts/check3d.ts) against parts and
// scenes made by hand: what is right passes, and each thing broken fails the item it belongs to.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { checkFolder } from '../scripts/check3d.ts';
import { colorName, measureObject, measureScene, readModel, specFaults, wantOf } from '../scripts/make3d/measure.ts';
import type { Report, Spec } from '../scripts/make3d/measure.ts';
import { encodePng } from '../src/png.ts';
import { validatorInstalled } from '../src/meshcheck.ts';
import { CUBE, P } from './meshparts.ts';

interface Word { id: string; spec: Spec; want: unknown[]; alt: Spec; other: string }
const suite = (name: string): { words: Word[]; bad: { id: string; spec: unknown; fields: string[] }[] } => JSON.parse(readFileSync(new URL(`../bench/compare3d/${name}.json`, import.meta.url), 'utf8'));

// ---------------------------------------------------------------- parts by hand

type V3 = [number, number, number];
interface Box { c: string; lo: V3; hi: V3 }
const HEX: Record<string, string> = { white: '#ffffff', green: '#00a000', red: '#ff0000', gray: '#808080', black: '#000000', yellow: '#ffe000', blue: '#0050ff' };
const lin = (h: string): number[] => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
/** Boxes as one GLB: one node, a primitive for each box. `edit` changes the JSON; `extra`: bytes of a picture after the rest. */
function glb(boxes: Box[], edit?: (g: any) => void, extra?: Uint8Array): Uint8Array {
  const pos = new Float32Array(boxes.flatMap((b) => P.flatMap((p) => p.map((v, a) => (v ? b.hi[a] : b.lo[a]))))), idx = new Uint16Array(CUBE.flat()), pad = (n: number): number => (n + 3) & ~3;
  const bin = Buffer.alloc(pos.byteLength + idx.byteLength + pad(extra?.length ?? 0));
  bin.set(new Uint8Array(pos.buffer)); bin.set(new Uint8Array(idx.buffer), pos.byteLength); if (extra) bin.set(extra, pos.byteLength + idx.byteLength);
  const f = Math.fround, g: any = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: boxes.map((_, i) => ({ attributes: { POSITION: i + 1 }, indices: 0, material: i })) }],
    materials: boxes.map((b) => ({ pbrMetallicRoughness: { baseColorFactor: [...lin(b.c[0] === '#' ? b.c : HEX[b.c]), 1], metallicFactor: 0 } })),
    accessors: [{ bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }, ...boxes.map((b, i) => ({ bufferView: 0, byteOffset: i * 96, componentType: 5126, count: 8, type: 'VEC3', min: b.lo.map(f), max: b.hi.map(f) }))],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pos.byteLength, byteStride: 12, target: 34962 }, { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength, target: 34963 }, ...(extra ? [{ buffer: 0, byteOffset: pos.byteLength + idx.byteLength, byteLength: extra.length }] : [])],
    buffers: [{ byteLength: bin.length }],
  };
  edit?.(g);
  let text = JSON.stringify(g);
  while (Buffer.byteLength(text) % 4) text += ' ';
  const j = Buffer.from(text), out = Buffer.alloc(28 + j.length + bin.length);
  [0x46546c67, 2, out.length, j.length, 0x4e4f534a].forEach((v, i) => out.writeUInt32LE(v, i * 4));
  out.set(j, 20); out.writeUInt32LE(bin.length, 20 + j.length); out.writeUInt32LE(0x004e4942, 24 + j.length); out.set(bin, 28 + j.length);
  return out;
}

const GATE: Spec = { name: 'gate', size: { width: 2, height: 1.5 }, parts: [
  { role: 'posts', count: 2, color: 'white', size: { width: 0.2 }, place: [{ word: 'sides', of: 'door' }, { word: 'row', along: 'x' }] },
  { role: 'door', count: 1, color: 'green', move: { kind: 'turn', axis: 'y', amount: 90 } },
  { role: 'knob', count: 1, color: 'black', size: { long: 0.1 }, place: [{ word: 'front', of: 'door' }], with: 'door' }] };
const POSTS: Box[] = [{ c: 'white', lo: [-1, 0, -0.1], hi: [-0.8, 1.5, 0.1] }, { c: 'white', lo: [0.8, 0, -0.1], hi: [1, 1.5, 0.1] }];
const DOOR: Box[] = [{ c: 'green', lo: [-0.8, 0.1, -0.05], hi: [0.8, 1.4, 0.05] }, { c: 'black', lo: [0.6, 0.7, 0.05], hi: [0.7, 0.8, 0.12] }];
const move = (b: Box, by: V3): Box => ({ c: b.c, lo: b.lo.map((v, a) => v + by[a]) as V3, hi: b.hi.map((v, a) => v + by[a]) as V3 });

const TURN = `export default (k: any) => k.system((w: any) => {
  const r = w.get(w.ids.get('object_moving_1'), 'rot'), p = w.get(w.ids.get('player'), 'pos');
  if (p.x > -4 * k.ONE && r.angle < DEG * k.ONE) r.angle += 3 * k.ONE;
});
`;
const SCENE = `world hz=60
use ./turn.ts

entity player
  pos -5 -1 -0.25
  box 0.5 1 0.5
  vel
  ctrl 3 plane=xz
  eye 0 -4 6
  sprite color=dodgerblue

entity goal
  pos 3 -1 -0.5
  box 1 1 1
  trigger player win
  sprite color=gold

entity object_fixed
  pos -1 -1.5 -0.1
  box 2 1.5 0.2
  sprite mesh=posts.glb

entity object_moving_1
  pos -0.8 -1.4 -0.05
  box 1.6 1.3 0.17
  rot 0 axis=y
  sprite mesh=door.glb

entity object_block
  pos -1 -1.5 -0.1
  box 2 1.5 0.2
  solid
  trigger player bump

expect reach player goal by 900
`;
const tmp = mkdtempSync(join(tmpdir(), 'kiln-check3d-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
let made = 0;
/** The gate as a folder, with what `o` says otherwise. */
function folder(o: { scene?: (s: string) => string; script?: string; whole?: Box[]; posts?: Box[]; door?: Box[] } = {}): string {
  const dir = join(tmp, String(made++));
  mkdirSync(dir);
  writeFileSync(join(dir, 'object.glb'), glb(o.whole ?? [...POSTS, ...DOOR]));
  writeFileSync(join(dir, 'posts.glb'), glb(o.posts ?? POSTS));
  writeFileSync(join(dir, 'door.glb'), glb(o.door ?? DOOR));
  writeFileSync(join(dir, 'turn.ts'), o.script ?? TURN.replace('DEG', '90'));
  writeFileSync(join(dir, 'scene.kiln'), o.scene ? o.scene(SCENE) : SCENE);
  return dir;
}
const failed = (r: Report): string[] => r.checks.filter((c) => !c.ok).map((c) => `${c.item} ${c.name}`);
const swap = (a: string, b: string) => (s: string): string => { assert.ok(s.includes(a), a); return s.replace(a, b); };

// ---------------------------------------------------------------- the spec

test('wantOf: the ten practice specs give their want', () => {
  for (const w of suite('practice').words) assert.deepEqual(wantOf(w.spec), w.want, w.id);
});

test('specFaults: practice and fresh specs are good, the bad ones break a field they name', () => {
  for (const name of ['practice', 'fresh']) {
    const s = suite(name);
    for (const w of s.words) for (const spec of [w.spec, w.alt]) assert.deepEqual(specFaults(spec), [], `${w.id} ${spec.name}`);
    for (const b of s.bad) {
      const at = specFaults(b.spec).map((f) => f.split(' ')[0]);
      assert.ok(at.length && at.every((f) => b.fields.includes(f)), `${b.id}: ${at} not in ${b.fields}`);
    }
  }
});

test('fresh.json: 24 moving specs with their want, an alt that changes only numbers and colors, and 10 bad ones', () => {
  const s = suite('fresh'), used = new Set<string>();
  assert.equal(s.words.length, 24);
  assert.equal(s.bad.length, 10);
  assert.equal(new Set([...s.words, ...s.bad].map((w) => w.id)).size, 34);
  const bare = (v: unknown, k = ''): unknown => (typeof v === 'number' || k === 'color' ? 0 : Array.isArray(v) ? v.map((x) => bare(x)) : typeof v === 'object' && v ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, bare(x, n)])) : v);
  for (const w of s.words) {
    assert.deepEqual(wantOf(w.spec), w.want, w.id);
    assert.deepEqual(bare(w.alt), bare(w.spec), w.id);
    assert.ok(w.other && w.other !== w.spec.name, w.id);
    assert.ok(w.spec.parts.some((p) => p.move), w.id);
    for (const [i, p] of w.spec.parts.entries()) {
      assert.notEqual(p.color, w.alt.parts[i].color, `${w.id} ${p.role}`);
      assert.equal(p.count > 1, w.alt.parts[i].count > 1, `${w.id} ${p.role}`);
      for (const x of p.place ?? []) used.add(x.word);
      for (const k of Object.keys(p.size ?? {})) used.add(k);
      if (p.move) { used.add(`${p.move.kind} ${p.move.axis}`); if (p.move.together) used.add('together'); }
      if (p.with) used.add('with');
    }
  }
  for (const u of ['above', 'below', 'left', 'right', 'front', 'back', 'sides', 'inside', 'corners', 'row', 'ring', 'width', 'height', 'depth', 'thick', 'long', 'together', 'with', ...['turn', 'slide', 'spin'].flatMap((k) => ['x', 'y', 'z'].map((a) => `${k} ${a}`))]) assert.ok(used.has(u), u);
});

test('wantOf: with goes both ways and onward, but not into a part that moves by itself', () => {
  const part = (role: string, color: string, more = {}): Spec['parts'][0] => ({ role, count: 1, color, ...more }), turn = { move: { kind: 'turn', axis: 'y', amount: 90 } } as const;
  const colors = (parts: Spec['parts']): unknown => wantOf({ name: 'x', size: {}, parts }).filter((w) => w.k === 'move').map((w) => w.colors);
  assert.deepEqual(colors([part('door', 'red', turn), part('knob', 'blue', { with: 'door' }), part('ring', 'gray', { with: 'knob' }), part('wall', 'white')]), [['red', 'blue', 'gray']]);
  assert.deepEqual(colors([part('door', 'red', { ...turn, with: 'knob' }), part('knob', 'blue')]), [['red', 'blue']]);
  assert.deepEqual(colors([part('door', 'red', turn), part('knob', 'blue', { ...turn, with: 'door' })]), [['red'], ['blue']]);
});

// ---------------------------------------------------------------- object.glb

test('colors: the eleven, the shades the contract names, and one that lies between', () => {
  const as: Record<string, string> = { '#000000': 'black', '#ffffff': 'white', '#808080': 'gray', '#ff0000': 'red', '#ff8000': 'orange', '#ffe000': 'yellow', '#00a000': 'green', '#0050ff': 'blue', '#8000c0': 'purple', '#ff80c0': 'pink', '#8b4513': 'brown', '#333333': 'black', '#505050': 'gray', '#c03028': 'red', '#8b0000': 'red', '#000080': 'blue', '#5c4033': 'brown', '#ffc0cb': 'pink' };
  for (const [h, name] of Object.entries(as)) { const c = colorName(lin(h)); assert.deepEqual([c.name, c.sure, c.hex], [name, true, h]); }
  assert.equal(colorName(lin('#a02020')).sure, false);
});

test('readModel: a node\'s turn and scale, vertex colors, a texture, and what is not measured', () => {
  const box: Box[] = [{ c: 'white', lo: [0, 0, 0], hi: [1, 2, 3] }];
  const m = readModel(glb(box, (g) => { g.nodes = [{ children: [1], scale: [2, 2, 2] }, { mesh: 0, rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], translation: [1, 0, 0] }]; }));
  assert.deepEqual([...m.lo, ...m.hi].map((v) => Math.round(v * 1e6) / 1e6 + 0), [-2, 0, 0, 2, 2, 6]);
  const red = encodePng({ width: 1, height: 2, rgba: new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255]) });
  const tex = (g: any): void => { g.images = [{ bufferView: 2, mimeType: 'image/png' }]; g.textures = [{ source: 0 }]; g.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 }; };
  assert.equal(readModel(glb(box, tex, red)).pieces[0].color, 'red');
  assert.throws(() => readModel(glb(box, tex, new Uint8Array(12).fill(255))), /not PNG/);
  for (const [edit, why] of [[(g: any) => { g.extensionsUsed = ['KHR_draco_mesh_compression']; }, /compressed/], [(g: any) => { g.skins = [{ joints: [0] }]; }, /skin/], [(g: any) => { g.accessors[1].sparse = {}; }, /sparse/], [(g: any) => { g.buffers[0].uri = 'a.bin'; }, /outside/]] as [(g: any) => void, RegExp][]) assert.throws(() => readModel(glb(box, edit)), why);
});

test('object.glb: the gate passes, and each thing broken fails its own item', () => {
  const at = (boxes: Box[], spec = GATE): string[] => failed(measureObject(glb(boxes), spec));
  assert.deepEqual(at([...POSTS, ...DOOR]), []);
  const [l, r] = POSTS, [door, knob] = DOOR;
  // Count: a third post; one post only.
  assert.deepEqual(at([l, r, { c: 'white', lo: [-0.1, 0, -0.1], hi: [0.1, 1.5, 0.1] }, door, knob]), ['4 count white 2', '4 place white sides green']);
  // A speck under 0.05% of the surface is not counted; two boxes that share corners are one piece.
  assert.deepEqual(at([l, r, door, knob, { c: 'white', lo: [0, 1.4, 0], hi: [0.01, 1.41, 0.01] }]), []);
  assert.deepEqual(at([{ ...l, hi: [-0.8, 0.7, 0.1] }, { ...l, lo: [-1, 0.7, -0.1] }, r, door, knob]), []);
  // A hair between them (0.001 mm) leaves it to the reader how many there are.
  assert.deepEqual(at([{ ...l, hi: [-0.8, 0.7, 0.1] }, { ...l, lo: [-1, 0.700001, -0.1] }, r, door, knob]).slice(0, 2), ['4 colors read one way', '4 count white 2']);
  // Color: a post painted gray; one between two names.
  assert.deepEqual(at([l, { ...r, c: 'gray' }, door, knob]).slice(0, 1), ['4 count white 2']);
  assert.deepEqual(at([l, r, door, knob, { c: '#a02020', lo: [-0.8, 0, -0.02], hi: [0.8, 0.1, 0.02] }]), ['4 colors read one way']);
  // Size: of the whole, 6% too high; of a part.
  assert.deepEqual(at([l, { ...r, hi: [1, 1.59, 0.1] }, door, knob]), ['4 size y 1.5']);
  assert.deepEqual(at([l, { ...r, lo: [0.77, 0, -0.1] }, door, knob]), ['4 part white x 0.2']);
  assert.deepEqual(at([l, r, door, { ...knob, hi: [0.72, 0.8, 0.12] }]), ['4 part black max 0.1']);
  // Place: both posts on one side, the knob behind.
  assert.deepEqual(at([l, move(l, [0.22, 0, 0]), { c: 'green', lo: [-0.58, 0.1, -0.05], hi: [1, 1.4, 0.05] }, knob]), ['4 place white sides green']);
  assert.deepEqual(at([l, r, door, move(knob, [0, 0, -0.17])]), ['4 place black front green']);
  // A piece that floats.
  assert.deepEqual(at([l, r, door, move(knob, [0, 0, 0.05])]), ['3 the pieces touch']);
  assert.deepEqual(at([l, r, door, move(knob, [0, 0, 0.03])]), []);
});

test('places: row, ring, corners, inside, sides with row', () => {
  const at = (word: Spec['parts'][0]['place'], cs: number[][], s = 0.1, count = cs.length): string[] => failed(measureObject(glb([{ c: 'gray', lo: [-1, 0, -1], hi: [1, 1, 1] }, ...cs.map((c): Box => ({ c: 'red', lo: c.map((v) => v - s) as V3, hi: c.map((v) => v + s) as V3 }))]),
    { name: 'x', size: {}, parts: [{ role: 'a', count: 1, color: 'gray' }, { role: 'b', count, color: 'red', place: word }] })).filter((f) => f.startsWith('4 place')).map((f) => f.split(' ')[3]);
  const row = [{ word: 'row', along: 'x' as const }], ring = [{ word: 'ring', about: 'y' as const }], corners = [{ word: 'corners', of: 'a' }];
  assert.deepEqual(at(row, [[-0.8, 1, 0], [0, 1, 0], [0.8, 1, 0.1]]), []);
  assert.deepEqual(at(row, [[-0.8, 1, 0], [0.3, 1, 0], [0.8, 1, 0]]), ['row']);
  assert.deepEqual(at(row, [[-0.8, 1, 0], [0, 1, 0], [0.8, 1, 0.3]]), ['row']);
  assert.deepEqual(at(ring, [0, 120, 240].map((d) => [Math.cos(d * Math.PI / 180), 1, Math.sin(d * Math.PI / 180)])), []);
  assert.deepEqual(at(ring, [0, 90, 200].map((d) => [Math.cos(d * Math.PI / 180), 1, Math.sin(d * Math.PI / 180)])), ['ring']);
  assert.deepEqual(at(corners, [[-0.8, 0, -0.8], [0.8, 0, -0.8], [-0.8, 0, 0.8], [0.8, 0, 0.8]]), []);
  assert.deepEqual(at(corners, [[-0.8, 0, -0.8], [0.8, 0, -0.8], [-0.8, 0, 0.8], [0.4, 0, 0.8]]), ['corners']);
  assert.deepEqual(at(corners, [[-0.8, 0, -0.8], [0.8, 0, -0.8], [-0.8, 0, 0.8], [-0.7, 0, 0.7]]), ['corners']);
  assert.deepEqual(at([{ word: 'inside', of: 'a' }], [[0, 0.5, 0], [0, 0.5, 0.95]]), []);
  assert.deepEqual(at([{ word: 'inside', of: 'a' }], [[0, 0.5, 0], [0, 0.5, 1.05]]), ['inside']);
  assert.deepEqual(at([{ word: 'above', of: 'a' }, { word: 'row', along: 'z' }], [[0, 1.05, -0.5], [0, 1.05, 0.5]]), []);
  assert.deepEqual(at([{ word: 'below', of: 'a' }], [[0, -0.05, 0]], 0.1), []);
  assert.deepEqual(at([{ word: 'below', of: 'a' }], [[0, 0.2, 0]], 0.1), ['below']);
  const wheels = [[-1, 0, -0.7], [-1, 0, 0.7], [1, 0, -0.7], [1, 0, 0.7]], sides = [{ word: 'sides', of: 'a' }, { word: 'row', along: 'z' as const }];
  assert.deepEqual(at(sides, wheels), []);
  assert.deepEqual(at(sides, [[-1, 0, -0.7], [-1, 0, 0], [-1, 0, 0.7], [1, 0, 0.7]]), ['sides']);
});

// ---------------------------------------------------------------- the scene

test('scene: the gate passes all five items', { skip: validatorInstalled() ? false : 'npm ci --prefix tools/gltf-validator' }, async () => {
  const v = await checkFolder(GATE, folder());
  assert.deepEqual([v.fails, v.notes, Object.values(v.items)], [[], [], [true, true, true, true, true]]);
});

test('scene: each thing broken fails its own check', { timeout: 300_000 }, async () => {
  const at = async (o: Parameters<typeof folder>[0], spec = GATE): Promise<string[]> => failed(await measureScene(folder(o), spec)).map((f) => f.slice(2));
  assert.deepEqual(await at({}), []);
  const turn = 'move green+black turn y 90', blocks = 'holding right runs into the object';
  // How far and about what.
  assert.deepEqual(await at({ script: TURN.replace('DEG', '75') }), [turn]);
  assert.deepEqual(await at({ scene: swap('rot 0 axis=y', 'rot 0 axis=x') }), [turn]);
  assert.deepEqual(await at({}, { ...GATE, parts: GATE.parts.map((p) => (p.move ? { ...p, move: { kind: 'slide', axis: 'y', amount: 1 } } : p)) } as Spec), ['move green+black slide y 1']);
  assert.deepEqual(await at({}, { ...GATE, parts: GATE.parts.map((p) => (p.move ? { ...p, move: { kind: 'spin', axis: 'y' } } : p)) } as Spec), ['move green+black spin y']);
  // Nothing in the way; a wall in front of it instead.
  assert.deepEqual(await at({ scene: swap('  solid\n', '') }), [blocks]);
  assert.deepEqual(await at({ scene: swap('pos -1 -1.5 -0.1\n  box 2 1.5 0.2\n  solid', 'pos -3 -1.5 -0.1\n  box 2 1.5 0.2\n  solid') }), [blocks]);
  // A box that is not its GLB's size, one turned when the scene begins, a post left out.
  assert.deepEqual(await at({ scene: swap('box 1.6 1.3 0.17', 'box 1.6 1.2 0.17') }), ['boxes are the size of their GLB']);
  assert.ok((await at({ scene: swap('rot 0 axis=y', 'rot 20 axis=y') })).includes('nothing turned when the scene begins'));
  assert.ok((await at({ posts: [POSTS[0]] })).includes('together they are object.glb'));
  // The knob stays behind.
  assert.deepEqual(await at({ door: [DOOR[0]], posts: [...POSTS, DOOR[1]], scene: (s) => s.replace('box 1.6 1.3 0.17', 'box 1.6 1.3 0.1').replace('box 2 1.5 0.2', 'box 2 1.5 0.22') }), [`${turn}: entities`]);
  // Where they stand, and the goal.
  assert.deepEqual((await at({ scene: swap('pos 3 -1 -0.5', 'pos -0.5 -1 0.5') })), ['goal is right of its middle']);
  assert.ok((await at({ scene: swap('pos -5 -1 -0.25', 'pos -1.2 -1 1') })).includes('player begins left of the object'));
  assert.deepEqual(await at({ scene: swap('by 900', 'by 1900') }), ['expect reach player goal by N, N up to 1800']);
  assert.ok((await at({ scene: (s) => s.replace('  vel\n', '  vel 2 0 0.3\n').replace('ctrl 3 plane=xz', 'ctrl 0 plane=xz') })).length > 0);
  assert.deepEqual(await at({ scene: swap('entity goal', 'entity exit') }), ['scene.kiln loads']);
});

test('scene: a hinge by parent, a slide, a spin over 360, and two doors that go together or do not', { timeout: 300_000 }, async () => {
  const at = async (o: Parameters<typeof folder>[0], spec: Spec): Promise<string[]> => failed(await measureScene(folder(o), spec)).map((f) => f.slice(2));
  const moves = (m: unknown): Spec => ({ ...GATE, parts: GATE.parts.map((p) => (p.move ? { ...p, move: m } : p)) } as Spec), started = `p.x > -4 * k.ONE`;
  // The door's middle is (0, -0.75, 0.035); the hinge turns at its left edge and carries it.
  const hinge = (s: string): string => `${s.replace("  rot 0 axis=y\n", '  parent hinge 0.8 0 0.035\n')}\nentity hinge\n  pos -0.8 -0.75 0\n  rot 0 axis=y\n`;
  assert.deepEqual(await at({ scene: hinge, script: TURN.replace('DEG', '90').replace('object_moving_1', 'hinge') }, GATE), []);
  assert.deepEqual(await at({ scene: hinge, script: TURN.replace('DEG', '80').replace('object_moving_1', 'hinge') }, GATE), ['move green+black turn y 90']);
  const go = (what: string): string => `export default (k: any) => k.system((w: any) => { const e = w.ids.get('object_moving_1'), r = w.get(e, 'rot'), q = w.get(e, 'pos'), p = w.get(w.ids.get('player'), 'pos'); if (${started}) { ${what} } });\n`;
  const up = moves({ kind: 'slide', axis: 'y', amount: 1 });
  assert.deepEqual(await at({ script: go('if (q.y > -2.4 * k.ONE) q.y -= k.ONE >> 5;') }, up), []);
  assert.deepEqual(await at({ script: go('if (q.y > -2.4 * k.ONE) { q.y -= k.ONE >> 5; q.x += k.ONE >> 8; }') }, up), ['move green+black slide y 1']);
  assert.deepEqual(await at({ script: go('if (q.y > -2.4 * k.ONE) { q.y -= k.ONE >> 5; r.angle += k.ONE; }') }, up), ['move green+black slide y 1']);
  assert.deepEqual(await at({ script: go('r.angle = (r.angle + 5 * k.ONE) % (360 * k.ONE);') }, moves({ kind: 'spin', axis: 'y' })), []);
  // Two doors, each an entity, that turn about the middle of the gate as one; then each about its own.
  const pair: Box[] = [{ c: 'green', lo: [-0.8, 0.1, -0.05], hi: [0, 1.4, 0.05] }, { c: 'green', lo: [0.001, 0.1, -0.05], hi: [0.8, 1.4, 0.05] }];
  const spec = (together?: true): Spec => ({ name: 'pair', size: {}, parts: [GATE.parts[0], { role: 'door', count: 2, color: 'green', move: { kind: 'turn', axis: 'y', amount: 90, together } as Spec['parts'][0]['move'] }] });
  const two = (carried: boolean) => (s: string): string => `${s.replace(/entity object_moving_1[^]*?\n\n/, '')}
entity object_moving_1
  pos -0.8 -1.4 -0.05
  box 0.8 1.3 0.1
  ${carried ? 'parent hub -0.4 0 0' : 'rot 0 axis=y'}
  sprite mesh=door.glb

entity object_moving_2
  pos 0.001 -1.4 -0.05
  box 0.799 1.3 0.1
  ${carried ? 'parent hub 0.4005 0 0' : 'rot 0 axis=y'}
  sprite mesh=door2.glb

entity hub
  pos 0 -0.75 0
  rot 0 axis=y
`;
  const both = (names: string): string => `export default (k: any) => k.system((w: any) => { const p = w.get(w.ids.get('player'), 'pos'); if (${started}) for (const n of ${names}) { const r = w.get(w.ids.get(n), 'rot'); if (r.angle < 90 * k.ONE) r.angle += 3 * k.ONE; } });\n`;
  const run2 = async (carried: boolean, s: Spec): Promise<string[]> => {
    const dir = folder({ whole: [...POSTS, ...pair], door: [pair[0]], scene: two(carried), script: both(carried ? "['hub']" : "['object_moving_1', 'object_moving_2']") });
    writeFileSync(join(dir, 'door2.glb'), glb([pair[1]]));
    return failed(await measureScene(dir, s)).map((f) => f.slice(2));
  };
  assert.deepEqual(await run2(true, spec(true)), []);
  assert.deepEqual(await run2(false, spec()), []);
  assert.deepEqual(await run2(false, spec(true)), ['move green turn y 90']);
});
