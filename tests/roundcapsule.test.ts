// `rigid capsule` no taller than wide is a ball, on every backend. (Box2D makes no shape of a capsule that short: the body had no weight and met nothing, and nothing said so.)
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

const built = (rel: string): boolean => existsSync(fileURLToPath(new URL(`../backends/${rel}`, import.meta.url)));
for (const { on, deep, ready } of [
  { on: 'box2d', deep: false, ready: built('box2d/kbox2d.wasm') },
  { on: 'rapier', deep: false, ready: built('rapier/node_modules') },
  { on: 'box3d', deep: true, ready: built('box3d/kbox3d.wasm') },
  { on: 'rapier', deep: true, ready: built('rapier/node_modules') },
]) {
  const skip = ready ? false : `the ${on} backend is not installed`, z = (v: number): string => (deep ? ` ${v}` : '');
  // Wide as tall, wider than tall, and a hair on either side of the length Box2D takes for none (0.005).
  for (const [wide, tall] of [[1, 1], [0.6, 0.6], [1, 0.5], [1, 1.004], [1, 1.006]]) {
    test(`${on}, ${deep ? '3D' : '2D'}: a rigid capsule ${wide} wide and ${tall} tall falls, lies on the floor and is pushed`, { skip }, async () => {
      await loadBackend(on);
      const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}`
        + `entity floor\n  pos -10 5${z(-10)}\n  box 20 1${z(20)}\n  solid\nentity b\n  pos 0 ${3 - tall}${z(0)}\n  box ${wide} ${tall}${z(wide)}\n  rigid capsule\n`).world;
      const id = w.ids.get('b')!, at = (f: string): number => (w.get(id, 'pos')![f] as number) / ONE;
      for (let t = 0; t < 120; t++) step(w);
      assert.ok(Math.abs(at('y') + tall / 2 + wide / 2 - 5) < 0.02, `its middle is at y ${at('y') + tall / 2}, half its width above the floor at 5`);
      const x = at('x');
      w.add(id, 'vel', { x: 3 * ONE, y: 0, z: 0 });
      for (let t = 0; t < 30; t++) step(w);
      assert.ok(at('x') > x + 0.5, `it rolls: ${at('x') - x}`);
      freeLink(w);
    });
  }
}
