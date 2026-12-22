// The threaded box2d build (backends/box2d/kbox2d.wasm) has no memory.copy or memory.fill outside
// __wasm_init_memory. V8 checks those two against the memory size the calling thread last saw, so on a worker
// they trapped (out of bounds) on pages another thread had just grown; the worker died holding a task and the
// step waited on it for good (physgate stuck at kiln-default-t4/spinner, 2026-12-21; kb/build.sh, kb/libc.c).
// Plain loads and stores are not affected; atomic ones are, in baseline code, on a thread that missed a growth: it asks
// again before it runs a task and wherever it is handed memory (kb/libc.c kbCatchUp). The compat build (one thread) has neither.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bulkOps, memoryOps } from './fixtures/wasmops.ts';

const wasm = (name: string) => new Uint8Array(readFileSync(new URL(`../backends/box2d/${name}`, import.meta.url)));

test('box2d threaded build: no memory.copy or memory.fill outside __wasm_init_memory', () => {
  const ops = bulkOps(wasm('kbox2d.wasm'));
  assert.deepEqual([...ops.keys()], ['__wasm_init_memory'], `functions with bulk memory ops: ${[...ops.keys()].join(', ')}`);
  // The start function runs once, on the first instance, before any worker exists or the memory has grown.
  assert.ok(ops.get('__wasm_init_memory')!.every((o) => o === 'memory.init' || o === 'memory.fill'));
});

test('box2d compat build: the same walk finds its memory.copy and memory.fill (the check above can see them)', () => {
  const ops = bulkOps(wasm('kbox2d-compat.wasm'));
  const all = [...ops.values()].flat();
  assert.ok(all.filter((o) => o === 'memory.copy').length > 50, `memory.copy in compat: ${all.filter((o) => o === 'memory.copy').length}`);
  assert.ok(ops.has('b2GrowAlloc'), 'b2GrowAlloc copies with memory.copy in compat');
});

// The gate stuck in tick 2 on Windows (2026-12-21): a worker that started while the memory grew kept the old size, and
// its first atomic load in the step memory trapped. Before the fix this hung within 8 such workers in 10 runs of 10.
test('box2d threaded build: a worker that missed a growth of the memory still steps a world to the same state', (t) => {
  const bench = fileURLToPath(new URL('../bench/physbench/grow2d.ts', import.meta.url));
  const r = spawnSync(process.execPath, ['--liftoff-only', bench, '--size', '18', '--hits', '20', '--seconds', '20'], { encoding: 'utf8', timeout: 120_000 });
  if (r.status === 2) { t.skip(`no worker missed a growth here: ${r.stdout.trim()}`); return; }
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});

test('box2d threaded build: memory.size (old on a thread that missed a growth) is asked only where memory.grow follows it', () => {
  const ops = memoryOps(wasm('kbox2d.wasm'), ['memory.size', 'memory.grow']);
  // kb_pages is JavaScript's question on the stepping thread, which is up to date after every step (kbFinish).
  assert.deepEqual([...ops.keys()].sort(), ['kbCatchUp', 'kb_pages', 'malloc']);
  for (const f of ['kbCatchUp', 'malloc']) assert.equal(ops.get(f)!.at(-1), 'memory.grow');
});
