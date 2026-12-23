// A rigid body starts turned, and turning, as its `rot` says: on every backend, to the bit as with the same turn written as `quat`, and again after `reset:`.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';
import '../src/rules.ts';

const built = (rel: string): boolean => existsSync(fileURLToPath(new URL(`../backends/${rel}`, import.meta.url)));
const ON = [
  { on: 'box2d', deep: false, ready: built('box2d/kbox2d.wasm') },
  { on: 'rapier', deep: false, ready: built('rapier/node_modules') },
  { on: 'box3d', deep: true, ready: built('box3d/kbox3d.wasm') },
  { on: 'rapier', deep: true, ready: built('rapier/node_modules') },
];
// Half of 30 degrees: sine 0.25882, cosine 0.96593.
const TURNS = [
  { rot: 'rot 30 spin=90', quat: 'quat 0 0 0.25882 0.96593 0 0 90', flat: true },
  { rot: 'rot -30', quat: 'quat 0 0 -0.25882 0.96593', flat: true },
  { rot: 'rot 30 axis=x spin=90', quat: 'quat 0.25882 0 0 0.96593 90 0 0', flat: false },
  { rot: 'rot 30 axis=y spin=-45', quat: 'quat 0 0.25882 0 0.96593 0 -45 0', flat: false },
];

for (const { on, deep, ready } of ON) {
  const skip = ready ? false : `the ${on} backend is not installed`, where = `${on}, ${deep ? '3D' : '2D'}`, z = deep ? ' 0' : '';
  // It falls on a corner, tips off a slab under its one end, falls into the pit below and is put back.
  const path = async (turn: string, ticks: number): Promise<{ at: number[][]; fell: number[] }> => {
    await loadBackend(on);
    const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}`
      + `entity crate\n  pos 0 0${z}\n  box 2 1${deep ? ' 1' : ''}\n  rigid\n  ${turn}\nentity slab\n  pos 1.7 3${z}\n  box 1 1${deep ? ' 1' : ''}\n  solid\n`
      + `entity pit\n  pos -40 12${deep ? ' -40' : ''}\n  box 80 1${deep ? ' 80' : ''}\n  trigger crate fell\nentity again\n  when fell reset:crate\n`).world;
    const at: number[][] = [];
    for (let t = 0; t < ticks; t++) {
      step(w);
      const id = w.ids.get('crate')!, p = w.get(id, 'pos')!, q = w.get(id, 'quat');
      at.push([p.x, p.y, p.z, ...(q ? [q.x, q.y, q.z, q.w, q.sx, q.sy, q.sz] : [])] as number[]);
    }
    const fell = w.events.filter((e) => e.name === 'fell').map((e) => e.tick);
    freeLink(w);
    return { at, fell };
  };
  for (const { rot, quat, flat } of TURNS) if (deep || flat) {
    test(`${rot} (${where}): a rigid body falls and is put back as the one written ${quat}`, { skip }, async () => {
      const a = await path(rot, 240), b = await path(quat, 240), none = await path('', 1);
      assert.ok(a.fell.length > 1, `it fell, was put back and fell again: ${a.fell}`);
      assert.deepEqual(a.fell, b.fell);
      assert.notDeepEqual(a.at[0].slice(3), none.at[0].slice(3), 'it starts turned');
      // The tick it is put back it has no quat yet when written by rot: the drawing and the next tick go by the rot.
      for (let t = 0; t < a.at.length; t++) if (a.at[t].length > 3) assert.deepEqual(a.at[t], b.at[t], `after tick ${t + 1}`);
      assert.ok(a.at.filter((v) => v.length === 3).length <= a.fell.length);
    });
  }
}
