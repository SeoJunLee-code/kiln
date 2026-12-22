// Where every part goes. A spec says places in words; here each word is a set of straight-line rules
// (rows of a linear program) on the parts' sizes and middles, and each open choice (which side is the
// thin one, which part reaches the object's edge, where two parts touch) is a branch. The search takes
// the cheapest branch first, so the first layouts it gives are the plainest ones that keep every rule.
// Lengths are in units of the object's longest side.
import { hintOf, type Hint } from './hints.ts';
import { Lin, LP } from './lp.ts';
import { AXES, DIMS, type Part, type Spec } from './spec.ts';

/** An extra part, not in the spec: it joins parts that nothing else joins. */
export type Extra = 'plate' | 'back' | 'beam' | 'post';
export type Open = 'front' | 'top' | undefined;
export interface Box { lo: number[]; hi: number[] }
export interface Placed { part: number; boxes: Box[]; open: Open; hint: Hint; extra?: Extra }
/** `long`: the length of one unit, in metres. Boxes are in units. */
export interface Layout { long: number; parts: Placed[]; cost: number }

/** Parts overlap this much where they touch; one part stands this proud of another it is set into. */
const LAP = 0.005, PROUD = 0.004;
/** The walls of a hollow part, and the least side of a part whose size is not given. */
export const WALL = 0.03;
const LEAST = 0.04;

interface Pattern { k: number[][]; cost: number; cap?: [number, number]; ring?: [number, number] }
interface Item { part: Part; hint: Hint; extra?: Extra }
interface Rows { le: Lin[]; cost: number; tag?: string }
interface Config { patterns: Pattern[]; open: Open[]; cost: number }

const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
const spread = (n: number): number[] => Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
const zero = (n: number): number[] => new Array<number>(n).fill(0);

/** The ways `count` pieces can be set out: per axis, each piece's step from the part's middle. */
function patternsOf(p: Part): Pattern[] {
  const n = p.count, row = p.place.filter((w) => w.word === 'row'), ring = p.place.filter((w) => w.word === 'ring');
  const has = (w: string): boolean => p.place.some((q) => q.word === w);
  const at = (x: number[], y: number[], z: number[], cost: number, more: Partial<Pattern> = {}): Pattern => ({ k: [x, y, z], cost, ...more });
  const along = (a: number, k: number[], cost: number, more: Partial<Pattern> = {}): Pattern => { const o = [zero(n), zero(n), zero(n)]; o[a] = k; return { k: o, cost, ...more }; };
  const half = Array.from({ length: n }, (_, i) => (i < n / 2 ? -1 : 1));
  if (row.length) {
    const axes = [...new Set(row.map((w) => AXES.indexOf((w as { along: 'x' }).along)))];
    if (axes.length > 1 && n > 1) return [];
    const one = along(axes[0], spread(n), 0);
    if (!has('sides') || axes[0] === 0) return [one];
    // On both sides of something narrow and still one line: a step left, a step right, in turn.
    const zig = Array.from({ length: n }, (_, i) => (i % 2 ? 1 : -1));
    const o = along(axes[0], spread(n), 0, { cap: [0, 0.045] });
    o.k[0] = zig;
    return [o];
  }
  if (ring.length) {
    const axes = [...new Set(ring.map((w) => AXES.indexOf((w as { about: 'x' }).about)))];
    if (axes.length > 1 && n > 1) return [];
    const [u, v] = [[1, 2], [0, 2], [0, 1]][axes[0]], out: Pattern[] = [], seen = new Set<string>();
    // About y the first stands at the front; about x or z it points up.
    const first = Math.PI / 2, half = Math.PI / n;
    for (const [i, turn] of [first, first + half, 0, half].entries()) {
      const ku: number[] = [], kv: number[] = [];
      for (let j = 0; j < n; j++) { const t = turn + (2 * Math.PI * j) / n; ku.push(Math.round(Math.cos(t) * 1e12) / 1e12 + 0); kv.push(Math.round(Math.sin(t) * 1e12) / 1e12 + 0); }
      const key = ku.map((c, j) => `${c.toFixed(6)},${kv[j].toFixed(6)}`).sort().join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      const o: Pattern = { k: [zero(n), zero(n), zero(n)], cost: i * 0.05, ring: [u, v] };
      if (n > 1) { o.k[u] = ku; o.k[v] = kv; }
      // Four round an upright axis stand at the corners, as legs do.
      if (n === 4 && axes[0] === 1) o.cost = i === 1 ? 0 : 0.1;
      out.push(o);
    }
    return out;
  }
  if (has('corners')) {
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]], each = Array.from({ length: n }, (_, i) => q[i % 4]), layer = Math.ceil(n / 4);
    const x = each.map((c) => c[0]), z = each.map((c) => c[1]);
    if (layer === 1) return [at(x, zero(n), z, 0)];
    const up = spread(layer), lift = Array.from({ length: n }, (_, i) => up[Math.floor(i / 4)]);
    // More than four: a second one inward of each, or one over another.
    return [at(x, lift, z, 0.1), at(x.map((c, i) => c * (1 - 0.35 * Math.floor(i / 4) / (layer - 1))), zero(n), z, 0)];
  }
  if (has('sides')) {
    if (n === 2) return [at(half, zero(n), zero(n), 0)];
    const m = n / 2, k = Array.from({ length: n }, (_, i) => spread(m)[i % m]);
    return [at(half, zero(n), k, 0), at(half, k, zero(n), 0.02)];
  }
  if (n === 1) return [at([0], [0], [0], 0)];
  // Several, and no word on how: a line, or for four and more a grid.
  const upright = has('front') || has('back') || has('inside'), flank = has('left') || has('right');
  const costs = upright ? [0, 0.05, 0.3] : flank ? [0.3, 0.05, 0] : [0, 0.25, 0.1];
  const out = [0, 1, 2].map((a) => along(a, spread(n), costs[a]));
  if (n >= 4 && n % 2 === 0) {
    const m = n / 2, k = Array.from({ length: n }, (_, i) => spread(m)[i % m]);
    out.push(upright ? at(k, half, zero(n), 0.02) : flank ? at(zero(n), half, k, 0.02) : at(k, zero(n), half, -0.02));
  }
  return out;
}

/** The size a part would like to have, where the spec does not say: shares of the object, by how it is placed. */
function likes(items: Item[], est: number[], long: number): number[][] {
  const by = new Map(items.map((it, i) => [it.part.role, i]));
  // Parts stacked along an axis share it.
  const under: Set<number>[][] = [0, 1, 2].map(() => items.map(() => new Set<number>()));
  items.forEach((it, i) => {
    for (const w of it.part.place) if ('of' in w) {
      const q = by.get(w.of)!;
      if (w.word === 'above') under[1][i].add(q);
      if (w.word === 'below') under[1][q].add(i);
      if (w.word === 'right' || w.word === 'sides') under[0][i].add(q);
      if (w.word === 'left') under[0][q].add(i);
      if (w.word === 'front') under[2][i].add(q);
      if (w.word === 'back') under[2][q].add(i);
    }
  });
  const share = (it: Item, a: number): number => {
    const p = it.part, has = (w: string): boolean => p.place.some((q) => q.word === w);
    if (a === 1) return it.hint.build === 'flat' ? 0.25 : it.hint.build === 'tall' || it.hint.shape === 'cone' ? 1.6 : p.count > 1 && !p.place.some((w) => w.word === 'row' && w.along === 'y') ? 1.2 : 0.8;
    if (a === 0) return has('left') || has('right') || has('sides') ? 0.25 : 1;
    return has('front') || has('back') ? 0.2 : 1;
  };
  return items.map((it, i) => {
    const p = it.part, n = p.count, s = p.size, out: number[] = [];
    if (it.extra) return AXES.map((_, a) => ({ plate: [est[0], 0.04, est[2]], back: [est[0], est[1], 0.04], beam: [est[0], 0.05, 0.05], post: [0.05, est[1], 0.05] })[it.extra!][a]);
    const has = (w: string): boolean => p.place.some((q) => q.word === w);
    const row = p.place.find((w) => w.word === 'row'), ring = p.place.find((w) => w.word === 'ring');
    const lone = !p.place.length && !items.some((o) => o.part.place.some((w) => 'of' in w && w.of === p.role));
    for (let a = 0; a < 3; a++) {
      // Everything in line with it along this axis, one below another.
      const line = new Set([i]);
      for (let grew = true; grew;) {
        grew = false;
        items.forEach((_, j) => { if (!line.has(j) && [...line].some((k) => under[a][k].has(j) || under[a][j].has(k))) { line.add(j); grew = true; } });
      }
      let v = (est[a] * share(it, a)) / sum([...line].map((j) => share(items[j], a)));
      if (has('inside')) v *= n > 1 ? 1 : 0.6;
      if ((has('front') || has('back')) && a < 2) v *= n > 1 ? 0.8 : 0.45;
      if ((has('left') || has('right')) && a > 0) v *= 0.6;
      if (has('above') && n === 1 && a !== 1 && it.hint.shape) v *= 0.7;
      if (n > 1) {
        if (row && AXES.indexOf((row as { along: 'x' }).along) === a) v = Math.min(v, (est[a] / n) * 0.5);
        else if (ring && AXES.indexOf((ring as { about: 'x' }).about) !== a) v = Math.min(v, Math.min(0.2, 0.9 / n) * est[a]);
        else if (has('corners') && a !== 1) v = 0.14 * Math.min(est[0], est[2]);
        else if (!row && !ring && !has('corners') && !(has('sides') && n === 2) && a !== 1) v = Math.min(v, (est[a] / n) * 0.5);
        // A line of upright pieces under or over something: as deep as they are wide, or as deep as the thing.
        else if (row && a === 2 && (row as { along: 'x' }).along === 'x' && it.hint.build === 'tall') v = Math.min(v, est[0] / n * 0.5);
      } else if (it.hint.build === 'tall' && it.hint.shape !== 'cone' && a !== 1) v = Math.min(v, 0.12 * Math.max(...est));
      if (lone && a !== 1 && items.length > 1 && it.hint.build !== 'flat') v *= 0.9;
      if (a === 2 && est[2] > 0.45 * est[0] && it.hint.open === 'front' && items.some((o) => o.part.place.some((w) => w.word === 'inside' && w.of === p.role))) v = Math.min(v, 0.45 * est[0]);
      out.push(v);
    }
    if (s.thick !== undefined) {
      const t = s.thick / long, upright = ring || has('corners') || (row && (row as { along: 'x' }).along !== 'y');
      if (n > 1 && upright) for (let a = 0; a < 3; a++) if (a !== (ring ? AXES.indexOf((ring as { about: 'x' }).about) : 1)) out[a] = t;
      for (let a = 0; a < 3; a++) out[a] = Math.max(out[a], t);
    }
    if (s.long !== undefined) for (let a = 0; a < 3; a++) out[a] = Math.min(out[a], s.long / long);
    return out;
  });
}

interface Vars { s: Lin[]; m: Lin[]; off: (Lin | undefined)[] }
/** A choice still open: the ways, each a set of rows and what it costs. */
type Choice = Rows[];
interface Node { lp: LP; model: Model; cost: number; open: Choice[]; used: Set<string>; depth: number; seq: number }

export interface LayoutOptions {
  extras?: Extra[];
  /** Only what the spec's words and numbers ask, nothing of touching or looks: can they be together at all? */
  bare?: boolean;
  /** No more than this many branches looked at. */
  nodes?: number;
  until?: number;
}

/** One way of setting out the parts, as a linear program with its choices. */
class Model {
  readonly items: Item[]; readonly cfg: Config; readonly long: number; readonly total: (number | undefined)[];
  readonly vars: Vars[] = []; readonly root = new LP(); readonly choices: Choice[] = [];
  readonly by: Map<string, number>;
  count = 0;
  constructor(items: Item[], cfg: Config, long: number, total: (number | undefined)[], est: number[], bare: boolean) {
    this.items = items; this.cfg = cfg; this.long = long; this.total = total;
    this.by = new Map(items.map((it, i) => [it.part.role, i]));
    const like = likes(items, est, long);
    const rows: Lin[] = [], wants: { e: Lin; up: number; down: number }[] = [];
    const v = (): Lin => { this.count++; return Lin.of(this.root.variable()); };
    /** Costs `up` a unit above 0 and `down` below. */
    const want = (e: Lin, up: number, down = up): void => { if (!bare) wants.push({ e, up, down }); };
    const le = (a: Lin, b: Lin | number): void => void rows.push(a.minus(b));
    const eq = (a: Lin, b: Lin | number): void => { le(a, b); rows.push(a.minus(b).times(-1)); };

    items.forEach((it, i) => {
      const s = it.part.size, k = cfg.patterns[i].k;
      this.vars.push({
        s: DIMS.map((d) => (s[d] !== undefined ? Lin.num(s[d]! / long) : v())),
        m: [v(), v(), v()],
        off: k.map((c) => (c.some((x) => x !== 0) ? v() : undefined)),
      });
    });
    items.forEach((it, i) => {
      const { s, m, off } = this.vars[i], p = it.part, n = p.count, pat = cfg.patterns[i], size = p.size, tiny = size.thick !== undefined || size.long !== undefined;
      const least = bare ? 1e-4 : size.long !== undefined ? Math.min(LEAST, (size.long / long) * 0.5) : LEAST;
      for (let a = 0; a < 3; a++) {
        if (size[DIMS[a]] === undefined) {
          rows.push(Lin.num(size.thick !== undefined ? size.thick / long : least).minus(s[a]));
          if (size.long !== undefined) le(s[a], size.long / long);
          const w = it.hint.build === 'tall' && it.hint.shape !== 'cone' && a !== 1 ? 0.8 : 0.35;
          want(s[a].minus(like[i][a]), w, w);
        }
        le(this.lo(i, a).times(-1), 0);
        le(this.hi(i, a), total[a] === undefined ? 2.5 : total[a]! / long);
        if (off[a]) {
          if (pat.cap?.[0] === a) le(off[a]!, pat.cap[1]);
          else rows.push(Lin.num(bare ? 1e-3 : 0.02).minus(off[a]!));
        }
      }
      if (tiny) {
        // Which side is the shortest, and which the longest.
        for (const key of ['thick', 'long'] as const) if (size[key] !== undefined) {
          const t = size[key]! / long;
          if (DIMS.some((d) => size[d] === size[key])) continue;
          this.choices.push([0, 1, 2].filter((a) => size[DIMS[a]] === undefined).map((a) => ({ le: key === 'thick' ? [s[a].minus(t)] : [Lin.num(t).minus(s[a])], cost: 0 })));
        }
      }
      // Round things are as wide one way as the other, across the axis they are turned on.
      const { shape, build } = it.hint;
      if (shape && shape !== 'box') {
        const says = (w: string): boolean => p.place.some((q) => q.word === w), lying = p.place.some((w) => w.word === 'row' && w.along === 'y') && build === 'tall';
        const turn = shape !== 'round' ? 1 : lying ? 0 : build === 'tall' ? 1 : says('sides') || says('left') || says('right') || says('corners') ? 0 : says('front') || says('back') ? 2 : 1;
        want(s[(turn + 1) % 3].minus(s[(turn + 2) % 3]), 0.6);
        if (shape === 'ball') want(s[0].minus(s[1]), 0.6);
      }
      if (pat.ring && off[pat.ring[0]] && off[pat.ring[1]]) {
        const [u, w] = pat.ring.map((a) => off[a]!);
        // One distance all round; a little out of round where the object is longer one way.
        le(u, w.times(1.18)); le(w, u.times(1.18)); want(u.minus(w), 1);
      }
      // Pieces of one part next to each other: clear of each other, or joined by a hair.
      if (n > 1) {
        const near = pat.ring ? spread(n).map((_, j) => [j, (j + 1) % n]) : this.neighbours(pat.k, n);
        const seen = new Set<string>();
        for (const [i0, j0] of near) {
          const ways: Rows[] = [];
          for (let a = 0; a < 3; a++) {
            const d = Math.abs(pat.k[a][i0] - pat.k[a][j0]);
            if (d < 1e-6 || !off[a]) continue;
            const gap = s[a].minus(off[a]!.times(d));
            ways.push({ le: [gap.plus(bare ? 0 : 0.012)], cost: 0, tag: `${a}:${d.toFixed(5)}` });
            if (!bare && !pat.ring) ways.push({ le: [gap.minus(LAP), gap.minus(LAP).times(-1)], cost: 0.35 });
          }
          const key = ways.map((w) => w.tag ?? '').join('|');
          if (!ways.length || seen.has(key)) continue;
          seen.add(key);
          if (!bare && !p.place.some((w) => w.word === 'row')) ways.push({ le: [], cost: 1.5 });
          this.choices.push(ways);
        }
        for (let a = 0; a < 3; a++) if (off[a] && pat.cap?.[0] !== a) {
          // Spread out: along the thing it is on, else along the object.
          const reach = this.hi(i, a).minus(this.lo(i, a));
          want(reach.minus(est[a] * (pat.ring ? 0.95 : 0.9)), 0.3, 0.3);
        }
      }
      if (pat.k.every((c) => c.every((x) => x === 0)) || n > 1) for (const a of [0, 2]) want(m[a].minus(est[a] / 2), 0.08);

      for (const w of p.place) {
        if (!('of' in w)) continue;
        const q = this.by.get(w.of)!, Q = this.vars[q], many = items[q].part.count > 1;
        const flank = (a: number, side: number, only?: number): void => {
          for (let j = 0; j < n; j++) {
            if (only !== undefined && Math.sign(pat.k[0][j]) !== only) continue;
            const c = this.mid(i, a, j), face = side > 0 ? this.hi(q, a) : this.lo(q, a);
            rows.push(side > 0 ? face.minus(c) : c.minus(face));
            // Sitting on the face, not sunk into it.
            const sunk = side > 0 ? face.minus(c.minus(s[a].times(0.5))) : c.plus(s[a].times(0.5)).minus(face);
            want(sunk.minus(LAP), 1.2, 0.5);
          }
        };
        const over = (axes: number[], weight = 0.35): void => {
          for (const a of axes) {
            if (!off[a] || n > 1) want(m[a].minus(Q.m[a]), a === 1 ? 0.1 : 0.4);
            // The small ones stay over the big one.
            const [in_, out] = many && n === 1 ? [q, i] : [i, q];
            if (many !== n > 1) { want(this.hi(in_, a).minus(this.hi(out, a)), weight, 0); want(this.lo(out, a).minus(this.lo(in_, a)), weight, 0); }
          }
        };
        if (w.word === 'above') { flank(1, 1); over([0, 2]); }
        else if (w.word === 'below') { flank(1, -1); over([0, 2]); }
        else if (w.word === 'right') { flank(0, 1); over([1, 2]); }
        else if (w.word === 'left') { flank(0, -1); over([1, 2]); }
        else if (w.word === 'front') { flank(2, 1); over([0, 1]); }
        else if (w.word === 'back') { flank(2, -1); over([0, 1]); }
        else if (w.word === 'sides') { flank(0, -1, -1); flank(0, 1, 1); over([1, 2]); }
        else if (w.word === 'inside') {
          for (let a = 0; a < 3; a++) {
            le(this.hi(i, a), this.hi(q, a).plus(bare ? 0 : PROUD)); le(this.lo(q, a), this.lo(i, a).plus(bare ? 0 : PROUD));
            want(m[a].minus(Q.m[a]), 0.2);
          }
        } else if (w.word === 'corners') {
          const mid = (a: number): Lin => this.hi(q, a).plus(this.lo(q, a)).times(0.5), span = (a: number): Lin => this.hi(q, a).minus(this.lo(q, a));
          for (const a of [0, 2]) {
            for (let j = 0; j < n; j++) {
              const side = Math.sign(pat.k[a][j]), c = this.mid(i, a, j).minus(mid(a)).times(side);
              rows.push(span(a).times(0.27).minus(c));
            }
            // Flush with its edges.
            want(this.hi(i, a).minus(this.hi(q, a)), 0.5, 0.25); want(this.lo(q, a).minus(this.lo(i, a)), 0.5, 0.25);
          }
        }
      }
    });
    // A hollow part has room for its walls.
    items.forEach((_, i) => { if (cfg.open[i]) for (let a = 0; a < 3; a++) rows.push(Lin.num(WALL * 4).minus(this.vars[i].s[a])); });
    // The object's own size: some part reaches each end.
    if (!bare) for (let a = 0; a < 3; a++) if (total[a] !== undefined) {
      this.choices.push(items.map((_, i) => ({ le: [this.lo(i, a)], cost: items[i].extra ? 0.1 : 0 })));
      this.choices.push(items.map((_, i) => ({ le: [Lin.num(total[a]! / long).minus(this.hi(i, a))], cost: items[i].extra ? 0.1 : 0 })));
    }
    const aux: { v: Lin; e: Lin }[] = [];
    for (const { e, up, down } of wants) {
      if (up > 0) aux.push({ v: Lin.of(this.root.variable(up)), e });
      if (down > 0) aux.push({ v: Lin.of(this.root.variable(down)), e: e.times(-1) });
    }
    for (const r of rows) this.root.le(r);
    for (const { v: u, e } of aux) this.root.le(e.minus(u));
  }
  /** Pairs of pieces one step apart. */
  private neighbours(k: number[][], n: number): number[][] {
    const out: number[][] = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = [0, 1, 2].map((a) => Math.abs(k[a][i] - k[a][j]));
      if (d.filter((x) => x > 1e-9).length === 1 || n <= 4) out.push([i, j]);
    }
    return out;
  }
  mid(i: number, a: number, j: number): Lin { const { m, off } = this.vars[i], k = this.cfg.patterns[i].k[a][j]; return off[a] && k !== 0 ? m[a].plus(off[a]!, k) : m[a]; }
  lo(i: number, a: number, j?: number): Lin { return this.mid(i, a, j ?? this.end(i, a, -1)).plus(this.vars[i].s[a], -0.5); }
  hi(i: number, a: number, j?: number): Lin { return this.mid(i, a, j ?? this.end(i, a, 1)).plus(this.vars[i].s[a], 0.5); }
  /** The piece furthest along an axis. */
  private end(i: number, a: number, side: number): number { const k = this.cfg.patterns[i].k[a]; let b = 0; for (let j = 1; j < k.length; j++) if (k[j] * side > k[b] * side) b = j; return b; }
  box(i: number, j: number, x: ArrayLike<number>): Box { return { lo: [0, 1, 2].map((a) => this.lo(i, a, j).at(x)), hi: [0, 1, 2].map((a) => this.hi(i, a, j).at(x)) }; }

  /** Every way part p can touch part q. */
  ways(p: number, q: number): Rows[] {
    const { items, cfg } = this, P = items[p], Q = items[q], np = P.part.count, nq = Q.part.count, out: Rows[] = [];
    const least = (it: Item): number => Math.min(...(['width', 'height', 'depth', 'thick'] as const).map((k) => (it.part.size[k] ?? Infinity) / this.long), it.part.size.long === undefined ? LEAST : Math.min(LEAST, it.part.size.long / this.long / 2));
    const lap = Math.min(LAP, least(P) / 3, least(Q) / 3), deep = Math.min(0.03, least(P) * 0.6, least(Q) * 0.6);
    const pairs: { name: string; of: (i: number) => number[]; cost: number }[] = [{ name: 'all', of: () => spread(nq).map((_, j) => j), cost: 0 }];
    if (np > 1 && nq > 1) {
      if (np === nq) pairs.push({ name: 'each', of: (i) => [i], cost: 0.05 });
      else if (np % nq === 0) { pairs.push({ name: 'mod', of: (i) => [i % nq], cost: 0.08 }); pairs.push({ name: 'div', of: (i) => [Math.floor((i * nq) / np)], cost: 0.08 }); }
      else if (nq % np === 0) { pairs.push({ name: 'mod', of: (i) => spread(nq).map((_, j) => j).filter((j) => j % np === i), cost: 0.08 }); pairs.push({ name: 'div', of: (i) => spread(nq).map((_, j) => j).filter((j) => Math.floor((j * np) / nq) === i), cost: 0.08 }); }
    }
    const said = (a: number, side: number): number => {
      // The spec's own word for the two says where they meet.
      const word = [['right', 'left'], ['above', 'below'], ['front', 'back']][a][side > 0 ? 0 : 1], against = [['left', 'right'], ['below', 'above'], ['back', 'front']][a][side > 0 ? 0 : 1];
      let related = false;
      for (const w of P.part.place) if ('of' in w && w.of === Q.part.role) { related = true; if (w.word === word || (w.word === 'sides' && a === 0)) return 0; if (w.word === 'inside' && !cfg.open[q]) return a === 2 && side > 0 ? 0 : 0.1; if (w.word === 'corners') return a === 1 ? 0 : 0.3; }
      for (const w of Q.part.place) if ('of' in w && w.of === P.part.role) { related = true; if (w.word === against) return 0; }
      return related ? 0.6 : P.extra || Q.extra ? 0.1 : a === 1 ? 0.3 : 0.4;
    };
    for (const pair of pairs) {
      for (let a = 0; a < 3; a++) for (const side of [1, -1, 0]) {
        // Side 0: between q's pieces, or round them: each meets the face turned to it.
        const kp = cfg.patterns[p].k[a], kq = cfg.patterns[q].k[a];
        if (side === 0 && !(kp.some((x) => x !== 0) || kq.some((x) => x !== 0))) continue;
        for (const flush of [true, false]) {
          const le: Lin[] = [];
          let ok = true;
          for (let i = 0; i < np && ok; i++) for (const j of pair.of(i)) {
            const s = side || Math.sign(kp[i] - kq[j]);
            if (!s) { ok = false; break; }
            const face = s > 0 ? this.hi(q, a, j) : this.lo(q, a, j), near = s > 0 ? this.lo(p, a, i) : this.hi(p, a, i), away = s > 0 ? this.hi(p, a, i) : this.lo(p, a, i);
            const sunk = s > 0 ? face.minus(near) : near.minus(face), out_ = s > 0 ? away.minus(face) : face.minus(away);
            le.push(Lin.num(lap).minus(sunk), Lin.num(PROUD * 0.8).minus(out_));
            if (flush) le.push(sunk.minus(lap));
            for (let b = 0; b < 3; b++) if (b !== a) le.push(this.lo(p, b, i).plus(deep).minus(this.hi(q, b, j)), this.lo(q, b, j).plus(deep).minus(this.hi(p, b, i)));
          }
          if (ok) out.push({ le, cost: said(a, side || 1) * (side ? 1 : 0.8) + pair.cost + (flush ? 0 : 0.12), tag: `${pair.name}${a}${side}${flush}` });
        }
      }
    }
    // Inside a hollow part: against its walls.
    if (cfg.open[q] && nq === 1 && P.part.place.some((w) => w.word === 'inside' && w.of === Q.part.role)) {
      const shut = cfg.open[q] === 'front' ? [[0, 1, 0], [0, 0, 0.12], [1, -1, 0.05], [2, -1, 0.06]] : [[1, -1, 0], [0, 0, 0.03], [2, 0, 0.06]];
      for (const [a, side, cost] of cfg.open[q] === 'front' ? [[0, 0, 0], ...shut.slice(2), [2, -1, 0.06]] : shut) {
        const le: Lin[] = [];
        for (let i = 0; i < np; i++) for (const s of side ? [side] : [-1, 1]) {
          // Into the wall, not through it.
          const past = s < 0 ? this.lo(p, a, i).minus(this.lo(q, a)) : this.hi(q, a).minus(this.hi(p, a, i));
          le.push(past.minus(WALL * 0.8), Lin.num(WALL * 0.3).minus(past));
        }
        out.push({ le, cost, tag: `wall${a}${side}` });
      }
    }
    return out;
  }
  /** What is solid of a piece: a hollow part is its walls. */
  solids(i: number, b: Box): Box[] {
    const open = this.cfg.open[i];
    return open ? walls(b, open) : [b];
  }
}

export function walls(b: Box, open: 'front' | 'top'): Box[] {
  const [x0, y0, z0] = b.lo, [x1, y1, z1] = b.hi, t = WALL, w = (lo: number[], hi: number[]): Box => ({ lo, hi });
  const out = [w([x0, y0, z0], [x0 + t, y1, z1]), w([x1 - t, y0, z0], [x1, y1, z1]), w([x0, y0, z0], [x1, y0 + t, z1]), w([x0, y0, z0], [x1, y1, z0 + t])];
  out.push(open === 'front' ? w([x0, y1 - t, z0], [x1, y1, z1]) : w([x0, y0, z1 - t], [x1, y1, z1]));
  return out;
}

/** Whether two solid boxes' surfaces meet: they overlap, and neither is wholly within the other. */
function meet(a: Box, b: Box): boolean {
  let aIn = true, bIn = true;
  for (let k = 0; k < 3; k++) {
    if (Math.min(a.hi[k], b.hi[k]) - Math.max(a.lo[k], b.lo[k]) < 1e-5) return false;
    if (a.lo[k] <= b.lo[k] || a.hi[k] >= b.hi[k]) aIn = false;
    if (b.lo[k] <= a.lo[k] || b.hi[k] >= a.hi[k]) bIn = false;
  }
  return !aIn && !bIn;
}
const volume = (b: Box): number => Math.max(0, b.hi[0] - b.lo[0]) * Math.max(0, b.hi[1] - b.lo[1]) * Math.max(0, b.hi[2] - b.lo[2]);
const shared = (a: Box, b: Box): number => volume({ lo: a.lo.map((v, k) => Math.max(v, b.lo[k])), hi: a.hi.map((v, k) => Math.min(v, b.hi[k])) });

class Queue {
  private h: Node[] = [];
  get size(): number { return this.h.length; }
  private key(n: Node): number { return n.cost + n.lp.value - 0.02 * n.depth; }
  private less(a: Node, b: Node): boolean { const x = this.key(a), y = this.key(b); return x < y - 1e-12 || (x < y + 1e-12 && a.seq < b.seq); }
  push(n: Node): void {
    const h = this.h; let i = h.push(n) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!this.less(h[i], h[p])) break; [h[i], h[p]] = [h[p], h[i]]; i = p; }
  }
  pop(): Node | undefined {
    const h = this.h, top = h[0], last = h.pop();
    if (h.length && last) {
      h[0] = last;
      for (let i = 0; ;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && this.less(h[l], h[m])) m = l; if (r < h.length && this.less(h[r], h[m])) m = r; if (m === i) break; [h[i], h[m]] = [h[m], h[i]]; i = m; }
    }
    return top;
  }
}

/** The object's longest side as far as the spec says, and a guess at the sides it does not say. */
export function scaleOf(spec: Spec): { long: number; total: (number | undefined)[]; est: number[] } {
  const total = DIMS.map((d) => spec.size[d]), known = total.filter((v) => v !== undefined) as number[];
  const floor = DIMS.map((d) => Math.max(0, ...spec.parts.map((p) => {
    const line = p.place.some((w) => w.word === 'row' && DIMS[AXES.indexOf(w.along)] === d) ? p.count : 1;
    return Math.max(p.size[d] ?? 0, p.size.thick ?? 0) * line;
  })));
  const most = Math.max(0, ...spec.parts.map((p) => p.size.long ?? 0));
  const guess = known.length ? Math.max(...known) : Math.max(...floor, most) || 1;
  const [w, h, d] = total;
  const est = [w ?? (h !== undefined ? 0.6 * h : d ?? guess), h ?? 0.7 * (w ?? d ?? guess), d ?? (w !== undefined && h !== undefined ? Math.min(w, 0.8 * h) : 0.6 * (w ?? h ?? guess))]
    .map((v, a) => (total[a] !== undefined ? v : Math.max(v, floor[a] * 1.05, a === 0 && known.length < 2 ? most : 0)));
  const long = Math.max(...est);
  return { long, total, est: est.map((v) => v / long) };
}

/** The layouts that keep the spec, plainest first. `state.spent`: the search ended for want of time, not of ways. */
export function* layouts(spec: Spec, o: LayoutOptions = {}, state: { spent: boolean; nodes: number } = { spent: false, nodes: 0 }): Generator<Layout> {
  const { long, total, est } = scaleOf(spec), bare = !!o.bare, nodes = o.nodes ?? 4000;
  const items: Item[] = spec.parts.map((part) => ({ part, hint: hintOf(part.role) }));
  for (const [i, e] of (o.extras ?? []).entries()) items.push({ part: { role: `\u0000extra ${i}`, count: 1, color: 'gray', size: {}, place: [] }, hint: { shape: 'box' }, extra: e });
  // The ways to set the parts out, and which holders are open; the cheapest hundred or so.
  let configs: Config[] = [{ patterns: [], open: [], cost: 0 }];
  for (const it of items) {
    const inside = items.filter((q) => q.part.place.some((w) => w.word === 'inside' && w.of === it.part.role)), opens: { open: Open; cost: number }[] = [{ open: undefined, cost: 0 }];
    if (!bare && inside.length && it.part.count === 1 && !it.hint.shape) {
      const shelves = inside.some((q) => q.part.place.some((w) => w.word === 'row' && w.along === 'y'));
      if (it.hint.open === 'top') opens.unshift({ open: 'top', cost: -0.3 });
      if (shelves || it.hint.open === 'front') opens.unshift({ open: 'front', cost: shelves ? -0.4 : -0.2 });
    }
    const next: Config[] = [];
    for (const c of configs) for (const p of patternsOf(it.part)) for (const h of opens) next.push({ patterns: [...c.patterns, p], open: [...c.open, h.open], cost: c.cost + p.cost + h.cost });
    configs = next.sort((a, b) => a.cost - b.cost).slice(0, 120);
  }
  const queue = new Queue();
  let seq = 0;
  for (const cfg of configs) {
    const model = new Model(items, cfg, long, total, est, bare);
    if (model.root.solve()) queue.push({ lp: model.root, model, cost: cfg.cost, open: model.choices, used: new Set(), depth: 0, seq: seq++ });
  }
  const holds = (ways: Rows, x: Float64Array): boolean => ways.le.every((e) => e.at(x) <= 1e-7);
  for (let node = queue.pop(); node; node = queue.pop()) {
    if (state.nodes >= nodes || (o.until !== undefined && performance.now() > o.until)) { state.spent = true; return; }
    state.nodes++;
    const { model, lp } = node, x = lp.values(model.count);
    let choice: Choice | undefined, rest = node.open, used = node.used;
    for (const [i, c] of node.open.entries()) {
      const least = Math.min(...c.map((w) => w.cost));
      if (c.some((w) => w.cost <= least + 1e-9 && holds(w, x))) continue;
      choice = c; rest = node.open.filter((_, j) => j !== i);
      break;
    }
    const boxes = model.items.map((it, i) => Array.from({ length: it.part.count }, (_, j) => model.box(i, j, x)));
    if (!choice && !bare) {
      const next = joining(model, boxes, used) ?? parting(model, boxes, used);
      if (next) { if (!next.ways.length) continue; choice = next.ways; used = new Set(used).add(next.key); }
    }
    if (!choice) {
      yield { long, cost: node.cost + lp.value, parts: model.items.map((it, i) => ({ part: i, boxes: boxes[i], open: model.cfg.open[i], hint: it.hint, extra: it.extra })) };
      continue;
    }
    for (const way of choice) {
      const child = lp.copy();
      for (const e of way.le) child.le(e);
      if (child.solve()) queue.push({ lp: child, model, cost: node.cost + way.cost, open: rest, used, depth: node.depth + 1, seq: seq++ });
    }
  }
}

/** If the object is in separate pieces, the ways to join one of them on. */
function joining(model: Model, boxes: Box[][], used: Set<string>): { ways: Rows[]; key: string } | undefined {
  const list = boxes.flatMap((b, i) => b.map((box, j) => ({ i, j, solid: model.solids(i, box) }))), root = list.map((_, k) => k);
  const find = (k: number): number => { while (root[k] !== k) k = root[k] = root[root[k]]; return k; };
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) if (find(a) !== find(b) && list[a].solid.some((s) => list[b].solid.some((t) => meet(s, t)))) root[find(b)] = find(a);
  const groups = new Map<number, number[]>();
  list.forEach((_, k) => { const r = find(k); groups.set(r, [...(groups.get(r) ?? []), k]); });
  if (groups.size === 1) return undefined;
  // The smallest loose piece is joined to something outside it.
  const loose = [...groups.values()].sort((a, b) => a.length - b.length || b[0] - a[0])[0], mine = new Set(loose.map((k) => list[k].i));
  const ways: Rows[] = [], key = `join ${[...mine].join()} ${used.size}`;
  for (const p of mine) model.items.forEach((_, q) => {
    if (q === p) {
      // Pieces of one part, each touching the next.
      const pat = model.cfg.patterns[p], along = [0, 1, 2].filter((a) => pat.k[a].some((v) => v !== 0));
      if (along.length === 1 && !pat.ring) { const a = along[0], gap = model.vars[p].s[a].minus(model.vars[p].off[a]!); ways.push({ le: [gap.minus(LAP), gap.minus(LAP).times(-1)], cost: 0.5 }); }
      return;
    }
    if (mine.has(q) && !list.some((o, k) => o.i === q && !loose.includes(k))) return;
    ways.push(...model.ways(p, q), ...model.ways(q, p));
  });
  if (used.size > 24) return { ways: [], key };
  return { ways, key };
}

/** Two parts in the same place, though nothing says one is inside the other: move them apart, or let them be at a price. */
function parting(model: Model, boxes: Box[][], used: Set<string>): { ways: Rows[]; key: string } | undefined {
  const { items } = model, inside = (p: number, q: number): boolean => items[p].part.place.some((w) => w.word === 'inside' && w.of === items[q].part.role);
  for (let p = 0; p < items.length; p++) for (let q = p + 1; q < items.length; q++) {
    const key = `part ${p} ${q}`;
    if (used.has(key) || ((inside(p, q) || inside(q, p)) && !model.cfg.open[p] && !model.cfg.open[q])) continue;
    if (inside(p, q) || inside(q, p)) continue;
    let most = 0;
    for (const a of boxes[p]) for (const b of boxes[q]) {
      let v = 0;
      for (const s of model.solids(p, a)) for (const t of model.solids(q, b)) v = Math.max(v, shared(s, t));
      most = Math.max(most, v / Math.min(volume(a), volume(b)));
    }
    if (most < 0.3) continue;
    const ways: Rows[] = [{ le: [], cost: 2 }];
    for (let a = 0; a < 3; a++) ways.push({ le: [model.hi(p, a).minus(LAP).minus(model.lo(q, a))], cost: 0 }, { le: [model.hi(q, a).minus(LAP).minus(model.lo(p, a))], cost: 0 });
    return { ways, key };
  }
  return undefined;
}

/** Why no layout keeps the spec: the first field without which one does. Nothing when the spec can be kept. */
export function clash(spec: Spec, until?: number): { field: string; why: string } | undefined {
  const can = (s: Spec): boolean => { const st = { spent: false, nodes: 0 }; for (const _ of layouts(s, { bare: true, nodes: 1500, until }, st)) return true; return st.spent; };
  if (can(spec)) return undefined;
  const m = (v: number): string => `${Number(v.toPrecision(6))} m`;
  const but = (i: number, part: Partial<Part>): Spec => ({ ...spec, parts: spec.parts.map((p, j) => (j === i ? { ...p, ...part } : p)) });
  // The last part that can be blamed: it is said against what came before it.
  for (let i = spec.parts.length - 1; i >= 0; i--) {
    const p = spec.parts[i];
    for (const k of ['height', 'width', 'depth', 'thick', 'long'] as const) if (p.size[k] !== undefined) {
      const size = { ...p.size }; delete size[k];
      if (can(but(i, { size }))) return { field: `parts[${i}].size.${k}`, why: `${m(p.size[k]!)} does not fit: with its places and the other sizes there is no room for it` };
    }
  }
  for (let i = spec.parts.length - 1; i >= 0; i--) if (spec.parts[i].count > 1 && can(but(i, { count: spec.parts[i].place.some((w) => w.word === 'corners') ? 4 : spec.parts[i].place.some((w) => w.word === 'sides') ? 2 : 1 }))) return { field: `parts[${i}].count`, why: `${spec.parts[i].count} do not fit: with their places and the other sizes there is no room for them` };
  for (let i = spec.parts.length - 1; i >= 0; i--) for (let k = spec.parts[i].place.length - 1; k >= 0; k--) {
    const w = spec.parts[i].place[k];
    if (can(but(i, { place: spec.parts[i].place.filter((_, j) => j !== k) }))) return { field: `parts[${i}].place[${k}]`, why: `'${w.word}' cannot be together with the other places and sizes` };
  }
  return { field: 'parts', why: 'the places and sizes cannot all be kept' };
}
