// `joint spring` on every backend: without stiff= it still springs, alike whatever the mass, as one with the guide's stiff=40 damp=2 does at a mass of 1.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

const built = (rel: string): boolean => existsSync(fileURLToPath(new URL(`../backends/${rel}`, import.meta.url)));
// Each backend, on the scenes it runs by default or can be asked to run.
const ON = [
  { on: 'box2d', deep: false, ready: built('box2d/kbox2d.wasm') },
  { on: 'rapier', deep: false, ready: built('rapier/node_modules') },
  { on: 'box3d', deep: true, ready: built('box3d/kbox3d.wasm') },
  { on: 'rapier', deep: true, ready: built('rapier/node_modules') },
];

for (const { on, deep, ready } of ON) {
  const skip = ready ? false : `the ${on} backend is not installed`, where = `${on}, ${deep ? '3D' : '2D'}`;
  const crate = (name: string, x: number, y: number, density: number, joint = ''): string =>
    `entity ${name}\n  pos ${x - 0.5} ${y - 0.5}${deep ? ' -0.5' : ''}\n  box 1 1${deep ? ' 1' : ''}\n  rigid density=${density}\n${joint && `  joint spring ${joint}\n`}`;
  const world = (gravity: number, text: string) =>
    parseScene(`world hz=60 gravity=0,${gravity} physics=${on}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}${text}`).world;
  /** Where the crates' centres are along `f` after each tick, one list a crate. */
  const paths = (gravity: number, text: string, names: string[], f: 'x' | 'y', ticks: number): number[][] => {
    const w = world(gravity, text), all: number[][] = names.map(() => []);
    for (let t = 0; t < ticks; t++) {
      step(w);
      names.forEach((n, i) => all[i].push((w.get(w.ids.get(n)!, 'pos')![f] as number) / ONE + 0.5));
    }
    freeLink(w);
    return all;
  };
  /** Ticks from one swing to the next, about `rest`. */
  const swing = (path: number[], rest: number): number => {
    const up = path.flatMap((v, i) => (i && path[i - 1] < rest && v >= rest ? [i - 1 + (rest - path[i - 1]) / (v - path[i - 1])] : []));
    assert.ok(up.length > 2, `it does not swing about ${rest}: ${path.filter((_, i) => i % 30 === 0).map((v) => v.toFixed(2)).join(' ')}`);
    return (up[2] - up[0]) / 2;
  };

  test(`spring without stiff= (${where}): what hangs on it sinks 0.75 under gravity 30 and swings once a second, whatever it weighs`, { skip }, async () => {
    await loadBackend(on);
    for (const density of [0.1, 1, 100]) {
      const [y] = paths(30, crate('a', 0, 2, density, 'world 0 -2'), ['a'], 'y', 900);
      assert.ok(Math.abs(y.at(-1)! - 2.75) < 0.02, `density ${density}: at rest at ${y.at(-1)}, wanted 2.75`);
      const each = swing(y, 2.75);
      assert.ok(Math.abs(each - 60.4) < 2, `density ${density}: ${each} ticks a swing, wanted 60.4`);
    }
  });

  test(`spring without stiff= (${where}): one stretched past its length pulls, and with damp= alone too`, { skip }, async () => {
    await loadBackend(on);
    for (const more of ['', ' damp=6']) {
      const [y] = paths(0, crate('a', 0, 3, 1, `world 0 -3 length=2${more}`), ['a'], 'y', 600);
      assert.ok(Math.abs(y.at(-1)! - 2) < 0.02, `damp '${more}': at ${y.at(-1)}, wanted 2`);
    }
  });

  test(`spring without stiff= (${where}): between two bodies it goes by the heavier, whichever of them has it`, { skip }, async () => {
    await loadBackend(on);
    // Two alike swing against each other as one of half the mass does on the world: faster by the root of 2.
    const gap = (a: number, b: number): number[] => { const [xa, xb] = paths(0, crate('a', 0, 0, a) + crate('b', 3, 0, b, 'a length=2'), ['a', 'b'], 'x', 400); return xb.map((v, i) => v - xa[i]); };
    const each = swing(gap(1, 1), 2);
    assert.ok(Math.abs(each - 43) < 2, `${each} ticks a swing, wanted 43`);
    for (const [a, b] of [[1, 9], [9, 1], [1, 1000], [1000, 1]]) {
      const g = gap(a, b);
      assert.ok(Math.min(...g) > 1.5 && Math.max(...g) < 3.01 && Math.abs(g.at(-1)! - 2) < 0.01, `densities ${a} and ${b}: from ${Math.min(...g)} to ${Math.max(...g)}, at rest at ${g.at(-1)}`);
    }
    // What hangs on something light that is held sinks no further than on the world (by the lighter of the two, 20 sank 18).
    for (const heavy of [1, 5, 20]) {
      const [y] = paths(30, crate('ring', 0, 0, 1).replace('rigid', 'joint fixed world\n  rigid') + crate('load', 0, 3, heavy, 'ring'), ['load'], 'y', 1200);
      assert.ok(Math.abs(y.at(-1)! - 3.75) < 0.03, `${heavy} on a held ring of 1: at rest at ${y.at(-1)}, wanted 3.75`);
    }
  });

  test(`spring of length 0 (${where}), one that holds a body where it is, springs, and a rope of length 0 holds`, { skip }, async () => {
    await loadBackend(on);
    for (const more of ['', ' stiff=40 damp=2']) {
      const [y] = paths(30, crate('a', 0, 2, 1, `world 0 0${more}`), ['a'], 'y', 900);
      assert.ok(Math.abs(y.at(-1)! - 2.75) < 0.02, `'${more}': at rest at ${y.at(-1)}, wanted 2.75`);
    }
    const [y] = paths(30, crate('a', 0, 2, 1, 'world 0 0').replace('joint spring', 'joint rope'), ['a'], 'y', 300);
    assert.ok(Math.abs(y.at(-1)! - 2) < 0.02, `a rope of length 0: at ${y.at(-1)}, wanted 2`);
  });

  test(`spring without stiff= (${where}): is to the bit the one written stiff=40 damp=2 at a mass of 1, and 4 times both at 4`, { skip }, async () => {
    await loadBackend(on);
    const path = (density: number, more: string): number[] => paths(30, crate('a', 0, 2, density, `world 1 -2${more}`), ['a'], 'y', 300)[0];
    const bare = path(1, '');
    assert.deepEqual(bare, path(1, ' stiff=40 damp=2'));
    assert.deepEqual(path(4, ''), path(4, ' stiff=160 damp=8'));
    // What is written is used: neither value is taken for left out.
    assert.notDeepEqual(bare, path(1, ' stiff=40'));
    assert.notDeepEqual(bare, path(1, ' stiff=80 damp=2'));
    assert.notDeepEqual(bare, path(1, ' damp=6'));
  });
}
