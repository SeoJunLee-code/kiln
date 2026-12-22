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

/** `k`: per axis, each piece's step from the part's middle. `turn`: the pieces whose two sides in the ring's plane are swapped, so that each points outward. */
interface Pattern { k: number[][]; cost: number; cap?: [number, number]; ring?: [number, number]; turn?: boolean[]; like?: number }
interface Item { part: Part; hint: Hint; extra?: Extra }
/** `say` works the rows out when they are wanted: most ways are never looked at. */
interface Rows { le: Lin[]; say?: () => Lin[]; cost: number; tag?: string }
interface Config { patterns: Pattern[]; open: Open[]; cost: number }

/** Rows once each: the pieces of a line give the same row many times. */
function once(rows: Lin[]): Lin[] {
  const seen = new Set<string>();
  return rows.filter((e) => {
    if (!e.k.size) return e.c > 1e-9;
    let key = e.c.toFixed(10);
    for (const v of [...e.k.keys()].sort((a, b) => a - b)) key += `,${v}:${e.k.get(v)!.toFixed(10)}`;
    return !seen.has(key) && !!seen.add(key);
  });
}
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
const spread = (n: number): number[] => Array.from({ length: n }, (_, i) => i - (n - 1) / 2);
const zero = (n: number): number[] => new Array<number>(n).fill(0);

/** `n` pieces in rows of `cols`: each one's step across and down. */
const grid = (n: number, cols: number): [number[], number[]] => {
  const u = spread(cols), v = spread(Math.ceil(n / cols)).reverse();
  return [Array.from({ length: n }, (_, i) => u[i % cols]), Array.from({ length: n }, (_, i) => v[Math.floor(i / cols)])];
};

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
      // Four at the points of a cross may each point outward, as blades and fins do.
      if (n === 4 && p.size[DIMS[u]] === undefined && p.size[DIMS[v]] === undefined && ku.some((c) => c === 1)) out.push({ ...o, turn: kv.map((c) => Math.abs(c) > 0.5), cost: axes[0] === 1 && !/\b(fins?|wings?|blades?|vanes?|petals?|arms?|buttress(es)?)\b|날개|꽃잎|팔$|지느러미/i.test(p.role) ? 0.15 : -0.1 });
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
    const out = [at(half, zero(n), k, 0), at(half, k, zero(n), 0.02)];
    if (m >= 4) { const [u, v] = grid(m, Math.ceil(Math.sqrt(m))), both = (c: number[]): number[] => Array.from({ length: n }, (_, i) => c[i % m]); out.push(at(half, both(v), both(u), 0.03)); }
    return out;
  }
  if (n === 1) return [at([0], [0], [0], 0)];
  // Several, and no word on how: a line, or for four and more a grid.
  const upright = has('front') || has('back') || has('inside'), flank = has('left') || has('right');
  const costs = upright ? [0, 0.05, 0.3] : flank ? [0.3, 0.05, 0] : [0, 0.25, 0.1];
  const out = [0, 1, 2].map((a) => along(a, spread(n), costs[a]));
  if (n >= 4) for (const cols of new Set([Math.ceil(n / 2), Math.ceil(Math.sqrt(n)), 2])) {
    // As even as it can be: full rows before a short one, and long rows before short ones up to a square.
    const [u, v] = grid(n, cols), cost = (n % cols ? 0.1 : 0) + (n > 10 && cols === Math.ceil(n / 2) ? 0.05 : 0);
    out.push(upright ? at(u, v, zero(n), 0.02 + cost) : flank ? at(zero(n), v, u, 0.02 + cost) : at(u, zero(n), v, -0.02 + cost));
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
  // Twice: a part on another is sized by it, wherever in the list that one is.
  let out0: number[][] = [];
  const round = (): number[][] => items.map((it, i) => {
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
      const on = p.place.map((w) => ('of' in w && ['front', 'back', 'left', 'right', 'inside'].includes(w.word) ? by.get(w.of)! : -1)).find((q) => q >= 0);
      const its = on === undefined ? est[a] : Math.min(est[a], items[on].part.size[DIMS[a]] !== undefined ? items[on].part.size[DIMS[a]]! / long : out0[on]?.[a] ?? est[a]);
      if (has('inside')) v = its * (n > 1 ? 1 : it.hint.open || items[on!].hint.open === 'top' ? 0.94 : 0.55);
      if ((has('front') || has('back')) && a < 2) v = its * (n > 1 ? 0.7 : 0.4);
      if ((has('left') || has('right')) && a > 0) v = its * 0.6;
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
    // Said one way across, the same the other way; and a pole with a thickness is that thick both ways.
    const flat = has('front') || has('back');
    if (s.width !== undefined && s.depth === undefined && !flat && !(row && (row as { along: 'x' }).along === 'x' && it.hint.build !== 'tall')) out[2] = Math.min(out[2], s.width / long);
    if (s.depth !== undefined && s.width === undefined) out[0] = Math.min(out[0], s.depth / long);
    if (s.thick !== undefined && it.hint.build === 'tall' && !(row && (row as { along: 'x' }).along === 'y')) out[0] = out[2] = s.thick / long;
    return out;
  });
  out0 = round(); out0 = round();
  return out0;
}

interface Vars { s: Lin[]; m: Lin[]; off: (Lin | undefined)[] }
/** A choice still open: the ways, each a set of rows and what it costs. */
type Choice = Rows[];
/** `way`: rows not yet put to `lp`, which is the node's parent's until they are. */
interface Node { lp: LP; way?: Rows; model: Model; cost: number; key: number; open: Choice[]; used: Set<string>; depth: number; seq: number }

export interface LayoutOptions {
  extras?: Extra[];
  /** Only what the spec's words and numbers ask, nothing of touching or looks: can they be together at all? */
  bare?: boolean;
  /** How far a place may be missed, in units: the contract allows 0.05. */
  loose?: number;
  /** The least a free side may be, against the usual: more, so that no piece is a crumb of the object's surface; less, so that small ones fit in small places. */
  grain?: number;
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
  readonly grain: number;
  /** Branches of it looked at so far. */
  seen = 0;
  constructor(items: Item[], cfg: Config, long: number, total: (number | undefined)[], est: number[], bare: boolean, loose: number, grain = 1) {
    this.grain = grain;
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
      const least = bare ? 1e-4 : (size.long !== undefined ? Math.min(LEAST, (size.long / long) * 0.5) : LEAST) * grain;
      // Thin both ways across, as a wire is: long enough that its surface still counts.
      const free = [0, 1, 2].filter((a) => size[DIMS[a]] === undefined), skin = 2 * (est[0] * est[1] + est[1] * est[2] + est[0] * est[2]);
      const [across, round] = free.length === 1 ? [0, 1, 2].filter((a) => a !== free[0]).reduce(([x, y], a) => [x * size[DIMS[a]]! / long, y + size[DIMS[a]]! / long], [1, 0]) : [0, 0];
      if (grain > 1 && round && !tiny) rows.push(Lin.num(Math.min(0.6 * est[free[0]], (0.0006 * skin - across) / round)).minus(s[free[0]]));
      for (let a = 0; a < 3; a++) {
        if (size[DIMS[a]] === undefined) {
          rows.push(Lin.num(size.thick !== undefined ? size.thick / long : least).minus(s[a]));
          if (size.long !== undefined) le(s[a], size.long / long);
          const w = it.hint.build === 'tall' && it.hint.shape !== 'cone' && a !== 1 ? 0.8 : size.thick !== undefined ? 0.6 : 0.35;
          want(s[a].minus(like[i][a]), w, w);
        }
        le(this.lo(i, a).times(-1), 0);
        le(this.hi(i, a), total[a] === undefined ? 2.5 : total[a]! / long);
        if (off[a]) {
          if (pat.cap?.[0] === a) le(off[a]!, pat.cap[1]);
          else rows.push(Lin.num(bare ? 1e-3 : 0.02 * Math.min(1, grain)).minus(off[a]!));
        }
      }
      if (tiny) {
        // Which side is the shortest, and which the longest. Things in a row are thin along it.
        const row = p.place.find((w) => w.word === 'row'), line = row && n > 1 ? AXES.indexOf((row as { along: 'x' }).along) : -1;
        for (const key of ['thick', 'long'] as const) if (size[key] !== undefined) {
          const t = size[key]! / long;
          if (DIMS.some((d) => size[d] === size[key])) continue;
          this.choices.push([0, 1, 2].filter((a) => size[DIMS[a]] === undefined).map((a) => ({ le: key === 'thick' ? [s[a].minus(t), ...(grain > 1 ? [0, 1, 2].filter((b) => b !== a && size[DIMS[b]] === undefined).map((b) => Lin.num(LEAST * grain).minus(s[b])) : [])] : [Lin.num(t).minus(s[a])], cost: key === 'thick' && line >= 0 && a !== line ? 0.3 : 0 })));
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
        if (pat.turn) le(s[pat.ring[1]], s[pat.ring[0]]);
      }
      // Pieces of one part next to each other: clear of each other, or joined by a hair.
      if (n > 1 && (!bare || p.place.some((w) => ['row', 'ring', 'corners', 'sides'].includes(w.word)))) {
        const near = pat.ring ? spread(n).map((_, j) => [j, (j + 1) % n]) : this.neighbours(pat.k, n);
        const seen = new Set<string>();
        for (const [i0, j0] of near) {
          const ways: Rows[] = [];
          for (let a = 0; a < 3; a++) {
            const d = Math.abs(pat.k[a][i0] - pat.k[a][j0]);
            if (d < 1e-6 || !off[a]) continue;
            const gap = this.side(i, a, i0).plus(this.side(i, a, j0)).times(0.5).minus(off[a]!.times(d));
            ways.push({ le: [gap.plus(bare ? 0 : 0.012 * Math.min(1, grain))], cost: 0, tag: `${a}:${d.toFixed(5)}` });
            if (!bare && !pat.ring) ways.push({ le: [gap.minus(LAP), gap.minus(LAP).times(-1)], cost: 0.35 });
          }
          const key = ways.map((w) => w.tag ?? '').join('|');
          if (!ways.length || seen.has(key)) continue;
          seen.add(key);
          if (!bare && !p.place.some((w) => w.word === 'row')) ways.push({ le: [], cost: 1.5 });
          this.choices.push(ways);
        }
        for (let a = 0; a < 3; a++) if (off[a] && pat.cap?.[0] !== a && pat.like === undefined) {
          // Spread out: along the thing it is on, else along the object.
          const reach = this.hi(i, a).minus(this.lo(i, a));
          want(reach.minus(est[a] * (pat.ring ? 0.95 : 0.9)), 0.3, 0.3);
        }
      }
      if (pat.like !== undefined) for (let a = 0; a < 3; a++) if (off[a]) { const o = this.vars[pat.like].off[a]!; want(m[a].minus(this.vars[pat.like].m[a]), 1); want(off[a]!.minus(o), 1.5); }
      if (pat.k.every((c) => c.every((x) => x === 0)) || n > 1) for (const a of [0, 2]) want(m[a].minus(est[a] / 2), 0.08);

      for (const w of p.place) {
        if (!('of' in w)) continue;
        const q = this.by.get(w.of)!, Q = this.vars[q], many = items[q].part.count > 1;
        const flank = (a: number, side: number, only?: number): void => {
          for (let j = 0; j < n; j++) {
            if (only !== undefined && Math.sign(pat.k[0][j]) !== only) continue;
            const c = this.mid(i, a, j), face = side > 0 ? this.hi(q, a) : this.lo(q, a);
            rows.push((side > 0 ? face.minus(c) : c.minus(face)).minus(loose));
            // Sitting on the face, not sunk into it.
            const sunk = side > 0 ? face.minus(this.lo(i, a, j)) : this.hi(i, a, j).minus(face);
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
            le(this.hi(i, a), this.hi(q, a).plus(Math.max(loose, bare ? 0 : PROUD))); le(this.lo(q, a), this.lo(i, a).plus(Math.max(loose, bare ? 0 : PROUD)));
            want(m[a].minus(Q.m[a]), 0.2);
          }
          // Bands up a solid part go all the way round it.
          if (!cfg.open[q] && p.place.some((v) => v.word === 'row' && v.along === 'y')) for (const a of [0, 2]) if (size[DIMS[a]] === undefined) want(Q.s[a].plus(2 * PROUD).minus(s[a]), 0.6);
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
    const edge = (i: number): number => (items[i].extra ? 0.1 : items[i].part.place.some((w) => w.word === 'inside') ? 0.4 : 0);
    if (!bare) for (let a = 0; a < 3; a++) if (total[a] !== undefined) {
      this.choices.push(items.map((_, i) => ({ le: [this.lo(i, a)], cost: edge(i) })));
      this.choices.push(items.map((_, i) => ({ le: [Lin.num(total[a]! / long).minus(this.hi(i, a))], cost: edge(i) })));
    }
    // The same want said for each piece of a line is one want.
    const aux: { v: Lin; e: Lin }[] = [], met = new Set<string>();
    for (const { e, up, down } of wants) {
      const key = `${up} ${down} ${e.c.toFixed(9)} ${[...e.k].sort((a, b) => a[0] - b[0]).map(([v, k]) => `${v}:${k.toFixed(9)}`).join()}`;
      if (met.has(key)) continue;
      met.add(key);
      if (up > 0) aux.push({ v: Lin.of(this.root.variable(up)), e });
      if (down > 0) aux.push({ v: Lin.of(this.root.variable(down)), e: e.times(-1) });
    }
    for (const r of once(rows)) this.root.le(r);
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
  /** A piece's size along an axis: its part's, or for one that is turned the other side of it. */
  side(i: number, a: number, j: number): Lin {
    const { ring, turn } = this.cfg.patterns[i];
    return this.vars[i].s[turn?.[j] && ring ? (a === ring[0] ? ring[1] : a === ring[1] ? ring[0] : a) : a];
  }
  mid(i: number, a: number, j: number): Lin { const { m, off } = this.vars[i], k = this.cfg.patterns[i].k[a][j]; return off[a] && k !== 0 ? m[a].plus(off[a]!, k) : m[a]; }
  lo(i: number, a: number, j = this.end(i, a, -1)): Lin { return this.mid(i, a, j).plus(this.side(i, a, j), -0.5); }
  hi(i: number, a: number, j = this.end(i, a, 1)): Lin { return this.mid(i, a, j).plus(this.side(i, a, j), 0.5); }
  /** The pieces that speak for all: what holds, in straight-line rules, for both ends of a line holds between them. */
  private ends(i: number): number[] {
    const { k, ring } = this.cfg.patterns[i], n = k[0].length, along = k.filter((c) => c.some((x) => x !== 0));
    if (ring || along.length !== 1 || n < 3) return Array.from({ length: n }, (_, j) => j);
    return [along[0].indexOf(Math.min(...along[0])), along[0].indexOf(Math.max(...along[0]))];
  }
  /** The piece furthest along an axis. */
  private end(i: number, a: number, side: number): number { const k = this.cfg.patterns[i].k[a]; let b = 0; for (let j = 1; j < k.length; j++) if (k[j] * side > k[b] * side) b = j; return b; }
  box(i: number, j: number, x: ArrayLike<number>): Box { return { lo: [0, 1, 2].map((a) => this.lo(i, a, j).at(x)), hi: [0, 1, 2].map((a) => this.hi(i, a, j).at(x)) }; }

  /** Every way part p can touch part q. */
  ways(p: number, q: number, mirrored = false): Rows[] {
    const { items, cfg } = this, P = items[p], Q = items[q], np = P.part.count, nq = Q.part.count, out: Rows[] = [];
    const least = (it: Item): number => Math.min(...(['width', 'height', 'depth', 'thick'] as const).map((k) => (it.part.size[k] ?? Infinity) / this.long), (it.part.size.long === undefined ? LEAST : Math.min(LEAST, it.part.size.long / this.long / 2)) * this.grain);
    const lap = Math.min(LAP, least(P) / 3, least(Q) / 3), deep = Math.min(0.03, least(P) * 0.6, least(Q) * 0.6);
    const pairs: { name: string; only?: number; of: (i: number) => number[]; cost: number }[] = [{ name: 'all', of: () => spread(nq).map((_, j) => j), cost: 0 }];
    if (np > 1 && nq > 1) {
      if (np === nq) pairs.push({ name: 'each', of: (i) => [i], cost: 0.05 });
      else if (np % nq === 0) { pairs.push({ name: 'mod', of: (i) => [i % nq], cost: 0.08 }); pairs.push({ name: 'div', of: (i) => [Math.floor((i * nq) / np)], cost: 0.08 }); }
      else if (nq % np === 0) { pairs.push({ name: 'mod', of: (i) => spread(nq).map((_, j) => j).filter((j) => j % np === i), cost: 0.08 }); pairs.push({ name: 'div', of: (i) => spread(nq).map((_, j) => j).filter((j) => Math.floor((j * np) / nq) === i), cost: 0.08 }); }
    }
    // Or a single piece of the one against a single piece of the other: enough where the pieces of each hold together.
    if (np > 1 && nq > 1) for (const i of [0, np - 1]) for (let j = 0; j < nq; j++) pairs.push({ name: `one${i},${j}`, only: i, of: () => [j], cost: 0.3 });
    const said = (a: number, side: number): number => {
      // The spec's own word for the two says where they meet.
      const word = [['right', 'left'], ['above', 'below'], ['front', 'back']][a][side > 0 ? 0 : 1], against = [['left', 'right'], ['below', 'above'], ['back', 'front']][a][side > 0 ? 0 : 1];
      let related = false;
      for (const w of P.part.place) if ('of' in w && w.of === Q.part.role) { related = true; if (w.word === word || (w.word === 'sides' && a === 0)) return 0; if (w.word === 'inside' && !cfg.open[q]) return a === 2 && side > 0 ? 0 : a === 1 && side > 0 ? 0.3 : 0.6; if (w.word === 'corners') return a === 1 ? 0 : 0.3; }
      for (const w of Q.part.place) if ('of' in w && w.of === P.part.role) { related = true; if (w.word === against) return 0; }
      if (!related && items[p].part.count > 2 && cfg.patterns[p].ring && !cfg.patterns[p].ring!.includes(a)) return 0.6;
      return related ? 0.6 : P.extra || Q.extra ? 0.1 : a === 1 ? 0.3 : 0.4;
    };
    for (const pair of pairs) {
      for (let a = 0; a < 3; a++) for (const side of [1, -1, 0]) {
        // Side 0: between q's pieces, or round them: each meets the face turned to it.
        const kp = cfg.patterns[p].k[a], kq = cfg.patterns[q].k[a];
        if (side === 0 && !(kp.some((x) => x !== 0) || kq.some((x) => x !== 0))) continue;
        for (const flush of mirrored || pair.only !== undefined ? [mirrored ? false : true] : [true, false]) {
          const mine = pair.only !== undefined ? [pair.only] : side && pair.name === 'all' ? this.ends(p) : spread(np).map((_, k) => k), theirs = (i: number): number[] => (side && pair.name === 'all' ? this.ends(q) : pair.of(i));
          if (!side && mine.some((i) => theirs(i).some((j) => kp[i] === kq[j]))) continue;
          const say = (): Lin[] => {
          const le: Lin[] = [];
          for (const i of mine) for (const j of theirs(i)) {
            const s = side || Math.sign(kp[i] - kq[j]);
            const face = s > 0 ? this.hi(q, a, j) : this.lo(q, a, j), near = s > 0 ? this.lo(p, a, i) : this.hi(p, a, i), away = s > 0 ? this.hi(p, a, i) : this.lo(p, a, i);
            const sunk = s > 0 ? face.minus(near) : near.minus(face), out_ = s > 0 ? away.minus(face) : face.minus(away);
            le.push(Lin.num(lap).minus(sunk), Lin.num(PROUD * 0.8).minus(out_));
            if (flush) le.push(sunk.minus(lap));
            for (let b = 0; b < 3; b++) if (b !== a) le.push(this.lo(p, b, i).plus(deep).minus(this.hi(q, b, j)), this.lo(q, b, j).plus(deep).minus(this.hi(p, b, i)));
          }
          return once(le);
          };
          out.push({ le: [], say, cost: said(a, side || 1) * (side ? 1 : 0.8) + pair.cost + (flush ? 0 : 0.12), tag: `${pair.name}${a}${side}${flush}` });
        }
      }
    }
    // Set round it: each piece against the face it stands before.
    for (const [r, c] of [[p, q], [q, p]]) {
      const pat = cfg.patterns[r];
      if (!pat.ring || items[r].part.count < 3 || items[c].part.count > 1) continue;
      const le: Lin[] = [];
      for (let i = 0; i < pat.k[0].length; i++) {
        const [u, v] = pat.ring, a = Math.abs(pat.k[u][i]) >= Math.abs(pat.k[v][i]) ? u : v, s = Math.sign(pat.k[a][i]);
        const sunk = s > 0 ? this.hi(c, a).minus(this.lo(r, a, i)) : this.hi(r, a, i).minus(this.lo(c, a)), past = s > 0 ? this.hi(r, a, i).minus(this.hi(c, a)) : this.lo(c, a).minus(this.lo(r, a, i));
        le.push(Lin.num(lap).minus(sunk), Lin.num(PROUD * 0.8).minus(past));
        for (let b = 0; b < 3; b++) if (b !== a) le.push(this.lo(r, b, i).plus(deep).minus(this.hi(c, b)), this.lo(c, b).plus(deep).minus(this.hi(r, b, i)));
      }
      out.push({ le, cost: items[r].part.place.some((w) => 'of' in w) ? 0.5 : 0, tag: `round${r}` });
      break;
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
  /** The axis of the face two parts both stand on, if the spec puts them on one. */
  sameFace(p: number, q: number): number | undefined {
    const on = (i: number): string[] => this.items[i].part.place.flatMap((w) => ('of' in w && ['above', 'below', 'front', 'back', 'left', 'right'].includes(w.word) ? [`${w.word} ${w.of}`] : []));
    const both = on(p).find((w) => on(q).includes(w));
    return both === undefined ? undefined : { a: 1, b: both.startsWith('below') ? 1 : 2, f: 2, l: 0, r: 0 }[both[0]];
  }
  /** The pieces of a ring clear of what stands in its middle. */
  around(r: number, c: number): Rows | undefined {
    const pat = this.cfg.patterns[r];
    if (!pat.ring || this.items[r].part.count < 3 || this.items[c].part.count > 1) return undefined;
    return { cost: 0, le: pat.k[0].map((_, i) => {
      const [u, v] = pat.ring!, a = Math.abs(pat.k[u][i]) >= Math.abs(pat.k[v][i]) ? u : v;
      return pat.k[a][i] > 0 ? this.hi(c, a).minus(LAP).minus(this.lo(r, a, i)) : this.hi(r, a, i).minus(LAP).minus(this.lo(c, a));
    }) };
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
  private less(a: Node, b: Node): boolean { const x = a.key, y = b.key; return x < y - 1e-12 || (x < y + 1e-12 && a.seq < b.seq); }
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
  const est = [w ?? (h !== undefined ? (floor[0] ? 0 : Math.min(d ?? Infinity, 0.6 * h)) : d ?? guess), h ?? 0.7 * (w ?? d ?? guess), d ?? (h === undefined ? 0.6 * (w ?? guess) : w === undefined && floor[0] ? Math.min(floor[0] * 1.05, 0.8 * h) : w === undefined ? 0.6 * h : Math.min(w, 0.8 * h))]
    .map((v, a) => (total[a] !== undefined ? v : Math.max(v, floor[a] * 1.05, a === 0 && w === undefined ? Math.min(most, h ?? most) : 0)));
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
    if (!bare && inside.length && it.part.count === 1 && (!it.hint.shape || it.hint.open)) {
      const shelves = inside.some((q) => q.hint.build === 'flat' && q.part.place.some((w) => w.word === 'row' && w.along === 'y'));
      const onto = (w: string): boolean => items.some((q) => q.part.place.some((x) => x.word === w && 'of' in x && x.of === it.part.role));
      if (it.hint.open === 'top' && !onto('above')) opens.unshift({ open: 'top', cost: -0.3 });
      if ((shelves || it.hint.open === 'front') && !onto('front')) opens.unshift({ open: 'front', cost: shelves ? -0.4 : -0.2 });
    }
    // As many as the thing they are on, and no word on how: one to each of its pieces.
    const n = it.part.count, on = it.part.place.map((w) => ('of' in w ? items.findIndex((q) => q.part.role === w.of) : -1)).filter((q) => q >= 0 && items[q].part.count === n);
    const loose = n > 1 && !it.part.place.some((w) => ['row', 'ring', 'corners', 'sides'].includes(w.word));
    const ways = [...patternsOf(it.part), ...(loose ? on.map((q) => ({ k: [zero(n), zero(n), zero(n)], cost: -0.3, like: q })) : [])];
    const next: Config[] = [];
    for (const c of configs) for (const p of ways) for (const h of opens) next.push({ patterns: [...c.patterns, p], open: [...c.open, h.open], cost: c.cost + p.cost + h.cost });
    configs = next.sort((a, b) => a.cost - b.cost).slice(0, 120);
  }
  configs = configs.filter((c) => c.patterns.every((p) => p.like === undefined || c.patterns[p.like].like === undefined))
    .map((c) => ({ ...c, patterns: c.patterns.map((p) => (p.like === undefined ? p : { ...c.patterns[p.like], cost: p.cost, like: p.like })) }));
  const queue = new Queue();
  let seq = 0;
  // The cheapest first, something for being further along (more, the longer nothing is found), and a way of setting out that has been
  // looked at long without an answer gives room to the others.
  const add = (n: Omit<Node, 'key' | 'seq'>): void => queue.push({ ...n, key: n.cost + n.lp.value - Math.min(0.3, 0.02 + 0.0005 * state.nodes) * n.depth + 0.004 * n.model.seen, seq: seq++ });
  for (const cfg of configs) {
    const model = new Model(items, cfg, long, total, est, bare, o.loose ?? 0, o.grain);
    if (model.root.solve()) add({ lp: model.root, model, cost: cfg.cost, open: model.choices, used: new Set(), depth: 0 });
  }
  const holds = (ways: Rows, x: Float64Array): boolean => ways.le.every((e) => e.at(x) <= 1e-7);
  for (let node = queue.pop(); node; node = queue.pop()) {
    if (state.nodes >= nodes || (o.until !== undefined && performance.now() > o.until)) { state.spent = true; return; }
    if (node.way) {
      // Now it is worth knowing what it costs. When that is more than was thought, it waits its turn again.
      const more = node.way.say?.() ?? node.way.le, was = node.lp.value;
      if (more.some((e) => node!.lp.refuses(e))) continue;
      const lp = node.lp.copy(more.length + 2);
      for (const e of more) lp.le(e);
      if (!lp.solve()) { lp.drop(); continue; }
      if (lp.value > was + 1e-6) { queue.push({ ...node, lp, way: undefined, key: node.key + lp.value - was }); continue; }
      node.lp = lp; node.way = undefined;
    }
    state.nodes++; node.model.seen++;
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
      add({ lp, way, model, cost: node.cost + way.cost, open: rest, used, depth: node.depth + 1 });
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
    ways.push(...model.ways(p, q), ...model.ways(q, p, true));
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
    // On the same face of the same part, what counts is how much of each the other hides.
    const face = model.sameFace(p, q);
    if (face !== undefined) for (const a of boxes[p]) for (const b of boxes[q]) {
      const flat = (v: Box): Box => ({ lo: v.lo.map((x, k) => (k === face ? 0 : x)), hi: v.hi.map((x, k) => (k === face ? 1 : x)) });
      most = Math.max(most, 3 * shared(flat(a), flat(b)) / Math.min(volume(flat(a)), volume(flat(b))));
    }
    for (const a of boxes[p]) for (const b of boxes[q]) {
      let v = 0;
      for (const s of model.solids(p, a)) for (const t of model.solids(q, b)) v = Math.max(v, shared(s, t));
      most = Math.max(most, v / Math.min(volume(a), volume(b)));
    }
    if (most < 0.3) continue;
    const ways: Rows[] = [{ le: [], cost: face === undefined ? 2 : 0.5 }];
    for (const [r, c] of [[p, q], [q, p]]) { const w = model.around(r, c); if (w) ways.push(w); }
    for (let a = 0; a < 3; a++) if (a !== face) ways.push({ le: [model.hi(p, a).minus(LAP).minus(model.lo(q, a))], cost: 0 }, { le: [model.hi(q, a).minus(LAP).minus(model.lo(p, a))], cost: 0 });
    return { ways, key };
  }
  return undefined;
}

/** Why no layout keeps the spec: the first field without which one does. Nothing when the spec can be kept. */
export function clash(spec: Spec, until?: number): { field: string; why: string } | undefined {
  const can = (s: Spec): boolean => { const st = { spent: false, nodes: 0 }; for (const _ of layouts(s, { bare: true, loose: 0.045, nodes: 1500, until }, st)) return true; return st.spent; };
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
