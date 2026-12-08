// `gen` (ROADMAP N9): levels from a seed and rules, kept only when solve wins them. What it
// says of examples/gen/rooms.ts is the record beside it (scripts/hashes.ts checks the same on
// three OSes in CI); the won levels it writes pass `test` with the inputs it wrote; rules that
// do not give a scene are an error, not a loss.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { gen } from '../src/gen.ts';

const rules = fileURLToPath(new URL('../examples/gen/rooms.ts', import.meta.url));

test('gen: rooms.ts says what its record says, and keeps some seeds and drops others', async () => {
  const g = await gen(rules);
  assert.equal(g.code, 0, g.text);
  assert.equal(g.text, readFileSync(rules.replace(/\.ts$/, '.won'), 'utf8').replace(/\r\n/g, '\n'));
  assert.equal(g.seeds.length, 12);
  assert.ok(g.seeds.some((s) => s.won) && g.seeds.some((s) => !s.won), 'the record should hold both');
});

test('gen: each won level, written out, passes test with its input', async () => {
  const out = mkdtempSync(join(tmpdir(), 'kiln-gen-'));
  const g = await gen(rules, { from: 3, seeds: 3, out });
  assert.equal(g.code, 0, g.text);
  const won = g.seeds.filter((s) => s.won).map((s) => `rooms-${s.seed}`);
  assert.deepEqual(readdirSync(out).sort(), won.flatMap((n) => [`${n}.input`, `${n}.kiln`]).sort());
  const t = await command('test', { file: out });
  assert.equal(t.code, 0, t.text);
  assert.match(t.text, new RegExp(`ok scenes=${won.length} passed=${won.length} failed=0`));
});

test('gen: the same seed makes the same scene, and another seed another', async () => {
  const { level } = await import(new URL('../examples/gen/rooms.ts', import.meta.url).href);
  assert.equal(level(5), level(5));
  assert.notEqual(level(5), level(6));
});

test('gen: rules that do not make a scene are an error, not a lost seed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-gen-'));
  writeFileSync(join(dir, 'none.ts'), 'export const x = 1;\n');
  writeFileSync(join(dir, 'broken.ts'), "export function level(seed: number): string { return 'entity a\\n  pos one 2\\n'; }\n");
  writeFileSync(join(dir, 'throws.ts'), "export function level(seed: number): string { throw new Error('no room for seed ' + seed); }\n");
  const none = await gen(join(dir, 'none.ts'));
  assert.equal(none.code, 2);
  assert.match(none.text, /^E K135 none\.ts does not export level\(seed\)/);
  const broken = await gen(join(dir, 'broken.ts'));
  assert.equal(broken.code, 2);
  assert.match(broken.text, /^E K135 level\(1\): E K\d+/);
  const throws = await gen(join(dir, 'throws.ts'), { from: 4 });
  assert.equal(throws.code, 2);
  assert.match(throws.text, /^E K135 level\(4\): no room for seed 4/);
});
