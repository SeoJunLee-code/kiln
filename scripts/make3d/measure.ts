// Measures a finished GLB the way bench/compare3d/CONTRACT.ko.md says one is judged: triangles only,
// parts found by color, nothing read from names. It knows nothing of how the file was made, so it
// is the maker's check on itself, and it holds the file to less slack than the contract allows.
import { AXES, COLORS, DIMS, type Color, type Spec } from './spec.ts';

export const NAMED: Record<Color, string> = { black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', orange: '#ff8000', yellow: '#ffe000', green: '#00a000', blue: '#0050ff', purple: '#8000c0', pink: '#ff80c0', brown: '#8b4513' };

const fromHex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lab = (rgb: number[]): number[] => {
  const [r, g, b] = rgb, f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (t * (24389 / 27) + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const LABS = COLORS.map((c) => lab(fromHex(NAMED[c]).map(linear)));
/** The named color nearest to a linear one, and how much nearer it is than the next (0: just as far, 1: exact). */
export function nameOf(rgb: number[]): { color: Color; sure: number } {
  const at = lab(rgb), d = LABS.map((l) => Math.hypot(l[0] - at[0], l[1] - at[1], l[2] - at[2])), order = d.map((_, i) => i).sort((a, b) => d[a] - d[b]);
  return { color: COLORS[order[0]], sure: 1 - d[order[0]] / d[order[1]] };
}

export interface Piece { color: Color; t: Float64Array; lo: number[]; hi: number[]; area: number }

/** The pieces of a GLB: triangles of one node and one color whose corners are in the same places. */
export function piecesOf(bytes: Uint8Array): Piece[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), jl = dv.getUint32(12, true);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const j = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jl))), bin = 28 + jl;
  const read = (i: number): Float64Array => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], n = a.count * ({ SCALAR: 1, VEC3: 3 } as Record<string, number>)[a.type], out = new Float64Array(n), at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    for (let k = 0; k < n; k++) out[k] = a.componentType === 5126 ? dv.getFloat32(at + k * 4, true) : a.componentType === 5125 ? dv.getUint32(at + k * 4, true) : dv.getUint16(at + k * 2, true);
    return out;
  };
  const out: Piece[] = [];
  const visit = (i: number, at: number[]): void => {
    const node = j.nodes[i], here = (node.translation ?? [0, 0, 0]).map((v: number, a: number) => v + at[a]);
    if (node.rotation || node.scale || node.matrix) throw new Error('a turned or scaled node');
    const byColor = new Map<Color, number[]>();
    for (const prim of node.mesh === undefined ? [] : j.meshes[node.mesh].primitives) {
      const p = read(prim.attributes.POSITION), ix = read(prim.indices), f = j.materials[prim.material].pbrMetallicRoughness.baseColorFactor;
      const c = nameOf(f).color, list = byColor.get(c) ?? [];
      for (const k of ix) list.push(p[k * 3] + here[0], p[k * 3 + 1] + here[1], p[k * 3 + 2] + here[2]);
      byColor.set(c, list);
    }
    for (const [color, t] of byColor) {
      const n = t.length / 9, ids = new Map<string, number>(), root: number[] = [];
      const find = (k: number): number => { while (root[k] !== k) k = root[k] = root[root[k]]; return k; };
      const v = Array.from({ length: n * 3 }, (_, k) => { const key = `${t[k * 3].toFixed(6)},${t[k * 3 + 1].toFixed(6)},${t[k * 3 + 2].toFixed(6)}`; let id = ids.get(key); if (id === undefined) { id = root.length; ids.set(key, id); root.push(id); } return id; });
      for (let f = 0; f < n; f++) { root[find(v[f * 3 + 1])] = find(v[f * 3]); root[find(v[f * 3 + 2])] = find(v[f * 3]); }
      const groups = new Map<number, number[]>();
      for (let f = 0; f < n; f++) { const r = find(v[f * 3]), g = groups.get(r) ?? []; for (let k = 0; k < 9; k++) g.push(t[f * 9 + k]); groups.set(r, g); }
      for (const g of groups.values()) {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        let area = 0;
        for (let k = 0; k < g.length; k++) { lo[k % 3] = Math.min(lo[k % 3], g[k]); hi[k % 3] = Math.max(hi[k % 3], g[k]); }
        for (let f = 0; f < g.length; f += 9) { const u = [g[f + 3] - g[f], g[f + 4] - g[f + 1], g[f + 5] - g[f + 2]], w = [g[f + 6] - g[f], g[f + 7] - g[f + 1], g[f + 8] - g[f + 2]]; area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; }
        out.push({ color, t: Float64Array.from(g), lo, hi, area });
      }
    }
    for (const c of node.children ?? []) visit(c, here);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) visit(r, [0, 0, 0]);
  return out;
}

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const add = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

function edges(p: V, q: V, r: V, s: V): number {
  const d1 = sub(q, p), d2 = sub(s, r), w = sub(p, r), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, w), c = dot(d1, w), b = dot(d1, d2), den = a * e - b * b;
  let u = den > 1e-18 ? clamp((b * f - c * e) / den) : 0;
  let v = e > 0 ? (b * u + f) / e : 0;
  if (v < 0) { v = 0; u = a > 0 ? clamp(-c / a) : 0; } else if (v > 1) { v = 1; u = a > 0 ? clamp((b - c) / a) : 0; }
  const x = sub(add(p, d1, u), add(r, d2, v));
  return dot(x, x);
}
/** A point to a triangle's face, where it stands over it (its edges are measured on their own). */
function over(p: V, t: V[]): number {
  const u = sub(t[1], t[0]), v = sub(t[2], t[0]), n = cross(u, v), nn = dot(n, n), w = sub(p, t[0]);
  if (nn < 1e-30) return Infinity;
  const b = dot(cross(w, v), n) / nn, c = dot(cross(u, w), n) / nn;
  return b < 0 || c < 0 || b + c > 1 ? Infinity : dot(w, n) ** 2 / nn;
}
/** Whether an edge goes through a triangle. */
function through(p: V, q: V, t: V[]): boolean {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), a = dot(sub(p, t[0]), n), b = dot(sub(q, t[0]), n);
  if (a * b > 0 || a === b) return false;
  return over(add(p, sub(q, p), a / (a - b)), t) < Infinity;
}
/** The least distance between two pieces' surfaces, or nothing when it is more than `most`. */
export function gap(a: Piece, b: Piece, most: number): number | undefined {
  const near = (p: Piece, q: Piece): V[][] => {
    const out: V[][] = [];
    for (let f = 0; f < p.t.length; f += 9) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) { const x = p.t[f + k], y = p.t[f + 3 + k], z = p.t[f + 6 + k]; ok = Math.min(x, y, z) <= q.hi[k] + most && Math.max(x, y, z) >= q.lo[k] - most; }
      if (ok) out.push([0, 3, 6].map((o) => [p.t[f + o], p.t[f + o + 1], p.t[f + o + 2]] as V));
    }
    return out;
  };
  const A = near(a, b), B = near(b, a);
  let best = most * most * (1 + 1e-9);
  for (const s of A) for (const t of B) {
    let far = false;
    for (let k = 0; k < 3 && !far; k++) far = Math.min(s[0][k], s[1][k], s[2][k]) > Math.max(t[0][k], t[1][k], t[2][k]) + most || Math.min(t[0][k], t[1][k], t[2][k]) > Math.max(s[0][k], s[1][k], s[2][k]) + most;
    if (far) continue;
    for (let i = 0; i < 3; i++) {
      if (through(s[i], s[(i + 1) % 3], t) || through(t[i], t[(i + 1) % 3], s)) return 0;
      best = Math.min(best, over(s[i], t), over(t[i], s));
      for (let j = 0; j < 3; j++) best = Math.min(best, edges(s[i], s[(i + 1) % 3], t[j], t[(j + 1) % 3]));
    }
  }
  return best <= most * most ? Math.sqrt(best) : undefined;
}

/** How much slack: the contract's own, and the maker's. */
export interface Slack { size: number; place: number; row: number; line: number; ring: number; angle: number; gap: number; crumb: number }
export const CONTRACT: Slack = { size: 0.05, place: 0.05, row: 0.25, line: 0.1, ring: 0.15, angle: 15, gap: 0.02, crumb: 0.0005 };
export const STRICT: Slack = { size: 0.01, place: 0.012, row: 0.02, line: 0.05, ring: 0.1, angle: 8, gap: 0.005, crumb: 0.001 };

/** What of the spec the pieces do not keep; empty when they keep all of it. */
export function measure(spec: Spec, pieces: Piece[], slack: Slack = STRICT): string[] {
  const out: string[] = [], f = (v: number): string => String(Number(v.toPrecision(4)));
  const total = pieces.reduce((s, p) => s + p.area, 0), kept = pieces.filter((p) => p.area >= total * slack.crumb);
  if (kept.length !== pieces.length) out.push(`${pieces.length - kept.length} pieces too small to count`);
  const box = (ps: Piece[]): { lo: number[]; hi: number[] } => ({ lo: [0, 1, 2].map((a) => Math.min(...ps.map((p) => p.lo[a]))), hi: [0, 1, 2].map((a) => Math.max(...ps.map((p) => p.hi[a]))) });
  const all = box(pieces), long = Math.max(...[0, 1, 2].map((a) => all.hi[a] - all.lo[a])), near = (a: number, b: number): boolean => Math.abs(a - b) <= b * slack.size;
  DIMS.forEach((d, a) => { const want = spec.size[d], got = all.hi[a] - all.lo[a]; if (want !== undefined && !near(got, want)) out.push(`size.${d}: ${f(got)}, not ${want}`); });
  const of = new Map(spec.parts.map((p) => [p.role, kept.filter((q) => q.color === p.color)]));
  spec.parts.forEach((p, i) => {
    const mine = of.get(p.role)!, at = `parts[${i}]`;
    if (!mine.length) return void out.push(`${at}: nothing is ${p.color}`);
    if (p.count > 1 && mine.length !== p.count) return void out.push(`${at}.count: ${mine.length}, not ${p.count}`);
    const each = p.count > 1 ? mine : [box(mine)], c = each.map((b) => b.lo.map((v, a) => (v + b.hi[a]) / 2));
    for (const b of each) {
      const s = b.lo.map((v, a) => b.hi[a] - v);
      DIMS.forEach((d, a) => { if (p.size[d] !== undefined && !near(s[a], p.size[d]!)) out.push(`${at}.size.${d}: ${f(s[a])}, not ${p.size[d]}`); });
      if (p.size.thick !== undefined && !near(Math.min(...s), p.size.thick)) out.push(`${at}.size.thick: ${f(Math.min(...s))}, not ${p.size.thick}`);
      if (p.size.long !== undefined && !near(Math.max(...s), p.size.long)) out.push(`${at}.size.long: ${f(Math.max(...s))}, not ${p.size.long}`);
    }
    p.place.forEach((w, k) => {
      const no = (why: string): void => void out.push(`${at}.place[${k}] ${w.word}: ${why}`), tol = slack.place * long;
      if (w.word === 'row') {
        const a = AXES.indexOf(w.along), v = c.map((x) => x[a]).sort((x, y) => x - y), gaps = v.slice(1).map((x, j) => x - v[j]), mean = gaps.reduce((x, y) => x + y, 0) / gaps.length;
        if (gaps.some((g) => Math.abs(g - mean) > mean * slack.row || mean < long * 1e-3)) no('not evenly spaced');
        for (const b of [0, 1, 2]) if (b !== a && Math.max(...c.map((x) => x[b])) - Math.min(...c.map((x) => x[b])) > slack.line * long) no(`not one line (${AXES[b]})`);
        return;
      }
      if (w.word === 'ring') {
        const [u, v] = [[1, 2], [0, 2], [0, 1]][AXES.indexOf(w.about)], mu = c.reduce((s, x) => s + x[u], 0) / c.length, mv = c.reduce((s, x) => s + x[v], 0) / c.length;
        if (c.length < 2) return;
        const r = c.map((x) => Math.hypot(x[u] - mu, x[v] - mv)), mean = r.reduce((x, y) => x + y, 0) / r.length, t = c.map((x) => (Math.atan2(x[v] - mv, x[u] - mu) * 180) / Math.PI).sort((x, y) => x - y);
        if (mean < long * 1e-3 || r.some((x) => Math.abs(x - mean) > mean * slack.ring)) no('not one distance from the middle');
        if (t.some((x, j) => Math.abs((j ? x - t[j - 1] : x - t[t.length - 1] + 360) - 360 / t.length) > slack.angle)) no('not evenly round');
        return;
      }
      const other = of.get(w.of)!;
      if (!other.length) return;
      const q = box(other), beyond = (x: number[], a: number, side: number): boolean => (side > 0 ? x[a] >= q.hi[a] - tol : x[a] <= q.lo[a] + tol);
      const face = { above: [1, 1], below: [1, -1], right: [0, 1], left: [0, -1], front: [2, 1], back: [2, -1] } as Record<string, number[]>;
      if (face[w.word]) { if (!c.every((x) => beyond(x, face[w.word][0], face[w.word][1]))) no('a middle is not past that face'); return; }
      if (w.word === 'inside') { if (!each.every((b) => b.lo.every((v, a) => v >= q.lo[a] - tol && b.hi[a] <= q.hi[a] + tol))) no('sticks out'); return; }
      if (w.word === 'sides') { if (c.filter((x) => beyond(x, 0, -1)).length !== c.length / 2 || c.filter((x) => beyond(x, 0, 1)).length !== c.length / 2) no('not half and half'); return; }
      const where = new Set<string>();
      for (const x of c) {
        const d = [0, 2].map((a) => (x[a] - (q.lo[a] + q.hi[a]) / 2) / (q.hi[a] - q.lo[a]));
        if (d.some((v) => Math.abs(v) <= 0.25)) no('not at a corner'); else where.add(d.map(Math.sign).join());
      }
      if (where.size < 4) no('not at all four corners');
    });
  });
  // One object: every piece joined to the rest.
  const root = pieces.map((_, i) => i), find = (k: number): number => { while (root[k] !== k) k = root[k] = root[root[k]]; return k; };
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) if (find(i) !== find(j) && gap(pieces[i], pieces[j], slack.gap * long) !== undefined) root[find(j)] = find(i);
  const loose = new Set(pieces.map((_, i) => find(i))).size;
  if (loose > 1) out.push(`in ${loose} pieces that do not touch`);
  return [...new Set(out)];
}
