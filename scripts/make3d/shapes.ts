// A laid-out part as triangles, and the triangles as a GLB. Every piece fills its box exactly (its
// extremes are its box's), is one closed solid, and is a node of its own.
import { NAMED, linear } from './measure.ts';
import { WALL, type Box, type Layout, type Open, type Placed } from './layout.ts';
import type { Color, Spec } from './spec.ts';

/** Corner places, and polygons of them wound counter-clockwise seen from outside; `smooth` ones share normals. */
export interface Solid { p: number[][]; faces: { v: number[]; smooth?: boolean }[] }

/** The shades drawn: each reads as its name, by a margin, and is easier on the eye than the pure color. */
const SHADE: Partial<Record<Color, string>> = { black: '#1c1c20', white: '#f7f7f4', gray: '#9a9da0', red: '#e81616', orange: '#ff8a10', yellow: '#ffe21a', green: '#10b020', blue: '#2060ff', purple: '#9030d0', pink: '#ff9ccc', brown: '#a05a28' };
export const shade = (c: Color): number[] => { const h = SHADE[c] ?? NAMED[c]; return [1, 3, 5].map((i) => Number(linear(parseInt(h.slice(i, i + 2), 16) / 255).toFixed(6))); };

const at = (b: Box, f: number[]): number[] => f.map((t, a) => (t === 0 ? b.lo[a] : t === 1 ? b.hi[a] : b.lo[a] + (b.hi[a] - b.lo[a]) * t));

export function block(b: Box, chamfer: number): Solid {
  const c = Math.min(chamfer, 0.09 * Math.min(...b.lo.map((v, a) => b.hi[a] - v)));
  if (c <= 0) {
    const p = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(b, [i & 1, (i >> 1) & 1, i >> 2]));
    return { p, faces: [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]].map((v) => ({ v })) };
  }
  // Each corner is three places, one on each of its faces.
  const p: number[][] = [], id = (i: number, a: number): number => i * 3 + a;
  for (let i = 0; i < 8; i++) for (let a = 0; a < 3; a++) p.push([0, 1, 2].map((k) => { const up = (i >> k) & 1; return k === a ? (up ? b.hi[k] : b.lo[k]) : up ? b.hi[k] - c : b.lo[k] + c; }));
  const faces: { v: number[] }[] = [];
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, w = (a + 2) % 3;
    for (const up of [0, 1]) {
      const q = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => id((up << a) | (x << u) | (y << w), a));
      faces.push({ v: up ? q : q.reverse() });
    }
    // The edges along this axis.
    for (const x of [0, 1]) for (const y of [0, 1]) {
      const i = (x << u) | (y << w), j = i | (1 << a), q = [id(i, u), id(i, w), id(j, w), id(j, u)];
      faces.push({ v: x === y ? q : q.reverse() });
    }
  }
  for (let i = 0; i < 8; i++) { const odd = ((i & 1) + ((i >> 1) & 1) + (i >> 2)) % 2, q = [id(i, 0), id(i, 1), id(i, 2)]; faces.push({ v: odd ? q : q.reverse() }); }
  return { p, faces };
}

/** A box hollowed from the front or the top. */
export function tub(b: Box, open: 'front' | 'top'): Solid {
  const a = open === 'front' ? 2 : 1, inner: Box = { lo: b.lo.map((v) => v + WALL), hi: b.hi.map((v, k) => (k === a ? v : v - WALL)) };
  const cube = block(b, 0), hole = block(inner, 0), mouth = open === 'front' ? 5 : 3;
  const p = [...cube.p, ...hole.p], faces = cube.faces.filter((_, i) => i !== mouth);
  hole.faces.forEach((f, i) => { if (i !== mouth) faces.push({ v: f.v.map((v) => v + 8).reverse() }); });
  const rim = cube.faces[mouth].v;
  rim.forEach((v, i) => { const w = rim[(i + 1) % 4]; faces.push({ v: [v, w, w + 8, v + 8] }); });
  return { p, faces };
}

/** How wide a turned shape is at each height, both 0 to 1. */
type Profile = number[][];
const arc = (n: number, from: number, to: number): number[] => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
const near = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;
const PROFILES: Record<string, Profile> = {
  round: [[1, 0], [1, 1]],
  cone: [[1, 0], [0.12, 1]],
  dome: arc(6, 0, Math.PI / 2).map((t) => [near(Math.cos(t)), near(Math.sin(t))]),
  ball: arc(12, -Math.PI / 2, Math.PI / 2).map((t) => [near(Math.cos(t)), near((Math.sin(t) + 1) / 2)]),
};
const SIDES = 24;

/** A profile turned round an axis of its box. */
export function turned(b: Box, profile: Profile, axis: number): Solid {
  const u = (axis + 1) % 3, w = (axis + 2) % 3, p: number[][] = [], rings: number[][] = [], faces: Solid['faces'] = [];
  const mid = b.lo.map((v, a) => (v + b.hi[a]) / 2), half = b.lo.map((v, a) => (b.hi[a] - v) / 2);
  for (const [r, h] of profile) {
    const ring: number[] = [];
    for (let i = 0; i < (r > 0 ? SIDES : 1); i++) {
      const t = (2 * Math.PI * i) / SIDES, c = near(Math.cos(t)) * r, s = near(Math.sin(t)) * r, q = [0, 0, 0];
      // The four furthest places are exactly the box's sides.
      q[u] = c === 1 ? b.hi[u] : c === -1 ? b.lo[u] : mid[u] + half[u] * c;
      q[w] = s === 1 ? b.hi[w] : s === -1 ? b.lo[w] : mid[w] + half[w] * s;
      q[axis] = at(b, [h, h, h])[axis];
      ring.push(p.push(q) - 1);
    }
    rings.push(ring);
  }
  for (let k = 0; k + 1 < rings.length; k++) {
    const a = rings[k], c = rings[k + 1];
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES, v = a.length === 1 ? [a[0], c[j], c[i]] : c.length === 1 ? [a[i], a[j], c[0]] : [a[i], a[j], c[j], c[i]];
      faces.push({ v, smooth: true });
    }
  }
  if (rings[0].length > 1) faces.push({ v: [...rings[0]].reverse() });
  if (rings[rings.length - 1].length > 1) faces.push({ v: rings[rings.length - 1] });
  return { p, faces };
}

/** How wide a profile is at a height. */
function widthAt(f: Profile, h: number): number {
  for (let i = 0; i + 1 < f.length; i++) if (h <= f[i + 1][1]) { const [r0, h0] = f[i], [r1, h1] = f[i + 1]; return h1 === h0 ? r1 : r0 + ((r1 - r0) * Math.max(0, h - h0)) / (h1 - h0); }
  return f[f.length - 1][0];
}

/** Which axis a round part is turned on: the one whose two others are most alike. */
function axisOf(b: Box): number {
  const s = b.lo.map((v, a) => b.hi[a] - v);
  let best = 1, least = Infinity;
  for (const a of [1, 2, 0]) { const u = s[(a + 1) % 3], w = s[(a + 2) % 3], d = Math.abs(u - w) / Math.max(u, w); if (d < least - 1e-6) { least = d; best = a; } }
  return best;
}

/** Which parts are drawn as plain boxes, whatever their roles suggest, and whether edges are sharp. */
export interface Plain { boxed: Set<number>; sharp?: boolean }
/** The ways to draw a layout, best first: as the roles suggest, then ever more parts as boxes, which touch wherever their boxes do. */
export function plainer(l: Layout): Plain[] {
  const round = l.parts.filter((p) => p.hint.shape && p.hint.shape !== 'box').map((p) => p.part), out: Plain[] = [{ boxed: new Set() }];
  for (const a of round) out.push({ boxed: new Set([a]) });
  if (round.length > 2) for (const [i, a] of round.entries()) for (const b of round.slice(i + 1)) out.push({ boxed: new Set([a, b]) });
  if (round.length > 1) out.push({ boxed: new Set(round) });
  return [...out, { boxed: new Set(round), sharp: true }];
}

export interface Drawn { color: Color; role: string; solid: Solid }

export function draw(spec: Spec, l: Layout, extra: Color, plain: Plain): Drawn[] {
  const out: Drawn[] = [];
  const profileOf = (p: Placed): Profile | undefined => {
    if (p.open || !p.hint.shape || p.hint.shape === 'box' || plain.boxed.has(p.part)) return undefined;
    return PROFILES[p.hint.shape];
  };
  for (const p of l.parts) {
    const part = spec.parts[p.part], color = part?.color ?? extra, role = part?.role ?? 'joint', profile = profileOf(p);
    // A band round a turned part it is inside of: the same shape, a little proud of it.
    const holder = part?.place.map((w) => ('of' in w && w.word === 'inside' ? l.parts[spec.parts.findIndex((q) => q.role === w.of)] : undefined)).find((h) => h && h.boxes.length === 1);
    const round = holder && profileOf(holder), s = part?.size ?? {};
    const band = round && holder && (holder.hint.shape !== 'round' || axisOf(holder.boxes[0]) === 1) && !profile && s.width === undefined && s.depth === undefined && s.long === undefined && part.place.every((w) => w.word === 'inside' || (w.word === 'row' && w.along === 'y'));
    for (const b of p.boxes) {
      let solid: Solid;
      if (band) {
        const o = holder.boxes[0], tall = o.hi[1] - o.lo[1], lo = (b.lo[1] - o.lo[1]) / tall, hi = (b.hi[1] - o.lo[1]) / tall, wide = Math.max(widthAt(round, lo), widthAt(round, hi), ...round.filter((q) => q[1] > lo && q[1] < hi).map((q) => q[0]));
        const proud = 0.004, cut = [lo, ...round.map((q) => q[1]).filter((h) => h > lo + 1e-6 && h < hi - 1e-6), hi].map((h) => [widthAt(round, h) / wide, (h - lo) / (hi - lo)]);
        const wideBox: Box = { lo: [...b.lo], hi: [...b.hi] };
        for (const a of [0, 2]) { const m = (o.lo[a] + o.hi[a]) / 2, half = ((o.hi[a] - o.lo[a]) / 2) * wide + proud; wideBox.lo[a] = m - half; wideBox.hi[a] = m + half; }
        // At the very tip of a ball a band has no width left to turn: a block then.
        solid = !(wide > 1e-3) || cut.some(([r, h], i) => i > 0 && (h - cut[i - 1][1] < 1e-6 || r + cut[i - 1][0] < 1e-3)) || lo >= hi ? block(b, 0) : turned(wideBox, cut.map(([r, h]) => [r < 1e-6 ? 0 : r, h]), 1);
      } else if (p.open === 'top' && p.hint.shape === 'round' && !plain.boxed.has(p.part)) {
        const s = b.lo.map((v, a) => b.hi[a] - v), r = 1 - (2 * WALL) / Math.min(s[0], s[2]);
        solid = turned(b, [[1, 0], [1, 1], [r, 1], [r, WALL / s[1]]], 1);
      } else if (p.open) solid = tub(b, p.open as Exclude<Open, undefined>);
      else if (!profile && holder?.open === 'top' && holder.hint.shape === 'round' && !plain.boxed.has(holder.part) && p.boxes.length === 1) solid = turned(b, PROFILES.round, 1);
      else if (profile) solid = turned(b, profile, p.hint.shape === 'round' ? axisOf(b) : 1);
      else solid = block(b, plain.sharp ? 0 : 0.006);
      out.push({ color, role, solid });
    }
  }
  return out;
}

/** The pieces as a GLB in metres, standing on y = 0 with the middle at x = z = 0; and its size. */
export function glb(drawn: Drawn[], long: number): { bytes: Uint8Array; size: number[] } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const d of drawn) for (const q of d.solid.p) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); }
  const from = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const colors = [...new Set(drawn.map((d) => d.color))], chunks: Uint8Array[] = [];
  const json: any = {
    asset: { version: '2.0', generator: 'kiln make3d' }, scene: 0, scenes: [{ nodes: drawn.map((_, i) => i) }], nodes: [], meshes: [],
    materials: colors.map((c) => ({ name: c, pbrMetallicRoughness: { baseColorFactor: [...shade(c), 1], metallicFactor: 0, roughnessFactor: 0.7 } })),
    accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }],
  };
  let length = 0;
  const add = (data: Float32Array | Uint16Array, target: number, count: number, type: string, more: object = {}): number => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength), pad = (4 - (bytes.length % 4)) % 4;
    json.bufferViews.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, target });
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: data instanceof Float32Array ? 5126 : 5123, count, type, ...more });
    chunks.push(bytes, new Uint8Array(pad)); length += bytes.length + pad;
    return json.accessors.length - 1;
  };
  for (const { color, role, solid } of drawn) {
    const p = solid.p.map((q) => q.map((v, a) => Math.fround((v - from[a]) * long)));
    const normal = (v: number[]): number[] => {
      // The polygon's own, by the sum over its edges.
      const n = [0, 0, 0];
      v.forEach((i, k) => { const q = p[i], r = p[v[(k + 1) % v.length]]; n[0] += (q[1] - r[1]) * (q[2] + r[2]); n[1] += (q[2] - r[2]) * (q[0] + r[0]); n[2] += (q[0] - r[0]) * (q[1] + r[1]); });
      return n;
    };
    const soft = p.map(() => [0, 0, 0]);
    for (const f of solid.faces) if (f.smooth) { const n = normal(f.v); for (const i of f.v) for (let a = 0; a < 3; a++) soft[i][a] += n[a]; }
    const pos: number[] = [], nor: number[] = [], index: number[] = [], shared = new Map<number, number>();
    const put = (i: number, n: number[]): number => { const l = Math.hypot(...n) || 1; pos.push(...p[i]); nor.push(...n.map((v) => Math.fround(v / l))); return pos.length / 3 - 1; };
    for (const f of solid.faces) {
      const n = f.smooth ? undefined : normal(f.v);
      const v = f.v.map((i) => { if (n) return put(i, n); let k = shared.get(i); if (k === undefined) shared.set(i, (k = put(i, soft[i]))); return k; });
      for (let k = 1; k + 1 < v.length; k++) index.push(v[0], v[k], v[k + 1]);
    }
    const least = [0, 1, 2].map((a) => Math.min(...p.map((q) => q[a]))), most = [0, 1, 2].map((a) => Math.max(...p.map((q) => q[a])));
    const attributes = { POSITION: add(Float32Array.from(pos), 34962, pos.length / 3, 'VEC3', { min: least, max: most }), NORMAL: add(Float32Array.from(nor), 34962, nor.length / 3, 'VEC3') };
    json.meshes.push({ name: role, primitives: [{ attributes, indices: add(Uint16Array.from(index), 34963, index.length, 'SCALAR'), material: colors.indexOf(color) }] });
    json.nodes.push({ name: role, mesh: json.meshes.length - 1 });
  }
  json.buffers[0].byteLength = length;
  const text = new TextEncoder().encode(JSON.stringify(json)), tl = (text.length + 3) & ~3, out = new Uint8Array(28 + tl + length), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, tl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + tl); out.set(text, 20);
  dv.setUint32(20 + tl, length, true); dv.setUint32(24 + tl, 0x004e4942, true);
  let o = 28 + tl;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return { bytes: out, size: hi.map((v, a) => (v - lo[a]) * long) };
}
