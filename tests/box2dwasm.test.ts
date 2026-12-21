// The threaded box2d build (backends/box2d/kbox2d.wasm) has no memory.copy or memory.fill outside
// __wasm_init_memory. V8 checks those two against the memory size the calling thread last saw, so on a worker
// they trapped (out of bounds) on pages another thread had just grown; the worker died holding a task and the
// step waited on it for good (physgate stuck at kiln-default-t4/spinner, 2026-12-21; kb/build.sh, kb/libc.c).
// Plain loads and stores are not affected, so this is the whole rule. The compat build (one thread) keeps them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bulkOps } from './fixtures/wasmops.ts';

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
