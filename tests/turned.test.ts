// `poly turned` since 2026-12-03: what stands turned by `quat` is met as turned as well as what
// `rot` turns; a trigger that stands turned reaches out of its box; a moving solid that is not a
// plain box pushes what is ahead of it; and a solid that spins carries what stands on it round.
// The numbers are worked by hand in the comments (or by a float check written here, apart from
// the engine's whole-number sums); stops are rounded towards the mover, so those are checked
// from the right side.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fmtFx } from '../src/fx.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const ent3 = (name: string, p: number[], b: number[], more: string[] = []): string =>
  [`entity ${name}`, `  pos ${p.join(' ')}`, `  box ${b.join(' ')}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const G2 = 'world gravity=0,30\n', G3 = 'world gravity=0,30,0\n';
const num = (v: unknown): number => Number(fmtFx(v as number));
const near = (got: number, want: number, what: string, within = 0.00002): void => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, expected ${want}`);
const rad = (deg: number): number => (deg * Math.PI) / 180;

interface Seen { tick: number; x: number; y: number; z: number; grounded: number; ride: string; events: string[] }
const seenOf = (w: World, name: string, tick: number): Seen => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, b = w.get(id, 'body');
  return { tick, x: num(p.x), y: num(p.y), z: num(p.z), grounded: (b?.grounded as number) ?? 0, ride: (b?.ride as string) ?? '', events: w.events.filter((e) => e.tick === w.tick).map((e) => e.name) };
};
/** Run a scene tick by tick and say where each of `names` was after each tick (0 is the scene as written). */
function watch(text: string, names: string[], ticks: number, input = '', also?: (w: World, tick: number) => void): Record<string, Seen[]> {
  const { world: w } = parseScene(text);
  const script = input ? parseInput(input) : undefined;
  const out: Record<string, Seen[]> = Object.fromEntries(names.map((n) => [n, [seenOf(w, n, 0)]]));
  for (let t = 1; t <= ticks; t++) { step(w, script); for (const n of names) out[n].push(seenOf(w, n, t)); also?.(w, t); }
  return out;
}
/** The quaternion of a turn of `deg` degrees about the axis (x, y, z) of length 1, as `quat` takes it. */
const quatOf = (deg: number, x: number, y: number, z: number): number[] => [x, y, z].map((v) => v * Math.sin(rad(deg) / 2)).concat(Math.cos(rad(deg) / 2));

// A slab 3 wide, 0.4 thick and 6 long, its middle at (2.5, -0.8, 6), turned 20 degrees about x: its far end is up.
const RAMP = (turn: string): string => G3 + ent3('hero', [2, -1, 0.5], [0.8, 1, 0.8], ['vel', 'body step=0.3', 'ctrl 3 0 xz']) + ent3('floor', [0, 0, 0], [10, 1, 12], ['solid'])
  + ent3('ramp', [1, -1, 3], [3, 0.4, 6], ['solid', turn, 'poly turned']);

test('quat: a ramp turned by quat is walked as the same ramp turned by rot, its feet on its upper side', () => {
  const q = quatOf(20, 1, 0, 0);
  const byRot = watch(RAMP('rot 20 axis=x'), ['hero'], 240, '0 down down\n').hero, byQuat = watch(RAMP(`quat ${q.map((v) => v.toFixed(6)).join(' ')}`), ['hero'], 240, '0 down down\n').hero;
  // Its upper side at z: -0.8 - 0.2 cos 20 - t sin 20, t = (z - 6 + 0.2 sin 20) / cos 20. The hero's far edge is the higher one.
  const top = (z: number): number => -0.8 - 0.2 * Math.cos(rad(20)) - ((z - 6 + 0.2 * Math.sin(rad(20))) / Math.cos(rad(20))) * Math.sin(rad(20));
  const on = byQuat.filter((x) => x.ride === 'ramp');
  assert.ok(on.length > 100, `on the ramp for ${on.length} ticks`);
  for (const x of on.filter((y) => y.z + 0.8 < 8.8)) {
    near(x.y + 1, top(x.z + 0.8), `tick ${x.tick} at z=${x.z}: feet on the ramp`, 0.001);
    assert.equal(x.grounded, 1);
  }
  assert.ok(Math.min(...on.map((x) => x.y)) < -3, 'it climbed two units');
  // The two turns are the same ramp: the walks differ by what a quaternion of six places rounds off.
  for (let t = 0; t <= 240; t++) {
    near(byQuat[t].y, byRot[t].y, `tick ${t}: y by quat and by rot`, 0.0002);
    assert.deepEqual([byQuat[t].z, byQuat[t].ride], [byRot[t].z, byRot[t].ride], `tick ${t}`);
  }
  // Without poly turned the slab is its box, 0.4 high: a step of 0.3 does not get over it.
  assert.equal(watch(RAMP(`quat ${q.join(' ')}`).replace('  poly turned\n', ''), ['hero'], 240, '0 down down\n').hero[240].z, 2.2);
});

test('quat: a plank turned about two axes at once is walked over and never entered', () => {
  // Turned 15 degrees about z after 20 about x. Whether the hero's box is in the plank is worked here in floats,
  // by the shadows of the two boxes on the fifteen lines that can part them (three axes, three sides, nine crosses).
  const mul = (a: number[], b: number[]): number[] => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  const q = mul(quatOf(15, 0, 0, 1), quatOf(20, 1, 0, 0));
  const turn = (v: number[]): number[] => mul(mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
  const scene = G3 + ent3('hero', [2, -3, 1], [0.8, 1, 0.8], ['vel', 'body step=0.3', 'ctrl 3 0 xz']) + ent3('floor', [-5, 0, -5], [20, 1, 22], ['solid'])
    + ent3('plank', [0, -1.5, 2], [5, 0.4, 6], ['solid', `quat ${q.map((v) => v.toFixed(6)).join(' ')}`, 'poly turned']);
  const C = [2.5, -1.3, 5], H = [2.5, 0.2, 3], U = [turn([1, 0, 0]), turn([0, 1, 0]), turn([0, 0, 1])], E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const lines = [...E, ...U, ...E.flatMap((e) => U.map((u) => [e[1] * u[2] - e[2] * u[1], e[2] * u[0] - e[0] * u[2], e[0] * u[1] - e[1] * u[0]]))];
  /** How far in: the least overlap of the shadows (below 0, apart by that much). */
  const inside = (x: number, y: number, z: number): number => {
    const c = [x + 0.4 - C[0], y + 0.5 - C[1], z + 0.4 - C[2]], h = [0.4, 0.5, 0.4];
    let least = Infinity;
    for (const l of lines) {
      const len = Math.hypot(...l);
      if (len < 1e-6) continue;
      const r = h.reduce((s, v, i) => s + v * Math.abs(l[i]), 0) + U.reduce((s, u, j) => s + H[j] * Math.abs(u[0] * l[0] + u[1] * l[1] + u[2] * l[2]), 0);
      least = Math.min(least, (r - Math.abs(c[0] * l[0] + c[1] * l[1] + c[2] * l[2])) / len);
    }
    return least;
  };
  // Onto it from its side, across it, up along it, back down and off it again.
  const input = ['0 down down', '150 down up', '150 right down', '210 right up', '210 up down', '210 left down', '370 left up', '430 left down', '430 down down', '430 up up', '630 left up', '630 down up', ''].join('\n');
  const s = watch(scene, ['hero'], 660, input).hero;
  let worst = -Infinity, close = Infinity;
  for (const x of s) {
    const d = inside(x.x, x.y, x.z);
    worst = Math.max(worst, d);
    if (x.ride === 'plank') close = Math.min(close, -d);
  }
  assert.ok(worst < 0.00005, `the hero was in the plank by ${worst}`);
  const rode = s.filter((x) => x.ride === 'plank');
  assert.ok(rode.length > 100 && rode.every((x) => x.grounded === 1), `on the plank for ${rode.length} ticks`);
  assert.ok(close < 0.001, `standing on it, not over it: ${close}`);
});

// Seen from above, no gravity. The hero (y 2.3 to 2.8) goes right at 3 and never touches a box below y 2.8.
const HERO = ent('hero', 0, 2.3, 0.5, 0.5, ['vel 3 0']);

test('poly turned on a trigger: met as rot or quat turns it, where its box is not, and as it spins', () => {
  // A blade 6 by 0.4 about (7, 4.2), turned 45 degrees: its lower left side is the line y - x = -2.8 + 0.2 √2,
  // which the hero's upper right corner (x + 0.5, 2.3) crosses at x = 4.3172, at 3 a second at tick 87.
  const blade = (more: string[]): string => ent('blade', 4, 4, 6, 0.4, ['trigger hero cut', ...more]);
  const first = (scene: string, event: string): number | undefined => watch(scene, ['hero'], 200).hero.find((x) => x.events.includes(event))?.tick;
  assert.equal(first(HERO + blade(['rot 45', 'poly turned']), 'cut'), 87);
  // As its box (y 4 to 4.4) it is never touched: without poly turned, or without rot.
  for (const more of [['rot 45'], ['poly turned'], []]) assert.equal(first(HERO + blade(more), 'cut'), undefined, more.join());
  // The same blade lying in x and z, turned 45 degrees about y by quat: its near side is x + z = 11.2 - 0.2 √2,
  // which the hero's far right corner (x + 0.5, z 2.8) reaches at x = 7.6172: tick 153.
  const q = quatOf(45, 0, 1, 0).map((v) => v.toFixed(6)).join(' ');
  const flat = (more: string[]): string => ent3('hero', [0, -0.5, 2.3], [0.5, 0.5, 0.5], ['vel 3 0 0']) + ent3('blade', [4, -0.5, 4], [6, 0.4, 0.4], ['trigger hero cut', ...more]);
  assert.equal(first(flat([`quat ${q}`, 'poly turned']), 'cut'), 153);
  assert.equal(first(flat([`quat ${q}`]), 'cut'), undefined);
  // A fan 4 by 0.2 about (14, 2.1) spinning at 90 a second: it reaches the hero as it sweeps by, each time anew.
  // Its box (y 2 to 2.2) never does. When, is worked here in floats from its angle and the hero's place.
  const meets = (x: number, a: number): boolean => {
    const u = [Math.cos(rad(a)), Math.sin(rad(a))], v = [-u[1], u[0]], b = [x + 0.25 - 14, 2.55 - 2.1];
    return [[1, 0], [0, 1], u, v].every(([lx, ly]) => Math.abs(b[0] * lx + b[1] * ly) < 0.25 * Math.abs(lx) + 0.25 * Math.abs(ly) + 2 * Math.abs(u[0] * lx + u[1] * ly) + 0.1 * Math.abs(v[0] * lx + v[1] * ly));
  };
  const fan = (more: string[]): string => HERO + ent('fan', 12, 2, 4, 0.2, ['rot 0 spin=90', 'trigger hero blown', ...more]);
  const touched: number[] = [];
  let was = false;
  const s = watch(fan(['poly turned']), ['hero'], 300, '', (w, t) => {
    const now = meets(num(w.get(w.ids.get('hero')!, 'pos')!.x), num(w.get(w.ids.get('fan')!, 'rot')!.angle));
    if (now && !was) touched.push(t);
    was = now;
  }).hero;
  assert.deepEqual(touched, [231, 272]);
  assert.deepEqual(s.filter((x) => x.events.includes('blown')).map((x) => x.tick), touched);
  assert.equal(watch(fan([]), ['hero'], 300).hero.find((x) => x.events.includes('blown')), undefined);
});

test('moving solid: a bar turned 45 degrees about y, by quat or by rot, pushes what is ahead of it by its turned outline', () => {
  // The bar's footprint is 4 by 0.5 turned about its middle (x + 2, z 0.25). The rock (z 0 to 0.6) meets its long
  // side, (dx + dz) / √2 = 0.25: furthest ahead at z 0, dz = -0.25, where dx = 0.25 √2 + 0.25. So rock.x = bar.x + 2.6036.
  const lane = (n: string, z: number, turn: string): string => ent3(`${n}bar`, [0, 0, z], [4, 1, 0.5], ['solid', turn, 'poly turned', 'vel 2 0 0']) + ent3(`${n}rock`, [6, 0, z], [0.6, 0.6, 0.6], ['vel']);
  const q = quatOf(45, 0, 1, 0).map((v) => v.toFixed(6)).join(' ');
  const s = watch(lane('q', 0, `quat ${q}`) + lane('r', 10, 'rot 45 axis=y'), ['qbar', 'qrock', 'rbar', 'rrock'], 240);
  const ahead = 2 + 0.25 * Math.SQRT2 + 0.25;
  for (const n of ['q', 'r']) {
    for (let t = 0; t <= 240; t++) {
      const bx = s[`${n}bar`][t].x, r = s[`${n}rock`][t];
      const want = Math.max(6, bx + ahead);
      assert.ok(r.x >= want - 0.00002 && r.x - want < 0.0002, `${n} tick ${t}: rock at ${r.x}, bar at ${bx}, exactly ${want}`);
      assert.deepEqual([r.y, r.z], [0, n === 'q' ? 0 : 10]);
    }
  }
  // Without poly turned the bar is its box, 4 long: then it pushes the rock at bar.x + 4, as boxes always did.
  const box = watch(lane('q', 0, `quat ${q}`).replace('  poly turned\n', ''), ['qbar', 'qrock'], 240);
  near(box.qrock[240].x - box.qbar[240].x, 4, 'as a box', 0.00001);
});

// A table 8 by 0.5 by 8 about (4, 0.25, 4), spinning about y at 45 a second; the hero's middle starts 2 to its right.
const TABLE = (spin: string): string => G3 + ent3('table', [0, 0, 0], [8, 0.5, 8], ['solid', spin, 'poly turned']) + ent3('hero', [5.6, -1, 3.6], [0.8, 1, 0.8], ['vel', 'body']);

test('spinning platform: a turntable carries its rider round, by rot or by quat, and the rider is back after a turn', () => {
  for (const spin of ['rot 0 spin=45 axis=y', 'quat 0 0 0 1 sy=45']) {
    const s = watch(TABLE(spin), ['hero'], 480).hero;
    // Movers meet the table as it stood when the tick began, so the rider is a tick behind it: after tick t it has
    // gone (t - 1) * 0.75 degrees round. Turned the way the table turns about y, (2, 0) from the middle goes to (2 cos a, -2 sin a).
    let worst = 0;
    for (const x of s.slice(1)) {
      const a = rad((x.tick - 1) * 0.75);
      worst = Math.max(worst, Math.hypot(x.x + 0.4 - (4 + 2 * Math.cos(a)), x.z + 0.4 - (4 - 2 * Math.sin(a))));
      // (A stop against what quat turns keeps a unit of 1/65536 clear.)
      assert.deepEqual([x.grounded, x.ride], [1, 'table'], `${spin}, tick ${x.tick}`);
      near(x.y, -1, `${spin}, tick ${x.tick}: on the table`);
    }
    assert.ok(worst < 0.001, `${spin}: off its circle by ${worst}`);
    // Half a turn puts it on the far side; a whole turn back where it began (less the tick it is behind).
    near(s[241].x, 1.6, `${spin}: half a turn`, 0.001);
    near(s[481 - 1].x + 0.4, 4 + 2 * Math.cos(rad(479 * 0.75)), `${spin}: a whole turn`, 0.001);
  }
});

test('spinning platform: a seesaw that turns keeps both its riders on its upper side and carries them round, one going down and one up', () => {
  // A plank 10 by 0.4 about (5, 5.2), turning at 6 degrees a second, its right end going down. Each rider rests by its
  // left corner, the higher one: the upper side under it at angle a is 5.2 + t sin a - 0.2 cos a, t = (x - 5 - 0.2 sin a) / cos a.
  const top = (x: number, a: number): number => 5.2 + ((x - 5 - 0.2 * Math.sin(a)) / Math.cos(a)) * Math.sin(a) - 0.2 * Math.cos(a);
  const rider = (n: string, x: number): string => ent(n, x, 3.9, 0.8, 1, ['vel', 'body step=0.3']);
  const angles: number[] = [0];
  const s = watch(G2 + ent('plank', 0, 5, 10, 0.4, ['solid', 'rot 0 spin=6', 'poly turned']) + rider('right', 7.6) + rider('left', 1.6), ['right', 'left'], 400, '',
    (w) => angles.push(num(w.get(w.ids.get('plank')!, 'rot')!.angle)));
  for (const n of ['right', 'left']) {
    const on = s[n].filter((x) => x.ride === 'plank');
    assert.ok(on.length > 390, `${n} on the plank for ${on.length} ticks`);
    // Met as the plank stood when the tick began.
    for (const x of on) {
      const gap = top(x.x, rad(angles[x.tick - 1])) - (x.y + 1);
      assert.ok(gap > -0.00002 && gap < 0.0001, `${n}, tick ${x.tick}: ${gap} over the plank`);
    }
  }
  // At 40 degrees the right rider is about 4 sin 40 = 2.6 lower than at the start, the left one as much higher, less
  // what the plank's turn has moved them in along it.
  assert.ok(s.right[400].y - s.right[0].y > 1.5 && s.left[0].y - s.left[400].y > 1.5, `right ${s.right[400].y}, left ${s.left[400].y}`);
  // And they go round with it: each stands 3 from the middle, so the turn brings them 3 (1 - cos a) nearer to it across,
  // the left one to the right and the right one to the left. (Both feet are as high over the plank's middle line,
  // so what that height adds to each, h sin a, is the same both ways and drops out of the gap between them.)
  const a = rad(angles[399]);
  near((s.right[0].x - s.left[0].x) - (s.right[400].x - s.left[400].x), 6 * (1 - Math.cos(a)), 'nearer to each other', 0.01);
});

test('poly turned: scenes turned by quat, a turned trigger and a turntable give the same state, pinned so that every OS must agree', () => {
  const run = (text: string, ticks: number, input = ''): string => {
    const { world: w } = parseScene(text);
    const script = input ? parseInput(input) : undefined;
    for (let t = 0; t < ticks; t++) step(w, script);
    return hash(w);
  };
  const q = quatOf(20, 1, 0, 0).map((v) => v.toFixed(6)).join(' ');
  assert.deepEqual([
    run(RAMP(`quat ${q}`), 240, '0 down down\n'),
    run(HERO + ent('blade', 4, 4, 6, 0.4, ['trigger hero cut', 'rot 45', 'poly turned']) + ent('fan', 12, 2, 4, 0.2, ['rot 0 spin=90', 'trigger hero blown', 'poly turned']), 300),
    run(TABLE('quat 0 0 0 1 sy=45') + ent3('bar', [-6, -1, 2], [4, 1, 0.5], ['solid', `quat ${quatOf(30, 0, 1, 0).join(' ')}`, 'poly turned', 'vel 1 0 0']), 480),
  ], ['44638bb6', '4e9b11e8', 'd0368021']);
});
