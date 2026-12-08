// Makes the fixtures of tests/meshopt.test.ts with the official meshoptimizer encoder and decoder,
// which are never part of the engine (web/meshopt.ts is written from the specification):
//   examples/rock.meshopt.glb  rock.glb with its vertex and index data compressed (EXT_meshopt_compression,
//                              version 0): positions and uvs as they are, normals through the octahedral
//                              filter (8 bits), indices as triangles; the uncompressed buffer is a fallback
//                              buffer with no data, so the extension is required.
//   tests/meshopt.json         small streams from the encoder (vertex codec v0 and v1, every filter, both
//                              index codecs) and what the official decoder makes of them.
// Install the package outside the repository and give its folder:
//   npm i --prefix /tmp/mo meshoptimizer@1.2.0
//   node scripts/meshopt.ts /tmp/mo/node_modules/meshoptimizer
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { splitGlb } from '../web/gltf.ts';

const pkg = process.argv[2];
if (!pkg) throw new Error('usage: node scripts/meshopt.ts PATH/TO/node_modules/meshoptimizer');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
const { MeshoptEncoder: E } = await import(pathToFileURL(join(pkg, 'meshopt_encoder.js')).href);
const { MeshoptDecoder: D } = await import(pathToFileURL(join(pkg, 'meshopt_decoder.mjs')).href);
await E.ready;
await D.ready;
const decoded = (enc: Uint8Array, count: number, stride: number, mode: string, filter = 'NONE'): Uint8Array => {
  const out = new Uint8Array(count * stride);
  D.decodeGltfBuffer(out, count, stride, enc, mode, filter);
  return out;
};
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

// --- rock.meshopt.glb ---
const { json, bin } = splitGlb(new Uint8Array(readFileSync(join(ROOT, 'examples/rock.glb'))));
const viewOf = (i: number): Uint8Array => bin!.slice(json.bufferViews[i].byteOffset ?? 0, (json.bufferViews[i].byteOffset ?? 0) + json.bufferViews[i].byteLength);
const prim = json.meshes[0].primitives[0], acc = json.accessors;
const [pos, nor, uv, idx] = [prim.attributes.POSITION, prim.attributes.NORMAL, prim.attributes.TEXCOORD_0, prim.indices].map((a: number) => acc[a]);
const n = pos.count;
if ([pos, nor, uv].some((a) => a.componentType !== 5126 || a.byteOffset || a.count !== n) || idx.componentType !== 5123) throw new Error('rock.glb is not laid out as this script expects');
// Normals: four signed bytes, octahedral; the official decoder's bytes are what a reader must get (within one).
const normals = new Float32Array(n * 4), raw = new Float32Array(viewOf(nor.bufferView).buffer);
for (let i = 0; i < n; i++) normals.set([raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2], 0], i * 4);
const streams = [
  { view: pos.bufferView, data: viewOf(pos.bufferView), count: n, stride: 12, mode: 'ATTRIBUTES' },
  { view: nor.bufferView, data: E.encodeFilterOct(normals, n, 4, 8) as Uint8Array, count: n, stride: 4, mode: 'ATTRIBUTES', filter: 'OCTAHEDRAL' },
  { view: uv.bufferView, data: viewOf(uv.bufferView), count: n, stride: 8, mode: 'ATTRIBUTES' },
  { view: idx.bufferView, data: viewOf(idx.bufferView), count: idx.count, stride: 2, mode: 'TRIANGLES' },
];
const pad4 = (b: Uint8Array): Uint8Array => { const o = new Uint8Array((b.length + 3) & ~3); o.set(b); return o; };
const image = pad4(viewOf(json.images[0].bufferView));
const chunks: Uint8Array[] = [image];
let packed = image.length, fallback = 0;
json.bufferViews[json.images[0].bufferView] = { buffer: 0, byteOffset: 0, byteLength: json.bufferViews[json.images[0].bufferView].byteLength };
for (const s of streams) {
  const enc: Uint8Array = s.mode === 'TRIANGLES' ? E.encodeIndexBuffer(s.data, s.count, s.stride) : E.encodeVertexBufferLevel(s.data, s.count, s.stride, 2, 0);
  const back = decoded(enc, s.count, s.stride, s.mode, s.filter);
  if (s.mode === 'ATTRIBUTES' && !s.filter && !same(back, s.data)) throw new Error(`view ${s.view} does not come back as it was`);
  if (s.mode === 'TRIANGLES') {
    // The encoder may start a triangle at another corner (same winding); the reader's triangles are compared that way too.
    const a = new Uint16Array(back.buffer), b = new Uint16Array(s.data.buffer.slice(s.data.byteOffset, s.data.byteOffset + s.data.length));
    for (let t = 0; t < a.length; t += 3) if (![0, 1, 2].some((r) => [0, 1, 2].every((k) => a[t + k] === b[t + ((k + r) % 3)]))) throw new Error(`triangle ${t / 3} changed`);
  }
  const v = json.bufferViews[s.view];
  json.bufferViews[s.view] = {
    buffer: 1, byteOffset: fallback, byteLength: s.count * s.stride, ...(s.mode === 'ATTRIBUTES' ? { byteStride: s.stride } : {}), target: v.target,
    extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: packed, byteLength: enc.length, byteStride: s.stride, mode: s.mode, ...(s.filter ? { filter: s.filter } : {}), count: s.count } },
  };
  chunks.push(pad4(enc));
  packed += pad4(enc).length;
  fallback += (s.count * s.stride + 3) & ~3;
}
Object.assign(nor, { componentType: 5120, normalized: true });
json.buffers = [{ byteLength: packed }, { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } }];
json.extensionsUsed = [...(json.extensionsUsed ?? []), 'EXT_meshopt_compression'];
json.extensionsRequired = [...(json.extensionsRequired ?? []), 'EXT_meshopt_compression'];
json.asset.generator = `kiln scripts/meshopt.ts (meshoptimizer ${version})`;
const text = new TextEncoder().encode(JSON.stringify(json));
const head = new Uint8Array((text.length + 3) & ~3).fill(0x20);
head.set(text);
const glb = new Uint8Array(12 + 8 + head.length + 8 + packed), view = new DataView(glb.buffer);
view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, glb.length, true);
view.setUint32(12, head.length, true); view.setUint32(16, 0x4e4f534a, true); glb.set(head, 20);
view.setUint32(20 + head.length, packed, true); view.setUint32(24 + head.length, 0x004e4942, true);
let at = 28 + head.length;
for (const c of chunks) { glb.set(c, at); at += c.length; }
writeFileSync(join(ROOT, 'examples/rock.meshopt.glb'), glb);

// --- meshopt.json: one small stream of each kind ---
let seed = 7;
const rnd = (): number => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
const vectors: any[] = [];
const vertex = (name: string, data: Uint8Array, count: number, stride: number, codec: number, level = 2, filter = 'NONE'): void => {
  const enc: Uint8Array = E.encodeVertexBufferLevel(data, count, stride, level, codec);
  const out = decoded(enc, count, stride, 'ATTRIBUTES', filter);
  if (filter === 'NONE' && !same(out, data)) throw new Error(`${name} does not come back as it was`);
  vectors.push({ name, mode: 'ATTRIBUTES', filter, khr: codec === 1, count, stride, src: b64(enc), out: b64(out) });
};
const floats = (count: number, stride: number): Uint8Array => {
  const f = new Float32Array((count * stride) / 4);
  for (let i = 0; i < f.length; i++) f[i] = Math.sin(i * 0.05) * 10 + (i % (stride / 4));
  return new Uint8Array(f.buffer);
};
const shorts = (count: number, stride: number): Uint8Array => new Uint8Array(Uint16Array.from({ length: (count * stride) / 2 }, (_, i) => (i * 37 + (i % 3) * 1000) & 0xffff).buffer);
const noise = (count: number, stride: number): Uint8Array => Uint8Array.from({ length: count * stride }, (_, i) => (i % stride < 4 ? rnd() * 256 : i % stride < 8 ? 9 : i >> 4));
vertex('v0 floats, two blocks', floats(260, 4), 260, 4, 0);
vertex('v0 noise', noise(40, 12), 40, 12, 0, 3);
vertex('v0 one element', floats(1, 4), 1, 4, 0);
vertex('v1 floats', floats(70, 16), 70, 16, 1, 3);
vertex('v1 shorts (32-bit XOR, rotated)', shorts(100, 16), 100, 16, 1, 3);
vertex('v1 noise', noise(50, 12), 50, 12, 1, 2);
vertex('v1 level 0', floats(33, 12), 33, 12, 1, 0);
const unit = (count: number, w: number): Float32Array => {
  const f = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const q = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, w ? rnd() - 0.5 : 0], l = Math.hypot(...q);
    f.set(w ? q.map((x) => x / l) : [q[0] / l, q[1] / l, q[2] / l, rnd() < 0.5 ? -1 : 1], i * 4);
  }
  return f;
};
for (const [stride, bits] of [[4, 8], [8, 12]]) vertex(`octahedral ${stride} bytes, ${bits} bits`, E.encodeFilterOct(unit(40, 0), 40, stride, bits), 40, stride, 0, 2, 'OCTAHEDRAL');
vertex('quaternion 12 bits', E.encodeFilterQuat(unit(40, 1), 40, 8, 12), 40, 8, 0, 2, 'QUATERNION');
const spread = Float32Array.from({ length: 120 }, () => (rnd() - 0.5) * 1000);
vertex('exponential, shared per vector', E.encodeFilterExp(spread, 40, 12, 15, 'SharedVector'), 40, 12, 0, 2, 'EXPONENTIAL');
vertex('exponential, 23 bits', E.encodeFilterExp(spread, 30, 16, 23, 'Separate'), 30, 16, 0, 2, 'EXPONENTIAL');
const rgba = Float32Array.from({ length: 160 }, () => rnd());
for (const [stride, bits] of [[4, 6], [8, 12]]) vertex(`color ${stride} bytes, ${bits} bits`, E.encodeFilterColor(rgba, 40, stride, bits), 40, stride, 1, 2, 'COLOR');
const tri = Uint32Array.from({ length: 90 }, (_, i) => (i % 3 === 0 ? i >> 1 : Math.floor(rnd() * (i + 3))));
for (const [stride, codec, mode] of [[2, 'encodeIndexBuffer', 'TRIANGLES'], [4, 'encodeIndexBuffer', 'TRIANGLES'], [2, 'encodeIndexSequence', 'INDICES'], [4, 'encodeIndexSequence', 'INDICES']] as const) {
  const data = stride === 4 ? new Uint8Array(tri.buffer.slice(0)) : new Uint8Array(Uint16Array.from(tri).buffer);
  const enc: Uint8Array = E[codec](data, tri.length, stride);
  const out = decoded(enc, tri.length, stride, mode);
  if (mode === 'INDICES' && !same(out, data)) throw new Error('index sequence does not come back as it was');
  vectors.push({ name: `${mode.toLowerCase()} ${stride * 8}-bit`, mode, filter: 'NONE', khr: false, count: tri.length, stride, src: b64(enc), out: b64(out) });
}
const doc = { _: `Made by scripts/meshopt.ts with meshoptimizer ${version}: streams from its encoder, and what its decoder makes of them (out).`, vectors };
writeFileSync(join(ROOT, 'tests/meshopt.json'), JSON.stringify(doc, null, 1) + '\n');
console.log(`ok wrote examples/rock.meshopt.glb (${glb.length} bytes) tests/meshopt.json (${vectors.length} streams) with meshoptimizer ${version}`);
