// The threaded box3d build (backends/box3d/kbox3d.wasm) stays off the instructions that go wrong on memory another
// thread has just grown (backends/box3d/k3/mem.c says which and why; bench/physbench/grow3d.ts makes it happen).
// Before, 13 of 24 stress runs of it trapped in a step or hung with a dead worker (the 3D twin of the box2d hang).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bulkOps, memoryOps } from './fixtures/wasmops.ts';

const wasm = (name: string) => new Uint8Array(readFileSync(new URL(`../backends/box3d/${name}`, import.meta.url)));

// Emscripten's precompiled libc, not called by a step: the start function (once, before any thread), thread creation,
// calls handed to the main thread, printf.
const LIBC = ['__wasm_init_memory', '__pthread_create', '_emscripten_run_on_main_thread_js', '__vfprintf_internal', 'vsnprintf'];

test('box3d threaded build: no memory.copy or memory.fill in Box3D, the glue, malloc or memcpy', () => {
  const found = [...bulkOps(wasm('kbox3d.wasm')).keys()].filter((f) => !LIBC.includes(f));
  assert.deepEqual(found, [], `${found.length} functions with bulk memory ops: ${found.slice(0, 12).join(', ')}`);
});

test('box3d threaded build: memory.size (old after another thread\'s grow) is asked only by k3Alloc, which then catches up; sbrk asks memory.grow(0)', () => {
  const ops = memoryOps(wasm('kbox3d.wasm'), ['memory.size', 'memory.grow']);
  assert.deepEqual(Object.fromEntries(ops), { k3Alloc: ['memory.size', 'memory.grow'], sbrk: ['memory.grow'] });
});

test('box3d compat build (one thread): the same walk finds its memory.copy and memory.fill (the check above can see them)', () => {
  const all = [...bulkOps(wasm('kbox3d-compat.wasm')).values()].flat();
  for (const op of ['memory.copy', 'memory.fill']) assert.ok(all.filter((o) => o === op).length > 50, `${op} in compat: ${all.filter((o) => o === op).length}`);
});
