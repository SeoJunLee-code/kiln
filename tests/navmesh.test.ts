// Navigation mesh: floors at any height joined by steps and slopes, and ways cut straight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ONE } from '../src/fx.ts';
import '../src/nav.ts';
import '../src/round.ts';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const at = (w: World, name: string, f: string): number => (w.get(w.ids.get(name)!, 'pos')![f] as number) / ONE;
const box = (name: string, x: number, y: number, z: number, wd: number, h: number, d: number, more = ''): string => `entity ${name}\n  pos ${x} ${y} ${z}\n  box ${wd} ${h} ${d}\n  solid\n${more}`;
const wolf = (name: string, x: number, y: number, z: number, nav: string): string => `entity ${name}\n  pos ${x} ${y} ${z}\n  box 0.8 0.8 0.8\n  vel\n  body step=0.3\n  nav ${nav}\n`;
const goal = (name: string, x: number, y: number, z: number): string => `entity ${name}\n  pos ${x} ${y} ${z}\n  box 0.8 0.8 0.8\n`;

/** Steps until `name` is there or `ticks` pass, calling `each` after every step: the tick it got there, or -1. */
function walk(w: World, name: string, ticks: number, each?: () => void): number {
  for (let t = 0; t < ticks; t++) {
    step(w);
    each?.();
    if (w.get(w.ids.get(name)!, 'nav')!.there) return t;
  }
  return -1;
}

// A floor 12 by 12 with its top at y 0 (y is down), five stairs a quarter high along x from 4 to 9 (z 0 to 4),
// and a platform at x 9 to 12 whose top is 1.5 up.
const STAIRS = `world gravity=0,30\n${box('floor', 0, 0, 0, 12, 1, 12)}${[1, 2, 3, 4, 5].map((i) => box(`st${i}`, 3 + i, -0.25 * i, 0, 1, 0.25 * i, 4)).join('')}${box('plat', 9, -1.5, 0, 3, 1.5, 12)}`;

test('navmesh: up the stairs to a platform, which the grid cannot plan for', () => {
  const w = parseScene(`${STAIRS}${wolf('wolf', 1, -0.8, 6, 'goal 3 0.5 plane=xz mesh=1')}${goal('goal', 10.1, -2.3, 10.1)}`).world;
  let lowest = -Infinity;
  const t = walk(w, 'wolf', 900, () => { lowest = Math.max(lowest, at(w, 'wolf', 'y')); });
  assert.ok(t > 0, `ended at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')},${at(w, 'wolf', 'z')}`);
  // It never fell off a stair: its feet were never under the floor's top.
  assert.ok(lowest <= -0.8 + 1e-4);
  assert.ok(Math.abs(at(w, 'wolf', 'y') + 2.3) < 1e-3, 'on the platform');
  const grid = parseScene(`${STAIRS}${wolf('wolf', 1, -0.8, 6, 'goal 3 0.5 plane=xz')}${goal('goal', 10.1, -2.3, 10.1)}`).world;
  assert.equal(walk(grid, 'wolf', 900), -1);
});

// Two plateaus 2 high (x 0 to 3 and 9 to 12) and a bridge between them (x 3 to 9, z 5 to 7) 0.3 thick, with
// 1.7 of room under it.
const BRIDGE = `world gravity=0,30\n${box('floor', 0, 0, 0, 12, 1, 12)}${box('west', 0, -2, 0, 3, 2, 12)}${box('east', 9, -2, 0, 3, 2, 12)}${box('bridge', 3, -2, 5, 6, 0.3, 2)}`;

test('navmesh: one walks over the bridge and one under it, each on its own floor', () => {
  const w = parseScene(`${BRIDGE}${wolf('high', 1, -2.8, 1, 'g1 3 0.5 plane=xz mesh=1')}${goal('g1', 10.6, -2.8, 10.6)}`
    + `${wolf('low', 5.6, -0.8, 1, 'g2 3 0.5 plane=xz mesh=1')}${goal('g2', 5.6, -0.8, 10.6)}`).world;
  let highLow = -Infinity, lowHigh = Infinity, z = 0;
  for (let t = 0; t < 900; t++) {
    step(w);
    highLow = Math.max(highLow, at(w, 'high', 'y'));
    lowHigh = Math.min(lowHigh, at(w, 'low', 'y'));
    // Over the gap between the plateaus it is on the bridge.
    const x = at(w, 'high', 'x') + 0.4;
    // (A floor holds it up under the middle half of its footprint: its middle is within 0.2 of the bridge.)
    if (x > 3.4 && x < 8.6) assert.ok(at(w, 'high', 'z') + 0.4 > 4.8 && at(w, 'high', 'z') + 0.4 < 7.2, `off the bridge at ${x},${at(w, 'high', 'z')}`);
    z = Math.max(z, at(w, 'low', 'z'));
  }
  assert.ok(w.get(w.ids.get('high')!, 'nav')!.there && w.get(w.ids.get('low')!, 'nav')!.there);
  assert.ok(highLow <= -2.8 + 1e-4, `the one above went down to ${highLow}`);
  assert.ok(lowHigh >= -0.8 - 1e-4, `the one below went up to ${lowHigh}`);
});

test('navmesh: up a slope (a poly through the depth of its box) to a platform', () => {
  // The slope rises from the floor at x 4 to 2 up at x 8, across z 0 to 12; the platform beyond is 2 up.
  const w = parseScene(`world gravity=0,30\n${box('floor', 0, 0, 0, 12, 1, 12)}${box('ramp', 4, -2, 0, 4, 2, 12, '  poly 0,2,4,0,4,2\n')}${box('plat', 8, -2, 0, 4, 2, 12)}`
    + `${wolf('wolf', 1, -0.8, 1, 'goal 3 0.5 plane=xz mesh=1')}${goal('goal', 10.1, -2.8, 10.1)}`).world;
  assert.ok(walk(w, 'wolf', 900) > 0, `ended at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')},${at(w, 'wolf', 'z')}`);
  assert.ok(Math.abs(at(w, 'wolf', 'y') + 2.8) < 1e-3);
});

test('navmesh: seen from above, the way is cut straight: no longer than the straight line round the pillar', () => {
  // From (1.5, 1.5) to (9.5, 6.5) past a pillar at x 4 to 5, y 0 to 4, centres: the shortest way for a box of 0.8
  // goes by the corner of the pillar widened by 0.4 each way, (3.6, 4.4), and from there straight on.
  const scene = (mesh: string): string => `${box('pillar', 4, 0, 0, 1, 4, 1)}entity a\n  pos 1.1 1.1\n  box 0.8 0.8\n  vel\n  nav goal 3${mesh}\nentity goal\n  pos 9.1 6.1\n  box 0.8 0.8\n`;
  const length = (mesh: string): number => {
    const w = parseScene(scene(mesh)).world;
    let px = at(w, 'a', 'x'), py = at(w, 'a', 'y'), sum = 0;
    assert.ok(walk(w, 'a', 900, () => {
      const x = at(w, 'a', 'x'), y = at(w, 'a', 'y');
      sum += Math.sqrt((x - px) ** 2 + (y - py) ** 2);
      px = x; py = y;
      // Never in the pillar.
      assert.ok(!(x + 0.8 > 4 && x < 5 && y + 0.8 > 0 && y < 4), `in the pillar at ${x},${y}`);
    }) > 0);
    return sum;
  };
  const shortest = Math.sqrt(2.1 ** 2 + 2.9 ** 2) + Math.sqrt(5.9 ** 2 + 2.1 ** 2);
  const mesh = length(' mesh=1'), grid = length('');
  assert.ok(mesh < shortest * 1.02, `mesh ${mesh}, shortest ${shortest}`);
  assert.ok(grid > shortest * 1.04, `grid ${grid}, mesh ${mesh}, shortest ${shortest}`);
});

test('navmesh: ground that counts more is gone round, and ground that counts nothing is never entered', () => {
  // A swamp across the straight way from (1.5, 4.5) to (11.5, 4.5): x 5 to 7, y 2 to 7. Round it is 2.5 longer.
  const scene = (k: string): string => `entity swamp\n  pos 5 2\n  box 2 5\n${k ? `  navcost ${k}\n` : ''}entity a\n  pos 1.1 4.1\n  box 0.8 0.8\n  vel\n  nav goal 3 mesh=1\nentity goal\n  pos 11.1 4.1\n  box 0.8 0.8\n`;
  for (const k of ['', '5', '0']) {
    const w = parseScene(scene(k)).world;
    let inside = 0;
    assert.ok(walk(w, 'a', 900, () => {
      const x = at(w, 'a', 'x') + 0.4, y = at(w, 'a', 'y') + 0.4;
      // (A cell counts by its middle, and a line is looked along every quarter cell: a corner may be cut by a little.)
      if (x > 5.1 && x < 6.9 && y > 2.1 && y < 6.9) inside++;
    }) > 0, `k ${k}`);
    // Without a cost it goes straight through; five times, or never, it goes round.
    if (k) assert.equal(inside, 0, `k ${k}: ${inside} ticks in the swamp`);
    else assert.ok(inside > 20);
  }
});

test('navmesh: a link takes a walker through a wall it has no way round, and says so once', () => {
  // Two rooms with no door; a pad in each, linked.
  const rooms = 'entity walls\n  pos 0 0\n  tiles\n    ###########\n    #....#....#\n    #....#....#\n    #....#....#\n    ###########\n';
  const scene = (oneway: string, from: number): string => `${rooms}entity pad\n  pos 3 1\n  box 1 1\n  navlink pad2 event=beamed${oneway}\nentity pad2\n  pos 7 3\n  box 1 1\n`
    + `entity a\n  pos ${from}.1 2.1\n  box 0.8 0.8\n  vel\n  nav goal 3 mesh=1\nentity goal\n  pos ${from === 1 ? 9 : 1}.1 1.1\n  box 0.8 0.8\n`;
  const w = parseScene(scene('', 1)).world;
  let beamed = 0;
  assert.ok(walk(w, 'a', 900, () => {
    beamed += w.events.filter((e) => e.name === 'beamed' && e.tick === w.tick - 1).length;
    const x = at(w, 'a', 'x');
    assert.ok(x + 0.8 <= 5 + 1e-9 || x >= 6 - 1e-9, `in the wall at ${x}`);
  }) > 0);
  assert.equal(beamed, 1);
  // Back the other way it takes the link from its far end; one way only, it cannot.
  assert.ok(walk(parseScene(scene('', 8)).world, 'a', 900) > 0);
  assert.equal(walk(parseScene(scene(' oneway=1', 8)).world, 'a', 600), -1);
});

test('navmesh: a link up to a platform on a 3D floor puts the walker on the platform', () => {
  // A lift pad on the floor (its bottom on the floor's top) linked to a pad on the platform, 3 up with no stairs.
  const pads = 'entity lift\n  pos 5 -1 5\n  box 1 1 1\n  navlink top\nentity top\n  pos 9 -4 5\n  box 1 1 1\n';
  const w = parseScene(`world gravity=0,30\n${box('floor', 0, 0, 0, 12, 1, 12)}${box('plat', 8, -3, 0, 4, 3, 12)}${pads}`
    + `${wolf('wolf', 1, -0.8, 1, 'goal 3 0.5 plane=xz mesh=1')}${goal('goal', 10.1, -3.8, 10.1)}`).world;
  assert.ok(walk(w, 'wolf', 900) > 0, `ended at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')},${at(w, 'wolf', 'z')}`);
  assert.ok(Math.abs(at(w, 'wolf', 'y') + 3.8) < 1e-3);
});

// Pinned: CI runs this on three operating systems.
const PINNED = 'ab8db60b';
test('navmesh: same scene, same walk on every machine; a saved state goes on the same way', () => {
  const scene = `${BRIDGE}${wolf('high', 1, -2.8, 1, 'g1 3 0.5 plane=xz mesh=1')}${goal('g1', 10.6, -2.8, 10.6)}${wolf('low', 5.6, -0.8, 1, 'g2 3 0.5 plane=xz mesh=1 avoid=0.4')}${goal('g2', 5.6, -0.8, 10.6)}`;
  const w = parseScene(scene).world;
  for (let t = 0; t < 77; t++) step(w);
  const copy = parseScene(serialize(w)).world;
  copy.tick = w.tick;
  for (let t = 0; t < 400; t++) { step(w); step(copy); }
  assert.equal(hash(copy), hash(w));
  assert.equal(hash(w), PINNED);
});

test('navmesh: a cost below 0, a link to no entity, and either without a box are warned about', async () => {
  const text = (await command('check', { scene: 'entity p\n  pos 0 0\n  box 1 1\n  navlink nowhere\nentity q\n  pos 3 0\n  navcost 2\nentity s\n  pos 0 0\n  box 1 1\n  navcost -1\n' })).text;
  assert.match(text, /^W K311 scene navcost on 's' is below 0/m);
  assert.match(text, /^W K311 scene navlink on 'p' goes to 'nowhere'/m);
  assert.match(text, /^W K311 scene 'q' has navcost but no box/m);
});
