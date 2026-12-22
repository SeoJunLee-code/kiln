// A second ruler for bench/compare3d/CONTRACT.ko.md, written from its text alone and sharing nothing
// with measure.ts: two readings of one text find what either gets wrong. Where the text can be read
// two ways it takes both; `used` is the share of a limit that was used (over 1 fails), `notes` are
// what a stricter reader would fail.
//
//   node scripts/make3d/judge.ts bench/compare3d/practice.json [ID...] [--out DIR] [--jobs N] [--tight 0.5]
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { command } from '../../src/commands.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
type V3 = [number, number, number];
type Want = Record<string, any>;
const XYZ = ['x', 'y', 'z'], KEY: Record<string, string> = { width: 'x', height: 'y', depth: 'z', thick: 'min', long: 'max' };

// --- colours -----------------------------------------------------------------------------------
export const PALETTE: Record<string, string> = {
  black: '000000', white: 'ffffff', gray: '808080', red: 'ff0000', orange: 'ff8000', yellow: 'ffe000',
  green: '00a000', blue: '0050ff', purple: '8000c0', pink: 'ff80c0', brown: '8b4513',
};
/** The contract's own examples of a colour that is not in the table. */
export const EXAMPLES: Record<string, string> = { 333333: 'black', 505050: 'gray', c03028: 'red', '8b0000': 'red', '000080': 'blue', '5c4033': 'brown', ffc0cb: 'pink' };
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linOf = (hex: string): V3 => [0, 2, 4].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)) as V3;
export function lab([r, g, b]: V3): V3 {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389 / 27 + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const RAD = Math.PI / 180;
function de2000(p: V3, q: V3): number {
  const cm = (Math.hypot(p[1], p[2]) + Math.hypot(q[1], q[2])) / 2, g = 0.5 * (1 - Math.sqrt(cm ** 7 / (cm ** 7 + 25 ** 7)));
  const a1 = p[1] * (1 + g), a2 = q[1] * (1 + g), c1 = Math.hypot(a1, p[2]), c2 = Math.hypot(a2, q[2]);
  const h = (a: number, b: number): number => (a || b ? (Math.atan2(b, a) / RAD + 360) % 360 : 0), h1 = h(a1, p[2]), h2 = h(a2, q[2]);
  let dh = c1 * c2 ? h2 - h1 : 0; if (dh > 180) dh -= 360; if (dh < -180) dh += 360;
  const dl = q[0] - p[0], dc = c2 - c1, dH = 2 * Math.sqrt(c1 * c2) * Math.sin(dh / 2 * RAD), l = (p[0] + q[0]) / 2, c = (c1 + c2) / 2;
  let hm = h1 + h2; if (c1 * c2) hm = Math.abs(h1 - h2) <= 180 ? hm / 2 : (hm + (hm < 360 ? 360 : -360)) / 2;
  const t = 1 - 0.17 * Math.cos((hm - 30) * RAD) + 0.24 * Math.cos(2 * hm * RAD) + 0.32 * Math.cos((3 * hm + 6) * RAD) - 0.2 * Math.cos((4 * hm - 63) * RAD);
  const sl = 1 + 0.015 * (l - 50) ** 2 / Math.sqrt(20 + (l - 50) ** 2), sc = 1 + 0.045 * c, sh = 1 + 0.015 * c * t;
  const rt = -2 * Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * RAD);
  return Math.sqrt((dl / sl) ** 2 + (dc / sc) ** 2 + (dH / sh) ** 2 + rt * (dc / sc) * (dH / sh));
}
const parts94 = (p: V3, q: V3): [number, number, number, number] => {
  const c1 = Math.hypot(p[1], p[2]), c2 = Math.hypot(q[1], q[2]), dc = c1 - c2;
  return [p[0] - q[0], dc, Math.max(0, (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 - dc * dc), c1];
};
/** Distances in CIELAB; `p` is the colour read, `q` one of the table. */
export const FORMULAS: Record<string, (p: V3, q: V3) => number> = {
  de76: (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]),
  de94: (p, q) => { const [l, c, h, c1] = parts94(p, q); return Math.sqrt(l * l + (c / (1 + 0.045 * c1)) ** 2 + h / (1 + 0.015 * c1) ** 2); },
  de94t: (p, q) => { const [l, c, h, c1] = parts94(q, p); return Math.sqrt(l * l + (c / (1 + 0.045 * c1)) ** 2 + h / (1 + 0.015 * c1) ** 2); },
  cmc: (p, q) => {
    const [l, c, h, c1] = parts94(p, q), hue = (Math.atan2(p[2], p[1]) / RAD + 360) % 360, f = Math.sqrt(c1 ** 4 / (c1 ** 4 + 1900));
    const t = hue >= 164 && hue <= 345 ? 0.56 + Math.abs(0.2 * Math.cos((hue + 168) * RAD)) : 0.36 + Math.abs(0.4 * Math.cos((hue + 35) * RAD));
    const sl = p[0] < 16 ? 0.511 : 0.040975 * p[0] / (1 + 0.01765 * p[0]), sc = 0.0638 * c1 / (1 + 0.0131 * c1) + 0.638;
    return Math.sqrt((l / sl) ** 2 + (c / sc) ** 2 + h / (sc * (f * t + 1 - f)) ** 2);
  },
  de2000,
};
const LABS = Object.entries(PALETTE).map(([n, h]) => [n, lab(linOf(h))] as const);
const MORE = [...LABS, ...Object.entries(EXAMPLES).map(([h, n]) => [n, lab(linOf(h))] as const)];
// No distance reads all seven examples from the eleven alone (nor do weights on L, C and h), so whoever wrote
// them has them in the table too. `NAME` is a formula over the eighteen, `NAME-11` over the eleven.
export const READINGS = Object.keys(FORMULAS).flatMap((f) => [f, `${f}-11`]);
const read1 = new Map<string, string>();
export function nameOf(c: V3, by = 'de2000'): string {
  const key = `${by} ${c}`, was = read1.get(key); if (was) return was;
  const [f, few] = by.split('-'), p = lab(c), name = (few ? LABS : MORE).map(([n, l]) => [FORMULAS[f](p, l), n] as const).reduce((x, y) => (y[0] < x[0] ? y : x))[1];
  read1.set(key, name);
  return name;
}

// --- the model ----------------------------------------------------------------------------------
export interface Piece { color: string; lo: V3; hi: V3; area: number; tris: V3[][] }
export interface Model { pieces: Piece[]; all: Piece[]; area: number; lo: V3; hi: V3; odd: string[] }
const mul = (a: number[], b: number[]): number[] => a.map((_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[(i % 4) + 4 * k] * b[4 * Math.floor(i / 4) + k], 0));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const box = (pts: V3[]): [V3, V3] => [[0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))) as V3, [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))) as V3];
const union = (b: { lo: V3; hi: V3 }[]): { lo: V3; hi: V3 } => ({ lo: [0, 1, 2].map((i) => Math.min(...b.map((p) => p.lo[i]))) as V3, hi: [0, 1, 2].map((i) => Math.max(...b.map((p) => p.hi[i]))) as V3 });
const mid = (p: { lo: V3; hi: V3 }): V3 => [0, 1, 2].map((i) => (p.lo[i] + p.hi[i]) / 2) as V3;
const ext = (p: { lo: V3; hi: V3 }): V3 => sub(p.hi, p.lo);

/** Reads a GLB; `weld`: how near two corners are to be one place. Throws at what the contract says cannot be measured. */
export function readGlb(file: string, weld = 0, by = 'de2000'): Model {
  const b = readFileSync(file);
  if (b.length < 20 || b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2 || b.readUInt32LE(8) !== b.length) throw new Error('not a GLB 2');
  const n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n)), bin = b.subarray(20 + n + 8);
  for (const e of j.extensionsUsed ?? []) if (/draco|meshopt/i.test(e)) throw new Error(`cannot measure ${e}`);
  if (j.skins?.length || j.images?.length || j.buffers?.some((x: any) => x.uri)) throw new Error('cannot measure: a skin, a texture or a buffer outside');
  const read = (i: number): number[][] => {
    const a = j.accessors[i]; if (a.sparse) throw new Error('sparse');
    const v = j.bufferViews[a.bufferView], w = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as any)[a.type], [size, get, top] = ({
      5126: [4, 'readFloatLE', 1], 5125: [4, 'readUInt32LE', 1], 5123: [2, 'readUInt16LE', 65535], 5121: [1, 'readUInt8', 255] } as any)[a.componentType];
    const step = v.byteStride ?? size * w, from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return Array.from({ length: a.count }, (_, k) => Array.from({ length: w }, (_, c) => (bin as any)[get](from + k * step + c * size) / (a.normalized ? top : 1)));
  };
  const all: Piece[] = [], odd = new Set<string>();
  const walk = (id: number, m: number[]): void => {
    const o = j.nodes[id], t = o.translation ?? [0, 0, 0], [x, y, z, w] = o.rotation ?? [0, 0, 0, 1], s = o.scale ?? [1, 1, 1];
    const at = mul(m, o.matrix ?? [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0, 2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0, 2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, ...t, 1]);
    if (o.mesh !== undefined) {
      const tris: { p: V3[]; c: string }[] = [];
      for (const q of j.meshes[o.mesh].primitives) {
        if ((q.mode ?? 4) !== 4) throw new Error('not triangles');
        const pos = read(q.attributes.POSITION).map((p) => [0, 1, 2].map((i) => at[i] * p[0] + at[4 + i] * p[1] + at[8 + i] * p[2] + at[12 + i]) as V3);
        const col = q.attributes.COLOR_0 === undefined ? undefined : read(q.attributes.COLOR_0), f = j.materials?.[q.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        const idx = q.indices === undefined ? pos.map((_, i) => i) : read(q.indices).map((v) => v[0]);
        for (let i = 0; i + 2 < idx.length; i += 3) {
          const tri = idx.slice(i, i + 3), c = [0, 1, 2].map((k) => f[k] * (col ? tri.reduce((s, v) => s + col[v][k], 0) / 3 : 1)) as V3, name = nameOf(c, by);
          for (const g of READINGS) if (nameOf(c, g) !== name) odd.add(`${c.map((v) => v.toFixed(3))} is ${name} by ${by}, ${nameOf(c, g)} by ${g}`);
          tris.push({ p: tri.map((v) => pos[v]), c: name });
        }
      }
      // Triangles of one colour that share a place are one piece.
      const up = tris.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
      const seen = new Map<string, number>(), cell = weld || 1e-9;
      tris.forEach((t, i) => t.p.forEach((p) => {
        const k = p.map((v) => Math.round(v / cell));
        // A place near the edge of its cell is looked for in the next one too.
        const near = weld ? [-1, 0, 1].flatMap((a) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((c) => [k[0] + a, k[1] + b, k[2] + c]))) : [k];
        for (const c of near) { const was = seen.get(`${t.c} ${c}`); if (was !== undefined) up[root(i)] = root(was); }
        seen.set(`${t.c} ${k}`, i);
      }));
      const by1 = new Map<number, V3[][]>();
      tris.forEach((t, i) => { const r = root(i); if (!by1.has(r)) by1.set(r, []); by1.get(r)!.push(t.p); });
      for (const [r, ts] of by1) { const [lo, hi] = box(ts.flat()); all.push({ color: tris[r].c, lo, hi, tris: ts, area: ts.reduce((s, t) => s + Math.hypot(...cross(sub(t[1], t[0]), sub(t[2], t[0]))) / 2, 0) }); }
    }
    for (const c of o.children ?? []) walk(c, at);
  };
  for (const r of j.scenes[j.scene ?? 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  if (!all.length) throw new Error('no triangles');
  const area = all.reduce((s, p) => s + p.area, 0);
  return { all, pieces: all.filter((p) => p.area >= area * 0.0005), area, ...union(all), odd: [...odd] };
}

// --- how far apart two pieces are: the nearest of their surfaces ----------------------------------
function segs(p: V3, q: V3, r: V3, s: V3): number {
  const d1 = sub(q, p), d2 = sub(s, r), w = sub(p, r), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, w), c = dot(d1, w), b = dot(d1, d2), den = a * e - b * b, on = (v: number): number => Math.min(1, Math.max(0, v));
  if (a < 1e-18 || e < 1e-18) return Infinity;
  let u = den > 1e-14 * a * e ? on((b * f - c * e) / den) : 0, v = (b * u + f) / e;
  if (v < 0) { v = 0; u = on(-c / a); } else if (v > 1) { v = 1; u = on((b - c) / a); }
  return Math.hypot(...[0, 1, 2].map((i) => w[i] + d1[i] * u - d2[i] * v));
}
function toTri(p: V3, t: V3[]): number {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), l = Math.hypot(...n); if (l < 1e-15) return Infinity;
  for (let i = 0; i < 3; i++) if (dot(cross(sub(t[(i + 1) % 3], t[i]), sub(p, t[i])), n) < 0) return Infinity;
  return Math.abs(dot(sub(p, t[0]), n)) / l;
}
function pierces(p: V3, q: V3, t: V3[]): boolean {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), a = dot(sub(p, t[0]), n), b = dot(sub(q, t[0]), n);
  if (a * b >= 0) return false;
  const u = a / (a - b), x = [0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * u) as V3;
  return [0, 1, 2].every((i) => dot(cross(sub(t[(i + 1) % 3], t[i]), sub(x, t[i])), n) >= 0);
}
const boxGap = (a: { lo: V3; hi: V3 }, b: { lo: V3; hi: V3 }): number => Math.hypot(...[0, 1, 2].map((i) => Math.max(0, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i])));
export function gap(a: Piece, b: Piece, enough: number): number {
  let best = Infinity;
  const bb = b.tris.map((t) => { const [lo, hi] = box(t); return { lo, hi, t }; });
  for (const s of a.tris) {
    const [lo, hi] = box(s);
    for (const u of bb) {
      if (boxGap({ lo, hi }, u) >= best) continue;
      const t = u.t;
      for (let i = 0; i < 3; i++) {
        if (pierces(s[i], s[(i + 1) % 3], t) || pierces(t[i], t[(i + 1) % 3], s)) return 0;
        best = Math.min(best, toTri(s[i], t), toTri(t[i], s));
        for (let k = 0; k < 3; k++) best = Math.min(best, segs(s[i], s[(i + 1) % 3], t[k], t[(k + 1) % 3]));
      }
      if (best <= enough) return best;
    }
  }
  return best;
}
/** The widest gap that has to be crossed to go from piece to piece over the whole object. */
export function widest(ps: Piece[]): number {
  const L = Math.max(...ext(union(ps))), left = new Set(ps.keys()), far = ps.map(() => Infinity); let at = 0, most = 0;
  left.delete(0);
  while (left.size) {
    for (const i of left) if (boxGap(ps[at], ps[i]) < far[i]) far[i] = Math.min(far[i], gap(ps[at], ps[i], L * 1e-4));
    at = [...left].reduce((a, b) => (far[b] < far[a] ? b : a)); most = Math.max(most, far[at]); left.delete(at);
  }
  return most;
}

// --- what a spec asks for --------------------------------------------------------------------------
export function wantOf(spec: any): Want[] {
  const w: Want[] = [], color = (role: string): string => spec.parts.find((p: any) => p.role === role).color;
  // `with` ties both ways, and on through a part that has no move of its own.
  const tied = (p: any): any[] => { const on = [p]; for (const a of on) for (const b of spec.parts) if (!on.includes(b) && !b.move && (a.with === b.role || b.with === a.role)) on.push(b); return on.slice(1); };
  for (const k in spec.size ?? {}) w.push({ k: 'size', axis: KEY[k], m: spec.size[k] });
  for (const p of spec.parts) {
    w.push(p.count > 1 ? { k: 'count', color: p.color, n: p.count } : { k: 'has', color: p.color });
    for (const k in p.size ?? {}) w.push({ k: 'part', color: p.color, axis: KEY[k], m: p.size[k] });
    for (const s of p.place ?? []) w.push({ k: 'place', color: p.color, word: s.word, ...(s.of !== undefined ? { of: color(s.of) } : { axis: s.along ?? s.about }) });
    if (p.move) w.push({ k: 'move', how: p.move.kind, axis: p.move.axis, colors: [p, ...tied(p)].map((q) => q.color), ...(p.move.amount !== undefined ? { amount: p.move.amount } : {}), ...(p.move.together ? {} : { n: p.count }) });
  }
  return w;
}

export interface Verdict { items: Record<number, boolean>; fails: string[]; notes: string[]; tight: { what: string; used: number }[] }
type Say = { fail(item: number, what: string): void; use(item: number, what: string, share: number): void; note(what: string): void };

/** Item 4, on one reading of the pieces. */
export function shape(m: Model, want: Want[], say: Say): void {
  const L = Math.max(...ext(m)), of = (c: string): Piece[] => m.pieces.filter((p) => p.color === c);
  for (const w of want) {
    const what = Object.values(w).join(' '), rel = (got: number): void => say.use(4, `${what}: ${got.toFixed(4)}`, Math.abs(got / w.m - 1) / 0.05);
    if (w.k === 'size') { rel(ext(m)[XYZ.indexOf(w.axis)]); continue; }
    if (w.k === 'move') continue;
    const ps = of(w.color);
    if (!ps.length) { say.fail(4, `${what}: no such colour`); continue; }
    const one = want.some((x) => x.k === 'has' && x.color === w.color), each = one ? [union(ps)] : ps;
    if (w.k === 'count' && ps.length !== w.n) say.fail(4, `${what}: ${ps.length}`);
    if (w.k === 'part') for (const p of each) { const e = ext(p); rel(w.axis === 'min' ? Math.min(...e) : w.axis === 'max' ? Math.max(...e) : e[XYZ.indexOf(w.axis)]); }
    if (w.k !== 'place') continue;
    const cs = each.map(mid);
    if (w.of) {
      const rs = of(w.of); if (!rs.length) { say.fail(4, `${what}: nothing of that colour`); continue; }
      const r = union(rs), c0 = mid(r), e = ext(r), slack = 0.05 * L;
      // How far past the face; short of it, by what share of the 5%.
      const past = (c: V3, word: string): number => ({ above: c[1] - r.hi[1], below: r.lo[1] - c[1], right: c[0] - r.hi[0], left: r.lo[0] - c[0], front: c[2] - r.hi[2], back: r.lo[2] - c[2] } as any)[word];
      if (['above', 'below', 'left', 'right', 'front', 'back'].includes(w.word)) for (const c of cs) say.use(4, what, -past(c, w.word) / slack);
      else if (w.word === 'sides') {
        const l = cs.filter((c) => c[0] < c0[0]), g = cs.filter((c) => c[0] >= c0[0]);
        if (Math.abs(l.length - g.length) > cs.length % 2) say.fail(4, `${what}: ${l.length} left, ${g.length} right`);
        for (const c of l) say.use(4, what, -past(c, 'left') / slack);
        for (const c of g) say.use(4, what, -past(c, 'right') / slack);
      } else if (w.word === 'inside') { for (const p of each) say.use(4, what, Math.max(...[0, 1, 2].map((i) => Math.max(r.lo[i] - p.lo[i], p.hi[i] - r.hi[i]))) / slack); }
      else if (w.word === 'corners') {
        const at = new Map<string, number>();
        for (const c of cs) {
          const k = [0, 2].map((i) => (c[i] - c0[i]) / e[i]); at.set(k.map((v) => v > 0).join(), 1);
          // At a quarter it fails; half way from there to the corner uses half.
          for (const v of k) say.use(4, what, Math.abs(v) <= 0.25 ? 2 : Math.max(0, 1 - (Math.abs(v) - 0.25) / 0.25));
        }
        if (at.size !== 4) say.fail(4, `${what}: ${at.size} corners`);
      } else say.fail(4, `${what}: what word is that`);
    } else if (w.word === 'row') {
      const a = XYZ.indexOf(w.axis), s = cs.map((c) => c[a]).sort((p, q) => p - q), g = s.slice(1).map((v, i) => v - s[i]), mean = g.reduce((p, q) => p + q, 0) / (g.length || 1);
      if (g.length && mean < 1e-6) say.fail(4, `${what}: all in one place`);
      for (const v of g) say.use(4, `${what}: spacing`, Math.abs(v / mean - 1) / 0.25);
      for (const i of [0, 1, 2]) if (i !== a) say.use(4, `${what}: off the line`, (Math.max(...cs.map((c) => c[i])) - Math.min(...cs.map((c) => c[i]))) / (0.1 * L));
      if (g.length && mean < 0.02 * L) say.note(`${what}: middles only ${mean.toFixed(3)} apart`);
    } else if (w.word === 'ring') {
      const [u, v] = [0, 1, 2].filter((i) => i !== XYZ.indexOf(w.axis)), hub = [u, v].map((i) => cs.reduce((s, c) => s + c[i], 0) / cs.length);
      // About their own middle; the object's own, or that of the rest, is another way to read it.
      const round = (h: number[]): number => {
        const d = cs.map((c) => Math.hypot(c[u] - h[0], c[v] - h[1])), md = d.reduce((p, q) => p + q, 0) / d.length, t = cs.map((c) => Math.atan2(c[v] - h[1], c[u] - h[0]) / RAD).sort((p, q) => p - q);
        return md < 1e-6 ? 9 : Math.max(...d.map((x) => Math.abs(x / md - 1) / 0.15), ...t.map((x, i) => Math.abs((i ? x - t[i - 1] : x - t[t.length - 1] + 360) - 360 / t.length) / 15));
      };
      say.use(4, what, round(hub));
      if (cs.length < 2) say.note(`${what}: one alone`);
      const alike = Math.max(...[0, 1, 2].map((i) => Math.max(...cs.map((c) => c[i])) - Math.min(...cs.map((c) => c[i]))).filter((_, i) => i === XYZ.indexOf(w.axis)));
      if (alike > 0.1 * L) say.note(`${what}: ${alike.toFixed(3)} apart along the axis`);
    } else say.fail(4, `${what}: what word is that`);
  }
}

// --- the scene -------------------------------------------------------------------------------------
type Q = [number, number, number, number];
const qm = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
interface Pose { c: V3; own: Q; chain: Q }
async function scene(dir: string, m: Model, want: Want[], say: Say): Promise<void> {
  const { run } = await import('../../src/run.ts'), { loadMods } = await import('../../src/load.ts'), ONE = 65536;
  const file = join(dir, 'scene.kiln');
  if (!existsSync(file)) return say.fail(5, 'no scene.kiln');
  const text = readFileSync(file, 'utf8'), go = async (t: string, o: any): Promise<any> => run(t, { file, mods: await loadMods(t, file), ...o });
  const lines = text.split('\n').filter((l) => /^\s*expect\s/.test(l)), by = lines.map((l) => /^\s*expect\s+reach\s+player\s+goal\s+by\s+(\d+)\s*$/.exec(l)?.[1]).filter(Boolean).map(Number);
  if (by.length !== 1 || by[0] > 1800) return say.fail(5, 'expect reach player goal by N (N <= 1800) is not there once');
  const num = (w: any, id: number, c: string, f: string): number => w.get(id, c)[f] / ONE;
  const place = (w: any, id: number): { lo: V3; hi: V3 } => { const lo = ['x', 'y', 'z'].map((k) => num(w, id, 'pos', k)) as V3; return { lo, hi: ['w', 'h', 'd'].map((k, i) => lo[i] + num(w, id, 'box', k)) as V3 }; };
  const turn = (w: any, id: number): Q => { const r = w.get(id, 'rot'); if (!r) return [0, 0, 0, 1]; const h = r.angle / ONE / 2 * RAD, q: Q = [0, 0, 0, Math.cos(h)]; q[XYZ.indexOf(r.axis)] = Math.sin(h); return q; };
  const chain = (w: any, id: number): Q => { const p = w.get(id, 'parent'); return p ? qm(chain(w, w.ids.get(p.to)), turn(w, id)) : w.get(id, 'quat') ? own(w, id) : turn(w, id); };
  const own = (w: any, id: number): Q => { const q = w.get(id, 'quat'); return q ? [q.x / ONE, q.y / ONE, q.z / ONE, q.w / ONE] : turn(w, id); };
  // As it stands.
  let first: any; await go(text, { ticks: 0, each: (w: any) => { first ??= w; } });
  const names: string[] = [...first.ids.keys()], objs = names.filter((n) => n.startsWith('object')), moving = objs.filter((n) => n.startsWith('object_moving'));
  for (const n of ['player', 'goal']) if (!names.includes(n)) return say.fail(5, `no ${n}`);
  if (!objs.length) return say.fail(5, 'no object');
  for (const c of ['pos', 'box', 'ctrl']) if (!first.has(first.ids.get('player'), c)) say.fail(5, `player has no ${c}`);
  for (const c of ['pos', 'box']) if (!first.has(first.ids.get('goal'), c)) return say.fail(5, `goal has no ${c}`);
  const drawn: { n: string; glb: Model; at: { lo: V3; hi: V3 } }[] = [];
  for (const n of objs) {
    const id = first.ids.get(n), mesh = first.get(id, 'sprite')?.mesh;
    if (!mesh) { if (moving.includes(n)) say.fail(5, `${n} draws no mesh`); continue; }
    const glb = readGlb(join(dir, mesh)), at = place(first, id), e = ext(at), g = ext(glb);
    for (const i of [0, 1, 2]) say.use(5, `${n} box ${XYZ[i]} against its GLB`, Math.abs(e[i] - g[i]) / Math.max(g[i], 1e-9) / 0.05);
    for (const q of [own(first, id), chain(first, id)]) if (Math.abs(q[3]) < 0.99999) say.fail(5, `${n} begins turned`);
    drawn.push({ n, glb, at });
  }
  if (!drawn.length) return say.fail(5, 'no object entity draws a GLB');
  const whole = union(drawn.map((d) => d.at)), e = ext(whole), L = Math.max(...ext(m));
  for (const i of [0, 1, 2]) say.use(5, `all objects together, ${XYZ[i]}`, Math.abs(e[i] / ext(m)[i] - 1) / 0.05);
  const tally = (ps: Piece[]): Record<string, number> => ps.reduce((o, p) => ({ ...o, [p.color]: (o[p.color] ?? 0) + 1 }), {} as Record<string, number>);
  // The 0.05% of each GLB's own surface, or of them all.
  const apart = drawn.flatMap((d) => d.glb.pieces), total = drawn.reduce((s, d) => s + d.glb.area, 0), joint = drawn.flatMap((d) => d.glb.all).filter((p) => p.area >= total * 0.0005);
  const same = (a: any, b: any): boolean => [...Object.keys(a), ...Object.keys(b)].every((k) => a[k] === b[k]);
  for (const t of [tally(apart), tally(joint)]) if (!same(t, tally(m.pieces))) say.fail(5, `pieces by colour ${JSON.stringify(t)}, object.glb ${JSON.stringify(tally(m.pieces))}`);
  // Each colour stands where object.glb has it (not asked, but a scene that shuffles the parts is wrong).
  for (const c of Object.keys(tally(m.pieces))) {
    const here = drawn.flatMap((d) => d.glb.pieces.filter((p) => p.color === c).map((p) => { const o = mid(d.at), g = mid(d.glb), q = mid(p); return [o[0] + q[0] - g[0] - mid(whole)[0], -(o[1] - (q[1] - g[1]) - mid(whole)[1]), o[2] + q[2] - g[2] - mid(whole)[2]] as V3; }));
    const there = m.pieces.filter((p) => p.color === c).map((p) => sub(mid(p), mid(m)));
    const off = Math.max(...there.map((t) => Math.min(...here.map((h) => Math.hypot(...sub(h, t))))));
    if (off > 0.02 * L) say.note(`${c} stands ${off.toFixed(3)} from where object.glb has it`);
  }
  const pl = place(first, first.ids.get('player')), gl = place(first, first.ids.get('goal'));
  if (mid(pl)[0] >= whole.lo[0]) say.fail(5, 'player does not begin left of the object'); else if (pl.hi[0] >= whole.lo[0]) say.note('player begins touching the object from the left');
  if (mid(gl)[0] <= mid(whole)[0]) say.fail(5, 'goal is not right of the middle of the object'); else if (gl.lo[0] < whole.hi[0]) say.note('goal overlaps the object in x');
  // With no key; and with only `right`, with and without the object in the way.
  if ((await go(text, { input: '' })).ok) say.fail(5, 'the goal is reached with no key');
  const walk = async (t: string): Promise<V3[]> => { const o: V3[] = []; await go(t, { input: '0 right down', ticks: by[0], each: (w: any) => { o.push(place(w, w.ids.get('player')).lo); } }); return o; };
  const soft = text.replace(/^entity object[\s\S]*?(?=^entity |^expect |(?![\s\S]))/gm, (b) => b.replace(/^\s+solid.*\n/gm, ''));
  const hit = await walk(text), free = await walk(soft), diff = Math.max(...free.slice(0, hit.length).map((p, i) => Math.hypot(p[0] - hit[i][0], p[2] - hit[i][2])));
  if (diff < 0.05) say.fail(5, `right alone: the object changes nothing (${diff.toFixed(3)})`); else if (diff < 0.5) say.note(`right alone: only ${diff.toFixed(3)} m between blocked and free`);
  const end = hit[hit.length - 1][0];
  if (end >= gl.lo[0]) say.note('right alone gets as far as the goal');
  // Solved, then played to its last expect.
  const s = spawnSync(process.execPath, [join(ROOT, 'src/cli.ts'), 'solve', file, '--budget', '60', '--out', join(dir, 'judge.input')], { encoding: 'utf8', timeout: 90000 });
  if (s.status !== 0 || !existsSync(join(dir, 'judge.input'))) return say.fail(5, `solve: ${(s.stdout + s.stderr).slice(-200)}`);
  const input = readFileSync(join(dir, 'judge.input'), 'utf8'), tick = Number(/solved tick=(\d+)/.exec(s.stdout)?.[1] ?? NaN), track = new Map<string, Pose[]>();
  const played = await go(text, { input, each: (w: any) => { for (const n of moving) { const id = w.ids.get(n); if (id === undefined) continue; if (!track.has(n)) track.set(n, []); track.get(n)!.push({ c: mid(place(w, id)), own: own(w, id), chain: chain(w, id) }); } } });
  if (!played.ok) say.fail(5, 'the solved input does not pass');
  const moves = want.filter((w) => w.k === 'move'), used = new Set<string>();
  for (const w of moves) {
    const mine = moving.filter((n) => { const g = drawn.find((d) => d.n === n)?.glb; return g?.pieces.some((p) => p.color === w.colors[0]); }), what = `${w.how} ${w.axis} ${w.colors.join('+')}`;
    if (w.n !== undefined ? mine.length !== w.n : !mine.length) say.fail(5, `${what}: ${mine.length} moving entities, ${w.n ?? 'at least 1'} asked`);
    for (const c of w.colors) for (const n of mine) if (!drawn.find((d) => d.n === n)!.glb.pieces.some((p) => p.color === c)) say.fail(5, `${what}: ${n} has no ${c}`);
    for (const n of mine) {
      used.add(n);
      const t = track.get(n)!, a = XYZ.indexOf(w.axis);
      for (const how of ['own', 'chain'] as const) {
        let sum = 0, most = 0, off = 0, plain = 0, when = 0;
        for (let i = 1; i < t.length; i++) {
          const p = t[i - 1][how], d = qm(t[i][how], [-p[0], -p[1], -p[2], p[3]]), v = Math.hypot(d[0], d[1], d[2]), g = 2 * Math.atan2(v, Math.abs(d[3])) / RAD * Math.sign(d[3] || 1);
          sum += v ? g * d[a] / v : 0; off = Math.max(off, v > 1e-4 ? Math.hypot(...[0, 1, 2].filter((k) => k !== a).map((k) => d[k])) / v * Math.abs(g) : 0);
          if (Math.abs(sum) > most + 1e-3) { most = Math.abs(sum); when = i; }
          const o = t[0][how], r = qm(t[i][how], [-o[0], -o[1], -o[2], o[3]]); plain = Math.max(plain, 2 * Math.acos(Math.min(1, Math.abs(r[3]))) / RAD);
        }
        if (w.how === 'turn') {
          say.use(5, `${what} ${n} (${how}): ${most.toFixed(2)}`, Math.abs(most / w.amount - 1) / 0.05);
          if (w.amount <= 180) say.use(5, `${what} ${n} (${how}, from the start): ${plain.toFixed(2)}`, Math.abs(plain / w.amount - 1) / 0.05);
        } else if (w.how === 'spin') say.use(5, `${what} ${n} (${how}): ${most.toFixed(1)}`, most > 360 ? Math.max(0, 1 - (most - 360) / 36) : 2);
        else if (plain > 0.5) say.fail(5, `${what}: ${n} turns ${plain.toFixed(1)}`);
        if (w.how !== 'slide' && off > 0.05) say.fail(5, `${what}: ${n} turns off its axis`);
        if (when > tick) say.note(`${what}: still moving when the goal is reached (${when} > ${tick})`);
      }
      const gone = t.map((p) => sub(p.c, t[0].c)), far = Math.max(...gone.map((g) => Math.hypot(...g))), along = Math.max(...gone.map((g) => Math.abs(g[a])));
      if (w.how === 'slide') {
        say.use(5, `${what} ${n}: ${far.toFixed(4)}`, Math.abs(far / w.amount - 1) / 0.05); say.use(5, `${what} ${n} along: ${along.toFixed(4)}`, Math.abs(along / w.amount - 1) / 0.05);
      } else if (Math.max(...gone.map((g) => Math.abs(g[a]))) > 0.001) say.fail(5, `${what}: ${n} goes along its axis`);
    }
  }
  if (used.size !== moving.length) say.fail(5, `${moving.length - used.size} moving entities nobody asked for`);
}

// --- all of it ---------------------------------------------------------------------------------------
const checked = new Map<string, Promise<[string, string, number]>>();
/** Judges `dir` on a copy of it elsewhere. `items`: which of 1 to 5 (4 and 5 need 1). */
export async function judge(dir: string, want: Want[], items = [1, 2, 3, 4, 5]): Promise<Verdict> {
  const v: Verdict = { items: { 1: true, 2: true, 3: true, 4: true, 5: true }, fails: [], notes: [], tight: [] };
  const say: Say = {
    fail: (i, what) => { v.items[i] = false; const l = `item${i} ${what}`; if (!v.fails.includes(l)) v.fails.push(l); },
    use: (i, what, share) => { if (!(share <= 1 + 1e-9)) say.fail(i, `${what} (${share.toFixed(2)} of the limit)`); v.tight.push({ what: `item${i} ${what}`, used: share }); },
    note: (what) => { if (!v.notes.includes(what)) v.notes.push(what); },
  };
  let m: Model;
  try { m = readGlb(join(dir, 'object.glb')); } catch (e) { for (const i of [1, 2, 3, 4, 5]) v.items[i] = false; v.fails.push(`item1 object.glb: ${(e as Error).message}`); return v; }
  const at = mkdtempSync(join(tmpdir(), 'judge-'));
  try {
    cpSync(dir, at, { recursive: true });
    const glbs = readdirSync(at).filter((f) => /\.glb$/i.test(f));
    if (items.includes(2)) {
      const g = createRequire(import.meta.url)(join(ROOT, 'tools/gltf-validator/node_modules/gltf-validator'));
      for (const f of glbs) { const r = await g.validateBytes(new Uint8Array(readFileSync(join(at, f)))); if (r.issues.numErrors || r.issues.numWarnings) say.fail(2, `${f}: ${r.issues.messages[0]?.message}`); if (r.issues.numInfos || r.issues.numHints) say.note(`validator info in ${f}: ${r.issues.messages[0]?.message}`); }
    }
    if (items.includes(3)) {
      const said = await Promise.all(['scene.kiln', ...glbs].map((f) => {
        // The same bytes are checked once: the tree and the player are in every folder.
        const key = f === 'scene.kiln' ? at : `${f} ${createHash('sha256').update(readFileSync(join(at, f))).digest('hex')}`;
        if (!checked.has(key)) checked.set(key, command('check', { file: join(at, f) } as any).then((r) => [f, r.text, r.code]));
        return checked.get(key)!;
      }));
      for (const [f, o, n] of said) { const bad = o.split('\n').filter((l) => /^\s*[WE] K\d+/.test(l) && !/K37[578]\b/.test(l)); if (bad.length || (n && !/K37[578]\b/.test(o))) say.fail(3, `${f}: ${bad[0] ?? o.slice(0, 200)}`); }
      const L = Math.max(...ext(m)), g = widest(m.pieces); say.use(3, `widest gap ${g.toFixed(4)}`, g / L / 0.02);
    }
    if (items.includes(4)) {
      shape(m, want, say);
      for (const o of m.odd) say.note(`colour ${o}`);
      // The same by every colour formula, and with corners a little apart taken as one.
      for (const other of [...READINGS.map((f) => readGlb(join(dir, 'object.glb'), 0, f)), ...[1e-6, 1e-5, 1e-4, 1e-3].map((w) => readGlb(join(dir, 'object.glb'), w))]) {
        const a = other.pieces.map((p) => p.color).sort().join(), b = m.pieces.map((p) => p.color).sort().join(); if (a !== b) say.fail(4, `read another way the pieces are ${a}, not ${b}`);
      }
      const small = m.all.filter((p) => p.area < m.area * 0.001); if (small.length) say.note(`${small.length} pieces under 0.1% of the surface`);
    }
    if (items.includes(5)) try { await scene(at, m, want, say); } catch (e) { say.fail(5, `${(e as Error).message}`.slice(0, 300)); }
  } finally { rmSync(at, { recursive: true, force: true }); }
  return v;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (n: string, d: string): string => { const i = a.indexOf(n); return i < 0 ? d : a.splice(i, 2)[1]; };
  const keep = opt('--out', ''), jobs = Number(opt('--jobs', '4')), [part, of] = opt('--part', '1/1').split('/').map(Number), tightAt = Number(opt('--tight', '0.5')), [file, ...ids] = a, set = JSON.parse(readFileSync(file, 'utf8'));
  const out = resolve(keep || mkdtempSync(join(tmpdir(), 'judged-'))); mkdirSync(out, { recursive: true });
  const make = (spec: any, id: string): Promise<{ code: number; text: string; s: number; dir: string }> => new Promise((ok) => {
    const dir = join(out, id), f = join(out, `${id}.json`), t = performance.now(); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir); writeFileSync(f, JSON.stringify(spec));
    const c = spawn(process.execPath, ['scripts/make3d.ts', f, '--out', dir], { cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME } }); let o = '';
    c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { o += d; }); c.on('close', (n) => ok({ code: n ?? 1, text: o, s: (performance.now() - t) / 1000, dir }));
  });
  const flat = (x: any): unknown[] => Object.entries({ ...x, colors: [...(x.colors ?? [])].sort() }).sort((p, q) => (p[0] < q[0] ? -1 : 1));
  const todo: (() => Promise<void>)[] = [], rows: string[] = []; let bad = 0, n = 0, slow = 0; const tight: [number, string][] = [], notes: string[] = [];
  for (const w of set.words) if (!ids.length || ids.includes(w.id)) for (const [kind, spec] of [['spec', w.spec], ['alt', w.alt], ['other', { ...w.spec, name: w.other }]] as const) todo.push(async () => {
    const want = wantOf(spec), id = `${w.id}-${kind}`; n++;
    if (kind !== 'alt' && w.want && JSON.stringify(want.map((x) => flat(x))) !== JSON.stringify(w.want.map(flat))) rows.push(`${id} NOTE want differs from the file's`);
    const r = await make(spec, id); slow = Math.max(slow, r.s);
    const v = await judge(r.dir, w.want && kind !== 'alt' ? w.want : want);
    if (r.code) { v.items[1] = false; v.fails.unshift(`item1 exit ${r.code} ${r.text.slice(-300)}`); }
    if (v.fails.length) { bad++; rows.push(`${id} FAIL ${v.fails.slice(0, 5).join('\n    ')}`); }
    for (const x of v.tight) if (x.used > tightAt) tight.push([x.used, `${id} ${x.what}`]);
    for (const x of v.notes) notes.push(`${id} ${x}`);
  });
  for (const x of set.bad ?? []) if (!ids.length || ids.includes(x.id)) todo.push(async () => {
    n++; const r = await make(x.spec, x.id), e = r.text.split('\n').filter((l) => /^E \S+ \S/.test(l)).map((l) => l.split(' ')[1]);
    if (!r.code || existsSync(join(r.dir, 'object.glb')) || !e.some((f) => x.fields.includes(f))) { bad++; rows.push(`${x.id} FAIL not refused as asked (${r.code}): ${r.text.slice(0, 200)}`); }
  });
  if (of === 1 && jobs > 1) {
    // Most of the work is in this process, so it is shared out among several, each with its own specs.
    rmSync(out, { recursive: true, force: true });
    const said = await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise<string>((ok) => {
      const c = spawn(process.execPath, [fileURLToPath(import.meta.url), file, ...ids, '--part', `${i + 1}/${jobs}`, '--tight', String(tightAt), ...(keep ? ['--out', keep] : [])]); let o = '';
      c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { o += d; }); c.on('close', () => ok(o));
    })));
    const ends = said.map((t) => /: (\d+) of (\d+) pass, slowest ([\d.]+)/.exec(t)), rank = (l: string): string => (l.startsWith('note') ? '1' : l.startsWith('tight') ? `2${(9 - Number(l.split(' ')[1])).toFixed(2)}` : '0');
    console.log(said.flatMap((t) => t.trimEnd().split('\n').filter((l) => !/ pass, slowest /.test(l))).filter(Boolean).sort((x, y) => (rank(x) < rank(y) ? -1 : rank(x) > rank(y) ? 1 : 0)).join('\n'));
    const sum = (i: number): number => ends.reduce((s, e) => s + Number(e?.[i] ?? NaN), 0);
    console.log(`${file}: ${sum(1)} of ${sum(2)} pass, slowest ${Math.max(...ends.map((e) => Number(e?.[3])))} s`);
    process.exit(sum(1) === sum(2) ? 0 : 1);
  }
  todo.splice(0, todo.length, ...todo.filter((_, i) => i % of === part - 1));
  await Promise.all(Array.from({ length: 1 }, async () => { for (let t; (t = todo.shift());) await t(); }));
  for (const r of rows.sort()) console.log(r);
  for (const x of notes.sort()) console.log('note', x);
  for (const [u, x] of tight.sort((p, q) => q[0] - p[0]).slice(0, 60)) console.log('tight', u.toFixed(2), x);
  console.log(`${file}: ${n - bad} of ${n} pass, slowest ${slow.toFixed(1)} s`);
  if (!keep) rmSync(out, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
}
