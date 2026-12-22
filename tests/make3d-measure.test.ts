// scripts/make3d/measure.ts reads a GLB's triangles as the contract says, and bench/compare3d/grade.ts
// tells a right folder from wrong ones. The GLBs here are made by the small writer below, not by make3d's
// own, so a mistake shared by the maker and the measure would show.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { encodePng } from '../src/png.ts';
import { colorName, gaps, hexLinear, judge, measure, Unmeasured, wantOf, type Verdict, type Want } from '../scripts/make3d/measure.ts';
import { COLORS } from '../scripts/make3d/spec.ts';

type Any = any;
const practice = JSON.parse(readFileSync(new URL('../bench/compare3d/practice.json', import.meta.url), 'utf8'));

// ---- a small GLB writer ----

/** Pad to 4 bytes and put the views one after another into a GLB. */
function pack(json: Any, views: Uint8Array[]): Uint8Array {
  let at = 0;
  json = { asset: { version: '2.0' }, ...json, bufferViews: views.map((v, i) => { const o = { buffer: 0, byteOffset: at, byteLength: v.length, ...json.bufferViews?.[i] }; at += Math.ceil(v.length / 4) * 4; return o; }), buffers: [{ byteLength: at }] };
  const text = new TextEncoder().encode(JSON.stringify(json)), jl = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jl + 8 + at), d = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jl, 0x4e4f534a].forEach((n, i) => d.setUint32(i * 4, n, true));
  out.fill(32, 20, 20 + jl); out.set(text, 20);
  d.setUint32(20 + jl, at, true); d.setUint32(24 + jl, 0x004e4942, true);
  views.reduce((o, v) => { out.set(v, o); return o + Math.ceil(v.length / 4) * 4; }, 28 + jl);
  return out;
}
const bytes = (a: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

interface Block { color: string; at: number[]; size: number[]; node?: number }
/** A box's 8 corners and 12 faces, wound outwards. */
const CORNERS = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2].map((b) => b - 0.5));
const FACES = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
/** Boxes (`at` is the middle) as one GLB: a primitive per colour in each node. */
function boxes(list: Block[], nodes: Any[] = [{}]): Uint8Array {
  const colors = [...new Set(list.map((b) => b.color))], views: Uint8Array[] = [], accessors: Any[] = [], meshes: Any[] = [];
  const out = nodes.map((n, id) => {
    const primitives = colors.flatMap((c, material) => {
      const mine = list.filter((b) => b.color === c && (b.node ?? 0) === id);
      if (!mine.length) return [];
      const pos = mine.flatMap((b) => CORNERS.flatMap((k) => k.map((v, a) => Math.fround(b.at[a] + v * b.size[a]))));
      const by = (f: (...n: number[]) => number): number[] => [0, 1, 2].map((a) => f(...pos.filter((_, i) => i % 3 === a)));
      accessors.push({ bufferView: views.length, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: by(Math.min), max: by(Math.max) });
      views.push(bytes(new Float32Array(pos)));
      accessors.push({ bufferView: views.length, componentType: 5123, count: mine.length * 36, type: 'SCALAR' });
      views.push(bytes(new Uint16Array(mine.flatMap((_, i) => FACES.map((f) => f + i * 8)))));
      return [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1, material }];
    });
    if (primitives.length) meshes.push({ primitives });
    return primitives.length ? { ...n, mesh: meshes.length - 1 } : n;
  });
  const target = views.map((_, i) => ({ target: i % 2 ? 34963 : 34962 }));
  const child = new Set(out.flatMap((n) => n.children ?? []));
  return pack({
    scene: 0, scenes: [{ nodes: out.map((_, i) => i).filter((i) => !child.has(i)) }], nodes: out, meshes, accessors, bufferViews: target,
    materials: colors.map((c) => ({ pbrMetallicRoughness: { baseColorFactor: [...hexLinear(COLORS[c] ?? c), 1], metallicFactor: 0 } })),
  }, views);
}
/** One cube of side 1 written by hand: `over` changes its JSON, `views` its bytes. */
function cube(over: (j: Any) => void = () => {}, views: Uint8Array[] = []): Uint8Array {
  const j: Any = {
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{}],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' }],
  };
  over(j);
  return pack(j, [bytes(new Float32Array(CORNERS.flat())), bytes(new Uint16Array(FACES)), ...views]);
}

const close = (got: number[], want: number[], by = 1e-6): void => assert.ok(got.length === want.length && got.every((g, i) => Math.abs(g - want[i]) <= by), `${got} is not ${want}`);
const colors = (glb: Uint8Array): string[] => measure(glb).pieces.map((p) => p.color).sort();
const ok = (list: Block[], want: Want[]): boolean[] => judge(measure(boxes(list)), want).map((v: Verdict) => v.ok);
const place = (word: string, more: object): Want => ({ k: 'place', color: 'red', word, ...more }) as Want;
const count = (n: number): Want => ({ k: 'count', color: 'red', n });

// ---- wants ----

test('make3d measure: wantOf gives practice.json its own wants, and the alt the same questions', () => {
  for (const w of practice.words) {
    assert.deepEqual(wantOf(w.spec), w.want, w.id);
    assert.deepEqual(wantOf({ ...w.spec, name: w.other }), w.want, w.id);
    const shape = (l: Any[]): string[] => l.map((x) => `${x.k} ${x.axis ?? ''} ${x.word ?? ''} ${x.how ?? ''}`);
    const plural = (l: Any[]): string[] => shape(l).map((s) => s.replace('has', 'count'));
    assert.deepEqual(plural(wantOf(w.alt)), plural(w.want), w.id);
  }
});

test('make3d measure: wantOf on what practice.json has no example of', () => {
  assert.deepEqual(wantOf({ name: 'a', size: { depth: 2 }, parts: [
    { role: 'r', count: 2, color: 'red', size: { long: 1, thick: 0.1, depth: 0.2 }, move: { kind: 'turn', axis: 'x', amount: 30, together: true } },
    { role: 'b', count: 1, color: 'blue', with: 'r' },
    { role: 'g', count: 2, color: 'green', move: { kind: 'spin', axis: 'x' } },
  ] }), [
    { k: 'size', axis: 'z', m: 2 }, { k: 'count', color: 'red', n: 2 },
    { k: 'part', color: 'red', axis: 'z', m: 0.2 }, { k: 'part', color: 'red', axis: 'min', m: 0.1 }, { k: 'part', color: 'red', axis: 'max', m: 1 },
    { k: 'move', how: 'turn', axis: 'x', colors: ['red', 'blue'], amount: 30 },
    { k: 'has', color: 'blue' }, { k: 'count', color: 'green', n: 2 }, { k: 'move', how: 'spin', axis: 'x', colors: ['green'], n: 2 },
  ]);
});

// ---- reading ----

test('make3d measure: a colour is read as the nearest name, the darker ones in the contract too', () => {
  const says: Record<string, string> = { '#333333': 'black', '#505050': 'gray', '#c03028': 'red', '#8b0000': 'red', '#000080': 'blue', '#5c4033': 'brown', '#ffc0cb': 'pink' };
  for (const [hex, name] of [...Object.entries(says), ...Object.entries(COLORS).map(([n, h]) => [h, n])]) assert.equal(colorName(hexLinear(hex)), name, hex);
});

test('make3d measure: size and pieces, indexed or not, in every index type, as a strip and as a fan', () => {
  close(measure(cube()).size, [1, 1, 1]);
  const count = (glb: Uint8Array): number => measure(glb).pieces.length;
  assert.equal(count(cube()), 1);
  for (const [type, list] of [[5121, new Uint8Array(FACES)], [5125, new Uint32Array(FACES)]] as const) {
    assert.equal(count(cube((j) => { j.accessors[1] = { bufferView: 2, componentType: type, count: 36, type: 'SCALAR' }; }, [bytes(list)])), 1);
  }
  const soup = cube((j) => { delete j.meshes[0].primitives[0].indices; j.accessors[0] = { bufferView: 2, componentType: 5126, count: 36, type: 'VEC3' }; }, [bytes(new Float32Array(FACES.flatMap((f) => CORNERS[f])))]);
  assert.equal(count(soup), 1);
  close([measure(soup).pieces[0].area], [6]);
  for (const mode of [5, 6]) {
    const m = measure(cube((j) => { j.meshes[0].primitives[0].mode = mode; j.accessors[1].bufferView = 2; j.accessors[1].count = 4; }, [bytes(new Uint16Array(mode === 5 ? [0, 1, 2, 3] : [0, 1, 3, 2]))]));
    close([m.pieces[0].area, ...m.size], [1, 1, 1, 0]);
  }
  // Lines are not triangles.
  assert.throws(() => measure(cube((j) => { j.meshes[0].primitives[0].mode = 1; })), Unmeasured);
});

test('make3d measure: quantized corners with a stride, and node transforms down the tree', () => {
  const q = new Int16Array(8 * 4);
  CORNERS.forEach((c, i) => c.forEach((v, a) => { q[i * 4 + a] = v * 2 * 32767; }));
  const glb = cube((j) => {
    j.accessors[0] = { bufferView: 2, componentType: 5122, normalized: true, count: 8, type: 'VEC3' };
    j.bufferViews = [{}, {}, { byteStride: 8 }];
    // The cube is 2 wide here; half a turn about z, then 3 along x and twice as big.
    j.nodes = [{ children: [1], translation: [3, 0, 0], scale: [2, 2, 2] }, { mesh: 0, rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], scale: [1, 2, 1] }];
  }, [bytes(q)]);
  const m = measure(glb);
  close(m.lo, [-1, -2, -2]); close(m.hi, [7, 2, 2]);
  const matrix = measure(cube((j) => { j.nodes[0].matrix = [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1]; }));
  close([...matrix.lo, ...matrix.hi], [4, -0.5, -0.5, 6, 0.5, 0.5]);
});

test('make3d measure: the colour is factor × COLOR_0 × the mean of the PNG', () => {
  assert.deepEqual(colors(cube()), ['white']);
  const tint = (type: number, a: Uint8Array | Uint16Array | Float32Array, width = 3): Uint8Array => cube((j) => {
    j.meshes[0].primitives[0].attributes.COLOR_0 = 2;
    j.accessors.push({ bufferView: 2, componentType: type, normalized: type !== 5126, count: 8, type: `VEC${width}` });
  }, [bytes(a)]);
  assert.deepEqual(colors(tint(5126, new Float32Array(Array(8).fill([1, 0, 0]).flat()))), ['red']);
  assert.deepEqual(colors(tint(5121, new Uint8Array(Array(8).fill([255, 0, 0, 255]).flat()), 4)), ['red']);
  assert.deepEqual(colors(tint(5123, new Uint16Array(Array(8).fill([0, 0, 0, 65535]).flat()), 4)), ['black']);
  const half = Uint8Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? 255 : i < 8 ? 255 : 0)); // half white, half black
  const textured = (factor: number[]): Uint8Array => cube((j) => {
    j.images = [{ bufferView: 2, mimeType: 'image/png' }]; j.textures = [{ source: 0 }];
    j.materials = [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, baseColorFactor: factor } }];
  }, [new Uint8Array(encodePng({ width: 2, height: 2, rgba: half }))]);
  assert.deepEqual(colors(textured([1, 1, 1, 1])), ['gray']);
  assert.deepEqual(colors(textured([1, 0, 0, 1])), ['red']);
});

test('make3d measure: what the contract cannot measure is refused, not passed', () => {
  const refuses = (over: (j: Any) => void, views: Uint8Array[] = []): void => assert.throws(() => measure(cube(over, views)), Unmeasured);
  refuses((j) => { j.extensionsUsed = ['KHR_draco_mesh_compression']; });
  refuses((j) => { j.extensionsRequired = ['EXT_meshopt_compression']; });
  refuses((j) => { j.nodes[0].skin = 0; });
  refuses((j) => { j.accessors[0].sparse = { count: 1 }; });
  refuses((j) => { j.images = [{ bufferView: 2, mimeType: 'image/jpeg' }]; j.textures = [{ source: 0 }]; j.materials[0].pbrMetallicRoughness = { baseColorTexture: { index: 0 } }; }, [new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]);
  refuses((j) => { j.accessors[1].count = 99; });
  assert.throws(() => measure(new Uint8Array(40)), Unmeasured);
  assert.throws(() => measure(cube((j) => { j.nodes = [{}]; })), Unmeasured);
});

test('make3d measure: a piece is triangles of one colour in one node that share corners', () => {
  const a = { color: 'red', at: [0, 0, 0], size: [1, 1, 1] };
  const kinds = (list: Block[], nodes?: Any[]): string[] => colors(boxes(list, nodes));
  // Side by side with shared corners: one piece in one node, two in two nodes, two in two colours.
  assert.deepEqual(kinds([a, { ...a, at: [1, 0, 0] }]), ['red']);
  assert.deepEqual(kinds([a, { ...a, at: [1, 0, 0], node: 1 }], [{}, {}]), ['red', 'red']);
  assert.deepEqual(kinds([a, { ...a, at: [1, 0, 0], color: 'blue' }]), ['blue', 'red']);
  // Shades with one name are one colour.
  assert.deepEqual(kinds([a, { ...a, at: [1, 0, 0], color: '#c03028' }]), ['red']);
  // Touching faces without a shared corner are two pieces.
  assert.deepEqual(kinds([a, { ...a, at: [1, 0.2, 0] }]), ['red', 'red']);
  // Under 0.05% of the surface is not counted, but is in the size.
  const m = measure(boxes([a, { color: 'blue', at: [0, 0.505, 0], size: [0.01, 0.01, 0.01] }]));
  assert.deepEqual([m.pieces.length, m.crumbs.length], [1, 1]);
  close(m.size, [1, 1.01, 1]);
});

// ---- judging ----

test('make3d measure: numbers within 5%, counts exact', () => {
  const red = (w: number): Block[] => [{ color: 'red', at: [0, 0, 0], size: [w, 0.5, 0.2] }];
  const size: Want[] = [{ k: 'size', axis: 'x', m: 1 }, { k: 'part', color: 'red', axis: 'x', m: 1 }, { k: 'part', color: 'red', axis: 'max', m: 1 }, { k: 'part', color: 'red', axis: 'min', m: 0.2 }];
  for (const [w, yes] of [[1, true], [1.049, true], [0.951, true], [1.06, false], [0.94, false]] as const) assert.deepEqual(ok(red(w), size), [yes, yes, yes, true], String(w));
  const three = [0, 1, 2].map((i) => ({ color: 'red', at: [i, 0, 0], size: [0.2, 0.2, 0.2] }));
  assert.deepEqual(ok(three, [count(3)]), [true]);
  assert.deepEqual(ok(three, [count(2)]), [false]);
  assert.deepEqual(ok(three, [count(4), { k: 'has', color: 'red' }, { k: 'has', color: 'blue' }]), [false, true, false]);
  // Each of many has the size; one that does not is enough to fail.
  assert.deepEqual(ok([...three, { color: 'red', at: [3, 0, 0], size: [0.3, 0.2, 0.2] }], [count(4), { k: 'part', color: 'red', axis: 'x', m: 0.2 }]), [true, false]);
  // Two that all but touch could be read as one.
  assert.deepEqual(ok([{ color: 'red', at: [0, 0, 0], size: [1, 1, 1] }, { color: 'red', at: [1.00001, 0, 0], size: [1, 1, 1] }], [count(2)]), [false]);
  // A move is not seen in a GLB.
  assert.deepEqual(ok(three, [{ k: 'move', how: 'spin', axis: 'x', colors: ['red'] }]), []);
});

test('make3d measure: above, below, left, right, back, front, sides, inside', () => {
  const ref = { color: 'blue', at: [0, 0, 0], size: [1, 1, 1] };
  const at = (...c: number[][]): Block[] => [ref, ...c.map((p) => ({ color: 'red', at: p, size: [0.1, 0.1, 0.1] }))];
  const of = { of: 'blue' };
  const sides: [string, number[]][] = [['above', [0, 1, 0]], ['below', [0, -1, 0]], ['left', [-1, 0, 0]], ['right', [1, 0, 0]], ['back', [0, 0, -1]], ['front', [0, 0, 1]]];
  for (const [word, dir] of sides) {
    const v = (k: number): number[] => dir.map((d) => d * k);
    assert.deepEqual(ok(at(v(0.6)), [place(word, of)]), [true], word);
    assert.deepEqual(ok(at(v(0.4)), [place(word, of)]), [false], word); // more than 5% short of the face
    assert.deepEqual(ok(at(v(-0.6)), [place(word, of)]), [false], word);
    assert.deepEqual(ok(at(v(0.6), v(0.3)), [count(2), place(word, of)]), [true, false], word);
    // A part of one made of two pieces, one of them on the wrong side.
    assert.deepEqual(ok(at(v(5), v(-0.6)), [place(word, of)]), [false], word);
  }
  assert.deepEqual(ok(at([-0.6, 0, 0], [0.6, 0, 0]), [count(2), place('sides', of)]), [true, true]);
  assert.deepEqual(ok(at([0.6, 0, 0], [0.6, 0.3, 0]), [count(2), place('sides', of)]), [true, false]);
  assert.deepEqual(ok(at([-0.6, 0, 0], [0.6, 0, 0], [0, 0.8, 0]), [count(3), place('sides', of)]), [true, false]);
  assert.deepEqual(ok(at([0.4, 0, 0]), [place('inside', of)]), [true]);
  assert.deepEqual(ok(at([0.6, 0, 0]), [place('inside', of)]), [false]);
  assert.deepEqual(ok(at([0, 0, 0]), [place('inside', { of: 'green' })]), [false]);
});

test('make3d measure: corners, row, ring', () => {
  const ref = { color: 'blue', at: [0, 0, 0], size: [1, 1, 1] };
  const at = (...c: number[][]): Block[] => [ref, ...c.map((p) => ({ color: 'red', at: p, size: [0.1, 0.1, 0.1] }))];
  const four = (x: number): number[][] => [[-x, -0.55, -x], [x, -0.55, -x], [-x, -0.55, x], [x, -0.55, x]];
  const corners = [count(4), place('corners', { of: 'blue' })];
  assert.deepEqual(ok(at(...four(0.4)), corners), [true, true]);
  assert.deepEqual(ok(at(...four(0.2)), corners), [true, false]);
  assert.deepEqual(ok(at([-0.4, 0, -0.4], [0.4, 0, -0.4], [-0.4, 0, 0.4], [0.4, 0.3, -0.4]), corners), [true, false]);

  const row = (...x: number[][]): boolean => ok(at(...x), [count(x.length), place('row', { axis: 'x' })])[1];
  assert.equal(row([-0.4, 0, 0], [0, 0, 0], [0.4, 0, 0]), true);
  assert.equal(row([-0.4, 0, 0], [0.05, 0, 0], [0.4, 0, 0]), true);
  assert.equal(row([-0.4, 0, 0], [0.2, 0, 0], [0.4, 0, 0]), false);
  assert.equal(row([-0.4, 0, 0], [0, 0.2, 0], [0.4, 0, 0]), false);
  assert.equal(row([0, 0, -0.4], [0, 0, 0.4]), false);
  // The order in the file does not matter.
  assert.equal(row([0.4, 0, 0], [-0.4, 0, 0], [0, 0, 0]), true);

  const ring = (deg: number[], far: number[] = deg.map(() => 0.8)): boolean => ok(at(...deg.map((d, i) => [Math.cos(d * Math.PI / 180) * far[i], 0, Math.sin(d * Math.PI / 180) * far[i]])), [count(deg.length), place('ring', { axis: 'y' })])[1];
  assert.equal(ring([10, 130, 250]), true);
  assert.equal(ring([250, 10, 130]), true);
  assert.equal(ring([0, 90, 180, 270]), true);
  assert.equal(ring([0, 60, 180, 270]), false);
  assert.equal(ring([0, 90, 180, 270], [0.8, 0.4, 0.8, 0.4]), false);
  assert.equal(ok(at([-0.4, 0, 0], [0, 0, 0], [0.4, 0, 0]), [count(3), place('ring', { axis: 'y' })])[1], false);
});

test('make3d measure: gaps is the widest gap left when every piece is joined to its nearest', () => {
  const a = { color: 'red', at: [0, 0, 0], size: [1, 1, 1] }, g = (...list: Block[]): number => gaps(measure(boxes(list)));
  assert.equal(g(a), 0);
  close([g(a, { color: 'blue', at: [0.9, 0.3, 0], size: [1, 0.2, 0.2] })], [0]); // one reaches into the other
  close([g(a, { color: 'blue', at: [1, 0.3, 0.1], size: [1, 0.2, 0.2] })], [0]); // faces touch
  close([g(a, { color: 'blue', at: [1.1, 0, 0], size: [1, 0.2, 0.2] })], [0.1 / 2.1]); // corner to face
  close([g(a, { color: 'blue', at: [2, 0, 0], size: [1, 1, 1] }, { color: 'green', at: [1, 0, 0], size: [0.8, 0.2, 0.2] })], [0.1 / 3]); // the one between bridges
  close([g(a, { color: 'blue', at: [1.3, 1.4, 0], size: [1, 1, 1] })], [0.5 / 2.4]); // edge to edge: 0.3 and 0.4
  // A crumb in the air is a piece in the air.
  assert.ok(g(a, { color: 'blue', at: [0, 0.6, 0], size: [0.01, 0.01, 0.01] }) > 0.08);
});
