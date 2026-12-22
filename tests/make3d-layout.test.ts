// make3d's layout: every condition of a spec holds at once, measured here with plain boxes and with none of
// the contract's 5% give, for the practice specs and for specs made up from a fixed seed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { layout } from '../scripts/make3d/layout.ts';
import { writeGlb, type Solid } from '../scripts/make3d/glb.ts';
import { parseSpec, COLORS, type Part, type Place, type Spec } from '../scripts/make3d/spec.ts';
import { shape } from '../src/meshcheck.ts';

const DIM = ['width', 'height', 'depth'] as const, A3 = [0, 1, 2];
interface Box { lo: number[]; hi: number[]; c: number[]; s: number[] }
const box = (points: number[][]): Box => {
  const lo = A3.map((a) => Math.min(...points.map((p) => p[a]))), hi = A3.map((a) => Math.max(...points.map((p) => p[a])));
  return { lo, hi, c: lo.map((v, a) => (v + hi[a]) / 2), s: lo.map((v, a) => hi[a] - v) };
};
const boxOf = (s: Solid): Box => { const p = [...Float32Array.from(s.positions)]; return box(Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3))); };
const union = (l: Box[]): Box => box(l.flatMap((b) => [b.lo, b.hi]));

/** Everything about the solids that is not as the spec says. `give`: how far a place may be off, in shares of the longest side. */
function faults(spec: Spec, solids: Solid[], give = 0): string[] {
  const out: string[] = [], boxes = solids.map(boxOf), whole = union(boxes), L = Math.max(...whole.s), g = give * L + 1e-6 * L;
  const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-5 * Math.max(a, b);
  const say = (ok: boolean, what: string): void => { if (!ok) out.push(what); };
  DIM.forEach((d, a) => { if (spec.size[d] !== undefined) say(close(whole.s[a], spec.size[d]), `${d} ${whole.s[a]}`); });
  say(Math.abs(whole.lo[1]) < 1e-6 * L && Math.abs(whole.c[0]) < 1e-6 * L && Math.abs(whole.c[2]) < 1e-6 * L, 'not standing at the origin');
  const part = spec.parts.map((_, i) => boxes.filter((_, j) => solids[j].part === i));
  solids.forEach((s) => say(s.part === undefined ? !spec.parts.some((p) => p.color === s.color) : s.color === spec.parts[s.part].color, `colour ${s.color}`));
  const area = solids.map((s) => { let t = 0; for (let f = 0; f < s.triangles.length; f += 3) { const [a, b, c] = [0, 1, 2].map((k) => s.positions.slice(s.triangles[f + k] * 3, s.triangles[f + k] * 3 + 3)), u = A3.map((k) => b[k] - a[k]), v = A3.map((k) => c[k] - a[k]); t += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; } return t; });
  const total = area.reduce((a, b) => a + b, 0);
  spec.parts.forEach((p, i) => {
    const l = part[i], n = p.count, at = `${i}:`, s = p.size ?? {};
    say(l.length === n, `${at} ${l.length} pieces, not ${n}`);
    solids.forEach((o, j) => { if (o.part === i && !p.size) say(area[j] > 0.0005 * total, `${at} too small to be counted`); });
    for (const b of l) {
      DIM.forEach((d, a) => { if (s[d] !== undefined) say(close(b.s[a], s[d]), `${at} ${d} ${b.s[a]}`); });
      if (s.thick !== undefined) say(close(Math.min(...b.s), s.thick), `${at} thick ${Math.min(...b.s)}`);
      if (s.long !== undefined) say(close(Math.max(...b.s), s.long), `${at} long ${Math.max(...b.s)}`);
    }
    // Bars turned about a middle have boxes that overlap though they do not.
    const bars = n > 1 && l.some((b) => A3.some((a) => !close(b.s[a], l[0].s[a])));
    if (!bars) for (let j = 0; j < n; j++) for (let k = 0; k < j; k++) say(A3.some((a) => l[j].lo[a] > l[k].hi[a] || l[k].lo[a] > l[j].hi[a]), `${at} pieces ${k} and ${j} overlap`);
    for (const q of p.place ?? []) {
      const r = q.of === undefined ? whole : union(part[spec.parts.findIndex((o) => o.role === q.of)]), what = `${at} ${q.word} ${q.of ?? q.along ?? q.about}`;
      const c = l.map((b) => b.c), left = c.filter((v) => v[0] < r.lo[0] + g).length, right = c.filter((v) => v[0] > r.hi[0] - g).length;
      if (q.word === 'above') say(c.every((v) => v[1] > r.hi[1] - g), what);
      if (q.word === 'below') say(c.every((v) => v[1] < r.lo[1] + g), what);
      if (q.word === 'left') say(left === n, what);
      if (q.word === 'right') say(right === n, what);
      if (q.word === 'back') say(c.every((v) => v[2] < r.lo[2] + g), what);
      if (q.word === 'front') say(c.every((v) => v[2] > r.hi[2] - g), what);
      if (q.word === 'sides') say(left + right === n && Math.abs(left - right) <= n % 2, what);
      if (q.word === 'inside') say(l.every((b) => A3.every((a) => b.lo[a] >= r.lo[a] - g && b.hi[a] <= r.hi[a] + g)), what);
      if (q.word === 'corners') {
        say(c.every((v) => [0, 2].every((a) => Math.abs(v[a] - r.c[a]) > r.s[a] / 4 - g)), what);
        say(new Set(c.map((v) => `${v[0] > r.c[0]} ${v[2] > r.c[2]}`)).size === Math.min(4, n), `${what}: not at every corner`);
      }
      if (q.word === 'row' && n > 1) {
        const a = 'xyz'.indexOf(q.along!), v = c.map((u) => u[a]).sort((x, y) => x - y), d = v.slice(1).map((x, j) => x - v[j]), mean = (v[n - 1] - v[0]) / (n - 1);
        say(mean > 0.01 * L && d.every((x) => Math.abs(x - mean) <= 0.2 * mean), what);
        for (const b of A3) if (b !== a) say(Math.max(...c.map((u) => u[b])) - Math.min(...c.map((u) => u[b])) < 0.096 * L, `${what}: off the line`);
      }
      if (q.word === 'ring' && n > 1) {
        const [a, b] = A3.filter((k) => k !== 'xyz'.indexOf(q.about!)), m = [a, b].map((k) => c.reduce((t, v) => t + v[k], 0) / n);
        const d = c.map((v) => Math.hypot(v[a] - m[0], v[b] - m[1])), mean = d.reduce((x, y) => x + y, 0) / n;
        const t = c.map((v) => (Math.atan2(v[b] - m[1], v[a] - m[0]) * 180) / Math.PI).sort((x, y) => x - y);
        say(mean > 0.02 * L && d.every((x) => Math.abs(x - mean) < 0.02 * mean), what);
        say(t.every((x, j) => Math.abs((j + 1 < n ? t[j + 1] : t[0] + 360) - x - 360 / n) < 1), `${what}: angles`);
      }
    }
  });
  const near = boxes.map((_, i) => i), root = (i: number): number => (near[i] === i ? i : root(near[i]));
  boxes.forEach((a, i) => boxes.slice(0, i).forEach((b, j) => { if (A3.every((k) => a.lo[k] <= b.hi[k] + 0.001 * L && b.lo[k] <= a.hi[k] + 0.001 * L)) near[root(i)] = root(j); }));
  say(new Set(near.map((_, i) => root(i))).size === 1, 'not in one body');
  const tris = Float64Array.from(solids.flatMap((s) => { const p = Float32Array.from(s.positions); return s.triangles.flatMap((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]); }));
  for (const w of shape(tris, 'object.glb').warnings) if (w.code !== 'K375') out.push(`${w.code} ${w.msg}`);
  return out;
}

const practice = JSON.parse(readFileSync(new URL('../bench/compare3d/practice.json', import.meta.url), 'utf8'));

test('make3d layout: every practice spec, in both its numbers, meets all it says', () => {
  for (const w of practice.words) for (const k of ['spec', 'alt']) for (const attempt of [0, 1, 2]) assert.deepEqual(faults(w[k], layout(w[k], attempt)), [], `${w.id} ${k} attempt ${attempt}`);
});

/** A small seeded generator (mulberry32), so the specs are the same on every machine. */
function dice(seed: number): (n: number) => number {
  let a = seed;
  return (n) => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n); };
}
const cm = (v: number): number => Math.max(0.01, Math.round(v * 100) / 100);

export function invent(seed: number): Spec {
  const d = dice(seed), pick = <T>(l: readonly T[]): T => l[d(l.length)], colors = Object.keys(COLORS);
  const size: Spec['size'] = {}, full = [0.3 + d(20) / 10, 0.3 + d(20) / 10, 0.3 + d(15) / 10].map(cm);
  DIM.forEach((k, a) => { if (d(10) < [8, 8, 3][a]) size[k] = full[a]; });
  const parts: Part[] = [], n = 1 + d(6);
  // The first part is most often a plain body, as in real specs: something has to be able to fill the whole.
  const body = d(4) > 0;
  for (let i = 0; i < n; i++) {
    const p: Part = { role: `p${i}`, count: i || !body ? pick([1, 1, 1, 2, 2, 3, 4, 4, 5, 6, 8, 12]) : 1, color: colors.splice(d(colors.length), 1)[0] }, place: Place[] = [];
    if (i && d(8)) {
      // Later parts point at any part before them, so chains and several parts on one both come up.
      const first = pick(['above', 'below', 'left', 'right', 'front', 'back', 'sides', 'inside', 'corners']), of = d(i);
      place.push({ word: first, of: `p${of}` });
      // A second word on the same part, on another axis (above and below one part at once is no object).
      const second = pick(['above', 'below', 'front', 'back', 'sides', 'corners']), axis = (w: string): string => ({ above: 'y', below: 'y', front: 'z', back: 'z', inside: 'xyz', corners: 'xz' })[w] ?? 'x';
      if (!d(4) && ![...axis(first)].some((a) => axis(second).includes(a))) place.push({ word: second, of: `p${of}` });
    }
    const t = d(4);
    if (p.count > 1 && t === 1) place.push({ word: 'row', along: pick(['x', 'y', 'z']) });
    if (p.count > 1 && t === 2) place.push({ word: 'ring', about: pick(['x', 'y', 'z']) });
    if (place.length) p.place = place;
    const s: NonNullable<Part['size']> = {}, small = p.count > 1 ? p.count * 1.6 : 2, unit = Math.min(...full);
    if (i || !body) switch (d(9)) {
      case 0: s.thick = cm((unit * (3 + d(5))) / 100); break;
      case 1: s.long = cm((unit * (3 + d(5))) / 5 / small); break;
      case 2: s.height = cm((full[1] * (2 + d(6))) / 8 / small); break;
      case 3: s.width = cm((full[0] * (2 + d(6))) / 8 / small); break;
      case 4: s.thick = cm(unit * 0.03); s.long = cm((unit * (3 + d(5))) / 5 / small); break;
      default:
    }
    if (Object.keys(s).length) p.size = s;
    parts.push(p);
  }
  return { name: `invented ${seed}`, size, parts };
}
export { faults };
