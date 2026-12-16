// Navigation seen from the side: a body under gravity walks, falls off edges and jumps to its target.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ONE } from '../src/fx.ts';
import '../src/nav.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

// Two ledges over a floor: the lower one (x 8 to 12, top at y 5) and the upper one (x 12 to 17, top at y 3).
const LEDGES = [
  '####################',
  '#..................#',
  '#..................#',
  '#...........#####..#',
  '#..................#',
  '#.......####.......#',
  '#..................#',
  '#..................#',
  '####################',
];
// A floor at y 5 with a pit three wide (x 8 to 11) down to y 8.
const PIT = [
  '######################',
  '#....................#',
  '#....................#',
  '#....................#',
  '#....................#',
  '########...###########',
  '########...###########',
  '########...###########',
  '######################',
];
const level = (rows: string[]): string => `world gravity=0,30\nentity level\n  pos 0 0\n  tiles\n${rows.map((r) => `    ${r}\n`).join('')}`;
const walker = (name: string, x: number, y: number, nav: string): string => `entity ${name}\n  pos ${x} ${y}\n  box 0.8 0.8\n  vel\n  body\n  nav ${nav}\n`;
const thing = (name: string, x: number, y: number): string => `entity ${name}\n  pos ${x} ${y}\n  box 0.8 0.8\n`;
const at = (w: World, name: string, f: string): number => (w.get(w.ids.get(name)!, 'pos')![f] as number) / ONE;

/** Steps until `name` is there or `ticks` pass; fails if its box ever overlaps a wall of `rows`. The tick it got there, or -1. */
function walk(w: World, rows: string[], name: string, ticks: number, each?: (w: World) => void): number {
  for (let t = 0; t < ticks; t++) {
    step(w);
    const x = at(w, name, 'x'), y = at(w, name, 'y');
    for (let r = Math.floor(y); r <= Math.floor(y + 0.8 - 1e-9); r++) for (let c = Math.floor(x); c <= Math.floor(x + 0.8 - 1e-9); c++) {
      assert.notEqual(rows[r]?.[c], '#', `${name} in the wall at ${x},${y} on tick ${t}`);
    }
    each?.(w);
    if (w.get(w.ids.get(name)!, 'nav')!.there) return t;
  }
  return -1;
}

test('nav side view: it jumps from the floor to the lower ledge and from there to the upper one', () => {
  const w = parseScene(level(LEDGES) + walker('wolf', 3.1, 7.2, 'goal 4 jump=14 event=caught') + thing('goal', 15.1, 2.2)).world;
  let highest = 99, jumps = 0, events = 0, was = 1;
  const t = walk(w, LEDGES, 'wolf', 900, (w) => {
    highest = Math.min(highest, at(w, 'wolf', 'y'));
    // Off the ground going up: a jump (a fall leaves it going down).
    const on = w.get(w.ids.get('wolf')!, 'body')!.grounded as number;
    if (was && !on && (w.get(w.ids.get('wolf')!, 'vel')!.y as number) < 0) jumps++;
    was = on;
    events += w.events.filter((e) => e.name === 'caught' && e.tick === w.tick - 1).length;
  });
  assert.ok(t > 0, `never got there: at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')}`);
  assert.equal(jumps, 2);
  assert.equal(events, 1);
  assert.ok(Math.abs(at(w, 'wolf', 'x') - 15.1) < 1e-4 && Math.abs(at(w, 'wolf', 'y') - 2.2) < 1e-4);
  // Its apex is 14² / (2 × 30) = 3.27 above where it left: from the lower ledge's top (5) the feet reach 1.73, the box's top 0.93.
  assert.ok(highest > 0.9 && highest < 1.2, `highest ${highest}`);
});

test('nav side view: a jump too low for the ledges takes it as near as it can get, under the target', () => {
  // 11² / 60 = 2.02 up: not the 3 from the floor to the lower ledge.
  const w = parseScene(level(LEDGES) + walker('wolf', 3.1, 7.2, 'goal 4 jump=11') + thing('goal', 15.1, 2.2)).world;
  assert.equal(walk(w, LEDGES, 'wolf', 600), -1);
  assert.ok(Math.abs(at(w, 'wolf', 'x') - 15.1) < 1e-4 && Math.abs(at(w, 'wolf', 'y') - 7.2) < 1e-4, `at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')}`);
});

test('nav side view: it walks off the ledges and falls to a target on the floor, with no jump', () => {
  const w = parseScene(level(LEDGES) + walker('wolf', 15.1, 2.2, 'goal 3') + thing('goal', 3.1, 7.2)).world;
  assert.ok(walk(w, LEDGES, 'wolf', 900) > 0, `ended at ${at(w, 'wolf', 'x')},${at(w, 'wolf', 'y')}`);
});

test('nav side view: it jumps the pit and never falls in', () => {
  const w = parseScene(level(PIT) + walker('wolf', 2.1, 4.2, 'goal 4 jump=14') + thing('goal', 17.1, 4.2)).world;
  let lowest = 0;
  assert.ok(walk(w, PIT, 'wolf', 900, (w) => { lowest = Math.max(lowest, at(w, 'wolf', 'y')); }) > 0);
  assert.ok(lowest <= 4.2 + 1e-9, `went down to ${lowest}`);
  // Without a jump the far side cannot be reached; it stays out of the pit as well, at the edge (manhattan distance ties go to the cheaper cell).
  const stuck = parseScene(level(PIT) + walker('wolf', 2.1, 4.2, 'goal 4') + thing('goal', 17.1, 4.2)).world;
  assert.equal(walk(stuck, PIT, 'wolf', 600), -1);
  assert.ok(at(stuck, 'wolf', 'y') <= 4.2 + 1e-9);
});

test('nav side view: one that is not a body, or walks a 3D floor, is not planned for as seen from the side', () => {
  // No body: no gravity on it, so it walks the plane as seen from above, through the air.
  const w = parseScene(level(LEDGES) + `entity bird\n  pos 3.1 7.2\n  box 0.8 0.8\n  vel\n  nav goal 4\n` + thing('goal', 15.1, 2.2)).world;
  assert.ok(walk(w, LEDGES, 'bird', 600) > 0);
});

// Pinned: CI runs this on three operating systems.
const PINNED = '5a5b328d';
test('nav side view: same scene, same walk on every machine; a state saved in the air goes on the same way', () => {
  const scene = level(LEDGES) + walker('wolf', 3.1, 7.2, 'goal 4 jump=14') + walker('cub', 5.1, 7.2, 'wolf 3 jump=13 reach=1') + thing('goal', 15.1, 2.2);
  const w = parseScene(scene).world;
  let saved = '', tick = 0;
  for (let t = 0; t < 400; t++) {
    step(w);
    if (!saved && !w.get(w.ids.get('wolf')!, 'body')!.grounded && t > 100) { saved = serialize(w); tick = w.tick; }
  }
  assert.ok(saved, 'never in the air after tick 100');
  const copy = parseScene(saved).world;
  copy.tick = tick;
  for (let t = tick; t < w.tick; t++) step(copy);
  assert.equal(hash(copy), hash(w));
  assert.equal(hash(w), PINNED);
});
