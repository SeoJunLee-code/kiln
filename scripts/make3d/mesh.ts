// The shapes make3d draws a piece with, each one closed surface with its faces outward, and the GLB
// they go into: one node for each piece, one material for each colour, flat normals.
import type { Shape, V3 } from './layout.ts';
import type { Color } from './spec.ts';

/** Triangles, 9 numbers each. */
export type Mesh = number[];

/** Faces given as corner loops (counter-clockwise from outside), as triangles. */
function faces(at: V3[], loops: number[][]): Mesh {
  const out: Mesh = [];
  for (const l of loops) for (let k = 1; k + 1 < l.length; k++) out.push(...at[l[0]], ...at[l[k]], ...at[l[k + 1]]);
  return out;
}
/** Local (u, v, w) to x, y, z where w runs along `axis`; a right-handed turn, so faces stay outward. */
const lay = (axis: number, u: number, v: number, w: number): V3 => (axis === 0 ? [w, u, v] : axis === 1 ? [v, w, u] : [u, v, w]);
const sizeIn = (axis: number, s: V3): V3 => (axis === 0 ? [s[1], s[2], s[0]] : axis === 1 ? [s[2], s[0], s[1]] : s);

/** A closed outline (counter-clockwise, seen from +w, star-shaped about 0) drawn out along `axis`. */
function prism(axis: number, line: [number, number][], h: number): Mesh {
  const n = line.length, at: V3[] = [];
  for (const [u, v] of line) at.push(lay(axis, u, v, -h / 2));
  for (const [u, v] of line) at.push(lay(axis, u, v, h / 2));
  at.push(lay(axis, 0, 0, -h / 2), lay(axis, 0, 0, h / 2));
  const loops: number[][] = [];
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; loops.push([k, j, n + j, n + k], [2 * n, j, k], [2 * n + 1, n + k, n + j]); }
  return faces(at, loops);
}

export function box(s: V3): Mesh {
  const [a, b, c] = s.map((v) => v / 2);
  return faces([[-a, -b, -c], [a, -b, -c], [a, b, -c], [-a, b, -c], [-a, -b, c], [a, -b, c], [a, b, c], [-a, b, c]],
    [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]]);
}

/** A round piece that touches all six sides of its box; `teeth`: notched, so that its turning is seen. */
export function round(axis: number, s: V3, teeth = false): Mesh {
  const [a, b, h] = sizeIn(axis, s), n = teeth ? 32 : 24, line: [number, number][] = [];
  // Eight teeth, each a quarter turn of 32 steps; a tooth's middle is on each axis, so the box is reached.
  for (let k = 0; k < n; k++) { const t = 2 * Math.PI * k / n, r = teeth && k % 4 === 2 ? 0.84 : 1; line.push([Math.cos(t) * r * a / 2, Math.sin(t) * r * b / 2]); }
  return prism(axis, line, h);
}

/** A box with a hollow open on +`axis` (`through`: on both ends), its walls `wall` thick. */
export function shell(axis: number, s: V3, wall: number, through: boolean): Mesh {
  const [a, b, c] = sizeIn(axis, s).map((v) => v / 2), t = Math.min(wall, a * 0.9, b * 0.9), floor = through ? -c : -c + Math.min(wall, c);
  const ring = (u: number, v: number, w: number): V3[] => [lay(axis, -u, -v, w), lay(axis, u, -v, w), lay(axis, u, v, w), lay(axis, -u, v, w)];
  const at = [...ring(a, b, -c), ...ring(a, b, c), ...ring(a - t, b - t, floor), ...ring(a - t, b - t, c)], loops: number[][] = [];
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    loops.push([k, j, 4 + j, 4 + k], [4 + k, 4 + j, 12 + j, 12 + k], [8 + j, 8 + k, 12 + k, 12 + j]);
    if (through) loops.push([j, k, 8 + k, 8 + j]);
  }
  if (!through) loops.push([3, 2, 1, 0], [8, 9, 10, 11]);
  return faces(at, loops);
}

/** A bar from p to q, `t` thick, square across. */
export function bar(p: V3, q: V3, t: number): Mesh {
  const d = [0, 1, 2].map((k) => q[k] - p[k]) as V3, l = Math.hypot(...d);
  const w = d.map((v) => v / l) as V3, k = w.map(Math.abs).indexOf(Math.min(...w.map(Math.abs))), e: V3 = [0, 0, 0];
  e[k] = 1;
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u0 = cross(e, w), ul = Math.hypot(...u0), u = u0.map((v) => v / ul) as V3, v = cross(w, u), h = t / 2;
  const at: V3[] = [];
  for (const o of [p, q]) for (const [a, b] of [[-h, -h], [h, -h], [h, h], [-h, h]]) at.push([0, 1, 2].map((i) => o[i] + u[i] * a + v[i] * b) as V3);
  return faces(at, [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [2, 3, 7, 6], [0, 4, 7, 3], [1, 2, 6, 5]]);
}

export function shapeMesh(shape: Shape, s: V3): Mesh {
  if (shape.k === 'round') return round(shape.axis, s, shape.teeth);
  if (shape.k === 'shell') return shell(shape.open, s, shape.wall, shape.through);
  if (shape.k === 'box') return box(s);
  // A blade: a box along its arm, turned in the plane of the ring; its box around is what the layout gave.
  const [, , h] = sizeIn(shape.axis, s), c = Math.cos(shape.angle), n = Math.sin(shape.angle), l = shape.len / 2, w = shape.wide / 2;
  const line = ([[-l, -w], [l, -w], [l, w], [-l, w]] as [number, number][]).map(([a, b]) => [a * c - b * n, a * n + b * c] as [number, number]);
  return prism(shape.axis, line, h);
}

export const moved = (m: Mesh, by: V3): Mesh => m.map((v, i) => v + by[i % 3]);

/**
 * The factor each colour is written with. glTF says baseColorFactor is linear light; some readers take
 * it as it is. Each of these reads as its name either way (they are not the exact palette colour).
 */
export const FACTOR: Record<Color, V3> = {
  black: [0.01, 0.01, 0.01], white: [1, 1, 1], gray: [0.35, 0.35, 0.35], red: [1, 0, 0], orange: [1, 0.4, 0.05], yellow: [0.95, 0.75, 0],
  green: [0, 0.45, 0], blue: [0, 0.15, 0.9], purple: [0.35, 0, 0.65], pink: [0.9, 0.2, 0.5], brown: [0.45, 0.15, 0.05],
};

export interface Node { name: string; color: Color; mesh: Mesh }

/** A binary glTF of these pieces, each a node of its own. */
export function glb(nodes: Node[]): Uint8Array {
  const colors = [...new Set(nodes.map((n) => n.color))], data: number[] = [], accessors: object[] = [], views: object[] = [], meshes: object[] = [];
  let at = 0;
  for (const n of nodes) {
    const m = Float32Array.from(n.mesh), count = m.length / 3, normal: number[] = [];
    for (let t = 0; t < m.length; t += 9) {
      const u = [m[t + 3] - m[t], m[t + 4] - m[t + 1], m[t + 5] - m[t + 2]], v = [m[t + 6] - m[t], m[t + 7] - m[t + 1], m[t + 8] - m[t + 2]];
      const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1;
      for (let k = 0; k < 3; k++) normal.push(c[0] / l, c[1] / l, c[2] / l);
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    m.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
    const a = accessors.length;
    accessors.push({ bufferView: a, componentType: 5126, count, type: 'VEC3', min: lo, max: hi }, { bufferView: a + 1, componentType: 5126, count, type: 'VEC3' });
    for (const part of [m, normal]) { for (const v of part) data.push(v); views.push({ buffer: 0, byteOffset: at, byteLength: count * 12, target: 34962 }); at += count * 12; }
    meshes.push({ name: n.name, primitives: [{ attributes: { POSITION: a, NORMAL: a + 1 }, material: colors.indexOf(n.color) }] });
  }
  const json = {
    asset: { version: '2.0', generator: 'kiln make3d' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n, i) => ({ name: n.name, mesh: i })), meshes,
    materials: colors.map((c) => ({ name: c, pbrMetallicRoughness: { baseColorFactor: [...FACTOR[c], 1], metallicFactor: 0, roughnessFactor: 0.8 } })),
    accessors, bufferViews: views, buffers: [{ byteLength: at }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json)), pad = (4 - (text.length % 4)) % 4, out = new Uint8Array(12 + 8 + text.length + pad + 8 + at), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, text.length + pad, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20); out.fill(0x20, 20 + text.length, 20 + text.length + pad);
  const b = 20 + text.length + pad;
  dv.setUint32(b, at, true); dv.setUint32(b + 4, 0x004e4942, true);
  data.forEach((v, i) => dv.setFloat32(b + 8 + i * 4, v, true));
  return out;
}

/** The nearest point of triangle t (at i) to p. */
function nearest(p: V3, t: Mesh, i: number): V3 {
  const a: V3 = [t[i], t[i + 1], t[i + 2]], ab = [t[i + 3] - a[0], t[i + 4] - a[1], t[i + 5] - a[2]], ac = [t[i + 6] - a[0], t[i + 7] - a[1], t[i + 8] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = (x: number[], y: number[]): number => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const to = (u: number, v: number): V3 => [0, 1, 2].map((k) => a[k] + ab[k] * u + ac[k] * v) as V3;
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = ap.map((v, k) => v - ab[k]), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return to(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return to(d1 / (d1 - d3), 0);
  const cp = ap.map((v, k) => v - ac[k]), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return to(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return to(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return to(1 - w, w); }
  const k = 1 / (va + vb + vc);
  return to(vb * k, vc * k);
}

/** `corners`: from corners only, the strictest reading of whether two things touch. The shortest way between two surfaces from a corner (or an edge's or face's middle) of one to the other: at most a little over the true gap, never under it. */
export function gap(a: Mesh, b: Mesh, enough = 0, corners = false): { d: number; p: V3; q: V3 } {
  let best = { d: Infinity, p: [0, 0, 0] as V3, q: [0, 0, 0] as V3 };
  for (const [s, t, swap] of [[a, b, false], [b, a, true]] as [Mesh, Mesh, boolean][]) {
    const seen = new Set<string>();
    for (let i = 0; i < s.length; i += 9) {
      const c = [0, 3, 6].map((k) => [s[i + k], s[i + k + 1], s[i + k + 2]] as V3), mean = (...v: V3[]): V3 => [0, 1, 2].map((k) => v.reduce((x, y) => x + y[k], 0) / v.length) as V3;
      for (const p of corners ? c : [...c, mean(c[0], c[1]), mean(c[1], c[2]), mean(c[0], c[2]), mean(...c)]) {
        const key = p.map((v) => v.toFixed(7)).join();
        if (seen.has(key)) continue;
        seen.add(key);
        for (let j = 0; j < t.length; j += 9) {
          const q = nearest(p, t, j), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
          if (d < best.d - 1e-12) { best = swap ? { d, p: q, q: p } : { d, p, q }; if (d <= enough) return best; }
        }
      }
    }
  }
  return best;
}
