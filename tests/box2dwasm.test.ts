// The threaded box2d build (backends/box2d/kbox2d.wasm) has no memory.copy or memory.fill outside
// __wasm_init_memory. V8 checks those two against the memory size the calling thread last saw, so on a worker
// they trapped (out of bounds) on pages another thread had just grown; the worker died holding a task and the
// step waited on it for good (physgate stuck at kiln-default-t4/spinner, 2026-12-21; kb/build.sh, kb/libc.c).
// Plain loads and stores are not affected, so this is the whole rule. The compat build (one thread) keeps them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

/** Every memory.copy / memory.fill / memory.init in a module's code, by function name (a full instruction walk). */
function bulkOps(bytes: Uint8Array): Map<string, string[]> {
  let p = 0;
  const u8 = () => bytes[p++];
  const leb = () => { let r = 0, s = 0, b; do { b = bytes[p++]; if (s < 28) r |= (b & 0x7f) << s; s += 7; } while (b & 0x80); return r >>> 0; };
  const skipLeb = () => { while (bytes[p++] & 0x80); };
  const skip = () => { const n = leb(); p += n; }; // a length, then that many bytes
  const memarg = () => { leb(); leb(); };
  assert.deepEqual([...bytes.subarray(0, 8)], [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0], 'a wasm module');
  p = 8;
  let imported = 0;
  const names = new Map<number, string>();
  const bodies: [number, number][] = [];
  while (p < bytes.length) {
    const id = u8(), size = leb(), end = p + size;
    if (id === 2) { // imports: count the functions, which come first in the function index space
      for (let n = leb(); n > 0; n--) {
        skip(); skip(); // module, name
        const kind = u8();
        if (kind === 0) { leb(); imported++; } else if (kind === 1) { u8(); const f = leb(); leb(); if (f & 1) leb(); }
        else if (kind === 2) { const f = leb(); leb(); if (f & 1) leb(); } else if (kind === 3) { u8(); u8(); } else throw new Error(`import kind ${kind}`);
      }
    } else if (id === 10) {
      for (let n = leb(); n > 0; n--) { const sz = leb(); bodies.push([p, p + sz]); p += sz; }
    } else if (id === 0) {
      const nameLen = leb(), name = new TextDecoder().decode(bytes.subarray(p, p + nameLen)); p += nameLen;
      if (name === 'name') while (p < end) {
        const sub = u8(), subSize = leb(), subEnd = p + subSize;
        if (sub === 1) for (let n = leb(); n > 0; n--) { const i = leb(), l = leb(); names.set(i, new TextDecoder().decode(bytes.subarray(p, p + l))); p += l; }
        p = subEnd;
      }
    }
    p = end;
  }
  const found = new Map<string, string[]>();
  bodies.forEach(([start, end], k) => {
    p = start;
    for (let groups = leb(); groups > 0; groups--) { leb(); u8(); } // locals
    const fn = names.get(imported + k) ?? `#${imported + k}`;
    const hit = (what: string) => { if (!found.has(fn)) found.set(fn, []); found.get(fn)!.push(what); };
    while (p < end) {
      const op = u8();
      if (op === 0x02 || op === 0x03 || op === 0x04) { const b = bytes[p]; if (b === 0x40 || (b >= 0x6f && b <= 0x7f)) p++; else skipLeb(); }
      else if (op === 0x0c || op === 0x0d || op === 0x10 || op === 0x12 || (op >= 0x20 && op <= 0x26) || op === 0xd2) leb();
      else if (op === 0x0e) { for (let n = leb(); n >= 0; n--) leb(); }
      else if (op === 0x11 || op === 0x13) { leb(); leb(); }
      else if (op === 0x1c) skip();
      else if (op >= 0x28 && op <= 0x3e) memarg();
      else if (op === 0x3f || op === 0x40 || op === 0xd0) leb();
      else if (op === 0x41 || op === 0x42) skipLeb();
      else if (op === 0x43) p += 4;
      else if (op === 0x44) p += 8;
      else if (op === 0xfc) {
        const sub = leb();
        if (sub === 8) { hit('memory.init'); leb(); leb(); } else if (sub === 10) { hit('memory.copy'); leb(); leb(); }
        else if (sub === 11) { hit('memory.fill'); leb(); } else if (sub === 12 || sub === 14) { leb(); leb(); }
        else if (sub === 9 || sub === 13 || (sub >= 15 && sub <= 17)) leb();
      } else if (op === 0xfd) {
        const sub = leb();
        if (sub <= 11 || sub === 92 || sub === 93) memarg();
        else if (sub === 12 || sub === 13) p += 16;
        else if (sub >= 21 && sub <= 34) p += 1;
        else if (sub >= 84 && sub <= 91) { memarg(); p += 1; }
      } else if (op === 0xfe) { const sub = leb(); if (sub === 3) p += 1; else memarg(); }
      else if (op > 0xc4 && op !== 0xd1) throw new Error(`${fn}: opcode 0x${op.toString(16)} at ${p - 1}`);
    }
    assert.equal(p, end, `${fn}: the walk ends at the end of the body`);
  });
  return found;
}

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
