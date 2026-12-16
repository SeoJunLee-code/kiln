// Written against another implementation of the same features (branch claude/gifted-bohr-d2v9l6, before it
// took main's engine), with the stops worked by hand; kept as a second check on main's implementation. Main's own
// tests of these features are in tests/turned.test.ts.
// Outlines that bend inwards and boxes that stand turned any way: a `poly` cut into triangles
// (a cup, a V, an L that moves or is pushed), a solid turned by `quat` with `poly turned`
// (the same as `rot` where both can say it, and about two axes at once where only quat can),
// triggers that meet a box as it stands turned, and rigid bodies that are a `poly` or meet one,
// against the rapier backend. The numbers are worked by hand in the comments. A stop is rounded
// towards the mover, so it is checked from that side; the tolerances say how much rounding,
// or the backend's own way of resting, is allowed. Every new kind of scene gives the same hash
// twice, after other scenes and when stepped in turn with them.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { gap } from '../src/expect.ts';
import { fmtFx } from '../src/fx.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, round, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { parseObj } from '../web/mesh.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
/** The same with a third axis: pos and box as lists. */
const ent3 = (name: string, p: number[], b: number[], more: string[] = []): string =>
  [`entity ${name}`, `  pos ${p.join(' ')}`, `  box ${b.join(' ')}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const GRAVITY = 'world gravity=0,30\n', G3 = 'world gravity=0,30,0\n', RAPIER = 'world gravity=0,30 physics=rapier\n';
const num = (v: unknown): number => Number(fmtFx(v as number));
const near = (got: number, want: number, what: string, within = 0.00002): void => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, expected ${want} within ${within}`);
const rad = (deg: number): number => (deg * Math.PI) / 180;
/**
 * The corners of a box turned by rot or quat are rounded to the nearest unit of the simulation (1/65536), so what
 * rests on one may be that much into it (1e-5 for the crate on the ramp below): two units of slack on that side.
 */
const UNIT = 2 / 65536;
/** `quat` for a turn of `deg` degrees about `axis`, to five places as a scene would write it. */
const q = (deg: number, axis: number[]): string => {
  const s = Math.sin(rad(deg) / 2), l = Math.hypot(...axis);
  return `quat ${axis.map((x) => ((x / l) * s).toFixed(5)).join(' ')} ${Math.cos(rad(deg) / 2).toFixed(5)}`;
};

interface Seen { tick: number; x: number; y: number; z: number; grounded: number; ride: string }
const seenOf = (w: World, name: string, tick: number): Seen => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, b = w.get(id, 'body');
  return { tick, x: num(p.x), y: num(p.y), z: num(p.z), grounded: (b?.grounded as number) ?? 0, ride: (b?.ride as string) ?? '' };
};
/** Run a scene tick by tick and say where `name` was after each tick (0 is the scene as written). */
function watch(text: string, name: string, ticks: number, input = ''): Seen[] {
  const { world: w } = parseScene(text);
  const script = input ? parseInput(input) : undefined;
  const seen = [seenOf(w, name, 0)];
  for (let t = 1; t <= ticks; t++) { step(w, script); seen.push(seenOf(w, name, t)); }
  if (w.link) freeLink(w);
  return seen;
}
/** Where each of `names` is after `ticks`. */
const after = (text: string, names: string[], ticks: number): Record<string, Seen> => {
  const { world: w } = parseScene(text);
  for (let t = 1; t <= ticks; t++) step(w);
  const out = Object.fromEntries(names.map((n) => [n, seenOf(w, n, ticks)]));
  if (w.link) freeLink(w);
  return out;
};
/** The events of the first tick, as name>other. */
const fired = (text: string): string[] => {
  const { world: w } = parseScene(text);
  step(w);
  return w.events.map((e) => `${e.name}>${e.b}`).sort();
};
/** The hash of a scene after `ticks`. */
const hashOf = (text: string, ticks: number): string => {
  const { world: w } = parseScene(text);
  for (let t = 0; t < ticks; t++) step(w);
  const h = hash(w);
  if (w.link) freeLink(w);
  return h;
};

// A cup 6 wide and 4 high, its hollow 4 wide and 3 deep (x 3 to 7, y 6 to 9), on a floor at y = 10.
const CUP = 'poly 0,0,1,0,1,3,5,3,5,0,6,0,6,4,0,4';
const FLOOR = ent('floor', 0, 10, 30, 1, ['solid']);
const IN_CUP = ent('inbox', 4.5, 0, 1, 1, ['vel', 'body']) + ent('rimbox', 1.5, 0, 1, 1, ['vel', 'body'])
  + ent('walker', 12, 9, 1, 1, ['vel -3 0', 'body']) + ent('inner', 4, 8, 1, 1, ['vel 3 0', 'body']);
// A V 6 wide and 4 high: its sides come down from the top corners to the bottom of the notch at (15, 9).
const VEE = ent('vee', 12, 6, 6, 4, ['poly 0,0,3,3,6,0,6,4,0,4', 'solid']);
const BALL = ent('ball', 13, 2, 1, 1, ['round', 'vel', 'body', 'bounce 0']);
// An L with its notch at the upper right (x 1 to 2, y 0 to 1 of its box), and one with its notch at the lower left that fits it.
const ELL = 'poly 0,0,1,0,1,1,2,1,2,2,0,2', JAY = 'poly 0,0,2,0,2,2,1,2,1,1,0,1';

test('concave: a box falls into a cup and lands on its bottom, another on its rim; the walls stop walkers inside and out', () => {
  const s = after(GRAVITY + FLOOR + ent('cup', 2, 6, 6, 4, [CUP, 'solid']) + IN_CUP, ['inbox', 'rimbox', 'walker', 'inner'], 300);
  // Into the hollow (x 4.5 to 5.5 is inside 3 to 7) and down to its bottom at y = 9: as a box it would stop on top at y = 5.
  assert.deepEqual([s.inbox.x, s.inbox.y, s.inbox.grounded, s.inbox.ride], [4.5, 8, 1, 'cup']);
  // Over the left wall (x 2 to 3) from 1.5 to 2.5: on the rim at y = 6.
  assert.deepEqual([s.rimbox.x, s.rimbox.y, s.rimbox.ride], [1.5, 5, 'cup']);
  // From outside, at the outer wall (x = 8); from inside the hollow, at the inner side of the right wall (x = 7).
  assert.deepEqual([s.walker.x, s.walker.y, s.walker.ride], [8, 9, 'floor']);
  assert.deepEqual([s.inner.x, s.inner.y, s.inner.ride], [6, 8, 'cup']);
  // The same cup written as three convex solids gives the same stops, everywhere.
  const parts = ent('cupl', 2, 6, 1, 4, ['solid']) + ent('cupr', 7, 6, 1, 4, ['solid']) + ent('cupb', 3, 9, 4, 1, ['solid']);
  const p = after(GRAVITY + FLOOR + parts + IN_CUP, ['inbox', 'rimbox', 'walker', 'inner'], 300);
  for (const n of ['inbox', 'rimbox', 'walker', 'inner']) assert.deepEqual([p[n].x, p[n].y, p[n].grounded], [s[n].x, s[n].y, s[n].grounded], n);
});

test('concave: a ball rolls to the bottom of a V and rests between its sides, as it does on two triangles', () => {
  // Each side is at 45 degrees, so the ball of radius 0.5 rests with its centre r sqrt 2 above the bottom of the notch
  // at (15, 9): pos = (15 - 0.5, 9 - 0.5 sqrt 2 - 0.5) = (14.5, 7.79289). Rounded towards the ball, so never lower.
  const v = watch(GRAVITY + FLOOR + VEE + BALL, 'ball', 300);
  const y = 9 - 0.5 * Math.SQRT2 - 0.5;
  for (const x of v.slice(100)) {
    near(x.x, 14.5, `tick ${x.tick}: x in the notch`, 0.0001);
    assert.ok(x.y <= y && x.y > y - 0.0001, `tick ${x.tick}: y ${x.y}, expected just above ${y}`);
    assert.deepEqual([x.grounded, x.ride], [1, 'vee']);
  }
  // Written as two triangles side by side it rests at the same place to the last unit.
  const two = ent('vl', 12, 6, 3, 4, ['poly 0,0,3,3,3,4,0,4', 'solid']) + ent('vr', 15, 6, 3, 4, ['poly 0,3,3,0,3,4,0,4', 'solid']);
  const t = watch(GRAVITY + FLOOR + two + BALL, 'ball', 300)[300];
  assert.deepEqual([t.x, t.y], [v[300].x, v[300].y]);
});

test('concave: a trigger inside the hollow of a cup does not fire, one that overlaps its bottom does', () => {
  // The hollow is x 3 to 7, y 6 to 9 exactly: a zone that fills it only touches the walls and the bottom.
  const cup = ent('cup', 2, 6, 6, 4, [CUP, 'solid']);
  assert.deepEqual(fired(cup + ent('zone', 3, 6, 4, 3, ['trigger cup hit'])), []);
  assert.deepEqual(fired(cup + ent('zone', 3, 8.5, 4, 1, ['trigger cup hit'])), ['hit>cup']);
  // The box of the cup is all of it: as a box the zone in the hollow would fire.
  assert.deepEqual(fired(ent('cup', 2, 6, 6, 4, ['solid']) + ent('zone', 3, 6, 4, 3, ['trigger cup hit'])), ['hit>cup']);
  // The cup as the trigger: a box in the hollow and the circle that fills it (radius 1.5 about (5, 7.5)) do not fire, a
  // box in its left wall does.
  const zone = ent('cup', 2, 6, 6, 4, [CUP, 'trigger #t hit']);
  assert.deepEqual(fired(zone + ent('p', 4, 7, 1, 1, ['tag t']) + ent('r', 3, 6, 4, 3, ['round', 'tag t']) + ent('q', 2.5, 7, 0.4, 0.4, ['tag t'])), ['hit>q']);
});

test('concave: an L that moves, or is pushed, goes into a wall as far as its notch lets it; two that fit lock together', () => {
  // A peg at the height of the notch (y 0 to 1): the L's arm there ends at x + 1, so it stops at x = 6 - 1 = 5. As a box, at 4.
  const peg = ent('peg', 6, 0, 1, 1, ['solid']);
  assert.equal(watch(ent('ell', 0, 0, 2, 2, [ELL, 'vel 3 0']) + peg, 'ell', 200)[200].x, 5);
  assert.equal(watch(ent('ell', 0, 0, 2, 2, ['vel 3 0']) + peg, 'ell', 200)[200].x, 4);
  // Pushed by a hero along its foot (y 1 to 2), the crate goes on until its arm meets the peg; the hero stops behind it.
  const pushed = after(ent('hero', -2, 1, 1, 1, ['vel 3 0']) + ent('ell', 0, 0, 2, 2, [ELL, 'solid', 'push']) + peg, ['ell', 'hero'], 200);
  assert.deepEqual([pushed.ell.x, pushed.hero.x], [5, 4]);
  // An L with its notch at the lower left comes in from the right: its top meets the arm (x 0 to 1) and its leg the
  // foot (x 0 to 2) at the same place, x = 1. As boxes, at 2. Both outlines bend inwards here.
  assert.equal(watch(ent('a', 0, 0, 2, 2, [ELL, 'solid']) + ent('b', 10, 0, 2, 2, [JAY, 'vel -3 0']), 'b', 300)[300].x, 1);
  assert.equal(watch(ent('a', 0, 0, 2, 2, [ELL, 'solid']) + ent('b', 10, 0, 2, 2, ['vel -3 0']), 'b', 300)[300].x, 2);
  // Against something round: the arm meets the circle (centre 6.5, 0.5) at its left, x = 6, so the L stops at 5; a ball
  // 0.5 across at the height of the arm (y 0.25 to 0.75) stops at the arm's left side, x = 6 - 0.5.
  assert.equal(watch(ent('ell', 0, 0, 2, 2, [ELL, 'vel 3 0']) + ent('peg', 6, 0, 1, 1, ['solid', 'round']), 'ell', 200)[200].x, 5);
  assert.equal(watch(ent('ell', 6, 0, 2, 2, [ELL, 'solid']) + ent('ball', 0, 0.25, 0.5, 0.5, ['round', 'vel 3 0']), 'ball', 200)[200].x, 5.5);
  // A T (a bar 1 high, a stem 1 wide under its middle) dropped into the cup: 3 wide, it goes in and stands on its stem
  // on the bottom (y 9), pos 7; 5 wide, its bar rests on the rims (y 6), pos 5, the stem hanging free in the hollow.
  const tee = (x: number, w: number): Seen => watch(GRAVITY + ent('cup', 2, 6, 6, 4, [CUP, 'solid']) + ent('t', x, 0, w, 2, [`poly 0,0,${w},0,${w},1,${w / 2 + 0.5},1,${w / 2 + 0.5},2,${w / 2 - 0.5},2,${w / 2 - 0.5},1,0,1`, 'vel', 'body']), 't', 200)[200];
  assert.deepEqual([tee(3.5, 3).y, tee(3.5, 3).ride], [7, 'cup']);
  assert.deepEqual([tee(2.5, 5).y, tee(2.5, 5).ride], [5, 'cup']);
});

test('3D view: the mesh of a concave poly faces outwards everywhere, and its ends cover the polygon, not its hull', () => {
  /** Whether (x, y) lies inside the polygon `c` (x,y pairs), by counting the sides a ray to the right crosses. */
  const inPoly = (c: number[], x: number, y: number): boolean => {
    let odd = false;
    for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) {
      if ((c[i + 1] > y) !== (c[j + 1] > y) && x < c[i] + ((c[j] - c[i]) * (y - c[i + 1])) / (c[j + 1] - c[i + 1])) odd = !odd;
    }
    return odd;
  };
  for (const [pts, w, h, area, tris] of [[CUP.slice(5), 6, 4, 12, 8 * 2 + 2 * 6], ['0,0,3,3,6,0,6,4,0,4', 6, 4, 15, 5 * 2 + 2 * 3]] as const) {
    const { world } = parseScene(ent3('a', [0, 0, 0], [w, h, 3], [`poly ${pts}`]));
    let obj = '';
    round.mesh!(world, 0, new Set(), { addMesh: (_n, o) => { obj = o; } });
    // In the unit cube the renderer stretches over the box, y down as the simulation has it.
    const c = pts.split(',').map((v, i) => +v / (i % 2 ? h : w)), t = parseObj(obj), e = 0.001;
    const solid = (p: number[]): boolean => p[2] > 0 && p[2] < 1 && inPoly(c, p[0], p[1]);
    let volume = 0, ends = 0;
    assert.equal(t.length / 18, tris, `${pts}: two ends of ${tris / 2 - c.length} triangles and a side of two for each corner`);
    for (let o = 0; o < t.length; o += 18) {
      const a = [0, 1, 2].map((k) => t[o + k]), b = [0, 1, 2].map((k) => t[o + 6 + k]), d = [0, 1, 2].map((k) => t[o + 12 + k]);
      const n = [0, 1, 2].map((k) => t[o + 3 + k]), mid = [0, 1, 2].map((k) => (a[k] + b[k] + d[k]) / 3);
      const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => d[k] - a[k]);
      const size = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
      // Just in front of the face is outside the prism, just behind it inside.
      assert.ok(!solid(mid.map((m, k) => m + e * n[k])) && solid(mid.map((m, k) => m - e * n[k])), `${pts}: triangle at ${mid.map((m) => m.toFixed(3))} looks inwards (normal ${[...n].map((x) => x.toFixed(2))})`);
      volume += (size * (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2])) / 3;
      if (Math.abs(n[2]) > 0.999) ends += size;
    }
    // The polygon's share of its box: the cup 12 of 24, the V 15 of 24. Its hull would fill the box.
    near(volume, area / (w * h), `${pts}: volume in the unit cube`, 1e-5);
    near(ends, (2 * area) / (w * h), `${pts}: the two ends`, 1e-5);
  }
});

/** A slab, a crate or a hero and a ball in 3D, with the slab turned by `turn` (rot or quat). */
const turnedScenes = (rot: boolean): Record<string, { text: string; name: string; ticks: number; input?: string }> => {
  const t = (deg: number, axis: 'x' | 'y'): string => (rot ? `rot ${deg} axis=${axis}` : q(deg, axis === 'x' ? [1, 0, 0] : [0, 1, 0]));
  const floor = ent3('floor', [-5, 3, -5], [20, 1, 40], ['solid']);
  const ramp = ent3('ramp', [0, 2.5, 4], [3, 0.5, 6], ['solid', t(20, 'x'), 'poly turned']);
  return {
    walk: { text: G3 + ent3('hero', [1, 2, 0], [1, 1, 1], ['vel 0 0 2', 'body step=0.25']) + floor + ramp, name: 'hero', ticks: 240 },
    drop: { text: G3 + ent3('crate', [1, -2, 7], [1, 1, 1], ['vel', 'body']) + floor + ramp, name: 'crate', ticks: 120 },
    // The wall goes 0.5 into the floor, so that its lower side is below the hero's feet (walls level with the feet or
    // above them are slid along the same way: see the test of the wall whose lower side is level with the feet, below).
    slide: { text: G3 + ent3('hero', [0, 2, 3], [1, 1, 1], ['vel', 'body', 'ctrl 4 plane=xz']) + floor + ent3('wall', [5, 0.5, 3], [6, 3, 1], ['solid', t(45, 'y'), 'poly turned']), name: 'hero', ticks: 200, input: '0 right down\n' },
    roll: { text: G3 + ent3('orb', [1, -1, 5], [1, 1, 1], ['round', 'vel', 'body', 'bounce 0']) + floor + ent3('ramp', [0, 2, 2], [3, 0.5, 8], ['solid', t(-20, 'x'), 'poly turned']), name: 'orb', ticks: 60 },
  };
};

test('quat solid: a turn about one axis written as quat is met as the same turn written as rot', () => {
  const byRot = turnedScenes(true), byQuat = turnedScenes(false);
  for (const k of Object.keys(byRot)) {
    const a = watch(byRot[k].text, byRot[k].name, byRot[k].ticks, byRot[k].input), b = watch(byQuat[k].text, byQuat[k].name, byQuat[k].ticks, byQuat[k].input);
    // rot is turned by whole-number sines, quat by its four numbers to five places: they agree to a thousandth.
    for (let i = 0; i < a.length; i++) {
      for (const f of ['x', 'y', 'z'] as const) near(b[i][f], a[i][f], `${k} tick ${i} ${f}`, 0.001);
      assert.equal(b[i].ride, a[i].ride, `${k} tick ${i}`);
    }
  }
  // And both are where the turned slab is: its upper side at z is 2.75 - 0.25 / cos 20 - (z - 7) tan 20, highest
  // under the crate's far edge z = 8 (2.1200), so the crate rests at 1.1200 (rounded towards it: never lower).
  const crate = watch(byQuat.drop.text, 'crate', 120)[120], top = 2.75 - 0.25 / Math.cos(rad(20)) - Math.tan(rad(20)) - 1;
  assert.ok(crate.y <= top + UNIT && crate.y > top - 0.001 && crate.ride === 'ramp', `crate at ${crate.y}, the slab's side at ${top}`);
  // The hero walks up it along z with its feet under its front edge on the slab.
  const hero = watch(byQuat.walk.text, 'hero', 240).filter((x) => x.ride === 'ramp' && x.z + 1 < 9.5);
  assert.ok(hero.length > 60, `on the ramp for ${hero.length} ticks`);
  for (const x of hero) near(x.y + 1, 2.75 - 0.25 / Math.cos(rad(20)) - (x.z + 1 - 7) * Math.tan(rad(20)), `tick ${x.tick}: feet on the ramp`, 0.001);
  // Along the wall turned 45 about y, half the speed on each axis; its box would have stopped him at x = 4.
  const wall = watch(byQuat.slide.text, 'hero', 200, '0 right down\n'), met = wall.findIndex((x) => x.z !== 3);
  assert.ok(met > 0 && wall[met].x > 4.5);
  near(wall[met + 30].x - wall[met].x, 1, 'x in half a second', 0.02);
});

test('quat solid: a wall whose lower side is level with the feet, above them or in the floor, turned by quat or rot, is slid along the same way', () => {
  // The lower side of a wall turned about y lies across the hero's span where it stands on the floor (y = 3, level with
  // the feet) or ends above them (y = 2.5); the way out must still be along the wall, not straight back (which once
  // stopped the hero dead at x = 5.79286). Sunk 0.5 into the floor it is below the feet.
  const walls: [number[], number[]][] = [[[5, 0, 3], [6, 3, 1]], [[5, 0, 3], [6, 2.5, 1]], [[5, 0.5, 3], [6, 3, 1]]];
  for (const [pos, box] of walls) {
    for (const deg of [45, -45, 20]) {
      const t = (rot: boolean): Seen[] => watch(G3 + ent3('hero', [0, 2, 3], [1, 1, 1], ['vel', 'body', 'ctrl 4 plane=xz']) + ent3('floor', [-5, 3, -5], [20, 1, 40], ['solid'])
        + ent3('wall', pos, box, ['solid', rot ? `rot ${deg} axis=y` : q(deg, [0, 1, 0]), 'poly turned']), 'hero', 200, '0 right down\n');
      const a = t(true), b = t(false), what = `wall at ${pos} box ${box} turned ${deg}`;
      // As above, rot and quat agree to a thousandth.
      for (let i = 0; i < a.length; i++) {
        for (const f of ['x', 'y', 'z'] as const) near(b[i][f], a[i][f], `${what}: tick ${i} ${f}`, 0.001);
        assert.equal(b[i].ride, a[i].ride, `${what}: tick ${i}`);
      }
      // Both slide: once the wall turns the hero off z = 3 (away from it: -z for 45 and 20, +z for -45), x keeps growing
      // every tick for half a second, by at least half a unit, and z goes on moving the same way.
      for (const s of [a, b]) {
        const met = s.findIndex((x) => x.z !== 3), way = deg < 0 ? 1 : -1;
        assert.ok(met > 0, `${what}: met the wall`);
        for (let i = met + 1; i <= met + 30; i++) assert.ok(s[i].x > s[i - 1].x, `${what}: tick ${i} x ${s[i].x} after ${s[i - 1].x}`);
        assert.ok(s[met + 30].x - s[met].x > 0.5, `${what}: x from ${s[met].x} to ${s[met + 30].x}`);
        assert.ok((s[met + 30].z - s[met].z) * way > 0.3, `${what}: z from ${s[met].z} to ${s[met + 30].z}`);
      }
    }
  }
});

// A slab 6 by 0.5 by 6 with its middle at C = (3, 1.25, 3), turned 25 degrees about (1, 0, 1). Its own y axis, turned:
// n = (0, cos 25, 0) + sin 25 (u x y) with u = (1, 0, 1) / sqrt 2, so n = (-sin 25 / sqrt 2, cos 25, sin 25 / sqrt 2).
// Its upper side is where n . (p - C) = -0.25, so at (x, z) it is at y = 1.25 + (-0.25 + k (x - 3) - k (z - 3)) / cos 25
// with k = sin 25 / sqrt 2: highest (least y) where x - z is least.
const slabTop = (deg: number, x: number, z: number): number => 1.25 + (-0.25 + (Math.sin(rad(deg)) / Math.SQRT2) * (x - z)) / Math.cos(rad(deg));
const SLAB = (more: string[], deg = 25): string => ent3('slab', [0, 1, 0], [6, 0.5, 6], ['solid', ...more, q(deg, [1, 0, 1])]);
const FLOOR3 = ent3('floor', [-4, 3, -4], [20, 1, 24], ['solid']);

test('quat solid: a slab turned about two axes at once holds a crate at the height of the plane under its highest corner', () => {
  // A crate 1 wide at (x, z) touches with its corner (x, z + 1): x - z - 1 is least there. On the diagonal x = z all
  // at y = 1.25 - (0.25 + k) / cos 25 = 0.64442 (pos -0.35558); at (4, 1) the corner (4, 2): 1.63362 (pos 0.63362).
  for (const [x, z] of [[1, 1], [2.5, 2.5], [4, 4], [4, 1]]) {
    const s = watch(G3 + ent3('crate', [x, -3, z], [1, 1, 1], ['vel', 'body']) + FLOOR3 + SLAB(['poly turned']), 'crate', 120)[120];
    const want = slabTop(25, x, z + 1) - 1;
    assert.ok(s.y <= want + UNIT && s.y > want - 0.001, `crate at ${x},${z}: y ${s.y}, the plane gives ${want}`);
    assert.deepEqual([s.x, s.z, s.grounded, s.ride], [x, z, 1, 'slab']);
  }
  // Without poly turned the same (2026-12-16): a quat turns it for movers too.
  assert.equal(watch(G3 + ent3('crate', [1, -3, 1], [1, 1, 1], ['vel', 'body']) + FLOOR3 + SLAB([]), 'crate', 120)[120].y, watch(G3 + ent3('crate', [1, -3, 1], [1, 1, 1], ['vel', 'body']) + FLOOR3 + SLAB(['poly turned']), 'crate', 120)[120].y);
});

test('quat solid: one that spins (quat sx=) lifts the crate that rides it, and takes it round', () => {
  // Turning 10 degrees a second about x through its middle (3, 1.25, 3), met as it stood when the tick began: at
  // a = (tick - 1) / 6 degrees. Its upper side at z is 1.25 - (0.25 + (z - 3) sin a) / cos a; the crate stands on the
  // higher of what lies under its two edges, z and z + 1. The slab takes its rider round with it, so the crate's z
  // goes down from 2.5 as the slab turns (see tests/turned.test.ts); the height is worked from the z it has.
  const s = watch(G3 + ent3('crate', [2.5, -1, 2.5], [1, 1, 1], ['vel', 'body']) + FLOOR3 + ent3('slab', [0, 1, 0], [6, 0.5, 6], ['solid', 'quat 0 0 0 1 sx=10', 'poly turned']), 'crate', 150);
  const on = s.filter((x) => x.ride === 'slab');
  // From about tick 14 to 150 it rises some 0.17 (with z fixed at 2.5 it would have been more than 0.2).
  assert.ok(on.length > 100 && on[on.length - 1].y < on[0].y - 0.15, `carried up ${on[0]?.y - on[on.length - 1]?.y} in ${on.length} ticks`);
  for (let i = 1; i < on.length; i++) assert.ok(on[i].z <= on[i - 1].z, `tick ${on[i].tick}: z ${on[i].z} after ${on[i - 1].z}`);
  assert.ok(on[on.length - 1].z < 2.45, `taken round: z ${on[on.length - 1].z}`);
  for (const x of on.filter((y) => y.tick > 40)) {
    const a = rad((x.tick - 1) / 6), side = (e: number): number => 1.25 - (0.25 + (e - 3) * Math.sin(a)) / Math.cos(a);
    near(x.y + 1, Math.min(side(x.z), side(x.z + 1)), `tick ${x.tick}: on the turning slab at z ${x.z}`, 0.001);
  }
});

// A plank 6 by 0.5 with its middle at (3, 3.25), turned 45 degrees clockwise (y down): its right end goes down to the
// right. A peg at (4.6, 4.7) is under it there and not in its box (y 3 to 3.5); one at (5.4, 3) is in its box at the
// right end and 1.5 off the turned plank; one at (2.75, 3) is at the middle of both.
const PEGS = ent('up', 4.6, 4.7, 0.5, 0.5, ['tag t']) + ent('mid', 2.75, 3, 0.5, 0.5, ['tag t']) + ent('end', 5.4, 3, 0.5, 0.5, ['tag t']);
const plank = (name: string, y: number, more: string[]): string => ent(name, 0, y, 6, 0.5, more);

test('turned trigger: a plank that stands turned (rot or quat, with poly turned) fires for what its turned box reaches', () => {
  for (const turn of ['rot 45', q(45, [0, 0, 1])]) {
    assert.deepEqual(fired(plank('zone', 3, ['trigger #t hit', turn, 'poly turned']) + PEGS), ['hit>mid', 'hit>up'], turn);
    // Without poly turned the same since 2026-12-16 (before: the box as written).
    assert.deepEqual(fired(plank('zone', 3, ['trigger #t hit', turn]) + PEGS), ['hit>mid', 'hit>up'], turn);
  }
  assert.deepEqual(fired(plank('zone', 3, ['trigger #t hit']) + PEGS), ['hit>end', 'hit>mid']);
  // What the trigger looks for may stand turned too, solid or not; the trigger is then met as its box.
  const target = plank('plank', 3, ['rot 45', 'poly turned']) + ent('z1', 4.6, 4.7, 0.5, 0.5, ['trigger plank under']) + ent('z2', 5.4, 3, 0.5, 0.5, ['trigger plank end']);
  assert.deepEqual(fired(target), ['under>plank']);
  // Without poly turned the same since 2026-12-16.
  assert.deepEqual(fired(target.replace('  poly turned\n', '')), ['under>plank']);
  assert.deepEqual(fired(target.replace('  rot 45\n', `  ${q(45, [0, 0, 1])}\n  solid\n`)), ['under>plank']);
  // Two planks turned upright, 5 apart as written: their boxes do not overlap, turned they overlap from y 5.25 to 6.25.
  // Since 2026-12-16 rot turns both with or without poly turned; only one turned (the other with no rot) does not reach.
  const pair = (a: string, b: string): string[] => fired(plank('a', 3, ['trigger b cross', ...a.split('+')]) + plank('b', 8, b.split('+')));
  assert.deepEqual(pair('rot 90+poly turned', 'rot 90+poly turned'), ['cross>b']);
  assert.deepEqual(pair('rot 90', 'rot 90'), ['cross>b']);
  assert.deepEqual(pair('rot 90+poly turned', 'tag x'), []);
  assert.deepEqual(pair('tag x', 'rot 90+poly turned'), []);
});

test('turned trigger: a quarter turn is exact, and touching is not overlapping', () => {
  // Upright, the plank stands from x 2.75 to 3.25 and y 0.25 to 6.25.
  for (const turn of ['rot 90', 'quat 0 0 0.70711 0.70711', 'rot -90 axis=z']) {
    const at = (x: number, y: number): string[] => fired(plank('zone', 3, ['trigger #t hit', turn, 'poly turned']) + ent('peg', x, y, 0.5, 0.5, ['tag t']));
    assert.deepEqual(at(3.25, 1), [], `${turn}: touching its right side`);
    assert.deepEqual(at(2.25, 1), [], `${turn}: touching its left side`);
    assert.deepEqual(at(3, 6.25), [], `${turn}: touching its lower end`);
    assert.deepEqual(at(3, -0.25), [], `${turn}: touching its upper end`);
    assert.deepEqual(at(3.2421875, 1), ['hit>peg'], `${turn}: 1/128 in`);
    assert.deepEqual(at(3, 6.2421875), ['hit>peg'], `${turn}: 1/128 in at the end`);
  }
});

test('expect reach: a box that stands turned reaches what its turned outline meets, not what only its written box does', async () => {
  const { world: w } = parseScene(plank('plank', 3, ['rot 45', 'poly turned']) + PEGS);
  const id = (n: string): number => w.ids.get(n)!;
  assert.equal(gap(w, id('plank'), id('up')), -1);
  assert.equal(gap(w, id('up'), id('plank')), -1);
  assert.equal(gap(w, id('plank'), id('mid')), -1);
  // Its written box overlaps the end peg, the plank does not: as near as can be without touching, as for a circle.
  assert.equal(gap(w, id('plank'), id('end')), 1);
  const r = await command('test', { scene: plank('plank', 3, ['rot 45', 'poly turned']) + PEGS, input: 'expect reach plank up by 1\nexpect never plank end\nexpect reach #t plank by 1\n' });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^pass input:1 reach plank up by 1 -- tick 0$/m);
  assert.match(r.text, /^pass input:2 never plank end/m);
  // Without poly turned the same since 2026-12-16 (before: the written box).
  const plain = await command('test', { scene: plank('plank', 3, ['rot 45']) + PEGS, input: 'expect reach plank up by 1\nexpect never plank end\n' });
  assert.equal(plain.code, 0, plain.text);
  // Two circles whose boxes overlap but they do not, as before.
  const { world: c } = parseScene(ent('a', 0, 0, 2, 2, ['round']) + ent('b', 1.8, 1.8, 2, 2, ['round']));
  assert.equal(gap(c, 0, 1), 1);
});

// Rigid bodies against outlines, and outlines that are rigid bodies (world physics=rapier).
const RFLOOR = ent3('floor', [-10, 10, -10], [40, 1, 30], ['solid']);
const RVEE = ent3('vee', [12, 6, 0], [6, 4, 1], ['poly 0,0,3,3,6,0,6,4,0,4', 'solid']);

test('rigid + poly: a rigid ball rests in a V where the core\'s round ball does; a box in the notch of a rigid L', { skip }, () => {
  // As above: (14.5, 7.79289), the centre r sqrt 2 above the bottom of the notch. The backend rests its own way: a hundredth.
  const core = after(GRAVITY + RFLOOR + RVEE + ent3('ball', [13, 2, 0], [1, 1, 1], ['round', 'vel', 'body', 'bounce 0']), ['ball'], 300).ball;
  const rigid = after(RAPIER + RFLOOR + RVEE + ent3('ball', [13, 2, 0], [1, 1, 1], ['rigid ball']), ['ball'], 300).ball;
  for (const s of [core, rigid]) { near(s.x, 14.5, 'x', 0.01); near(s.y, 9 - 0.5 * Math.SQRT2 - 0.5, 'y', 0.01); }
  // Without the poly the V is its box: the ball stays on its top at y = 6, where it fell.
  const box = after(RAPIER + RFLOOR + RVEE.replace(/ {2}poly.*\n/, '') + ent3('ball', [13, 2, 0], [1, 1, 1], ['rigid ball']), ['ball'], 300).ball;
  near(box.x, 13, 'on the box: x', 0.01);
  near(box.y, 5, 'on the box: y', 0.01);
  // A heavy rigid L (its notch x 1 to 2, y 8 to 9) on the floor, a small box dropped into the notch: on the step at
  // y = 9, so pos 8.5; with no poly the L is its box, top at y = 8, so 7.5. The L itself stands on the floor (y 8 to 10).
  const ell = (more: string[]): Record<string, Seen> => after(RAPIER + RFLOOR + ent3('ell', [0, 8, 0], [2, 2, 1], [...more, 'rigid density=20']) + ent3('pea', [1.25, 6, 0.25], [0.5, 0.5, 0.5], ['rigid']), ['ell', 'pea'], 240);
  const notched = ell([ELL]), plain = ell([]);
  near(notched.pea.y, 8.5, 'in the notch', 0.01);
  assert.ok(notched.pea.x > 1 && notched.pea.x < 1.5, `in the notch: x ${notched.pea.x}`);
  near(notched.ell.y, 8, 'the L on the floor', 0.01);
  near(plain.pea.y, 7.5, 'on the box', 0.01);
});

test('rigid + poly: a mover lands on the slope of a rigid wedge, not on the top of its box', { skip }, () => {
  // The wedge 0,2,4,0,4,2 from (0, 8): its slope y = 10 - x / 2. The hero (x 0.2 to 0.7) meets it under its right
  // edge at y = 9.65, so pos 9.15, as on a solid wedge in the core. On a rigid body a mover stands a little above it
  // (0.0076 here, and the same on the top of a rigid box): within a hundredth.
  const wedge = (more: string[]): Seen => after(RAPIER + RFLOOR + ent3('wedge', [0, 8, 0], [4, 2, 1], [...more, 'rigid density=50']) + ent3('hero', [0.2, 3, 0], [0.5, 0.5, 1], ['vel', 'body']), ['hero'], 120).hero;
  const slope = wedge(['poly 0,2,4,0,4,2']);
  assert.ok(slope.y <= 9.15 && slope.y > 9.14 && slope.ride === 'wedge', `on the slope: ${slope.y} on '${slope.ride}'`);
  const top = wedge([]);
  assert.ok(top.y <= 7.5 && top.y > 7.49, `on the box: ${top.y}`);
  near(9.15 - slope.y, 7.5 - top.y, 'the same gap on both', 0.001);
  // A solid wedge in the core: exactly on the slope.
  assert.equal(after(GRAVITY + RFLOOR + ent3('wedge', [0, 8, 0], [4, 2, 1], ['poly 0,2,4,0,4,2', 'solid']) + ent3('hero', [0.2, 3, 0], [0.5, 0.5, 1], ['vel', 'body']), ['hero'], 120).hero.y, 9.15);
});

test('rigid + quat slab: a brick set down as the slab lies stays lying on it, and the core\'s crate rests on the same plane', { skip }, () => {
  // Turned 12 degrees about (1, 0, 1). A brick 1 by 1 by 1 with the same quat, its middle 0.25 + 0.5 = 0.75 off the
  // slab's mid-plane along n. The crate, as above, with its corner (x, z + 1) on the upper side.
  const deg = 12, slab = SLAB(['poly turned'], deg), k = Math.sin(rad(deg)) / Math.SQRT2, n = [-k, Math.cos(rad(deg)), k];
  const { world: w } = parseScene(RAPIER + FLOOR3 + slab + ent3('brick', [2.5, -0.5, 2.5], [1, 1, 1], ['rigid friction=2', q(deg, [1, 0, 1])]));
  for (let t = 0; t < 120; t++) step(w);
  const b = w.get(w.ids.get('brick')!, 'pos')!, bq = w.get(w.ids.get('brick')!, 'quat')!;
  const mid = [num(b.x) + 0.5 - 3, num(b.y) + 0.5 - 1.25, num(b.z) + 0.5 - 3];
  near(mid[0] * n[0] + mid[1] * n[1] + mid[2] * n[2], -0.75, 'brick: its middle off the mid-plane', 0.005);
  const want = q(deg, [1, 0, 1]).split(' ').slice(1).map(Number);
  ['x', 'y', 'z', 'w'].forEach((f, i) => near(num(bq[f]), want[i], `brick quat ${f}`, 0.002));
  freeLink(w);
  // The crate: slab top under (2.5, 3.5) = 1.25 - (0.25 + k) / cos 12 = 0.84411, so pos -0.15589; with the backend there
  // or not, the same.
  const crate = (world: string): Seen => after(world + FLOOR3 + slab + ent3('crate', [2.5, -3, 2.5], [1, 1, 1], ['vel', 'body']), ['crate'], 120).crate;
  const withBackend = crate(RAPIER), without = crate(G3);
  const top = slabTop(deg, 2.5, 3.5) - 1;
  assert.ok(withBackend.y <= top + UNIT && withBackend.y > top - 0.001, `crate y ${withBackend.y}, the plane ${top}`);
  assert.deepEqual([without.x, without.y, without.z], [withBackend.x, withBackend.y, withBackend.z]);
});

test('rigid + turning solid: a slab that spins with poly turned is turned in the backend and tips a ball off; without, it stays', { skip }, () => {
  // A slab 6 by 0.5 by 2 at y 5, spinning 20 degrees a second about z; a rigid ball on it at x 2.5. In two seconds the
  // slab is 40 degrees over: the ball rolls off and down to the floor (y 10, so pos 9).
  const turning = (more: string[]): Seen => after(RAPIER + RFLOOR + ent3('slab', [0, 5, 0], [6, 0.5, 2], ['solid', ...more]) + ent3('ball', [2.5, 3, 0.5], [1, 1, 1], ['rigid ball']), ['ball'], 120).ball;
  for (const spin of [['rot 0 spin=20', 'poly turned'], ['quat 0 0 0 1 sz=20', 'poly turned']]) {
    const s = turning(spin);
    assert.ok(s.y > 8.9 && s.x > 6, `${spin[0]}: the ball at ${s.x}, ${s.y}`);
  }
  // Without poly turned a solid that keeps turning stays at its first angle for rigid bodies: the ball stays on top.
  for (const spin of [['rot 0 spin=20'], ['quat 0 0 0 1 sz=20']]) {
    const s = turning(spin);
    near(s.x, 2.5, `${spin[0]} alone: x`, 0.01);
    near(s.y, 4, `${spin[0]} alone: y`, 0.01);
  }
});

test('rigid + poly turned: a trigger sees a tumbled rigid stick where it stands, not where its box is written', { skip }, () => {
  // A stick 4 by 0.5 by 0.5 turned upright (90 about z): from x 1.75 to 2.25 and y 5.25 to 9.25. The tall gate is
  // in that, the flat one in the box as written (x 0 to 4, y 7 to 7.5).
  const stick = (more: string[]): string => RAPIER + RFLOOR + ent3('stick', [0, 7, 0], [4, 0.5, 0.5], ['rigid', q(90, [0, 0, 1]), ...more])
    + ent3('gate', [1.75, 6, 0], [0.5, 0.5, 0.5], ['trigger stick tall']) + ent3('low', [0, 7, 0], [0.5, 0.5, 0.5], ['trigger stick flat']);
  const events = (text: string): string[] => {
    const { world: w } = parseScene(text);
    step(w);
    const e = w.events.map((x) => `${x.name}>${x.b}`);
    freeLink(w);
    return e;
  };
  assert.deepEqual(events(stick(['poly turned'])), ['tall>stick']);
  assert.deepEqual(events(stick([])), ['flat>stick']);
});

// The new kinds of scene, for the hashes. The 2D ones and the 3D ones in the core, then those with the backend.
const CORE: [string, string, number][] = [
  ['cup', GRAVITY + FLOOR + ent('cup', 2, 6, 6, 4, [CUP, 'solid']) + IN_CUP + ent('zone', 3, 8.5, 4, 1, ['trigger cup hit']), 200],
  ['vee', GRAVITY + FLOOR + VEE + BALL, 200],
  ['ell', ent('hero', -2, 1, 1, 1, ['vel 3 0']) + ent('ell', 0, 0, 2, 2, [ELL, 'solid', 'push']) + ent('peg', 6, 0, 1, 1, ['solid']) + ent('b', 10, 3, 2, 2, [JAY, 'vel -3 0']) + ent('a', 0, 3, 2, 2, [ELL, 'solid']), 200],
  ['slab', G3 + ent3('crate', [4, -3, 1], [1, 1, 1], ['vel', 'body']) + ent3('hero', [-3, 2, 2.5], [1, 1, 1], ['vel 2 0 0', 'body step=0.25']) + FLOOR3 + SLAB(['poly turned']), 200],
  ['spin', G3 + ent3('crate', [2.5, -1, 2.5], [1, 1, 1], ['vel', 'body']) + FLOOR3 + ent3('slab', [0, 1, 0], [6, 0.5, 6], ['solid', 'quat 0 0 0 1 sx=10', 'poly turned']), 150],
  ['wall', turnedScenes(false).slide.text, 200],
  ['trigger', plank('zone', 3, ['trigger #t hit', q(45, [0, 0, 1]), 'poly turned', 'vel 0 1']) + PEGS, 60],
];
const RIGID: [string, string, number][] = [
  ['vee', RAPIER + RFLOOR + RVEE + ent3('ball', [13, 2, 0], [1, 1, 1], ['rigid ball']), 200],
  ['ell', RAPIER + RFLOOR + ent3('ell', [0, 8, 0], [2, 2, 1], [ELL, 'rigid density=20']) + ent3('pea', [1.25, 6, 0.25], [0.5, 0.5, 0.5], ['rigid']) + ent3('hero', [0.2, 3, 0], [0.5, 0.5, 1], ['vel', 'body']), 200],
  ['slab', RAPIER + FLOOR3 + SLAB(['poly turned'], 12) + ent3('brick', [2.5, -0.5, 2.5], [1, 1, 1], ['rigid friction=2', q(12, [1, 0, 1])]) + ent3('crate', [4, -3, 1], [1, 1, 1], ['vel', 'body']), 120],
  ['spin', RAPIER + RFLOOR + ent3('slab', [0, 5, 0], [6, 0.5, 2], ['solid', 'quat 0 0 0 1 sz=20', 'poly turned']) + ent3('ball', [2.5, 3, 0.5], [1, 1, 1], ['rigid ball']), 120],
  ['stick', RAPIER + RFLOOR + ent3('stick', [0, 7, 0], [4, 0.5, 0.5], ['rigid', q(80, [0, 0, 1]), 'poly turned']) + ent3('gate', [1.75, 6, 0], [0.5, 0.5, 0.5], ['trigger stick tall']), 120],
];
// The hashes these give on main's engine, pinned so that every OS must agree (CI runs this on three). After a change to
// the engine that moves them on purpose, read the new ones off the failure.
const PINNED_CORE = 'cup=3e600629 vee=890135dc ell=5c8825a9 slab=aba498a2 spin=32df43ee wall=70ae372d trigger=1b1339e5';
const PINNED_RIGID = 'vee=786f041c ell=38e37c2a slab=14a91bb1 spin=339a3783 stick=225d4399';

/** Each scene run on its own, then all of them stepped in turn a tick at a time: the same hashes. */
const sameEveryWay = (scenes: [string, string, number][]): string[] => {
  const alone = scenes.map(([, text, ticks]) => hashOf(text, ticks));
  // Again, the other way round: what one scene leaves behind in the engine does not reach the next.
  assert.deepEqual([...scenes].reverse().map(([, text, ticks]) => hashOf(text, ticks)).reverse(), alone);
  const worlds = scenes.map(([, text]) => parseScene(text).world), most = Math.max(...scenes.map((s) => s[2]));
  for (let t = 0; t < most; t++) worlds.forEach((w, i) => { if (t < scenes[i][2]) step(w); });
  assert.deepEqual(worlds.map((w) => hash(w)), alone, 'stepped in turn');
  for (const w of worlds) if (w.link) freeLink(w);
  return alone;
};

test('determinism: every new kind of scene gives the same hash alone, after the others, and stepped in turn with them', () => {
  const hashes = sameEveryWay(CORE);
  assert.equal(new Set(hashes).size, hashes.length);
  assert.equal(CORE.map(([n], i) => `${n}=${hashes[i]}`).join(' '), PINNED_CORE);
});

test('determinism: the same with rigid bodies and the backend', { skip }, () => {
  const hashes = sameEveryWay(RIGID);
  assert.equal(RIGID.map(([n], i) => `${n}=${hashes[i]}`).join(' '), PINNED_RIGID);
});
