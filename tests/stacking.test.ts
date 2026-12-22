// What stands on something sinks into it by what lies on it: a contact is a spring (k3/box3d.patch, glue.c contactHertz). At Box3D's own
// 30 Hz the top of ten crates stood 25 mm low and a pyramid's crates went 12.6 mm aside (docs/PHYS-VERSUS-2026-12-22.ko.md); twice as many
// pushes a sub-step carry 45 Hz. Bounds between the two, so that neither the one nor the other is lost.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

const ONE = 65536, HEAD = 'world hz=60 gravity=0,10 physics=box3d\nentity floor\n  pos -20 0 -20\n  box 40 1 40\n  solid\n';
/** Crates of one unit set down at `at` (middle of the bottom) for 10 s: how far the last one sank and the farthest any went aside, in mm. */
function stand(at: number[][]): { sunk: number; aside: number; moving: number } {
  const w = parseScene(HEAD + at.map(([x, y], i) => `entity c${i}\n  pos ${x! - 0.5} ${-1 - y!} -0.5\n  box 1 1 1\n  rigid\n`).join('')).world, ids = at.map((_, i) => w.ids.get(`c${i}`)!);
  for (let i = 0; i < 600; i++) step(w);
  const p = ids.map((id) => w.get(id, 'pos')!), v = ids.map((id) => w.get(id, 'vel')!), n = (x: unknown): number => (x as number) / ONE;
  const got = { sunk: 1000 * (n(p.at(-1)!.y) + 1 + at.at(-1)![1]!), aside: 1000 * Math.max(...p.map((q, i) => Math.hypot(n(q.x) + 0.5 - at[i]![0]!, n(q.z) + 0.5))), moving: Math.max(...v.map((q) => Math.hypot(n(q.x), n(q.y), n(q.z)))) };
  freeLink(w);
  return got;
}
test('box3d: ten crates and a pyramid stand, hardly lower than they were set down', async (t) => {
  await loadBackend('box3d');
  const tower = stand(Array.from({ length: 10 }, (_, i) => [0, i])), rows = 20;
  const pyramid = stand(Array.from({ length: rows }, (_, r) => Array.from({ length: rows - r }, (_, i) => [1.1 * (i - (rows - r - 1) / 2), r])).flat());
  for (const [name, g, sunk, aside] of [['ten crates', tower, 15, 7], ['pyramid of 20 rows', pyramid, 18, 8]] as const) {
    t.diagnostic(`${name}: top ${g.sunk.toFixed(1)} mm low, ${g.aside.toFixed(1)} mm aside`);
    assert.ok(g.sunk < sunk, `${name}: the top is ${g.sunk.toFixed(1)} mm low`);
    assert.ok(g.aside < aside, `${name}: a crate went ${g.aside.toFixed(1)} mm aside`);
    assert.equal(g.moving, 0, `${name}: still moving`);
  }
});
