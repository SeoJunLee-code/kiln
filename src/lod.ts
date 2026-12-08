// Offline levels of detail (`sky lod`): a model's parts simplified to about a half, a quarter and an
// eighth of their triangles, each level with how far its surface may stand from the full one. It
// runs under Node, when `play` or `look` serve a model's `.lod` and when `build` writes it; no game
// ships this file. The renderer picks a level per box by how many pixels that distance comes to.
//
// The simplifier is the usual one (Garland and Heckbert's quadrics, as meshoptimizer does it): an
// edge is collapsed by moving one end onto the other, cheapest first, where the cost is how far the
// moved corner lands from the planes of the triangles that met there. Nothing new is made: a
// corner left keeps its position, normal and texture coordinates, so a level needs no attribute it
// would have to invent. What keeps it honest:
//   - a corner on the edge of a part (an edge one triangle has) never moves, so two parts that meet
//     still meet, and a hole keeps its shape;
//   - a corner where the texture or the normal is cut (a seam: the same position, two vertices)
//     moves only along that cut, both sides together, and the cut's line counts in the cost;
//   - a collapse that would turn a triangle over (or more than about 75 degrees), or join two
//     sheets at a corner, is not made.
// Each pass collapses the cheapest quarter of the edges it may, no two touching, until the part is
// down to its target or its error would pass the limit.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildModel, isGlb, splitGlb } from '../web/gltf.ts';
import { unpack } from '../web/meshopt.ts';

/** Floats per corner in a model's parts: position, normal, texture coordinates (web/gltf.ts). */
const FLOATS = 8;

/** One plane-distance quadric: 10 numbers (the upper half of a symmetric 4x4) and the area it weighs. */
type Quadric = Float64Array;
const quadric = (): Quadric => new Float64Array(11);
const addPlane = (q: Quadric, a: number, b: number, c: number, d: number, w: number): void => {
  q[0] += w * a * a; q[1] += w * a * b; q[2] += w * a * c; q[3] += w * a * d;
  q[4] += w * b * b; q[5] += w * b * c; q[6] += w * b * d;
  q[7] += w * c * c; q[8] += w * c * d; q[9] += w * d * d; q[10] += w;
};
/** The weighted mean of the squared distances from (x, y, z) to the quadric's planes. */
const evaluate = (q: Quadric, r: Quadric, x: number, y: number, z: number): number => {
  const s = (i: number): number => q[i] + r[i];
  const e = s(0) * x * x + 2 * s(1) * x * y + 2 * s(2) * x * z + 2 * s(3) * x
    + s(4) * y * y + 2 * s(5) * y * z + 2 * s(6) * y + s(7) * z * z + 2 * s(8) * z + s(9);
  return s(10) > 0 ? Math.max(0, e) / s(10) : 0;
};

/**
 * Simplify one part, triangles of `FLOATS`-number corners, toward `target` triangles, never
 * moving the surface further than `limit` (in the units of the positions, after `scale` per axis).
 * Returns the corners left, as the numbers of corners of `data` (a level makes no corner of its
 * own), and the largest distance any collapse cost.
 */
export function simplify(data: Float32Array, target: number, limit: number, scale: number[] = [1, 1, 1]): { corners: Uint32Array; error: number } {
  // Weld: the same corner (every number) is one vertex; the same position is one point.
  const bits = new Uint32Array(data.buffer, data.byteOffset, data.length);
  const vertexOf = new Map<string, number>(), pointOf = new Map<string, number>();
  const firstCorner: number[] = [], point: number[] = [], pos: number[] = [];
  const tris: number[] = [];
  for (let t = 0; t + 2 < data.length / FLOATS; t += 3) {
    const v = [0, 1, 2].map((k) => {
      const c = (t + k) * FLOATS, key = Array.prototype.join.call(bits.subarray(c, c + FLOATS));
      let id = vertexOf.get(key);
      if (id === undefined) {
        vertexOf.set(key, (id = firstCorner.length));
        firstCorner.push(c);
        const pk = Array.prototype.join.call(bits.subarray(c, c + 3));
        let p = pointOf.get(pk);
        if (p === undefined) { pointOf.set(pk, (p = pos.length / 3)); pos.push(data[c] * scale[0], data[c + 1] * scale[1], data[c + 2] * scale[2]); }
        point.push(p);
      }
      return id;
    });
    if (point[v[0]] !== point[v[1]] && point[v[1]] !== point[v[2]] && point[v[0]] !== point[v[2]]) tris.push(...v);
  }
  const points = pos.length / 3, alive = new Uint8Array(tris.length / 3).fill(1);
  let live = alive.length, error = 0;
  // Triangles at each point; dead ones are dropped when the list is next read.
  const around: number[][] = Array.from({ length: points }, () => []);
  tris.forEach((v, i) => around[point[v]].push((i / 3) | 0));
  const normal = (a: number, b: number, c: number, out: number[]): number[] => {
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    out[0] = uy * vz - uz * vy; out[1] = uz * vx - ux * vz; out[2] = ux * vy - uy * vx;
    return out;
  };
  // Each point's quadric: the planes of its triangles, weighed by area.
  const Q = Array.from({ length: points }, quadric), n = [0, 0, 0], m = [0, 0, 0];
  for (let t = 0; t < alive.length; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => point[tris[t * 3 + k]]);
    normal(a, b, c, n);
    const len = Math.hypot(n[0], n[1], n[2]);
    if (!len) continue;
    const nx = n[0] / len, ny = n[1] / len, nz = n[2] / len, d = -(nx * pos[a * 3] + ny * pos[a * 3 + 1] + nz * pos[a * 3 + 2]);
    for (const p of [a, b, c]) addPlane(Q[p], nx, ny, nz, d, len / 2);
  }
  // Edges by point pair: the triangles that have them.
  const pair = (a: number, b: number): number => (a < b ? a * points + b : b * points + a);
  const edges = (): Map<number, number[]> => {
    const out = new Map<number, number[]>();
    for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) {
      const key = pair(point[tris[t * 3 + k]], point[tris[t * 3 + (k + 1) % 3]]);
      const list = out.get(key);
      list ? list.push(t) : out.set(key, [t]);
    }
    return out;
  };
  // The vertex at point p in triangle t.
  const at = (t: number, p: number): number => {
    for (let k = 0; k < 3; k++) if (point[tris[t * 3 + k]] === p) return tris[t * 3 + k];
    return -1;
  };
  // A seam's line holds: a plane through the edge, upright on its triangle, weighed by the edge's length squared.
  for (const [key, list] of edges()) {
    if (list.length !== 2 || (at(list[0], (key / points) | 0) === at(list[1], (key / points) | 0) && at(list[0], key % points) === at(list[1], key % points))) continue;
    const a = (key / points) | 0, b = key % points;
    for (const t of list) {
      normal(point[tris[t * 3]], point[tris[t * 3 + 1]], point[tris[t * 3 + 2]], n);
      const ex = pos[b * 3] - pos[a * 3], ey = pos[b * 3 + 1] - pos[a * 3 + 1], ez = pos[b * 3 + 2] - pos[a * 3 + 2];
      const px = ey * n[2] - ez * n[1], py = ez * n[0] - ex * n[2], pz = ex * n[1] - ey * n[0], len = Math.hypot(px, py, pz);
      if (!len) continue;
      const w = ex * ex + ey * ey + ez * ez, d = -(px * pos[a * 3] + py * pos[a * 3 + 1] + pz * pos[a * 3 + 2]) / len;
      for (const p of [a, b]) addPlane(Q[p], px / len, py / len, pz / len, d, w);
    }
  }

  const live3 = (p: number): number[] => (around[p] = around[p].filter((t) => alive[t]));
  const neighbours = (p: number): Set<number> => {
    const out = new Set<number>();
    for (const t of live3(p)) for (let k = 0; k < 3; k++) out.add(point[tris[t * 3 + k]]);
    out.delete(p);
    return out;
  };
  /** Collapse point v onto point u if nothing forbids it; the vertices it changes to, or null. */
  const plan = (v: number, u: number, shared: number[]): Map<number, number> | null => {
    // Every vertex at v must have one at u to become: the one across the shared triangles.
    const to = new Map<number, number>();
    for (const t of shared) {
      const from = at(t, v), into = at(t, u), was = to.get(from);
      if (was !== undefined && was !== into) return null;
      to.set(from, into);
    }
    for (const t of around[v]) if (!to.has(at(t, v))) return null;
    // Two sheets would be joined if v and u had a neighbour in common that no shared triangle has.
    const nu = neighbours(u);
    let common = 0;
    for (const p of neighbours(v)) if (nu.has(p)) common++;
    if (common !== shared.length) return null;
    // No triangle may turn over, or so far on its side that it stands across the surface (three corners of a seam).
    for (const t of around[v]) {
      if (shared.includes(t)) continue;
      const ps = [0, 1, 2].map((k) => point[tris[t * 3 + k]]);
      normal(ps[0], ps[1], ps[2], n);
      normal(...(ps.map((p) => (p === v ? u : p)) as [number, number, number]), m);
      if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] <= 0.25 * Math.hypot(n[0], n[1], n[2]) * Math.hypot(m[0], m[1], m[2])) return null;
    }
    return to;
  };

  while (live > target) {
    const all = edges();
    // A point on an edge only one triangle has (or more than two) stays where it is.
    const fixed = new Uint8Array(points);
    for (const [key, list] of all) if (list.length !== 2) fixed[(key / points) | 0] = fixed[key % points] = 1;
    const choices: { v: number; u: number; cost: number; shared: number[] }[] = [];
    for (const [key, list] of all) {
      const a = (key / points) | 0, b = key % points;
      let best: { v: number; u: number; cost: number; shared: number[] } | null = null;
      for (const [v, u] of [[a, b], [b, a]]) {
        if (fixed[v]) continue;
        const cost = Math.sqrt(evaluate(Q[v], Q[u], pos[u * 3], pos[u * 3 + 1], pos[u * 3 + 2]));
        if (cost <= limit && (!best || cost < best.cost)) best = { v, u, cost, shared: list };
      }
      if (best) choices.push(best);
    }
    choices.sort((x, y) => x.cost - y.cost || x.v - y.v || x.u - y.u);
    const touched = new Uint8Array(points);
    let made = 0;
    for (const c of choices.slice(0, Math.max(1, Math.ceil(choices.length / 4)))) {
      if (live <= target) break;
      if (touched[c.v] || touched[c.u]) continue;
      live3(c.v);
      const to = plan(c.v, c.u, c.shared);
      if (!to) continue;
      for (const p of neighbours(c.v)) touched[p] = 1;
      touched[c.v] = touched[c.u] = 1;
      for (const t of around[c.v]) {
        if (c.shared.includes(t)) { alive[t] = 0; live--; continue; }
        for (let k = 0; k < 3; k++) if (point[tris[t * 3 + k]] === c.v) tris[t * 3 + k] = to.get(tris[t * 3 + k])!;
        around[c.u].push(t);
      }
      around[c.v] = [];
      for (let i = 0; i < 11; i++) Q[c.u][i] += Q[c.v][i];
      error = Math.max(error, c.cost);
      made++;
    }
    if (!made) break;
  }

  const corners = new Uint32Array(live * 3);
  let o = 0;
  for (let t = 0; t < alive.length; t++) if (alive[t]) for (let k = 0; k < 3; k++) corners[o++] = firstCorner[tris[t * 3 + k]] / FLOATS;
  return { corners, error };
}

/** The corners `corners` of `data`, as triangles of their own. */
export const gather = (data: Float32Array, corners: ArrayLike<number>): Float32Array => {
  const out = new Float32Array(corners.length * FLOATS);
  for (let i = 0; i < corners.length; i++) out.set(data.subarray(corners[i] * FLOATS, corners[i] * FLOATS + FLOATS), i * FLOATS);
  return out;
};

/** A level: how far its surface may stand from the full model's (a share of the model's largest side), and per part the corners of the full part it keeps. */
export interface Level { error: number; parts: Uint32Array[] }

/**
 * The levels of a model's parts (only those with triangles, in order), each about half the one
 * before, while that still saves a fifth of the triangles and the error stays under `limit` of
 * the model's largest side. `size`: the model's size per axis (its parts are fitted to the unit
 * cube), so that it is simplified in its own proportions. A model of fewer than 256 triangles gets none.
 */
export function levels(parts: Float32Array[], size: number[], limit = 0.1, most = 3): Level[] {
  const scale = size.map((s) => s || 1), big = Math.max(...scale);
  const count = (ps: ArrayLike<number>[]): number => ps.reduce((n, p) => n + p.length / 3, 0);
  const out: Level[] = [];
  let now = parts.map((p) => Uint32Array.from({ length: p.length / FLOATS }, (_, i) => i)), error = 0;
  if (count(now) < 256) return out;
  while (out.length < most) {
    // Each level is made from the one before, and its corners are counted in the full part's.
    const made = now.map((c, i) => simplify(gather(parts[i], c), Math.ceil(c.length / 6), (limit - error) * big, scale));
    const next = made.map((m, i) => m.corners.map((c) => now[i][c]));
    if (count(next) > count(now) * 0.8) break;
    error += Math.max(...made.map((m) => m.error)) / big;
    out.push({ error, parts: next });
    now = next;
  }
  return out;
}

/** A `.lod` file, all 32-bit: "KLOD", the number of levels and of parts, each level's error (a float) and its parts' numbers of corners, then the corners. */
export function encodeLod(list: Level[]): Uint8Array {
  const parts = list[0]?.parts.length ?? 0;
  const head = new Uint32Array(3 + list.length * (1 + parts));
  const f = new Float32Array(head.buffer);
  head[0] = 0x444f4c4b; head[1] = list.length; head[2] = parts;
  list.forEach((l, i) => {
    f[3 + i * (1 + parts)] = l.error;
    l.parts.forEach((p, k) => (head[4 + i * (1 + parts) + k] = p.length));
  });
  const out = new Uint8Array(head.byteLength + list.reduce((n, l) => n + l.parts.reduce((m, p) => m + p.byteLength, 0), 0));
  out.set(new Uint8Array(head.buffer));
  let o = head.byteLength;
  for (const l of list) for (const p of l.parts) { out.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), o); o += p.byteLength; }
  return out;
}

/**
 * The `.lod` file of a model file (.glb, or .gltf with its files beside it). Only the geometry is
 * read. A model that moves (it has clips) has no levels: its corners are posed each frame from the full mesh.
 */
export function lodOf(file: string): Uint8Array {
  const bytes = new Uint8Array(readFileSync(file));
  const { json, bin } = isGlb(bytes) ? splitGlb(bytes) : { json: JSON.parse(new TextDecoder().decode(bytes)), bin: undefined };
  const buffers = (json.buffers ?? []).map((b: any): Uint8Array | undefined => {
    if (b.extensions?.EXT_meshopt_compression?.fallback || b.extensions?.KHR_meshopt_compression?.fallback) return new Uint8Array(0); // stands in for compressed views
    if (b.uri === undefined) return bin;
    const m = /^data:[^,]*?(;base64)?,/.exec(b.uri);
    if (m) return new Uint8Array(Buffer.from(m[1] ? b.uri.slice(m[0].length) : decodeURIComponent(b.uri.slice(m[0].length)), m[1] ? 'base64' : 'latin1'));
    return new Uint8Array(readFileSync(resolve(dirname(file), decodeURIComponent(b.uri))));
  });
  unpack(json, buffers as Uint8Array[]);
  const model = buildModel(json, buffers as Uint8Array[], (json.images ?? []).map(() => ({ mime: '', bytes: new Uint8Array(0) })));
  return encodeLod(model.clips.length ? [] : levels(model.parts.filter((p) => p.data.length).map((p) => p.data), model.size));
}
