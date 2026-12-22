// scripts/make3d.ts: a spec in, an object and a scene out, measured by its own checker; and the checker itself.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { make3d } from '../scripts/make3d.ts';
import { look, measure, verify } from '../scripts/make3d/verify.ts';

const set = (n: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../bench/compare3d/${n}.json`, import.meta.url)), 'utf8'));
const practice = set('practice'), own = set('own');
const inside = async (f: (dir: string) => Promise<void>): Promise<void> => { const dir = mkdtempSync(join(tmpdir(), 'make3d-')); try { await f(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };

test('make3d: the practice specs with moving parts, and the same with other numbers and colours', async () => {
  for (const w of practice.words) for (const spec of [w.spec, w.alt]) if (w.id.startsWith('p2')) await inside(async (dir) => {
    const r = await make3d(JSON.stringify(spec), dir);
    assert.equal(r.code, 0, `${w.id}: ${r.lines.join('\n')}`);
  });
});

test('make3d: specs of other things, by words and numbers alone', async () => {
  for (const w of own.words.filter((_: unknown, i: number) => i % 5 === 0)) await inside(async (dir) => {
    const r = await make3d(JSON.stringify(w.spec), dir);
    assert.equal(r.code, 0, `${w.id}: ${r.lines.join('\n')}`);
  });
});

test('make3d: a wrong spec makes nothing and names the field', async () => {
  for (const b of practice.bad) await inside(async (dir) => {
    const r = await make3d(JSON.stringify(b.spec), dir);
    assert.notEqual(r.code, 0);
    assert.ok(r.lines.some((l) => b.fields.some((f: string) => l.startsWith(`E ${f} `))), r.lines.join('\n'));
    assert.ok(!existsSync(join(dir, 'object.glb')));
  });
});

test('make3d: numbers that cannot all hold are told, not built', async () => inside(async (dir) => {
  const spec = { name: 'x', size: { width: 1, height: 1 }, parts: [{ role: 'a', count: 1, color: 'red', place: [{ word: 'above', of: 'b' }] }, { role: 'b', count: 1, color: 'blue', place: [{ word: 'above', of: 'a' }], move: { kind: 'spin', axis: 'y' } }] };
  const r = await make3d(JSON.stringify(spec), dir);
  assert.notEqual(r.code, 0);
  assert.match(r.lines[0], /^E parts\[\d\]\.place\[0\] /);
  assert.ok(!existsSync(join(dir, 'object.glb')));
}));

test('make3d: the checker sees a changed spec and a changed scene', async () => inside(async (dir) => {
  const spec = practice.words.find((w: { id: string }) => w.id === 'p2-1').spec;
  assert.equal((await make3d(JSON.stringify(spec), dir)).code, 0);
  const seen = look(new Uint8Array(readFileSync(join(dir, 'object.glb'))));
  assert.deepEqual(measure(spec, seen), []);
  assert.equal(measure({ ...spec, size: { width: 2.2, height: 1.5 } }, seen).length, 1);
  assert.equal(measure({ ...spec, parts: [{ ...spec.parts[0], count: 3 }, spec.parts[1]] }, seen).length > 0, true);
  const file = join(dir, 'scene.kiln'), text = readFileSync(file, 'utf8');
  for (const [what, changed] of [['a smaller turn', text.replace(/(tween rot\.angle )(-?[\d.]+)/, (_, a, v) => a + +v * 0.9)], ['nothing to bump into', text.replace(/(entity object_block\n.*\n.*\n) {2}solid\n/, '$1')]]) {
    assert.notEqual(changed, text, what);
    writeFileSync(file, changed);
    assert.ok((await verify(spec, dir)).wrong > 0, what);
  }
}));
