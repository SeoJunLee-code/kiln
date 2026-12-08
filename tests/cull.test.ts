// GPU culling (web/cull.ts, `sky cull`): the tables the compute shader works from, and the shader's
// three steps done here the same way over them, so that the lists it writes are the CPU's: the
// instances each frustum takes, in the order of the boxes, each mesh's at its own place. Whether
// the GPU does what this says is held by the browser test (tests/frames.test.ts) and the reference
// image orchard3d: the same pictures as culling on the CPU.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, SIFT, tables } from '../web/cull.ts';
import type { Run } from '../web/cull.ts';

const boxes = (n: number, clip?: (i: number) => boolean) => Array.from({ length: n }, (_, i) => (clip?.(i) ? { clip: 1 } : {}));

test('cull: a chunk never runs across two meshes, and each mesh knows its chunks and draws', () => {
  // Meshes of 0, 1, 256, 257 and 600 boxes, one after another in the instance buffer.
  const sizes = [0, 1, CHUNK, CHUNK + 1, 600];
  let first = 0;
  const order: Run[] = sizes.map((n, k) => { const r = { count: 36 + k, first, seen: boxes(n), dark: [] }; first += n; return r; });
  const t = tables(order);
  assert.equal(t.total, first);
  assert.equal(t.chunks, 0 + 1 + 1 + 2 + 3);
  for (let c = 0; c < t.chunks; c++) {
    const [start, end, k, head] = t.table.subarray(c * 4, c * 4 + 4);
    assert.equal(head, order[k].first);
    assert.ok(start >= head && end <= head + sizes[k] && end - start <= CHUNK && end > start);
  }
  order.forEach((mesh, k) => {
    const [from, n] = t.table.subarray((t.chunks + k) * 4, (t.chunks + k) * 4 + 2);
    assert.equal(n, Math.ceil(sizes[k] / CHUNK));
    // The mesh's chunks cover its instances, in order, without gaps.
    let at = mesh.first;
    for (let c = from; c < from + n; c++) { assert.deepEqual([t.table[c * 4], t.table[c * 4 + 2]], [at, k]); at = t.table[c * 4 + 1]; }
    assert.equal(at, mesh.first + sizes[k]);
    assert.deepEqual([t.args[k * 8], t.args[k * 8 + 4]], [mesh.count, mesh.count]);
    // Without a band (a level of detail's, `sky lod`) its two ends are 0 0: the shader then takes every box.
    assert.deepEqual([...t.table.subarray((t.chunks + k) * 4 + 2, (t.chunks + k) * 4 + 4)], [0, 0]);
  });
  // With one, the ends as the floats the shader reads.
  const banded = tables([{ count: 3, first: 0, seen: boxes(2), dark: [], band: [Math.fround(0.0004), 1e30] }]);
  assert.deepEqual([...new Float32Array(banded.table.buffer, (banded.chunks * 4 + 2) * 4, 2)], [Math.fround(0.0004), Math.fround(1e30)]);
});

test('cull: the three steps over the tables give each frustum the instances it takes, in order', () => {
  const random = ((seed) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648))(3);
  const sizes = [700, 3, 0, 300, 1];
  let first = 0;
  const order: Run[] = sizes.map((n) => { const r = { count: 36, first, seen: boxes(n, (i) => i % 97 === 5), dark: [] }; first += n; return r; });
  const t = tables(order);
  // Which frustums each instance is inside, made up: the view (bit 0) and two of the sun's.
  const inside = Array.from({ length: t.total }, () => [random() < 0.3, random() < 0.2, random() < 0.2]);
  const keep = (i: number): boolean => ((t.keep[i >> 5] >> (i & 31)) & 1) === 1;
  const flags = (c: number, l: number): [number, number] => {
    const i = t.table[c * 4] + l;
    if (i >= t.table[c * 4 + 1]) return [0, 0];
    const v = keep(i) || inside[i][0];
    return [+v, +(v || inside[i][1] || inside[i][2])];
  };
  // count, scan, place.
  const sums = Array.from({ length: t.chunks }, (_, c) => { const s = [0, 0]; for (let l = 0; l < CHUNK; l++) { const f = flags(c, l); s[0] += f[0]; s[1] += f[1]; } return s; });
  const counts = order.map((_, k) => {
    const [from, n] = t.table.subarray((t.chunks + k) * 4, (t.chunks + k) * 4 + 2), s = [0, 0];
    for (let c = from; c < from + n; c++) { const x = sums[c]; sums[c] = [...s]; s[0] += x[0]; s[1] += x[1]; }
    return s;
  });
  const lit: number[] = [], dark: number[] = [];
  for (let c = 0; c < t.chunks; c++) {
    const before = [0, 0];
    for (let l = 0; l < CHUNK; l++) {
      const f = flags(c, l), i = t.table[c * 4] + l, head = t.table[c * 4 + 3];
      if (f[0]) lit[head + sums[c][0] + before[0]] = i;
      if (f[1]) dark[head + sums[c][1] + before[1]] = i;
      before[0] += f[0]; before[1] += f[1];
    }
  }
  // What the CPU would draw: per mesh, the instances in view (or always drawn), then those any frustum takes, in order.
  order.forEach((mesh, k) => {
    const all = [...Array(sizes[k]).keys()].map((j) => mesh.first + j);
    const want = [all.filter((i) => keep(i) || inside[i][0]), all.filter((i) => keep(i) || inside[i].some(Boolean))];
    assert.deepEqual(counts[k], [want[0].length, want[1].length]);
    assert.deepEqual(lit.slice(mesh.first, mesh.first + want[0].length), want[0]);
    assert.deepEqual(dark.slice(mesh.first, mesh.first + want[1].length), want[1]);
  });
  // A model in a pose is always drawn: its bit is set.
  assert.ok(keep(5) && keep(102) && !keep(6) && keep(order[3].first + 5));
});

test('cull: the shader is the three steps over the tables, and a build ships it without its indentation', async () => {
  for (const name of ['count', 'scan', 'place']) assert.match(SIFT, new RegExp(`@compute @workgroup_size\\(\\d+\\) fn ${name}\\(`));
  assert.match(SIFT, new RegExp(`var<workgroup> part: array<vec2u, ${CHUNK}>;`));
  assert.match(SIFT, /args\[g\.x \* 8u \+ 1u\] = t\.x;\n\s*args\[g\.x \* 8u \+ 5u\] = t\.y;/);
  const { squeeze } = await import('../src/squeeze.ts');
  const { readFileSync } = await import('node:fs');
  const built = squeeze(readFileSync(new URL('../web/cull.ts', import.meta.url), 'utf8'));
  const shader = /SIFT=`([^`]*)`/.exec(built)![1];
  assert.doesNotMatch(shader, /\n[ \t]/);
  assert.match(shader, /args\[g\.x \* 8u \+ 1u\] = t\.x;\nargs\[g\.x \* 8u \+ 5u\] = t\.y;/);
});
