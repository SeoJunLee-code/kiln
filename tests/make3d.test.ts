// scripts/make3d.ts: a spec in words and numbers to a GLB and a scene (bench/compare3d/CONTRACT.ko.md).
// The object is measured here from its triangles, at the contract's own slack; the whole command, scene
// and all, is run once. bench/compare3d/check.ts asks the same of many more, from outside.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BAD, GOOD } from '../bench/compare3d/own.ts';
import { randomSpec } from '../bench/compare3d/random.ts';
import { makeObject } from '../scripts/make3d.ts';
import { clash } from '../scripts/make3d/layout.ts';
import { Lin, LP } from '../scripts/make3d/lp.ts';
import { COLORS, checkSpec, type Spec } from '../scripts/make3d/spec.ts';
import { CONTRACT, measure, nameOf, piecesOf } from '../scripts/make3d/measure.ts';
import { shade } from '../scripts/make3d/shapes.ts';
import { checkMesh } from '../src/meshcheck.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const practice = JSON.parse(readFileSync(join(root, 'bench/compare3d/practice.json'), 'utf8'));
const plain = (s: unknown): unknown => JSON.parse(JSON.stringify(s));

async function made(raw: unknown): Promise<{ spec: Spec; bytes: Uint8Array }> {
  const { spec, faults } = checkSpec(plain(raw));
  assert.deepEqual(faults, []);
  assert.equal(clash(spec!), undefined, spec!.name);
  const r = await makeObject(spec!);
  assert.ok(r.made, `${spec!.name}: ${r.problems.join('; ')}`);
  const mesh = await checkMesh(r.made.bytes, 'object.glb', async () => { throw new Error('a file of its own'); });
  assert.deepEqual([...mesh.errors, ...mesh.warnings].filter((d) => d.code !== 'K375' && d.code !== 'K379'), [], spec!.name);
  assert.deepEqual(measure(spec!, piecesOf(r.made.bytes), CONTRACT), [], spec!.name);
  return { spec: spec!, bytes: r.made.bytes };
}

test('make3d: the still practice specs, with both sets of numbers', { timeout: 120000 }, async () => {
  for (const w of practice.words) if (w.id.startsWith('p1')) for (const s of [w.spec, w.alt]) await made(s);
});

test('make3d: specs of our own, and random ones that are known to have an answer', { timeout: 240000 }, async () => {
  for (const s of GOOD) await made(s);
  for (let seed = 300; seed < 330; seed++) await made(randomSpec(seed));
});

test('make3d: the name of the object changes nothing, nor do names of parts that mean nothing', async () => {
  const s = practice.words[0].spec, a = await made(s), b = await made({ ...s, name: 'zzz' });
  assert.deepEqual(a.bytes, b.bytes);
  await made({ ...s, parts: s.parts.map((p: any, i: number) => ({ ...p, role: `q${i}`, place: p.place.map((w: any) => ('of' in w ? { ...w, of: 'q1' } : w)) })) });
});

test('make3d: a wrong spec is said by its field', () => {
  for (const b of [...practice.bad, ...BAD]) {
    const { spec, faults } = checkSpec(plain(b.spec)), all = spec ? [clash(spec)] : faults;
    assert.ok(all.length && all.every((f) => f && b.fields.includes(f.field)), `${JSON.stringify(all)} is not one of ${b.fields.join()}`);
  }
});

test('make3d: the measure sees what is wrong', async () => {
  const { spec, bytes } = await made(practice.words[0].spec), pieces = piecesOf(bytes), off = (p = pieces, s = spec): string => measure(s, p, CONTRACT).join('\n');
  const moved = (i: number, by: number[]): typeof pieces => pieces.map((p, j) => (j !== i ? p : { ...p, t: p.t.map((v, k) => v + by[k % 3]), lo: p.lo.map((v, a) => v + by[a]), hi: p.hi.map((v, a) => v + by[a]) }));
  const leg = pieces.findIndex((p) => p.color === 'black'), seat = pieces.findIndex((p) => p.color === 'red');
  assert.match(off(pieces.filter((_, i) => i !== leg)), /parts\[1\]\.count: 2, not 3/);
  assert.match(off(moved(seat, [0, -0.3, 0])), /above: a middle is not past that face/);
  assert.match(off(moved(seat, [0, 0.05, 0])), /do not touch/);
  assert.match(off(moved(leg, [0.1, 0, 0.1])), /ring/);
  assert.match(off(pieces, { ...spec, size: { ...spec.size, height: 0.56 } }), /size\.height/);
});

test('make3d: every shade reads as its name', () => {
  for (const c of COLORS) { const n = nameOf(shade(c)); assert.equal(n.color, c); assert.ok(n.sure > 0.4, `${c} ${n.sure}`); }
});

test('make3d lp: the least cost, more rows, and rows that cannot be', () => {
  // The least x + 2y with x + y >= 4, x <= 3.
  const lp = new LP(), x = Lin.of(lp.variable(1)), y = Lin.of(lp.variable(2));
  lp.ge(x.plus(y).minus(4)); lp.le(x.minus(3));
  assert.ok(lp.solve());
  assert.deepEqual([...lp.values(2)].map((v) => Math.round(v * 1e6) / 1e6), [3, 1]);
  const more = lp.copy();
  more.le(y.minus(0.5));
  assert.equal(more.solve(), false);
  assert.ok(lp.solve() && Math.abs(lp.value - 5) < 1e-9, 'the copy left the first as it was');
});

test('make3d: the command writes an object and a scene that check and solve; a wrong spec writes nothing', { timeout: 120000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'make3d-test-'));
  try {
    const go = (spec: unknown, out: string) => { writeFileSync(join(dir, 'spec.json'), JSON.stringify(spec)); return spawnSync(process.execPath, ['scripts/make3d.ts', join(dir, 'spec.json'), '--out', join(dir, out)], { cwd: root, encoding: 'utf8' }); };
    const good = go(practice.words[1].spec, 'good');
    assert.equal(good.status, 0, good.stderr);
    assert.deepEqual(readdirSync(join(dir, 'good')).sort(), ['object.glb', 'scene.kiln']);
    const bad = go(practice.bad[0].spec, 'bad');
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /^E parts\[1\]\.shape /m);
    assert.ok(!existsSync(join(dir, 'bad')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
