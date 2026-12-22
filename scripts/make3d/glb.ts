// Closed solids -> one self-contained GLB (1 = 1 m, y up). Every solid is a node of its own, so two that
// touch are still two pieces; a colour is a material (sRGB name -> linear baseColorFactor). The bytes come
// from the numbers alone: no clock, no random, and only + - * / and sqrt, which every OS rounds the same.
import { COLORS } from './spec.ts';

/** One piece. One of a part's `count` is one solid. What the spec does not name (a joint) has no `part` and a colour the spec does not use. */
export interface Solid { part?: number; color: string; positions: number[]; triangles: number[] }

/** Faces that meet at less than this are one curved face: their normals are blended (cos 35 degrees). */
const SMOOTH = 0.819;

/** sRGB bytes to the linear values glTF keeps, from the standard's curve, to six places. */
const linear = (hex: string): number[] => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return Math.round((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * 1e6) / 1e6;
});

/** A solid's corners with a normal each: a corner is kept once for each smooth face it is on. */
function corners(s: Solid): { pos: Float32Array; nor: Float32Array; idx: Uint32Array } {
  const p = Float32Array.from(s.positions), n = s.triangles.length / 3;
  const face: number[][] = [], at = new Map<number, number[]>();
  for (let f = 0; f < n; f++) {
    const [a, b, c] = [0, 1, 2].map((k) => s.triangles[f * 3 + k] * 3);
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    face.push([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    for (const i of [a, b, c]) { const l = at.get(i / 3); if (l) l.push(f); else at.set(i / 3, [f]); }
  }
  const len = (v: number[]): number => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  const unit = face.map((v) => v.map((x) => x / len(v)));
  const pos: number[] = [], nor: number[] = [], idx: number[] = [], seen = new Map<string, number>();
  for (let f = 0; f < n; f++) for (let k = 0; k < 3; k++) {
    const i = s.triangles[f * 3 + k], sum = [0, 0, 0];
    for (const g of at.get(i)!) {
      if (g !== f && unit[g][0] * unit[f][0] + unit[g][1] * unit[f][1] + unit[g][2] * unit[f][2] < SMOOTH) continue;
      for (let a = 0; a < 3; a++) sum[a] += face[g][a];
    }
    const l = len(sum), m = sum.map((x) => Math.round((x / l) * 1e6) / 1e6 + 0);
    const key = `${i} ${m.join(' ')}`;
    let id = seen.get(key);
    if (id === undefined) { seen.set(key, id = pos.length / 3); pos.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); nor.push(...m.map((x) => x / len(m))); }
    idx.push(id);
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx) };
}

export function writeGlb(solids: Solid[]): Uint8Array {
  const colors: string[] = [];
  for (const s of solids) if (!colors.includes(s.color)) colors.push(s.color);
  const chunks: { at: number; data: Float32Array | Uint32Array }[] = [], bufferViews: object[] = [], accessors: object[] = [], meshes: object[] = [];
  let size = 0;
  const view = (data: Float32Array | Uint32Array, target: number): number => {
    chunks.push({ at: size, data });
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.length * 4, target });
    size += data.length * 4;
    return bufferViews.length - 1;
  };
  for (const s of solids) {
    const { pos, nor, idx } = corners(s), min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    pos.forEach((v, i) => { const a = i % 3; if (v < min[a]) min[a] = v; if (v > max[a]) max[a] = v; });
    const a = accessors.length;
    accessors.push(
      { bufferView: view(pos, 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max },
      { bufferView: view(nor, 34962), componentType: 5126, count: nor.length / 3, type: 'VEC3' },
      { bufferView: view(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' },
    );
    meshes.push({ primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, indices: a + 2, material: colors.indexOf(s.color) }] });
  }
  const json = {
    asset: { version: '2.0', generator: 'kiln make3d' },
    scene: 0, scenes: [{ nodes: solids.map((_, i) => i) }],
    nodes: solids.map((_, i) => ({ mesh: i })),
    materials: colors.map((c) => ({ name: c, pbrMetallicRoughness: { baseColorFactor: [...linear(COLORS[c]), 1], metallicFactor: 0, roughnessFactor: 0.8 } })),
    meshes, accessors, bufferViews, buffers: [{ byteLength: size }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json)), pad = (4 - (text.length % 4)) % 4;
  const out = new Uint8Array(12 + 8 + text.length + pad + 8 + size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, text.length + pad, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20); out.fill(0x20, 20 + text.length, 20 + text.length + pad);
  const bin = 20 + text.length + pad;
  dv.setUint32(bin, size, true); dv.setUint32(bin + 4, 0x004e4942, true);
  for (const { at, data } of chunks) for (let i = 0; i < data.length; i++) {
    if (data instanceof Float32Array) dv.setFloat32(bin + 8 + at + i * 4, data[i], true); else dv.setUint32(bin + 8 + at + i * 4, data[i], true);
  }
  return out;
}
