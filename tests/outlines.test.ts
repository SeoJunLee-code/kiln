// Outlines that move and outlines in 3D: what a body stands on when that is a slope, a `poly`
// that moves (a platform, a mover, a pushed crate), going on along a slanted wall, `friction`,
// the mesh the 3D view draws an outline with, and a solid met as its `rot` turns it
// (`poly turned`). The numbers are worked by hand in the comments; where a stop cannot be had
// exactly it is rounded towards the mover, so those are checked from the right side.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { fmtFx } from '../src/fx.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, round, step } from '../src/sim.ts';
import { registry } from '../src/world.ts';
import type { World } from '../src/world.ts';
import { parseObj } from '../web/mesh.ts';

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
/** The same with a third axis: pos and box as lists. */
const ent3 = (name: string, p: number[], b: number[], more: string[] = []): string =>
  [`entity ${name}`, `  pos ${p.join(' ')}`, `  box ${b.join(' ')}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const GRAVITY = 'world gravity=0,30\n';
const num = (v: unknown): number => Number(fmtFx(v as number));
const near = (got: number, want: number, what: string, within = 0.00002): void => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, expected ${want}`);

interface Seen { tick: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: number; ride: string }
const seenOf = (w: World, name: string, tick: number): Seen => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, v = w.get(id, 'vel'), b = w.get(id, 'body');
  return { tick, x: num(p.x), y: num(p.y), z: num(p.z), vx: num(v?.x ?? 0), vy: num(v?.y ?? 0), vz: num(v?.z ?? 0), grounded: (b?.grounded as number) ?? 0, ride: (b?.ride as string) ?? '' };
};
/** Run a scene tick by tick and say where `name` was after each tick (0 is the scene as written). `also`: called after each tick. */
function watch(text: string, name: string, ticks: number, input = '', also?: (w: World, tick: number) => void): Seen[] {
  const { world: w } = parseScene(text);
  const script = input ? parseInput(input) : undefined;
  const seen = [seenOf(w, name, 0)];
  for (let t = 1; t <= ticks; t++) { step(w, script); seen.push(seenOf(w, name, t)); also?.(w, t); }
  return seen;
}

// Floor, a slope up, a flat top, a slope down, floor again (as in shapes.test.ts).
const HILL = ent('floor', 0, 8, 24, 1, ['solid'])
  + ent('up', 4, 6, 4, 2, ['poly 0,2,4,0,4,2', 'solid'])
  + ent('top', 8, 6, 4, 2, ['solid'])
  + ent('down', 12, 6, 4, 2, ['poly 0,0,4,2,0,2', 'solid']);
const DOWNHILL = ent('down', 0, 6, 8, 4, ['poly 0,0,8,4,0,4', 'solid']) + ent('floor', 0, 10, 30, 1, ['solid']);

test('ride: a body on a slope rides the slope, on the tick it is put down a ledge too, and so does a ball that rolls', () => {
  const s = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + HILL, 'hero', 360);
  // Before: '' from x = 4 to x = 6 and again going down, the name only with the feet at the top of the box.
  for (const x of s) if (x.grounded) assert.notEqual(x.ride, '', `tick ${x.tick} at x=${x.x}: on the ground but on nothing`);
  assert.deepEqual([3, 5, 6.5, 9, 13, 15, 17].map((x) => s.find((y) => y.x >= x)!.ride), ['floor', 'up', 'up', 'top', 'down', 'down', 'floor']);
  // Down a ledge of 0.2 with step: the tick it is put down, it rides what it was put on.
  const ledge = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + ent('a', 0, 8, 6, 1, ['solid']) + ent('b', 6, 8.2, 6, 1, ['solid']), 'hero', 150);
  const landed = ledge.findIndex((x) => x.grounded === 1);
  for (const x of ledge.slice(landed)) assert.ok(x.grounded === 1 && (x.ride === 'a' || x.ride === 'b'), `tick ${x.tick} at x=${x.x}: '${x.ride}'`);
  const first = ledge.find((x) => x.y === 7.2)!;
  assert.deepEqual([first.ride, ledge[first.tick - 1].ride], ['b', 'a']);
  const ball = watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body', 'bounce 0']) + DOWNHILL, 'orb', 150);
  assert.ok(ball.slice(30, 60).every((x) => x.grounded === 1 && x.ride === 'down'), 'the ball rides the slope it rolls down');
  assert.equal(ball[150].ride, 'floor');
});

test('ride: scenes without an outline hash as before, and a body still rides the lowest id of what it rests on', () => {
  // Two floors side by side under the body: the lower id is named, as it always was.
  const s = watch(GRAVITY + ent('hero', 3.5, 0, 1, 1, ['vel', 'body']) + ent('b', 4, 5, 4, 1, ['solid']) + ent('a', 0, 5, 4, 1, ['solid']), 'hero', 60);
  assert.deepEqual([s[60].y, s[60].ride], [4, 'b']);
  const { world: w } = parseScene(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + ent('a', 0, 8, 6, 1, ['solid']) + ent('b', 6, 8.7, 12, 1, ['solid']));
  for (let t = 0; t < 200; t++) step(w);
  // The hash this scene had before the change (worked at b7e644a; the drop of 0.7 is a fall, not a step down).
  assert.equal(hash(w), '2dc4e447');
});

// A wedge that paces: its deck rises to the right, 2 in 4.
const ferry = (x: number, more: string[]): string => ent('ramp', x, 6, 4, 2, ['poly 0,2,4,0,4,2', 'solid', 'vel', ...more]);

test('moving poly: a slope that paces carries the body that stands on it, to and fro, where it stood', () => {
  for (const start of [4, 10]) {
    // The ramp starts at one end of its run; the body is dropped onto the middle of its deck.
    const rel: number[] = [], rides: string[] = [];
    let ramp = 0;
    const s = watch(GRAVITY + ent('hero', start + 1.5, 4, 1, 1, ['vel', 'body']) + ferry(start, ['pace x 4 10 2']) + ent('floor', 0, 8, 30, 1, ['solid']), 'hero', 500, '', (w) => { ramp = num(w.get(w.ids.get('ramp')!, 'pos')!.x); rel.push(ramp); });
    const landed = s.findIndex((x) => x.grounded === 1);
    assert.ok(landed > 0 && landed < 40, `landed at tick ${landed}`);
    for (const x of s.slice(landed)) {
      rides.push(x.ride);
      assert.equal(x.grounded, 1, `start ${start}, tick ${x.tick}: it left the deck`);
      // Where it stood: its left edge 1.5 from the ramp's (it came down while the ramp moved a little).
      near(x.x - rel[x.tick - 1], s[landed].x - rel[landed - 1], `start ${start}, tick ${x.tick}: place on the deck`, 0.001);
      // Its right edge is 2.5 (or so) along the deck, which is there 2 - 2.5 / 2 = 0.75 under the top of the box.
      near(x.y + 1, 6 + 2 - (x.x + 1 - rel[x.tick - 1]) / 2, `start ${start}, tick ${x.tick}: feet on the deck`, 0.001);
    }
    assert.ok(rides.every((r) => r === 'ramp'));
    // It went the whole run both ways with the ramp.
    const xs = s.slice(landed).map((x) => x.x);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 5.9, `it travelled ${Math.max(...xs) - Math.min(...xs)}`);
  }
});

test('moving poly: a slope that goes up and down lifts the body and takes it down again', () => {
  const tops: number[] = [];
  const s = watch(GRAVITY + ent('hero', 6, 3, 1, 1, ['vel', 'body step=0.25']) + ferry(4, ['pace y 4 8 1']), 'hero', 600, '', (w) => tops.push(num(w.get(w.ids.get('ramp')!, 'pos')!.y)));
  const landed = s.findIndex((x) => x.grounded === 1);
  assert.ok(landed > 0);
  for (const x of s.slice(landed)) {
    assert.equal(x.grounded, 1, `tick ${x.tick}`);
    // The deck under its right edge (x = 7, 3 along) is 1.5 above the bottom of the ramp's box.
    near(x.y + 1, tops[x.tick - 1] + 2 - 1.5, `tick ${x.tick}: feet on the deck`, 0.02);
  }
  const ys = s.slice(landed).map((x) => x.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 3.9, 'it went all the way up and down');
});

// A triangle that points right: its tip is at (2, 1) from its pos.
const DART = ['poly 0,0,2,1,0,2', 'vel 3 0'];

test('moving poly: a mover goes by its corners against a wall, a part of a wall, a slanted side and a circle', () => {
  const stop = (solid: string): Seen => watch(ent('dart', 0, 0, 2, 2, DART) + solid, 'dart', 300)[300];
  // A wall at x = 10 across its whole height: the tip meets it.
  assert.deepEqual([stop(ent('wall', 10, -2, 1, 6, ['solid'])).x, stop(ent('wall', 10, -2, 1, 6, ['solid'])).vx], [8, 0]);
  // A wall that ends at y = 0.5, above the tip: the dart's upper side is at x + 1 there (it runs from (0,0) to (2,1)).
  assert.equal(stop(ent('wall', 10, -2, 1, 2.5, ['solid'])).x, 9);
  // As a box it would have stopped at 8: its box is 2 wide.
  assert.equal(watch(ent('dart', 0, 0, 2, 2, ['vel 3 0']) + ent('wall', 10, -2, 1, 2.5, ['solid']), 'dart', 300)[300].x, 8);
  // A wall that ends above the dart altogether is not in the way.
  assert.ok(stop(ent('wall', 10, -2, 1, 2, ['solid'])).x > 14);
  // A slanted side x + y = 12: the tip (x + 2, 1) is on it at x = 9.
  const wedge = stop(ent('wedge', 10, 0, 2, 2, ['poly 0,2,2,0,2,2', 'solid']));
  assert.ok(wedge.x <= 9 && 9 - wedge.x < 0.0001, `x ${wedge.x}`);
  // A side that slants the other way, x - y = 9, is parallel to the dart's lower side from further out: the
  // corner of the wedge at (10, 1) meets the tip.
  assert.equal(stop(ent('wedge', 10, 0, 2, 2, ['poly 0,0,2,0,2,2,0,1', 'solid'])).x, 8);
  // A circle, centre (11, 1), radius 1: the tip meets it at x + 2 = 10.
  const pillar = stop(ent('pillar', 10, 0, 2, 2, ['round', 'solid']));
  assert.ok(pillar.x <= 8 && 8 - pillar.x < 0.0001, `x ${pillar.x}`);
  // The circle lower down, centre (11, 2.5): the dart's lower side (from (2,1) to (0,2), length √5) is a radius from it.
  // The line through the tip is x + 2y = X + 4; the centre is 1 from it: 11 + 5 - X - 4 = √5, so X = 12 - √5.
  const low = stop(ent('pillar', 10, 1.5, 2, 2, ['round', 'solid']));
  assert.ok(low.x <= 12 - Math.sqrt(5) && 12 - Math.sqrt(5) - low.x < 0.0001, `x ${low.x}, exactly ${12 - Math.sqrt(5)}`);
  // The other way along the same axis, and along y.
  assert.equal(watch(ent('dart', 12, 0, 2, 2, ['poly 2,0,0,1,2,2', 'vel -3 0']) + ent('wall', 1, -2, 1, 2.5, ['solid']), 'dart', 400)[400].x, 1);
  assert.equal(watch(ent('dart', 0, 0, 2, 2, ['poly 0,0,1,2,2,0', 'vel 0 3']) + ent('wall', -2, 10, 2.5, 1, ['solid']), 'dart', 400)[400].y, 9);
});

test('moving poly: a polygon falls onto its point, lands by its corner on a slope, and walks one with step', () => {
  // A diamond in a box of 2: it rests on its lower point, the box 2 above the floor's top.
  const gem = watch(GRAVITY + ent('gem', 0, 0, 2, 2, ['poly 1,0,2,1,1,2,0,1', 'vel', 'body']) + ent('floor', -5, 6, 20, 1, ['solid']), 'gem', 200)[200];
  assert.deepEqual([gem.y, gem.grounded, gem.ride], [4, 1, 'floor']);
  // A triangle with a flat base on the slope of HILL: its right corner (x = 6) is where the slope is 7 high.
  const tri = watch(GRAVITY + ent('tri', 5, 0, 1, 1, ['poly 0,1,1,1,0.5,0', 'vel', 'body']) + HILL, 'tri', 200)[200];
  assert.ok(tri.y <= 6 && 6 - tri.y < 0.0001, `y ${tri.y}`);
  assert.deepEqual([tri.grounded, tri.ride], [1, 'up']);
  // A pentagon with a flat base walks up the hill and down again like a box: on the ground every tick.
  const s = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['poly 0,1,0,0.4,0.5,0,1,0.4,1,1', 'vel 3 0', 'body step=0.25']) + HILL, 'hero', 360);
  const landed = s.findIndex((x) => x.grounded === 1);
  for (const x of s.slice(landed)) assert.equal(x.grounded, 1, `tick ${x.tick} at x=${x.x}`);
  assert.equal(s.find((x) => x.x === 6)!.y + 1, 6.5);
  assert.ok(s[360].x > 18);
});

test('moving poly: a crate that is a polygon is shoved, stops by its corners, and is met by them', () => {
  // Seen from above. The hero shoves the dart under a wall that ends at y = 0.5: the dart stops with its upper
  // side on the wall's corner, at x = 9 (as above), the hero behind it.
  const crate = (x: number): string => ent('crate', x, 0, 2, 2, ['poly 0,0,2,1,0,2', 'solid', 'push']);
  let at = 0;
  const s = watch(ent('hero', 0, 0.5, 1, 1, ['vel 3 0']) + crate(3) + ent('wall', 10, -2, 1, 2.5, ['solid']), 'hero', 300, '', (w) => { at = num(w.get(w.ids.get('crate')!, 'pos')!.x); });
  assert.deepEqual([at, s[300].x], [9, 8]);
  // From the right, at the height of the tip, the hero meets the tip: x = 5. (The crate is against a wall and stays.)
  const back = ent('wall', 2, -2, 1, 6, ['solid']);
  assert.equal(watch(ent('hero', 8, 0.5, 1, 1, ['vel -3 0']) + crate(3) + back, 'hero', 300)[300].x, 5);
  // Higher, its lower edge at y = 0.25: the dart's upper side is there at x = 3.5.
  near(watch(ent('hero', 8, -0.75, 1, 1, ['vel -3 0']) + crate(3) + back, 'hero', 300)[300].x, 3.5, 'beside the tip', 0.0001);
  // Above the dart altogether it passes, though the boxes would touch.
  assert.ok(watch(ent('hero', 8, -1, 1, 1, ['vel -3 0']) + crate(3) + back, 'hero', 300)[300].x < 3.1);
});

test('check: a poly that moves is not warned about; with rigid it is the prism, warned only beside a shape that is not box; friction with rigid still is', async () => {
  const says = async (scene: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => /^W K33[89] /.test(l));
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'vel 1 0'])), []);
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'solid', 'push'])), []);
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'solid', 'vel', 'pace x 0 4 1'])), []);
  // A rigid body with a poly is the polygon through the depth of its box (tests/turned.test.ts): rigid and rigid box say nothing else.
  assert.deepEqual(await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid', 'poly 0,1,1,0,1,1'])), []);
  assert.deepEqual(await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid box', 'poly 0,1,1,0,1,1'])), []);
  assert.match((await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid ball', 'poly 0,1,1,0,1,1'])))[0], /^W K339 scene 'r' has poly and rigid ball: a rigid body with a poly goes as the polygon through the depth of its box, not as a ball \(hint: drop poly from 'r', or write rigid without a shape\)/);
  assert.match((await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid', 'friction 2'])))[0], /^W K339 scene 'r' has friction and rigid/);
  assert.deepEqual(await says(ent('r', 0, 0, 1, 1, ['vel 1 0', 'friction 2'])), []);
});

// Seen from above. A wall whose long side runs from (6,4) to (10,0): x + y = 10.
const SLANT = ent('wall', 6, 0, 4, 4, ['poly 0,4,4,0,4,4', 'solid']);

test('slide: a mover the keys walk goes on along a slanted wall at the speed it has along it, never into it', () => {
  const s = watch(ent('hero', 0, 2, 1, 1, ['vel', 'ctrl 4']) + SLANT, 'hero', 150, '0 right down\n');
  // Its lower right corner (x + 1, 3) is on the wall at x = 6.
  const hit = s.findIndex((x) => x.y < 2);
  assert.ok(hit > 0 && s[hit - 1].x <= 6 && s[hit - 1].x > 5.93, `met the wall at x=${s[hit - 1].x}`);
  // Along a side at 45 degrees it keeps cos 45 of its speed, which is half of it on each axis: 2 a second, up and right.
  near(s[hit + 30].x - s[hit].x, 1, 'x in half a second', 0.01);
  near(s[hit + 30].y - s[hit].y, -1, 'y in half a second', 0.01);
  for (const x of s.slice(hit)) assert.ok(x.x + 1 + x.y + 1 <= 10 + 0.0001 || x.y + 1 <= 0, `tick ${x.tick}: inside the wall at ${x.x},${x.y}`);
  // Something no keys walk stops there, as it always did.
  const still = watch(ent('hero', 0, 2, 1, 1, ['vel 4 0']) + SLANT, 'hero', 150)[150];
  assert.deepEqual([still.x, still.y, still.vx], [6, 2, 0]);
  // So does a mover with ctrl that meets a flat side, or the corner of the wall with its own flat side.
  assert.deepEqual([watch(ent('hero', 0, 2, 1, 1, ['vel', 'ctrl 4']) + ent('wall', 6, 0, 1, 6, ['solid']), 'hero', 150, '0 right down\n')[150]].map((x) => [x.x, x.y]), [[5, 2]]);
  // The slanted wall's lowest corner (6, 4) is inside the hero's span here: a corner against a flat side, no sliding.
  assert.deepEqual([watch(ent('hero', 0, 3.5, 1, 1, ['vel', 'ctrl 4']) + SLANT, 'hero', 150, '0 right down\n')[150]].map((x) => [x.x, x.y]), [[5, 3.5]]);
});

test('slide: something round goes round a corner and round a pillar; under gravity a body still meets a slope as a wall', () => {
  // A round hero whose lower edge catches the corner of a box: it goes over the corner and on.
  const r = watch(ent('hero', 0, 0.2, 1, 1, ['round', 'vel', 'ctrl 4']) + ent('block', 3, 0.9, 2, 2, ['solid']), 'hero', 120, '0 right down\n')[120];
  assert.ok(r.x > 5 && r.y < 0.2 && r.y > -0.2, `${r.x},${r.y}`);
  // A box against a round pillar, off its middle: it is turned aside too.
  const p = watch(ent('hero', 0, 0, 1, 1, ['vel', 'ctrl 4']) + ent('pillar', 3, 0.5, 2, 2, ['round', 'solid']), 'hero', 120, '0 right down\n')[120];
  assert.ok(p.x > 5 && p.y < 0, `${p.x},${p.y}`);
  // Without ctrl the round one stays at the corner (tests/shapes.test.ts has the same for a slanted side).
  const stuck = watch(ent('hero', 0, 0.2, 1, 1, ['round', 'vel 4 0']) + ent('block', 3, 0.9, 2, 2, ['solid']), 'hero', 120)[120];
  assert.ok(stuck.x < 2.2 && stuck.y === 0.2 && stuck.vx === 0);
  // Under gravity the keys do not walk a body up a slope without step: gravity pulls along it.
  const g = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel', 'body', 'ctrl 3']) + HILL, 'hero', 120, '0 right down\n')[120];
  assert.deepEqual([g.x, g.y], [3, 7]);
});

test('friction: a mover loses K of its speed each second; a body under gravity only on the ground', () => {
  const floor = ent('floor', -5, 5, 60, 1, ['solid']);
  // At 6 with friction 3 it is still after 2 seconds, having gone 6 * 2 / 2 = 6 (a tick's worth more: it is slowed after it moves).
  const s = watch(GRAVITY + ent('crate', 0, 4, 1, 1, ['vel 6 0', 'body', 'friction 3']) + floor, 'crate', 200);
  near(s[60].vx, 3, 'speed after a second', 0.06);
  const stopped = s.findIndex((x) => x.tick > 2 && x.vx === 0);
  assert.ok(stopped >= 120 && stopped <= 122, `still at tick ${stopped}`);
  near(s[200].x, 6, 'where it stops', 0.06);
  assert.equal(s[200].x, s[stopped].x);
  // Without it, it goes on for ever.
  assert.equal(watch(GRAVITY + ent('crate', 0, 4, 1, 1, ['vel 6 0', 'body']) + floor, 'crate', 200)[200].vx, 6);
  // In the air a body loses nothing.
  const air = watch(GRAVITY + ent('crate', 0, -50, 1, 1, ['vel 6 0', 'body', 'friction 3']) + ent('floor', -5, 500, 60, 1, ['solid']), 'crate', 60)[60];
  assert.deepEqual([air.vx, air.grounded], [6, 0]);
  // With no gravity, or with no body, it is slowed all the time, and along the way it goes: 3,4 is 5 long.
  for (const more of [['body'], []]) {
    const puck = watch(ent('puck', 0, 0, 1, 1, ['vel 3 4', 'friction 5', ...more]), 'puck', 100);
    near(puck[30].vx / puck[30].vy, 0.75, 'its direction', 0.001);
    near(Math.hypot(puck[30].vx, puck[30].vy), 2.5, 'its speed after half a second', 0.1);
    assert.deepEqual([puck[100].vx, puck[100].vy], [0, 0]);
    near(Math.hypot(puck[100].x, puck[100].y), 2.5, 'how far it went: 5 * 5 / (2 * 5)', 0.06);
  }
  const drift = watch(GRAVITY + ent('kite', 0, 0, 1, 1, ['vel 6 0', 'friction 3']), 'kite', 130)[130];
  assert.equal(drift.vx, 0, 'no body: gravity does not hold it, friction does');
  // Whole numbers: the same scene twice is the same to the last bit.
  const twice = [0, 1].map(() => { const { world: w } = parseScene(ent('puck', 0, 0, 1, 1, ['vel 3.3 4.1', 'friction 0.7'])); for (let t = 0; t < 333; t++) step(w); return hash(w); });
  assert.equal(twice[0], twice[1]);
});

test('friction: a ball rolls down a slope more slowly, and with enough of it comes to rest on the slope', () => {
  const ball = (more: string[]): Seen[] => watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body', 'bounce 0', ...more]) + DOWNHILL, 'orb', 200);
  const none = ball([]), some = ball(['friction 4']), much = ball(['friction 20']);
  // On 1 in 2, gravity 30 gives 30 / √5 = 13.4 a second along the slope, 12 of it on x (tests/shapes.test.ts).
  // Friction 4 leaves 9.4 along the slope: (2 / √5) * 9.4 = 8.42 on x, 4.21 in half a second.
  near(none[60].vx - none[30].vx, 6, 'without friction', 0.001);
  near(some[60].vx - some[30].vx, (2 / Math.sqrt(5)) * (30 / Math.sqrt(5) - 4) / 2, 'with friction 4', 0.02);
  // More than 13.4 holds it: what speed it landed with is used up, then it lies on the slope.
  const still = much.findIndex((x, i) => i > 20 && much.slice(i).every((y) => y.x === x.x && y.y === x.y && y.vx === 0 && y.vy === 0));
  assert.ok(still > 0 && still < 150, `it lies still from tick ${still}`);
  assert.ok(much[200].y + 1 < 10 - 0.5 && much[200].ride === 'down', 'on the slope, not on the floor');
  assert.deepEqual([none[150].y, none[150].ride], [9, 'floor'], 'without friction it is down on the floor long before');
});

test('3D view: the mesh of an outline is a prism through the box, faces outwards, and lies where the outline does', () => {
  const made = (more: string[], box = [4, 2, 3]): { name: string | undefined; obj: string } => {
    const { world: w } = parseScene(ent3('a', [0, 0, 0], box, more));
    let obj = '';
    const asked = new Set<string>();
    const name = round.mesh!(w, 0, asked, { addMesh: (_n, o) => { obj = o; } });
    // Asked for again it is not made again: the renderer keeps it by name.
    assert.equal(round.mesh!(w, 0, asked, { addMesh: () => { throw new Error('made twice'); } }), name);
    return { name, obj };
  };
  /** The triangles of a mesh in the unit cube the renderer stretches over the box (y down, as the simulation has it). */
  const corners = (obj: string): { pts: string[]; inwards: number; n: number } => {
    const t = parseObj(obj), mid = [0, 0, 0], pts = new Set<string>();
    for (let i = 0; i < t.length; i += 6) { for (let k = 0; k < 3; k++) mid[k] += t[i + k] / (t.length / 6); pts.add(`${t[i].toFixed(3)},${t[i + 1].toFixed(3)}`); }
    let inwards = 0;
    for (let o = 0; o < t.length; o += 18) {
      let d = 0;
      for (let k = 0; k < 3; k++) d += ((t[o + k] + t[o + 6 + k] + t[o + 12 + k]) / 3 - mid[k]) * t[o + 3 + k];
      if (d < -1e-6) inwards++;
    }
    return { pts: [...pts].sort(), inwards, n: t.length / 18 };
  };
  // The ramp 0,2,4,0,4,2 in a box 4 by 2: its corners at (0,1), (1,0), (1,1) of the box. Two ends of one triangle, three sides of two.
  const ramp = made(['poly 0,2,4,0,4,2']);
  assert.deepEqual(corners(ramp.obj), { pts: ['0.000,1.000', '1.000,0.000', '1.000,1.000'], inwards: 0, n: 8 });
  // A polygon that fills a corner of its box only stays in that corner: the mesh is not stretched over the box.
  assert.deepEqual(corners(made(['poly 0,0,2,0,2,2']).obj).pts, ['0.000,0.000', '0.500,0.000', '0.500,1.000']);
  // Corners named the other way round give the same solid.
  assert.equal(corners(made(['poly 4,2,4,0,0,2']).obj).inwards, 0);
  // A circle is as wide as the shorter side of its box, in the middle: here from 0.25 to 0.75 across.
  const disc = corners(made(['round']).obj);
  assert.equal(disc.inwards, 0);
  const xs = disc.pts.map((p) => +p.split(',')[0]), ys = disc.pts.map((p) => +p.split(',')[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [0.25, 0.75, 0, 1]);
  assert.equal(disc.pts.length, 32);
  // Each outline and each box shape has a name of its own; a plain box, and a poly that is not one, have none.
  assert.notEqual(made(['round']).name, made(['round'], [2, 2, 2]).name);
  assert.notEqual(ramp.name, made(['poly 0,2,4,0,4,2'], [4, 4, 1]).name);
  assert.equal(made(['solid']).name, undefined);
  assert.equal(made(['poly 0,2,4,0']).name, undefined);
  assert.equal(made(['solid', 'rot 20', 'poly turned']).name, undefined, 'a turned box is drawn as the box, turned');
});

const rad = (deg: number): number => (deg * Math.PI) / 180;

test('poly turned: a solid is met as its rot turns it, also where it leaves its own box', () => {
  // A plank 8 by 0.5 with its middle at (4, 4.25), turned 30 degrees: clockwise, so its right end is the lower one,
  // 2 below its box. A crate dropped over x = 6.5 to 7.5 lands with its left corner on the plank's upper side.
  const plank = (more: string[]): string => ent('plank', 0, 4, 8, 0.5, ['solid', ...more]);
  const s = watch(GRAVITY + ent('crate', 6.5, 0, 1, 1, ['vel', 'body']) + plank(['rot 30', 'poly turned']), 'crate', 120)[120];
  // The upper side, 0.25 from the middle line: at x it is at 4.25 + t sin 30 - 0.25 cos 30, t = (x - 4 - 0.25 sin 30) / cos 30.
  const top = (x: number): number => 4.25 + ((x - 4 - 0.25 * Math.sin(rad(30))) / Math.cos(rad(30))) * Math.sin(rad(30)) - 0.25 * Math.cos(rad(30));
  near(s.y + 1, top(6.5), 'feet on the turned plank', 0.0005);
  assert.ok(s.y + 1 <= top(6.5) + 0.00002, 'not inside it');
  assert.deepEqual([s.grounded, s.ride], [1, 'plank']);
  // Without poly turned, and without rot, it is the box as written: the crate lands at y = 3.
  for (const more of [['rot 30'], ['poly turned'], []]) assert.equal(watch(GRAVITY + ent('crate', 6.5, 0, 1, 1, ['vel', 'body']) + plank(more), 'crate', 120)[120].y, 3, more.join());
  // Where the turned plank is not, nothing is: under its raised left end a mover passes that the box would stop.
  const under = (more: string[]): number => watch(ent('fly', -3, 4, 0.4, 0.4, ['vel 3 0']) + plank(more), 'fly', 200)[200].x;
  assert.equal(under([]), -0.4);
  // (The box first and then the turned plank, in one process: the index of the solids is kept from tick to
  // tick, and from scene to scene, only while it still holds each solid's box as it now stands.)
  // Its lower side comes down to y = 4 at x = 4 - 0.933 cos 30 - 0.25 sin 30 = 3.067, where the fly's upper right corner meets it.
  const free = under(['rot 30', 'poly turned']);
  assert.ok(free <= 3.067 - 0.4 && free > 3.066 - 0.4, `under the raised end the way is free as far as the plank: ${free}`);
  // A plank that turns (spin) is met as it stands each tick, and lifts what it carries on the side that comes up.
  const turning = watch(GRAVITY + ent('crate', 1, 2, 1, 1, ['vel', 'body']) + plank(['rot 0 spin=10', 'poly turned']), 'crate', 150);
  const on = turning.filter((x) => x.ride === 'plank');
  assert.ok(on.length > 100 && on[on.length - 1].y < on[0].y - 0.5, `carried up ${on[0]?.y - on[on.length - 1]?.y} in ${on.length} ticks`);
  for (const x of on) {
    // It is met as it stood when the tick began: at (tick - 1) / 6 degrees. Its left half comes up, so the
    // crate rests on it by its left edge (x = 1), 3 left of the plank's middle.
    const a = rad((x.tick - 1) / 6), top = 4.25 + ((1 - 4 - 0.25 * Math.sin(a)) / Math.cos(a)) * Math.sin(a) - 0.25 * Math.cos(a);
    near(x.y + 1, top, `tick ${x.tick}: on the turning plank`, 0.02);
  }
  // A body with step walks up a slab turned 20 degrees and off its upper end: the slab's lower end comes out
  // of the floor (its upper side is 6.9 + 3 sin 20 - cos 20 = 6.99 there, the floor is at 7).
  const walk = watch(GRAVITY + ent('hero', 9, 6, 1, 1, ['vel -2 0', 'body step=0.25']) + ent('floor', -4, 7, 20, 1, ['solid']) + ent('ramp', 2, 5.9, 6, 2, ['solid', 'rot 20', 'poly turned']), 'hero', 260);
  assert.ok(walk.some((x) => x.ride === 'ramp' && x.y < 5), 'it went up the ramp');
  assert.ok(walk.filter((x) => x.ride === 'ramp').every((x) => x.grounded === 1 && x.vx === -2));
});

test('poly turned in 3D: a ramp turned about x is walked along z, a wall turned about y is walked along, a ball rolls down', () => {
  const G3 = 'world gravity=0,30,0\n', floor = ent3('floor', [-5, 3, -5], [20, 1, 40], ['solid']);
  // A slab 3 wide, 0.5 thick and 6 long with its middle at y = 2.75, z = 7, turned 20 degrees about x: its far end is up.
  const ramp = ent3('ramp', [0, 2.5, 4], [3, 0.5, 6], ['solid', 'rot 20 axis=x', 'poly turned']);
  const s = watch(G3 + ent3('hero', [1, 2, 0], [1, 1, 1], ['vel 0 0 2', 'body step=0.25']) + floor + ramp, 'hero', 400);
  // Its upper side at z: 2.75 - 0.25 cos 20 - t sin 20, with t = (z - 7 + 0.25 sin 20) / cos 20. The hero's far edge is the higher one.
  const top = (z: number): number => 2.75 - 0.25 * Math.cos(rad(20)) - ((z - 7 + 0.25 * Math.sin(rad(20))) / Math.cos(rad(20))) * Math.sin(rad(20));
  const on = s.filter((x) => x.ride === 'ramp');
  assert.ok(on.length > 100, `on the ramp for ${on.length} ticks`);
  for (const x of on.filter((y) => y.z + 1 < 9.5)) {
    near(x.y + 1, top(x.z + 1), `tick ${x.tick} at z=${x.z}: feet on the ramp`, 0.001);
    assert.deepEqual([x.grounded, x.vz, x.x], [1, 2, 1]);
  }
  assert.ok(Math.min(...on.map((x) => x.y)) < 0.6, 'it climbed a unit and a half');
  // Without poly turned the slab is its box, 0.5 high: a step of 0.25 does not get over it.
  assert.equal(watch(G3 + ent3('hero', [1, 2, 0], [1, 1, 1], ['vel 0 0 2', 'body step=0.25']) + floor + ramp.replace('  poly turned\n', ''), 'hero', 400)[400].z, 3);
  // A wall in the floor plan, turned 45 degrees about y: the keys walk the hero along it. Its box would stop him at x = 4.
  const wall = ent3('wall', [5, 0, 3], [6, 3, 1], ['solid', 'rot 45 axis=y', 'poly turned']);
  const hero = ent3('hero', [0, 2, 3], [1, 1, 1], ['vel', 'body', 'ctrl 4 plane=xz']);
  const w = watch(G3 + hero + floor + wall, 'hero', 200, '0 right down\n');
  const met = w.findIndex((x) => x.z !== 3);
  assert.ok(met > 0 && w[met].x > 4.5, `met the wall at x=${w[met]?.x}`);
  near(w[met + 30].x - w[met].x, 1, 'x in half a second: half his speed', 0.02);
  near(Math.abs(w[met + 30].z - w[met].z), 1, 'z in half a second', 0.02);
  assert.ok(w.every((x) => x.grounded === 1 || x.tick < 10) && w[200].x > 9, 'and past its end');
  const plain = watch(G3 + hero + floor + wall.replace('  poly turned\n', ''), 'hero', 200, '0 right down\n')[200];
  assert.deepEqual([plain.x, plain.z], [4, 3]);
  // A ball with bounce 0 rolls down a ramp turned about x: along z, faster each tick, as on a slope in x and y.
  const roll = watch(G3 + ent3('orb', [1, -1, 5], [1, 1, 1], ['round', 'vel', 'body', 'bounce 0']) + ent3('floor', [-5, 6, -20], [30, 1, 80], ['solid'])
    + ent3('ramp', [0, 2, 2], [3, 0.5, 8], ['solid', 'rot -20 axis=x', 'poly turned']), 'orb', 60);
  // g sin 20 cos 20 along z: 30 * 0.342 * 0.940 = 9.64 a second.
  near(roll[50].vz - roll[20].vz, 30 * Math.sin(rad(20)) * Math.cos(rad(20)) / 2, 'z speed gained in half a second', 0.01);
  assert.ok(roll.slice(20, 50).every((x) => x.ride === 'ramp' && x.vx === 0));
});

test('3D: a poly lies in x and y; along z it is met as its box, and only where the mover is in the polygon', () => {
  // The ramp rises to the right: at x = 0..1 it is at most 0.5 high (y from 1.5), at x = 3..4 up to 2.
  const ramp = ent3('ramp', [0, 0, 3], [4, 2, 2], ['poly 0,2,4,0,4,2', 'solid']);
  const fly = (x: number, y: number): number => watch(ent3('fly', [x, y, 0], [1, 1, 1], ['vel 0 0 3']) + ramp, 'fly', 200)[200].z;
  assert.ok(fly(0, 0.2) > 5, 'over the low end: the box of the ramp is there, the ramp is not');
  assert.equal(fly(3, 0.2), 2, 'at the high end the ramp is in the way');
  assert.equal(fly(0, 1.2), 2, 'and low enough, at the low end too');
  // A body with step walks up it along x in a 3D scene, and off its side along z.
  const s = watch('world gravity=0,30,0\n' + ent3('hero', [-2, 1, 3.5], [1, 1, 1], ['vel 2 0 0', 'body step=0.25']) + ent3('floor', [-5, 2, -5], [20, 1, 20], ['solid']) + ramp, 'hero', 200);
  const up = s.filter((x) => x.ride === 'ramp');
  assert.ok(up.length > 60 && up.every((x) => x.grounded === 1));
  near(s.find((x) => x.x >= 2)!.y + 1, 2 - (s.find((x) => x.x >= 2)!.x + 1) / 2, 'feet on the ramp, 3 along', 0.001);
});

test('check: poly turned needs rot or quat on a solid that is not pushed, a trigger or what one looks for; K334 leaves any turned solid with it alone', async () => {
  const says = async (scene: string, code: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => l.startsWith(`W ${code} `));
  const slab = (more: string[]): string => ent3('slab', [0, 0, 0], [3, 0.5, 6], more);
  assert.deepEqual(await says(slab(['solid', 'rot 20 axis=x', 'poly turned']), 'K338'), []);
  assert.deepEqual(await says(slab(['solid', 'quat 0.1736 0 0 0.9848', 'poly turned']), 'K338'), []);
  assert.match((await says(slab(['solid', 'poly turned']), 'K338'))[0], /^W K338 scene poly turned on 'slab' does nothing: it makes movers meet a solid, and triggers meet anything, as its rot or quat turns it, and 'slab' has no rot or quat \(hint: for a ramp: solid, rot ANGLE axis=x \(or y, z\) or quat X Y Z W, poly turned\)/);
  // A trigger, and what a trigger looks for, are met turned too, solid or not (tests/turned.test.ts).
  assert.deepEqual(await says(slab(['rot 20', 'poly turned', 'trigger hero on']) + ent('hero', 9, 9, 1, 1), 'K338'), []);
  assert.deepEqual(await says(slab(['rot 20', 'poly turned', 'tag t']) + ent('zone', 9, 9, 1, 1, ['trigger #t on']), 'K338'), []);
  assert.deepEqual(await says('world physics=rapier\n' + slab(['rigid', 'poly turned']) + ent('zone', 9, 9, 1, 1, ['trigger slab on']), 'K338'), []);
  assert.match((await says(slab(['rot 20', 'poly turned']), 'K338'))[0], /'slab' is not solid, and is no trigger nor what one looks for/);
  assert.match((await says(slab(['solid', 'push', 'rot 20', 'poly turned']), 'K338'))[0], /'slab' is pushed/);
  // With a physics backend a turned solid is turned for rigid bodies only, unless it says poly turned: with rot or with quat.
  const world = 'world gravity=0,20 physics=rapier\n', hero = ent3('hero', [0, -2, 0], [1, 1, 1], ['vel', 'body', 'ctrl 3 plane=xz']);
  assert.match((await says(world + hero + slab(['solid', 'rot 20 axis=x']), 'K334'))[0], /^W K334 scene 'slab' is a turned solid.*\(hint: add poly turned to 'slab': movers then meet it as it stands turned/);
  assert.match((await says(world + hero + slab(['solid', 'quat 0.1736 0 0 0.9848']), 'K334'))[0], /^W K334 scene 'slab' is a turned solid.*\(hint: add poly turned to 'slab'/);
  assert.deepEqual(await says(world + hero + slab(['solid', 'rot 20 axis=x', 'poly turned']), 'K334'), []);
  assert.deepEqual(await says(world + hero + slab(['solid', 'quat 0.1736 0 0 0.9848', 'poly turned']), 'K334'), []);
});

test('guide and build: the outlines are a topic of their own, friction with them; a turned solid brings the part', async () => {
  for (const name of ['round', 'poly', 'bounce', 'friction']) assert.equal(registry.get(name)?.topic, 'shapes', name);
  const core = (await command('guide', {})).text, topic = (await command('guide', { topic: 'shapes' })).text;
  assert.match(core, /^shapes: round poly bounce friction {2}-- /m);
  for (const name of ['round', 'poly', 'bounce', 'friction']) {
    assert.doesNotMatch(core, new RegExp(`^${name}( |$)`, 'm'), `${name} is explained in the core as well`);
    assert.match(topic, new RegExp(`^${name}( |$)`, 'm'), `guide shapes explains ${name}`);
  }
  assert.match(topic, /^poly pts {2}-- .*poly turned/m);
  assert.match(topic, /^friction k {2}-- /m);
  // The descriptions cut short on 2026-11-30 to make room are whole again.
  assert.match(core, /^solid {2}-- blocks entities that have pos\+vel\+box$/m);
  assert.match(core, /^push {2}-- on a solid: movers shove it instead of stopping/m);
  assert.match(core, /^tag name {2}-- group label; refer to it as #name$/m);
  // A scene that runs keeps what friction is: a line of the scene, read back the same.
  const { world: w } = parseScene(ent('a', 0, 0, 1, 1, ['vel 1 0', 'friction 2.5']));
  assert.equal(w.get(0, 'friction')!.k, 2.5 * 65536);
  const dir = mkdtempSync(join(tmpdir(), 'kiln-outlines-'));
  writeFileSync(join(dir, 'game.kiln'), ent('slab', 0, 0, 4, 1, ['solid', 'rot 20', 'poly turned']) + ent('hero', 0, -2, 1, 1, ['vel', 'body']));
  const b = build(join(dir, 'game.kiln'), mkdtempSync(join(tmpdir(), 'kiln-outlines-out-')));
  assert.ok(b.parts.includes('round') && b.written.includes('engine/src/round.js'), b.parts.join());
});

test('examples: ferry, alley and ramp3d pass what they expect of themselves', async () => {
  for (const name of ['ferry', 'alley', 'ramp3d']) {
    const file = fileURLToPath(new URL(`../examples/${name}.kiln`, import.meta.url));
    const r = await command('test', { file, input: readFileSync(file.replace(/\.kiln$/, '.input'), 'utf8') });
    assert.equal(r.code, 0, `${name}:\n${r.text}`);
    assert.doesNotMatch(r.text, /^FAIL /m, name);
    assert.match((await command('check', { file })).text, / warnings=0$/m, name);
  }
});
