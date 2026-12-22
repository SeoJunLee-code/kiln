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
// Two pushes a sub-step throw what overlaps apart faster too: at the speed Box3D parts at (3 units a second), 1.4 a second here, and 1.1 with one push.
// So two moving bodies less than half a unit deep part at half that; what is deeper, or in a floor, comes out as fast as before (97 ticks for
// the big ones with one push).
test('box3d: crates set down inside each other or in the floor come out soon, and are not thrown', async (t) => {
  await loadBackend('box3d');
  for (const [name, size, at, ticks, fastest] of [['on top', 1, [[0, 0], [0, 0.4]], 40, 1], ['in the floor', 1, [[0, -0.6]], 13, 0.6], ['big, on top', 3, [[0, 0], [0, 0.6]], 85, 1.6]] as const) {
    const w = parseScene(HEAD.replace('0,10', '0,15') + at.map(([x, y], i) => `entity c${i}\n  pos ${x - size / 2} ${-size - y} ${-size / 2}\n  box ${size} ${size} ${size}\n  rigid\n`).join('')).world, ids = at.map((_, i) => w.ids.get(`c${i}`)!);
    let out = 0, top = 0;
    for (let i = 1; i <= 120; i++) {
      step(w);
      const y = ids.map((id) => (w.get(id, 'pos')!.y as number) / ONE), v = ids.map((id) => w.get(id, 'vel')!);
      top = Math.max(top, ...v.map((q) => Math.hypot(q.x as number, q.y as number, q.z as number) / ONE));
      if (size - (at.length > 1 ? y[0]! - y[1]! : -y[0]!) > 0.01) out = i;
    }
    freeLink(w);
    t.diagnostic(`${name}: out after ${out} ticks, ${top.toFixed(2)} a second at most`);
    assert.ok(out <= ticks && top < fastest, `${name}: out after ${out} ticks, ${top.toFixed(2)} a second`);
  }
});

// Box2D, the 2D default, is the same spring: pushed three times a sub-step it carries 60 Hz (kb/box2d.patch, kb/glue.c contactHertz).
test('box2d: ten crates and a pyramid stand, and crates set down inside each other come out soon and are not thrown', async (t) => {
  await loadBackend('box2d');
  const head = 'world hz=60 gravity=0,15 physics=box2d\nentity floor\n  pos -20 0\n  box 40 1\n  solid\n';
  const play = (at: number[][], ticks: number, each: (y: number[], speed: number, tick: number) => void): { sunk: number; aside: number } => {
    const w = parseScene(head + at.map(([x, y], i) => `entity c${i}\n  pos ${x! - 0.5} ${-1 - y!}\n  box 1 1\n  rigid\n`).join('')).world, ids = at.map((_, i) => w.ids.get(`c${i}`)!), n = (x: unknown): number => (x as number) / ONE;
    for (let i = 1; i <= ticks; i++) { step(w); each(ids.map((id) => n(w.get(id, 'pos')!.y)), Math.max(...ids.map((id) => { const v = w.get(id, 'vel')!; return Math.hypot(n(v.x), n(v.y)); })), i); }
    const p = ids.map((id) => w.get(id, 'pos')!);
    freeLink(w);
    return { sunk: 1000 * (n(p.at(-1)!.y) + 1 + at.at(-1)![1]!), aside: 1000 * Math.max(...p.map((q, i) => Math.abs(n(q.x) + 0.5 - at[i]![0]!))) };
  };
  const rows = 20, pyramid = Array.from({ length: rows }, (_, r) => Array.from({ length: rows - r }, (_, i) => [1.1 * (i - (rows - r - 1) / 2), r])).flat();
  for (const [name, at, sunk, aside] of [['ten crates', Array.from({ length: 10 }, (_, i) => [0, i]), 18, 5], ['pyramid of 20 rows', pyramid, 20, 8]] as const) {
    let last = 1;
    const g = play(at as number[][], 600, (_, speed) => { last = speed; });
    t.diagnostic(`${name}: top ${g.sunk.toFixed(1)} mm low, ${g.aside.toFixed(1)} mm aside`);
    assert.ok(g.sunk < sunk && g.aside < aside, `${name}: ${g.sunk.toFixed(1)} mm low, ${g.aside.toFixed(1)} mm aside`);
    assert.equal(last, 0, `${name}: still moving`);
  }
  for (const [name, at, ticks, fastest] of [['on top', [[0, 0], [0, 0.4]], 42, 1.1], ['in the floor', [[0, -0.6]], 18, 0.6]] as const) {
    let out = 0, top = 0;
    play(at as unknown as number[][], 120, (y, speed, tick) => { top = Math.max(top, speed); if ((y.length > 1 ? 1 - (y[0]! - y[1]!) : y[0]! + 1) > 0.01) out = tick; });
    t.diagnostic(`${name}: out after ${out} ticks, ${top.toFixed(2)} a second at most`);
    assert.ok(out <= ticks && top < fastest, `${name}: out after ${out} ticks, ${top.toFixed(2)} a second`);
  }
});

// Joints solved three times a sub-step and twice as stiff, and a rope that is pulled in by what its load's way round it takes it out
// (kb/box2d.patch). Before, a rope on a mover that turns round opened by up to 24.5 mm here, and the beam hung 361 mm low.
test('box2d: a rope on a mover that turns round in one tick keeps its length, and a beam of welded boxes hardly bends', async (t) => {
  await loadBackend('box2d');
  const head = 'world hz=60 gravity=0,20 physics=box2d\nentity far\n  pos 0 500\n  box 1 1\n  solid\n', n = (x: unknown): number => (x as number) / ONE;
  for (const v of [2, 4, 6, 8]) {
    const w = parseScene(`${head}entity m\n  pos -0.4 -0.2\n  box 0.8 0.4\n  vel\n  pace x -2 2 ${v}\nentity b\n  pos -0.3 0.35\n  box 0.6 0.3\n  rigid\n  joint rope m length=0.8\n`).world, m = w.ids.get('m')!, b = w.ids.get('b')!; let open = 0;
    for (let i = 0; i < 600; i++) { step(w); const p = w.get(m, 'pos')!, q = w.get(b, 'pos')!; open = Math.max(open, Math.hypot(n(p.x) + 0.4 - n(q.x) - 0.3, n(p.y) + 0.2 - n(q.y) - 0.15) - 0.8); }
    freeLink(w);
    t.diagnostic(`rope, mover at ${v}: open ${(1000 * open).toFixed(2)} mm`);
    assert.ok(open < 0.002, `mover at ${v}: the rope is ${(1000 * open).toFixed(1)} mm longer`);
  }
  const w = parseScene(head + Array.from({ length: 5 }, (_, i) => `entity b${i}\n  pos ${0.6 * i} -0.15\n  box 0.6 0.3\n  rigid\n  joint fixed ${i ? `b${i - 1}` : 'world'} -0.3 0\n`).join('')).world; let low = 0;
  for (let i = 0; i < 600; i++) { step(w); low = Math.max(low, n(w.get(w.ids.get('b4')!, 'pos')!.y) + 0.15); }
  freeLink(w);
  t.diagnostic(`beam of five: its end ${(1000 * low).toFixed(1)} mm low at most`);
  assert.ok(low < 0.2, `the beam's end is ${(1000 * low).toFixed(1)} mm low`);
});
