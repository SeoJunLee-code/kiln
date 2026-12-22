// make3d: specs to one object.glb. What is made is measured by the contract's own rules
// (bench/compare3d/CONTRACT.ko.md) from the file's triangles, and by kiln's mesh check.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { shape } from '../src/meshcheck.ts';
import { factor, glb } from '../scripts/make3d/glb.ts';
import { attempt, impossible, measure } from '../scripts/make3d/layout.ts';
import { measureObject } from '../scripts/make3d/measure.ts';
import type { Piece, Plan } from '../scripts/make3d/layout.ts';
import { bounds } from '../scripts/make3d/shapes.ts';
import { AXES, COLORS, DIMS, OF_WORDS, checkSpec } from '../scripts/make3d/spec.ts';
import type { Part, Place, Spec } from '../scripts/make3d/spec.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const suite = (f: string): any => JSON.parse(readFileSync(join(root, `bench/compare3d/${f}.json`), 'utf8')), practice = suite('practice');

/** The pieces as the file holds them: colour and joined triangles only, no plan. */
function fromFile(bytes: Uint8Array, spec: Spec): { pieces: Piece[]; triangles: Float64Array } {
  const dv = new DataView(bytes.buffer), n = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))), bin = 28 + n;
  const pieces: Piece[] = [], triangles: number[] = [], names = Object.entries(COLORS);
  for (const node of json.nodes) for (const prim of json.meshes[node.mesh].primitives) {
    const acc = json.accessors[prim.attributes.POSITION], at = bin + json.bufferViews[acc.bufferView].byteOffset, ids = new Map<string, number>(), pos: number[] = [], idx: number[] = [], up: number[] = [];
    const top = (i: number): number => { while (up[i] !== i) i = up[i]; return i; };
    for (let v = 0; v < acc.count; v++) {
      const p = [0, 4, 8].map((o) => dv.getFloat32(at + v * 12 + o, true)), k = p.join(); triangles.push(...p);
      if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); pos.push(...p); }
      idx.push(ids.get(k)!);
      if (v % 3) up[top(ids.get(k)!)] = top(idx[idx.length - 2]);
    }
    const f = json.materials[prim.material].pbrMetallicRoughness.baseColorFactor, color = names.find(([, hex]) => factor(hex).every((x, i) => x === f[i]))![0], role = spec.parts.find((p) => p.color === color)?.role;
    for (const r of new Set(up.map((_, i) => top(i)))) {
      const own = idx.filter((_, i) => top(idx[i - i % 3]) === r), map = new Map([...new Set(own)].map((v, i) => [v, i])), mesh = { pos: [...map.keys()].flatMap((v) => pos.slice(v * 3, v * 3 + 3)), idx: own.map((v) => map.get(v)!) };
      pieces.push({ role, index: pieces.length, color: COLORS[color], mesh, ...bounds(mesh) });
    }
  }
  return { pieces, triangles: Float64Array.from(triangles) };
}

/** The other ruler: scripts/make3d/measure.ts, written from the contract alone. */
const judge = (spec: Spec, bytes: Uint8Array): string[] => measureObject(bytes, spec as never).checks.filter((c) => !c.ok).map((c) => `measure.ts: ${c.item} ${c.name} ${c.why.join('; ')}`);

/** Everything wrong with what is made of a spec. */
function faults(spec: Spec): { wrong: string[]; plan: Plan; loose: boolean } {
  const { plan } = attempt(spec), bytes = glb(plan.pieces), { pieces, triangles } = fromFile(bytes, spec);
  const wrong = measure(spec, pieces, 0.049).concat(judge(spec, bytes)), long = Math.max(...plan.hi.map((h, a) => h - plan.lo[a]));
  for (const w of shape(triangles, 'object.glb').warnings) if (w.code !== 'K375') wrong.push(`${w.code} ${w.msg}`);
  if (Math.abs(plan.lo[1]) > 0.05 * long) wrong.push('not on the floor');
  spec.parts.forEach((p) => {
    if (!p.move) return;
    const mine = plan.movers.filter((m) => m.roles[0] === p.role), n = p.move.together ? 1 : p.count;
    if (mine.length !== n) wrong.push(`${p.role} moves as ${mine.length}, not ${n}`);
    for (const m of mine) if (m.kind !== p.move.kind || m.axis !== p.move.axis || m.amount !== (p.move.amount ?? 0)) wrong.push(`${p.role} moves another way`);
    for (const o of spec.parts) if (!o.move && (o.count === 1 || o.count >= n) && (o.with === p.role || p.with === o.role) && !spec.parts.some((x) => x !== p && x.move)) for (const m of mine) if (!m.roles.includes(o.role)) wrong.push(`${o.role} is not on every ${p.role}`);
  });
  plan.movers.forEach((m, i) => { const own = plan.pieces.filter((p) => p.mover === i); for (const r of m.roles) if (!own.some((p) => p.role === r)) wrong.push(`${r} is not in mover ${i}`); });
  return { wrong, plan, loose: measure(spec, pieces, 0.012).length > 0 };
}

const good = (spec: Spec, what: string): Plan => {
  assert.deepEqual([...checkSpec(spec), ...impossible(spec)], [], `${what} is a spec that can be made: ${JSON.stringify(spec)}`);
  const { wrong, plan } = faults(spec);
  assert.deepEqual(wrong, [], `${what}: ${JSON.stringify(spec)}`);
  return plan;
};

/** mulberry32: the same numbers everywhere. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

interface B { lo: number[]; hi: number[] }
/**
 * A spec that is known to be possible: boxes are put down first, and the spec says only what is
 * true of them (sizes, words, some of each).
 */
export function possible(seed: number): Spec {
  const r = rng(seed), pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)], num = (a: number, b: number): number => a + r() * (b - a);
  const count = 2 + Math.floor(r() * 4), parts: { n: number; b: B[]; place: Place[] }[] = [], colors = Object.keys(COLORS).sort(() => r() - 0.5);
  const at = (c: number[], s: number[]): B => ({ lo: c.map((x, a) => x - s[a] / 2), hi: c.map((x, a) => x + s[a] / 2) }), join = (bs: B[]): B => ({ lo: [0, 1, 2].map((a) => Math.min(...bs.map((b) => b.lo[a]))), hi: [0, 1, 2].map((a) => Math.max(...bs.map((b) => b.hi[a]))) });
  parts.push({ n: 1, b: [at([0, 0, 0], [num(0.4, 1.4), num(0.3, 1.4), num(0.3, 1)])], place: [] });
  while (parts.length < count) {
    const R = join(pick(parts).b), c = R.lo.map((l, a) => (l + R.hi[a]) / 2), e = R.lo.map((l, a) => R.hi[a] - l), how = pick(['side', 'side', 'side', 'row', 'row', 'ring', 'corners', 'sides', 'in', 'in']);
    let n = 1, b: B[] = []; const s = e.map((x) => Math.max(0.05, x * num(0.12, 0.6))), place: Place[] = [], a = Math.floor(r() * 3), sg = pick([1, -1]);
    const m = [...c]; m[a] = sg > 0 ? R.hi[a] + s[a] / 2 : R.lo[a] - s[a] / 2;
    if (how === 'side') b = [at(m, s)];
    else if (how === 'row' || how === 'in') {
      const w = pick(how === 'in' ? [0, 1, 2] : [0, 1, 2].filter((x) => x !== a)), o = how === 'in' ? c : m; n = how === 'in' ? 1 + Math.floor(r() * 4) : 2 + Math.floor(r() * 4);
      s[w] = e[w] / n * num(0.3, 0.8); const g = (e[w] - s[w]) / Math.max(1, n - 1) * 0.98;
      b = Array.from({ length: n }, (_, i) => at(o.map((x, k) => k === w ? x + (i - (n - 1) / 2) * g : x), s)); if (n > 1 && r() < 0.8) place.push({ word: 'row', along: AXES[w] });
    } else if (how === 'ring') {
      n = 3 + Math.floor(r() * 5); const u = (a + 1) % 3, v = (a + 2) % 3, q = Math.max(0.1, Math.min(e[u], e[v]) * num(0.3, 0.5)), d = q * num(0.2, 0.5), f = r() * 360; s[u] = d; s[v] = d; s[a] = Math.max(0.04, Math.min(s[a], 0.2)); m[a] = sg > 0 ? R.hi[a] + s[a] / 2 : R.lo[a] - s[a] / 2;
      b = Array.from({ length: n }, (_, i) => at(m.map((x, k) => k === u ? x + q * Math.cos((f + i * 360 / n) * Math.PI / 180) : k === v ? x + q * Math.sin((f + i * 360 / n) * Math.PI / 180) : x), s)); place.push({ word: 'ring', about: AXES[a] });
    } else {
      n = how === 'sides' ? pick([2, 4]) : 4; if (how === 'corners') { s[0] = Math.max(0.03, e[0] * num(0.08, 0.3)); s[2] = Math.max(0.03, e[2] * num(0.08, 0.3)); }
      const dx = how === 'sides' ? e[0] / 2 + s[0] / 2 : e[0] / 2 - s[0] / 2, y = how === 'sides' ? c[1] : R.lo[1] - s[1] / 2, z = n === 2 ? 0 : e[2] / 2 - Math.min(s[2], e[2] * 0.4) / 2; if (how === 'sides' && n === 4) s[2] = Math.min(s[2], e[2] * 0.4);
      b = Array.from({ length: n }, (_, i) => at([c[0] + (i % 2 ? dx : -dx), y, c[2] + (i >> 1 ? z : -z)], s));
    }
    parts.push({ n, b, place });
  }
  const whole = join(parts.flatMap((p) => p.b)), k = num(0.2, 6) / Math.max(...whole.hi.map((h, a) => h - whole.lo[a])), rd = (x: number): number => Number((x * k).toPrecision(4));
  const spec: Spec = { name: `made ${seed}`, size: {}, parts: [] };
  DIMS.forEach((d, a) => { if (r() < 0.75) spec.size[d] = rd(whole.hi[a] - whole.lo[a]); });
  parts.forEach((p, i) => {
    const s = p.b[0].hi.map((h, a) => h - p.b[0].lo[a]), size: NonNullable<Part['size']> = {}, mid = p.b.map((b) => b.lo.map((l, a) => (l + b.hi[a]) / 2));
    DIMS.forEach((d, a) => { if (r() < 0.2) size[d] = rd(s[a]); }); if (r() < 0.2) size.thick = rd(Math.min(...s)); if (r() < 0.2) size.long = rd(Math.max(...s));
    const words: Place[] = [];
    parts.forEach((q, j) => {
      if (i === j) return;
      const R = join(q.b), of = `part ${j}`, say = (word: string, ok: boolean): void => { if (ok) words.push({ word, of }); }, all = (f: (c: number[]) => boolean): boolean => mid.every(f);
      say('above', all((c) => c[1] > R.hi[1])); say('below', all((c) => c[1] < R.lo[1])); say('left', all((c) => c[0] < R.lo[0])); say('right', all((c) => c[0] > R.hi[0])); say('front', all((c) => c[2] > R.hi[2])); say('back', all((c) => c[2] < R.lo[2]));
      say('sides', p.n % 2 === 0 && mid.filter((c) => c[0] < R.lo[0]).length === p.n / 2 && mid.filter((c) => c[0] > R.hi[0]).length === p.n / 2);
      say('inside', p.b.every((b) => b.lo.every((l, a) => l >= R.lo[a] && b.hi[a] <= R.hi[a])));
      const u = mid.map((c) => [0, 2].map((a) => (c[a] - (R.lo[a] + R.hi[a]) / 2) / (R.hi[a] - R.lo[a])));
      say('corners', p.n >= 4 && u.every((c) => c.every((x) => Math.abs(x) > 0.26)) && new Set(u.map((c) => c.map((x) => x > 0).join())).size === 4);
    });
    const place = [...p.place, ...words.sort(() => r() - 0.5).slice(0, r() < 0.15 ? 0 : 1 + Math.floor(r() * 2))], part: Part = { role: `part ${i}`, count: p.n, color: colors[i] };
    if (Object.keys(size).length) part.size = size; if (place.length) part.place = place;
    if (r() < 0.35) { const kind = pick(['turn', 'slide', 'spin'] as const); part.move = { kind, axis: pick(AXES), ...(kind === 'turn' ? { amount: Math.round(num(20, 120)) } : kind === 'slide' ? { amount: rd(num(0.1, 0.5)) } : {}), ...(r() < 0.4 ? { together: true } : {}) }; }
    if (r() < 0.2) part.with = `part ${pick(parts.map((_, j) => j).filter((j) => j !== i))}`;
    spec.parts.push(part);
  });
  return spec;
}

test('make3d: the practice specs, their second numbers and their other names', () => {
  for (const w of practice.words) {
    good(w.spec, w.id); good(w.alt, `${w.id} alt`);
    // Another name is the same object.
    assert.deepEqual(glb(attempt({ ...w.spec, name: w.other }).plan.pieces), glb(attempt(w.spec).plan.pieces));
  }
});

test('make3d: the fresh specs and their second numbers, and the wrong ones', () => {
  for (const f of ['fresh', 'fresh2']) {
    for (const w of suite(f).words) { good(w.spec, w.id); good(w.alt, `${w.id} alt`); }
    for (const b of suite(f).bad) { const said = checkSpec(b.spec), all = said.length ? said : impossible(b.spec); assert.ok(all.length && all.every((x) => b.fields.includes(x.field)), `${b.id}: ${JSON.stringify(all)}`); }
  }
});

/** How far a mover's hinge is from the part it turns, its axle from the part's middle, and how much of the part ends up in what stands still (all but what holds it). */
function motion(plan: Plan, i: number): { hinge: number; axle: number; through: number } {
  const m = plan.movers[i], long = Math.max(...plan.hi.map((h, a) => h - plan.lo[a])), own = plan.pieces.filter((p) => p.mover === i && p.role === m.roles[0]), a = AXES.indexOf(m.axis), u = (a + 1) % 3, v = (a + 2) % 3;
  const lo = [0, 1, 2].map((b) => Math.min(...own.map((p) => p.lo[b]))), hi = [0, 1, 2].map((b) => Math.max(...own.map((p) => p.hi[b])));
  const still = plan.pieces.filter((s) => s.mover === undefined && s.role && !own.every((p) => [0, 1, 2].every((b) => p.lo[b] > s.lo[b] - 0.03 * long && p.hi[b] < s.hi[b] + 0.03 * long)));
  const hit = (x: number[]): boolean => still.some((p) => [0, 1, 2].every((b) => x[b] > p.lo[b] + 0.015 * long && x[b] < p.hi[b] - 0.015 * long));
  const mid = (b: number): number => own.reduce((s, p) => s + (p.lo[b] + p.hi[b]) / 2, 0) / own.length, g = m.sign * (m.kind === 'spin' ? 45 : m.amount), c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180);
  let n = 0, bad = 0;
  for (const p of own) for (let x = 0; x < 512; x++) {
    const f = [x & 7, x >> 3 & 7, x >> 6].map((k, b) => p.lo[b] + (p.hi[b] - p.lo[b]) * (k + 0.5) / 8), e = [...f];
    if (hit(f)) continue;
    if (m.kind === 'slide') e[a] += g; else { const du = f[u] - m.pivot[u], dv = f[v] - m.pivot[v]; e[u] = m.pivot[u] + du * c - dv * s; e[v] = m.pivot[v] + du * s + dv * c; }
    n++; if (hit(e)) bad++;
  }
  return { hinge: m.kind === 'slide' ? 0 : Math.hypot(...[u, v].map((b) => Math.max(0, lo[b] - m.pivot[b], m.pivot[b] - hi[b]))) / long, axle: m.kind === 'spin' ? Math.hypot(mid(u) - m.pivot[u], mid(v) - m.pivot[v]) / long : 0, through: n ? bad / n : 0 };
}

test('make3d: what moves hangs on its hinge, goes round its middle and keeps out of what stands still', () => {
  let seen = 0;
  for (const f of ['practice', 'fresh', 'fresh2']) for (const w of suite(f).words) for (const spec of [w.spec, w.alt] as Spec[]) {
    const { plan } = attempt(spec);
    plan.movers.forEach((m, i) => {
      const { hinge, axle, through } = motion(plan, i), what = `${w.id} ${m.roles[0]} ${m.kind} ${m.axis}`; seen++;
      assert.ok(hinge < 0.02, `${what}: the hinge is ${hinge} away`); assert.ok(axle < 0.02, `${what}: the axle is ${axle} off`);
      assert.ok(through < 0.2, `${what}: ${through} of it goes into what stands still`);
    });
  }
  assert.ok(seen > 150, String(seen));
});

test('make3d: a wrong spec makes nothing and says the field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'make3d-'));
  try {
    const run = (spec: unknown, name: string): { code: number | null; out: string; made: boolean } => {
      const file = join(dir, `${name}.json`), out = join(dir, name); writeFileSync(file, JSON.stringify(spec));
      const r = spawnSync(process.execPath, [join(root, 'scripts/make3d.ts'), file, '--out', out], { encoding: 'utf8', cwd: root });
      return { code: r.status, out: r.stdout, made: existsSync(join(out, 'object.glb')) };
    };
    for (const b of practice.bad) { const r = run(b.spec, b.id); assert.notEqual(r.code, 0); assert.ok(!r.made); assert.ok(b.fields.some((f: string) => r.out.includes(`E ${f} `)), r.out); }
    const ok = run(practice.words[5].spec, 'ok'); assert.equal(ok.code, 0); assert.ok(ok.made);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const base = (): any => ({ name: 'x', size: { width: 1, height: 1 }, parts: [{ role: 'a', count: 1, color: 'red' }, { role: 'b', count: 3, color: 'blue' }] });
  const says = (field: string, f: (s: any) => void): void => { const s = base(); f(s); assert.ok([...checkSpec(s), ...(checkSpec(s).length ? [] : impossible(s))].some((x) => x.field === field), `${field}: ${JSON.stringify(checkSpec(s))}`); };
  assert.deepEqual(checkSpec(base()), []);
  says('colour', (s) => { s.colour = 1; }); says('size.long', (s) => { s.size.long = 1; }); says('size.width', (s) => { s.size.width = 0; }); says('name', (s) => { delete s.name; });
  says('parts[1].count', (s) => { s.parts[1].count = 2.5; }); says('parts[1].count', (s) => { s.parts[1].count = 0; }); says('parts[1].color', (s) => { s.parts[1].color = 'teal'; }); says('parts[1].color', (s) => { s.parts[1].color = 'red'; }); says('parts[1].color', (s) => { delete s.parts[1].color; });
  says('parts[1].role', (s) => { s.parts[1].role = 'a'; }); says('parts[1].with', (s) => { s.parts[1].with = 'b'; }); says('parts[1].with', (s) => { s.parts[1].with = 'c'; });
  says('parts[1].place[0].word', (s) => { s.parts[1].place = [{ word: 'near', of: 'a' }]; }); says('parts[1].place[0].of', (s) => { s.parts[1].place = [{ word: 'above' }]; }); says('parts[1].place[0].of', (s) => { s.parts[1].place = [{ word: 'above', of: 'b' }]; }); says('parts[1].place[0].along', (s) => { s.parts[1].place = [{ word: 'row', along: 'w' }]; });
  says('parts[1].move.axis', (s) => { s.parts[1].move = { kind: 'spin', axis: 'up' }; }); says('parts[1].move.amount', (s) => { s.parts[1].move = { kind: 'turn', axis: 'x' }; }); says('parts[1].move.amount', (s) => { s.parts[1].move = { kind: 'slide', axis: 'x', amount: -1 }; });
  says('parts[1].size.width', (s) => { s.parts[1].size = { width: 0.5 }; s.parts[1].place = [{ word: 'row', along: 'x' }]; }); says('parts[1].size.thick', (s) => { s.parts[1].size = { thick: 1.3 }; });
  says('parts[1].size.height', (s) => { s.parts[0].size = { height: 0.4 }; s.parts[1].size = { height: 0.6 }; s.parts[1].place = [{ word: 'inside', of: 'a' }]; });
  // Each fits alone, not one above the other.
  says('parts[1].size.height', (s) => { s.parts[0].size = { height: 0.8 }; s.parts[1].size = { height: 0.9 }; s.parts[1].place = [{ word: 'above', of: 'a' }]; });
  // A little over is over, the same is not; and neither is what only adds up to the whole.
  says('parts[1].size.width', (s) => { s.parts[1].size = { width: 1.03 }; }); says('parts[1].size.width', (s) => { s.parts[1].size = { width: 0.34 }; s.parts[1].place = [{ word: 'row', along: 'x' }]; }); says('parts[1].size.thick', (s) => { s.parts[1].size = { thick: 0.2, long: 0.19 }; });
  const s = base(); s.parts[1].size = { width: 1 }; good(s, 'as wide as the whole');
  const row = base(); row.size.width = 0.3; row.parts[1].size = { width: 0.1 }; row.parts[1].place = [{ word: 'row', along: 'x' }]; good(row, 'three that fill it');
});

test('make3d: every size field, move and axis, and very small and big objects', () => {
  const part = (more: Partial<Part>): Spec => ({ name: 'x', size: { width: 1, height: 0.8, depth: 0.6 }, parts: [{ role: 'a', count: 1, color: 'white' }, { role: 'b', count: 1, color: 'red', ...more }] });
  for (const k of [...DIMS, 'thick', 'long'] as const) for (const count of [1, 2, 4]) for (const word of ['above', 'front', 'sides', 'inside']) if (count > 1 || word !== 'sides') good(part({ count, size: { [k]: k === 'long' ? 0.3 : 0.12 }, place: [{ word, of: 'a' }] }), `${k} ${count} ${word}`);
  for (const axis of AXES) for (const kind of ['turn', 'slide', 'spin'] as const) for (const together of [undefined, true]) for (const count of [1, 2, 3]) for (const word of ['above', 'front', 'left', 'inside']) {
    const move = { kind, axis, ...(kind === 'spin' ? {} : { amount: kind === 'turn' ? 75 : 0.2 }), ...(together ? { together } : {}) }, spec = part({ count, move, place: [{ word, of: 'a' }] });
    spec.parts.push({ role: 'c', count: 1, color: 'black', with: 'b' }, { role: 'd', count: 4, color: 'blue', with: 'b' });
    good(spec, `${kind} ${axis} ${count} ${word}`);
  }
  for (const w of practice.words) for (const L of [0.2, 6]) {
    const k = L / Math.max(...Object.values(w.spec.size) as number[]), s = structuredClone(w.spec);
    for (const o of [s, ...s.parts]) for (const f of Object.keys(o.size ?? {})) o.size[f] = Number((o.size[f] * k).toPrecision(6));
    good(s, `${w.id} at ${L} m`);
  }
});

test('make3d: words two at a time', () => {
  // Pairs that cannot both be true of one box, and a row of three or more bent into a ring.
  const words: Place[] = [...OF_WORDS.map((word) => ({ word, of: 'a' })), ...AXES.map((along) => ({ word: 'row', along })), ...AXES.map((about) => ({ word: 'ring', about }))];
  const against = ['above below', 'left right', 'back front', 'left sides', 'right sides', 'above inside', 'below inside', 'left inside', 'right inside', 'back inside', 'front inside', 'sides inside', 'left corners', 'right corners', 'back corners', 'front corners', 'sides corners'];
  let made = 0;
  for (const other of [false, true]) for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) for (const count of [2, 4]) {
    const a = words[i], b = { ...words[j], ...(other && words[j].of ? { of: 'c' } : {}) }, names = `${a.word} ${b.word}`;
    if (!other && against.includes(names)) continue;
    if (a.word === b.word && !a.of) continue;
    if (count === 4 && ((a.word === 'row' && b.word === 'ring' && a.along !== b.about) || (b.word === 'row' && ['corners', 'sides'].includes(a.word)))) continue;
    if ([a, b].some((w) => w.word === 'corners') && count < 4) continue;
    if (b.word === 'ring' && ((['sides', 'corners'].includes(a.word) && b.about !== 'y') || (a.word === 'sides' && b.about === 'x'))) continue;
    if (other && !b.of) continue;
    const spec: Spec = { name: 'x', size: { width: 1.2, height: 1, depth: 0.8 }, parts: [{ role: 'b', count, color: 'red', place: [a, b] }, { role: 'a', count: 1, color: 'white' }, { role: 'c', count: 1, color: 'black' }] };
    good(spec, `${names} ${count}`); made++;
  }
  assert.ok(made > 90, String(made));
});

test('make3d: parts that point at each other', () => {
  const p = (role: string, color: string, word: string, of: string, count = 1): Part => ({ role, count, color, place: [{ word, of }] });
  good({ name: 'x', size: { width: 1, height: 1 }, parts: [p('a', 'red', 'left', 'b'), p('b', 'blue', 'above', 'c'), p('c', 'green', 'back', 'a')] }, 'a ring of words');
  good({ name: 'x', size: { width: 1 }, parts: [p('a', 'red', 'left', 'b'), p('b', 'blue', 'right', 'a')] }, 'both ways');
  good({ name: 'x', size: {}, parts: [p('a', 'red', 'inside', 'b', 3), p('b', 'blue', 'above', 'c'), { role: 'c', count: 4, color: 'green' }] }, 'no size at all');
});

test('make3d: random specs that are known to be possible', () => {
  // MAKE3D_SEEDS=from-to tries others, and says how many could be made.
  const [from, to] = (process.env.MAKE3D_SEEDS ?? '1-200').split('-').map(Number), bad: string[] = []; let slow = 0, slowest = 0;
  for (let i = from; i <= to; i++) {
    const spec = possible(i), t = performance.now(), said = [...checkSpec(spec), ...impossible(spec)], wrong = said.length ? said.map((f) => `E ${f.field} ${f.why}`) : faults(spec).wrong;
    if (performance.now() - t > slow) { slow = performance.now() - t; slowest = i; }
    if (wrong.length) bad.push(`${i}: ${wrong.join('; ')}`);
  }
  if (process.env.MAKE3D_SEEDS) console.log(`${to - from + 1 - bad.length}/${to - from + 1}, slowest ${slow | 0} ms (${slowest})\n${bad.join('\n')}`);
  assert.deepEqual(bad, []);
});

test('make3d: the same spec is the same bytes', () => {
  for (const seed of [3, 4, 5]) assert.deepEqual(glb(attempt(possible(seed)).plan.pieces), glb(attempt(possible(seed)).plan.pieces));
});
