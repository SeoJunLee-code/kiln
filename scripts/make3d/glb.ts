// Writes pieces as one GLB: a node for each piece, a material for each colour, flat normals.
import type { Mesh, V3 } from './shapes.ts';

const linear = (c: number): number => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
/** '#rrggbb' (sRGB) as glTF's linear factors. */
export const factor = (hex: string): number[] => [1, 3, 5].map((i) => Math.round(linear(parseInt(hex.slice(i, i + 2), 16) / 255) * 1e6) / 1e6);

export function glb(pieces: { color: string; mesh: Mesh }[], origin: V3 = [0, 0, 0]): Uint8Array {
  const colors = [...new Set(pieces.map((p) => p.color))], bin: number[][] = [], accessors: object[] = [], views: object[] = [];
  let at = 0;
  const f32 = new Float32Array(1), put = (data: number[], bounds: boolean): number => {
    const v = data.map((x) => { f32[0] = x; return f32[0]; }), n = v.length / 3;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    v.forEach((x, i) => { const a = i % 3; if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x; });
    views.push({ buffer: 0, byteOffset: at, byteLength: v.length * 4, target: 34962 });
    accessors.push({ bufferView: views.length - 1, componentType: 5126, count: n, type: 'VEC3', ...(bounds ? { min: lo, max: hi } : {}) });
    bin.push(v); at += v.length * 4;
    return accessors.length - 1;
  };
  const meshes = pieces.map(({ color, mesh }) => {
    const pos: number[] = [], nor: number[] = [];
    for (let i = 0; i < mesh.idx.length; i += 3) {
      const t = [0, 1, 2].map((k) => [0, 1, 2].map((a) => mesh.pos[mesh.idx[i + k] * 3 + a] - origin[a]));
      const u = t[1].map((x, a) => x - t[0][a]), v = t[2].map((x, a) => x - t[0][a]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
      for (const p of t) { pos.push(...p); nor.push(n[0] / l, n[1] / l, n[2] / l); }
    }
    return { primitives: [{ attributes: { POSITION: put(pos, true), NORMAL: put(nor, false) }, material: colors.indexOf(color) }] };
  });
  const json = {
    asset: { version: '2.0', generator: 'kiln make3d' }, scene: 0, scenes: [{ nodes: pieces.map((_, i) => i) }],
    nodes: pieces.map((_, i) => ({ mesh: i })), meshes,
    materials: colors.map((c) => ({ pbrMetallicRoughness: { baseColorFactor: [...factor(c), 1], metallicFactor: 0, roughnessFactor: 0.8 } })),
    accessors, bufferViews: views, buffers: [{ byteLength: at }],
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - text.length % 4) % 4;
  if (pad) { const t = new Uint8Array(text.length + pad).fill(32); t.set(text); text = t; }
  const out = new Uint8Array(28 + text.length + at), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, text.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  let o = 20 + text.length;
  dv.setUint32(o, at, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const v of bin) for (const x of v) { dv.setFloat32(o, x, true); o += 4; }
  return out;
}
