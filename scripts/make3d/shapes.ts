// Closed triangle meshes, each fitted to its box exactly, and the distance between two of them.

export type V3 = [number, number, number];
export interface Mesh { pos: number[]; idx: number[] }

/** Triangles from faces of a convex solid: each face is turned to look away from the middle. */
function convex(points: V3[], faces: number[][]): Mesh {
  const mid: V3 = [0, 0, 0];
  for (const p of points) for (let a = 0; a < 3; a++) mid[a] += p[a] / points.length;
  const idx: number[] = [];
  for (const f of faces) {
    // Newell's normal, so a long face with near-straight corners still has one.
    const n = [0, 0, 0], c = [0, 0, 0];
    f.forEach((v, i) => {
      const p = points[v], q = points[f[(i + 1) % f.length]];
      n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]);
      for (let a = 0; a < 3; a++) c[a] += p[a] / f.length;
    });
    const out = n[0] * (c[0] - mid[0]) + n[1] * (c[1] - mid[1]) + n[2] * (c[2] - mid[2]) >= 0;
    for (let i = 1; i + 1 < f.length; i++) idx.push(f[0], ...(out ? [f[i], f[i + 1]] : [f[i + 1], f[i]]));
  }
  return { pos: points.flat(), idx };
}

export function bounds(m: Mesh): { lo: V3; hi: V3 } {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.pos.length; i++) { const a = i % 3; if (m.pos[i] < lo[a]) lo[a] = m.pos[i]; if (m.pos[i] > hi[a]) hi[a] = m.pos[i]; }
  return { lo, hi };
}

/** Stretches a mesh so its box is exactly lo..hi. */
export function fit(m: Mesh, lo: V3, hi: V3): Mesh {
  const b = bounds(m);
  return { idx: m.idx, pos: m.pos.map((v, i) => { const a = i % 3; return v === b.lo[a] ? lo[a] : v === b.hi[a] ? hi[a] : lo[a] + (v - b.lo[a]) / (b.hi[a] - b.lo[a]) * (hi[a] - lo[a]); }) };
}

/** A box with its edges cut by `cut`. */
export function box(lo: V3, hi: V3, cut: number): Mesh {
  const pts: V3[] = [], id = (c: number, a: number): number => c * 3 + a;
  for (let c = 0; c < 8; c++) for (let a = 0; a < 3; a++) pts.push([0, 1, 2].map((k) => {
    const up = c >> k & 1, d = k === a ? 0 : cut;
    return up ? hi[k] - d : lo[k] + d;
  }) as V3);
  const faces: number[][] = [];
  for (let a = 0; a < 3; a++) {
    const u = 1 << (a + 1) % 3, v = 1 << (a + 2) % 3;
    for (const s of [0, 1 << a]) faces.push([s, s | u, s | u | v, s | v].map((c) => id(c, a)));
    // The cut edge that runs along axis a.
    for (const cu of [0, u]) for (const cv of [0, v]) {
      const c = cu | cv, d = c | 1 << a;
      faces.push([id(c, (a + 1) % 3), id(d, (a + 1) % 3), id(d, (a + 2) % 3), id(c, (a + 2) % 3)]);
    }
  }
  for (let c = 0; c < 8; c++) faces.push([id(c, 0), id(c, 1), id(c, 2)]);
  return convex(pts, faces);
}

/** Exact cosines and sines at the quarter turns, so a round shape meets its box. */
export function dir(deg: number): [number, number] {
  const d = ((deg % 360) + 360) % 360;
  if (d % 90 === 0) return [[1, 0], [0, 1], [-1, 0], [0, -1]][d / 90] as [number, number];
  const r = (x: number): number => Math.round(x * 1e12) / 1e12;
  return [r(Math.cos(d * Math.PI / 180)), r(Math.sin(d * Math.PI / 180))];
}

/** A round solid along `axis`; `top` is the far end's radius over the near end's. */
export function round(lo: V3, hi: V3, axis: number, cut: number, top = 1, sides = 24): Mesh {
  const u = (axis + 1) % 3, v = (axis + 2) % 3, pts: V3[] = [];
  const h = hi[axis] - lo[axis], ru = (hi[u] - lo[u]) / 2, rv = (hi[v] - lo[v]) / 2, small = Math.min(ru, rv), c = Math.min(cut, h * 0.4, small * 0.4);
  const prof: [number, number][] = [[1 - c / small, 0], [1, c / h], [top, 1 - c / h], [top * (1 - c / small), 1]];
  for (const [r, t] of prof) for (let i = 0; i < sides; i++) {
    const [co, si] = dir(i * 360 / sides), p: V3 = [0, 0, 0];
    p[axis] = t === 1 ? hi[axis] : lo[axis] + t * h; p[u] = (lo[u] + hi[u]) / 2 + ru * r * co; p[v] = (lo[v] + hi[v]) / 2 + rv * r * si;
    pts.push(p);
  }
  const ring = (k: number): number[] => Array.from({ length: sides }, (_, i) => k * sides + i), faces = [ring(0), ring(3)];
  for (let k = 0; k < 3; k++) for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; faces.push([k * sides + i, k * sides + j, (k + 1) * sides + j, (k + 1) * sides + i]); }
  return fit(convex(pts, faces), lo, hi);
}

/** A flat bar in the plane across `axis`, pointing along (du, dv), narrower at its inner end. */
export function blade(lo: V3, hi: V3, axis: number, u: number, v: number, d: [number, number], length: number, width: number): Mesh {
  const mu = (lo[u] + hi[u]) / 2, mv = (lo[v] + hi[v]) / 2, t = (hi[axis] - lo[axis]) * 0.2, pts: V3[] = [], faces: number[][] = [];
  const outline: [number, number][] = [[-0.5, -0.3], [0.35, -0.5], [0.5, -0.38], [0.5, 0.38], [0.35, 0.5], [-0.5, 0.3]];
  const layers: [number, number][] = [[lo[axis], 0.88], [lo[axis] + t, 1], [hi[axis] - t, 1], [hi[axis], 0.88]];
  for (const [z, k] of layers) for (const [l, w] of outline) {
    const p: V3 = [0, 0, 0];
    p[axis] = z; p[u] = mu + d[0] * l * k * length - d[1] * w * k * width; p[v] = mv + d[1] * l * k * length + d[0] * w * k * width;
    pts.push(p);
  }
  const n = outline.length;
  faces.push(outline.map((_, i) => i), outline.map((_, i) => 3 * n + i));
  for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; faces.push([k * n + i, k * n + j, (k + 1) * n + j, (k + 1) * n + i]); }
  return fit(convex(pts, faces), lo, hi);
}

export interface Hollow { axis: number; through: boolean; wall: number }
/** A box open at its far end along `axis` (or right through). */
export function hollow(lo: V3, hi: V3, h: Hollow): Mesh {
  const a = h.axis, u = (a + 1) % 3, v = (a + 2) % 3, t = h.wall, pts: V3[] = [];
  const add = (l: number, uu: number, vv: number): void => { const p: V3 = [0, 0, 0]; p[a] = l; p[u] = uu; p[v] = vv; pts.push(p); };
  const loop = (l: number, d: number): void => { add(l, lo[u] + d, lo[v] + d); add(l, hi[u] - d, lo[v] + d); add(l, hi[u] - d, hi[v] - d); add(l, lo[u] + d, hi[v] - d); };
  loop(lo[a], 0); loop(hi[a], 0); loop(hi[a], t); loop(h.through ? lo[a] : lo[a] + t, t);
  const idx: number[] = [], quad = (p: number, q: number, r: number, s: number): void => { idx.push(p, q, r, p, r, s); };
  const band = (x: number, y: number): void => { for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(x + i, x + j, y + j, y + i); } };
  band(0, 4); band(4, 8); band(8, 12);
  if (h.through) band(12, 0); else { quad(3, 2, 1, 0); quad(12, 13, 14, 15); }
  return { pos: pts.flat(), idx };
}
/** The solid boxes a hollow is made of. */
export function walls(lo: V3, hi: V3, h: Hollow): { lo: V3; hi: V3 }[] {
  const out: { lo: V3; hi: V3 }[] = [];
  const cut = (axis: number, far: boolean): void => { const l: V3 = [...lo], g: V3 = [...hi]; if (far) l[axis] = hi[axis] - h.wall; else g[axis] = lo[axis] + h.wall; out.push({ lo: l, hi: g }); };
  for (const x of [(h.axis + 1) % 3, (h.axis + 2) % 3]) { cut(x, false); cut(x, true); }
  if (!h.through) cut(h.axis, false);
  return out;
}

/** A six-sided bar from p to q, kept inside lo..hi. */
export function rod(p: V3, q: V3, r: number, lo: V3, hi: V3): Mesh {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], len = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
  const w = d.map((x) => x / len), k = Math.abs(w[1]) < 0.9 ? 1 : 0, e = [0, 0, 0]; e[k] = 1;
  const c = (x: number[], y: number[]): number[] => [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  let u = c(e, w); const ul = Math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]); u = u.map((x) => x / ul);
  const v = c(w, u), pts: V3[] = [];
  for (const end of [p, q]) for (let i = 0; i < 6; i++) { const [co, si] = dir(i * 60 + 15); pts.push([0, 1, 2].map((a) => Math.min(hi[a], Math.max(lo[a], end[a] + r * (co * u[a] + si * v[a])))) as V3); }
  const faces = [[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10, 11]];
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; faces.push([i, j, 6 + j, 6 + i]); }
  return convex(pts, faces);
}

export function area(m: Mesh): number {
  let s = 0;
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [m.idx[i] * 3, m.idx[i + 1] * 3, m.idx[i + 2] * 3], p = m.pos;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    s += Math.sqrt(x * x + y * y + z * z) / 2;
  }
  return s;
}

const sub = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (x: number): number => x < 0 ? 0 : x > 1 ? 1 : x;
const along = (p: number[], d: number[], t: number): V3 => [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];

/** The nearest points of two segments. */
function segs(p1: number[], q1: number[], p2: number[], q2: number[]): [V3, V3] {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-18 * a * e ? clamp((b * f - c * e) / den) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  return [along(p1, d1, s), along(p2, d2, t)];
}
/** Where a segment meets a triangle's inside, or where a corner stands over it. */
function onFace(p: number[], q: number[] | undefined, a: number[], b: number[], c: number[]): V3 | undefined {
  const u = sub(b, a), v = sub(c, a), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], nn = dot(n, n);
  if (nn < 1e-30) return undefined;
  let x: V3;
  if (q) { const d = sub(q, p), k = dot(n, d); if (Math.abs(k) < 1e-15 * nn) return undefined; const t = dot(n, sub(a, p)) / k; if (t < 0 || t > 1) return undefined; x = along(p, d, t); }
  else x = along(p, n, -dot(n, sub(p, a)) / nn);
  const w = sub(x, a), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), wu = dot(w, u), wv = dot(w, v), den = uu * vv - uv * uv;
  const s = (vv * wu - uv * wv) / den, t = (uu * wv - uv * wu) / den;
  return s >= 0 && t >= 0 && s + t <= 1 ? x : undefined;
}

/** How far apart two surfaces are (0 when they cross) and where; Infinity when farther than `within`. */
export function gap(A: Mesh, B: Mesh, within = Infinity): { d: number; p: V3; q: V3 } {
  let best = within * within, p: V3 = [0, 0, 0], q: V3 = [0, 0, 0], found = false;
  const tris = (m: Mesh): { v: number[][]; lo: number[]; hi: number[] }[] => {
    const out = [];
    for (let i = 0; i < m.idx.length; i += 3) {
      const v = [0, 1, 2].map((k) => m.pos.slice(m.idx[i + k] * 3, m.idx[i + k] * 3 + 3));
      out.push({ v, lo: [0, 1, 2].map((a) => Math.min(v[0][a], v[1][a], v[2][a])), hi: [0, 1, 2].map((a) => Math.max(v[0][a], v[1][a], v[2][a])) });
    }
    return out;
  };
  const take = (x: V3, y: V3): void => { const d = sub(x, y), k = dot(d, d); if (k < best || (!found && k <= best)) { best = k; p = x; q = y; found = true; } };
  const ta = tris(A), tb = tris(B);
  for (const s of ta) for (const t of tb) {
    let far = 0;
    for (let a = 0; a < 3; a++) { const g = Math.max(0, s.lo[a] - t.hi[a], t.lo[a] - s.hi[a]); far += g * g; }
    if (found ? far >= best : far > best) continue;
    for (let i = 0; i < 3; i++) {
      const a0 = s.v[i], a1 = s.v[(i + 1) % 3], b0 = t.v[i], b1 = t.v[(i + 1) % 3];
      let x = onFace(a0, a1, t.v[0], t.v[1], t.v[2]); if (x) return { d: 0, p: x, q: x };
      x = onFace(b0, b1, s.v[0], s.v[1], s.v[2]); if (x) return { d: 0, p: x, q: x };
      x = onFace(a0, undefined, t.v[0], t.v[1], t.v[2]); if (x) take(a0 as V3, x);
      x = onFace(b0, undefined, s.v[0], s.v[1], s.v[2]); if (x) take(x, b0 as V3);
      for (let j = 0; j < 3; j++) take(...segs(a0, a1, t.v[j], t.v[(j + 1) % 3]));
    }
  }
  return { d: found ? Math.sqrt(best) : Infinity, p, q };
}
