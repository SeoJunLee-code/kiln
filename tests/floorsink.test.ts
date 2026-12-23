// What falls stops at the floor: a body slower than half its own half size a tick was not swept against anything (Box2D's and
// Box3D's safety factor), so a box that fell 0.24 in the tick before it touched was drawn up to 0.22 inside the floor for a tick.
// lab/floor-sink has the numbers of the two engines before and after. (Tiles are one skin of triangles in 3D, with blocks inside.)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

for (const on of ['box2d', 'box3d']) for (const ground of ['floor', 'tiles']) {
  const deep = on === 'box3d', z = (v: number): string => (deep ? ` ${v}` : '');
  const head = `world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}`;
  const floor = ground === 'floor' ? `entity floor\n  pos -10 5${z(-5)}\n  box 200 1${z(10)}\n  solid\n`
    : `entity floor\n  pos -10 5${z(-5)}\n  tiles${deep ? ' plane=xz' : ''} solid=# size=1 depth=1\n${`    ${'#'.repeat(40)}\n`.repeat(deep ? 10 : 1)}`;
  test(`${on}, ${ground}: a box or ball that falls 1 to 6 is never more than 0.1 inside the floor, and lies on it`, async () => {
    await loadBackend(on);
    let worst = 0;
    for (const shape of ['box', 'ball']) for (const size of [0.5, 1, 1.5]) for (let k = 0; k < 30; k++) {
      const w = parseScene(`${head}${floor}entity b\n  pos 0 ${(4 - size - k / 6).toFixed(4)}${z(-size / 2)}\n  box ${size} ${size}${z(size)}\n  rigid ${shape}\n`).world, id = w.ids.get('b')!;
      const under = (): number => (w.get(id, 'pos')!.y as number) / ONE + size - 5;
      for (let t = 0; t < 90; t++) { step(w); worst = Math.max(worst, under()); }
      assert.ok(Math.abs(under()) < 0.02, `${shape} ${size} dropped from ${(1 + k / 6).toFixed(2)} lies ${under()} off the floor`);
      freeLink(w);
    }
    assert.ok(worst <= 0.1, `one was ${worst.toFixed(3)} inside the floor`);
  });
  test(`${on}, ${ground}: sliding along a floor at 9 a second, a body that may be swept loses nothing`, async () => {
    await loadBackend(on);
    // 9 a second is 0.15 a tick: enough to be swept, less than a box of 1 has as its safety. On one long floor it loses nothing.
    const w = parseScene(`${head}${floor}entity b\n  pos 0 4${z(-0.5)}\n  box 1 1${z(1)}\n  rigid friction=0\n  vel 9 0\n`).world, id = w.ids.get('b')!;
    for (let t = 0; t < 120; t++) step(w);
    const x = (w.get(id, 'pos')!.x as number) / ONE;
    freeLink(w);
    assert.ok(Math.abs(x - 18) < 0.05, `it slid ${x} in 2 seconds at 9 a second`);
  });
}
