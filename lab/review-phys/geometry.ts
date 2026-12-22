// How far bodies are inside each other, worked out from their places alone (nothing is asked of the solver).
// A body is a box, a ball, or (2D) a capsule standing along its own y. Coordinates are Kiln's, turns are quaternions.

/** Bodies as columns; 2D uses x, y and the turn about z only. */
export interface Bodies {
  n: number; dim: 2 | 3;
  shape: Uint8Array; // 0 box, 1 ball, 2 capsule
  hx: Float64Array; hy: Float64Array; hz: Float64Array;
  x: Float64Array; y: Float64Array; z: Float64Array;
  /** Rotation matrix, row by row, 9 values a body. */
  m: Float64Array;
  /** Takes part as dynamic: pairs of two others are left out. */
  free: Uint8Array;
}
export const bodies = (n: number, dim: 2 | 3): Bodies => {
  const f = (): Float64Array => new Float64Array(n);
  return { n, dim, shape: new Uint8Array(n), hx: f(), hy: f(), hz: f(), x: f(), y: f(), z: f(), m: new Float64Array(9 * n), free: new Uint8Array(n) };
};
export function turn(b: Bodies, i: number, x: number, y: number, z: number, w: number): void {
  const l = Math.sqrt(x * x + y * y + z * z + w * w) || 1; x /= l; y /= l; z /= l; w /= l;
  const o = 9 * i, m = b.m;
  m[o] = 1 - 2 * (y * y + z * z); m[o + 1] = 2 * (x * y - z * w); m[o + 2] = 2 * (x * z + y * w);
  m[o + 3] = 2 * (x * y + z * w); m[o + 4] = 1 - 2 * (x * x + z * z); m[o + 5] = 2 * (y * z - x * w);
  m[o + 6] = 2 * (x * z - y * w); m[o + 7] = 2 * (y * z + x * w); m[o + 8] = 1 - 2 * (x * x + y * y);
}

/** Signed distance of a point (in the box's own space) from the box: below 0 inside. */
function pointBox(px: number, py: number, pz: number, hx: number, hy: number, hz: number): number {
  const x = Math.abs(px) - hx, y = Math.abs(py) - hy, z = Math.abs(pz) - hz;
  if (x <= 0 && y <= 0 && z <= 0) return Math.max(x, y, z);
  const a = Math.max(x, 0), b = Math.max(y, 0), c = Math.max(z, 0);
  return Math.sqrt(a * a + b * b + c * c);
}
/** 2D: distance between segments p1 q1 and p2 q2 (0 when they cross). */
function segSeg(p1x: number, p1y: number, q1x: number, q1y: number, p2x: number, p2y: number, q2x: number, q2y: number): number {
  const cross = (ax: number, ay: number, bx: number, by: number): number => ax * by - ay * bx;
  const dx = q1x - p1x, dy = q1y - p1y, ex = q2x - p2x, ey = q2y - p2y;
  const a = cross(dx, dy, p2x - p1x, p2y - p1y), b = cross(dx, dy, q2x - p1x, q2y - p1y);
  const c = cross(ex, ey, p1x - p2x, p1y - p2y), d = cross(ex, ey, q1x - p2x, q1y - p2y);
  if (a * b < 0 && c * d < 0) return 0;
  const pointSeg = (x: number, y: number, ax: number, ay: number, bx: number, by: number): number => {
    const ux = bx - ax, uy = by - ay, l = ux * ux + uy * uy, t = l > 0 ? Math.min(1, Math.max(0, ((x - ax) * ux + (y - ay) * uy) / l)) : 0;
    const vx = x - ax - t * ux, vy = y - ay - t * uy;
    return Math.sqrt(vx * vx + vy * vy);
  };
  return Math.min(pointSeg(p2x, p2y, p1x, p1y, q1x, q1y), pointSeg(q2x, q2y, p1x, p1y, q1x, q1y), pointSeg(p1x, p1y, p2x, p2y, q2x, q2y), pointSeg(q1x, q1y, p2x, p2y, q2x, q2y));
}

/** Two boxes by separating axes: the largest gap along any (exact depth when they overlap; when apart, at most the distance). */
function boxBox(b: Bodies, i: number, j: number): number {
  const m = b.m, p = 9 * i, q = 9 * j, dx = b.x[j] - b.x[i], dy = b.y[j] - b.y[i], dz = b.dim === 3 ? b.z[j] - b.z[i] : 0;
  const ai = [b.hx[i], b.hy[i], b.hz[i]], aj = [b.hx[j], b.hy[j], b.hz[j]];
  const axes = b.dim === 3 ? 3 : 2;
  let best = -Infinity;
  // The columns of the matrices are the boxes' own axes.
  const gap = (nx: number, ny: number, nz: number): number => {
    let r = 0;
    for (let k = 0; k < axes; k++) {
      r += ai[k] * Math.abs(nx * m[p + k] + ny * m[p + 3 + k] + nz * m[p + 6 + k]);
      r += aj[k] * Math.abs(nx * m[q + k] + ny * m[q + 3 + k] + nz * m[q + 6 + k]);
    }
    return Math.abs(nx * dx + ny * dy + nz * dz) - r;
  };
  for (let k = 0; k < axes; k++) {
    best = Math.max(best, gap(m[p + k], m[p + 3 + k], m[p + 6 + k]), gap(m[q + k], m[q + 3 + k], m[q + 6 + k]));
    if (best > 0.05) return best;
  }
  if (axes === 3) for (let k = 0; k < 3; k++) for (let l = 0; l < 3; l++) {
    const ax = m[p + k], ay = m[p + 3 + k], az = m[p + 6 + k], bx = m[q + l], by = m[q + 3 + l], bz = m[q + 6 + l];
    const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx, len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    if (len < 1e-3) continue; // nearly parallel edges: the faces' axes have said it
    best = Math.max(best, gap(cx / len, cy / len, cz / len));
  }
  return best;
}
/** A capsule's middle segment (2D). */
const ends = (b: Bodies, i: number): number[] => {
  const l = Math.max(0, b.hy[i] - b.hx[i]), o = 9 * i, ux = b.m[o + 1] * l, uy = b.m[o + 4] * l;
  return [b.x[i] - ux, b.y[i] - uy, b.x[i] + ux, b.y[i] + uy];
};
function capsuleBox(b: Bodies, c: number, k: number): number {
  const [ax, ay, bx, by] = ends(b, c), m = b.m, q = 9 * k, hx = b.hx[k], hy = b.hy[k];
  const own = (x: number, y: number): number[] => { const dx = x - b.x[k], dy = y - b.y[k]; return [m[q] * dx + m[q + 3] * dy, m[q + 1] * dx + m[q + 4] * dy]; };
  const [px, py] = own(ax, ay), [sx, sy] = own(bx, by);
  // The segment against the box by separating axes: the box's two, the segment's normal.
  const nx = sy - py, ny = px - sx, len = Math.sqrt(nx * nx + ny * ny);
  let sep = Math.max(Math.max(Math.min(px, sx) - hx, -hx - Math.max(px, sx)), Math.max(Math.min(py, sy) - hy, -hy - Math.max(py, sy)));
  if (len > 0) sep = Math.max(sep, (Math.abs(nx * px + ny * py) - hx * Math.abs(nx) - hy * Math.abs(ny)) / len);
  if (sep <= 0) return sep - b.hx[c];
  // Apart: the true distance, corner to segment or end to box.
  let d = Math.min(pointBox(px, py, 0, hx, hy, 1), pointBox(sx, sy, 0, hx, hy, 1));
  for (const [x, y] of [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]]) d = Math.min(d, segSeg(px, py, sx, sy, x, y, x, y));
  return d - b.hx[c];
}
/** Signed distance between two bodies: below 0, how deep they are inside each other. */
export function separation(b: Bodies, i: number, j: number): number {
  if (b.shape[i] > b.shape[j]) { const t = i; i = j; j = t; }
  const a = b.shape[i], c = b.shape[j];
  if (a === 0 && c === 0) return boxBox(b, i, j);
  if (a === 0 && c === 1) {
    const m = b.m, o = 9 * i, dx = b.x[j] - b.x[i], dy = b.y[j] - b.y[i], dz = b.dim === 3 ? b.z[j] - b.z[i] : 0;
    return pointBox(m[o] * dx + m[o + 3] * dy + m[o + 6] * dz, m[o + 1] * dx + m[o + 4] * dy + m[o + 7] * dz, m[o + 2] * dx + m[o + 5] * dy + m[o + 8] * dz, b.hx[i], b.hy[i], b.dim === 3 ? b.hz[i] : 1) - b.hx[j];
  }
  if (a === 1 && c === 1) {
    const dx = b.x[j] - b.x[i], dy = b.y[j] - b.y[i], dz = b.dim === 3 ? b.z[j] - b.z[i] : 0;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - b.hx[i] - b.hx[j];
  }
  if (b.dim === 3) throw new Error('capsules are measured in 2D only');
  if (a === 0) return capsuleBox(b, j, i);
  const q = ends(b, j);
  if (a === 1) return segSeg(b.x[i], b.y[i], b.x[i], b.y[i], q[0], q[1], q[2], q[3]) - b.hx[i] - b.hx[j];
  const p = ends(b, i);
  return segSeg(p[0], p[1], p[2], p[3], q[0], q[1], q[2], q[3]) - b.hx[i] - b.hx[j];
}

const MASK = (1 << 18) - 1, head = new Int32Array(MASK + 1);
/** Every pair whose boxes along the axes come within `near`, at least one of them free: small bodies by a grid, large ones against all. */
export function pairs(b: Bodies, near: number, each: (i: number, j: number) => void): void {
  const { n, dim, m } = b, ex = new Float64Array(n), ey = new Float64Array(n), ez = new Float64Array(n), size = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = 9 * i, r = b.hx[i];
    if (b.shape[i] === 1) { ex[i] = ey[i] = ez[i] = r; }
    else {
      const hz = dim === 3 ? b.hz[i] : 0;
      ex[i] = Math.abs(m[o]) * b.hx[i] + Math.abs(m[o + 1]) * b.hy[i] + Math.abs(m[o + 2]) * hz;
      ey[i] = Math.abs(m[o + 3]) * b.hx[i] + Math.abs(m[o + 4]) * b.hy[i] + Math.abs(m[o + 5]) * hz;
      ez[i] = dim === 3 ? Math.abs(m[o + 6]) * b.hx[i] + Math.abs(m[o + 7]) * b.hy[i] + Math.abs(m[o + 8]) * hz : 0;
    }
    ex[i] += near / 2; ey[i] += near / 2; ez[i] += near / 2;
    size[i] = 2 * Math.max(ex[i], ey[i], ez[i]);
  }
  const mid = size.slice().sort()[n >> 1], cell = Math.max(1.5 * mid, 1e-3), large: number[] = [], isLarge = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (size[i] > cell) { large.push(i); isLarge[i] = 1; }
  const meet = (i: number, j: number): boolean => Math.abs(b.x[i] - b.x[j]) <= ex[i] + ex[j] && Math.abs(b.y[i] - b.y[j]) <= ey[i] + ey[j] && (dim === 2 || Math.abs(b.z[i] - b.z[j]) <= ez[i] + ez[j]);
  for (const i of large) for (let j = 0; j < n; j++) if ((b.free[i] || b.free[j]) && (!isLarge[j] || j > i) && j !== i && meet(i, j)) each(i, j);
  head.fill(-1);
  const next = new Int32Array(n), cx = new Int32Array(n), cy = new Int32Array(n), cz = new Int32Array(n);
  const key = (x: number, y: number, z: number): number => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & MASK;
  for (let i = 0; i < n; i++) {
    if (isLarge[i]) continue;
    cx[i] = Math.floor(b.x[i] / cell); cy[i] = Math.floor(b.y[i] / cell); cz[i] = dim === 3 ? Math.floor(b.z[i] / cell) : 0;
    // Against those already in: each pair once.
    const zr = dim === 3 ? 1 : 0;
    for (let dz = -zr; dz <= zr; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = cx[i] + dx, y = cy[i] + dy, z = cz[i] + dz;
      for (let j = head[key(x, y, z)]; j >= 0; j = next[j]) if (cx[j] === x && cy[j] === y && cz[j] === z && (b.free[i] || b.free[j]) && meet(i, j)) each(i, j);
    }
    const k = key(cx[i], cy[i], cz[i]);
    next[i] = head[k]; head[k] = i;
  }
}
