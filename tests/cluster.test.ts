// Clustered lighting (web/cluster.ts, `sky lamps`): the cells the CPU fills hold every lamp that
// can light a pixel in them, and the shader looks a pixel's cell up the same way. Also: every part
// that changes the renderer's shaders finds its lines in them as written and as a build ships them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bin, clustered, GRID, NEAR } from '../web/cluster.ts';
import { frameOf } from '../web/mesh.ts';
import type { Lamp } from '../web/mesh.ts';

// A seeded random number in [0, 1).
const random = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

// The shader's cellOf, in the GPU's coordinates (y up).
const cellOf = (vp: ArrayLike<number>, p: number[], scale: number): number => {
  const c = [0, 1, 2, 3].map((r) => vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]);
  const [X, Y, Z] = GRID;
  const tx = Math.floor(Math.min(Math.max((c[0] / c[3] * 0.5 + 0.5) * X, 0), X - 1));
  const ty = Math.floor(Math.min(Math.max((c[1] / c[3] * 0.5 + 0.5) * Y, 0), Y - 1));
  const z = Math.floor(Math.min(Math.max(Math.log(Math.max(c[3], 1e-6) / NEAR) * scale, 0), Z - 1));
  return (z * Y + ty) * X + tx;
};

test('cluster: each lamp is in the cell of every point it reaches that the camera sees', () => {
  const rand = random(7);
  for (let round = 0; round < 6; round++) {
    const target = [rand() * 20 - 10, -1, rand() * 20 - 10], eye = [target[0] + rand() * 8 - 4, -3 - rand() * 4, target[2] + 6 + rand() * 4, 40];
    const [e, , , vp] = frameOf(eye, target, 55, 16 / 9, true);
    const lamps: Lamp[] = Array.from({ length: 200 }, () => ({ p: [rand() * 60 - 30, -rand() * 4, rand() * 60 - 40], color: [1, 1, 1], range: 0.5 + rand() * 4 }));
    const b = bin(lamps, vp, e[3], 1024, target);
    assert.equal(b.count, 200);
    let checked = 0;
    lamps.forEach((l, n) => {
      for (let k = 0; k < 40; k++) {
        // A point inside the lamp's reach, in the GPU's coordinates.
        const d = [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1], len = Math.hypot(...d) || 1, r = l.range * rand();
        const p = [l.p[0] + (d[0] / len) * r, -l.p[1] + (d[1] / len) * r, l.p[2] + (d[2] / len) * r];
        const c = [0, 1, 2, 3].map((row) => vp[row] * p[0] + vp[4 + row] * p[1] + vp[8 + row] * p[2] + vp[12 + row]);
        if (c[3] <= 0.1 || Math.abs(c[0]) > c[3] || Math.abs(c[1]) > c[3]) continue;
        const cell = cellOf(vp, p, b.scale), first = b.cells[cell * 2], count = b.cells[cell * 2 + 1];
        assert.ok([...b.picks.subarray(first, first + count)].includes(n), `lamp ${n} is not in the cell of a point it reaches (round ${round})`);
        checked++;
      }
    });
    assert.ok(checked > 1000, `only ${checked} points were in view`);
    // A pixel pays for a few lamps, not for all of them.
    const filled = [...Array(GRID[0] * GRID[1] * GRID[2]).keys()].map((c) => b.cells[c * 2 + 1]).filter((n) => n);
    assert.ok(Math.max(...filled) < 60, `a cell holds ${Math.max(...filled)} of 200 lamps`);
  }
});

test('cluster: lamps out of view are left out, and past the most, the ones nearest what the camera looks at count', () => {
  const target = [0, -1, 0], [e, , , vp] = frameOf([0, -3, 8, 50], target, 55, 1, true);
  const lamp = (x: number, z: number): Lamp => ({ p: [x, -1, z], color: [1, 0, 0], range: 1 });
  // Behind the eye, and far off to one side: no cell holds them.
  const b = bin([lamp(0, 20), lamp(80, 0), lamp(0, 0)], vp, e[3], 1024, target);
  const holders = (n: number): number => { let k = 0; for (let c = 0; c < b.cells.length / 2; c++) for (let j = 0; j < b.cells[c * 2 + 1]; j++) if (b.picks[b.cells[c * 2] + j] === n) k++; return k; };
  assert.deepEqual([holders(0), holders(1)], [0, 0]);
  assert.ok(holders(2) > 0);
  // With room for two, the two nearest the target, in that order of the lamps given.
  const near = bin([lamp(9, 0), lamp(1, 0), lamp(5, 0), lamp(0, 2)], vp, e[3], 2, target);
  assert.equal(near.count, 2);
  // A lamp is written as the shader reads it: position (y up), range, color, where its shadow is (the part `shade`; none),
  // and its cone (the part `spot`, 12 numbers a lamp: one that lights all round, tests/spot.test.ts).
  assert.deepEqual([near.lights[0], near.lights[12]], [1, 0]);
  assert.deepEqual([...near.lights.subarray(0, 12)], [1, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0, -1]);
});

/** The renderer's shaders as written, and as `build` ships them (src/squeeze.ts takes the indentation out of a `shader` template). */
async function shaders(): Promise<{ main: string; depth: string }[]> {
  const { squeeze } = await import('../src/squeeze.ts');
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  return [gpu, squeeze(gpu)].map((text) => {
    const get = (name: string): string => new RegExp(`const ${name} ?= ?(?:/\\*shader\\*/ )?\`([^\`]*)\`;`).exec(text)![1];
    const frame = get('FRAME').replace('${MAX_LAMPS}', '32');
    return { main: get('MAIN').replace('${FRAME}', frame), depth: get('DEPTH').replace('${FRAME}', frame) };
  });
}

test('cluster: the main shader reads the lamps of its cell, and says so if its loops are gone', async () => {
  for (const { main } of await shaders()) {
    const out = clustered(main);
    assert.equal(out.split('let cell = cells[cellOf(f.world)];').length, 3);
    assert.doesNotMatch(out, /frame\.lamps\[i\]|frame\.count\.x/);
    assert.equal(out.split('lights[i]').length, 5);
    assert.match(out, /@group\(2\) @binding\(0\) var<storage> lights: array<Lamp>;/);
    assert.match(out, new RegExp(`return \\(z \\* ${GRID[1]}u \\+ t\\.y\\) \\* ${GRID[0]}u \\+ t\\.x;`));
    assert.throws(() => clustered(main.replace('u32(frame.count.x)', 'n')), /no longer has/);
  }
});

test('shaders: every part that changes them finds its lines as they are written and as a build ships them', async () => {
  const [written, built] = await shaders();
  assert.ok(built.main.length < written.main.length - 200, 'a build takes the shader\'s indentation out');
  assert.doesNotMatch(built.main, /\n[ \t]/);
  const { linearMain } = await import('../web/post.ts');
  const { layeredDepth } = await import('../web/cascade.ts');
  const { backdrop } = await import('../web/sky.ts');
  for (const { main, depth } of [written, built]) {
    for (const [ao, motion] of [[false, false], [true, false], [false, true], [true, true]]) {
      assert.ok(linearMain(main, ao, motion).length > main.length - 200);
      assert.ok(linearMain(clustered(main), ao, motion).includes('lights[i]'));
    }
    assert.match(layeredDepth(depth), /frame\.light\[layer\]/);
    assert.match(backdrop(main), /fn env\(d: vec3f, k: f32\) -> vec3f \{[^]*return c\.rgb \* c\.a \* 8\.0;\n\}/);
    assert.match(main, /fn neutral[^]*?\n}/);
  }
});
