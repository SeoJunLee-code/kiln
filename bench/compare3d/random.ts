// Random specs that can be kept: boxes are set out first, touching, and only then said in words and
// numbers. A maker need not find the same boxes, but some answer is known to exist.
import { AXES, COLORS, DIMS, type Place, type Size, type Spec } from '../../scripts/make3d/spec.ts';

/** Numbers from a seed (mulberry32). */
function dice(seed: number): () => number {
  let a = seed | 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ROLES = ['body', 'zib', '판', 'legs', 'top', 'wheel', 'knob', 'flim', '다리', 'pole', 'stripes', 'box', 'ball', 'cone', '몸통', 'trim', 'base', '창', 'panel', 'hoop'];

type B = { lo: number[]; hi: number[] };
const union = (bs: B[]): B => ({ lo: [0, 1, 2].map((a) => Math.min(...bs.map((b) => b.lo[a]))), hi: [0, 1, 2].map((a) => Math.max(...bs.map((b) => b.hi[a]))) });

export function randomSpec(seed: number): Spec {
  const r = dice(seed), pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)], between = (a: number, b: number): number => a + (b - a) * r();
  const scale = pick([0.1, 0.5, 1, 1, 2, 5, 12]), colors = [...COLORS].sort(() => r() - 0.5), roles = [...ROLES].sort(() => r() - 0.5);
  const many = 1 + Math.floor(r() * 5), made: { role: string; boxes: B[]; place: Place[] }[] = [];
  const cube = (c: number[], s: number[]): B => ({ lo: c.map((v, a) => v - s[a] / 2), hi: c.map((v, a) => v + s[a] / 2) });
  made.push({ role: roles[0], boxes: [cube([0, 0, 0], [between(0.25, 1), between(0.25, 1), between(0.2, 0.8)])], place: [] });
  for (let k = 1; k <= many; k++) {
    const ref = r() < 0.85 ? pick(made.filter((p) => p.boxes.length === 1)) : pick(made), q = union(ref.boxes), S = q.lo.map((v, a) => q.hi[a] - v), m = q.lo.map((v, a) => (v + q.hi[a]) / 2), of = ref.role;
    const word = pick(['above', 'above', 'below', 'below', 'left', 'right', 'front', 'front', 'back', 'inside', 'sides', 'corners']);
    const axis = { above: 1, below: 1, left: 0, right: 0, front: 2, back: 2 }[word] ?? -1, sign = word === 'above' || word === 'right' || word === 'front' ? 1 : -1;
    const place: Place[] = [], boxes: B[] = [], some = r();
    if (word === 'corners') {
      const s = [S[0] * between(0.08, 0.3), between(0.05, 0.5), S[2] * between(0.08, 0.3)], down = r() < 0.7 ? -1 : 1;
      for (const x of [-1, 1]) for (const z of [-1, 1]) boxes.push(cube([m[0] + (x * (S[0] - s[0])) / 2, m[1] + (down * (S[1] + s[1])) / 2, m[2] + (z * (S[2] - s[2])) / 2], s));
      if (r() < 0.6) place.push({ word: down < 0 ? 'below' : 'above', of });
      place.push({ word: 'corners', of });
    } else if (word === 'sides') {
      const s = [between(0.04, 0.3), S[1] * between(0.2, 1), S[2] * between(0.2, 1)];
      for (const x of [-1, 1]) boxes.push(cube([m[0] + (x * (S[0] + s[0])) / 2, m[1], m[2]], s));
      place.push({ word: 'sides', of });
    } else {
      const inside = word === 'inside', face = inside ? 2 : axis, side = inside ? 1 : sign, u = [0, 1, 2].filter((a) => a !== face);
      const n = some < 0.45 ? 1 : 2 + Math.floor(r() * 5), ring = n > 2 && r() < 0.45, along = pick(u), s = [0, 0, 0], d = inside ? S[face] * between(0.2, 0.8) : between(0.03, 0.5);
      const at = (c: number[]): B => cube(c, s), c = [...m];
      s[face] = d; c[face] = side > 0 ? q.hi[face] + (inside ? -d / 2 : d / 2) : q.lo[face] - d / 2;
      if (n === 1) { for (const a of u) s[a] = S[a] * between(0.15, 1); boxes.push(at(c)); }
      else if (ring) {
        const t0 = pick([0, Math.PI / 2, Math.PI / n]), R = Math.min(S[u[0]], S[u[1]]) * between(0.25, 0.38), w = Math.min(S[u[0]], S[u[1]]) * between(0.06, 0.2);
        for (const a of u) s[a] = w;
        for (let i = 0; i < n; i++) { const p = [...c]; p[u[0]] += R * Math.cos(t0 + (2 * Math.PI * i) / n); p[u[1]] += R * Math.sin(t0 + (2 * Math.PI * i) / n); boxes.push(at(p)); }
      } else {
        const other = u.find((a) => a !== along)!;
        s[along] = (S[along] / n) * between(0.2, 0.85); s[other] = S[other] * between(0.1, 1);
        const step = (S[along] - s[along]) / (n - 1);
        for (let i = 0; i < n; i++) { const p = [...c]; p[along] = q.lo[along] + s[along] / 2 + i * step; boxes.push(at(p)); }
      }
      place.push({ word: word as 'above', of });
      if (n > 1 && r() < 0.9) place.push(ring ? { word: 'ring', about: AXES[face] } : { word: 'row', along: AXES[along] });
    }
    made.push({ role: roles[k], boxes, place });
  }
  const all = union(made.flatMap((p) => p.boxes)), long = Math.max(...all.lo.map((v, a) => all.hi[a] - v)), k = scale / long;
  const round = (v: number): number => Number((v * k).toPrecision(3)), sizes = (s: number[], odds: number, most: number): Size => {
    const out: Size = {};
    for (const a of [0, 1, 2].sort(() => r() - 0.5)) if (r() < odds && Object.keys(out).length < most) out[DIMS[a]] = round(s[a]);
    return out;
  };
  const size: Size = {}, whole = all.lo.map((v, a) => all.hi[a] - v);
  DIMS.forEach((d, a) => { if (r() < [0.9, 0.95, 0.4][a]) size[d] = round(whole[a]); });
  const parts = made.map((p, i) => {
    const s = p.boxes[0].lo.map((v, a) => p.boxes[0].hi[a] - v);
    let own: Size = sizes(s, 0.4, 2);
    if (r() < 0.3) own = r() < 0.6 ? { thick: round(Math.min(...s)) } : { long: round(Math.max(...s)) };
    return { role: p.role, count: p.boxes.length, color: colors[i], ...(Object.keys(own).length ? { size: own } : {}), ...(p.place.length ? { place: p.place } : {}) };
  });
  return { name: `thing ${seed}`, size, parts: r() < 0.5 ? parts : parts.sort(() => r() - 0.5) } as unknown as Spec;
}
