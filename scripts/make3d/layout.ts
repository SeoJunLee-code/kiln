// Where every part goes and how big it is, from the spec's fields alone (never the words of a name
// or role). Places and sizes are linear in the unknowns once each part's pattern (a row, a ring, the
// corners) is picked, so each pick is one small linear program whose every rule may bend at a price:
// what the contract asks costs most, what only looks better costs least. Picks are tried in a fixed
// order until the ruler here (the contract's way of measuring) finds nothing wrong.
import { area, blade, bounds, box, dir, gap, hollow, rod, round, walls } from './shapes.ts';
import type { Hollow, Mesh, V3 } from './shapes.ts';
import { AXES, COLORS, DIMS, TOL } from './spec.ts';
import type { Fault, Part, Spec } from './spec.ts';

export type { Mesh, V3 } from './shapes.ts';
export interface Piece { role?: string; index: number; color: string; mesh: Mesh; lo: V3; hi: V3; mover?: number }
export interface Mover {
  kind: 'turn' | 'slide' | 'spin'; axis: 'x' | 'y' | 'z'; amount: number; sign: 1 | -1;
  pivot: V3; lo: V3; hi: V3; roles: string[];
}
export interface Plan { name: string; lo: V3; hi: V3; pieces: Piece[]; movers: Mover[] }
interface Box { lo: V3; hi: V3 }

// ---- The linear program ----

interface Lin { c: number; t: [number, number][] }
const con = (c: number): Lin => ({ c, t: [] });
function sum(...xs: [Lin, number][]): Lin {
  const m = new Map<number, number>(); let c = 0;
  for (const [l, k] of xs) { c += l.c * k; for (const [v, a] of l.t) m.set(v, (m.get(v) ?? 0) + a * k); }
  return { c, t: [...m].filter(([, a]) => a !== 0) };
}
const minus = (a: Lin, b: Lin): Lin => sum([a, 1], [b, -1]);
const plus = (a: Lin, b: Lin): Lin => sum([a, 1], [b, 1]);
const mid = (a: Lin, b: Lin): Lin => sum([a, 0.5], [b, 0.5]);
const off = (a: Lin, c: number): Lin => ({ c: a.c + c, t: a.t });
const value = (l: Lin, x: number[]): number => l.t.reduce((s, [v, a]) => s + a * x[v], l.c);

/** `e` is at least 0 (or is 0): each unit it is short costs `w`. */
interface Rule { id: number; e: Lin; eq: boolean; w: number }
const HARD = 1e5, REACH = 1e4, APART = 300;

/** Table cells gone over so far: the search stops by this and not by a clock, so that a spec is always the same bytes. */
let work = 0;
/**
 * All unknowns are at least 0. Primal simplex; every rule brings its own start: how far it is over and
 * how far short, two unknowns whose columns differ only in sign. The table keeps only the columns that
 * are not in the basis, one for each such pair (so it is rules by unknowns, not rules by rules).
 */
function simplex(rules: Rule[], vars: number[]): number[] {
  const m = rules.length, n = vars.length, N = n + 2 * m, W = n + 1, T = new Float64Array(m * W), d = new Float64Array(N), basis = new Int32Array(m), slot = new Int32Array(n);
  const col = new Map(vars.map((v, i) => [v, i])), mate = (j: number): number => j < n ? -1 : (j - n) % 2 ? j - 1 : j + 1;
  rules.forEach((r, i) => {
    const o = i * W, sign = -r.e.c >= 0 ? 1 : -1;
    for (const [v, a] of r.e.t) T[o + col.get(v)!] = a * sign;
    T[o + n] = -r.e.c * sign;
    d[n + 2 * i] = r.w; d[n + 2 * i + 1] = r.eq ? r.w : 0;
    basis[i] = n + 2 * i + (sign > 0 ? 0 : 1);
  });
  for (let j = 0; j < n; j++) slot[j] = j;
  for (let i = 0; i < m; i++) { const b = basis[i], k = d[b]; if (k) { const o = i * W; for (let j = 0; j < n; j++) d[j] -= k * T[o + j]; d[mate(b)] += k; d[b] = 0; } }
  const limit = 40 * (m + n) + 200, nz = new Int32Array(W);
  for (let it = 0; it < limit; it++) {
    // The unknown that comes in: the steepest, or late on the first that helps (which cannot go round for ever).
    let e = -1, at = -1, best = -1e-7;
    const first = it >= limit / 2;
    for (let j = 0; j < n; j++) for (let v = slot[j], twice = 0; v >= 0 && twice < 2; twice++, v = mate(v)) if (first ? d[v] < -1e-7 && (e < 0 || v < e) : d[v] < best || (d[v] === best && e >= 0 && v < e)) { best = first ? best : d[v]; e = v; at = j; }
    if (e < 0) break;
    if (slot[at] !== e) { slot[at] = e; for (let i = 0; i < m; i++) T[i * W + at] = -T[i * W + at]; }
    let l = -1, ratio = Infinity;
    for (let i = 0; i < m; i++) {
      const a = T[i * W + at];
      if (a <= 1e-9) continue;
      const q = T[i * W + n] / a;
      if (q < ratio - 1e-12 || (q < ratio + 1e-12 && l >= 0 && basis[i] < basis[l])) { ratio = q; l = i; }
    }
    if (l < 0) break;
    // The one that goes out takes its column.
    work += m * W;
    const lo = l * W, p = 1 / T[lo + at], out = basis[l], k = d[e];
    let c = 0; T[lo + at] = 1;
    for (let j = 0; j < W; j++) if (T[lo + j] !== 0) { T[lo + j] *= p; nz[c++] = j; }
    for (let i = 0; i < m; i++) {
      const o = i * W, f = T[o + at];
      if (i === l || f === 0) continue;
      T[o + at] = 0;
      for (let x = 0; x < c; x++) T[o + nz[x]] -= f * T[lo + nz[x]];
      if (T[o + n] < 0) T[o + n] = 0;
    }
    for (let j = 0; j < n; j++) if (j !== at && T[lo + j] !== 0) { const v = slot[j], w = mate(v); d[v] -= k * T[lo + j]; if (w >= 0) d[w] += k * T[lo + j]; }
    if (mate(e) >= 0) d[mate(e)] += k;
    d[out] = -k * p; if (mate(out) >= 0) d[mate(out)] += k * p;
    d[e] = 0; basis[l] = e; slot[at] = out;
  }
  const x = new Array(n).fill(0);
  for (let i = 0; i < m; i++) if (basis[i] < n) x[basis[i]] = T[i * W + n];
  return x;
}

class Model {
  vars = 0; rules: Rule[] = []; memo = new Map<string, number[]>(); solved = 0; ids = 0;
  v(): Lin { return { c: 0, t: [[this.vars++, 1]] }; }
  rule(e: Lin, eq: boolean, w: number): Rule { const r = { id: this.ids++, e, eq, w }; this.rules.push(r); return r; }
  ge(a: Lin, b: Lin, w: number): Rule { return this.rule(minus(a, b), false, w); }
  eq(a: Lin, b: Lin, w: number): Rule { return this.rule(minus(a, b), true, w); }
  /** Splits the rules into groups that share no unknown; a group already solved is not solved again. */
  solve(): { x: number[]; hard: number; cost: number } {
    const up = Array.from({ length: this.vars }, (_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (const r of this.rules) for (const [v] of r.e.t) { const a = root(r.e.t[0][0]), b = root(v); if (a < b) up[b] = a; else up[a] = b; }
    const groups = new Map<number, Rule[]>(), x = new Array(this.vars).fill(0);
    for (const r of this.rules) if (r.e.t.length) { const g = root(r.e.t[0][0]); if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(r); }
    for (const [g, rs] of groups) {
      const vars: number[] = []; for (let i = 0; i < this.vars; i++) if (root(i) === g) vars.push(i);
      const key = rs.map((r) => r.id).join(',');
      let s = this.memo.get(key);
      if (!s) { s = simplex(rs, vars); this.memo.set(key, s); this.solved++; }
      vars.forEach((v, i) => { x[v] = s![i]; });
    }
    let hard = 0, cost = 0;
    for (const r of this.rules) { const e = value(r.e, x), miss = r.eq ? Math.abs(e) : Math.max(0, -e); cost += miss * r.w; if (r.w >= HARD && miss > 1e-7) hard += miss; }
    return { x, hard, cost };
  }
  /** Tries rules on top of the others: what it costs then. The rules are taken off again. */
  peek(add: () => void): { rules: Rule[]; r: { x: number[]; hard: number; cost: number } } {
    const n = this.rules.length; add();
    const r = this.solve(), rules = this.rules.splice(n);
    return { rules, r };
  }
}

// ---- What the spec says of each part ----

interface Rel { a: number; s: number; ref: number; soft: boolean }
interface Pick { thick?: number; long?: number; kind: 'one' | 'row' | 'ring' | 'corners' | 'sides' | 'grid'; axis: number; phase: number; /** A bar pointing out from the ring's middle, not an upright box. */ bar?: boolean }
interface Info {
  p: Part; n: number; rels: Rel[]; sides: number[]; inside: number[]; corners: number[]; row: number; ring: number;
  /** Others stand over or under it, or hang on its sides. */ tray: boolean; post: boolean; size: (number | undefined)[]; thick?: number; long?: number; spin: number; root: boolean; home: number; holds: number[]; radial: boolean; picks: Pick[];
  /** The part a board rocks on; the part a gate or bridge between two posts swings from; the part whose rim it goes round on. */ rocks: number; gate: number; rim: number; /** What a `gate` is beside: it lies flat. */ deck: boolean;
}
const WORD: Record<string, [number, number]> = { above: [1, 1], below: [1, -1], right: [0, 1], left: [0, -1], front: [2, 1], back: [2, -1] };
const plane = (a: number): [number, number] => a === 0 ? [2, 1] : a === 1 ? [0, 2] : [0, 1];

function read(spec: Spec, L: number): Info[] {
  const at = (role?: string): number => spec.parts.findIndex((q) => q.role === role);
  const info: Info[] = spec.parts.map((p) => {
    const w = p.place ?? [], s = p.size ?? {}, of = (word: string): number[] => w.filter((x) => x.word === word).map((x) => at(x.of));
    return {
      p, n: p.count, rels: w.filter((x) => WORD[x.word]).map((x) => ({ a: WORD[x.word][0], s: WORD[x.word][1], ref: at(x.of), soft: false })),
      sides: of('sides'), inside: of('inside'), corners: of('corners'),
      row: AXES.indexOf(w.find((x) => x.word === 'row')?.along as never), ring: AXES.indexOf(w.find((x) => x.word === 'ring')?.about as never),
      size: DIMS.map((d) => s[d] === undefined ? undefined : s[d]! / L), thick: s.thick === undefined ? undefined : s.thick / L, long: s.long === undefined ? undefined : s.long / L,
      spin: p.move?.kind === 'spin' ? AXES.indexOf(p.move.axis) : -1, tray: false, post: false, root: false, home: -1, holds: [], radial: false, picks: [], rocks: -1, gate: -1, rim: -1, deck: false,
    };
  });
  // Read off the fields alone: a single thing alone on another, in something wider than tall, that turns a
  // little about z is a board on a pivot (upright things that turn like that stand in something tall, or by others).
  const { width: W, height: H, depth: D } = spec.size;
  info.forEach((q, i) => {
    const m = q.p.move, r = q.rels[0], alone = (x: Info): boolean => !x.rels.length && !x.sides.length && !x.inside.length && !x.corners.length;
    if (m?.kind === 'turn' && m.axis === 'z' && m.amount! <= 45 && q.n === 1 && q.rels.length === 1 && r.a === 1 && r.s > 0 && !q.sides.length && !q.inside.length && q.size[1] === undefined && W !== undefined && (H === undefined || W >= 1.5 * H)
      && info[r.ref].n === 1 && !info[r.ref].p.move && info.every((o, j) => j === i || !o.rels.some((x) => x.ref === r.ref && x.a === 1 && x.s > 0) && !(o.p.move && o.rels.some((x) => x.ref === i)))) q.rocks = r.ref;
    // Posts beside a deep deck that turns about x stand up, at the end it turns from.
    const s = q.sides[0], k = info[s];
    if (k && q.n === 2 && !q.p.move && q.size[1] === undefined && k.n === 1 && k.p.move?.kind === 'turn' && k.p.move.axis === 'x' && alone(k) && D !== undefined && H !== undefined && D >= H) { q.gate = s; k.deck = true; }
    // What goes round with one round thing, and says how long it is, is out at its rim.
    const w = at(q.p.with), o = info[w];
    if (o && q.ring >= 0 && !q.p.move && o.n === 1 && o.spin === q.ring && q.long !== undefined) q.rim = w;
  });
  // The part the others hang from: the one most pointed at among those with no place of their own.
  const seen = info.map((_, i) => info.reduce((k, q) => k + [...q.rels.map((r) => r.ref), ...q.sides, ...q.inside, ...q.corners].filter((r) => r === i).length + (at(q.p.with) === i ? 0.5 : 0), 0));
  const free = info.map((q, i) => i).filter((i) => !info[i].rels.length && !info[i].sides.length && !info[i].inside.length && !info[i].corners.length);
  const root = free.length ? free.reduce((a, b) => seen[b] > seen[a] ? b : a) : -1;
  info[root >= 0 ? root : seen.indexOf(Math.max(...seen))].root = true;
  info.forEach((q) => {
    for (const x of [...q.rels.filter((x) => x.a === 1).map((x) => x.ref), ...q.corners]) if (q.n > 1) info[x].tray = true;
    for (const x of [...q.rels.filter((x) => x.a !== 1).map((x) => x.ref), ...q.sides]) if (at(q.p.with) !== x) info[x].post = true;
  });
  info.forEach((q, i) => {
    q.inside.forEach((r) => info[r].holds.push(i));
    if (q.inside.length) q.home = q.inside[0];
    const inPlane = q.ring >= 0 && plane(q.ring).some((a) => q.size[a] !== undefined);
    // Upright things in a ring stand; what goes round with the ring's own axis points out from it.
    const round = q.spin === 1 || (!q.p.move && !q.rels.length && info.some((o, j) => o.spin === 1 && (at(q.p.with) === j || at(o.p.with) === i)));
    q.radial = q.ring >= 0 && q.n >= 2 && !inPlane && !q.corners.length && (q.ring !== 1 || round);
    if (q.corners.length && !q.rels.length && !q.inside.length) q.rels.push({ a: 1, s: -1, ref: q.corners[0], soft: true });
    if (i === root || !free.includes(i) || root < 0) return;
    const w = at(q.p.with), turn = q.ring >= 0 ? q.ring : q.spin, ref = w >= 0 ? w : root;
    q.rels.push(turn === 2 ? { a: 2, s: 1, ref, soft: true } : turn === 0 ? { a: 0, s: 1, ref, soft: true } : w >= 0 && !(turn === 1 && q.radial) ? { a: 2, s: 1, ref, soft: true } : { a: 1, s: q.n >= 3 && q.ring === 1 && !q.radial ? -1 : 1, ref, soft: true });
  });
  return info;
}

/** The ways to lay a part out, best first. */
function picks(q: Info, T: number[], fixed: (number | undefined)[]): Pick[] {
  const { n } = q, dirs = q.rels.map((r) => r.a), pats: Pick[] = [];
  const row = (axis: number): Pick => ({ kind: 'row', axis, phase: 0 });
  if (n === 1) pats.push({ kind: 'one', axis: 0, phase: 0 });
  else if (q.ring >= 0) {
    const u = plane(q.ring)[0];
    let ph = q.corners.length ? [45, 45 + 180 / n] : [90, 0, 90 + 180 / n, 180 / n, 45];
    if (q.row >= 0 && q.row !== q.ring) ph = q.row === u ? [0, 90] : [90, 0];
    if (q.ring === 1 && n === 4 && !q.radial && !q.corners.length) ph = [45, 0, 90];
    const even = (f: number): number => { const x = Array.from({ length: n }, (_, i) => dir(f + i * 360 / n)[u === 0 ? 0 : 1]); return Math.abs(x.filter((c) => c > 0.01).length - n / 2) + x.filter((c) => Math.abs(c) <= 0.01).length; };
    if (q.sides.length && q.ring !== 0) ph = ph.concat([30, 60, 15]).map((f, i) => ({ f, i, k: even(f) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.f);
    for (const phase of [...new Set(ph)]) pats.push({ kind: 'ring', axis: q.ring, phase, bar: q.radial });
    if (q.radial) pats.push(...pats.map((p) => ({ ...p, bar: false })));
  } else if (q.row >= 0) pats.push(row(q.row));
  else if (q.corners.length && n >= 4) pats.push({ kind: 'corners', axis: 1, phase: 0 });
  else if (q.sides.length) { for (const a of n > 2 && T[2] < 0.12 ? [1, 2] : [2, 1]) pats.push({ kind: 'sides', axis: a, phase: 0 }); if (n === 2) pats.length = 1; } else {
    const first = q.spin >= 0 ? q.spin : dirs.includes(1) ? 0 : dirs.includes(0) ? 2 : dirs.includes(2) ? 0 : 0;
    const order = [first, ...[0, 2, 1].filter((a) => a !== first)];
    if (n === 4 && q.spin < 0 && (!dirs.length || dirs.includes(1))) pats.push({ kind: 'grid', axis: 1, phase: 0 });
    else if (n >= 4 && q.spin !== 1 && q.spin >= 0) pats.push({ kind: 'grid', axis: 1, phase: 0 });
    if (n > 6) pats.push({ kind: 'grid', axis: dirs[0] ?? 1, phase: 0 });
    for (const a of order) pats.push(row(a));
    pats.push({ kind: 'grid', axis: dirs[0] ?? 1, phase: 0 });
  }
  // Which side is the thinnest, and which the longest.
  const plate = q.p.move && q.p.move.kind !== 'spin' ? AXES.indexOf(q.p.move.axis) : -1, hung = plate >= 0 && !q.corners.length && q.ring < 0;
  const leg = n > 1 && !hung && (q.corners.length > 0 || (q.ring === 1 && !q.radial) || q.rels.some((r) => r.a === 1 && r.s < 0));
  const small = [0, 1, 2].sort((a, b) => T[a] - T[b] || a - b);
  const sorted = (score: (a: number) => number): number[] => small.map((a, i) => ({ a, k: score(a) + i * 0.01 })).sort((x, y) => x.k - y.k).map((x) => x.a);
  const free = [0, 1, 2].filter((a) => q.size[a] === undefined), close = (x: number): boolean => q.size.some((s) => s !== undefined && Math.abs(s - x) <= x * 0.03);
  const out: Pick[] = [];
  for (const p of pats) {
    const bar = p.bar;
  let thin: (number | undefined)[] = [undefined], far: (number | undefined)[] = [undefined];
  if (q.thick !== undefined) {
    thin = bar ? [q.ring] : sorted((a) => (q.tray && n === 1 && a === 1 ? -4 : 0) + (q.post && !q.tray && n === 1 && a === 1 ? (q.deck ? -20 : 6) : 0) + (q.spin === a ? -9 : 0) + (plate === a && n > 1 ? 3 : 0) + (q.row === a && plate < 0 && (q.inside.length || !leg) ? -5 : 0) + (leg ? (a === 1 ? 5 : -1) : 0) + (dirs.includes(a) && !(hung && n > 1 && a === 1) ? -3 : 0) + (q.sides.length && a === 0 ? -3 : 0)).filter((a) => free.includes(a));
    if (close(q.thick) || !thin.length) thin.unshift(undefined);
  }
  if (q.long !== undefined) {
    far = bar ? [undefined] : sorted((a) => (q.spin === a ? 9 : 0) + (q.row === a ? 4 : 0) + (leg ? (a === 1 ? -5 : 1) : 0) + (dirs.includes(a) ? 2 : 0) + (q.sides.length && a === 0 ? 2 : 0) - T[a]).filter((a) => free.includes(a) && (fixed[a] === undefined || q.long! * (1 - TOL) <= fixed[a]! * (1 + TOL)));
    if (close(q.long) || !far.length) far.unshift(undefined);
  }
  for (const l of far) for (const t of thin) if (t === undefined || t !== l || q.thick === q.long) out.push({ ...p, thick: t, long: l });
  }
  return out.length ? out : pats;
}

// ---- One pick: the rules, and the boxes that keep them ----

interface Solved { boxes: Box[][]; hard: number; cost: number; solves: number }

function solve(q: Info[], pick: Pick[], fixed: (number | undefined)[], T0: number[], loose: boolean, grow: string[] = []): Solved {
  const M = new Model(), give = loose ? 0.8 * TOL : 0, wall = Math.min(0.035, ...T0.map((t) => t * 0.12));
  const T = T0.map((t, a) => {
    if (fixed[a] === undefined || !loose) return con(t);
    const v = M.v(); M.ge(v, con(t * (1 - give)), HARD); M.ge(con(t * (1 + give)), v, HARD); M.eq(v, con(t), 50); return v;
  });
  // Every place is measured from 2 before the object's near side, so an unknown never has to be negative.
  const zero = -2;
  const C: Lin[][][] = [], S: Lin[][][] = [], spread: { m: Lin[]; g?: Lin; r?: Lin; e?: Lin; e2?: Lin; f?: Lin; len?: Lin[]; wid?: Lin }[] = [];
  q.forEach((p, k) => {
    const P = pick[k], n = p.n, m = [0, 1, 2].map(() => off(M.v(), zero)), o: Lin[][] = Array.from({ length: n }, () => [con(0), con(0), con(0)]);
    const x: (typeof spread)[0] = { m }, add = (i: number, a: number, l: Lin, c: number): void => { o[i][a] = sum([o[i][a], 1], [l, c]); };
    const alt = (i: number): number => i % 2 ? 1 : -1;
    if (P.kind === 'row' || (P.kind === 'ring' && p.row === P.axis)) { x.g = M.v(); M.ge(x.g, con(0.03), HARD); for (let i = 0; i < n; i++) add(i, P.axis, x.g, i - (n - 1) / 2); }
    if (P.kind === 'ring') {
      const [u, v] = plane(P.axis); x.r = M.v(); M.ge(x.r, con(0.02), HARD);
      for (let i = 0; i < n; i++) { const [c, s] = dir(P.phase + i * 360 / n); add(i, u, x.r, c); add(i, v, x.r, s); }
      if (p.row === P.axis) M.ge(con(0.04), x.r, HARD);
      if (p.sides.length && P.axis === 0 && p.row !== 0) { x.e = M.v(); for (let i = 0; i < n; i++) add(i, 0, x.e, alt(i)); }
    } else if (P.kind === 'row') {
      const tight = (): Lin => { const e = M.v(); M.ge(con(0.045), e, HARD); return e; };
      if ((p.sides.length || p.corners.length) && P.axis !== 0) { x.e = tight(); for (let i = 0; i < n; i++) add(i, 0, x.e, alt(i)); }
      if (p.corners.length && P.axis !== 2) { x.e2 = tight(); for (let i = 0; i < n; i++) add(i, 2, x.e2, P.axis === 1 ? (i >> 1) % 2 ? 1 : -1 : alt(i)); }
    } else if (P.kind === 'corners' || (P.kind === 'grid' && P.axis === 1)) {
      x.e = M.v(); x.e2 = M.v();
      if (P.kind === 'corners' || n === 4) {
        const levels = Math.ceil(n / 4); if (levels > 1) x.g = M.v();
        for (let i = 0; i < n; i++) { add(i, 0, x.e, alt(i)); add(i, 2, x.e2, (i >> 1) % 2 ? 1 : -1); if (x.g) add(i, 1, x.g, (i >> 2) - (levels - 1) / 2); }
      } else { const w = Math.ceil(Math.sqrt(n)), h = Math.ceil(n / w); for (let i = 0; i < n; i++) { add(i, 0, x.e, 2 * (i % w) - (w - 1)); add(i, 2, x.e2, 2 * Math.floor(i / w) - (h - 1)); } }
    } else if (P.kind === 'grid') {
      const [u, v] = plane(P.axis), w = Math.ceil(Math.sqrt(n)), h = Math.ceil(n / w); x.e = M.v(); x.e2 = M.v();
      for (let i = 0; i < n; i++) { add(i, u, x.e, 2 * (i % w) - (w - 1)); add(i, v, x.e2, 2 * Math.floor(i / w) - (h - 1)); }
    } else if (P.kind === 'sides') {
      x.e = M.v(); if (n > 2) x.g = M.v();
      for (let i = 0; i < n; i++) { const side = i % 2, count = side ? n >> 1 : n + 1 >> 1; add(i, 0, x.e, side ? 1 : -1); if (x.g) add(i, P.axis, x.g, (i >> 1) - (count - 1) / 2); }
    }
    const s: Lin[] = [], S1: Lin[][] = [];
    if (pick[k].bar) {
      const [u, v] = plane(P.axis), one = p.long === undefined ? M.v() : undefined, wid = M.v(), t = M.v();
      x.wid = wid; x.len = []; s[P.axis] = t;
      for (let i = 0; i < n; i++) {
        const [c, d] = dir(P.phase + i * 360 / n).map(Math.abs), len = one ?? M.v(), b: Lin[] = [];
        b[P.axis] = t; b[u] = sum([len, c], [wid, d]); b[v] = sum([len, d], [wid, c]);
        if (!one) M.eq(c >= d ? b[u] : b[v], con(p.long!), HARD);
        if (p.thick !== undefined) { M.ge(b[u], con(p.thick), HARD); M.ge(b[v], con(p.thick), HARD); }
        if (!one) M.ge(con(p.long!), c >= d ? b[v] : b[u], HARD);
        x.len.push(len); S1.push(b);
      }
      M.ge(wid, con(0.02), HARD); if (one) M.ge(one, con(0.04), HARD);
    } else { for (let a = 0; a < 3; a++) s[a] = M.v(); for (let i = 0; i < n; i++) S1.push(s); }
    for (let a = 0; a < 3; a++) {
      const v = s[a]; if (!v) continue;
      const exact = p.size[a] ?? (P.thick === a ? p.thick : P.long === a ? p.long : undefined);
      M.ge(v, con(0.004), HARD);
      if (exact === undefined) { if (grow.includes(p.p.role)) M.ge(v, con(0.13), 2000); M.ge(v, con(0.04), 100); if (p.thick !== undefined) M.ge(v, con(p.thick * (1 - give)), HARD); if (p.long !== undefined) M.ge(con(p.long * (1 + give)), v, HARD); } else if (loose) { M.ge(v, con(exact * (1 - give)), HARD); M.ge(con(exact * (1 + give)), v, HARD); M.eq(v, con(exact), 50); } else M.eq(v, con(exact), HARD);
    }
    spread.push(x); S.push(S1); C.push(o.map((d) => d.map((l, a) => plus(m[a], l))));
  });
  // The piece of a part that reaches lowest (or highest) on an axis: found with every unknown at 1.
  const ones = new Array(M.vars).fill(1), L = (k: number, i: number, a: number): Lin => sum([C[k][i][a], 1], [S[k][i][a], -0.5]), H = (k: number, i: number, a: number): Lin => sum([C[k][i][a], 1], [S[k][i][a], 0.5]);
  const all = (k: number): number[] => Array.from({ length: q[k].n }, (_, i) => i);
  const ext = (k: number, a: number, hi: boolean): number => all(k).reduce((b, i) => (hi ? value(H(k, i, a), ones) > value(H(k, b, a), ones) + 1e-9 : value(L(k, i, a), ones) < value(L(k, b, a), ones) - 1e-9) ? i : b, 0);
  const lo = q.map((_, k) => [0, 1, 2].map((a) => L(k, ext(k, a, false), a))), hi = q.map((_, k) => [0, 1, 2].map((a) => H(k, ext(k, a, true), a)));
  const span = (k: number, a: number): Lin => minus(hi[k][a], lo[k][a]), centre = (k: number, a: number): Lin => mid(lo[k][a], hi[k][a]);
  // The middle of a ring is where it goes round, not the middle of its box.
  const core = (k: number, a: number): Lin => pick[k].kind === 'ring' && q[k].row < 0 && pick[k].axis !== a ? spread[k].m[a] : centre(k, a);
  const near = (k: number, a: number, s: number): Lin => s > 0 ? lo[k][a] : hi[k][a], farOf = (k: number, a: number, s: number): Lin => s > 0 ? hi[k][a] : lo[k][a];
  const signed = (a: Lin, b: Lin, s: number): Lin => s > 0 ? minus(a, b) : minus(b, a);
  const want = (a: Lin, b: Lin, w: number): void => { M.eq(a, b, w); };
  const crowd = (k: number, r: Rel): number => q.filter((x, j) => j !== k && x.rels.some((y) => y.a === r.a && y.s === r.s && y.ref === r.ref)).length;

  q.forEach((p, k) => {
    const P = pick[k], n = p.n, x = spread[k];
    for (let a = 0; a < 3; a++) {
      const w = fixed[a] === undefined ? 60 : HARD;
      for (const i of pick[k].bar ? all(k) : [ext(k, a, false)]) M.ge(L(k, i, a), con(0), w);
      for (const i of pick[k].bar ? all(k) : [ext(k, a, true)]) M.ge(T[a], H(k, i, a), w);
    }
    // The contract's words.
    for (const r of p.rels) {
      const ref = farOf(r.ref, r.a, r.s), first = near(k, r.a, r.s);
      if (!r.soft) for (const i of all(k)) { const e = signed(C[k][i][r.a], ref, r.s); M.ge(e, con(-give), HARD); M.ge(e, con(0.015), 200); }
      want(signed(first, ref, r.s), con(-0.003), 30);
      // What goes round needs its whole circle clear.
      if (p.spin >= 0 && P.kind === 'ring' && P.axis === p.spin && r.a !== p.spin && p.row < 0) for (const i of all(k)) M.ge(signed(core(k, r.a), ref, r.s), sum([x.r!, 1], [x.len?.[i] ?? S[k][i][r.a], 0.5]), 60);
    }
    for (const r of p.sides) for (const i of all(k)) {
      const s = P.kind === 'one' ? 1 : value(C[k][i][0], ones) > value(centre(k, 0), ones) ? 1 : -1, e = signed(C[k][i][0], farOf(r, 0, s), s);
      M.ge(e, con(-give), HARD); M.ge(e, con(0.015), 200); if (i < 2) want(signed(s > 0 ? L(k, i, 0) : H(k, i, 0), farOf(r, 0, s), s), con(-0.003), 30);
    }
    for (const r of p.inside) for (let a = 0; a < 3; a++) {
      for (const i of pick[k].bar ? all(k) : [ext(k, a, false)]) { M.ge(L(k, i, a), off(lo[r][a], -give), HARD); M.ge(L(k, i, a), off(lo[r][a], 0.005), 200); }
      for (const i of pick[k].bar ? all(k) : [ext(k, a, true)]) { M.ge(off(hi[r][a], give), H(k, i, a), HARD); M.ge(off(hi[r][a], -0.005), H(k, i, a), 200); }
    }
    for (const r of p.corners) for (const i of all(k)) for (const a of [0, 2]) {
      const s = value(C[k][i][a], ones) > value(centre(k, a), ones) ? 1 : -1, e = sum([signed(C[k][i][a], centre(r, a), s), 1], [span(r, a), -0.25]);
      M.ge(e, con(-give), HARD); M.ge(e, con(0.02), 200);
      want(sum([signed(s > 0 ? hi[k][a] : lo[k][a], centre(r, a), s), 1], [span(r, a), -0.5]), con(0), 5);
    }
    // What only looks better. The part it hangs from says how wide and how tall.
    const home = p.home, main = p.root ? -1 : p.rels[0]?.ref ?? p.sides[0] ?? p.corners[0] ?? -1, dirs = new Set(p.rels.map((r) => r.a)); if (p.sides.length) dirs.add(0);
    const step = (a: number): Lin | undefined => {
      if (P.kind === 'row' || (P.kind === 'ring' && p.row === a)) return a === P.axis ? x.g : undefined;
      if (P.kind === 'corners' || P.kind === 'grid') { const [u, v] = P.axis === 1 ? [0, 2] : plane(P.axis); return a === u ? sum([x.e!, 2]) : a === v ? sum([x.e2!, 2]) : x.g; }
      if (P.kind === 'sides' && a === P.axis) return x.g;
      return undefined;
    };
    const known = (a: number): boolean => !S[k].length || p.size[a] !== undefined || P.thick === a || P.long === a;
    const floorIn = (r: number, a: number): Lin => sum([span(r, a), 1], [con(2 * wall - 0.004), -1]);
    const busy = p.rels.reduce((m, r) => Math.max(m, crowd(k, r)), 0), swing = p.p.move && p.p.move.kind === 'turn' && p.p.move.axis !== 'y';
    const goes = p.p.move !== undefined && p.p.move.kind !== 'spin', leg = n > 1 && !(goes && !p.corners.length && p.ring < 0) && (p.corners.length > 0 || (p.ring === 1 && !pick[k].bar) || p.rels.some((r) => r.a === 1 && r.s < 0));
    // As many in the same row as what they sit on: one to each.
    const twin = P.kind === 'row' ? q.findIndex((o, j) => j !== k && o.n === n && pick[j].kind === 'row' && pick[j].axis === P.axis && (p.p.with === o.p.role || p.rels.some((r) => r.ref === j))) : -1;
    if (twin >= 0) { want(x.g!, spread[twin].g!, 6); want(centre(k, P.axis), centre(twin, P.axis), 5); }
    const tied = !p.p.move && n === 1 ? q.find((o) => o.spin >= 0 && (p.p.with === o.p.role || o.p.with === p.p.role))?.spin ?? -1 : -1;
    if (tied >= 0 && !p.rels.some((r) => r.a !== tied) && plane(tied).every((a) => p.size[a] === undefined)) want(S[k][0][plane(tied)[0]], S[k][0][plane(tied)[1]], 4);
    const base = Math.min(T0[0], T0[2]), hinge = p.p.move?.kind === 'turn' ? plane(AXES.indexOf(p.p.move.axis)) : undefined, flat = hinge ? T0[hinge[0]] < T0[hinge[1]] ? hinge[0] : hinge[1] : -1;
    if (pick[k].bar) {
      const [u, v] = plane(P.axis);
      for (const l of x.len!) { M.ge(sum([x.r!, 1], [l, -0.5]), con(0.015), 200); if (p.rim >= 0) want(sum([x.r!, 1], [l, 0.5]), sum([span(p.rim, u), 0.5]), 6); else want(sum([x.r!, 1], [l, -0.5]), con(0.05), 6); }
      if (p.rim < 0) want(sum([x.r!, 2]), con(0.6 * Math.min(T0[u], T0[v])), 3); want(x.wid!, sum([x.r!, n > 6 ? 0.25 : 0.45]), 2); M.ge(sum([x.r!, Math.min(1.6, 5.2 / n)]), x.wid!, 60);
      want(S[k][0][P.axis], con(Math.min(0.05, T0[P.axis] * 0.3)), 2);
    } else for (let a = 0; a < 3; a++) {
      const s = S[k][0][a], g = step(a);
      if (g && n > 1) M.ge(g, sum([s, 1.02], [con(0.004), 1]), APART);
      if (p.spin >= 0 && p.ring < 0 && a === plane(p.spin)[0]) want(s, S[k][0][plane(p.spin)[1]], 25);
      if (known(a)) continue;
      // Small and low, when something beside it on the same thing swings over it.
      const under = !p.p.move && n > 1 && P.kind === 'row' && p.rels.some((r) => r.a === 1 && r.s > 0 && q.some((o) => o.p.move?.kind === 'turn' && o.p.move.axis !== 'y' && o.rels.some((y) => y.a === 1 && y.s > 0 && y.ref === r.ref)));
      if (under) { want(s, a === 1 ? con(T0[1] * 0.07) : g ? sum([g, 0.25]) : con(0.1 * base), 2); continue; }
      M.ge(s, con(T0[a] * 0.1), 0.3);
      // The floor a ring stands on reaches under all of it.
      const on = a !== 1 && n === 1 && home < 0 ? q.findIndex((o, j) => o.ring === 1 && o.row < 0 && pick[j].kind === 'ring' && o.rels.some((x) => x.a === 1 && x.s > 0 && x.ref === k && !x.soft) && plane(1).every((b) => p.size[b] === undefined)) : -1;
      if (on >= 0 && pick[on].bar) { want(s, sum([spread[on].r!, 2.1], [spread[on].len![0], 1]), 3); continue; }
      if (p.gate >= 0 && a > 0) { want(s, con(a === 1 ? 0.85 * T0[1] : 0.3 * T0[1]), 4); continue; }
      if (a === 0 && p.rocks >= 0) { want(s, T[0], 3); continue; }
      if (a === 0 && q.some((o) => o.rocks === k)) { want(s, con(0.15 * T0[0]), 3); continue; }
      if (p.spin >= 0 && p.ring < 0) {
        const [u, v] = plane(p.spin);
        if (a === p.spin) want(s, sum([S[k][0][u], home >= 0 ? 0.8 : 0.3]), 2);
        else if (n === 1 && main >= 0 && dirs.has(p.spin)) { if (T0[a] <= T0[u + v - a]) want(s, sum([span(main, a), 0.9]), 2); } else { want(s, con((main < 0 && home < 0 ? 0.8 : home >= 0 ? 0.7 : 0.45) * Math.min(T0[u], T0[v])), 2); }
      } else if (home >= 0) {
        if (g) want(s, sum([g, 0.85]), 4); else if (n > 1 && P.kind === 'ring') want(s, sum([span(home, a), 0.2]), 2); else if (a === flat) want(s, con(Math.min(0.06, T0[a] * 0.4)), 2); else want(s, floorIn(home, a), q[home].holds.length > 1 && n === 1 && a === 0 ? 0.5 : 2);
      } else if (dirs.has(a)) want(s, con(T0[a] * (a === 1 ? (busy && n === 1 && swing ? 0.7 : leg ? 0.6 : p.rels.some((r) => r.a === 1 && r.s < 0) ? ((swing && n === 1) || (goes && n > 1) ? 0.75 : 0.5) : p.post ? 0.8 : 0.2) : a === 0 ? 0.12 : 0.15)), 2);
      else if (g) want(s, P.kind === 'corners' || P.kind === 'grid' ? con(0.14 * (a === 1 ? T0[1] : base)) : sum([g, leg ? 0.3 : goes ? 0.97 : 0.6]), 2);
      else if (P.kind === 'ring' && a !== P.axis) want(s, con(0.14 * base), 2);
      else if (main >= 0) want(s, sum([span(main, a), p.p.with !== undefined && !p.p.move ? 0.25 : busy && n === 1 && !(a === 1) ? 0.25 : p.sides.length || p.rels[0]?.a === 1 ? (n > 1 && !p.sides.length ? 0.85 : 1) : goes ? 0.7 : 0.4]), 2);
      else if (q.some((o, j) => pick[j].bar && plane(pick[j].axis).includes(a) && o.rels.some((r) => r.ref === k && r.a === pick[j].axis))) want(s, con(T0[a] * (a === 1 ? 0.75 : 0.35)), 2);
      else if (a !== 1 && a !== flat && p.size[2 - a] !== undefined && !p.holds.length) want(s, con(Math.min(T0[a], p.size[2 - a]! * 1.2)), 2);
      else want(s, a === flat ? con(0.08) : T[a], a === flat ? 2 : 1);
      if (p.thick !== undefined && leg && a !== 1) want(s, con(p.thick), 4);
    }
    if (!pick[k].bar && P.kind === 'ring' && p.row !== P.axis) { for (const a of plane(P.axis)) if (n > 1) M.ge(sum([x.r!, 2 * dir(180 / n)[1]]), sum([S[k][0][a], 1.1]), APART); }
    if (!pick[k].bar && P.kind === 'ring' && p.row !== P.axis) { const [u, v] = plane(P.axis); want(sum([x.r!, 2], [S[k][0][u], 1]), con(Math.min(T0[u], T0[v])), 1); }
    for (let a = 0; a < 3; a++) {
      const g = step(a), host = home >= 0 ? home : main;
      if (g && n > 1 && !p.corners.length && !(twin >= 0 && a === P.axis) && !(a === 0 && p.gate >= 0)) {
        const room = home >= 0 ? floorIn(home, a) : host >= 0 ? span(host, a) : T[a];
        if (home >= 0 && known(a) && P.kind === 'row') want(sum([g, n]), room, 3); else want(span(k, a), room, 1.5);
      }
      if (home >= 0) {
        if (n === 1 && !dirs.has(a) && a === 1) want(lo[k][1], off(lo[home][1], wall - 0.002), 6); else if (!dirs.has(a)) want(centre(k, a), centre(home, a), 5);
        M.ge(lo[k][a], off(lo[home][a], wall - 0.004), 20); M.ge(off(hi[home][a], 0.004 - wall), hi[k][a], 20);
      } else if (p.gate >= 0 && a > 0) want(lo[k][a], a === 1 ? con(0) : lo[p.gate][a], 5);
      else if (!dirs.has(a) && host >= 0) {
        if (!p.root) want(core(k, a), core(host, a), a === 1 && p.sides.length ? 1 : a === 1 && q.some((o) => o.rels.some((x) => x.ref === k && x.a === 1 && !x.soft)) ? 0.4 : p.rim === host ? 40 : 5);
        if (p.rels.length) { const c = centre(k, a); M.ge(c, off(lo[host][a], 0.02), 25); M.ge(off(hi[host][a], -0.02), c, 25); }
        if (a === 1) want(lo[k][1], lo[host][1], 0.5);
      } else if (host < 0) { if (a === 1) want(lo[k][1], con(0), q.some((o) => o.rels.some((x) => x.ref === k && x.a === 1 && x.s > 0)) ? 4 : 0.5); else want(core(k, a), sum([T[a], 0.5]), q.some((o) => o.rels.some((x) => x.a === a)) ? 3 : 30); }
    }
  });

  // The whole box is met: on each side the part that can reach it most cheaply does.
  let now = M.solve();
  const held = new Set<string>(), reach = (): void => {
    for (let a = 0; a < 3; a++) if (fixed[a] !== undefined) {
      const was = now, rules = M.rules.length, fresh = !held.has(`${a}false`) && !held.has(`${a}true`);
      const to = (k: number, top: boolean): void => { M.eq(top ? hi[k][a] : lo[k][a], top ? T[a] : con(0), REACH); };
      const cheapest = (add: (k: number) => void, limit: number, single = false): ReturnType<Model['peek']> | undefined => {
        let best: ReturnType<Model['peek']> | undefined;
        for (let k = 0; k < q.length; k++) { if (single && q[k].n > 1) continue; const t = M.peek(() => { add(k); }); if (t.r.hard <= now.hard + 1e-7 && t.r.cost < (best?.r.cost ?? limit)) best = t; }
        return best;
      };
      for (const top of [false, true]) {
        const short = (k: number): number => Math.abs(top ? value(minus(T[a], hi[k][a]), now.x) : value(lo[k][a], now.x));
        if (held.has(`${a}${top}`) && q.some((_, k) => short(k) < 1e-6)) continue;
        held.add(`${a}${top}`);
        const best = cheapest((k) => { to(k, top); }, now.cost + 2500);
        if (best) { M.rules.push(...best.rules); now = best.r; }
      }
      // One part from end to end may cost less than the cheapest for one side and then the cheapest for the other.
      if (!fresh || M.rules.length < rules + 2) continue;
      const two = { now, rules: M.rules.splice(rules) }; now = was;
      const one = cheapest((k) => { to(k, false); to(k, true); }, two.now.cost, true);
      if (one) { M.rules.push(...one.rules); now = one.r; } else { M.rules.push(...two.rules); now = two.now; }
    }
  };
  reach();
  // Parts that are not one inside the other keep out of each other, by the cheapest way out.
  const at = (k: number, i: number): Box => ({ lo: [0, 1, 2].map((a) => value(L(k, i, a), now.x)) as V3, hi: [0, 1, 2].map((a) => value(H(k, i, a), now.x)) as V3 });
  const apart = new Set<string>();
  const clash = (j: number, k: number): boolean => all(j).some((i) => all(k).some((l) => { const A = at(j, i), B = at(k, l); return [0, 1, 2].every((a) => A.hi[a] - B.lo[a] > 0.006 && B.hi[a] - A.lo[a] > 0.006); }));
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (let j = 0; j < q.length; j++) for (let k = j + 1; k < q.length; k++) {
      if (q[j].inside.includes(k) || q[k].inside.includes(j) || !clash(j, k)) continue;
      let best: ReturnType<Model['peek']> | undefined, tag = '';
      const ways: [string, () => void][] = [];
      // A ring goes round a post that stands in it.
      for (const [m, o] of [[j, k], [k, j]]) if (pick[m].kind === 'ring' && q[m].n > 2 && q[m].row < 0 && q[o].n === 1) ways.push([`o${m}`, () => {
        for (const a of plane(pick[m].axis)) {
          M.eq(core(m, a), centre(o, a), APART);
          for (const i of all(m)) M.ge(sum([spread[m].r!, 1], [spread[m].len?.[i] ?? S[m][i][a], -0.5]), sum([span(o, a), 0.55]), APART);
        }
      }]);
      for (const a of [0, 2, 1]) {
        ways.push([`${a}<`, () => { M.ge(lo[k][a], off(hi[j][a], -0.003), APART); }], [`${a}>`, () => { M.ge(lo[j][a], off(hi[k][a], -0.003), APART); }]);
        for (const [m, o] of [[j, k], [k, j]]) if (q[m].n > 1 && value(minus(C[m][ext(m, a, true)][a], C[m][ext(m, a, false)][a]), now.x) > 0.01) ways.push([`${a}${m}`, () => {
          const c = value(centre(m, a), now.x);
          for (const i of all(m)) if (value(C[m][i][a], now.x) >= c) M.ge(L(m, i, a), off(hi[o][a], -0.003), APART); else M.ge(lo[o][a], off(H(m, i, a), -0.003), APART);
        }]);
      }
      for (const [t, w] of ways) { if (apart.has(`${j},${k},${t}`)) continue; const r = M.peek(w); if (r.r.hard <= now.hard + 1e-7 && r.r.cost < (best?.r.cost ?? now.cost + 25)) { best = r; tag = t; } }
      if (best) { apart.add(`${j},${k},${tag}`); M.rules.push(...best.rules); now = best.r; moved = true; }
    }
    if (!moved) break;
    reach();
  }
  return { boxes: q.map((_, k) => all(k).map((i) => at(k, i))), hard: now.hard, cost: now.cost, solves: M.solved };
}

// ---- The contract's ruler ----

/** What the contract would find wrong with these pieces, in its own way of measuring. */
export function measure(spec: Spec, pieces: Piece[], tol = TOL, least = 0.0005): string[] {
  const out: string[] = [], join = (bs: Box[]): Box => ({ lo: [0, 1, 2].map((a) => Math.min(...bs.map((b) => b.lo[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...bs.map((b) => b.hi[a]))) as V3 });
  const whole = join(pieces), ext = (b: Box): number[] => [0, 1, 2].map((a) => b.hi[a] - b.lo[a]), W = ext(whole), long = Math.max(...W), e = tol * long;
  const total = pieces.reduce((s, p) => s + area(p.mesh), 0), off = (v: number, w: number): boolean => Math.abs(v - w) > tol * w + 1e-9;
  DIMS.forEach((d, a) => { if (spec.size[d] !== undefined && off(W[a], spec.size[d]!)) out.push(`size.${d} ${W[a]} != ${spec.size[d]}`); });
  const boxes = new Map<string, Box[]>();
  for (const p of spec.parts) {
    const own = pieces.filter((x) => x.role === p.role);
    boxes.set(p.role, p.count === 1 ? [join(own)] : own);
    if (p.count > 1 && own.length !== p.count) out.push(`${p.role} count ${own.length}`);
    for (const x of own) if (area(x.mesh) < least * total) out.push(`${p.role} too small to count`);
  }
  for (const p of spec.parts) {
    const b = boxes.get(p.role)!, n = p.count, c = b.map((x) => x.lo.map((l, a) => (l + x.hi[a]) / 2)), say = (w: string): void => { out.push(`${p.role} ${w}`); };
    for (const x of b) {
      const s = ext(x);
      DIMS.forEach((d, a) => { if (p.size?.[d] !== undefined && off(s[a], p.size[d]!)) say(`${d} ${s[a]} != ${p.size[d]}`); });
      if (p.size?.thick !== undefined && off(Math.min(...s), p.size.thick)) say(`thick ${Math.min(...s)}`);
      if (p.size?.long !== undefined && off(Math.max(...s), p.size.long)) say(`long ${Math.max(...s)}`);
    }
    for (const w of p.place ?? []) {
      const r = w.of === undefined ? whole : join(boxes.get(w.of)!), R = ext(r);
      if (WORD[w.word]) { const [a, s] = WORD[w.word]; if (c.some((x) => (s > 0 ? x[a] - r.hi[a] : r.lo[a] - x[a]) <= -e)) say(w.word); } else if (w.word === 'sides') {
        const left = c.filter((x) => x[0] < r.lo[0] + e && x[0] < (r.lo[0] + r.hi[0]) / 2).length, right = c.filter((x) => x[0] > r.hi[0] - e && x[0] > (r.lo[0] + r.hi[0]) / 2).length;
        if (left + right !== n || Math.abs(left - right) > n % 2) say('sides');
      } else if (w.word === 'inside') { if (b.some((x) => [0, 1, 2].some((a) => x.lo[a] < r.lo[a] - e || x.hi[a] > r.hi[a] + e))) say('inside'); } else if (w.word === 'corners') {
        const seen = new Set<string>(), k = (x: number[], a: number): number => x[a] - (r.lo[a] + r.hi[a]) / 2;
        for (const x of c) { if (Math.abs(k(x, 0)) <= R[0] / 4 - e || Math.abs(k(x, 2)) <= R[2] / 4 - e) { say('corners'); break; } seen.add(`${k(x, 0) > 0}${k(x, 2) > 0}`); }
        if (seen.size < Math.min(4, n)) say('corners: not all four');
      } else if (w.word === 'row' && n > 1) {
        const a = AXES.indexOf(w.along!), v = c.map((x) => x[a]).sort((x, y) => x - y), g = v.slice(1).map((x, i) => x - v[i]), m = (v[n - 1] - v[0]) / (n - 1);
        if (m < 0.01 * long || g.some((x) => Math.abs(x - m) > 0.2 * m)) say('row: uneven');
        for (const o of [0, 1, 2]) if (o !== a) { const t = c.map((x) => x[o]); if (Math.max(...t) - Math.min(...t) > 0.1 * long) say('row: not one line'); }
      } else if (w.word === 'ring' && n > 1) {
        const [u, v] = plane(AXES.indexOf(w.about!)), mu = c.reduce((s, x) => s + x[u], 0) / n, mv = c.reduce((s, x) => s + x[v], 0) / n, r1 = c.map((x) => Math.hypot(x[u] - mu, x[v] - mv)), mean = r1.reduce((s, x) => s + x, 0) / n;
        const t = c.map((x) => Math.atan2(x[v] - mv, x[u] - mu) * 180 / Math.PI).sort((x, y) => x - y);
        if (mean < 0.01 * long || r1.some((x) => Math.abs(x - mean) > 0.1 * mean)) say('ring: distance');
        if (t.some((x, i) => Math.abs((i + 1 < n ? t[i + 1] : t[0] + 360) - x - 360 / n) > 10)) say('ring: angle');
      }
    }
  }
  if (groups(pieces.filter((p) => p.role || area(p.mesh) >= least * total), 0.01 * long).length > 1) out.push('pieces do not touch');
  return out;
}

/** No face is worn down to a line, as a rod cut off by the edge of the box can be. */
const sound = (m: Mesh, long: number): boolean => { for (let i = 0; i < m.idx.length; i += 3) if (area({ pos: m.pos, idx: m.idx.slice(i, i + 3) }) < 1e-8 * long * long) return false; return true; };

/** Pieces that touch, gathered. */
function groups(pieces: Piece[], within: number): Piece[][] {
  const left = [...pieces], out: Piece[][] = [];
  while (left.length) {
    const g = [left.shift()!];
    for (let i = 0; i < g.length; i++) for (let j = 0; j < left.length;) if ([0, 1, 2].every((a) => g[i].lo[a] - left[j].hi[a] <= within && left[j].lo[a] - g[i].hi[a] <= within) && gap(g[i].mesh, left[j].mesh, within).d <= within) g.push(...left.splice(j, 1)); else j++;
    out.push(g);
  }
  return out;
}

// ---- Shapes, what moves together, and what joins the pieces ----

function build(spec: Spec, q: Info[], pick: Pick[], solved: Box[][], L: number, fixed: (number | undefined)[], T0: number[], loose: boolean): Plan {
  // Metres, the box's middle over the origin and its floor at 0.
  const flat = solved.flat(), lo0 = [0, 1, 2].map((a) => fixed[a] === undefined ? Math.min(...flat.map((b) => b.lo[a])) : 0);
  // A bent spec's box is what the parts make of it; otherwise it is what the spec says, and bars fill what is short.
  const hi0 = [0, 1, 2].map((a) => { const top = Math.max(...flat.map((b) => b.hi[a])); return fixed[a] === undefined || top > T0[a] || (loose && top >= T0[a] * 0.955) ? top : T0[a]; });
  const mm = (x: number): number => Math.round(x * L * 1e6) / 1e6, shift = [0, 1, 2].map((a) => a === 1 ? lo0[a] : (lo0[a] + hi0[a]) / 2);
  const put = (v: number[]): V3 => v.map((x, a) => mm(x - shift[a])) as V3, boxes = solved.map((bs) => bs.map((b) => ({ lo: put(b.lo), hi: put(b.hi) })));
  const lo = put(lo0), hi = put(hi0), size = [0, 1, 2].map((a) => hi[a] - lo[a]), long = Math.max(...size);

  // Which parts move: `with` ties parts both ways, and a part without a move of its own goes with the nearest tie that has one.
  const tie = q.map((_, k) => q.map((o, j) => j).filter((j) => spec.parts[k].with === spec.parts[j].role || spec.parts[j].with === spec.parts[k].role));
  const lead = q.map((p, k) => p.p.move ? k : -1);
  for (let more = true; more;) { more = false; const was = [...lead]; q.forEach((_, k) => { if (was[k] < 0) { const j = [...tie[k]].sort((a, b) => Number(spec.parts[k].with === spec.parts[b].role) - Number(spec.parts[k].with === spec.parts[a].role)).find((x) => was[x] >= 0); if (j !== undefined) { lead[k] = was[j]; more = true; } } }); }
  const first: number[] = [], movers: Mover[] = [];
  q.forEach((p, k) => {
    first.push(movers.length);
    if (p.p.move) for (let i = 0; i < (p.p.move.together ? 1 : p.n); i++) movers.push({ kind: p.p.move.kind, axis: p.p.move.axis, amount: p.p.move.kind === 'spin' ? 0 : p.p.move.amount!, sign: 1, pivot: [0, 0, 0], lo: [0, 0, 0], hi: [0, 0, 0], roles: [p.p.role] });
  });
  const lumps = (k: number): number => q[k].p.move!.together ? 1 : q[k].n;
  const middle = (b: Box): V3 => b.lo.map((l, a) => (l + b.hi[a]) / 2) as V3, far = (a: V3, b: V3): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

  // A box that holds other parts is open, towards where they go.
  const open = q.map((p, k): Hollow | undefined => {
    if (!p.holds.length || p.n > 1 || p.spin >= 0) return undefined;
    const s = [0, 1, 2].map((a) => boxes[k][0].hi[a] - boxes[k][0].lo[a]), moves = p.holds.map((h) => q[h].p.move ?? (lead[h] >= 0 ? q[lead[h]].p.move : undefined)).filter((m) => m !== undefined);
    const wall = Math.min(0.035 * L, ...T0.map((t) => t * 0.12 * L), 0.25 * Math.min(...s));
    const slide = moves.find((m) => m.kind === 'slide'), other = moves.find((m) => m.kind !== 'slide');
    if (slide) return { axis: AXES.indexOf(slide.axis), through: false, wall };
    if (other) { const x = AXES.indexOf(other.axis), [u, v] = plane(x); return { axis: other.kind === 'spin' ? x : s[u] < s[v] ? u : v, through: true, wall }; }
    return { axis: 2, through: false, wall };
  });

  const pieces: Piece[] = [], solid: Box[] = [];
  const shape = (k: number, i: number, b: Box, turn: number): Mesh => {
    const p = q[k], P = pick[k], s = [0, 1, 2].map((a) => b.hi[a] - b.lo[a]), small = Math.min(...s), cut = small * (0.06 + 0.007 * (k % 7) + 0.0013 * (i % 5)) * 0.94 ** turn;
    if (open[k]) return hollow(b.lo, b.hi, { ...open[k]!, wall: Math.min(open[k]!.wall, 0.25 * small) * 0.97 ** turn });
    if (pick[k].bar) {
      const [u, v] = plane(P.axis), d = dir(P.phase + i * 360 / p.n), c = Math.abs(d[0]), e = Math.abs(d[1]), den = c * c - e * e;
      // Back from the box to the bar's length and width; a bar at 45 degrees is taken as long as it can be.
      let len = Math.abs(den) > 1e-6 ? (c * s[u] - e * s[v]) / den : 0, wid = Math.abs(den) > 1e-6 ? (c * s[v] - e * s[u]) / den : 0;
      if (!(len > 0 && wid > 0)) { wid = 0.3 * Math.min(s[u], s[v]); len = Math.max(wid, (Math.max(s[u], s[v]) - Math.min(c, e) * wid) / Math.max(c, e)); }
      return blade(b.lo, b.hi, P.axis, u, v, d, len, wid * 0.97 ** turn);
    }
    const like = (a: number, c: number): boolean => Math.abs(s[a] - s[c]) <= 0.02 * Math.max(s[a], s[c]);
    if (p.spin >= 0 && p.n >= 1 && p.ring < 0) { const [u, v] = plane(p.spin); if (like(u, v) && !(p.p.move!.together && p.n > 1)) return round(b.lo, b.hi, p.spin, Math.min(cut * 2, s[p.spin] * 0.2)); }
    const about = p.p.move || p.n > 1 || lead[k] < 0 ? -1 : q[lead[k]].spin;
    if (about >= 0) { const [u, v] = plane(about); if (like(u, v)) return round(b.lo, b.hi, about, cut); }
    if (p.ring === 1 && like(0, 2) && s[1] > s[0]) return round(b.lo, b.hi, 1, cut);
    if (like(0, 2) && q.some((o) => o.ring === 1 && !o.radial && o.rels.concat(p.rels).some((r) => r.a === 1 && (r.ref === k || q[r.ref] === o)))) return round(b.lo, b.hi, 1, cut);
    return box(b.lo, b.hi, cut);
  };
  q.forEach((p, k) => {
    const m = lead[k] >= 0 ? lumps(lead[k]) : 0, base = lead[k] >= 0 ? first[lead[k]] : 0;
    let list = boxes[k], own: number[] = [];
    if (m > 1 && p.n === 1 && lead[k] !== k) {
      // One part tied to several that move apart: it is cut, a slice to each.
      const cs = boxes[lead[k]].map(middle), a = [0, 1, 2].reduce((x, y) => { const r = (z: number): number => Math.max(...cs.map((c) => c[z])) - Math.min(...cs.map((c) => c[z])); return r(y) > r(x) + 1e-9 ? y : x; }), b = list[0], w = (b.hi[a] - b.lo[a]) / m;
      list = Array.from({ length: m }, (_, i) => { const l: V3 = [...b.lo], h: V3 = [...b.hi]; if (i) l[a] = b.lo[a] + w * (i + 0.04); if (i < m - 1) h[a] = b.lo[a] + w * (i + 0.96); return { lo: l, hi: h }; });
      const order = cs.map((c, i) => ({ c: c[a], i })).sort((x, y) => x.c - y.c || x.i - y.i); own = order.map((o) => o.i);
    } else if (m > 0) {
      if (lead[k] === k) own = list.map((_, i) => m === 1 ? 0 : i);
      else {
        // Shared out evenly when it divides, else at least one to each, nearest first.
        const cs = boxes[lead[k]].map(middle), cap = list.length % m === 0 ? list.length / m : Infinity, load = new Array(m).fill(0); own = list.map(() => -1);
        const pairs = list.flatMap((b, i) => Array.from({ length: m }, (_, j) => ({ i, j, d: m === 1 ? 0 : far(middle(b), cs[j]) }))).sort((x, y) => x.d - y.d || x.i - y.i || x.j - y.j);
        if (cap === Infinity) for (const c of pairs) if (own[c.i] < 0 && !load[c.j]) { own[c.i] = c.j; load[c.j]++; }
        for (const c of pairs) if (own[c.i] < 0 && load[c.j] < cap) { own[c.i] = c.j; load[c.j]++; }
      }
    }
    for (let j = 0; j < m; j++) if (own.includes(j) && !movers[base + j].roles.includes(p.p.role)) movers[base + j].roles.push(p.p.role);
    list.forEach((b, i) => {
      const mesh = shape(k, i, b, 0), x: Piece = { role: p.p.role, index: i, color: COLORS[p.p.color], mesh, lo: b.lo, hi: b.hi };
      if (m > 0) x.mover = base + own[i]; else if (open[k]) solid.push(...walls(b.lo, b.hi, open[k]!)); else solid.push(b);
      // No two pieces may have a corner at one place: the later one is cut a little differently.
      for (let t = 1; t < 9 && pieces.some((y) => meets(y, x, 2e-5 * long)); t++) x.mesh = shape(k, i, b, t);
      pieces.push(x);
    });
  });

  const used = new Set(spec.parts.map((p) => p.color)), extra = COLORS[['gray', 'black', 'brown', 'white', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink'].find((c) => !used.has(c)) ?? 'gray'];
  let extras = 0;
  const join = (mesh: Mesh, mover?: number): Piece => { const p: Piece = { index: extras++, color: extra, mesh, ...bounds(mesh), ...(mover === undefined ? {} : { mover }) }; pieces.push(p); return p; };
  // The whole box is met even when no part reaches it.
  for (let a = 0; a < 3; a++) for (const top of [false, true]) {
    const end = top ? Math.max(...pieces.map((p) => p.hi[a])) : Math.min(...pieces.map((p) => p.lo[a])), goal = top ? hi[a] : lo[a];
    if (Math.abs(end - goal) < 1e-4 * long) continue;
    const from = pieces.filter((p) => Math.abs((top ? p.hi[a] : p.lo[a]) - end) < 0.02 * long).sort((x, y) => Number(x.mover !== undefined) - Number(y.mover !== undefined))[0], c = middle(from), r = (0.02 + 0.0013 * extras) * long, l: V3 = [0, 0, 0], h: V3 = [0, 0, 0];
    for (let b = 0; b < 3; b++) { const w = Math.min(r, (from.hi[b] - from.lo[b]) * 0.4); l[b] = Math.max(lo[b], c[b] - w); h[b] = Math.min(hi[b], c[b] + w); }
    if (top) h[a] = goal; else l[a] = goal;
    join(box(l, h, Math.min(...[0, 1, 2].map((b) => h[b] - l[b])) * 0.11), from.mover);
  }
  // A ring that moves as one gets a hub.
  q.forEach((p, k) => {
    if (!pick[k].bar || p.rim >= 0 || (!p.p.move?.together && p.p.move)) return;
    const a = pick[k].axis, [u, v] = plane(a), c = boxes[k].map(middle), m = [0, 1, 2].map((b) => c.reduce((s, x) => s + x[b], 0) / c.length), inner = Math.max(...boxes[k].map((b, i) => { const d = dir(pick[k].phase + i * 360 / p.n); return (c[i][u] - m[u]) * d[0] + (c[i][v] - m[v]) * d[1] - Math.max(Math.abs(d[0]) * (b.hi[u] - b.lo[u]), Math.abs(d[1]) * (b.hi[v] - b.lo[v])) / 2; }));
    const r = Math.min(Math.max(inner, 0.01 * long) + 0.02 * long, m[u] - lo[u], hi[u] - m[u], m[v] - lo[v], hi[v] - m[v]), l: V3 = [0, 0, 0], h: V3 = [0, 0, 0], t = (boxes[k][0].hi[a] - boxes[k][0].lo[a]) * 0.12;
    if (r < 0.005 * long) return;
    l[a] = boxes[k][0].lo[a] + t; h[a] = boxes[k][0].hi[a] - t; l[u] = m[u] - r; h[u] = m[u] + r; l[v] = m[v] - r; h[v] = m[v] + r;
    join(round(l, h, a, r * 0.1), p.p.move ? first[k] : lead[k] >= 0 ? pieces.find((x) => x.role === p.p.role)!.mover : undefined);
  });
  // Bars between what does not touch: first inside each thing that moves, then between all.
  const total = pieces.reduce((s, p) => s + area(p.mesh), 0);
  const bridge = (set: Piece[], mover?: number): void => {
    for (let guard = 0; guard < 60; guard++) {
      const g = groups(set, 0.003 * long);
      if (g.length < 2) return;
      let best: { d: number; p: V3; q: V3; A: Piece; B: Piece } | undefined;
      for (const A of g[0]) for (const o of g.slice(1)) for (const B of o) {
        let near = 0; for (let a = 0; a < 3; a++) near += Math.max(0, A.lo[a] - B.hi[a], B.lo[a] - A.hi[a]) ** 2;
        if (best && near >= best.d * best.d) continue;
        const r = gap(A.mesh, B.mesh, best ? best.d : Infinity);
        if (!best || r.d < best.d) best = { ...r, A, B };
      }
      const { p, q: e, A, B, d } = best!, deep = (x: V3, P: Piece): V3 => { const c = middle(P), k = Math.sqrt(far(x, c)) || 1, w = Math.min(1, 0.03 * long / k); return x.map((y, a) => y + (c[a] - y) * w) as V3; };
      let bar: Piece | undefined;
      // Along the gap and on into what is solid (an open box would only be pierced), as far as asked.
      const on = (more: number): V3[] => [[p, e, A], [e, p, B]].map(([x, y, P]) => (x as V3).map((c, a) => c - ((y as V3)[a] - c) / d * (open[q.findIndex((o) => o.p.role === (P as Piece).role)] ? Math.min(more, 0.03) : more) * long) as V3);
      // A bar is big enough to count in every file it may be in, by the surface of the whole object.
      for (const least of [0.0011 * total, 0]) for (const [edge, fat, more] of [[0.3, 1, 0.01], [0, 1, 0.01], [0.3, 1, 0.05], [0.3, 1.4, 0.1], [1, 2, 0.1], [1, 3, 0.1], [1, 4, 0.1]]) for (const [from, to] of bar ? [] : [on(more), [deep(p, A), deep(e, B)], [middle(A), middle(B)]].slice(0, more > 0.01 ? 1 : 3)) {
        // Every bar is a little thinner or thicker than the last, so that two ends never have a corner at one place.
        const r = 0.012 * long * fat * (fat > 1 || more > 0.01 ? 1 + 0.011 * (extras % 9) : 1), l = [0, 1, 2].map((a) => Math.min(lo[a] + edge * r, (lo[a] + hi[a]) / 2)), h = [0, 1, 2].map((a) => Math.max(hi[a] - edge * r, (lo[a] + hi[a]) / 2)), hold = (x: V3): V3 => x.map((y, a) => Math.min(h[a], Math.max(l[a], y))) as V3;
        const mesh = rod(hold(from), hold(to), r, lo, hi);
        if (area(mesh) >= least && sound(mesh, long) && !pieces.some((y) => meets(y, { index: 0, color: extra, mesh, ...bounds(mesh) }, 2e-5 * long)) && gap(mesh, A.mesh, 0.003 * long).d <= 0.002 * long && gap(mesh, B.mesh, 0.003 * long).d <= 0.002 * long) { bar = join(mesh, mover); break; }
      }
      if (!bar) return;
      set.push(bar);
    }
  };
  movers.forEach((_, i) => bridge(pieces.filter((p) => p.mover === i), i));
  bridge([...pieces]);

  // Where each turns and which way it goes: clear of what stands still.
  const eps = 0.012 * long, hit = (x: V3): boolean => solid.some((b) => [0, 1, 2].every((a) => x[a] > b.lo[a] + eps && x[a] < b.hi[a] - eps));
  movers.forEach((m, i) => {
    const own = pieces.filter((p) => p.mover === i), k = q.findIndex((p) => p.p.role === m.roles[0]), a = AXES.indexOf(m.axis), [u, v] = [(a + 1) % 3, (a + 2) % 3];
    m.lo = [0, 1, 2].map((b) => Math.min(...own.map((p) => p.lo[b]))) as V3; m.hi = [0, 1, 2].map((b) => Math.max(...own.map((p) => p.hi[b]))) as V3;
    const leads = own.filter((p) => p.role === m.roles[0]), body: Box = { lo: [0, 1, 2].map((b) => Math.min(...leads.map((p) => p.lo[b]))) as V3, hi: [0, 1, 2].map((b) => Math.max(...leads.map((p) => p.hi[b]))) as V3 };
    m.pivot = middle(body);
    const all = boxes[k].map(middle), group = [0, 1, 2].map((b) => all.reduce((s, c) => s + c[b], 0) / all.length);
    if (m.kind === 'spin') { if (q[k].ring === a && leads.length > 1) m.pivot = [0, 1, 2].map((b) => leads.reduce((s, p) => s + (p.lo[b] + p.hi[b]) / 2, 0) / leads.length) as V3; return; }
    // A board on a pivot turns where it lies on it.
    if (q[k].rocks >= 0) { m.pivot = [middle(body)[0], body.lo[1], middle(body)[2]]; return; }
    const dots: V3[] = [];
    for (const p of own) if (p.role) for (const f of [0.02, 0.35, 0.65, 0.98]) for (const g of [0.02, 0.35, 0.65, 0.98]) for (const h of [0.02, 0.35, 0.65, 0.98]) dots.push([f, g, h].map((t, b) => p.lo[b] + (p.hi[b] - p.lo[b]) * t) as V3);
    const start = dots.map(hit);
    let best = Infinity;
    const spots: [number, number][] = [];
    if (m.kind === 'slide') spots.push([0, 0]); else for (const x of [0, 1, 0.5]) for (const y of [0, 1, 0.5]) if (x !== 0.5 || y !== 0.5) spots.push([x, y]);
    // What turns on top of (or under) a thing that stands still, with nothing beside it, turns about its middle.
    const reach1 = (c: number, b: Box, slack: number): boolean => b.lo[c] < body.hi[c] + slack && b.hi[c] > body.lo[c] - slack, side = solid.some((b) => reach1(a, b, -eps) && reach1(u, b, eps) && reach1(v, b, eps));
    const swivel = m.kind === 'turn' && !side && solid.some((b) => reach1(a, b, eps) && [u, v].every((c) => m.pivot[c] > b.lo[c] && m.pivot[c] < b.hi[c]));
    if (swivel) spots.unshift([0.5, 0.5]);
    const su = body.hi[u] - body.lo[u], sv = body.hi[v] - body.lo[v];
    for (const [x, y] of spots) for (const sign of [1, -1] as const) {
      const pv = [...m.pivot] as V3;
      if (m.kind === 'turn') { pv[u] = body.lo[u] + su * x; pv[v] = body.lo[v] + sv * y; }
      let score = 0;
      for (let t = 1; t <= 6; t++) {
        const [c, s] = dir(sign * m.amount * t / 6), way = sign * m.amount * t / 6;
        dots.forEach((d, j) => {
          const e: V3 = [...d];
          if (m.kind === 'slide') e[a] += way; else { const du = d[u] - pv[u], dv = d[v] - pv[v]; e[u] = pv[u] + du * c - dv * s; e[v] = pv[v] + du * s + dv * c; }
          if (!start[j] && hit(e)) score += 1 / dots.length; if (e[1] < lo[1] - eps) score += 0.5 / dots.length;
        });
      }
      if (m.kind === 'turn') {
        // A hinge sits by what stands still, at the edge a flat thing swings from, or the middle of a post's foot.
        let near = Infinity, next = Infinity;
        for (const b of solid) { const e = [0, 0, 0]; for (const c of [0, 1, 2]) { const l = c === a ? body.lo[c] : pv[c], h = c === a ? body.hi[c] : pv[c]; e[c] = Math.max(0, b.lo[c] - h, l - b.hi[c]); } const d = Math.sqrt(e[0] ** 2 + e[1] ** 2 + e[2] ** 2); if (d < near) { next = near; near = d; } else next = Math.min(next, d); }
        if (near < Infinity) score += near / long; if (next < Infinity) score += 0.05 * next / long;
        if (swivel && a === 1) score += x === 0.5 && y === 0.5 ? -0.4 : 0;
        const half = x === 0.5 && y === 0.5 ? 0 : x === 0.5 ? su : y === 0.5 ? sv : 0, whole = x === 0.5 ? sv : su;
        if (half) score += half * 2.5 < whole ? -0.05 : 0.3;
        if (u === 1 ? x === 1 : v === 1 && y === 1) score += 0.02;
        if (a !== 2 && (u === 2 ? x === 1 : y === 1)) score += 0.03;
        // Two doors open from their outer edges, and what can go either way goes up, or to the front.
        for (const c of [u, v]) { const mid = (body.lo[c] + body.hi[c]) / 2, way = mid - group[c]; if (c !== 1 && Math.abs(way) > 0.02 * long && (pv[c] - mid) * way < -1e-9) score += 0.1; }
        const g = sign * m.amount, [c, s] = dir(g), eu = middle(body)[u] - pv[u], ev = middle(body)[v] - pv[v], to = [0, 0, 0]; to[u] = eu * c - ev * s - eu; to[v] = eu * s + ev * c - ev;
        if (a === 2 ? to[1] < -1e-6 : a === 1 && to[2] < -1e-6) score += 0.004;
      }
      score += sign < 0 ? 0.001 : 0;
      if (score < best - 1e-9) { best = score; m.pivot = pv; m.sign = sign; }
    }
  });
  const out = { lo: [0, 1, 2].map((a) => Math.min(...pieces.map((p) => p.lo[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...pieces.map((p) => p.hi[a]))) as V3 };
  return { name: spec.name, ...out, pieces, movers };
}

/** Two pieces with a corner at one place. */
function meets(a: Piece, b: Piece, e: number): boolean {
  if ([0, 1, 2].some((k) => a.lo[k] - b.hi[k] > e || b.lo[k] - a.hi[k] > e)) return false;
  const p = a.mesh.pos, r = b.mesh.pos;
  for (let i = 0; i < p.length; i += 3) for (let j = 0; j < r.length; j += 3) if (Math.abs(p[i] - r[j]) < e && Math.abs(p[i + 1] - r[j + 1]) < e && Math.abs(p[i + 2] - r[j + 2]) < e) return true;
  return false;
}

// ---- The search ----

/** The longest length the spec says, the unit everything is worked out in, and the sizes it leaves open. */
function scale(spec: Spec): { L: number; fixed: (number | undefined)[]; T0: number[] } {
  const said = DIMS.map((d) => spec.size[d]).filter((v) => v !== undefined), parts = spec.parts.flatMap((p) => Object.values(p.size ?? {}));
  const L = said.length ? Math.max(...said) : parts.length ? Math.max(...parts) * 1.5 : 1, fixed = DIMS.map((d) => spec.size[d] === undefined ? undefined : spec.size[d]! / L);
  const some = fixed.filter((v) => v !== undefined), flat = 0.6 * (some.length ? Math.min(...some) : 1);
  const T0 = fixed.map((v, a) => {
    if (v !== undefined) return v;
    // Round things are as deep as they are wide.
    const round = spec.parts.map((p) => p.place?.find((w) => w.word === 'ring')?.about ?? (p.move?.kind === 'spin' && !p.place?.length ? p.move.axis : undefined)).filter((x) => x !== undefined).map((x) => AXES.indexOf(x)).find((x) => x !== a && fixed[3 - a - x] !== undefined);
    const guess = round === undefined ? flat : fixed[3 - a - round]!;
    let need = 0, plain = Infinity;
    for (const p of spec.parts) { const s = p.size?.[DIMS[a]] ?? (p.move?.kind === 'spin' && p.move.axis !== AXES[a] && p.place?.some((w) => w.word === 'row' && w.along === AXES[a]) ? p.size?.long : undefined); if (s === undefined) continue; const row = p.count > 1 && p.place?.some((w) => w.word === 'row' && w.along === AXES[a]); need = Math.max(need, s / L * (row ? p.count * 1.15 : 1)); if (!p.place?.length) plain = Math.min(plain, s / L); }
    for (const p of spec.parts) if (p.size?.thick !== undefined) need = Math.max(need, p.size.thick / L);
    return Math.max(Math.min(Math.max(guess, 0.12), plain * 1.4), need);
  });
  return { L, fixed, T0 };
}

/** Each half of the search (exact, then bent) may take this much work: about 4 s, and only objects of some twenty pieces come near it. */
const ENOUGH = 3e9;
export interface Tried { plan: Plan; wrong: string[]; tries: number }
/** The best plan found, and what the ruler still finds wrong with it (nothing, when it is right). */
export function attempt(spec: Spec, limit = 60): Tried {
  work = 0; let enough = ENOUGH;
  const { L, fixed, T0 } = scale(spec), q = read(spec, L);
  for (const p of q) p.picks = picks(p, T0, fixed);
  let tries = 0, spent = 0, last = Infinity, best: (Tried & { score: number }) | undefined;
  const seen = new Set<string>();
  const go = (at: number[], loose: boolean): boolean => {
    const key = `${loose}${at}`; last = Infinity; if (seen.has(key) || tries - spent >= limit || (best && work > enough)) return false; seen.add(key); tries++;
    const pick = at.map((i, k) => q[k].picks[i]);
    return one(pick, loose) || (tiny.length > 0 && one(pick, loose, tiny));
  };
  // Parts so small that the contract would not count them are asked to be bigger.
  let tiny: string[] = [];
  const one = (pick: Pick[], loose: boolean, grow?: string[]): boolean => {
    tiny = [];
    const s = solve(q, pick, fixed, T0, loose, grow);
    last = Math.min(last, 1 + s.hard * 20 + (s.hard > 1e-5 ? 1 : 0));
    if (s.hard > 1e-5 && best && 1 + s.hard * 20 >= best.score) return false;
    const plan = build(spec, q, pick, s.boxes, L, fixed, T0, loose), wrong = measure(spec, plan.pieces, loose ? 0.96 * TOL : 0.2 * TOL, 0.0007), small = ' too small to count', score = wrong.length ? 1 + wrong.length + s.hard * 20 : 0;
    last = Math.min(last, score);
    tiny = [...new Set(wrong.filter((w) => w.endsWith(small)).map((w) => w.slice(0, -small.length)))];
    if (!best || score < best.score) best = { plan, wrong, tries, score };
    return !wrong.length;
  };
  for (const loose of [false, true]) {
    // One part laid out another way at a time, keeping what comes nearer; then two at once.
    let at = q.map(() => 0), done = go(at, loose), nearest = last;
    for (let more = !done; more && !done;) {
      more = false; const from = at;
      for (let k = 0; k < q.length && !done; k++) for (let i = 0; i < q[k].picks.length && !done; i++) { const b = [...from]; b[k] = i; if ((done = go(b, loose))) break; if (last < nearest) { nearest = last; at = b; more = true; } }
    }
    for (let j = 0; j < q.length && !done; j++) for (let k = j + 1; k < q.length && !done; k++) for (let i = 0; i < q[j].picks.length && !done; i++) for (let l = 0; l < q[k].picks.length && !done; l++) { const b = [...at]; b[j] = i; b[k] = l; done = go(b, loose); }
    if (done) break;
    spent = tries; enough = work + ENOUGH;
  }
  return { plan: best!.plan, wrong: best!.wrong, tries };
}

export const layout = (spec: Spec): Plan => attempt(spec).plan;

/** Sizes and places that cannot be together however the parts are laid out, even bent by the contract's tolerance. */
export function impossible(spec: Spec): Fault[] {
  const { L, fixed } = scale(spec), q = read(spec, L), M = new Model(), t = TOL * 1.02;
  const T = fixed.map((f) => { const v = M.v(); if (f !== undefined) { M.ge(v, con(f * (1 - t)), 1); M.ge(con(f * (1 + t)), v, 1); } return v; });
  const lo = q.map(() => [M.v(), M.v(), M.v()]), hi = q.map(() => [M.v(), M.v(), M.v()]), s = q.map(() => [M.v(), M.v(), M.v()]);
  const by: { r: Rule; k: number; a: number }[] = [], ge = (k: number, a: number, x: Lin, y: Lin): void => { by.push({ r: M.ge(x, y, 1), k, a }); };
  q.forEach((p, k) => {
    for (let a = 0; a < 3; a++) {
      const lo1 = p.size[a] ?? p.thick, hi1 = p.size[a] ?? p.long;
      if (lo1 !== undefined) M.ge(s[k][a], con(lo1 * (1 - t)), 1); if (hi1 !== undefined) M.ge(con(hi1 * (1 + t)), s[k][a], 1);
      ge(k, a, minus(hi[k][a], lo[k][a]), sum([s[k][a], p.row === a && p.n > 1 ? p.n * (1 - t) : 1])); ge(k, a, T[a], hi[k][a]);
      for (const r of p.inside) { ge(k, a, lo[k][a], off(lo[r][a], -t)); ge(k, a, off(hi[r][a], t), hi[k][a]); }
    }
    for (const r of p.rels) if (!r.soft) if (r.s > 0) ge(k, r.a, sum([lo[k][r.a], 1], [s[k][r.a], 0.5]), off(hi[r.ref][r.a], -t)); else ge(k, r.a, off(lo[r.ref][r.a], t), sum([hi[k][r.a], 1], [s[k][r.a], -0.5]));
    if (p.n > 1) for (const r of p.sides) { ge(k, 0, off(lo[r][0], t), sum([lo[k][0], 1], [s[k][0], 0.5])); ge(k, 0, sum([hi[k][0], 1], [s[k][0], -0.5]), off(hi[r][0], -t)); }
  });
  const { x, cost } = M.solve();
  if (cost < 1e-4) return [];
  // The axis that breaks, and on it the biggest size the spec gives.
  const short = [0, 1, 2].map((a) => { let c = 0; const mine = new Set([T[a], ...lo.map((l) => l[a]), ...hi.map((h) => h[a]), ...s.map((h) => h[a])].map((l) => l.t[0][0])); for (const r of M.rules) if (r.e.t.some(([v]) => mine.has(v))) c += Math.max(0, -value(r.e, x)); return c; }), a = short.indexOf(Math.max(...short));
  let k = -1, big = 0, field = '';
  q.forEach((p, i) => { for (const [f, v] of [[DIMS[a], p.size[a]], ['thick', p.thick]] as const) if (v !== undefined && v * (p.row === a ? p.n : 1) > big) { big = v * (p.row === a ? p.n : 1); k = i; field = f; } });
  return [k >= 0 ? { field: `parts[${k}].size.${field}`, why: `적힌 자리에 놓으면 다른 부품과 함께 전체 ${DIMS[a]}에 들어가지 않는다` } : { field: 'parts', why: `적힌 자리들이 ${AXES[a]}에서 함께 될 수 없다` }];
}
