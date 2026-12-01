// Makes game/hero.glb: a blocky skinned figure with three animations, idle, run and jump.
//   node proof/standard/hero-model.ts
// Generated from numbers, not downloaded, so its origin is this file. It stands in for the
// spec's "character made in another 3D tool" until such a file is chosen (see PLAN.ko.md):
// the bone names and clip names are the ones a replacement must keep.
//
// Every vertex follows one bone with full weight, so the figure moves like a jointed toy.
// The model faces +z; its eyes are a dark band on the front of the head.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('./game/hero.glb', import.meta.url));

// Bones: name, parent (index or -1), translation from the parent. Rest positions in model space follow.
const BONES: [string, number, number[]][] = [
  ['hips', -1, [0, 0.95, 0]],
  ['torso', 0, [0, 0.15, 0]],
  ['head', 1, [0, 0.55, 0]],
  ['arm_l', 1, [0.32, 0.45, 0]],
  ['arm_r', 1, [-0.32, 0.45, 0]],
  ['leg_l', 0, [0.12, -0.05, 0]],
  ['leg_r', 0, [-0.12, -0.05, 0]],
];
const rest = BONES.map(() => [0, 0, 0]);
BONES.forEach(([, parent, t], i) => { rest[i] = parent < 0 ? t : rest[parent].map((v, k) => v + t[k]); });
const bone = (name: string): number => BONES.findIndex((b) => b[0] === name);

// Parts: a box from lo to hi (model space, at rest), the bone it follows, its material.
const PARTS: [number[], number[], string, string][] = [
  [[0.03, 0, -0.1], [0.23, 0.9, 0.1], 'leg_l', 'pants'],
  [[-0.23, 0, -0.1], [-0.03, 0.9, 0.1], 'leg_r', 'pants'],
  [[0.03, 0, 0.1], [0.23, 0.08, 0.2], 'leg_l', 'boots'],
  [[-0.23, 0, 0.1], [-0.03, 0.08, 0.2], 'leg_r', 'boots'],
  [[-0.26, 0.9, -0.14], [0.26, 1.56, 0.14], 'torso', 'shirt'],
  [[-0.2, 1.0, -0.26], [0.2, 1.45, -0.14], 'torso', 'pack'],
  [[0.27, 0.95, -0.07], [0.39, 1.56, 0.07], 'arm_l', 'shirt'],
  [[-0.39, 0.95, -0.07], [-0.27, 1.56, 0.07], 'arm_r', 'shirt'],
  [[0.27, 0.86, -0.06], [0.39, 0.95, 0.06], 'arm_l', 'skin'],
  [[-0.39, 0.86, -0.06], [-0.27, 0.95, 0.06], 'arm_r', 'skin'],
  [[-0.17, 1.58, -0.17], [0.17, 1.92, 0.17], 'head', 'skin'],
  [[-0.13, 1.71, 0.17], [0.13, 1.77, 0.19], 'head', 'eyes'],
  [[-0.19, 1.88, -0.19], [0.19, 1.98, 0.19], 'head', 'hat'],
];
const MATERIALS: Record<string, [number[], number]> = {
  shirt: [[0.13, 0.55, 0.62, 1], 0.7], pants: [[0.16, 0.2, 0.36, 1], 0.8], boots: [[0.28, 0.17, 0.1, 1], 0.6],
  skin: [[0.93, 0.74, 0.6, 1], 0.6], eyes: [[0.05, 0.05, 0.08, 1], 0.3], hat: [[0.85, 0.3, 0.2, 1], 0.7], pack: [[0.55, 0.4, 0.2, 1], 0.8],
};

// --- the binary and its description ---
const json: any = { asset: { version: '2.0', generator: 'kiln proof/standard/hero-model.ts' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [], skins: [], animations: [] };
const chunks: Buffer[] = [];
let length = 0;
function view(bytes: Buffer, target?: number): number {
  const pad = (4 - (length % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad; }
  json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...(target ? { target } : {}) });
  chunks.push(bytes);
  length += bytes.length;
  return json.bufferViews.length - 1;
}
function accessor(a: object): number { json.accessors.push(a); return json.accessors.length - 1; }
function floats(values: number[], type: string, target?: number, bounds = false): number {
  const size = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type]!;
  const a: any = { bufferView: view(Buffer.from(new Float32Array(values).buffer), target), componentType: 5126, count: values.length / size, type };
  if (bounds) {
    a.min = [...Array(size)].map((_, k) => Math.min(...values.filter((_, i) => i % size === k)));
    a.max = [...Array(size)].map((_, k) => Math.max(...values.filter((_, i) => i % size === k)));
  }
  return accessor(a);
}

// One primitive per material: every part of that material, as boxes with flat faces.
const FACES = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
const primitives: object[] = [];
for (const [name, [color, rough]] of Object.entries(MATERIALS)) {
  json.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: rough } });
  const pos: number[] = [], normal: number[] = [], joints: number[] = [], weights: number[] = [], index: number[] = [];
  for (const [lo, hi, b, m] of PARTS) {
    if (m !== name) continue;
    for (const n of FACES) {
      const axis = n.findIndex((v) => v !== 0), u = (axis + 1) % 3, v = (axis + 2) % 3, base = pos.length / 3;
      for (const [su, sv] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = [0, 0, 0];
        p[axis] = n[axis] > 0 ? hi[axis] : lo[axis];
        p[u] = su ? hi[u] : lo[u];
        p[v] = sv ? hi[v] : lo[v];
        pos.push(...p); normal.push(...n); joints.push(bone(b), 0, 0, 0); weights.push(1, 0, 0, 0);
      }
      // Counter-clockwise seen from outside: u x v points along the axis, so flip for a negative face.
      index.push(...(n[axis] > 0 ? [base, base + 1, base + 2, base, base + 2, base + 3] : [base, base + 2, base + 1, base, base + 3, base + 2]));
    }
  }
  const attributes = {
    POSITION: floats(pos, 'VEC3', 34962, true),
    NORMAL: floats(normal, 'VEC3', 34962),
    JOINTS_0: accessor({ bufferView: view(Buffer.from(Uint8Array.from(joints).buffer), 34962), componentType: 5121, count: joints.length / 4, type: 'VEC4' }),
    WEIGHTS_0: floats(weights, 'VEC4', 34962),
  };
  const indices = accessor({ bufferView: view(Buffer.from(Uint16Array.from(index).buffer), 34963), componentType: 5123, count: index.length, type: 'SCALAR' });
  primitives.push({ attributes, indices, material: json.materials.length - 1 });
}
json.meshes.push({ name: 'hero', primitives });

// Nodes: the bones first (their indices are the joint numbers), then the mesh, then a root.
BONES.forEach(([name, , t]) => json.nodes.push({ name, translation: t }));
BONES.forEach(([, parent], i) => { if (parent >= 0) (json.nodes[parent].children ??= []).push(i); });
const inverse = rest.flatMap((p) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1]);
json.skins.push({ name: 'rig', joints: BONES.map((_, i) => i), skeleton: 0, inverseBindMatrices: floats(inverse, 'MAT4') });
json.nodes.push({ name: 'body', mesh: 0, skin: 0 });
json.nodes.push({ name: 'hero', children: [0, BONES.length] });
json.scenes[0].nodes.push(json.nodes.length - 1);

// --- animations: keys in seconds; rotations about one axis, in degrees ---
const turn = (axis: number, deg: number): number[] => {
  const q = [0, 0, 0, Math.cos((deg * Math.PI) / 360)];
  q[axis] = Math.sin((deg * Math.PI) / 360);
  return q;
};
type Track = [string, 'rotation' | 'translation', number[][]];
function clip(name: string, times: number[], tracks: Track[]): void {
  const input = floats(times, 'SCALAR', undefined, true);
  const samplers: object[] = [], channels: object[] = [];
  for (const [b, path, keys] of tracks) {
    samplers.push({ input, output: floats(keys.flat(), path === 'rotation' ? 'VEC4' : 'VEC3'), interpolation: 'LINEAR' });
    channels.push({ sampler: samplers.length - 1, target: { node: bone(b), path } });
  }
  json.animations.push({ name, samplers, channels });
}
const X = 0, Z = 2, hips = BONES[0][2];
const lift = (dy: number): number[] => [hips[0], hips[1] + dy, hips[2]];
// Running: legs and arms swing against each other, the hips bob twice a stride, the body leans in.
clip('run', [0, 0.15, 0.3, 0.45, 0.6], [
  ['leg_l', 'rotation', [-40, 0, 40, 0, -40].map((d) => turn(X, d))],
  ['leg_r', 'rotation', [40, 0, -40, 0, 40].map((d) => turn(X, d))],
  ['arm_l', 'rotation', [35, 0, -35, 0, 35].map((d) => turn(X, d))],
  ['arm_r', 'rotation', [-35, 0, 35, 0, -35].map((d) => turn(X, d))],
  ['torso', 'rotation', [10, 10, 10, 10, 10].map((d) => turn(X, d))],
  ['hips', 'translation', [0, 0.05, 0, 0.05, 0].map(lift)],
]);
// Standing: a slow breath and arms that hang a little away from the body.
clip('idle', [0, 1, 2], [
  ['hips', 'translation', [0, -0.015, 0].map(lift)],
  ['arm_l', 'rotation', [6, 9, 6].map((d) => turn(Z, d))],
  ['arm_r', 'rotation', [-6, -9, -6].map((d) => turn(Z, d))],
  ['head', 'rotation', [0, 3, 0].map((d) => turn(X, d))],
]);
// In the air: knees up and arms out, held.
clip('jump', [0, 0.25, 0.5], [
  ['leg_l', 'rotation', [-50, -55, -50].map((d) => turn(X, d))],
  ['leg_r', 'rotation', [-15, -20, -15].map((d) => turn(X, d))],
  ['arm_l', 'rotation', [65, 70, 65].map((d) => turn(Z, d))],
  ['arm_r', 'rotation', [-65, -70, -65].map((d) => turn(Z, d))],
]);

// --- one .glb file ---
const pad = (4 - (length % 4)) % 4;
const bin = Buffer.concat([...chunks, Buffer.alloc(pad)]);
json.buffers = [{ byteLength: bin.length }];
let text = Buffer.from(JSON.stringify(json));
text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
const head = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + text.length + 8 + bin.length, 8);
jsonHead.writeUInt32LE(text.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4);
binHead.writeUInt32LE(bin.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
writeFileSync(OUT, Buffer.concat([head, jsonHead, text, binHead, bin]));
console.log(`wrote ${OUT} (${12 + 8 + text.length + 8 + bin.length} bytes)`);
