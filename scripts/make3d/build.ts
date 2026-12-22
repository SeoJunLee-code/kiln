// From a layout to files: which pieces move as one, what holds separate pieces together, how each
// moving group goes, the GLBs and the scene. Lengths are over the object's longest side until written.
import { Planner } from './layout.ts';
import type { Layout, V3 } from './layout.ts';
import { bar, box, gap, glb, moved, round, shapeMesh } from './mesh.ts';
import type { Mesh, Node } from './mesh.ts';
import { AXES, COLORS } from './spec.ts';
import type { Color, Spec } from './spec.ts';

interface Bit { name: string; color: Color; mesh: Mesh; lo: V3; hi: V3; group: number; part: number }
interface Motion { kind: 'turn' | 'slide' | 'spin'; axis: number; sign: number; amount: number; pivot: V3 }
interface Group { part: number; piece: number; motion?: Motion }
export interface Built { files: Map<string, string | Uint8Array>; notes: string[] }

const TIGHT = 0.008;
const boundsOf = (m: Mesh): { lo: V3; hi: V3 } => {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  m.forEach((v, i) => { const a = i % 3; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v; });
  return { lo, hi };
};
const areaOf = (m: Mesh): number => {
  let s = 0;
  for (let i = 0; i < m.length; i += 9) {
    const u = [m[i + 3] - m[i], m[i + 4] - m[i + 1], m[i + 5] - m[i + 2]], v = [m[i + 6] - m[i], m[i + 7] - m[i + 1], m[i + 8] - m[i + 2]];
    s += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return s;
};
/** The glTF point v turned by `deg` about the axis through `at`. */
export const turned = (v: V3, at: V3, axis: number, deg: number): V3 => {
  const u = (axis + 1) % 3, w = (axis + 2) % 3, c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180), out = [...v] as V3;
  out[u] = at[u] + (v[u] - at[u]) * c - (v[w] - at[w]) * s; out[w] = at[w] + (v[u] - at[u]) * s + (v[w] - at[w]) * c;
  return out;
};

export function build(spec: Spec, plan: Planner, l: Layout): Built {
  const { parts } = spec, U = l.unit, notes: string[] = [];
  const neutral = (['gray', 'black', 'white', 'brown', 'green', 'blue', 'purple', 'pink', 'orange', 'yellow', 'red'] as Color[]).find((c) => !parts.some((p) => p.color === c)) ?? COLORS[0];

  // What moves as one: a part that moves (each piece by itself, unless together), and what goes with it.
  const groups: Group[] = [{ part: -1, piece: -1 }], of = new Map<string, number>(), own = parts.map((): number[] => []);
  parts.forEach((p, i) => {
    if (!p.move) return;
    const each = p.count > 1 && !p.move.together;
    for (let k = 0; k < (each ? p.count : 1); k++) { own[i].push(groups.length); groups.push({ part: i, piece: each ? k : -1 }); }
    for (let k = 0; k < p.count; k++) of.set(`${i},${k}`, own[i][each ? k : 0]);
  });
  const carrier = (i: number): number | undefined => {
    const seen = new Set<number>();
    for (let q: number | undefined = i; q !== undefined && !seen.has(q); q = plan.host[q]) { if (parts[q].move) return q; seen.add(q); }
    return undefined;
  };
  const pieces = l.pieces.flatMap((p) => {
    const h = parts[p.part].move ? undefined : carrier(p.part);
    if (h === undefined) return [p];
    const gs = own[h], n = parts[p.part].count;
    if (gs.length === 1) { of.set(`${p.part},${p.i}`, gs[0]); return [p]; }
    const at = (g: number): V3 => l.pieces.find((q) => q.part === h && q.i === groups[g].piece)!.c;
    if (n === 1) {
      // One piece that goes with several: a share of it goes with each.
      const cs = gs.map(at), a = [0, 1, 2].map((k) => Math.max(...cs.map((c) => c[k])) - Math.min(...cs.map((c) => c[k]))), k = a.indexOf(Math.max(...a));
      const order = gs.map((g, j) => ({ g, v: cs[j][k] })).sort((x, y) => x.v - y.v || x.g - y.g), w = p.s[k] / gs.length;
      return order.map(({ g }, j) => {
        const c = [...p.c] as V3, s = [...p.s] as V3;
        c[k] = p.c[k] - p.s[k] / 2 + w * (j + 0.5); s[k] = w * 0.96;
        if (j === 0) c[k] -= w * 0.02; if (j === gs.length - 1) c[k] += w * 0.02;
        of.set(`${p.part},${j}`, g);
        return { ...p, i: j, c, s };
      });
    }
    return [p];
  });
  // Pieces that go with one of several: the nearest that has room.
  parts.forEach((p, i) => {
    const h = p.move ? undefined : carrier(i);
    if (h === undefined || own[h].length < 2 || p.count === 1) return;
    const room = new Map(own[h].map((g) => [g, Math.ceil(p.count / own[h].length)])), far: [number, number, number][] = [];
    for (const q of l.pieces) if (q.part === i) for (const g of own[h]) { const c = l.pieces.find((x) => x.part === h && x.i === groups[g].piece)!.c; far.push([Math.hypot(...[0, 1, 2].map((k) => c[k] - q.c[k])), q.i, g]); }
    far.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    for (const [, k, g] of far) if (!of.has(`${i},${k}`) && room.get(g)! > 0) { of.set(`${i},${k}`, g); room.set(g, room.get(g)! - 1); }
  });

  // Each piece a hair smaller than the last, so that no two share an edge (it would be one of four faces).
  const bits: Bit[] = pieces.map((p, i) => {
    const s = p.s.map((v) => v - 1e-5 * (1 + (i % 60))) as V3, mesh = moved(shapeMesh(p.shape.k === 'blade' ? { ...p.shape, len: p.shape.len - 1e-5 * (1 + i % 60), wide: p.shape.wide - 1e-5 * (1 + i % 60) } : p.shape, s), p.c);
    return { name: `${parts[p.part].role}${parts[p.part].count > 1 ? ` ${p.i + 1}` : ''}`, color: parts[p.part].color, mesh, ...boundsOf(mesh), group: of.get(`${p.part},${p.i}`) ?? 0, part: p.part };
  });
  const total = bits.reduce((s, b) => s + areaOf(b.mesh), 0);
  let extras = 0;
  const put = (name: string, mesh: Mesh, group: number): Bit => { const b = { name, color: neutral, mesh, ...boundsOf(mesh), group, part: -1 }; bits.push(b); extras++; return b; };
  const near = (a: Bit, b: Bit): number => { for (let k = 0; k < 3; k++) if (a.lo[k] > b.hi[k] + TIGHT || b.lo[k] > a.hi[k] + TIGHT) return 1; return gap(a.mesh, b.mesh, TIGHT / 4, true).d; };
  const boxGap = (a: Bit, b: Bit): number => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, a.lo[k] - b.hi[k], b.lo[k] - a.hi[k])));
  /** A bar that holds a and b together, kept inside the object's box: the first of the ways there are that touches both. */
  const hold = (a: Bit, b: Bit, group: number): boolean => {
    const ways: { p: V3; q: V3; t: number }[] = [], apart = [0, 1, 2].filter((k) => a.lo[k] >= b.hi[k] - 1e-9 || b.lo[k] >= a.hi[k] - 1e-9);
    if (apart.length === 1) {
      // Straight across, in the middle of where they face each other.
      const k = apart[0], m = [0, 1, 2].map((j) => (Math.max(a.lo[j], b.lo[j]) + Math.min(a.hi[j], b.hi[j])) / 2) as V3, up = b.lo[k] >= a.hi[k] - 1e-9, p = [...m] as V3, q = [...m] as V3;
      p[k] = up ? a.hi[k] : a.lo[k]; q[k] = up ? b.lo[k] : b.hi[k];
      ways.push({ p, q, t: 0.028 });
    }
    const g = gap(a.mesh, b.mesh);
    ways.push({ p: g.p, q: g.q, t: 0.028 }, { p: g.p, q: g.q, t: 0.014 });
    // One within the other: from its middle straight out to the other's faces.
    if (!apart.length) for (const [x, y] of [[a, b], [b, a]]) for (const k of [0, 1, 2]) for (const up of [true, false]) {
      const m = [0, 1, 2].map((j) => (Math.max(x.lo[j], y.lo[j]) + Math.min(x.hi[j], y.hi[j])) / 2) as V3, p = [...m] as V3, q = [...m] as V3;
      p[k] = up ? x.hi[k] : x.lo[k]; q[k] = up ? y.hi[k] : y.lo[k];
      if (up ? q[k] > p[k] : q[k] < p[k]) ways.push({ p, q, t: 0.028 });
    }
    // Where their faces cross or lie close: a rod along the place.
    if (g.d < 0.03) for (const t of [0.014, 0.01]) for (const long of [0.2, 0.1, 0.05]) for (const k of [0, 1, 2]) {
      const m = [0, 1, 2].map((j) => (g.p[j] + g.q[j]) / 2), p = [...m] as V3, q = [...m] as V3;
      p[k] -= long / 2; q[k] += long / 2;
      ways.push({ p, q, t });
    }
    for (const w of ways) {
      const dir = [0, 1, 2].map((k) => w.q[k] - w.p[k]) as V3, d = Math.hypot(...dir), into = 0.006 + 1.3e-5 * (extras % 60);
      const along = d > 1e-6 ? (dir.map((v) => v / d) as V3) : ([1, 0, 0] as V3), len = d + 2 * into;
      let t = w.t + 1.7e-5 * (extras % 60);
      // Seen, and counted: a sliver under 1/2000 of the surface would not be.
      if (w === ways[0] || w.t === 0.028) while (4 * t * len + 2 * t * t < 0.0015 * total && t < 0.08) t += 0.004;
      else if (4 * t * len + 2 * t * t < 0.0008 * total) continue;
      const e0 = w.p.map((v, k) => v - along[k] * into) as V3, e1 = w.q.map((v, k) => v + along[k] * into) as V3;
      for (const e of [e0, e1]) for (let k = 0; k < 3; k++) { const h = (t / 2) * Math.min(1, Math.sqrt(Math.max(0, 1 - along[k] ** 2)) * 1.42) + 2e-4 + 1e-5 * (extras % 60); e[k] = Math.min(Math.max(e[k], h), l.size[k] - h); }
      if (Math.hypot(...e0.map((v, k) => v - e1[k])) < 0.004) continue;
      const mesh = bar(e0, e1, t);
      if (gap(mesh, a.mesh, TIGHT / 4, true).d > TIGHT || gap(mesh, b.mesh, TIGHT / 4, true).d > TIGHT) continue;
      put(`brace ${extras + 1}`, mesh, group);
      return true;
    }
    return false;
  };
  /** Joins `these` into one, adding bars where nothing touches. */
  const join = (these: number[][], group: number): void => {
    const sets = these.map((s) => [...s]), touch = new Map<string, boolean>(), far = new Map<string, number>(), given = new Set<string>();
    const meets = (x: number, y: number): boolean => { const k = `${x},${y}`; if (!touch.has(k)) touch.set(k, near(bits[x], bits[y]) <= TIGHT); return touch.get(k)!; };
    const merge = (): void => {
      for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) if (sets[i].some((x) => sets[j].some((y) => meets(x, y)))) { sets[i].push(...sets[j]); sets.splice(j, 1); j = i; }
    };
    merge();
    while (sets.length > 1) {
      let best: { d: number; x: number; y: number } | undefined;
      for (let i = 0; i < sets.length; i++) for (let j = i + 1; j < sets.length; j++) for (const x of sets[i]) for (const y of sets[j]) {
        const k = `${x},${y}`;
        if (given.has(k) || (best && boxGap(bits[x], bits[y]) >= best.d)) continue;
        if (!far.has(k)) far.set(k, gap(bits[x].mesh, bits[y].mesh).d);
        if (!best || far.get(k)! < best.d - 1e-9) best = { d: far.get(k)!, x, y };
      }
      if (!best) { notes.push(`떨어진 덩어리 ${sets.length}개를 다 잇지 못했다`); break; }
      if (!hold(bits[best.x], bits[best.y], group)) { given.add(`${best.x},${best.y}`); continue; }
      sets.push([bits.length - 1]);
      merge();
    }
  };
  // Each moving group is one thing: blades on a hub, a knob on its door.
  groups.forEach((g, gi) => {
    if (!gi) return;
    const mine = bits.map((_, i) => i).filter((i) => bits[i].group === gi), mid = l.middle[g.part];
    if (mid && g.piece < 0 && parts[g.part].count > 1) {
      const arr = pieces.filter((p) => p.part === g.part), a = AXES.indexOf(parts[g.part].place!.find((w) => w.word === 'ring')!.about!), first = arr[0];
      const reach = Math.min(...arr.map((p) => Math.hypot(...[0, 1, 2].filter((k) => k !== a).map((k) => p.c[k] - mid[k])) - (p.shape.k === 'blade' ? p.shape.len / 2 : Math.min(...[0, 1, 2].filter((k) => k !== a).map((k) => p.s[k])) / 2)));
      const wide = first.shape.k === 'blade' ? first.shape.wide : 0.05, room = Math.min(...[0, 1, 2].filter((k) => k !== a).map((k) => Math.min(mid[k], l.size[k] - mid[k]))), r = Math.min(Math.max(reach + 0.35 * wide, 0.03), 0.12, room) - 2e-5 * (1 + gi % 40), s: V3 = [2 * r, 2 * r, 2 * r], c = [...mid] as V3;
      const lo = Math.max(first.c[a] - first.s[a] * 0.62, 5e-4 + 2e-5 * (gi % 40)), hi = Math.min(first.c[a] + first.s[a] * 0.62, l.size[a] - 5e-4 - 2e-5 * (gi % 40));
      s[a] = Math.max(hi - lo, 0.01); c[a] = (lo + hi) / 2;
      put('hub', moved(round(a, s), c), gi);
      const hub = bits.length - 1;
      for (const i of mine) if (bits[i].part === g.part && near(bits[i], bits[hub]) > TIGHT) hold(bits[hub], bits[i], gi);
    }
    join(bits.map((_, i) => i).filter((i) => bits[i].group === gi).map((i) => [i]), gi);
  });
  // Then all of it, by what stands still.
  const still = groups.map((_, g) => bits.map((_, i) => i).filter((i) => bits[i].group === g));
  join([...still[0].map((i) => [i]), ...still.slice(1).filter((s) => s.length)], 0);

  const inGroup = (g: number): Bit[] => bits.filter((b) => b.group === g);
  const box3 = (bs: Bit[]): { lo: V3; hi: V3 } => ({ lo: [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.lo[k]))) as V3, hi: [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.hi[k]))) as V3 });
  groups.forEach((g, gi) => { if (gi) g.motion = motionOf(gi); });

  /** About which line, which way and how far a group goes. */
  function motionOf(gi: number): Motion {
    const g = groups[gi], i = g.part, m = parts[i].move!, a = AXES.indexOf(m.axis), mine = inGroup(gi), main = box3(mine.filter((b) => b.part === i)), ref = plan.ref[i];
    const c = [0, 1, 2].map((k) => (main.lo[k] + main.hi[k]) / 2) as V3, s = [0, 1, 2].map((k) => main.hi[k] - main.lo[k]), pivot = [...c] as V3;
    const base = ref ? box3(bits.filter((b) => b.part === ref.r)) : undefined, word = ref?.word;
    const amount = m.kind === 'slide' ? m.amount! / U : m.amount ?? 0;
    if (m.kind === 'spin') { const mid = l.middle[i]; if (mid && g.piece < 0) for (let k = 0; k < 3; k++) if (k !== a) pivot[k] = mid[k]; return { kind: 'spin', axis: a, sign: 1, amount: 0, pivot }; }
    if (m.kind === 'turn') {
      const ring = l.middle[i] && g.piece < 0;
      if (ring) { for (let k = 0; k < 3; k++) if (k !== a) pivot[k] = l.middle[i]![k]; }
      else if (a === 1) {
        // A door: on the side away from its pair, or on its left; a turntable: in the middle.
        if (word !== 'above' && word !== 'below') {
          if (s[0] >= s[2]) pivot[0] = c[0] > l.size[0] * 0.55 && (parts[i].count > 1 || word === 'right') ? (word === 'right' ? main.lo[0] : main.hi[0]) : word === 'left' ? main.hi[0] : main.lo[0];
          else pivot[2] = main.lo[2];
        }
      } else {
        const u = a === 0 ? 2 : 0, flat = s[u] > 1.2 * s[1];
        if (word === 'above') {
          pivot[1] = main.lo[1];
          // A lid lies on its hinge at the back; an arm turns where it meets what holds it.
          if (a === 0 && flat) pivot[2] = main.lo[2];
          else if (a === 2 && flat && amount > 45 && base && base.hi[0] - base.lo[0] > 0.6 * s[0]) pivot[0] = main.lo[0];
          else if (base) pivot[u] = Math.min(Math.max((base.lo[u] + base.hi[u]) / 2, main.lo[u]), main.hi[u]);
        } else if (word === 'below') pivot[1] = main.hi[1];
        else if (word === 'left' || word === 'right' || word === 'sides') { if (a === 2) pivot[0] = c[0] > l.size[0] / 2 ? main.lo[0] : main.hi[0]; }
        else if (a === 0) { if (flat) pivot[2] = main.lo[2]; else pivot[1] = word === 'inside' ? main.hi[1] : main.lo[1]; }
        else if (!flat && s[1] > 1.2 * s[0]) pivot[1] = main.lo[1];
        else if (flat && word !== 'front' && word !== 'back') pivot[0] = main.lo[0];
      }
    }
    // Which way: the one that stays above the ground and out of what stands still, then forward or up (what lies on something opens to the back).
    const rest = bits.filter((b) => b.group === 0), whole = box3(mine);
    const cost = (sign: number): number => {
      const pts: V3[] = [];
      for (const x of [whole.lo[0], whole.hi[0]]) for (const y of [whole.lo[1], whole.hi[1]]) for (const z of [whole.lo[2], whole.hi[2]]) {
        const p: V3 = [x, y, z];
        if (m.kind === 'slide') { p[a] += sign * amount; pts.push(p); } else pts.push(turned(p, pivot, a, sign * Math.min(amount, 180)));
      }
      const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
      let hit = 0;
      for (const b of rest) if (b.part >= 0) hit += [0, 1, 2].reduce((v, k) => v * Math.max(0, Math.min(hi[k], b.hi[k]) - Math.max(lo[k], b.lo[k])), 1);
      return Math.max(0, -lo[1]) * 10 + hit * 5 - (lo[2] + hi[2]) * (word === 'above' && a === 0 ? -0.05 : 0.05) - (lo[1] + hi[1]) * 0.01;
    };
    return { kind: m.kind, axis: a, sign: cost(1) <= cost(-1) ? 1 : -1, amount, pivot };
  }

  // Files: metres, the object's middle at x = z = 0 and its foot at y = 0.
  const off: V3 = [-l.size[0] / 2, 0, -l.size[2] / 2], files = new Map<string, string | Uint8Array>();
  const node = (b: Bit, by: V3): Node => ({ name: b.name, color: b.color, mesh: b.mesh.map((v, i) => (v + by[i % 3]) * U) });
  files.set('object.glb', glb(bits.map((b) => node(b, off))));
  const all = box3(bits), scene = sceneText(spec, l, U, off, all, groups, inGroup, box3);
  for (const [name, g] of scene.models) { const bs = inGroup(g), { lo, hi } = box3(bs), by = [0, 1, 2].map((k) => -(lo[k] + hi[k]) / 2) as V3; files.set(name, glb(bs.map((b) => node(b, by)))); }
  files.set('scene.kiln', scene.text);
  return { files, notes };
}

const f = (v: number): string => { const s = v.toFixed(6).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

function sceneText(spec: Spec, l: Layout, U: number, off: V3, all: { lo: V3; hi: V3 }, groups: Group[], inGroup: (g: number) => Bit[], box3: (b: Bit[]) => { lo: V3; hi: V3 }): { text: string; models: [string, number][] } {
  // In the scene y grows down: the ground is y = 0, the object above it.
  const out: string[] = [], models: [string, number][] = [];
  const W = (all.hi[0] - all.lo[0]) * U, H = (all.hi[1] - all.lo[1]) * U, D = (all.hi[2] - all.lo[2]) * U, k = Math.max(0.6, Math.max(W, H, D) / 3), far = Math.max(W + 8 * k, 1.4 * H + 4 * k);
  const at = (p: V3): V3 => [(p[0] + off[0]) * U, -(p[1] + off[1]) * U, (p[2] + off[2]) * U];
  const place = (lo: V3, hi: V3): string[] => { const a = at([lo[0], hi[1], lo[2]]); return [`  pos ${a.map(f).join(' ')}`, `  box ${[0, 1, 2].map((i) => f((hi[i] - lo[i]) * U)).join(' ')}`]; };
  const X0 = -W / 2, moves = groups.some((g) => g.motion && g.motion.kind !== 'spin');
  out.push(
    `# ${JSON.stringify(spec.name)}: walk round it to the goal.${moves ? ' Stepping on the plate sets it going.' : ''}`,
    `# Made by scripts/make3d.ts. 1 unit = 1 m, y grows down.`,
    'world hz=60 gravity=0,30', '',
    'entity floor', `  pos ${f(X0 - 5 * k)} 0 ${f(-D / 2 - 3 * k)}`, `  box ${f(W + 11 * k)} 1 ${f(D + 6 * k)}`, '  solid', '  sprite color=darkseagreen', '',
    'entity player', `  pos ${f(X0 - 3.5 * k - 0.5)} -1.6 -0.25`, '  box 0.5 1.6 0.5', '  vel', '  body', `  ctrl ${f(4 * k)} 0 xz`, '  sprite @ dodgerblue', '',
    'entity view', `  pos ${f(0.6 * k)} ${f(-0.4 * H)} 0`, '  box 0 0 0', `  eye 0 ${f(-0.4 * far)} ${f(0.75 * far + D / 2)}`, '  sky #9fb8c8 light=1', '',
    'entity goal', `  pos ${f(W / 2 + 4 * k)} -0.5 -0.5`, '  box 1 0.5 1', '  sprite color=gold', '',
  );
  if (moves) out.push('entity plate', `  pos ${f(X0 - 2.6 * k)} -0.02 ${f(-D / 2 - 3 * k)}`, `  box ${f(0.4 * k)} 0.02 ${f(D + 6 * k)}`, '  trigger player go', '  sprite color=slategray', '');
  out.push('# What it bumps into: the whole object, as one box (a trigger with no sprite is not drawn).', 'entity object_block', ...place(all.lo, all.hi), '  solid', '  trigger player bumped', '');
  const still = inGroup(0);
  if (still.length) { const b = box3(still); models.push(['body.glb', 0]); out.push('entity object', ...place(b.lo, b.hi), '  sprite mesh=body.glb', ''); }
  let told = false;
  const flat = [-1, 1, -1];   // glTF y is up, the scene's down: a turn about x or z shows the other way round.
  for (let g = 1; g < groups.length; g++) {
    const bs = inGroup(g), m = groups[g].motion!, a = AXES[m.axis], b = box3(bs), c = [0, 1, 2].map((i) => (b.lo[i] + b.hi[i]) / 2) as V3, mesh = `moving${g}.glb`, name = `object_moving${g}`;
    models.push([mesh, g]);
    const event = told || m.kind === 'spin' ? '' : ' event=moved';
    if (event) told = true;
    if (m.kind === 'slide') {
      const to = at([b.lo[0], b.hi[1], b.lo[2]])[m.axis] + (m.axis === 1 ? -1 : 1) * m.sign * m.amount * U;
      out.push(`entity ${name}`, ...place(b.lo, b.hi), `  sprite mesh=${mesh}`, `  tween pos.${a} ${f(to)} 1 on=go${event}`, '');
      continue;
    }
    const turn = m.kind === 'spin' ? [`  rot 0 ${flat[m.axis] * 270} ${a}`] : [`  rot 0 0 ${a}`, `  tween rot.angle ${f(flat[m.axis] * m.sign * m.amount)} 1 on=go${event}`];
    const d = c.map((v, i) => (i === m.axis ? 0 : v - m.pivot[i])) as V3;
    if (Math.hypot(...d) < 1e-4) { out.push(`entity ${name}`, ...place(b.lo, b.hi), `  sprite mesh=${mesh}`, ...turn, ''); continue; }
    // Turned about a line that is not its middle: carried by a hinge there.
    const p = c.map((v, i) => (i === m.axis ? v : m.pivot[i])) as V3, h = 0.01;
    out.push(`entity hinge${g}`, `  pos ${at(p).map((v) => f(v - h / 2)).join(' ')}`, `  box ${f(h)} ${f(h)} ${f(h)}`, ...turn, '');
    out.push(`entity ${name}`, ...place(b.lo, b.hi), `  parent hinge${g} ${f(d[0] * U)} ${f(-d[1] * U)} ${f(d[2] * U)}`, `  sprite mesh=${mesh}`, '');
  }
  if (moves) out.push('expect event moved by 1200');
  out.push('expect reach player goal by 1200', '');
  return { text: out.join('\n'), models };
}
