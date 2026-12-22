// Where every piece of a spec goes and what shape it has (bench/compare3d/CONTRACT.ko.md, DESIGN.ko.md).
//
// How: the pieces of one part are the same box, set out in a fixed pattern (a line, a circle, corners), so on
// each axis a part is three numbers: its middle m, half its size h, and how far the pattern spreads r. In those
// numbers every word of the contract is a straight-line inequality, so all of a spec's conditions are one
// linear program. What must hold is a hard row, what looks right (touching, lined up, sensible sizes) a soft
// one. The choices that are not lines (which pattern, which side is `thick`, which part reaches the edge of
// the whole) are searched. Pieces that still do not touch are joined by struts in a colour the spec does not use.
//
// Nothing here looks at a name or a role. Same spec and same attempt, same answer, on every OS: only
// + - * / and sqrt, and sines rounded to nine places.
import type { Axis, Part, Spec } from './spec.ts';
import type { Solid } from './glb.ts';

type V3 = [number, number, number];
const AXES: Axis[] = ['x', 'y', 'z'];
const DIM = ['width', 'height', 'depth'] as const;
const A3 = [0, 1, 2];
/** The words that put a part beyond another on x, y and z. */
const WORDS_ON = [['left', 'right', 'sides'], ['above', 'below'], ['front', 'back']];
const round = (v: number): number => Math.round(v * 1e9) / 1e9 + 0;

// ---------------------------------------------------------------------------------------------------------
// Linear programs

/** A straight-line expression: a constant and variables with their factors. */
class Lin {
  c: number; t: Map<number, number>;
  constructor(c = 0, t: Map<number, number> = new Map()) { this.c = c; this.t = t; }
  static v(i: number, k = 1): Lin { return new Lin(0, new Map([[i, k]])); }
  add(o: Lin | number, k = 1): Lin {
    if (typeof o === 'number') return new Lin(this.c + o * k, this.t);
    const t = new Map(this.t);
    for (const [i, v] of o.t) t.set(i, (t.get(i) ?? 0) + v * k);
    return new Lin(this.c + o.c * k, t);
  }
  sub(o: Lin | number): Lin { return this.add(o, -1); }
  mul(k: number): Lin { return new Lin(this.c * k, new Map([...this.t].map(([i, v]) => [i, v * k]))); }
  at(x: Float64Array): number { let s = this.c; for (const [i, v] of this.t) s += v * x[i]; return s; }
}
/** e <= 0, e = 0, or a cost of `over` per unit above 0 and `under` per unit below. */
interface Row { id: number; e: Lin; kind: 'le' | 'eq' | 'soft'; over: number; under: number }

/** Least cost of one connected set of rows over its variables (all >= 0): a two-phase dense tableau. */
function simplex(rows: Row[], vars: number[], spent: { work: number }): Float64Array | null {
  const col = new Map(vars.map((v, i) => [v, i])), nv = vars.length, m = rows.length;
  // Two columns a row (over and under, or the slack), then one artificial where the start needs it.
  let art = nv + 2 * m;
  const plan = rows.map((r) => {
    const rhs = -r.e.c;
    if (r.kind === 'soft') return { sign: rhs >= 0 ? 1 : -1, basis: 0, art: -1 };
    if (r.kind === 'le' && rhs >= 0) return { sign: 1, basis: 0, art: -1 };
    return { sign: rhs >= 0 ? 1 : -1, basis: 0, art: art++ };
  });
  const n = art, W = n + 1, T = new Float64Array((m + 1) * W), cost = new Float64Array(n), basis = new Int32Array(m);
  rows.forEach((r, i) => {
    const s = plan[i].sign, o = i * W, a = nv + 2 * i;
    for (const [v, k] of r.e.t) T[o + col.get(v)!] += s * k;
    T[o + n] = s * -r.e.c;
    if (r.kind === 'soft') {
      T[o + a] = -s; T[o + a + 1] = s; cost[a] = r.over; cost[a + 1] = r.under; basis[i] = s > 0 ? a + 1 : a;
    } else {
      if (r.kind === 'le') T[o + a] = s;
      if (plan[i].art >= 0) { T[o + plan[i].art] = 1; basis[i] = plan[i].art; } else basis[i] = a;
    }
  });
  const artFrom = nv + 2 * m, z = m * W;
  const pivot = (r: number, c: number): void => {
    const o = r * W, k = 1 / T[o + c], nz: number[] = [];
    for (let j = 0; j < W; j++) if (T[o + j] !== 0) { T[o + j] *= k; nz.push(j); }
    T[o + c] = 1;
    for (let i = 0; i <= m; i++) {
      if (i === r) continue;
      const q = i * W, f = T[q + c];
      if (f === 0) continue;
      for (const j of nz) T[q + j] -= f * T[o + j];
      T[q + c] = 0;
    }
    basis[r] = c;
  };
  const run = (limit: number): void => {
    for (let step = 0; step < 6000; step++) {
      let c = -1, best = -1e-9;
      for (let j = 0; j < limit; j++) if (T[z + j] < best) { c = j; if (step > 600) break; best = T[z + j]; }
      if (c < 0) return;
      let r = -1, least = Infinity;
      for (let i = 0; i < m; i++) {
        const a = T[i * W + c];
        if (a <= 1e-9) continue;
        const q = Math.max(0, T[i * W + n]) / a;
        if (q < least - 1e-12 || (q <= least + 1e-12 && r >= 0 && basis[i] < basis[r])) { least = Math.min(q, least); r = i; }
      }
      if (r < 0) return;
      pivot(r, c);
      spent.work += m * W;
    }
  };
  if (art > artFrom) {
    for (let i = 0; i < m; i++) if (basis[i] >= artFrom) for (let j = 0; j < W; j++) if (j < artFrom || j === n) T[z + j] -= T[i * W + j];
    run(artFrom);
    if (T[z + n] < -1e-7) return null;
    for (let i = 0; i < m; i++) if (basis[i] >= artFrom) for (let j = 0; j < artFrom; j++) if (Math.abs(T[i * W + j]) > 1e-7) { pivot(i, j); break; }
  }
  T.fill(0, z, z + W);
  for (let j = 0; j < artFrom; j++) T[z + j] = cost[j];
  for (let i = 0; i < m; i++) { const k = basis[i] < artFrom ? cost[basis[i]] : 0; if (k) for (let j = 0; j < W; j++) T[z + j] -= k * T[i * W + j]; }
  run(artFrom);
  const x = new Float64Array(nv);
  for (let i = 0; i < m; i++) if (basis[i] < nv) x[basis[i]] = T[i * W + n];
  return x;
}

/** Rows that share no variable are separate programs; each is solved once and its answer kept. */
class Program {
  names = 0; next = 0; work = 0; known = new Map<string, Float64Array | null>();
  variable(): number { return this.names++; }
  row(kind: Row['kind'], e: Lin, over = 0, under = 0): Row { return { id: this.next++, e, kind, over, under }; }
  /** The values, or null when the hard rows cannot all hold. */
  solve(rows: Row[]): Float64Array | null {
    const up = Array.from({ length: this.names }, (_, i) => i);
    const root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (const r of rows) { let first = -1; for (const [i] of r.e.t) { if (first < 0) first = i; else up[root(i)] = root(first); } }
    const groups = new Map<number, Row[]>();
    for (const r of rows) {
      const [first] = r.e.t.keys();
      if (first === undefined) { if ((r.kind === 'le' && r.e.c > 1e-9) || (r.kind === 'eq' && Math.abs(r.e.c) > 1e-9)) return null; continue; }
      const g = root(first), l = groups.get(g);
      if (l) l.push(r); else groups.set(g, [r]);
    }
    const x = new Float64Array(this.names);
    for (const l of groups.values()) {
      const key = l.map((r) => r.id).join(' '), vars = [...new Set(l.flatMap((r) => [...r.e.t.keys()]))].sort((a, b) => a - b);
      let got = this.known.get(key);
      if (got === undefined) this.known.set(key, got = simplex(l, vars, this));
      if (!got) return null;
      vars.forEach((v, i) => { x[v] = got![i]; });
    }
    return x;
  }
  cost(rows: Row[], x: Float64Array): number {
    let s = 0;
    for (const r of rows) if (r.kind === 'soft') { const e = r.e.at(x); s += e > 0 ? e * r.over : -e * r.under; }
    return s;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Patterns: how the pieces of one part are set out

interface Pattern {
  /** For each axis, where each piece is: middle + spread x this. */
  k: number[][];
  /** The two axes of a circle: they share one spread. */
  tie?: [number, number];
  /** Bars that point out from the middle: half of each piece's box on each axis, as a share of the spread. */
  spoke?: { half: number[][]; angle: [number, number][]; about: number; len: number; wide: number; hub: number };
  /** -1 or 1 for each piece: which side (`sides`), and which corner on x and z (`corners`). */
  side?: number[]; corner?: [number[], number[]];
  /** Pieces stay apart when, on each axis that has a number here, spread x number >= one piece's size. */
  apart: V3;
}

const line = (n: number): number[] => Array.from({ length: n }, (_, i) => (n === 1 ? 0 : round(-1 + (2 * i) / (n - 1))));
const refs = (p: Part, ...words: string[]): string[] => (p.place ?? []).filter((q) => q.of !== undefined && (!words.length || words.includes(q.word))).map((q) => q.of!);
const word = (p: Part, w: string): boolean => (p.place ?? []).some((q) => q.word === w);
const axisOf = (p: Part, w: string): number[] => [...new Set((p.place ?? []).filter((q) => q.word === w).map((q) => AXES.indexOf((q.along ?? q.about)!)))];

/** The ways to keep every pair of pieces apart: on x by at least dx, or else on y by dy, or else on z by dz. */
function aparts(k: number[][], n: number): V3[] {
  if (n === 1) return [[0, 0, 0]];
  const gaps: number[][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) gaps.push(A3.map((a) => Math.abs(k[a][i] - k[a][j])));
  const levels = A3.map((a) => {
    const all = [...new Set(gaps.map((g) => round(g[a])))].filter((v) => v > 0.02).sort((p, q) => p - q);
    return [0, ...(all.length > 7 ? all.slice(0, 7) : all)];
  });
  const found: V3[] = [];
  for (const dx of levels[0]) for (const dy of levels[1]) {
    const left = gaps.filter((g) => !(dx && g[0] >= dx - 1e-9) && !(dy && g[1] >= dy - 1e-9));
    const dz = left.length ? Math.min(...left.map((g) => g[2])) : 0;
    if (left.length && dz <= 0.02) continue;
    found.push([dx, dy, round(dz)]);
  }
  // A smaller number is a tighter rule; 0 is none. Drop what another way never does worse than.
  const v = (d: number): number => (d === 0 ? Infinity : d);
  const kept = found.filter((f, i) => !found.some((g, j) => j !== i && A3.every((a) => v(g[a]) >= v(f[a])) && (A3.some((a) => v(g[a]) > v(f[a])) || j < i)));
  const score = (f: V3): number => Math.min(...f.map(v));
  return kept.sort((p, q) => score(q) - score(p));
}

/** Every pattern the part's words allow, the most natural first. */
function patterns(p: Part, turn: number): Pattern[] {
  const n = p.count, out: Pattern[] = [], rows = axisOf(p, 'row'), ring = axisOf(p, 'ring')[0], sides = word(p, 'sides'), corners = word(p, 'corners');
  const push = (k: number[][], more: Omit<Pattern, 'k' | 'apart'> = {}): void => { for (const apart of aparts(k, n).slice(0, 6)) out.push({ k, apart, ...more }); };
  const halves = (v: number[], few = Math.floor(n / 2)): number[] => {
    const order = v.map((_, i) => i).sort((a, b) => v[a] - v[b] || a - b), s = new Array<number>(n).fill(1);
    for (let i = 0; i < few; i++) s[order[i]] = -1;
    return s;
  };
  const even = (v: number[]): boolean => {
    const s = [...v].sort((a, b) => a - b), d = s.slice(1).map((x, i) => x - s[i]), mean = (s[n - 1] - s[0]) / (n - 1);
    return n < 2 || (mean > 0.05 && d.every((x) => Math.abs(x - mean) < 0.15 * mean));
  };
  const covers = (sx: number[], sz: number[]): boolean => new Set(sx.map((s, i) => `${s} ${sz[i]}`)).size >= Math.min(4, n);

  if (ring !== undefined) {
    const [b, c] = A3.filter((a) => a !== ring), sizes = p.size ?? {};
    const up = n === 4 && ring === 1 ? 45 : ring === 0 ? 0 : 90, step = 360 / n / 8;
    const starts = [...A3, 3, 4, 5, 6, 7].map((j) => up + j * step);
    if (rows.length) starts.push(18.43494882, 71.56505118);
    const list = starts.map((deg) => {
      const angle = Array.from({ length: n }, (_, i): [number, number] => { const t = ((deg + (360 * i) / n) * Math.PI) / 180; return [round(Math.cos(t)), round(Math.sin(t))]; });
      return { angle, clear: Math.min(...angle.map((v) => Math.min(b === 0 && (sides || corners) ? Math.abs(v[0]) : 1, c === 2 && corners ? Math.abs(v[1]) : 1))) };
    });
    // Words that need a clear left and right (or corners) take the turn that keeps every piece clearest of the middle.
    if (sides || corners) list.sort((p, q) => (Math.abs(p.clear - q.clear) < 1e-6 ? 0 : q.clear - p.clear));
    for (const { angle } of list) {
      const k: number[][] = [[], [], []];
      k[b] = angle.map((v) => v[0]); k[c] = angle.map((v) => v[1]);
      if (rows.some((a) => a !== ring && !even(k[a]))) continue;
      const free: number[][] = [new Array(n).fill(0)];
      if (rows.includes(ring)) free[0] = line(n);
      else if (ring === 0 && sides) free[0] = Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1));
      else if (ring !== 1 && corners) free[0] = Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1));
      if (ring !== 1 && corners && !rows.includes(ring)) {
        // The circle gives one of the two corner axes; the other alternates on each side of it.
        const other = ring === 0 ? k[2] : k[0], s = halves(other), seen: Record<number, number> = { [-1]: 0, 1: 0 };
        free.unshift(s.map((q) => (seen[q]++ % 2 ? 1 : -1) * (n === 2 ? q : 1)));
      }
      // Large pieces that cannot stand apart on the circle can still be layers along its axis.
      if (!rows.includes(ring) && n > 1) free.push(line(n));
      for (const f of free) {
        if (corners && ring !== 1 && f === free[free.length - 1] && free.length > 2) continue;
        k[ring] = f;
        const side = sides ? halves(k[0]) : undefined;
        const sx = k[0].map((v) => (v < 0 ? -1 : 1)), sz = k[2].map((v) => (v < 0 ? -1 : 1));
        if (corners && !covers(sx, sz)) continue;
        const more = { tie: [b, c] as [number, number], side, corner: corners ? [side ?? sx, sz] as [number[], number[]] : undefined };
        const loose = A3.every((a) => a === ring || sizes[DIM[a]] === undefined) && sizes.thick === undefined && sizes.long === undefined;
        if (ring !== 1 && loose && n >= 2 && !rows.length && !corners && !sides && turn % 3 !== 2) {
          const inner = n > 6 ? 0.35 : 0.2, half = (1 - inner), tan = round(Math.tan(Math.PI / Math.max(n, 3))), wide = round(Math.min(0.17, inner * 0.8 * tan));
          const h: number[][] = [[], [], []];
          h[b] = angle.map((v) => Math.abs(v[0]) * half + Math.abs(v[1]) * wide); h[c] = angle.map((v) => Math.abs(v[1]) * half + Math.abs(v[0]) * wide); h[ring] = new Array(n).fill(0);
          out.push({ k: k.map((v) => [...v]), apart: [0, 0, 0], ...more, spoke: { half: h, angle, about: ring, len: half, wide, hub: inner * 1.35 } });
        }
        push(k.map((v) => [...v]), more);
      }
    }
    return out;
  }

  const base: number[][] = A3.map((a) => (rows.includes(a) ? line(n) : new Array(n).fill(0)));
  let side: number[] | undefined;
  if (sides) { if (rows.includes(0)) side = halves(base[0]); else side = base[0] = Array.from({ length: n }, (_, i) => (i % 2 || n === 1 ? 1 : -1)); }
  const sets: { k: number[][]; corner?: [number[], number[]] }[] = [];
  if (corners) {
    const sx = side ?? (rows.includes(0) ? halves(base[0]) : undefined), sz = rows.includes(2) ? halves(base[2]) : undefined;
    const alternate = (s: number[]): number[] => { const seen: Record<number, number> = { [-1]: 0, 1: 0 }; return s.map((q) => (seen[q]++ % 2 ? -1 : 1)); };
    const quad = [[-1, -1], [1, 1], [1, -1], [-1, 1]], pairs: [number[], number[]][] = [];
    if (sx && sz) pairs.push([sx, sz]);
    else if (sx) { if (n < 3) pairs.push([sx, sx.map(() => 1)]); pairs.push([sx, alternate(sx)]); if (n < 4) pairs.push([sx, sx.map((s) => -s)]); }
    else if (sz) { if (n < 3) pairs.push([sz.map(() => 1), sz]); pairs.push([alternate(sz), sz]); if (n < 4) pairs.push([sz.map((s) => -s), sz]); }
    else pairs.push([quad[0], quad[1]].map((_, a) => Array.from({ length: n }, (_, i) => quad[i % 4][a])) as [number[], number[]]);
    for (const [cx, cz] of pairs) {
      const k = [rows.includes(0) ? base[0] : cx, base[1], rows.includes(2) ? base[2] : cz];
      if (covers(cx, cz) || n < 4) sets.push({ k, corner: [cx, cz] });
    }
  } else sets.push({ k: base });

  for (const { k, corner } of sets) {
    const groups = new Map<string, number[]>();
    for (let i = 0; i < n; i++) { const key = A3.map((a) => k[a][i]).join(' '), l = groups.get(key); if (l) l.push(i); else groups.set(key, [i]); }
    if ([...groups.values()].every((g) => g.length === 1)) { push(k, { side, corner }); continue; }
    // Pieces the words leave at one place are spread on an axis no word has taken.
    const spread = (a: number): number[] => { const v = [...k[a]]; for (const g of groups.values()) line(g.length).forEach((t, i) => { v[g[i]] = t; }); return v; };
    const inner = (a: number): number[] => { const v = [...k[a]]; for (const g of groups.values()) g.forEach((i, j) => { v[i] = round(k[a][i] * (1 - (0.4 * j) / Math.max(1, g.length - 1))); }); return v; };
    const free = A3.filter((a) => k[a].every((v) => v === 0) && !rows.includes(a));
    if (corner) { for (const a of [0, 2]) if (!rows.includes(a)) push(A3.map((b) => (b === a ? inner(a) : k[b])), { side, corner }); }
    else if (!side && n === 4 && (word(p, 'below') || word(p, 'above') || !refs(p).length)) push([[-1, 1, 1, -1], k[1], [-1, -1, 1, 1]]);
    const order = word(p, 'left') || word(p, 'right') || side ? [2, 1, 0] : word(p, 'inside') ? [1, 0, 2] : [0, 2, 1];
    for (const a of order) if (free.includes(a)) push(A3.map((b) => (b === a ? spread(a) : k[b])), { side, corner });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Which side is `thick` and which is `long`

/** Exact full sizes on x, y, z where the spec fixes them, and the least and most the others may be. */
interface Sides { full: (number | undefined)[]; least: number; most: number }

function sidesOf(p: Part, ref: V3, post: boolean, bar = false, lie = -1, level = false): Sides[] {
  const s = p.size ?? {}, full = DIM.map((d) => s[d]), { thick, long } = s, row = axisOf(p, 'row')[0], ring = axisOf(p, 'ring')[0];
  const by = (v: number[]): number[] => [...A3].sort((a, b) => v[a] - v[b] || a - b);
  const flat = row !== undefined ? row : post ? 0 : bar ? 1 : ring !== undefined && ring !== 1 ? ring
    : word(p, 'sides') || word(p, 'left') || word(p, 'right') ? 0 : word(p, 'front') || word(p, 'back') ? 2 : word(p, 'above') || word(p, 'below') || level ? 1 : by(ref)[0];
  const tall = lie >= 0 ? lie : post || word(p, 'sides') ? 1 : row === 1 || word(p, 'above') || word(p, 'below') || word(p, 'inside') ? 0 : by(ref)[2];
  const thins = thick === undefined ? [-1] : [...new Set([flat, 0, 2, 1])], longs = long === undefined ? [-1] : [...new Set([tall, 1, 0, 2])];
  const out: Sides[] = [];
  for (const l of longs) for (const t of thins) {
    const f = [...full];
    if (t >= 0) { if (f[t] === undefined) f[t] = thick; else if (Math.abs(f[t]! - thick!) > 0.06 * thick!) continue; }
    if (l >= 0) { if (l === t && thick !== long) continue; if (f[l] === undefined) f[l] = long; else if (Math.abs(f[l]! - long!) > 0.06 * long!) continue; }
    if (f.some((v) => v !== undefined && ((thick !== undefined && v < thick * 0.94) || (long !== undefined && v > long * 1.06)))) continue;
    out.push({ full: f, least: thick ?? 0, most: long ?? Infinity });
  }
  return out.length ? out : [{ full, least: 0, most: Infinity }];
}

// ---------------------------------------------------------------------------------------------------------
// Closed shapes

interface Mesh { positions: number[]; triangles: number[] }
/** A solid with what the joints need: its box, boxes surely within its matter, and which part and piece it is. */
interface Body { solid: Solid; lo: V3; hi: V3; matter: { lo: V3; hi: V3 }[] }

/** Rings of the same number of corners, joined one to the next and closed at both ends; turned outward. */
function loft(rings: V3[][]): Mesh {
  const n = rings[0].length, positions = rings.flat(2), triangles: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + ((i + 1) % n), c = a + n, d = b + n;
    triangles.push(a, b, d, a, d, c);
  }
  const top = (rings.length - 1) * n;
  for (let i = 1; i + 1 < n; i++) triangles.push(0, i + 1, i, top, top + i, top + i + 1);
  return outward({ positions, triangles });
}
function outward(m: Mesh): Mesh {
  const p = m.positions, t = m.triangles;
  let v = 0;
  for (let f = 0; f < t.length; f += 3) {
    const [a, b, c] = [t[f] * 3, t[f + 1] * 3, t[f + 2] * 3];
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  if (v < 0) for (let f = 0; f < t.length; f += 3) [t[f + 1], t[f + 2]] = [t[f + 2], t[f + 1]];
  return m;
}

/** A box with its edges cut by `b`: its flat faces still reach exactly h. */
function block(c: V3, h: V3, b: number): Mesh {
  const ring = (y: number, d: number): V3[] => {
    const x = h[0] - d, z = h[2] - d;
    return [[x - b, z], [x, z - b], [x, -z + b], [x - b, -z], [-x + b, -z], [-x, -z + b], [-x, z - b], [-x + b, z]].map(([u, w]) => [c[0] + u, c[1] + y, c[2] + w]);
  };
  return loft([ring(-h[1], b), ring(-h[1] + b, 0), ring(h[1] - b, 0), ring(h[1], b)]);
}

/** A round bar along `axis`; the corners on the two other axes reach exactly h. */
function round3(c: V3, h: V3, axis: number, b: number): Mesh {
  const u = (axis + 1) % 3, w = (axis + 2) % 3, n = 24;
  const ring = (t: number, d: number): V3[] => Array.from({ length: n }, (_, i) => {
    const a = (i * Math.PI * 2) / n, v: V3 = [0, 0, 0];
    v[axis] = c[axis] + t; v[u] = c[u] + round(Math.cos(a)) * (h[u] - d); v[w] = c[w] + round(Math.sin(a)) * (h[w] - d);
    return v;
  });
  const t = h[axis];
  return loft([ring(-t, b), ring(-t + b, 0), ring(t - b, 0), ring(t, b)]);
}

/** The faces of a cube as corner signs, each going round it outward: axis, side, four corners. */
const FACES = A3.flatMap((a) => [-1, 1].map((s) => {
  const u = (a + 1) % 3, w = (a + 2) % 3, loop = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const v: V3 = [0, 0, 0]; v[a] = s; v[u] = p; v[w] = q; return v; });
  return { a, s, loop: s > 0 ? loop : loop.reverse() };
}));

/** A box of walls `wall` thick, open on one face: one closed piece. */
function shell(c: V3, h: V3, wall: number, axis: number, sign: number): Mesh {
  const positions: number[] = [], triangles: number[] = [];
  const id = (v: V3, inner: boolean): number => (inner ? 8 : 0) + (v[0] > 0 ? 1 : 0) + (v[1] > 0 ? 2 : 0) + (v[2] > 0 ? 4 : 0);
  for (const inner of [false, true]) for (let i = 0; i < 8; i++) for (const a of A3) {
    const s = i & (1 << a) ? 1 : -1;
    positions.push(c[a] + s * (h[a] - (inner && !(a === axis && s === sign) ? wall : 0)));
  }
  const quad = (a: number, b: number, d: number, e: number): void => { triangles.push(a, b, d, a, d, e); };
  for (const f of FACES) {
    const o = f.loop.map((v) => id(v, false)), i = f.loop.map((v) => id(v, true));
    if (f.a === axis && f.s === sign) for (let k = 0; k < 4; k++) quad(o[k], o[(k + 1) % 4], i[(k + 1) % 4], i[k]);
    else { quad(o[0], o[1], o[2], o[3]); quad(i[3], i[2], i[1], i[0]); }
  }
  return outward({ positions, triangles });
}

/** Do two surfaces cut each other? An edge of one goes through a face of the other. */
function cuts(a: Body, b: Body): boolean {
  if (A3.some((k) => a.lo[k] > b.hi[k] || b.lo[k] > a.hi[k])) return false;
  const one = (e: Solid, f: Solid): boolean => {
    const p = e.positions, q = f.positions, lo = A3.map((k) => Math.max(a.lo[k], b.lo[k])), hi = A3.map((k) => Math.min(a.hi[k], b.hi[k]));
    const near = (s: Solid): number[] => {
      const l: number[] = [];
      for (let t = 0; t < s.triangles.length; t += 3) {
        const v = [0, 1, 2].map((k) => s.triangles[t + k] * 3), r = s.positions;
        if (A3.every((k) => Math.min(r[v[0] + k], r[v[1] + k], r[v[2] + k]) <= hi[k] && Math.max(r[v[0] + k], r[v[1] + k], r[v[2] + k]) >= lo[k])) l.push(...v);
      }
      return l;
    };
    const E = near(e), F = near(f);
    const vol = (r: number[], i: number, s: number, j: number, k: number): number => {
      const ax = r[i] - p[s], ay = r[i + 1] - p[s + 1], az = r[i + 2] - p[s + 2], bx = r[j] - p[s], by = r[j + 1] - p[s + 1], bz = r[j + 2] - p[s + 2], cx = r[k] - p[s], cy = r[k + 1] - p[s + 1], cz = r[k + 2] - p[s + 2];
      return ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    };
    for (let i = 0; i < E.length; i += 3) for (let k = 0; k < 3; k++) {
      const s = E[i + k], t = E[i + ((k + 1) % 3)];
      if (s > t) continue;
      const d = [p[t] - p[s], p[t + 1] - p[s + 1], p[t + 2] - p[s + 2]];
      for (let j = 0; j < F.length; j += 3) {
        const [x, y, z] = [F[j], F[j + 1], F[j + 2]], v0 = vol(q, x, s, y, z);
        const ux = q[y] - q[x], uy = q[y + 1] - q[x + 1], uz = q[y + 2] - q[x + 2], wx = q[z] - q[x], wy = q[z + 1] - q[x + 1], wz = q[z + 2] - q[x + 2];
        const nd = (uy * wz - uz * wy) * d[0] + (uz * wx - ux * wz) * d[1] + (ux * wy - uy * wx) * d[2];
        if (nd === 0 || v0 / nd <= 0 || v0 / nd >= 1) continue;
        const g = v0 / nd, m = [p[s] + d[0] * g, p[s + 1] + d[1] * g, p[s + 2] + d[2] * g];
        const w = (i1: number, i2: number): number => {
          const ex = q[i2] - q[i1], ey = q[i2 + 1] - q[i1 + 1], ez = q[i2 + 2] - q[i1 + 2], hx = m[0] - q[i1], hy = m[1] - q[i1 + 1], hz = m[2] - q[i1 + 2];
          return (ey * hz - ez * hy) * (uy * wz - uz * wy) + (ez * hx - ex * hz) * (uz * wx - ux * wz) + (ex * hy - ey * hx) * (ux * wy - uy * wx);
        };
        // On the seam of two triangles counts: a square bar in the middle of a square face goes through its diagonal.
        const seam = -1e-9 * ((uy * wz - uz * wy) ** 2 + (uz * wx - ux * wz) ** 2 + (ux * wy - uy * wx) ** 2);
        if (w(x, y) >= seam && w(y, z) >= seam && w(z, x) >= seam) return true;
      }
    }
    return false;
  };
  return one(a.solid, b.solid) || one(b.solid, a.solid);
}

function body(m: Mesh, color: string, part: number | undefined, matter?: Body['matter'], shrink = 0.3): Body {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  m.positions.forEach((v, i) => { const a = i % 3; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; });
  const d = A3.map((a) => (hi[a] - lo[a]) * shrink / 2);
  return { solid: { ...(part === undefined ? {} : { part }), color, ...m }, lo, hi, matter: matter ?? [{ lo: lo.map((v, a) => v + d[a]) as V3, hi: hi.map((v, a) => v - d[a]) as V3 }] };
}

// ---------------------------------------------------------------------------------------------------------
// The layout

/** How far two pieces that touch go into each other, and a shell's wall, in shares of the longest side. */
const BITE = 0.003, WALL = 0.022;
const SHIFT = 8;
/** The least surface of a piece, of the whole: the contract counts from 0.0005. */
const SEEN = 0.0007;

const SPARE = ['gray', 'black', 'white', 'brown', 'blue', 'green', 'red', 'orange', 'yellow', 'purple', 'pink'];

/**
 * The pieces of the spec, in metres, y up, standing on y = 0. The same spec and attempt give the same answer;
 * another attempt gives another layout. Throws when no layout is found that meets every condition.
 */
export function layout(spec: Spec, attempt = 0): Solid[] {
  // Parts whose sizes are all said may be unable to fill the whole; then one more, in a colour of no part, does.
  const color = SPARE.find((c) => !spec.parts.some((p) => p.color === c)), n = spec.parts.length;
  const filled = color && { ...spec, parts: [...spec.parts, { role: `${spec.parts.map((p) => p.role).join('')}+`, count: 1, color }] };
  const got = place(spec, attempt, [0, 1, 2]) ?? (filled && place(filled, attempt, [0, 1, 2])) ?? place(spec, attempt, [3]) ?? (filled && place(filled, attempt, [3]));
  if (!got) throw new Error('no layout meets every condition of the spec');
  return got.map(({ part, ...s }) => (part === undefined || part >= n ? s : { part, ...s }));
}

function place(spec: Spec, attempt: number, cares: number[]): Solid[] | null {
  // A part of one may be several pieces: one part at the corners is four, and its size is that of them all.
  const four = spec.parts.map((p) => p.count === 1 && word(p, 'corners'));
  const P = spec.parts.map((p, i) => (four[i] ? { ...p, count: 4, place: p.place!.filter((q) => q.of !== undefined) } : p)), all = P.map((_, i) => i), index = new Map(P.map((p, i) => [p.role, i]));
  const refOf = (p: number, ...w: string[]): number[] => refs(P[p], ...w).map((r) => index.get(r)!).filter((r) => r !== undefined && r !== p);

  // Sizes the spec leaves open: a guess from what it does say, and different guesses for different attempts.
  const own = A3.map((a) => Math.max(0, ...P.map((p) => { const s = p.size ?? {}, v = s[DIM[a]] ?? s.thick ?? 0;
    if (a === 2 && word(p, 'sides') && s.long !== undefined && s.depth === undefined) return s.long * Math.ceil(p.count / 2) * 1.25;
    return v * (axisOf(p, 'row').includes(a) ? p.count * 1.2 : 1); })));
  const longest = Math.max(0, ...P.map((p) => p.size?.long ?? 0));
  const given = DIM.map((d) => spec.size[d]), top = Math.max(0, ...given.map((v) => v ?? 0)) || Math.max(...own, longest) * 1.3 * [1, 2, 4, 8][attempt % 4] || 1;
  // Small pieces are not counted beside a very large surface: some attempts keep the bodies lean.
  const lean = attempt % 4 === 1 && P.some((p) => p.count > 1 && p.size !== undefined);
  const circle = P.some((p) => axisOf(p, 'ring').includes(1)), stretch = [1, 1.4, 0.75, 2][attempt % 4];
  const w = given[0] ?? Math.max(own[0] * 1.1, given[2] ?? (given[1] ?? top) * 0.6 * stretch);
  const tall = given[1] ?? Math.max(own[1] * 1.1, w * 0.8 * stretch);
  const deep = given[2] ?? Math.max(own[2] * 1.1, circle ? w : Math.min(w, tall) * (lean ? 0.12 : P.some((p) => word(p, 'inside') || word(p, 'above') || word(p, 'below') || word(p, 'corners')) ? 0.5 : 0.25) * stretch);
  // Everything below is in shares of the longest side, so its margins are the contract's.
  const L = Math.max(top, given[0] ?? 0, given[1] ?? 0, given[2] ?? 0), N = [w / L, tall / L, deep / L] as V3, fixed = given.map((v) => v !== undefined);
  // The margins below suit a whole that is not a sheet: on an axis where it is said to be very thin they shrink with it.
  const fine = N.map((v, a) => (fixed[a] ? Math.min(1, v / 0.06) : 1));

  const below = (q: number): number[] => all.filter((p) => refOf(p, 'below').includes(q) || refOf(q, 'above').includes(p));
  const above = (q: number): number[] => all.filter((p) => refOf(p, 'above').includes(q) || refOf(q, 'below').includes(p));
  const holds = (q: number): number[] => all.filter((p) => refOf(p, 'inside').includes(q));
  /** Is a part inside several pieces one in each of them, not one that spans them? */
  const each = (i: number, q: number): boolean => P[q].count > 1 && P[i].count === P[q].count && (axisOf(P[i], 'row').join() === axisOf(P[q], 'row').join() || (word(P[q], 'sides') && axisOf(P[i], 'row').includes(0)));
  const hollow = (q: number): boolean => holds(q).some((i) => P[q].count === 1 || each(i, q));
  const isPost = (i: number): boolean => { const p = P[i]; return p.count > 1 && !holds(i).length && ((axisOf(p, 'ring').includes(1) && (above(i).length > 0 || word(p, 'below'))) || word(p, 'corners') || word(p, 'below') || (!refOf(i).length && above(i).length > 0)); };
  const posts = all.map(isPost);
  // One piece whose only size is `thick` is a rod along the axis its neighbours are strung on, else a sheet (-1).
  const rods = P.map((p, i): number => {
    if (p.count > 1 || p.size?.thick === undefined || Object.keys(p.size).length > 1 || holds(i).length || word(p, 'inside')) return -1;
    const up = above(i), down = below(i);
    // Something on it and something under it, in a whole that is more tall than wide: it stands, whatever is beside it.
    if (all.some((q) => refOf(q, 'sides', 'left', 'right').includes(i)) && !(up.length && down.length && N[1] > N[0])) return 0;
    if ([...up, ...down].some((q) => P[q].count > 1) || !up.length) return -1;
    // Something on it and something under it; or it carries the last thing of a whole that is all height.
    return down.length || (fixed[1] && N[1] >= 1.6 * (fixed[0] ? N[0] : 0) && !up.some((q) => above(q).length)) ? 1 : -1;
  });

  const lp = new Program(), S = A3.map((a) => (fixed[a] ? new Lin(N[a]) : Lin.v(lp.variable())));
  const scaled = P.map((p) => ({ ...p, size: Object.fromEntries(Object.entries(p.size ?? {}).map(([k, v]) => [k, v / L])) }));
  const M = P.map(() => A3.map(() => lp.variable())), H = P.map(() => A3.map(() => lp.variable())), R = P.map(() => A3.map(() => lp.variable()));

  interface Choice { pat: Pattern; sides: Sides; at: (a: number, i: number) => Lin; half: (a: number, i: number) => Lin; lo: Lin[]; hi: Lin[]; spread: Lin[]; hard: Row[][] }
  const choice = (i: number, pat: Pattern, sides: Sides): Choice => {
    const n = P[i].count, mid = A3.map((a) => Lin.v(M[i][a]).add(-SHIFT)), h = A3.map((a) => Lin.v(H[i][a]));
    const spread = A3.map((a) => Lin.v(R[i][pat.tie?.includes(a) ? pat.tie[0] : a]));
    const at = (a: number, j: number): Lin => mid[a].add(spread[a], pat.k[a][j]);
    const half = (a: number, j: number): Lin => (pat.spoke && a !== pat.spoke.about ? spread[a].mul(pat.spoke.half[a][j]) : h[a]);
    const end = (a: number, s: number): Lin => {
      let best = 0;
      const reach = (j: number): number => s * pat.k[a][j] + (pat.spoke && a !== pat.spoke.about ? pat.spoke.half[a][j] : 0);
      for (let j = 1; j < n; j++) if (reach(j) > reach(best)) best = j;
      return at(a, best).add(half(a, best), s);
    };
    return { pat, sides, at, half, lo: A3.map((a) => end(a, -1)), hi: A3.map((a) => end(a, 1)), spread, hard: [] };
  };

  const le = (a: Lin, b: Lin | number): Row => lp.row('le', a.sub(b));
  const eq = (a: Lin, b: Lin | number): Row => lp.row('eq', a.sub(b));
  /** Cost of `over` for a above b, `under` for a below it. */
  const soft = (a: Lin, b: Lin | number, over: number, under: number): Row => lp.row('soft', a.sub(b), over, under);
  const ends = (k: number[], pick?: (j: number) => boolean): [number, number] => {
    let lo = -1, hi = -1;
    for (let j = 0; j < k.length; j++) if (!pick || pick(j)) { if (lo < 0 || k[j] < k[lo]) lo = j; if (hi < 0 || k[j] > k[hi]) hi = j; }
    return [lo, hi];
  };

  /** What a part must meet by itself, at one of four levels of care (0: well clear; 2: only just; 3: what the contract still allows). */
  const alone = (i: number, c: Choice, care: number): Row[] => {
    const rows: Row[] = [], p = scaled[i], n = p.count, h = A3.map((a) => Lin.v(H[i][a])), thin = Math.min([0.011, 0.006, 0.002, 0.002][care], (p.size.long ?? 1) / 4);
    if (care === 0) for (const a of A3) if (!fixed[a]) rows.push(le(S[a], Math.max(1, N[a])));
    for (const a of A3) {
      const low = a === 1 ? new Lin(0) : S[a].mul(-0.5), high = a === 1 ? S[a] : S[a].mul(0.5);
      rows.push(le(low, c.lo[a]), le(c.hi[a], high));
      const turned = c.pat.spoke && a !== c.pat.spoke.about;
      if (turned) { rows.push(eq(h[a], 0)); continue; }
      if (four[i]) {
        const size = c.hi[a].sub(c.lo[a]);
        rows.push(le(new Lin(thin * fine[a]), h[a]), c.sides.full[a] !== undefined ? eq(size, c.sides.full[a]!) : le(new Lin(c.sides.least), size));
        if (c.sides.most < 100) rows.push(le(size, c.sides.most));
      } else if (c.sides.full[a] !== undefined) rows.push(eq(h[a], c.sides.full[a]! / 2));
      else { rows.push(le(new Lin(Math.max(c.sides.least / 2, thin * fine[a])), h[a])); if (c.sides.most < 100) rows.push(le(h[a], c.sides.most / 2)); }
      if (c.pat.apart[a]) rows.push(le(h[a].mul(2).add([0.012, 0.004, 0.001, 0.001][care] * fine[a]), c.spread[a].mul(c.pat.apart[a])));
    }
    if (n < 2) return rows;
    if (c.pat.tie) rows.push(le(new Lin(0.03 * Math.min(...c.pat.tie.map((a) => fine[a]))), c.spread[c.pat.tie[0]]));
    for (const a of axisOf(p, 'row')) {
      rows.push(le(new Lin([0.02, 0.012, 0.005, 0.005][care] * fine[a]), c.spread[a].mul(Math.max(...c.pat.k[a]) - Math.min(...c.pat.k[a])).mul(1 / (n - 1))));
      for (const b of A3) if (b !== a) { const [l, u] = ends(c.pat.k[b]); if (c.pat.k[b][u] > c.pat.k[b][l]) {
        // The line is longer than it is wide, or it would run the other way.
        const off = c.spread[b].mul(c.pat.k[b][u] - c.pat.k[b][l]);
        rows.push(le(off, [0.07, 0.085, 0.09, 0.094][care]), le(off.mul(1.2), c.spread[a].mul(Math.max(...c.pat.k[a]) - Math.min(...c.pat.k[a]))));
      } }
    }
    return rows;
  };

  /** What a part's words ask of it and the parts they name. */
  const between = (i: number, c: Choice, q: number, d: Choice, care: number): Row[] => {
    const rows: Row[] = [], clear = [0.012, 0.002, 0.0005, -0.035][care];
    for (const pl of P[i].place ?? []) {
      if (pl.of === undefined || index.get(pl.of) !== q) continue;
      const beyond = (a: number, s: number, pick?: (j: number) => boolean): void => {
        const [l, u] = ends(c.pat.k[a], pick);
        if (l < 0) return;
        const by = clear > 0 ? clear * fine[a] : clear;
        rows.push(s > 0 ? le(d.hi[a].add(by), c.at(a, l)) : le(c.at(a, u), d.lo[a].add(-by)));
      };
      if (pl.word === 'above') beyond(1, 1);
      if (pl.word === 'below') beyond(1, -1);
      if (pl.word === 'left') beyond(0, -1);
      if (pl.word === 'right') beyond(0, 1);
      if (pl.word === 'back') beyond(2, -1);
      if (pl.word === 'front') beyond(2, 1);
      if (pl.word === 'sides') { beyond(0, -1, (j) => c.pat.side![j] < 0); beyond(0, 1, (j) => c.pat.side![j] > 0); }
      if (pl.word === 'inside') for (const a of A3) { const give = [0.004 * fine[a], 0, 0, -0.035][care]; rows.push(le(d.lo[a].add(give), c.lo[a]), le(c.hi[a], d.hi[a].add(-give))); }
      if (pl.word === 'corners') [0, 2].forEach((a, e) => {
        const mid = d.lo[a].add(d.hi[a]).mul(0.5), quarter = d.hi[a].sub(d.lo[a]).mul([0.3, 0.27, 0.255, 0.25][care]).add([0.004 * fine[a], 0.002 * fine[a], 0, -0.03][care]), s = c.pat.corner![e];
        const [l] = ends(c.pat.k[a], (j) => s[j] > 0), [, u] = ends(c.pat.k[a], (j) => s[j] < 0);
        if (l >= 0) rows.push(le(mid.add(quarter), c.at(a, l)));
        if (u >= 0) rows.push(le(c.at(a, u), mid.sub(quarter)));
      });
    }
    return rows;
  };

  // A circle about a level axis that no word ties to anything is a wheel, and what else no word ties is strung on its axis.
  const untied = (i: number): boolean => !refOf(i).length && !all.some((q) => refOf(q).includes(i));
  const hub = all.find((i) => untied(i) && P[i].count > 1 && axisOf(P[i], 'ring').some((a) => a !== 1)), wheel = hub === undefined ? undefined : { of: hub, about: axisOf(P[hub], 'ring')[0] };
  const strung = (i: number): boolean => wheel !== undefined && untied(i);

  // Every way to set out each part, the natural one first; another attempt starts further down the list.
  const ways = all.map((i) => {
    const pats = patterns(P[i], attempt), sides = sidesOf(scaled[i], N, posts[i] || rods[i] === 1 || (P[i].count === 1 && P[i].size?.thick === undefined && above(i).length > 0 && below(i).length > 0), rods[i] === 0, strung(i) && i !== hub ? wheel!.about : -1, above(i).length + below(i).length > 0), list: [Pattern, Sides][] = [];
    for (let sum = 0; sum < pats.length + sides.length - 1; sum++) for (let s = 0; s <= sum && s < sides.length; s++) if (sum - s < pats.length) list.push([pats[sum - s], sides[s]]);
    const skip = attempt < 4 ? 0 : (Math.floor(attempt / 4) * (i + 1)) % Math.max(1, list.length);
    return [...list.slice(skip), ...list.slice(0, skip)].slice(0, 160);
  });

  const main = [...all].sort((a, b) => all.filter((p) => refOf(p).includes(b)).length + holds(b).length - all.filter((p) => refOf(p).includes(a)).length - holds(a).length || Number(refOf(a).length > 0) - Number(refOf(b).length > 0) || a - b)[0];

  /** What looks right: pieces that touch, stand over each other and have sensible sizes. Never needed. */
  const looks = (C: Choice[]): Row[] => {
    const rows: Row[] = [];
    A3.forEach((a) => { if (!fixed[a]) rows.push(soft(S[a], N[a], 2, 1)); });
    const near = (a: Lin, b: Lin | number, k: number): void => { rows.push(soft(a, b, k, k)); };
    const least = (a: Lin, b: Lin | number, k: number): void => { rows.push(soft(a, b, 0, k)); };
    const most = (a: Lin, b: Lin | number, k: number): void => { rows.push(soft(a, b, k, 0)); };
    const size = (i: number, a: number): Lin => C[i].hi[a].sub(C[i].lo[a]), middle = (i: number, a: number): Lin => Lin.v(M[i][a]).add(-SHIFT);
    // The middle of a circle of three is not the middle of its box.
    const mid = (i: number, a: number): Lin => (C[i].pat.tie?.includes(a) ? middle(i, a) : C[i].hi[a].add(C[i].lo[a]).mul(0.5));
    const single = (i: number): boolean => P[i].count === 1, moves = (i: number, a: number): boolean => new Set(C[i].pat.k[a]).size > 1;
    const pole = (i: number): boolean => single(i) && !holds(i).length && !refOf(i).length && all.some((q) => refOf(q, 'front', 'back', 'sides', 'left', 'right').includes(i))
      // Much taller than wide, or with a wheel on it; less than that and it is a body with things on its faces.
      && (N[1] > 3 * N[0] || (N[1] >= 1.6 * N[0] && all.some((q) => refOf(q, 'front', 'back').includes(i) && axisOf(P[q], 'ring').includes(2))));
    /** The stem of a stack: under the main part, with something under itself. */
    const stem = (i: number): boolean => single(i) && i !== main && above(i).includes(main) && below(i).length > 0;

    const beside = (i: number, q: number, a: number, s: number, pick?: (j: number) => boolean): void => {
      const c = C[i], d = C[q], [l, u] = ends(c.pat.k[a], pick);
      if (l < 0) return;
      if (s > 0) near(c.at(a, l).sub(c.half(a, l)), d.hi[a].add(-BITE * fine[a]), 60); else near(c.at(a, u).add(c.half(a, u)), d.lo[a].add(BITE * fine[a]), 60);
      const e = s > 0 ? l : u;
      least(c.half(a, e), 0.02 * fine[a], 4);
    };
    /** Line i up with q on the axes across from where it touches. */
    const across = (i: number, q: number, a: number): void => {
      const c = C[i], d = C[q], brothers = above(q).includes(i) ? above(q).length - 1 : 0;
      for (const b of A3) {
        if (b === a) continue;
        near(mid(i, b), mid(q, b), b === 1 ? 0.5 : 2);
        // Feet in a circle under a stem stand wider than the stem.
        if (posts[i] && stem(q) && axisOf(P[i], 'ring').includes(1)) continue;
        // Boards and blades may be wider than the pole they are on.
        if (a !== 1 && b !== 1 && pole(q)) continue;
        if (c.pat.spoke && b !== c.pat.spoke.about) continue;
        // It spans them all, unless another word of its own puts it to one side.
        if (single(i) && !single(q) && a === 1 && refOf(i, ...WORDS_ON[b]).some((o) => o !== q)) continue;
        if (single(i) && !single(q) && a === 1) { most(c.lo[b], d.lo[b], 6); least(c.hi[b], d.hi[b], 6); }
        else if (single(i) !== single(q)) { least(c.lo[b], d.lo[b].add(0.004 * fine[b]), 6); most(c.hi[b], d.hi[b].add(-0.004 * fine[b]), 6); }
        else if (!single(i)) { near(c.lo[b], d.lo[b], 1.5); near(c.hi[b], d.hi[b], 1.5); }
        else if (a === 1 && !brothers) near(size(i, b), size(q, b).mul(above(i).length && N[1] >= N[0] ? 0.3 : below(q).length ? 0.5 : 1), 1);
        else { near(size(i, b), size(q, b).mul(a === 1 ? 0.45 : 0.4), 1); least(c.lo[b], d.lo[b], 4); most(c.hi[b], d.hi[b], 4); }
      }
    };
    if (wheel && wheel.of !== main && untied(main)) for (const b of A3) if (b !== wheel.about) near(mid(main, b), b === 1 ? S[1].mul(0.5) : new Lin(0), 9);
    for (const i of all) {
      const c = C[i], p = P[i], n = p.count, held = holds(i).length > 0, legs = below(i).some((q) => !single(q)), words = (p.place ?? []).filter((q) => q.of !== undefined);
      for (const pl of words) {
        const q = index.get(pl.of!)!;
        if (q === i || q === undefined) continue;
        const d = C[q];
        if (pl.word === 'above') { beside(i, q, 1, 1); across(i, q, 1); }
        if (pl.word === 'below') { beside(i, q, 1, -1); across(i, q, 1); }
        if (pl.word === 'left') { beside(i, q, 0, -1); across(i, q, 0); }
        if (pl.word === 'right') { beside(i, q, 0, 1); across(i, q, 0); }
        if (pl.word === 'front') { beside(i, q, 2, 1); across(i, q, 2); }
        if (pl.word === 'back') { beside(i, q, 2, -1); across(i, q, 2); }
        if (pl.word === 'sides') {
          beside(i, q, 0, -1, (j) => c.pat.side![j] < 0); beside(i, q, 0, 1, (j) => c.pat.side![j] > 0);
          if (moves(i, 0)) near(mid(i, 0), mid(q, 0), 2);
          for (const b of [1, 2]) { least(c.lo[b], d.lo[b], moves(i, b) ? 4 : 1); most(c.hi[b], d.hi[b], moves(i, b) ? 4 : 1); near(mid(i, b), mid(q, b), b === 1 ? 0.4 : 2); }
          if (p.size?.long !== undefined && p.size.height === undefined) { near(c.lo[1], 0, 1); near(size(i, 1), p.size.long / L, 2); if (!moves(i, 2)) near(size(i, 2), p.size.long / L, 2); else near(c.half(2, 0).mul(2), p.size.long / L, 2); }
        }
        if (pl.word === 'corners') {
          if (words.length === 1) beside(i, q, 1, -1);
          for (const b of [0, 2]) { least(c.lo[b], d.lo[b].add(0.004 * fine[b]), 5); most(c.hi[b], d.hi[b].add(-0.004 * fine[b]), 5); near(mid(i, b), mid(q, b), 2); }
        }
        if (pl.word === 'inside') {
          const low = (b: number): Lin => d.lo[b].add((WALL - BITE) * fine[b]), high = (b: number): Lin => d.hi[b].add((BITE - WALL) * fine[b]);
          for (const b of A3) { least(c.lo[b], low(b), 12); if (b === 2) most(c.hi[b], d.hi[b].add(-0.02 * fine[b]), 12); else most(c.hi[b], high(b), 12); }
          if (!single(q)) { if (!each(i, q)) for (const b of A3) if (!moves(i, b)) near(size(i, b), size(q, b), b === 1 ? 1 : 6); continue; }
          if (moves(i, 1)) { if (!moves(i, 0)) { near(c.lo[0], low(0), 12); near(c.hi[0], high(0), 12); } if (!moves(i, 2)) near(c.lo[2], low(2), 12); }
          else { near(c.lo[1], low(1), 12); near(size(i, 1), size(q, 1).mul(0.7), 0.5); if (!moves(i, 2)) near(c.lo[2], low(2), 3); }
          for (const b of A3) if (moves(i, b)) { near(size(i, b), size(q, b).mul(0.8), 1); near(mid(i, b), mid(q, b), 1); } else if (b !== 1) near(size(i, b), size(q, b).mul(0.8), 0.5);
        }
      }
      // A part no word ties to another still has to touch: on top of the main one, legs under it, a row in front.
      if (i !== main && !words.length && !all.some((q) => refOf(q).includes(i))) {
        // What stands in a circle round the upright axis stands on the ground, round everything.
        if (axisOf(p, 'ring').includes(1) && !posts[i]) { near(c.lo[1], 0, 30); near(size(i, 0), N[0], 3); near(size(i, 2), N[2], 3); }
        // What is strung on the axis of a circle: the circle, its axle, its rims.
        else if (wheel !== undefined && (i === wheel.of || !axisOf(p, 'ring').length || axisOf(p, 'ring').includes(wheel.about))) {
          for (const b of A3) if (b !== wheel.about) near(mid(i, b), b === 1 ? S[1].mul(0.5) : new Lin(0), 9);
        } else { const a = word(p, 'row') ? 2 : 1, s = attempt % 2 ? -1 : 1; beside(i, main, a, s); across(i, main, a); }
      }
      // A circle goes round the middle of what it is on, or of the whole.
      const about = axisOf(p, 'ring')[0];
      if (about !== undefined && n > 1) for (const a of A3) if (a !== about) {
        const on = words.map((q) => index.get(q.of!)!).find((q) => q !== undefined && q !== i);
        near(middle(i, a), on !== undefined ? mid(on, a) : a === 1 ? S[1].mul(0.5) : new Lin(0), 40);
        // As wide as what it stands on; a second circle on the same thing goes inside the first.
        if (on !== undefined && single(on) && !posts[i] && !c.pat.spoke && !holds(on).includes(i)) near(size(i, a), size(on, a).mul(all.some((q) => q < i && axisOf(P[q], 'ring').includes(about) && refOf(q).includes(on)) ? 0.45 : 0.85), 2);
      }
      if (wheel && i !== wheel.of && untied(i)) for (const a of A3) {
        // The axle is thin, the rims nearly as wide as the circle.
        if (c.sides.full[a] !== undefined && !four[i]) continue;
        if (a !== wheel.about) near(size(i, a), size(wheel.of, a).mul(n > 1 ? 0.75 : 0.12), 3); else if (n > 1) near(c.half(a, 0).mul(2), 0.05, 2); else near(size(i, a), S[a], 1);
      }
      if (wheel && i !== wheel.of && untied(i)) continue;
      if (c.pat.spoke) { near(c.spread[c.pat.tie![0]], 0.45 * Math.min(...c.pat.tie!.map((a) => N[a])), 1); near(size(i, c.pat.spoke.about), 0.05, 1); continue; }
      // Sizes. What takes up the rest of a fixed whole is what costs least here: bodies, posts, the middle of a chain.
      const deck = words.filter((q) => q.word === 'above' || q.word === 'below').map((q) => index.get(q.of!)!).find((q) => q !== undefined && q !== i && single(q));
      const flat = words.length && !held, stack = above(i).length > 0 || below(i).length > 0;
      for (const a of A3) {
        if (c.sides.full[a] !== undefined && !four[i]) continue;
        const one = c.half(a, 0).mul(2), row = moves(i, a);
        least(one, Math.min(0.03, c.sides.most), 3);
        if (c.sides.most < 0.05) least(one, c.sides.most, 1);
        if (n > 1) {
          if (deck !== undefined && a !== 1 && !moves(i, a) && axisOf(p, 'row').includes(2 - a) && p.size?.long === undefined && p.size?.thick === undefined) { near(one, size(deck, a).mul(0.85), 1); continue; }
          const step = c.pat.apart[a] ? c.spread[a].mul(c.pat.apart[a] * 0.55) : undefined;
          if (posts[i]) {
            const other = [0, 2].find((b) => c.sides.full[b] !== undefined);
            if (a === 1) near(one, (word(p, 'corners') && !word(p, 'below')) || refOf(i).some(stem) ? 0.12 : N[1] * 0.8, refOf(i).some(stem) ? 0.7 : 0.2);
            else { near(one, other !== undefined ? c.sides.full[other]! : 0.08, 1); near(size(i, a), N[a] * 0.9, 0.4); }
          } else if (row && step) { near(one, step, 0.8); if (a !== 1 && p.size?.height !== undefined && !words.some((q) => q.word === 'inside')) most(one, (p.size.height / L) * 0.4, 3); near(size(i, a), N[a] * 0.8, 0.3); }
          else if (i === main && !words.length && a !== 1) near(one, N[a] * 0.9, 1.5);
          else if (!word(p, 'inside')) near(one, word(p, 'sides') || word(p, 'left') || word(p, 'right') ? (a === 0 ? 0.1 : N[a] * 0.7) : word(p, 'front') || word(p, 'back') ? (a === 2 ? 0.05 : a === 0 ? N[0] * 0.95 : N[1] * 0.3) : a === 1 ? 0.12 : Math.min(0.2, N[a] * 0.5), 0.5);
          continue;
        }
        if (rods[i] >= 0) { if (a !== rods[i]) near(one, p.size!.thick! / L, 3); else near(one, N[a] * 0.7, 0.4); }
        else if (pole(i) && a !== 1) near(one, 0.12 * Math.min(1, 2 * N[0]), 1.5);
        else if (a === 1 && !held && above(i).some((q) => posts[q] || (above(q).length && !below(i).length))) near(one, 0.12 * N[1], 0.7);
        else if (a === 1 && legs && !held && !stem(i)) near(one, 0.07, 0.7);
        else if (a === 1 && !held && below(i).some(stem)) near(one, 0.15 * N[1], 0.7);
        else if (flat && a === 1 && stack) near(one, above(i).length && below(i).length && !below(i).includes(main) ? N[1] * 0.6 : 0.2 * N[1], above(i).length ? 0.2 : 0.6);
        else if (flat && (word(p, 'front') || word(p, 'back')) && a === 2) near(one, 0.05, 0.8);
        else if (flat && (word(p, 'left') || word(p, 'right')) && a === 0) near(one, N[0] * 0.25, 0.8);
        else if (lean && !flat && !held) near(one, a === (N[1] > N[0] ? 1 : 0) ? N[a] : N[a] * 0.12, 1.5);
        else if (!flat) near(one, N[a] * (i === main || held || (above(i).length && !below(i).length) ? 0.95 : 0.4), a !== 1 ? 1.5 : held ? 0.4 : 0.3);
        }
    }
    return rows;
  };

  // The search: a way for each part, then which part reaches each end of the whole.
  let tries = 0;
  const reachRows = new Map<string, Row>();
  const reach = (C: Choice[], a: number, s: number, i: number): Row => {
    const key = `${a} ${s} ${i} ${ways[i].findIndex(([p, q]) => p === C[i].pat && q === C[i].sides)}`;
    if (!reachRows.has(key)) reachRows.set(key, s < 0 ? eq(C[i].lo[a], a === 1 ? 0 : S[a].mul(-0.5)) : eq(C[i].hi[a], a === 1 ? S[a] : S[a].mul(0.5)));
    return reachRows.get(key)!;
  };
  const finish = (C: Choice[], hard: Row[]): Row[] | null => {
    const nice = looks(C), need = A3.filter((a) => fixed[a]).flatMap((a) => [[a, -1], [a, 1]] as const);
    // Both ends of an axis are given out together: one at a time, the first would pull a part off its middle.
    const wide = A3.filter((a) => fixed[a]);
    const step = (k: number, rows: Row[]): Row[] | null => {
      if (k === wide.length) return rows;
      const a = wide[k], tried = (more: Row[]): number => { const x = lp.solve([...rows, ...more]); return x ? lp.cost(rows, x) : Infinity; };
      const best = (s: number): number[] => all.map((i) => ({ i, cost: tried([reach(C, a, s, i)]) })).filter((o) => o.cost < Infinity).sort((p, q) => p.cost - q.cost).map((o) => o.i);
      const lows = best(-1), highs = best(1), options: { more: Row[]; cost: number }[] = [];
      // The likely pairs first; every pair when none of those can be.
      for (const few of [true, false]) if (!options.length) for (const i of lows) for (const q of highs) {
        if ((i === q || (lows.indexOf(i) < 3 && highs.indexOf(q) < 3)) !== few) continue;
        const more = [reach(C, a, -1, i), reach(C, a, 1, q)], cost = tried(more);
        if (cost < Infinity) options.push({ more, cost });
      }
      for (const o of options.sort((p, q) => p.cost - q.cost).slice(0, 4)) {
        if (++tries > 900 || lp.work > limit) return null;
        const got = step(k + 1, [...rows, ...o.more]);
        if (got) return got;
      }
      return null;
    };
    // Quickly, with the hard rows alone, whether each end can be reached at all.
    for (const [a, s] of need) if (!all.some((i) => lp.solve([...hard, reach(C, a, s, i)]))) return null;
    return step(0, [...hard, ...nice]);
  };
  const cache = new Map<string, Choice>();
  // Each part right after the ones it names, so a choice that cannot work is met soon after it is made.
  const order: number[] = [];
  const visit = (i: number): void => { if (order.includes(i)) return; order.push(i); for (const q of all) if (refOf(q).includes(i) && refOf(q).every((o) => order.includes(o))) visit(q); };
  for (const i of [...all].sort((a, b) => refOf(a).length - refOf(b).length || a - b)) visit(i);
  let limit = 0;
  const search = (care: number): { C: Choice[]; rows: Row[] } | null => {
    const C: Choice[] = [];
    // When no way at all fits a part, the blame is on the parts it is tied to: go back to the last of those.
    let back = P.length;
    const go = (k: number, hard: Row[]): Row[] | null => {
      if (k === P.length) return finish(C, hard);
      const i = order[k];
      let fits = false;
      for (let v = 0; v < ways[i].length; v++) {
        if (++tries > 900 || lp.work > limit) return null;
        const key = `${i} ${v}`, c = cache.get(key) ?? choice(i, ...ways[i][v]);
        cache.set(key, c); C[i] = c;
        const rows = [...hard, ...(c.hard[care] ??= alone(i, c, care))];
        if (!lp.solve(rows)) continue;
        for (const q of order.slice(0, k)) rows.push(...between(i, c, q, C[q], care), ...between(q, C[q], i, c, care));
        if (!lp.solve(rows)) continue;
        fits = true;
        const got = go(k + 1, rows);
        if (got) return got;
        if (back < k) return null;
        back = P.length;
      }
      if (!fits) back = Math.max(-1, ...order.slice(0, k).map((q, j) => (refOf(i).includes(q) || refOf(q).includes(i) ? j : -1)));
      return null;
    };
    const rows = go(0, []);
    return rows && { C, rows };
  };
  let found: { C: Choice[]; rows: Row[] } | null = null;
  // The work is counted, not timed, so a slow machine gives the same answer.
  for (const care of cares) if (!found) { tries = 0; limit = lp.work + 1.2e9; found = search(care); }
  if (!found) return null;
  const { C } = found;
  let rows = found.rows, x = lp.solve(rows)!, cost = lp.cost(rows, x);

  // Parts that no word sets apart may have landed in one place: part them on the axis that costs least.
  const meet = (i: number, q: number): boolean => Array.from({ length: P[i].count }, (_, j) => j).some((j) => Array.from({ length: P[q].count }, (_, k) => k).some((k) => A3.every((a) => {
    const c = C[i].at(a, j).at(x), h = C[i].half(a, j).at(x), d = C[q].at(a, k).at(x), g = C[q].half(a, k).at(x);
    return Math.min(c + h, d + g) - Math.max(c - h, d - g) > 2.5 * BITE * fine[a];
  })));
  for (let i = 0; i < P.length; i++) for (let q = 0; q < i; q++) {
    if (refOf(i, 'inside').includes(q) || refOf(q, 'inside').includes(i)) continue;
    if ((strung(i) && strung(q)) || !meet(i, q)) continue;
    let best: { rows: Row[]; x: Float64Array; cost: number } | undefined;
    const parting: Row[][] = [];
    for (const a of [2, 0, 1]) for (const [u, v] of [[i, q], [q, i]]) parting.push([le(C[u].hi[a], C[v].lo[a].add(BITE * fine[a]))]);
    // A single one may stand in the gap in the middle of a row: a door between two windows.
    for (const [u, v] of [[i, q], [q, i]]) if (P[u].count === 1 && P[v].count % 2 === 0) for (const a of [0, 2, 1]) if (axisOf(P[v], 'row').includes(a)) {
      const k = C[v].pat.k[a], [, l] = ends(k, (j) => k[j] < 0), [h] = ends(k, (j) => k[j] > 0);
      parting.push([le(C[v].at(a, l).add(C[v].half(a, l)), C[u].lo[a].add(BITE * fine[a])), le(C[u].hi[a].add(-BITE * fine[a]), C[v].at(a, h).sub(C[v].half(a, h)))]);
    }
    for (const more of parting) {
      const next = [...rows, ...more], y = lp.solve(next);
      if (y) { const k = lp.cost(rows, y); if (k < cost + 1.2 && (!best || k < best.cost - 1e-9)) best = { rows: next, x: y, cost: k }; }
    }
    if (best) ({ rows, x, cost } = best);
  }

  // A piece under 0.05% of the whole surface is not counted. Surface is not a straight line in the sizes, but near a
  // layout it is almost one: ask for enough of it there, solve, and look again.
  const face = (i: number): Lin[] => { const h = A3.map((a) => C[i].half(a, 0)), v = h.map((e) => e.at(x)); return [0, 1, 2].map((a) => { const b = (a + 1) % 3; return h[a].mul(v[b]).add(h[b].mul(v[a])).add(-v[a] * v[b]).mul(8); }); };
  const surface = (i: number): Lin => face(i).reduce((s, e) => s.add(e)), body2 = (i: number): number => P[i].count * (hollow(i) ? 1.9 : 1);
  for (let turn = 0; turn < 12; turn++) {
    const each = all.map(surface), total = each.reduce((s, e, i) => s.add(e, body2(i)), new Lin()), small = all.filter((i) => each[i].at(x) < SEEN * total.at(x));
    if (!small.length) break;
    // No size moves by more than a half at a time: the straight line holds only near where it was drawn.
    const held = all.flatMap((i) => A3.map((a) => { const e = C[i].half(a, 0); return [le(e, e.at(x) * 1.6 + 0.01), le(new Lin(e.at(x) * 0.5), e)]; })).flat();
    const y = lp.solve([...rows, ...held, ...all.map((i) => soft(total, each[i].mul(0.95 / SEEN), 40, 0))]);
    if (!y) break;
    x = y;
  }

  // A round bar has less surface than its box: a piece that only just counts stays a box.
  const sum = all.reduce((s, i) => s + surface(i).at(x) * body2(i), 0), slight = all.map((i) => surface(i).at(x) * 0.75 < SEEN * sum);

  // Shapes. Boxes give way to round bars and open cabinets only where the numbers stay the same.
  const val = (e: Lin): number => e.at(x) * L, boxes = all.map((i) => Array.from({ length: P[i].count }, (_, j) => ({ c: A3.map((a) => val(C[i].at(a, j))) as V3, h: A3.map((a) => C[i].sides.full[a] !== undefined && !C[i].pat.spoke && !four[i] ? (C[i].sides.full[a]! * L) / 2 : val(C[i].half(a, j))) as V3 })));
  const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.02 * Math.max(a, b);
  const cut = (i: number, h: V3): number => Math.min(Math.min(...h) * 0.14, 0.008 * L) * (1 - 0.04 * (i % 11));
  const open: ([number, number] | undefined)[] = all.map(() => undefined);
  const roundAxis = (i: number): number => {
    const p = P[i], h = boxes[i][0].h, near = [i, ...refOf(i), ...all.filter((q) => refOf(q).includes(i))].some((q) => axisOf(P[q], 'ring').includes(1));
    if (holds(i).length || slight[i]) return -1;
    if (same(h[0], h[2]) && (posts[i] || near)) return 1;
    if (word(p, 'sides') && p.size?.long !== undefined && same(h[1], h[2]) && h[0] < h[1]) return 0;
    const about = axisOf(p, 'ring')[0];
    return about !== undefined && about !== 1 && same(h[(about + 1) % 3], h[(about + 2) % 3]) ? about : -1;
  };
  const wall = (i: number, h: V3): number => Math.min(WALL * L * (1 + 0.013 * i), Math.min(...h) * 0.4);
  const make = (i: number, plain: boolean): Body[] => boxes[i].map(({ c, h }, j) => {
    const spoke = C[i].pat.spoke, color = P[i].color;
    if (spoke) {
      const a = spoke.about, u = C[i].pat.tie![0], w2 = C[i].pat.tie![1], r = val(C[i].spread[u]), [cos, sin] = spoke.angle[j];
      const ring = (t: number): V3[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => { const v: V3 = [0, 0, 0], l = p * spoke.len * r, k = q * spoke.wide * r; v[a] = c[a] + t; v[u] = c[u] + cos * l - sin * k; v[w2] = c[w2] + sin * l + cos * k; return v; });
      const m = Math.min(spoke.wide * r * 0.6, h[a] * 0.6), lo = c.map((v) => v - m) as V3, hi = c.map((v) => v + m) as V3;
      return body(loft([ring(-h[a]), ring(h[a])]), color, i, [{ lo, hi }]);
    }
    const o = open[i];
    if (o) {
      const t = wall(i, h), matter: Body['matter'] = [];
      for (const a of A3) for (const s of [-1, 1]) {
        if (a === o[0] && s === o[1]) continue;
        const lo = c.map((v, b) => v - h[b] + (b === a ? 0 : t)) as V3, hi = c.map((v, b) => v + h[b] - (b === a ? 0 : t)) as V3;
        if (s < 0) hi[a] = lo[a] + t; else lo[a] = hi[a] - t;
        matter.push({ lo, hi });
      }
      return body(shell(c, h, t, o[0], o[1]), color, i, matter);
    }
    const axis = plain ? -1 : roundAxis(i);
    return axis >= 0 ? body(round3(c, h, axis, cut(i, h)), color, i, undefined, 0.36) : body(block(c, h, cut(i, h)), color, i, undefined, 0.15);
  });

  const tied = (list: Body[], extra: [number, number][] = []): number[] => {
    const up = list.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i]; return i; };
    const join = (a: number, b: number): void => { const [p, q] = [root(a), root(b)].sort((s, t) => s - t); up[q] = p; };
    for (const [a, b] of extra) join(a, b);
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) if (root(i) !== root(j) && cuts(list[i], list[j])) join(i, j);
    return list.map((_, i) => root(i));
  };
  const loose = (list: Body[]): number => new Set(tied(list)).size;

  let made = all.map((i) => make(i, false));
  for (const i of all) if (roundAxis(i) >= 0 && !C[i].pat.spoke) {
    const plain = [...made.slice(0, i), make(i, true), ...made.slice(i + 1)];
    if (loose(plain.flat()) < loose(made.flat())) made = plain;
  }
  // What holds others is open on a side nothing is fixed to, so what is in it can be seen.
  for (const i of all) if (hollow(i)) {
    const taken = (a: number, s: number): number => all.filter((q) => refOf(q, a === 1 ? (s > 0 ? 'above' : 'below') : a === 0 ? (s > 0 ? 'right' : 'left') : s > 0 ? 'front' : 'back').includes(i)
      || refOf(i, a === 1 ? (s > 0 ? 'below' : 'above') : a === 0 ? (s > 0 ? 'left' : 'right') : s > 0 ? 'back' : 'front').includes(q)).length;
    const faces = ([[2, 1], [1, 1], [0, 1], [0, -1], [2, -1], [1, -1]] as [number, number][]).map((f, k) => ({ f, k: k + 4 * taken(...f), see: f[0] !== 1 && holds(i).some((q) => axisOf(P[q], 'ring').includes(f[0])) })).sort((p, q) => Number(q.see) - Number(p.see) || p.k - q.k);
    let best: { list: Body[][]; n: number; f: [number, number] } | undefined;
    for (const { f, see } of faces.slice(0, 4)) {
      open[i] = f;
      const list = [...made.slice(0, i), make(i, false), ...made.slice(i + 1)], n = loose(list.flat());
      if (!best || n < best.n) best = { list, n, f };
      if (see) break;
    }
    open[i] = best!.f; made = best!.list;
  }

  // Joints, in a colour the spec does not use.
  const spare = SPARE.find((c) => !P.some((p) => p.color === c));
  const list = made.flat(), low: V3 = [Infinity, Infinity, Infinity], high: V3 = [-Infinity, -Infinity, -Infinity];
  for (const b of list) for (const a of A3) { low[a] = Math.min(low[a], b.lo[a]); high[a] = Math.max(high[a], b.hi[a]); }
  if (spare) {
    for (const i of all) {
      const s = C[i].pat.spoke;
      if (!s) continue;
      const u = C[i].pat.tie![0], r = val(C[i].spread[u]) * s.hub, c = A3.map((a) => val(Lin.v(M[i][a]).add(-SHIFT))) as V3, h: V3 = [r, r, r];
      for (const a of C[i].pat.tie!) h[a] = Math.min(r, c[a] - low[a], high[a] - c[a]);
      h[s.about] = boxes[i][0].h[s.about] * 0.9;
      list.push(body(round3(c, h, s.about, cut(8, h)), spare, undefined, undefined, 0.36));
    }
    const extra: [number, number][] = [];
    let serial = 0, last = '';
    for (let guard = 0; guard < 300; guard++) {
      const id = tied(list, extra);
      if (new Set(id).size < 2) break;
      let best: { d: number; a: number; b: number; p: Body['matter'][0]; q: Body['matter'][0] } | undefined;
      for (let a = 0; a < list.length; a++) for (let b = 0; b < a; b++) if (id[a] !== id[b]) for (const p of list[a].matter) for (const q of list[b].matter) {
        const d = A3.reduce((s, k) => s + Math.max(0, p.lo[k] - q.hi[k], q.lo[k] - p.hi[k]), 0);
        if (!best || d < best.d - 1e-9) best = { d, a, b, p, q };
      }
      // The strut just made did not join these two: leave them, rather than make it again.
      if (last === `${best!.a} ${best!.b}`) { extra.push([best!.a, best!.b]); continue; }
      last = `${best!.a} ${best!.b}`;
      const { a, b, p, q } = best!, t = Math.min(0.009 * L, ...A3.flatMap((k) => [(p.hi[k] - p.lo[k]) * 0.4, (q.hi[k] - q.lo[k]) * 0.4])) * (1 - 0.007 * (serial % 13));
      const from: V3 = [0, 0, 0], to: V3 = [0, 0, 0], way: number[] = [];
      for (const k of A3) {
        const [pl, ph, ql, qh] = [p.lo[k] + t * 1.1, p.hi[k] - t * 1.1, q.lo[k] + t * 1.1, q.hi[k] - t * 1.1], l = Math.max(pl, ql), h = Math.min(ph, qh);
        if (l <= h) from[k] = to[k] = (l + h) / 2; else { from[k] = pl > qh ? pl : ph; to[k] = pl > qh ? qh : ql; way.push(k); }
      }
      if (!way.length) {
        // One is wholly within the other: go out of both through the nearest side.
        let k = 0, s = 1, far = Infinity;
        for (const c of A3) for (const e of [-1, 1]) { const o = e > 0 ? Math.max(list[a].hi[c], list[b].hi[c]) - from[c] : from[c] - Math.min(list[a].lo[c], list[b].lo[c]); if (o < far - 1e-9) { far = o; k = c; s = e; } }
        to[k] = Math.min(high[k], Math.max(low[k], from[k] + s * (far + BITE * L))) - s * t;
        way.push(k);
        extra.push([a, b], [a, list.length]);
      }
      const at = [...from] as V3;
      for (const k of way) {
        const w3 = t * (1 - 0.05 * (serial % 7) / 7 - 0.03 * way.indexOf(k)), lo = at.map((v) => v - w3) as V3, hi = at.map((v) => v + w3) as V3;
        lo[k] = Math.min(from[k], to[k]) - w3 * 1.02; hi[k] = Math.max(from[k], to[k]) + w3 * 1.02;
        for (const c of A3) { lo[c] = Math.max(lo[c], low[c] + 1e-4 * L * fine[c]); hi[c] = Math.min(hi[c], high[c] - 1e-4 * L * fine[c]); }
        list.push(body(block(lo.map((v, c) => (v + hi[c]) / 2) as V3, lo.map((v, c) => (hi[c] - v) / 2) as V3, w3 * 0.2), spare, undefined, undefined, 0.15));
        at[k] = to[k]; serial++;
      }
    }
  }

  // The whole stands on y = 0 with its middle at x = z = 0.
  const move = A3.map((a) => (a === 1 ? -low[1] : -(low[a] + high[a]) / 2));
  return list.map(({ solid }) => ({ ...solid, positions: solid.positions.map((v, i) => round(v + move[i % 3])) }));
}
