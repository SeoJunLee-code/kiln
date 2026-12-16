// Outlines that move and outlines in 3D: what a body stands on when that is a slope, a `poly`
// that moves (a platform, a mover, a pushed crate, a solid that pushes), going on along a slanted
// wall, `friction`, the mesh the 3D view draws an outline with, and a solid met as its `rot` turns
// it (`poly turned`; quat, turned triggers and spinning platforms: tests/turned.test.ts). The numbers are worked by hand in the comments; where a stop cannot be had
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

/** Run a scene and say where each of `names` was after each tick, as watch does for one. */
function watchAll(text: string, names: string[], ticks: number, input = ''): Record<string, Seen[]> {
  const out: Record<string, Seen[]> = Object.fromEntries(names.map((n) => [n, []]));
  const first = watch(text, names[0], ticks, input, (w, t) => { for (const n of names.slice(1)) out[n][t] = seenOf(w, n, t); });
  out[names[0]] = first;
  return out;
}

test('moving solid: a wedge and a boulder push what stands ahead of them, by their outlines; a wall holds it and they stop at it', () => {
  // Seen from above, both going right at 2. The wedge leads with its point (2, 1): the rock (y 0.7 to 1.3) is in
  // front of the point and is pushed with its left side on it, at wedge.x + 2. The boulder is a circle of radius 1
  // about (x + 1, 5); the pebble's lower side, y 4.7, is 0.3 above the centre line, where the circle reaches
  // x + 1 + √(1 - 0.09): pushed at least that far (a root is rounded up), never into the boulder.
  const s = watchAll(ent('wedge', 0, 0, 2, 2, ['poly 0,0,2,1,0,2', 'solid', 'vel 2 0']) + ent('rock', 4, 0.7, 0.6, 0.6, ['vel'])
    + ent('boulder', 0, 4, 2, 2, ['round', 'solid', 'vel 2 0']) + ent('pebble', 4, 4.1, 0.6, 0.6, ['vel'])
    + ent('wall', 9, 0, 1, 7, ['solid']), ['wedge', 'rock', 'boulder', 'pebble'], 360);
  const reach = 1 + Math.sqrt(1 - 0.09);
  for (let t = 1; t <= 360; t++) {
    const wx = s.wedge[t].x, bx = s.boulder[t].x;
    // Until the point reaches it the rock stands; then it goes ahead of the point until the wall holds it at 9 - 0.6.
    near(s.rock[t].x, Math.min(8.4, Math.max(4, wx + 2)), `tick ${t}: rock, the wedge at ${wx}`, 0.00001);
    assert.equal(s.rock[t].y, 0.7);
    const p = s.pebble[t].x, want = Math.min(8.4, Math.max(4, bx + reach));
    assert.ok(p >= want - 0.00002 && p - want < 0.0001, `tick ${t}: pebble at ${p}, boulder at ${bx}, exactly ${want}`);
  }
  // What the wall holds, they cannot push: each stops where it touches it and, with plain vel, loses its speed
  // on x (2026-12-03; before, they went on through it to x = 12). The wedge's point is at the rock's left side,
  // 8.4: wedge.x = 6.4. The boulder is at 8.4 - reach = 6.44606, or up to 0.0001 short of it (the root rounded up).
  assert.deepEqual([s.wedge[360].x, s.wedge[360].vx, s.boulder[360].vx], [6.4, 0, 0]);
  assert.ok(s.boulder[360].x <= 8.4 - reach + 0.00002 && s.boulder[360].x > 8.4 - reach - 0.0001, `boulder at ${s.boulder[360].x}`);
  // Before they reach it nothing moves: at tick 59 the point is at 3.97.
  assert.equal(s.rock[59].x, 4);
});

test('moving solid: under gravity a wedge sliding along the floor shoves a body before it and carries the one on its slope', () => {
  // The wedge, 3 by 2 and going right at 2, rises to the right: its right side is upright, x + 3, from y 3 to 5.
  // The hero stands on the floor (y 4 to 5) at x 5: from tick 60 it is shoved, hero.x = wedge.x + 3, still on the floor.
  // The rider lands on the slope and is carried: its place on the wedge stays, its feet where the slope is.
  const s = watchAll(GRAVITY + ent('floor', -5, 5, 40, 1, ['solid']) + ent('wedge', 0, 3, 3, 2, ['poly 0,2,3,0,3,2', 'solid', 'vel 2 0'])
    + ent('hero', 5, 4, 0.8, 1, ['vel', 'body']) + ent('rider', 1.6, 0, 0.6, 0.8, ['vel', 'body step=0.3']), ['wedge', 'hero', 'rider'], 240);
  for (let t = 1; t <= 240; t++) {
    const wx = s.wedge[t].x, h = s.hero[t], r = s.rider[t];
    near(h.x, Math.max(5, wx + 3), `tick ${t}: hero, the wedge at ${wx}`, 0.00001);
    assert.deepEqual([h.y, h.grounded, h.ride], [4, 1, 'floor'], `tick ${t}`);
    if (!r.grounded) continue;
    assert.equal(r.ride, 'wedge');
    // Carried, not shoved as well: where it stands on the wedge does not change once it is down.
    const at = s.rider[240].x - s.wedge[240].x;
    near(r.x - wx, at, `tick ${t}: rider on the wedge`, 0.00002);
    // Its right side is the higher corner: the slope is (2/3)(at + 0.6) above the bottom of the wedge's box (y 5) there.
    near(r.y + 0.8, 5 - (2 / 3) * (at + 0.6), `tick ${t}: rider's feet on the slope`, 0.0001);
  }
  assert.ok(s.rider.slice(40).every((r) => r.grounded === 1), 'the rider is down by tick 40 and stays');
});

test('moving solid: the same scene gives the same state, pinned so that every OS must agree', () => {
  const { world: w } = parseScene(GRAVITY + ent('floor', -5, 5, 40, 1, ['solid']) + ent('wedge', 0, 3, 3, 2, ['poly 0,2,3,0,3,2', 'solid', 'vel 2 0'])
    + ent('hero', 5, 4, 0.8, 1, ['vel', 'body']) + ent('rider', 1.6, 0, 0.6, 0.8, ['vel', 'body step=0.3'])
    + ent('ledge', -5, -3, 40, 1, ['solid']) + ent('boulder', 0, -5, 2, 2, ['round', 'solid', 'vel 1.5 0']) + ent('pebble', 4, -4, 0.6, 0.6, ['vel', 'body'])
    + ent('wall', 14, -6, 1, 3, ['solid']));
  for (let t = 0; t < 300; t++) step(w);
  // On the ledge the pebble's top is 0.4 above the boulder's centre line: shoved at x + 1 + √(1 - 0.16).
  const at = (n: string): number => num(w.get(w.ids.get(n)!, 'pos')!.x);
  near(at('pebble') - at('boulder'), 1 + Math.sqrt(0.84), 'pebble ahead of the boulder', 0.0001);
  for (let t = 300; t < 600; t++) step(w);
  // The wall at 14 holds the pebble at 13.4, and the boulder, which cannot push it on, stops there and stands
  // (2026-12-03; before, it went on through both, and the state pinned here was 9848994d).
  near(at('pebble'), 13.4, 'pebble held by the wall');
  assert.ok(at('boulder') <= 13.4 - 1 - Math.sqrt(0.84) + 0.00002 && at('boulder') > 13.4 - 1 - Math.sqrt(0.84) - 0.0001, `boulder at ${at('boulder')}`);
  assert.equal(num(w.get(w.ids.get('boulder')!, 'vel')!.x), 0);
  assert.equal(hash(w), '23f5cb75');
});

test('check: a poly that moves, or is rigid, is not warned about; friction with rigid still is', async () => {
  const says = async (scene: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => /^W K33[89] /.test(l));
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'vel 1 0'])), []);
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'solid', 'push'])), []);
  assert.deepEqual(await says(ent('r', 0, 0, 4, 2, ['poly 0,2,4,0,4,2', 'solid', 'vel', 'pace x 0 4 1'])), []);
  // A rigid body with a poly has that polygon as its shape (tests/physics.test.ts), one that bends inwards too.
  assert.deepEqual(await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid', 'poly 0,1,1,0,1,1'])), []);
  assert.deepEqual(await says('world physics=rapier\n' + ent('r', 0, 0, 3, 3, ['rigid', 'poly 0,0,3,0,3,3,2,3,2,1,0,1'])), []);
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
  // Round in a box that is not square is a capsule (2026-12-16): it fills the box, its ends half circles as wide as the
  // shorter side; in a square box, a circle.
  const disc = corners(made(['round']).obj);
  assert.equal(disc.inwards, 0);
  const xs = disc.pts.map((p) => +p.split(',')[0]), ys = disc.pts.map((p) => +p.split(',')[1]);
  assert.deepEqual([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)], [0, 1, 0, 1]);
  assert.equal(disc.pts.length, 32);
  // Its rim is straight between the ends: every point is half the short side from the segment between the two middles.
  for (const p of disc.pts) {
    const [x, y] = p.split(',').map(Number), mx = Math.min(Math.max(x, 0.25), 0.75);
    assert.ok(Math.abs(Math.hypot((x - mx) * 4, (y - 0.5) * 2) - 1) < 0.002, p);
  }
  // Each outline and each box shape has a name of its own; a plain box, and a poly that is not one, have none.
  assert.notEqual(made(['round']).name, made(['round'], [2, 2, 2]).name);
  assert.notEqual(ramp.name, made(['poly 0,2,4,0,4,2'], [4, 4, 1]).name);
  assert.equal(made(['solid']).name, undefined);
  assert.equal(made(['poly 0,2,4,0']).name, undefined);
  assert.equal(made(['solid', 'rot 20', 'poly turned']).name, undefined, 'a turned box is drawn as the box, turned');
});

test('3D view: a polygon that bends inwards is a prism for each convex piece, walled only where the polygon has a side', () => {
  // The U of tests/shapes.test.ts in a box 6 by 4 by 3. In the unit cube the renderer stretches over the box its
  // corners are x / 6, y / 4; its area is 16 / 24 of the square, its outline 1 + 1 + 1 + 1/4 + 2/3 + 1/2 + 2/3 + 1/4 = 16/3 long.
  const { world: w } = parseScene(ent3('u', [0, 0, 0], [6, 4, 3], ['poly 0,0,6,0,6,4,0,4,0,3,4,3,4,1,0,1', 'solid']));
  let obj = '';
  round.mesh!(w, 0, new Set(), { addMesh: (_n, o) => { obj = o; } });
  const ring = [0, 0, 6, 0, 6, 4, 0, 4, 0, 3, 4, 3, 4, 1, 0, 1].map((v, i) => v / (i % 2 ? 4 : 6));
  /** Is (x, y) inside the U? (Crossings of a ray to the right.) */
  const inU = (x: number, y: number): boolean => {
    let odd = false;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd;
    }
    return odd;
  };
  /** How far (x, y) is from the nearest side of the U. */
  const off = (x: number, y: number): number => {
    let d = Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, ex = ring[j] - ring[i], ey = ring[j + 1] - ring[i + 1];
      const t = Math.max(0, Math.min(1, ((x - ring[i]) * ex + (y - ring[i + 1]) * ey) / (ex * ex + ey * ey)));
      d = Math.min(d, Math.hypot(x - ring[i] - t * ex, y - ring[i + 1] - t * ey));
    }
    return d;
  };
  const t = parseObj(obj);
  let ends = 0, walls = 0;
  for (let o = 0; o < t.length; o += 18) {
    const a = [0, 1, 2].map((k) => t[o + k]), b = [0, 1, 2].map((k) => t[o + 6 + k]), c = [0, 1, 2].map((k) => t[o + 12 + k]), n = [t[o + 3], t[o + 4], t[o + 5]];
    const area = Math.hypot(...[0, 1, 2].map((k) => { const u = (k + 1) % 3, v = (k + 2) % 3; return (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]); })) / 2;
    const mid = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
    if (Math.abs(n[2]) > 0.99) {
      // An end: inside the U, facing away from the middle of the depth.
      ends += area;
      assert.ok(inU(mid[0], mid[1]), `an end at ${mid} is outside the U`);
      assert.ok(n[2] * (mid[2] - 0.5) > 0, `an end at ${mid} faces inwards`);
    } else {
      // A wall: on a side of the U (none where it was cut), facing out of it.
      walls += area;
      assert.ok(Math.abs(n[2]) < 1e-6 && off(mid[0], mid[1]) < 1e-6, `a wall at ${mid} is not on a side of the U`);
      assert.ok(!inU(mid[0] + n[0] * 0.01, mid[1] + n[1] * 0.01) && inU(mid[0] - n[0] * 0.01, mid[1] - n[1] * 0.01), `a wall at ${mid} faces inwards`);
    }
  }
  near(ends, 2 * (16 / 24), 'the two ends', 1e-5);
  near(walls, 16 / 3, 'the walls', 1e-5);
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
  // A plank that turns (spin) is met as it stands each tick, lifts what it carries on the side that comes up,
  // and carries it round its middle.
  const turning = watch(GRAVITY + ent('crate', 1, 2, 1, 1, ['vel', 'body']) + plank(['rot 0 spin=10', 'poly turned']), 'crate', 150);
  const on = turning.filter((x) => x.ride === 'plank');
  assert.ok(on.length > 100 && on[on.length - 1].y < on[0].y - 0.5, `carried up ${on[0]?.y - on[on.length - 1]?.y} in ${on.length} ticks`);
  for (const x of on) {
    // It is met as it stood when the tick began: at (tick - 1) / 6 degrees. Its left half comes up, so its upper
    // side is highest under the crate's left edge, and the crate rests on it there, wherever the plank has carried
    // that. (Met as it stands at the end of the tick, t / 6 degrees, the feet would be about 0.01 off.)
    const a = rad((x.tick - 1) / 6), top = 4.25 + ((x.x - 4 - 0.25 * Math.sin(a)) / Math.cos(a)) * Math.sin(a) - 0.25 * Math.cos(a);
    near(x.y + 1, top, `tick ${x.tick} at x = ${x.x}: on the turning plank`, 0.002);
  }
  // It goes round with the plank (tests/turned.test.ts), so it does not stay at x = 1: the plank's left part
  // turns in towards its middle. Its feet, 2.5 left of the middle, turned 23 degrees from where it landed
  // (at 2 degrees): 4 - 2.5 cos 23 - 0.5 = 1.2 at least, more where the plank lifts it.
  assert.ok(on.every((x, i) => !i || x.x >= on[i - 1].x), 'it only goes one way');
  assert.ok(on[on.length - 1].x > 1.2 && on[on.length - 1].x < 1.5, `carried round to x=${on[on.length - 1].x}`);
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

test('check: poly turned needs rot or quat on a solid (pushed too), a mover or what a trigger meets, not rigid; K334 leaves a turned solid with it alone', async () => {
  const says = async (scene: string, code: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => l.startsWith(`W ${code} `));
  const slab = (more: string[]): string => ent3('slab', [0, 0, 0], [3, 0.5, 6], more);
  assert.deepEqual(await says(slab(['solid', 'rot 20 axis=x', 'poly turned']), 'K338'), []);
  assert.deepEqual(await says(slab(['solid', 'quat 0.1736 0 0 0.9848', 'poly turned']), 'K338'), []);
  assert.match((await says(slab(['solid', 'poly turned']), 'K338'))[0], /^W K338 scene poly turned on 'slab' does nothing: .* 'slab' has no rot or quat/);
  // A trigger is met as it stands turned (tests/turned.test.ts), and so is what a trigger looks for.
  assert.deepEqual(await says(slab(['rot 20', 'poly turned', 'trigger hero on']) + ent('hero', 9, 9, 1, 1), 'K338'), []);
  assert.deepEqual(await says(slab(['rot 20', 'poly turned']) + ent('pad', 9, 9, 1, 1, ['trigger slab on']), 'K338'), []);
  assert.match((await says(slab(['rot 20', 'poly turned']) + ent('pad', 9, 9, 1, 1, ['trigger hero on']) + ent('hero', 9, 9, 1, 1), 'K338'))[0],
    /^W K338 scene poly turned on 'slab' does nothing: it makes a solid, a mover and what a trigger looks at stand as rot or quat turns it, and 'slab' is neither solid nor in a trigger, and does not move \(no vel\)/);
  // A mover stands turned against boxes and tiles, and so does a pushed crate (tests/turned.test.ts).
  assert.deepEqual(await says(slab(['vel 1 0 0', 'rot 20', 'poly turned']), 'K338'), []);
  assert.deepEqual(await says(slab(['solid', 'push', 'rot 20', 'poly turned']), 'K338'), []);
  assert.match((await says('world physics=rapier\n' + slab(['rigid', 'rot 20', 'poly turned']), 'K338'))[0], /'slab' is rigid \(that turns by itself\)/);
  // With a physics backend a turned solid is turned for rigid bodies only, unless it says poly turned, with rot or with quat.
  const world = 'world gravity=0,20 physics=rapier\n', hero = ent3('hero', [0, -2, 0], [1, 1, 1], ['vel', 'body', 'ctrl 3 plane=xz']);
  assert.match((await says(world + hero + slab(['solid', 'rot 20 axis=x']), 'K334'))[0], /^W K334 scene 'slab' is a turned solid.*\(hint: add poly turned to 'slab': movers then meet it as its rot turns it/);
  assert.deepEqual(await says(world + hero + slab(['solid', 'rot 20 axis=x', 'poly turned']), 'K334'), []);
  assert.deepEqual(await says(world + hero + slab(['solid', 'quat 0.1736 0 0 0.9848', 'poly turned']), 'K334'), []);
  assert.match((await says(world + hero + slab(['solid', 'quat 0.1736 0 0 0.9848']), 'K334'))[0], /hint: add poly turned to 'slab': movers then meet it as its quat turns it/);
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
