// Where every piece goes and how big it is, from the words of a spec. Each word of the contract is a
// line of a linear program (lp.ts) over the pieces' boxes; what looks right (parts touch, sit in the
// middle, fill what is there, keep clear of each other) is a line with a lower cost. What is not a
// line - which way a thin part lies, how a ring begins, which part reaches the full height - is a
// small set of choices, tried by the cost of the program they give. Nothing here reads a name.
//
// Here x is width, y up, z depth (+z is the front), all lengths over the object's longest side.
import { Model, add, num, sub, times } from './lp.ts';
import type { Expr } from './lp.ts';
import { AXES, DIMS } from './spec.ts';
import type { Part, Spec } from './spec.ts';

export type V3 = [number, number, number];
export type Shape =
  | { k: 'box' }
  | { k: 'round'; axis: number; teeth: boolean }
  | { k: 'blade'; axis: number; angle: number; len: number; wide: number }
  | { k: 'shell'; open: number; through: boolean; wall: number };
export interface Piece { part: number; i: number; c: V3; s: V3; shape: Shape }
export interface Layout {
  pieces: Piece[];
  /** The whole object's box: from 0 to size. */
  size: V3;
  cost: number;
  /** Rules of the contract that could not be met, as fields of the spec, worst first. */
  broken: { field: string; by: number }[];
  /** For a part laid in a ring: the ring's middle. */
  middle: (V3 | undefined)[];
  unit: number;
}

const HARD = 1e4, FIRM = 100, TOUCH = 20;
const MARGIN = 0.004, LEAST = 0.03;
/** The contract lets a size be off by 5%. Up to this share is used, at a cost, where the numbers fit in no other way. */
const GIVE = 0.04, STRAY = 60;

type Arr =
  | { k: 'one' }
  | { k: 'row'; a: number }
  | { k: 'ring'; a: number; phase: number; radial: boolean }
  | { k: 'grid' }
  | { k: 'sides'; b: number }
  | { k: 'host'; q: number; b: number };
interface Choice { arr: Arr; thin?: number; long?: number; bias: number }
interface Hold { a: number; hi: boolean; p: number }
type Apart = { k: 'within'; p: number; q: number; a: number } | { k: 'side'; p: number; q: number; a: number } | { k: 'between'; p: number; q: number; a: number };
interface Setup { pick: Choice[]; holds: Hold[]; apart: Apart[]; open: (number | undefined)[]; through: boolean[] }

const others = (a: number): [number, number] => (a === 0 ? [1, 2] : a === 1 ? [2, 0] : [0, 1]);
const UP: Record<string, [axis: number, sign: number]> = { above: [1, 1], below: [1, -1], right: [0, 1], left: [0, -1], front: [2, 1], back: [2, -1] };

export class Planner {
  spec: Spec; parts: Part[]; n: number;
  /** The sizes asked for over the longest side; undefined where the spec leaves it open. */
  S: (number | undefined)[]; T: V3; unit: number;
  size: (number | undefined)[][] = []; thick: (number | undefined)[] = []; long: (number | undefined)[] = [];
  ref: ({ word: string; r: number; soft: boolean } | undefined)[] = [];
  host: (number | undefined)[] = [];
  tried = 0;

  constructor(spec: Spec) {
    this.spec = spec; this.parts = spec.parts; this.n = spec.parts.length;
    const at = (role?: string): number | undefined => { const i = this.parts.findIndex((p) => p.role === role); return i < 0 ? undefined : i; };
    const S = DIMS.map((d) => spec.size[d]);
    // How much of each axis the parts' own sizes need, for what the spec leaves open.
    const need = [0, 0, 0], known: number[] = [];
    for (const p of this.parts) {
      DIMS.forEach((d, a) => {
        const v = p.size?.[d];
        if (v === undefined) return;
        known.push(v);
        const row = p.place?.some((q) => q.word === 'row' && AXES.indexOf(q.along!) === a);
        need[a] = Math.max(need[a], v * (row ? p.count * 1.3 : a === 0 && p.place?.some((q) => q.word === 'sides') ? 3 : 1.15));
      });
      if (p.size?.long !== undefined) known.push(p.size.long);
    }
    const some = Math.max(...S.map((v) => v ?? 0), ...need, ...known, 0) || 1;
    const T: V3 = [0, 0, 0];
    T[1] = S[1] ?? Math.max(need[1], 0.8 * (S[0] ?? some));
    T[0] = S[0] ?? Math.max(need[0], 0.7 * T[1]);
    T[2] = S[2] ?? Math.max(need[2], 0.6 * Math.min(T[0], T[1]));
    this.unit = Math.max(...T);
    const u = this.unit;
    this.S = S.map((v) => (v === undefined ? undefined : v / u));
    this.T = T.map((v) => v / u) as V3;
    let body: number | undefined;
    this.parts.forEach((p, i) => {
      this.size.push(DIMS.map((d) => (p.size?.[d] === undefined ? undefined : p.size[d]! / u)));
      this.thick.push(p.size?.thick === undefined ? undefined : p.size.thick / u);
      this.long.push(p.size?.long === undefined ? undefined : p.size.long / u);
      this.host.push(at(p.with));
      const q = p.place?.find((w) => w.of !== undefined && w.word !== 'inside') ?? p.place?.find((w) => w.of !== undefined);
      if (q) this.ref.push({ word: q.word, r: at(q.of)!, soft: false });
      else if (p.with !== undefined) this.ref.push({ word: 'front', r: at(p.with)!, soft: true });
      else { this.ref.push(undefined); body ??= i; }
    });
    // A second part with no place, which nothing says where to put, stands on the first (or before it, if that moves).
    this.parts.forEach((p, i) => {
      if (this.ref[i] || i === body || body === undefined) return;
      const chain = new Set<number>();
      for (let r: number | undefined = body; r !== undefined && !chain.has(r); r = this.ref[r]?.r) chain.add(r);
      if (chain.has(i)) return;
      const word = p.move?.kind === 'spin' && p.move.axis === 'z' || p.place?.some((w) => w.word === 'ring' && w.about === 'z') ? 'front' : 'above';
      this.ref[i] = { word, r: body, soft: true };
    });
  }

  /** The least a side the spec leaves open may be, for a piece to have the surface that is counted (1/2000 of the whole's; here with room to spare). */
  least(i: number): number {
    const T = this.T, need = 0.0012 * 2.6 * (T[0] * T[1] + T[1] * T[2] + T[0] * T[2]), own = this.size[i].filter((v): v is number => v !== undefined);
    if (!own.length && this.thick[i] !== undefined) own.push(this.thick[i]!);
    const d = own.length === 0 ? Math.sqrt(need / 6) : own.length === 1 ? (-own[0] * 4 + Math.sqrt(16 * own[0] ** 2 + 8 * need)) / 4 : own.length === 2 ? (need - 2 * own[0] * own[1]) / (2 * (own[0] + own[1])) : 0;
    return Math.min(Math.max(LEAST, d) * (this.wheel(i) ? 1.35 : 1), 0.15);
  }

  axis(i: number): number { const m = this.parts[i].move; return m ? AXES.indexOf(m.axis) : -1; }
  words(i: number): string[] { return this.parts[i].place?.map((w) => w.word) ?? []; }
  isInside(i: number, r: number): boolean { return !!this.parts[i].place?.some((w) => w.word === 'inside' && w.of === this.parts[r].role); }
  /** Something of its own that turns round and round: a wheel. */
  wheel(i: number): boolean { const p = this.parts[i]; return p.move?.kind === 'spin' && !(p.count > 1 && p.move.together); }

  /** How much room, along the axis it stacks on, a part takes beside what it stands by. */
  stack(q: number, a: number): number {
    const p = this.parts[q], T = this.T, own = this.size[q][a];
    if (own !== undefined) return own;
    const kind = p.move?.kind, ax = this.axis(q);
    if (this.wheel(q) && ax !== a) return 0.3 * Math.min(...others(ax).map((k) => T[k]));
    if (a === 1) {
      if (p.count > 1) return (this.ref[q]?.word === 'below' ? 0.35 : kind ? 0.3 : 0.14) * T[1];
      if (kind === 'turn' && ax !== 1) return (T[1] > 1.1 * T[0] ? 0.7 : 0.35) * T[1];
      return (kind === 'slide' ? 0.4 : this.ref[q]?.word === 'below' ? 0.3 : 0.35) * T[1];
    }
    if (a === 0) return (this.ref[q]?.word === 'sides' ? 0.1 : p.count > 1 ? 0.15 : 0.3) * T[0];
    return Math.min(kind === 'turn' || kind === 'slide' ? 0.06 : p.count > 1 ? 0.06 : 0.09, 0.3 * T[2]);
  }

  /** The box all the pieces of part i would like to take together. */
  span(i: number, seen: number[]): V3 {
    const out = this.want(i, seen), p = this.parts[i];
    if (p.count === 1) return out;
    const most = (a: number): void => { out[a] = Math.max(out[a], 0.9 * this.T[a]); };
    for (const w of p.place ?? []) {
      if (w.word === 'row') most(AXES.indexOf(w.along!));
      else if (w.word === 'ring') others(AXES.indexOf(w.about!)).forEach(most);
      else if (w.word === 'corners') { most(0); most(2); } else if (w.word === 'sides') most(0);
    }
    if (!p.place?.length) most(0);
    return out;
  }

  /** The size a piece would like, each way, where the spec does not say. */
  want(i: number, seen: number[] = []): V3 {
    const p = this.parts[i], T = this.T, ref = this.ref[i], ax = this.axis(i), kind = p.move?.kind, n = p.count;
    const out: V3 = [...T];
    if (!ref || seen.includes(i)) {
      for (let a = 0; a < 3; a++) {
        const by = new Map<string, number>();
        this.ref.forEach((r, q) => {
          if (!r || r.r !== i || q === i) return;
          const words = this.words(q);
          for (const w of [r.word, ...words]) {
            const k = w === 'sides' ? 0 : UP[w]?.[0];
            if (k === a) by.set(w, Math.max(by.get(w) ?? 0, this.stack(q, a) * (w === 'sides' ? 2 : 1)));
          }
        });
        let taken = 0;
        for (const v of by.values()) taken += v;
        out[a] = Math.max(T[a] - taken, 0.25 * T[a]);
      }
      if (kind === 'turn' || kind === 'slide') {
        // A panel, thin the way it does not span.
        const flat = T[1] < 0.35 * T[0] && ax !== 1, k = flat ? 1 : ax === 2 && kind === 'slide' ? -1 : 2;
        if (k >= 0) out[k] = Math.min(out[k], 0.06);
      }
      // Behind a rotor a post, so that the rotor is what is seen (and reaches the full width).
      const rotor = this.parts.findIndex((q, k) => this.ref[k]?.r === i && UP[this.ref[k]!.word] && q.move?.kind === 'spin' && UP[this.ref[k]!.word][0] === this.axis(k));
      if (rotor >= 0 && T[1] > 1.1 * T[0] && !this.parts.some((_, q) => this.isInside(q, i))) for (const a of others(this.axis(rotor))) if (a !== 1) out[a] = Math.min(out[a], 0.3 * T[a]);
      // Under what rocks from side to side, a narrow foot.
      if (this.parts.some((q, k) => this.ref[k]?.r === i && this.ref[k]!.word === 'above' && q.move?.kind === 'turn' && q.move.axis === 'z' && q.move.amount! <= 45) && T[0] > 1.2 * T[1]) out[0] = Math.min(out[0], 0.25 * T[0]);
      if (n > 1) for (let a = 0; a < 3; a++) out[a] = Math.min(out[a], a === 1 ? T[1] : 0.6 * T[a] / n);
    } else {
      const R = this.span(ref.r, [...seen, i]), word = ref.word, small = 0.12;
      const [a] = UP[word] ?? [word === 'sides' ? 0 : -1];
      if (word === 'inside') for (let k = 0; k < 3; k++) out[k] = 0.9 * R[k];
      else if (word === 'corners') { out[0] = out[2] = 0.1; out[1] = 0.35 * T[1]; }
      else {
        const big = kind === 'turn' || kind === 'slide' ? 0.85 : kind === 'spin' ? 0.7 : a === 1 ? 0.8 : 0.35;
        for (let k = 0; k < 3; k++) out[k] = k === a ? this.stack(i, a) : n > 1 ? ((kind === 'turn' || kind === 'slide') && !p.move!.together && a !== 1 ? 0.9 * R[k] : Math.min(small, 0.6 * R[k])) : big * R[k];
        if (word === 'sides' || (a === 0 && !kind)) { out[1] = kind ? 0.6 * R[1] : T[1]; out[2] = kind ? 0.4 * T[2] : Math.max(0.1, 0.5 * R[2]); }
        if (kind === 'spin' && a === ax && n === 1) for (const k of others(ax)) out[k] = Math.max(out[k], 0.8 * Math.min(...others(ax).map((x) => T[x])));
        // A lever: tall and narrow on what it stands on.
        if (a === 1 && kind === 'turn' && ax !== 1 && out[1] > 0.5 * T[1]) { out[0] = Math.min(out[0], 0.12); out[2] = Math.min(out[2], 0.12); }
      }
      if (kind === 'slide' && ax >= 0 && word === 'inside' && ax !== 2) out[ax] = Math.min(out[ax], Math.max(0.25 * R[ax], 0.9 * R[ax] - p.move!.amount! / this.unit));
      const row = p.place?.find((w) => w.word === 'row');
      if (n > 1 && row) { const k = AXES.indexOf(row.along!); out[k] = Math.min(out[k], (word === 'inside' || (kind && kind !== 'spin') ? 0.85 : 0.5) * R[k] / n); }
      const ring = p.place?.find((w) => w.word === 'ring');
      if (n > 1 && ring && word === 'inside') for (const k of others(AXES.indexOf(ring.about!))) out[k] = 0.25 * R[k];
      const h = this.host[i];
      if (h !== undefined && n >= this.parts[h].count && this.parts[h].count > 1 && word !== 'inside') {
        const H = this.want(h, [...seen, i]);
        for (let k = 0; k < 3; k++) if (k !== a) out[k] = Math.min(out[k], 0.5 * H[k]);
      }
    }
    // Something said to be long is slender.
    if (this.long[i] !== undefined && this.thick[i] === undefined && !this.wheel(i)) for (let k = 0; k < 3; k++) out[k] = Math.min(out[k], 0.2 * this.long[i]!);
    if (this.wheel(i)) {
      const [u, v] = others(ax), d = Math.min(out[u], out[v]);
      out[u] = out[v] = this.size[i][u] ?? this.size[i][v] ?? d;
      if (this.size[i][ax] === undefined) out[ax] = Math.min(out[ax], 0.3 * out[u]);
    }
    for (let k = 0; k < 3; k++) out[k] = this.size[i][k] ?? Math.max(out[k], 0.03);
    return out;
  }

  /** The ways part i may be laid out, the likely one first. */
  options(i: number): Choice[] {
    const p = this.parts[i], n = p.count, arrs: { arr: Arr; bias: number }[] = [];
    const row = p.place?.find((w) => w.word === 'row'), ring = p.place?.find((w) => w.word === 'ring'), words = this.words(i);
    if (n === 1) arrs.push({ arr: { k: 'one' }, bias: 0 });
    else {
      const hosts = [this.host[i], this.ref[i]?.r].filter((q): q is number => q !== undefined && this.parts[q].count > 1 && n % this.parts[q].count === 0);
      for (const q of new Set(hosts)) {
        if (ring && !this.parts[q].place?.some((w) => w.word === 'ring' && w.about === ring.about)) continue;
        if (ring && this.parts[q].count !== n) continue;
        if (row && !(this.parts[q].count === n && this.parts[q].place?.some((w) => w.word === 'row' && w.along === row.along))) continue;
        if (words.includes('corners') || (words.includes('sides') && !this.words(q).includes('sides'))) continue;
        // Its reference is all of the host's pieces: beside one of them is not always beside them all, so the cost decides.
        for (const b of n === this.parts[q].count ? [0] : [0, 1, 2]) arrs.push({ arr: { k: 'host', q, b }, bias: q === this.host[i] ? 0 : 0.2 });
      }
      const lone = arrs.length ? 4 : 0;
      if (words.includes('corners')) arrs.push({ arr: { k: 'grid' }, bias: 0 });
      else if (words.includes('sides') && !(row && row.along === 'x')) for (const b of row ? [AXES.indexOf(row.along!)] : n === 2 ? [2] : [2, 1]) arrs.push({ arr: { k: 'sides', b }, bias: lone });
      else if (row) arrs.push({ arr: { k: 'row', a: AXES.indexOf(row.along!) }, bias: lone });
      else if (ring) {
        const a = AXES.indexOf(ring.about!), [u, v] = others(a), tied = this.size[i][u] !== undefined || this.size[i][v] !== undefined;
        const radial = !tied && a !== 1 ? [true, false] : !tied && p.move?.together ? [true, false] : [false];
        const first = a === 1 ? [Math.PI / n, 0, Math.PI / 2, Math.PI / 2 + Math.PI / n] : a === 2 ? [Math.PI / 2, 0, Math.PI / n, Math.PI / 2 + Math.PI / n] : [0, Math.PI / 2, Math.PI / n, Math.PI / 2 + Math.PI / n];
        for (const r of radial) first.forEach((phase, k) => arrs.push({ arr: { k: 'ring', a, phase, radial: r }, bias: lone + (r === radial[0] ? 0 : 1.5) + k * 0.05 }));
      } else {
        arrs.push({ arr: { k: 'row', a: 0 }, bias: lone });
        if (n % 4 === 0) arrs.push({ arr: { k: 'grid' }, bias: lone + (['above', 'below'].includes(this.ref[i]?.word ?? '') ? -0.5 : 0.5) });
        arrs.push({ arr: { k: 'row', a: 1 }, bias: lone + 0.3 }, { arr: { k: 'row', a: 2 }, bias: lone + 0.3 });
      }
    }
    const out: Choice[] = [];
    for (const { arr, bias } of arrs) {
      // A blade lies along its arm and is thin through the ring: neither is a choice.
      if (arr.k === 'ring' && arr.radial) { out.push({ arr, bias, ...(this.thick[i] !== undefined ? { thin: arr.a } : {}) }); // Thin the other way only where every arm lies along an axis: a slanting one's box is not thin.
        if (this.thick[i] !== undefined && this.size[i][arr.a] === undefined && Array.from({ length: n }, (_, k) => Math.abs(Math.sin(2 * (arr.phase + 2 * Math.PI * k / n)))).every((x) => x < 1e-9)) out.push({ arr, bias: bias + 0.3, thin: -1 }); continue; }
      const free = [0, 1, 2];
      const thins = this.thick[i] === undefined ? [undefined] : free.filter((a) => this.size[i][a] === undefined || Math.abs(this.size[i][a]! - this.thick[i]!) < 1e-9);
      const longs = this.long[i] === undefined ? [undefined] : free.filter((a) => this.size[i][a] === undefined || Math.abs(this.size[i][a]! - this.long[i]!) < 1e-9);
      for (const thin of thins) for (const long of longs) if (thin === undefined || thin !== long || this.thick[i] === this.long[i]) out.push({ arr, bias, ...(thin === undefined ? {} : { thin }), ...(long === undefined ? {} : { long }) });
      if (!thins.length || !longs.length) out.push({ arr, bias });
    }
    return out;
  }

  /** The program for one set of choices, solved. */
  plan(set: Setup): Layout & { hits: string[] } {
    this.tried++;
    const m = new Model(), { parts, T } = this, field = (i: number, f: string): string => `parts[${i}].${f}`;
    const C: Expr[][][] = [], Z: Expr[][][] = [], ends: [number, number][][] = [], mid: (Expr[] | undefined)[] = [], blade: ({ len: Expr[]; wide: Expr } | undefined)[] = [], extra: Expr[] = [];
    /** e is `want`, or near enough to it (`give`), and never further. */
    const said = (e: Expr, want: number, label: string, over = true, under = true): void => {
      m.goal(sub(e, num(want)), over ? STRAY : 0, under ? STRAY : 0);
      if (over) m.most(sub(e, num(want * (1 + GIVE))), HARD, label);
      if (under) m.most(sub(num(want * (1 - GIVE)), e), HARD, label);
    };
    const whole = this.S.map((v, a) => { const e = m.value(); if (v !== undefined) said(e, v, `size.${DIMS[a]}`); return e; });
    let bias = 0;
    // The pieces of a part laid by another's come after it.
    const order: number[] = [], put = (i: number, seen: number[]): void => {
      if (order.includes(i) || seen.includes(i)) return;
      const arr = set.pick[i].arr;
      if (arr.k === 'host') put(arr.q, [...seen, i]);
      order.push(i);
    };
    for (let i = 0; i < this.n; i++) put(i, []);
    for (const i of order) {
      const p = parts[i], n = p.count, { arr, bias: b } = set.pick[i], g = [m.value(), m.value(), m.value()], s = [m.value(), m.value(), m.value()];
      bias += b;
      const c: Expr[][] = [], z: Expr[][] = [], key: number[][] = [];
      mid[i] = undefined;
      if (arr.k === 'one') { c.push(g); z.push(s); key.push([0, 0, 0]); }
      else if (arr.k === 'row') {
        const d = m.value();
        for (let k = 0; k < n; k++) { const x = [...g]; x[arr.a] = add(g[arr.a], d, k - (n - 1) / 2); c.push(x); z.push(s); const o = [0, 0, 0]; o[arr.a] = k; key.push(o); }
        m.most(sub(times(s[arr.a], 1), d), HARD / 10, field(i, 'count'));
        m.most(add(sub(times(s[arr.a], 1.08), d), 0), 3);
      } else if (arr.k === 'grid') {
        const dx = m.value(), dz = m.value(), dy = m.value();
        for (let k = 0; k < n; k++) {
          const sx = k % 2 ? 1 : -1, sz = k % 4 < 2 ? 1 : -1, l = Math.floor(k / 4);
          c.push([add(g[0], dx, sx), add(g[1], dy, l), add(g[2], dz, sz)]); z.push(s); key.push([sx, l, sz]);
        }
        m.most(sub(s[0], times(dx, 2)), FIRM); m.most(sub(s[2], times(dz, 2)), FIRM); if (n > 4) m.most(sub(s[1], dy), FIRM);
      } else if (arr.k === 'sides') {
        const dx = m.value(), d = m.value(), half = n / 2;
        for (let k = 0; k < n; k++) {
          const sx = k < half ? -1 : 1, j = k % half, x = [...g];
          x[0] = add(g[0], dx, sx);
          if (arr.b !== 0) x[arr.b] = add(g[arr.b], d, j - (half - 1) / 2);
          c.push(x); z.push(s); const o = [0, 0, 0]; o[arr.b] = j; o[0] = sx; key.push(o);
        }
        if (half > 1) { m.most(sub(s[arr.b], d), FIRM); const r = this.ref[i]; m.goal(sub(add(times(d, half - 1), s[arr.b]), num(0.9 * (r ? this.span(r.r, [i])[arr.b] : T[arr.b]))), 1, 1); }
      } else if (arr.k === 'host') {
        const q = arr.q, k = n / parts[q].count, o = [0, 1, 2].map(() => sub(m.value(), m.value())), d = m.value();
        for (let j = 0; j < n; j++) {
          const h = Math.floor(j / k), e = [0, 1, 2].map((a) => add(C[q]?.[h]?.[a] ?? g[a], o[a])), l = j % k - (k - 1) / 2;
          if (k > 1) e[arr.b] = add(e[arr.b], d, l);
          c.push(e); z.push(s); const hk = [0, 1, 2].map((a) => (ends[q] ? (keys[q][h][a]) * 100 : 0)); if (k > 1) hk[arr.b] += l; key.push(hk);
        }
        if (k > 1) m.most(sub(times(s[arr.b], 1.2), d), FIRM);
      } else {
        const R = m.value(), { a, phase, radial } = arr, [u, v] = others(a);
        mid[i] = g;
        const cs = Array.from({ length: n }, (_, k) => [Math.cos(phase + 2 * Math.PI * k / n), Math.sin(phase + 2 * Math.PI * k / n)].map((x) => (Math.abs(x) < 1e-12 ? 0 : x)));
        for (const [cu, cv] of cs) { const x = [...g]; x[u] = add(g[u], R, cu); x[v] = add(g[v], R, cv); c.push(x); const o = [0, 0, 0]; o[u] = cu; o[v] = cv; key.push(o); }
        if (radial) {
          const L = m.value(), wide = s[u], len: Expr[] = [];
          m.goal(sub(s[v], s[u]), 1, 1);
          for (const [cu, cv] of cs) {
            const A = Math.max(Math.abs(cu), Math.abs(cv)), B = Math.min(Math.abs(cu), Math.abs(cv));
            const l = this.long[i] !== undefined ? times(sub(num(this.long[i]!), times(wide, B)), 1 / A) : L, zz = [...s];
            zz[u] = add(times(l, Math.abs(cu)), wide, Math.abs(cv)); zz[v] = add(times(l, Math.abs(cv)), wide, Math.abs(cu));
            len.push(l); z.push(zz);
            m.most(sub(times(wide, 1.5), l), FIRM);
            m.most(sub(add(times(l, 0.5), wide, 0.55), R), FIRM);
          }
          m.goal(sub(sub(R, times(len[0], 0.5)), times(wide, 0.7)), 2, 2);
          m.goal(sub(wide, times(len[0], 0.28)), 1, 1);
          // Marks, which do not turn, are short and at the rim.
          if (!p.move && this.host[i] === undefined) m.goal(sub(len[0], num(0.12)), 3, 0);
          blade[i] = { len, wide };
        } else {
          for (let k = 0; k < n; k++) z.push(s);
          m.goal(sub(s[u], s[v]), 3, 3);
          const chord = 2 * Math.sin(Math.PI / n);
          m.most(sub(times(s[u], 1.05), times(R, chord)), FIRM); m.most(sub(times(s[v], 1.05), times(R, chord)), FIRM);
        }
        // A ring reaches as far as what it is by.
        const r = this.ref[i], W = r && r.word !== 'inside' ? this.span(r.r, [i]) : r ? this.span(r.r, [i]).map((x) => 0.9 * x) : T;
        const h = this.host[i], H = h !== undefined && parts[h].move?.kind === 'spin' && this.axis(h) === a ? this.want(h) : undefined;
        const reach = H ? Math.min(H[u], H[v]) : p.move?.together && radial && r?.word !== 'inside' ? Math.min(T[u], T[v]) : Math.min(W[u], W[v]);
        m.goal(sub(add(times(R, 2), radial ? (blade[i]!.len[0]) : s[u]), num(reach)), 1, 1);
      }
      C[i] = c; Z[i] = z; keys[i] = key;
      ends[i] = [0, 1, 2].map((a) => { let lo = 0, hi = 0; key.forEach((k, j) => { if (k[a] < key[lo][a] - 1e-9) lo = j; if (k[a] > key[hi][a] + 1e-9) hi = j; }); return [lo, hi]; });
      extra[i] = m.value();
    }
    const lo = (i: number, a: number, k = ends[i][a][0]): Expr => add(C[i][k][a], Z[i][k][a], -0.5);
    const hi = (i: number, a: number, k = ends[i][a][1]): Expr => add(C[i][k][a], Z[i][k][a], 0.5);
    const ctr = (i: number, a: number): Expr => mid[i]?.[a] ?? times(add(lo(i, a), hi(i, a)), 0.5);
    /** The pieces a rule about axis a has to be said of: the ends, or every blade. */
    const tell = (i: number, a: number): number[] => (blade[i] ? C[i].map((_, k) => k) : [...new Set(ends[i][a])]);

    for (let i = 0; i < this.n; i++) {
      const p = parts[i], pick = set.pick[i], w = this.want(i), rl = this.ref[i], radial = !!blade[i], s = Z[i][0];
      const ring = pick.arr.k === 'ring' ? pick.arr.a : -1;
      for (let a = 0; a < 3; a++) {
        for (const k of tell(i, a)) {
          m.most(times(lo(i, a, k), -1), HARD, field(i, p.size && this.size[i][a] !== undefined ? `size.${DIMS[a]}` : 'size'));
          m.most(sub(hi(i, a, k), whole[a]), HARD, field(i, p.size && this.size[i][a] !== undefined ? `size.${DIMS[a]}` : 'size'));
        }
        if (radial && a !== ring) continue;
        const own = this.size[i][a];
        if (own !== undefined) { said(s[a], own, field(i, `size.${DIMS[a]}`)); continue; }
        m.most(sub(num(pick.thin === a ? 0 : this.least(i)), s[a]), FIRM);
        m.most(sub(num(pick.thin === a ? 0 : 0.006), s[a]), HARD, field(i, 'size'));
        if (pick.thin === a || pick.long === a) continue;
        m.goal(sub(s[a], num(w[a])), 0.6, 1);
      }
      if (radial) { m.most(sub(num(pick.thin === -1 ? 0 : LEAST), blade[i]!.wide), FIRM); m.most(sub(num(LEAST * 2), blade[i]!.len[0]), FIRM); }
      if (this.thick[i] !== undefined) {
        const t = this.thick[i]!;
        if (radial) {
          if (pick.thin === -1) { said(blade[i]!.wide, t, field(i, 'size.thick')); m.most(sub(num(t), s[ring]), HARD, field(i, 'size.thick')); }
          else { said(s[ring], t, field(i, 'size.thick')); m.most(sub(num(t), blade[i]!.wide), HARD, field(i, 'size.thick')); }
        } else for (let a = 0; a < 3; a++) said(s[a], t, field(i, 'size.thick'), a === pick.thin);
      }
      if (this.long[i] !== undefined) {
        const l = this.long[i]!;
        if (radial) m.most(sub(s[ring], num(l)), HARD, field(i, 'size.long'));
        else for (let a = 0; a < 3; a++) said(s[a], l, field(i, 'size.long'), true, a === pick.long);
      }
      if (this.wheel(i)) { const [u, v] = others(this.axis(i)); m.goal(sub(s[u], s[v]), 30, 30); }

      p.place?.forEach((q, qi) => {
        const f = field(i, `place[${qi}]`);
        if (q.of === undefined) return;
        const r = parts.findIndex((x) => x.role === q.of), up = UP[q.word];
        if (up) {
          const [a, sign] = up, k = ends[i][a][sign > 0 ? 0 : 1], face = sign > 0 ? hi(r, a) : lo(r, a);
          for (const j of tell(i, a)) for (const rj of blade[r] ? tell(r, a) : [ends[r][a][sign > 0 ? 1 : 0]]) {
            const fc = sign > 0 ? hi(r, a, rj) : lo(r, a, rj);
            m.most(add(times(sub(fc, C[i][j][a]), sign), MARGIN), HARD, f);
          }
          const near = sign > 0 ? sub(lo(i, a, k), face) : sub(face, hi(i, a, k));
          m.goal(near, TOUCH, TOUCH);
        } else if (q.word === 'sides') {
          const half = p.count / 2;
          for (let k = 0; k < p.count; k++) {
            const left = pick.arr.k === 'row' || pick.arr.k === 'sides' ? k < half : keys[i][k][0] < 0;
            m.most(add(left ? sub(C[i][k][0], lo(r, 0)) : sub(hi(r, 0), C[i][k][0]), MARGIN), HARD, f);
          }
          const l = pick.arr.k === 'row' ? half - 1 : ends[i][0][0], rr = pick.arr.k === 'row' ? half : ends[i][0][1];
          m.goal(sub(lo(r, 0), hi(i, 0, l)), TOUCH, TOUCH); m.goal(sub(lo(i, 0, rr), hi(r, 0)), TOUCH, TOUCH);
        } else if (q.word === 'inside') {
          for (let a = 0; a < 3; a++) {
            const open = set.open[r] === a, wall = parts[r].count === 1 && !open ? extra[r] : num(0);
            for (const k of tell(i, a)) {
              m.most(sub(lo(r, a), lo(i, a, k)), HARD, f); m.most(sub(hi(i, a, k), hi(r, a)), HARD, f);
              m.most(sub(add(lo(r, a), wall), lo(i, a, k)), FIRM); m.most(sub(hi(i, a, k), sub(hi(r, a), wall)), FIRM);
            }
            if (open && !set.through[r]) { m.most(sub(add(lo(r, a), extra[r]), lo(i, a, ends[i][a][0])), FIRM); m.goal(sub(hi(r, a), hi(i, a)), 3, 3); }
            // It fills the hollow, unless it needs room to go or its size is said.
            const room = sub(sub(hi(r, a), lo(r, a)), open ? add(num(0), extra[r]) : times(extra[r], 2));
            const goes = p.move?.kind === 'slide' && this.axis(i) === a;
            if (!goes && !this.wheel(i) && ring < 0 && !(open && set.through[r])) m.goal(sub(sub(hi(i, a), lo(i, a)), room), 0, 2);
            if (goes && !open) m.goal(sub(lo(i, a), add(lo(r, a), extra[r])), 2, 2);
          }
        } else if (q.word === 'corners') {
          for (let k = 0; k < p.count; k++) for (const a of [0, 2]) {
            const s1 = keys[i][k][a] > 0 ? 1 : -1, w4 = times(sub(hi(r, a), lo(r, a)), 0.25);
            m.most(add(add(times(sub(ctr(r, a), C[i][k][a]), s1), w4), MARGIN * 2), HARD, f);
            // By the corner, within what they are the corners of.
            if (k < 4) m.goal(s1 > 0 ? sub(hi(i, a, k), hi(r, a)) : sub(lo(r, a), lo(i, a, k)), 2, 2);
          }
          if (!this.words(i).some((x) => x === 'above' || x === 'below' || x === 'inside')) m.goal(sub(hi(i, 1), lo(r, 1)), 2, 2);
        }
      });
      // Where nothing is said: in the middle of what it is by, and within it.
      const carried = this.host[i];
      const round = carried !== undefined && ring >= 0 && parts[carried].move?.kind === 'spin' && this.axis(carried) === ring;
      if (round) for (const a of others(ring)) m.goal(sub(ctr(i, a), ctr(carried, a)), 12, 12);
      if (rl) {
        const r = rl.r, up = UP[rl.word];
        const together = this.host[i] !== undefined && this.host[i] === r;
        if (rl.soft && up) { const [a, sign] = up; m.goal(sign > 0 ? sub(lo(i, a), hi(r, a)) : sub(lo(r, a), hi(i, a)), TOUCH, TOUCH); }
        for (let a = 0; a < 3; a++) {
          if ((up && up[0] === a) || (rl.word === 'sides' && a === 0)) continue;
          if (rl.word === 'inside' && p.move?.kind === 'slide' && this.axis(i) === a) continue;
          if (rl.word === 'inside' && set.open[r] === a && !set.through[r]) continue;
          if (rl.word === 'corners' && a === 1) continue;
          if (round && a !== ring) continue;
          const turnsWith = (ring >= 0 && ring !== a && (together || p.move?.together)) || (this.wheel(i) && this.axis(i) !== a) || (together && parts[r].move?.kind === 'spin' && this.axis(r) !== a);
          // A handle goes to the free side of a panel that turns about y.
          const h = this.host[i];
          if (h !== undefined && h === r && p.count === 1 && a === 0 && parts[h].move?.kind === 'turn' && parts[h].move!.axis === 'y' && parts[h].count === 1 && up?.[0] === 2) { m.goal(sub(sub(hi(h, 0), times(sub(hi(h, 0), lo(h, 0)), 0.15)), ctr(i, 0)), 0.6, 0.6); continue; }
          // What is beside something tall stands on its floor rather than halfway up.
          if (a === 1 && p.move?.kind === 'turn' && this.axis(i) === 2 && (rl.word === 'left' || rl.word === 'right')) { m.goal(sub(hi(i, 1), hi(r, 1)), 0.5, 0.5); continue; }
          if (a === 1 && (rl.word === 'sides' || rl.word === 'left' || rl.word === 'right') && !this.wheel(i) && ring < 0) { m.goal(sub(lo(i, 1), lo(r, 1)), 0.5, 0.5); continue; }
          m.goal(sub(ctr(i, a), ctr(r, a)), turnsWith ? 4 : 0.5, turnsWith ? 4 : 0.5);
          if ((p.count > 1 || !p.move) && up && !(up[0] === 0 && a === 1) && (ring < 0 || !p.move)) { m.most(sub(lo(r, a), lo(i, a)), 2); m.most(sub(hi(i, a), hi(r, a)), 2); }
        }
        if (p.count > 1 && pick.arr.k === 'row') {
          const a = pick.arr.a, share = rl.word === 'inside' ? 1 : 0.85;
          m.goal(sub(sub(hi(i, a), lo(i, a)), times(sub(hi(r, a), lo(r, a)), share)), 1, 1);
        }
        if (pick.arr.k === 'grid' && !this.words(i).includes('corners')) for (const a of [0, 2]) m.goal(sub(sub(hi(i, a), lo(i, a)), times(sub(hi(r, a), lo(r, a)), 0.9)), 1, 1);
        // A rotor before a tower turns near its top.
        if (ring === 2 && p.move?.together && rl.word === 'front') m.goal(sub(whole[1], hi(i, 1)), 0.3, 0);
      } else {
        for (const a of [0, 2]) m.goal(sub(ctr(i, a), times(whole[a], 0.5)), 0.5, 0.5);
        m.goal(lo(i, 1), 0.3, 0);
        if (pick.arr.k === 'row') m.goal(sub(sub(hi(i, pick.arr.a), lo(i, pick.arr.a)), times(whole[pick.arr.a], 0.9)), 1, 1);
        if (pick.arr.k === 'grid') for (const a of [0, 2]) m.goal(sub(sub(hi(i, a), lo(i, a)), times(whole[a], 0.9)), 1, 1);
      }
      if (parts.some((_, q) => this.isInside(q, i))) {
        // The walls of something hollow.
        m.goal(sub(extra[i], num(0.05)), 1, 2); m.most(sub(num(0.012), extra[i]), FIRM);
        for (let a = 0; a < 3; a++) if (set.open[i] !== a) m.most(sub(times(extra[i], 3), s[a]), FIRM);
      } else m.goal(extra[i], 0, 0);
    }
    for (let a = 0; a < 3; a++) if (this.S[a] === undefined) m.goal(sub(whole[a], num(T[a])), 0.2, 0);
    for (const h of set.holds) for (const k of [ends[h.p][h.a][h.hi ? 1 : 0]]) m.goal(h.hi ? sub(whole[h.a], hi(h.p, h.a, k)) : lo(h.p, h.a, k), HARD, HARD, `size.${DIMS[h.a]}`);
    for (const x of set.apart) {
      if (x.k === 'side') m.most(sub(hi(x.p, x.a), lo(x.q, x.a)), FIRM / 2);
      else if (x.k === 'within') {
        // In the middle of a ring, clear of its pieces.
        for (const a of others(x.a)) { m.goal(sub(ctr(x.p, a), ctr(x.q, a)), 4, 4); m.most(add(sub(hi(x.p, a), hi(x.q, a)), times(blade[x.q] ? add(blade[x.q]!.len[0], blade[x.q]!.wide) : Z[x.q][0][a], 1.1)), FIRM / 2); }
      } else { const h = parts[x.q].count / 2; m.most(sub(hi(x.q, x.a, h - 1), lo(x.p, x.a)), FIRM / 2); m.most(sub(hi(x.p, x.a), lo(x.q, x.a, h)), FIRM / 2); }
    }
    const r = m.solve(), size: V3 = [0, 0, 0], pieces: Piece[] = [];
    let from: V3 = [Infinity, Infinity, Infinity];
    for (let i = 0; i < this.n; i++) for (let k = 0; k < parts[i].count; k++) {
      const c = C[i][k].map(r.at) as V3, s = Z[i][k].map(r.at) as V3, pick = set.pick[i].arr;
      let shape: Shape = { k: 'box' };
      if (blade[i] && pick.k === 'ring') shape = { k: 'blade', axis: pick.a, angle: pick.phase + 2 * Math.PI * k / parts[i].count, len: r.at(blade[i]!.len[k]), wide: r.at(blade[i]!.wide) };
      else if (this.wheel(i)) shape = { k: 'round', axis: this.axis(i), teeth: true };
      else if (parts[i].count === 1 && set.open[i] !== undefined) shape = { k: 'shell', open: set.open[i]!, through: set.through[i], wall: Math.max(r.at(extra[i]), 0.004) };
      else if (pick.k === 'ring' && pick.a === 1) shape = { k: 'round', axis: 1, teeth: false };
      pieces.push({ part: i, i: k, c, s, shape });
      for (let a = 0; a < 3; a++) { from[a] = Math.min(from[a], c[a] - s[a] / 2); size[a] = Math.max(size[a], c[a] + s[a] / 2); }
    }
    from = from.map((v, a) => (this.S[a] === undefined ? v : 0)) as V3;
    for (const p of pieces) for (let a = 0; a < 3; a++) p.c[a] -= from[a];
    for (let a = 0; a < 3; a++) size[a] = this.S[a] === undefined ? size[a] - from[a] : r.at(whole[a]);
    const broken = r.broken.filter((b) => b.cost > b.by * FIRM * 5 && b.by > 0.002).sort((x, y) => y.by - x.by).map((b) => ({ field: b.label, by: b.by }));
    return { pieces, size, cost: r.cost + bias, broken, hits: [], unit: this.unit, middle: mid.map((g) => g && (g.map((e, a) => r.at(e) - from[a]) as V3)) };
  }

  /** The best layout found: choices one part at a time, then what reaches the full size, then what keeps parts clear of each other. */
  best(): Layout {
    const opts = this.parts.map((_, i) => this.options(i));
    const inside = this.parts.map((p, r) => (p.count === 1 ? this.parts.map((_, q) => q).filter((q) => this.isInside(q, r)) : []));
    const set: Setup = {
      pick: opts.map((o) => o[0]), holds: [], apart: [],
      open: inside.map((q) => (q.length ? 2 : undefined)), through: inside.map((q) => q.some((k) => this.goesThrough(k))),
    };
    let now = this.plan(set);
    const better = (next: Setup): boolean => {
      const l = this.plan(next);
      if (l.cost < now.cost - 1e-6) { Object.assign(set, next); now = l; return true; }
      return false;
    };
    const descend = (rounds: number): void => {
      for (let round = 0; round < rounds; round++) {
        let moved = false;
        for (let i = 0; i < this.n; i++) {
          if (opts[i].length < 2) continue;
          const was = set.pick[i];
          for (const o of opts[i]) if (o !== was && better({ ...set, pick: set.pick.map((c, k) => (k === i ? o : c)) })) moved = true;
        }
        if (!moved) break;
      }
      // Two choices that only pay together.
      if (now.broken.length) for (let i = 0; i < this.n; i++) for (let j = i + 1; j < this.n; j++) {
        if (opts[i].length < 2 || opts[j].length < 2 || opts[i].length * opts[j].length > 80) continue;
        for (const a of opts[i]) for (const b of opts[j]) better({ ...set, pick: set.pick.map((c, k) => (k === i ? a : k === j ? b : c)) });
      }
    };
    // Which way each hollow part opens follows from how it comes out.
    const reopen = (): void => {
      const open = set.open.map((o, r) => (o === undefined ? undefined : this.opening(r, inside[r], now)));
      if (open.some((o, r) => o !== set.open[r])) { set.open = open; now = this.plan(set); }
    };
    const reach = (): void => {
      for (let a = 0; a < 3; a++) {
        if (this.S[a] === undefined) continue;
        const holds = set.holds.filter((h) => h.a !== a);
        const l = this.plan({ ...set, holds }), e = this.extent(l, a);
        if (e[0] < 0.004 && e[1] > l.size[a] - 0.004) {
          // Reached as it is: kept so while the other axes are seen to.
          set.holds = [...holds, { a, hi: false, p: this.end(l, a, false) }, { a, hi: true, p: this.end(l, a, true) }];
          now = this.plan(set);
          continue;
        }
        now = { ...now, cost: Infinity };
        const free = this.parts.map((_, i) => i);
        for (const p of e[0] < 0.004 ? [-1] : free) for (const q of e[1] > l.size[a] - 0.004 ? [-1] : free) {
          const h: Hold[] = [...holds];
          h.push({ a, hi: false, p: p < 0 ? this.end(l, a, false) : p }, { a, hi: true, p: q < 0 ? this.end(l, a, true) : q });
          better({ ...set, holds: h });
        }
      }
    };
    descend(2); reopen(); reach();
    for (let k = 0; k < 8; k++) {
      const pair = this.clash(now, set.apart);
      if (!pair) break;
      const [p, q] = pair, base = { ...set }, was = now, tries: Apart[] = [];
      for (const a of [0, 1, 2]) tries.push({ k: 'side', p, q, a }, { k: 'side', p: q, q: p, a });
      for (const [x, y] of [[p, q], [q, p]]) {
        const arr = set.pick[y].arr;
        if (arr.k === 'row' && this.parts[y].count % 2 === 0) tries.push({ k: 'between', p: x, q: y, a: arr.a });
        if (arr.k === 'ring' && this.parts[y].count > 2) tries.push({ k: 'within', p: x, q: y, a: arr.a });
        if (arr.k === 'sides') tries.push({ k: 'between', p: x, q: y, a: 0 });
      }
      let bestSet: Setup | undefined, bestPlan: typeof now | undefined;
      for (const t of tries) { const s = { ...base, apart: [...base.apart, t] }, l = this.plan(s); if (!bestPlan || l.cost < bestPlan.cost) { bestPlan = l; bestSet = s; } }
      if (bestPlan && bestPlan.cost < was.cost + 6 && bestPlan.broken.length <= was.broken.length) { Object.assign(set, bestSet!); now = bestPlan; }
      else this.leave.add(`${p},${q}`);
    }
    descend(1); reopen(); reach();
    return now;
  }

  leave = new Set<string>();
  /** Two parts with pieces in the same place, neither in the other. */
  clash(l: Layout, known: Apart[]): [number, number] | undefined {
    for (let p = 0; p < this.n; p++) for (let q = p + 1; q < this.n; q++) {
      if (this.leave.has(`${p},${q}`) || this.isInside(p, q) || this.isInside(q, p)) continue;
      if (known.some((x) => (x.p === p && x.q === q) || (x.p === q && x.q === p))) continue;
      const hit = l.pieces.some((x) => x.part === p && l.pieces.some((y) => y.part === q && [0, 1, 2].every((a) => Math.abs(x.c[a] - y.c[a]) < (x.s[a] + y.s[a]) / 2 - 0.006)));
      if (hit) return [p, q];
    }
    return undefined;
  }
  extent(l: Layout, a: number): [number, number] {
    let lo = Infinity, hi = -Infinity;
    for (const p of l.pieces) { lo = Math.min(lo, p.c[a] - p.s[a] / 2); hi = Math.max(hi, p.c[a] + p.s[a] / 2); }
    return [lo, hi];
  }
  end(l: Layout, a: number, hi: boolean): number {
    let at = 0, best = -Infinity;
    for (const p of l.pieces) { const v = hi ? p.c[a] + p.s[a] / 2 : -(p.c[a] - p.s[a] / 2); if (v > best + 1e-9) { best = v; at = p.part; } }
    return at;
  }
  goesThrough(q: number): boolean { const m = this.parts[q].move; return !!m && !(m.kind === 'slide' && m.axis === 'z'); }
  /** The side a hollow part is open to: where what is in it slides out or shows. */
  opening(r: number, inside: number[], l: Layout): number {
    const s = l.pieces.find((p) => p.part === r)!.s, bar = new Set<number>();
    for (const q of inside) {
      const m = this.parts[q].move, a = this.axis(q);
      if (m?.kind === 'spin') return a;
      if (m?.kind === 'slide' && a === 2) return 2;
      if (m) bar.add(a);
    }
    let best = 2, least = Infinity;
    for (const a of [2, 1, 0]) { const v = s[a] * (a === 2 ? 0.6 : 1); if (!bar.has(a) && v < least - 1e-9) { least = v; best = a; } }
    return best;
  }
}
const keys: number[][][] = [];
