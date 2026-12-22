// Offline levels of detail (src/lod.ts, `sky lod`): the simplifier and the `.lod` file. That the
// renderer picks a level per box, the same on the CPU and in the compute pass, is in frames.test.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { encodeLod, gather, levels, lodOf, simplify } from '../src/lod.ts';
import { loadGltf, readLod } from '../web/gltf.ts';

const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));

/** A sphere of corners (position, normal, uv), the texture wrapping round once: a seam down one side. */
function sphere(around: number, down: number): Float32Array {
  const at = (i: number, j: number): number[] => {
    const phi = (j / down) * Math.PI, theta = (i / around) * Math.PI * 2;
    const n = [Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta)].map((x) => Math.fround(x));
    return [...n, ...n, i / around, j / down];
  };
  const out: number[] = [];
  for (let j = 0; j < down; j++) for (let i = 0; i < around; i++) {
    if (j > 0) out.push(...at(i, j), ...at(i, j + 1), ...at(i + 1, j));
    if (j < down - 1) out.push(...at(i + 1, j), ...at(i, j + 1), ...at(i + 1, j + 1));
  }
  return new Float32Array(out);
}

/** A flat square of n x n cells, with a gentle bump, open all round. */
function sheet(n: number): Float32Array {
  const at = (i: number, j: number): number[] => [i / n, Math.fround(0.02 * Math.sin(i * 0.7) * Math.sin(j * 0.5)), j / n, 0, 1, 0, i / n, j / n];
  const out: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push(...at(i, j), ...at(i, j + 1), ...at(i + 1, j), ...at(i + 1, j), ...at(i, j + 1), ...at(i + 1, j + 1));
  return new Float32Array(out);
}

const triangles = (data: Float32Array): number[][][] => Array.from({ length: data.length / 24 }, (_, t) => [0, 1, 2].map((k) => Array.from(data.subarray((t * 3 + k) * 8, (t * 3 + k) * 8 + 8))));
const cross = (a: number[], b: number[], c: number[]): number[] => {
  const u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]);
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
};

test('lod: a sphere comes down to its target, every triangle still facing out and none across the seam', () => {
  const full = sphere(48, 32), count = full.length / 24;
  // The corners turn the way the full sphere's do: outward is the side the cross product points to.
  const sign = Math.sign(triangles(full).map(([a, b, c]) => { const n = cross(a, b, c); return n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]); })[100]);
  for (const share of [2, 4, 8]) {
    const { corners, error } = simplify(full, Math.ceil(count / share), 1);
    const out = triangles(gather(full, corners));
    assert.ok(out.length <= Math.ceil(count / share) && out.length > count / share - 8, `1/${share}: ${out.length} of ${count}`);
    assert.ok(error > 0 && error < 0.1, `1/${share}: error ${error}`);
    for (const [a, b, c] of out) {
      const n = cross(a, b, c), mid = [0, 1, 2].map((i) => a[i] + b[i] + c[i]);
      // (A sliver of three corners along the seam stands in its plane, through the middle: it may come to about 0.)
      assert.ok(sign * (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2]) > -0.05 * Math.hypot(...n) * Math.hypot(...mid), 'a triangle turned inward');
      // A corner that took the wrong side of the seam would stretch the texture right round.
      assert.ok(Math.max(a[6], b[6], c[6]) - Math.min(a[6], b[6], c[6]) < 0.5, 'a triangle reaches across the seam');
    }
  }
  // More collapses cost more.
  const errors = [2, 4, 8].map((share) => simplify(full, Math.ceil(count / share), 1).error);
  assert.ok(errors[0] < errors[1] && errors[1] < errors[2], String(errors));
});

test('lod: the edge of an open sheet stays where it is; the error limit stops the simplifier', () => {
  const full = sheet(24), edge = (data: Float32Array): string[] => {
    const out = new Set<string>();
    for (let c = 0; c < data.length; c += 8) if ([data[c], data[c + 2]].some((x) => x === 0 || x === 1)) out.add(`${data[c]} ${data[c + 2]}`);
    return [...out].sort();
  };
  const { corners } = simplify(full, 100, 1), less = gather(full, corners);
  assert.ok(less.length < full.length / 3, `${less.length / 24} triangles of ${full.length / 24}`);
  assert.deepEqual(edge(less), edge(full));
  // A limit below what any collapse costs leaves the bumpy middle as it was, but the flat rows along the edge's lines may go.
  const tight = simplify(full, 100, 1e-9);
  assert.equal(tight.error, 0);
  assert.ok(tight.corners.length / 3 > 100);
});

test('lod: levels of a model halve and grow in error; the .lod file reads back as the corners it names', async () => {
  const model = await loadGltf(new Uint8Array(readFileSync(ex('rock.glb'))), async () => new Uint8Array(0));
  const parts = model.parts.filter((p) => p.data.length).map((p) => p.data);
  const list = levels(parts, model.size);
  assert.equal(list.length, 3);
  let was = model.triangles, error = 0;
  for (const l of list) {
    const n = l.parts.reduce((s, p) => s + p.length / 3, 0);
    assert.ok(n <= Math.ceil(was / 2) + 1 && n > was / 2 - 16, `${n} after ${was}`);
    assert.ok(l.error > error && l.error < 0.1, String(l.error));
    [was, error] = [n, l.error];
  }
  const file = encodeLod(list);
  assert.deepEqual(file, lodOf(ex('rock.glb')), 'the file is made the same every time');
  const read = readLod(file, model);
  assert.deepEqual(read.map((l) => l.error), list.map((l) => Math.fround(l.error)));
  assert.deepEqual(read.map((l) => l.parts), list.map((l) => l.parts.map((p, i) => gather(parts[i], p))));
  // Small models, and models that move, have none; a file that is not one reads as none.
  for (const f of ['crate.glb', 'bend.glb']) assert.deepEqual(readLod(lodOf(ex(f)), model), []);
  assert.deepEqual(readLod(new Uint8Array(16), model), []);
});

test('lod: play serves a model\'s levels as build writes them, and nothing else under that name', async () => {
  const { serve } = await import('../src/serve.ts');
  const s = await serve(ex('boulders3d.kiln'), undefined, 0);
  try {
    const get = async (p: string): Promise<[number, Uint8Array]> => { const r = await fetch(`http://127.0.0.1:${s.port}/game/${p}`); return [r.status, new Uint8Array(await r.arrayBuffer())]; };
    const [status, bytes] = await get('rock.glb.lod');
    assert.equal(status, 200);
    assert.deepEqual(bytes, lodOf(ex('rock.glb')));
    assert.deepEqual((await get('rock.glb.lod'))[1], bytes, 'asked again: the same (kept)');
    assert.equal((await get('maze.kiln.lod'))[0], 403);
    assert.equal((await get('nothere.glb.lod'))[0], 404);
  } finally { s.close(); }
});
