// Avoidance: nav walkers with `avoid` keep clear of each other (ORCA), the same way everywhere.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { ONE } from '../src/fx.ts';
import '../src/nav.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const centre = (w: World, name: string, a: 'x' | 'y' | 'z'): number => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, b = w.get(id, 'box')!;
  return ((p[a] as number) + ((b[a === 'x' ? 'w' : a === 'y' ? 'h' : 'd'] as number) >> 1)) / ONE;
};

/** `n` walkers on a circle of radius `r`, each walking to the point across from it; on plane xz when `flat`. */
function ring(n: number, r: number, avoid: string, flat = false): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    // Corners from the integer table of angles would do as well: these are written into the scene to two places.
    const a = (2 * Math.PI * i) / n, x = (r * Math.cos(a)).toFixed(2), y = (r * Math.sin(a)).toFixed(2);
    const gx = (-Number(x)).toFixed(2), gy = (-Number(y)).toFixed(2);
    const at = (u: string, v: string): string => (flat ? `${u} 0 ${v}` : `${u} ${v}`);
    s += `entity w${i}\n  pos ${at(x, y)}\n  box 0.8 0.8${flat ? ' 0.8' : ''}\n  vel\n  nav g${i} 3${flat ? ' plane=xz' : ''}${avoid ? ` avoid=${avoid}` : ''}\n`;
    s += `entity g${i}\n  pos ${at(gx, gy)}\n  box 0.8 0.8${flat ? ' 0.8' : ''}\n`;
  }
  return s;
}

/** Steps `ticks` times; the least distance between the centres of any two of `names` along the floor (x and `v`). */
function closest(w: World, names: string[], ticks: number, v: 'y' | 'z' = 'y'): number {
  let least = Infinity;
  for (let t = 0; t < ticks; t++) {
    step(w);
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const du = centre(w, names[i], 'x') - centre(w, names[j], 'x'), dv = centre(w, names[i], v) - centre(w, names[j], v);
      least = Math.min(least, Math.sqrt(du * du + dv * dv));
    }
  }
  return least;
}
const arrived = (w: World, names: string[]): number => names.filter((n) => w.get(w.ids.get(n)!, 'nav')!.there).length;
const walkers = (n: number): string[] => Array.from({ length: n }, (_, i) => `w${i}`);

test('avoid: eight walkers that cross a circle all get across and never come closer than their two radii', () => {
  const w = parseScene(ring(8, 6, '0.5')).world;
  // Radius 0.5 each: centres at least 1 apart. A tick's rounding to fixed-point may take off a little.
  const least = closest(w, walkers(8), 900);
  assert.ok(least > 0.99, `came to ${least}`);
  assert.equal(arrived(w, walkers(8)), 8);
  // Without avoid they go through the middle together.
  const bare = parseScene(ring(8, 6, '')).world;
  assert.ok(closest(bare, walkers(8), 900) < 0.1);
  assert.equal(arrived(bare, walkers(8)), 8);
});

test('avoid: twenty-four walkers, and the same on a 3D floor', () => {
  const w = parseScene(ring(24, 8, '0.5')).world;
  assert.ok(closest(w, walkers(24), 1500) > 0.99);
  assert.equal(arrived(w, walkers(24)), 24);
  const f = parseScene(ring(6, 5, '0.4', true)).world;
  assert.ok(closest(f, walkers(6), 900, 'z') > 0.79);
  assert.equal(arrived(f, walkers(6)), 6);
});

test('avoid: one that avoids goes round one that does not, which keeps its way', () => {
  // b walks the line y = 0.5 from right to left and does not give way; a walks it the other way and does.
  const b = `entity b\n  pos 5 0.1\n  box 0.8 0.8\n  vel\n  nav gb 2\nentity gb\n  pos -5 0.1\n  box 0.8 0.8\n`;
  const w = parseScene(`entity a\n  pos -5 0.1\n  box 0.8 0.8\n  vel\n  nav ga 2 avoid=0.5\nentity ga\n  pos 5 0.1\n  box 0.8 0.8\n${b}`).world;
  const alone = parseScene(b).world;
  let least = Infinity;
  for (let t = 0; t < 600; t++) {
    step(w); step(alone);
    // b goes as it would alone: a takes all of the change.
    assert.equal(centre(w, 'b', 'x'), centre(alone, 'b', 'x'));
    assert.equal(centre(w, 'b', 'y'), centre(alone, 'b', 'y'));
    const du = centre(w, 'a', 'x') - centre(w, 'b', 'x'), dv = centre(w, 'a', 'y') - centre(w, 'b', 'y');
    // b's own radius is half its box: 0.4.
    least = Math.min(least, Math.sqrt(du * du + dv * dv));
  }
  assert.ok(least > 0.89, `came to ${least}`);
  assert.equal(arrived(w, ['a', 'b']), 2);
});

test('avoid: two that meet in a corridor pass each other, and neither enters a wall', () => {
  const hall = 'entity walls\n  pos 0 0\n  tiles\n    ############\n    #..........#\n    #..........#\n    ############\n';
  const w = parseScene(`${hall}entity a\n  pos 1.1 1.1\n  box 0.8 0.8\n  vel\n  nav ga 3 avoid=0.45\nentity ga\n  pos 10.1 1.1\n  box 0.8 0.8\n`
    + `entity b\n  pos 10.1 1.1\n  box 0.8 0.8\n  vel\n  nav gb 3 avoid=0.45\nentity gb\n  pos 1.1 1.1\n  box 0.8 0.8\n`).world;
  for (let t = 0; t < 900; t++) {
    step(w);
    for (const n of ['a', 'b']) {
      const y = centre(w, n, 'y');
      assert.ok(y > 1.399 && y < 2.601, `${n} in the wall at y ${y}`);
    }
  }
  assert.equal(arrived(w, ['a', 'b']), 2);
});

// Pinned: CI runs this on three operating systems.
const PINNED = '8701fafe';
test('avoid: same scene, same walk on every machine; a saved state goes on the same way', () => {
  const scene = `world seed=1\n${ring(12, 6, '0.45')}`;
  const w = parseScene(scene).world;
  for (let t = 0; t < 120; t++) step(w);
  const copy = parseScene(serialize(w)).world;
  copy.tick = w.tick;
  for (let t = 0; t < 300; t++) { step(w); step(copy); }
  assert.equal(hash(copy), hash(w));
  assert.equal(hash(w), PINNED);
});

test('avoid: a negative radius is refused', async () => {
  const text = (await command('check', { scene: 'entity a\n  pos 0 0\n  box 1 1\n  vel\n  nav b 1 avoid=-1\nentity b\n  pos 3 0\n  box 1 1\n' })).text;
  assert.match(text, /K104/);
});
