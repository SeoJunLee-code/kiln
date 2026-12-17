// Capsules and turned polygons (2026-12-16, the part `capsule`): `round` on a box that is not square is a capsule
// (Godot's CapsuleShape2D: a circle at each end of the longer side and the box between them), and a polygon written
// by its corners turns with its `rot` about z (a CollisionPolygon2D turned with its node). Both are met exactly,
// by movers, by what is in a mover's way and by triggers. Stops worked by hand below.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fmtFx } from '../src/fx.ts';
import { run } from '../src/run.ts';
import { meets } from '../src/sim.ts';

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const at = (text: string, name: string, ticks = 120, input?: string): { x: number; y: number; grounded: unknown; ride: unknown; events: string[] } => {
  const w = run(text, { ticks, input }).world, id = w.ids.get(name)!, p = w.get(id, 'pos')!, b = w.get(id, 'body');
  return { x: Number(fmtFx(p.x as number)), y: Number(fmtFx(p.y as number)), grounded: b?.grounded, ride: b?.ride, events: w.events.map((e) => e.name) };
};
const near = (got: number, want: number, what: string): void => assert.ok(Math.abs(got - want) < 0.0002, `${what}: ${got}, expected ${want}`);
const meet = (text: string, a: string, b: string): boolean => {
  const w = run(text, { ticks: 1 }).world;
  return meets(w, w.ids.get(a)!, w.ids.get(b)!);
};

test('capsule: its round ends meet a corner later than its box; its flat sides as a box', () => {
  // Lying, 2 by 1: the right end's middle is 1.5 from pos, radius 0.5. The wall's corner is 0.4 under that middle,
  // so the half chord is sqrt(0.25 - 0.16) = 0.3 and the middle stops at 5 - 0.3.
  near(at(ent('c', 0, 0, 2, 1, ['vel 3 0', 'round']) + ent('wall', 5, 0.9, 2, 2, ['solid']), 'c').x, 5 - 0.3 - 1.5, 'lying, at a corner');
  // Upright, 1 by 3: the lower end's middle is at y 2.5; the same corner 0.4 under it.
  near(at(ent('c', 0, 0, 1, 3, ['vel 3 0', 'round']) + ent('wall', 5, 2.9, 2, 2, ['solid']), 'c').x, 5 - 0.3 - 0.5, 'upright, at a corner');
  // A corner between the two ends meets the flat side, as a box would; a circle of the same width would go on to 4.2.
  assert.equal(at(ent('c', 0, 0, 1, 3, ['vel 3 0', 'round']) + ent('wall', 5, 1.5, 2, 2, ['solid']), 'c').x, 4);
  // Falling, it lands on the lowest point of its lower end: the floor at 5, so pos y 2.
  assert.equal(at('world gravity=0,20\n' + ent('c', 0, 0, 1, 3, ['vel', 'body', 'round']) + ent('floor', -5, 5, 20, 1, ['solid']), 'c').y, 2);
  // Leftward and upward the same, mirrored.
  near(at(ent('c', 10, 0, 2, 1, ['vel -3 0', 'round']) + ent('wall', 5, 0.9, 2, 2, ['solid']), 'c').x, 7 + 0.3 - 0.5, 'leftward');
  near(at(ent('c', 0, 10, 1, 2, ['vel 0 -3', 'round']) + ent('wall', 0.9, 5, 2, 2, ['solid']), 'c').y, 7 + 0.3 - 0.5, 'upward');
});

test('capsule: a box and another capsule meet it by its outline, and a stop is never an overlap', () => {
  // A lying capsule 4 by 1 in the way: its left end's middle is (5.5, 0.5). The box's lower side is 0.3 above it:
  // half chord 0.4, so the box's right side stops at 5.1.
  near(at(ent('b', 0, -0.8, 1, 1, ['vel 3 0']) + ent('cap', 5, 0, 4, 1, ['solid', 'round']), 'b').x, 5.5 - 0.4 - 1, 'box against an end');
  // Two lying capsules whose ends' middles are 0.6 apart across the move: 0.8 apart along it (radii 0.5 + 0.5).
  near(at(ent('c', 0, 0, 2, 1, ['vel 3 0', 'round']) + ent('cap', 5, 0.6, 2, 1, ['solid', 'round']), 'c').x, 5.5 - 0.8 - 1.5, 'capsule against capsule');
  for (const scene of [
    ent('c', 0, 0, 2, 1, ['vel 3 0', 'round']) + ent('wall', 5, 0.9, 2, 2, ['solid', 'trigger c hit']),
    ent('c', 0, 0, 2, 1, ['vel 3 0', 'round']) + ent('wall', 5, 0.6, 2, 1, ['solid', 'round', 'trigger c hit']),
    ent('c', 0, -0.8, 1, 1, ['vel 3 0']) + ent('wall', 5, 0, 4, 1, ['solid', 'round', 'trigger c hit']),
  ]) {
    const w = run(scene, { ticks: 120 }).world;
    assert.deepEqual(w.events.map((e) => e.name), [], 'touching is not overlapping');
    assert.equal(meets(w, w.ids.get('c')!, w.ids.get('wall')!), false);
  }
  // A trigger sees the outline: a box in the corner of the capsule's box, outside its round end, is not in it.
  assert.equal(meet(ent('p', 0, 0, 0.1, 0.1) + ent('cap', 0, 0, 3, 1, ['round', 'trigger p in']), 'p', 'cap'), false);
  assert.equal(meet(ent('p', 1.4, 0, 0.1, 0.1) + ent('cap', 0, 0, 3, 1, ['round', 'trigger p in']), 'p', 'cap'), true);
});

test('capsule: turned by rot it is met as turned, moving or in the way, and by triggers', () => {
  // 3 by 1 turned a quarter about its middle (1.5, 0.5) stands upright: x from 1 to 2, y from -1 to 2.
  assert.equal(at(ent('b', -1, 0, 1, 1, ['vel 3 0']) + ent('cap', 5, 0, 3, 1, ['solid', 'round', 'rot 90']), 'b').x, 5);
  // Under its lower end (y 2) a box goes by; unturned it would stop at 4.
  assert.equal(at(ent('b', -1, 2.2, 1, 1, ['vel 3 0']) + ent('cap', 5, 0, 3, 1, ['solid', 'round', 'rot 90']), 'b').x, 5);
  assert.equal(at(ent('b', -1, 0.2, 1, 1, ['vel 3 0']) + ent('cap', 5, 0, 3, 1, ['solid', 'round']), 'b').x, 4);
  // As a mover: its right side is at pos + 2, so against a wall at 5 it stops at 3.
  assert.equal(at(ent('c', 0, 0, 3, 1, ['vel 3 0', 'round', 'rot 90']) + ent('wall', 5, -5, 2, 10, ['solid']), 'c').x, 3);
  // Turned 45 degrees (clockwise, y down), 4 by 1: the lower end's middle is (2 + 1.5 cos 45, 0.5 + 1.5 sin 45) =
  // (3.0607, 1.5607), radius 0.5. A box from x 3.5, y 1 to 1.5 is 0.4393 from it; from x 3.6, 0.5393.
  const cap = ent('m', 0, 0, 4, 1, ['round', 'rot 45', 'trigger p hit']);
  assert.deepEqual([3.5, 3.6].map((x) => meet(ent('p', x, 1, 0.5, 0.5) + cap, 'p', 'm')), [true, false]);
  // The upper end's middle is (0.9393, -0.5607): a box from x 0 to 0.5, y -1 to -0.5 is 0.4393 from it, one from -0.1, 0.5393.
  assert.deepEqual([0, -0.1].map((x) => meet(ent('p', x, -1, 0.5, 0.5) + cap, 'p', 'm')), [true, false]);
  // A turned capsule against a turned capsule (Dodge the Creeps: the player and a creep). Both 4 by 1 turned 45 the same
  // way, one moved (d, -d) from the other, across their length: their middle lines are d * sqrt(2) apart and they
  // overlap while that is under 0.5 + 0.5. At d 0.7 it is 0.990, at 0.72 it is 1.018.
  const two = (dx: number): boolean => meet(ent('p', dx, -dx, 4, 1, ['round', 'rot 45']) + ent('q', 0, 0, 4, 1, ['round', 'rot 45', 'trigger p hit']), 'p', 'q');
  assert.deepEqual([two(0.7), two(0.72)], [true, false]);
});

test('turned polygon: a polygon written by its corners turns with its rot, as the same corners written turned', () => {
  // The ramp 0,2,4,0,4,2 in a box 4 by 2 turned a quarter about (2, 1) has its corners at (1,-1), (3,3) and (1,3):
  // as a poly at pos (1,-1) with box 2 by 4, corners 0,0,2,4,0,4. A box dropped on either lands at the same height.
  const fall = (x: number, solid: string): number => at('world gravity=0,20\n' + ent('b', x, -6, 1, 1, ['vel', 'body']) + solid, 'b').y;
  for (const x of [1.2, 1.5, 1.9]) {
    const turned = fall(x, ent('w', 0, 0, 4, 2, ['solid', 'poly 0,2,4,0,4,2', 'rot 90']));
    near(turned, fall(x, ent('w', 1, -1, 2, 4, ['solid', 'poly 0,0,2,4,0,4'])), `a quarter turn, dropped at ${x}`);
    // On the slope y = 2x - 3 from its upper left corner, at the box's left side: x 1.5 lands on y 0.
    if (x === 1.5) near(turned, -1, 'by hand');
  }
  // Half a turn: the slope lies under a flat top at y 0.
  assert.equal(fall(0.5, ent('w', 0, 0, 4, 2, ['solid', 'poly 0,2,4,0,4,2', 'rot 180'])), -1);
  // 30 degrees: the corners worked with cos and sin, written as a poly of their own, are walked on the same way.
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6), pts = [[0, 2], [4, 0], [4, 2]].map(([x, y]) => [2 + (x - 2) * c - (y - 1) * s, 1 + (x - 2) * s + (y - 1) * c]);
  const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1])), x1 = Math.max(...pts.map((p) => p[0])), y1 = Math.max(...pts.map((p) => p[1]));
  const written = ent('w', +x0.toFixed(5), +y0.toFixed(5), +(x1 - x0).toFixed(5), +(y1 - y0).toFixed(5), ['solid', `poly ${pts.map(([x, y]) => `${(x - x0).toFixed(5)},${(y - y0).toFixed(5)}`).join(',')}`]);
  for (const x of [0.5, 1.5, 2.5]) near(fall(x, ent('w', 0, 0, 4, 2, ['solid', 'poly 0,2,4,0,4,2', 'rot 30'])), fall(x, written), `30 degrees, dropped at ${x}`);
  // A polygon that bends inwards turns as a whole: a cup (a U) upside down is a roof, and what falls on it lands on its bottom, now on top.
  const cup = ent('cup', 0, 0, 5, 2.5, ['solid', 'poly 0,0,0.5,0,0.5,2,4.5,2,4.5,0,5,0,5,2.5,0,2.5', 'rot 180']);
  assert.equal(fall(2, cup), -1);
  // Upright, the same box falls into the hollow, onto the bottom at 2.
  assert.equal(fall(2, cup.replace('  rot 180\n', '')), 1);
});

test('turned polygon: a mover that is one, and a trigger that is one, go by the turned corners', () => {
  // A dart 0,0,2,0.5,0,1 (pointing right) turned a half points left: moving left against a wall at 0 its point, at its
  // left side, touches; unturned its flat back does, at the same place (both fill the box from side to side).
  assert.equal(at(ent('d', 5, 0, 2, 1, ['vel -3 0', 'poly 0,0,2,0.5,0,1', 'rot 180']) + ent('wall', -2, -5, 2, 10, ['solid']), 'd').x, 0);
  // Against a wall whose lower side is at y 0.2 the turned dart's upper side, y = 0.5 - x / 4 from its point, passes
  // under it as far as x 1.2 from the point; the unturned dart's back corner (0, 0) is stopped at once.
  const wall = ent('top', -2, -5, 2, 5.2, ['solid']);
  near(at(ent('d', 3, 0, 2, 1, ['vel -3 0', 'poly 0,0,2,0.5,0,1', 'rot 180']) + wall, 'd').x, -1.2, 'turned dart');
  assert.equal(at(ent('d', 3, 0, 2, 1, ['vel -3 0', 'poly 0,0,2,0.5,0,1']) + wall, 'd').x, 0);
  // A trigger that is a thin slanted bar: 4 by 0.2 written along x, turned 90, it stands upright from y -1.9 to 2.1 at x 1.9 to 2.1.
  const bar = ent('bar', 0, 0, 4, 0.2, ['poly 0,0,4,0,4,0.2,0,0.2', 'rot 90', 'trigger p hit']);
  assert.deepEqual([[1.95, -1.8], [1.95, 1.95], [0.2, 0.05]].map(([x, y]) => meet(ent('p', x, y, 0.1, 0.1) + bar, 'p', 'bar')), [true, true, false]);
});

test('slopes and stairs as Godot walks them: up and down at one pace, standing still on a slope, a capsule too', () => {
  const ground = ent('floor', -10, 4, 40, 1, ['solid']) + ent('ramp', 4, 2, 4, 2, ['solid', 'poly 0,2,4,0,4,2']) + ent('top', 8, 2, 10, 2, ['solid']);
  for (const round of [false, true]) {
    const hero = (x: number, y: number): string => 'world gravity=0,30\n' + ent('hero', x, y, 1, 2, ['vel', 'ctrl 3', 'body step=0.25', ...(round ? ['round'] : [])]) + ground;
    // Up the slope the pace across is the pace on the flat (floor_constant_speed): 1.5 every 30 ticks, and on the ground every tick.
    for (const [t, x] of [[60, 3], [90, 4.5], [120, 6], [150, 7.5]]) {
      const p = at(hero(0, 2), 'hero', t, '0 right down\n');
      assert.deepEqual([p.x, p.grounded], [x, 1], `${round ? 'capsule' : 'box'} at ${t}`);
    }
    // On the slope at x 6 (pos 5.5) the ramp's top is y 3. A box stands on it by its lower right corner at 5.5 + 1:
    // y 2.75 - 2. A capsule stands on its lower end, whose middle is 0.5 * sqrt(5) / 2 above the slope (the
    // slope is 1 in 2): 3 - 0.559 - 1.5.
    const still = at(hero(5.5, 0.4), 'hero', 150);
    near(still.y, round ? 3 - Math.sqrt(5) / 4 - 1.5 : 0.75, `${round ? 'capsule' : 'box'} stands`);
    // Nothing pushes it down the slope (floor_stop_on_slope): it is where it landed, on the ramp.
    assert.deepEqual([still.x, still.ride], [5.5, 'ramp']);
    // Down the slope it stays on the ground every tick, at the same pace.
    const down = hero(9, 0);
    for (const [t, x] of [[30, 7.5], [60, 6], [90, 4.5], [120, 3]]) {
      const p = at(down, 'hero', t, '0 left down\n');
      assert.deepEqual([p.x, p.grounded], [x, 1], `down at ${t}`);
    }
  }
  // Stairs of steps 0.2 high: a capsule climbs them as a box does.
  const stairs = [0, 1, 2, 3].map((i) => ent(`s${i}`, 3 + i, 3.8 - 0.2 * i, 1, 0.2 + 0.2 * i, ['solid'])).join('');
  for (const round of [false, true]) {
    const p = at('world gravity=0,30\n' + ent('hero', 0, 2, 1, 2, ['vel', 'ctrl 3', 'body step=0.25', ...(round ? ['round'] : [])]) + ent('floor', -10, 4, 40, 1, ['solid']) + stairs, 'hero', 110, '0 right down\n');
    assert.deepEqual([p.x, p.y, p.ride], [5.5, 1.2, 's3']);
  }
});

test('capsules and turned polygons: the same state on every machine, alone and after other scenes', () => {
  // A capsule body, a spinning capsule trigger, turned polygons to land and slide on; the hash is pinned for three OSes.
  const scene = 'world gravity=0,30\n'
    + ent('hero', 0, 0, 0.8, 1.6, ['vel', 'ctrl 4', 'body step=0.25', 'round'])
    + ent('floor', -10, 6, 40, 1, ['solid'])
    + ent('ramp', 3, 3, 4, 2, ['solid', 'poly 0,2,4,0,4,2', 'rot 15'])
    + ent('dart', 12, 2, 2, 1, ['vel -2 0', 'poly 0,0,2,0.5,0,1', 'rot 160'])
    + ent('creep', 8, 3, 3, 1, ['round', 'rot 30 spin=90', 'trigger hero touched'])
    + ent('ball', 1, -4, 1, 1, ['vel', 'body', 'round', 'bounce 0.5']);
  const input = '0 right down\n50 a down\n52 a up\n140 right up\n150 left down\n';
  const first = run(scene, { ticks: 300, input });
  run(ent('x', 0, 0, 1, 1, ['vel 1 0']), { ticks: 10 });
  const again = run(scene, { ticks: 300, input });
  assert.equal(again.hash, first.hash);
  assert.equal(first.hash, PINNED);
});
const PINNED = 'a5c96ecb';
