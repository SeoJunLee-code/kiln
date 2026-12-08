import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cascades, layeredDepth } from '../web/cascade.ts';
import { frameOf, norm, sub } from '../web/mesh.ts';

// A point through a column-major 4x4 matrix (w is 1 for the sun's, which are orthographic).
const apply = (m: Float32Array, p: number[]): number[] => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

test('cascade: each map holds its piece of the view, the pieces run out to the fog, and the centres sit on whole texels', () => {
  const fov = 55, aspect = 16 / 9, size = 2048;
  for (const [eye, target, fog] of [[[3, -4, 9, 60], [1, -1, 2], 60], [[0, -20, 30, 120], [0, 0, 0], 120], [[5, -2, 5, 12], [0, -1, 0], 12]] as [number[], number[], number][]) {
    const [e] = frameOf(eye, target, fov, aspect, true), t = [target[0], -target[1], target[2]];
    for (const n of [2, 3, 4]) {
      const [far, lights] = cascades(e, t, fov, aspect, n, size);
      assert.equal(lights.length, n);
      assert.equal(far.length, n);
      assert.ok(far.every((b, i) => b > (far[i - 1] ?? 0)), `the pieces grow: ${far}`);
      assert.ok(Math.abs(far[n - 1] - fog) < 1e-9, `the last ends at the fog's reach: ${far[n - 1]}`);
      // Points of each piece: on rays to the view's corners and edges and its axis, at distances
      // from the piece's near end to its far end; each lands inside its map, depth included.
      const f = norm(sub(t, e)), r = norm([f[2], 0, -f[0]]), u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      const th = Math.tan((fov * Math.PI) / 360);
      for (let k = 0; k < n; k++) {
        const a = k ? far[k - 1] : 0.1, b = far[k];
        for (const [sx, sy] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [0, -1]]) {
          const d = norm(f.map((v, i) => v + r[i] * sx * th * aspect + u[i] * sy * th));
          for (const dist of [a, (a + b) / 2, b]) {
            const p = apply(lights[k], e.slice(0, 3).map((v, i) => v + d[i] * dist));
            assert.ok(Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1 && p[2] >= 0 && p[2] <= 1, `cascade ${k} of ${n} leaves out ${p} (ray ${sx},${sy} at ${dist})`);
          }
        }
        // The origin lands a whole number of texels from the map's centre, so the map moves by texels.
        const o = apply(lights[k], [0, 0, 0]).slice(0, 2).map((v) => (v * size) / 2);
        for (const v of o) assert.ok(Math.abs(v - Math.round(v)) < 0.02, `cascade ${k}: the origin is ${v} texels from the centre`);
      }
    }
  }
});

test('cascade: the layered shadow shader is the renderer\'s, with the layer\'s matrix, and says so if the line is gone', () => {
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  const depth = /const DEPTH = (?:\/\*shader\*\/ )?`([^`]*)`;/.exec(gpu)![1];
  const out = layeredDepth(depth);
  assert.match(out, /@group\(1\) @binding\(0\) var<uniform> layer: u32;\n@vertex/);
  assert.match(out, /return frame\.light\[layer\] \* \(mat4x4f/);
  assert.throws(() => layeredDepth(depth.replace('frame.light[0]', 'frame.light')), /no longer has/);
  // The main shader picks a cascade by distance from the eye, from the same matrices.
  assert.match(gpu, /distance\(f\.world, frame\.eye\.xyz\) > frame\.far\[k\]/);
  assert.match(gpu, /s = \(frame\.light\[k\] \* vec4f\(f\.world, 1\.0\)\)\.xyz;/);
});
