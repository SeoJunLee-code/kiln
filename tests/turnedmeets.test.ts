// 2026-12-03, pinned from the checks the stopped sim agent wrote (in bench/wip-2026-12-03/sim until it was removed):
// a mover that stands turned by `rot` meets a ball, a polygon and another turned solid by its own
// corners, not by the box that holds it; and a solid that spins fast enough to step over a thing in
// one tick goes through that turn in parts, so it never passes through what it sweeps.
// Each scene's numbers were worked by hand (the comments); the fixed-point ends are what the engine
// gives. V and VI were met as boxes until 2026-12-04 (the test after this one).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';

const H = 'world hz=60\n', G = 'world hz=60 gravity=0,30\n';
const ent = (name: string, lines: string[]): string => [`entity ${name}`, ...lines.map((l) => `  ${l}`), ''].join('\n');
// A square 1 x 1 turned 45 (a diamond; the box that holds it is 1.4142 wide) going right at 3 a second, its middle at y=2.5.
const DIE = ent('die', ['pos 1 2', 'box 1 1', 'vel 3 0', 'rot 45', 'poly turned']);
const WEDGE = ent('wedge', ['pos 5 1', 'box 3 3', 'solid', 'poly 3,0,3,3,0,3']);
const BALL = ent('ball', ['pos 5 0.3', 'box 2 2', 'solid', 'round']);

/** Where each of `names` is (fixed-point x, y, z) after 240 ticks. */
function ends(text: string, names: string[]): number[][] {
  const w = parseScene(text).world;
  for (let i = 0; i < 240; i++) step(w);
  return names.map((n) => { const p = w.get(w.ids.get(n)!, 'pos')!; return [p.x as number, p.y as number, (p.z as number) ?? 0]; });
}

test('a mover that stands turned meets balls, polygons and turned solids by its corners', () => {
  // I. A ball of radius 1 centred 1.2 above the diamond's middle: its upper right side meets it at x=4.5787 (as its box: 3.9228).
  assert.deepEqual(ends(H + BALL + DIE, ['die']), [[300067, 131072, 0]]);
  // II. A wedge whose slant runs along the diamond's lower right side: side on side, x=5.2929 (as its box: 4.5858).
  assert.deepEqual(ends(H + WEDGE + DIE, ['die']), [[346875, 131072, 0]]);
  // III. A solid 2 x 2 turned 45 with its middle at (6, 2.9): side on side, x=3.7787 (as its box: 3.3787).
  assert.deepEqual(ends(H + ent('block', ['pos 5 1.9', 'box 2 2', 'solid', 'rot 45', 'poly turned']) + DIE, ['die']), [[247639, 131072, 0]]);
  // IV. III in a floor plan, both turned about y: the same.
  assert.deepEqual(ends(H + ent('block', ['pos 5 0 1.9', 'box 2 1 2', 'solid', 'rot 45 axis=y', 'poly turned'])
    + ent('die', ['pos 1 0 2', 'box 1 1 1', 'vel 3 0 0', 'rot 45 axis=y', 'poly turned']), ['die']), [[247639, 0, 131072]]);
  // V. III with the solid turned by a quat: in 3D now (below), 3 units from III. VI. The diamond turned about y against a ball: here its shadow on x and y is its box, so the same.
  assert.deepEqual(ends(H + ent('block', ['pos 5 1.9', 'box 2 2', 'solid', 'quat 0 0 0.3826834 0.9238795', 'poly turned']) + DIE, ['die']), [[247636, 131072, 0]]);
  assert.deepEqual(ends(H + ent('ball', ['pos 5 0.3 0', 'box 2 2 2', 'solid', 'round']) + ent('die', ['pos 1 2 0.5', 'box 1 1 1', 'vel 3 0 0', 'rot 45 axis=y', 'poly turned']), ['die']), [[267304, 131072, 32768]]);
  // VII. A crate that stands turned, shoved by a walker into the wedge of II, ends as the diamond of II does.
  assert.deepEqual(ends(H + WEDGE + ent('crate', ['pos 2.5 2', 'box 1 1', 'solid', 'push', 'rot 45', 'poly turned']) + ent('walker', ['pos 0.5 2.25', 'box 0.5 0.5', 'vel 3 0']), ['crate', 'walker']),
    [[346875, 131072, 0], [300534, 147456, 0]]);
  // VIII. The diamond falls onto a ball 0.3 to the right of its middle: its lowest corner rests beside the top, y=3.8390 (as its box: 3.7929).
  assert.deepEqual(ends(G + ent('ball', ['pos 1 5', 'box 2 2', 'solid', 'round']) + ent('die', ['pos 1.2 1', 'box 1 1', 'vel', 'body', 'rot 45', 'poly turned']), ['die']), [[78643, 251589, 0]]);
  // XI. Not a turned one: a triangle going down with its slant along the wedge's stops where they touch, y=11.5 (it used to go on through, to 17).
  assert.deepEqual(ends(H + ent('wedge', ['pos 10 10', 'box 3 3', 'solid', 'poly 3,0,3,3,0,3']) + ent('die', ['pos 7.5 5', 'box 4 4', 'vel 0 3', 'poly 0,0,4,0,0,4']), ['die']), [[491520, 753664, 0]]);
});

// 2026-12-04: a mover turned by `quat`, or by `rot` about another axis than what it meets, meets
// balls, polygons and turned solids as solids in 3D (round.ts `stop3`), no longer as the box that
// holds it. Each case is one where that box and the turned mover differ; the numbers are worked by
// hand, the engine's a unit or two short of them (its stops keep a unit clear).
test('a mover turned any way meets balls, polygons and turned solids as it stands, in 3D', () => {
  const WEDGE3 = ent('wedge', ['pos 5 1 0', 'box 3 3 1', 'solid', 'poly 3,0,3,3,0,3']);
  const BALL3 = ent('ball', ['pos 5 0.3 0', 'box 2 2 2', 'solid', 'round']);
  const QX = 'quat 0.3826834 0 0 0.9238795', QZ = 'quat 0 0 0.3826834 0.9238795';
  // IX. The die turned 45 about y, its middle at z=1.5: only its tip, 0.2071 either side of its middle
  // along x, is beside the wedge (z up to 1). That meets the slant x + y = 9 at y=3: x=5.2929 (as its box: 4.7929).
  assert.deepEqual(ends(H + WEDGE3 + ent('die', ['pos 1 2 1', 'box 1 1 1', 'vel 3 0 0', 'rot 45 axis=y', 'poly turned']), ['die']), [[346874, 131072, 65536]]);
  // X. The same tip beside the ball (z up to 2, middle 2.5): its corner (x+0.2071, 2) on the circle, x=4.5788 (as its box: 4.0787).
  assert.deepEqual(ends(H + BALL3 + ent('die', ['pos 1 2 2', 'box 1 1 1', 'vel 3 0 0', 'rot 45 axis=y', 'poly turned']), ['die']), [[300072, 131072, 131072]]);
  // XII. Turned 45 about x by a quat: beside the ball only from y=2.2929 to 2.7071; its corner (x+1, 2.2929) on the circle, x=4.8811 (as its box: 4.1299).
  assert.deepEqual(ends(H + BALL3 + ent('die', ['pos 1 2 2', 'box 1 1 1', 'vel 3 0 0', QX, 'poly turned']), ['die']), [[319878, 131072, 131072]]);
  // XIII. XII's die going along z into the end of the ball, its middle 1.2 off the circle's: the slanted
  // side reaches the end where y=2.3, z=-1.0071 (as its box: -1.2071). Along its own axis a circle is met as the
  // polygon of 32 sides around it, whose corner at the top stands out 0.0048: -1.0120.
  assert.deepEqual(ends(H + BALL3 + ent('die', ['pos 5.5 2 -4', 'box 1 1 1', 'vel 0 0 3', QX, 'poly turned']), ['die']), [[360448, 131072, -66321]]);
  // XIV-XVI. I, II and III with the die turned about z by a quat instead of a rot: where those stop (300067, 346875, 247639).
  assert.deepEqual(ends(H + BALL + ent('die', ['pos 1 2', 'box 1 1', 'vel 3 0', QZ, 'poly turned']), ['die']), [[300067, 131072, 0]]);
  assert.deepEqual(ends(H + WEDGE + ent('die', ['pos 1 2', 'box 1 1', 'vel 3 0', QZ, 'poly turned']), ['die']), [[346873, 131072, 0]]);
  assert.deepEqual(ends(H + ent('block', ['pos 5 1.9', 'box 2 2', 'solid', 'rot 45', 'poly turned']) + ent('die', ['pos 1 2', 'box 1 1', 'vel 3 0', QZ, 'poly turned']), ['die']), [[247637, 131072, 0]]);
});

// A bar 4 by 0.4 about (4, 4) spinning where it stands, and a puck 0.5 by 0.5 in its way.
type Turn = 'rot' | 'roty' | 'quat';
const BAR = (t: Turn, spin: number, puck: [number, number]): string => t === 'roty'
  ? H + ent('bar', ['pos 2 0 3.8', 'box 4 1 0.4', 'solid', `rot 0 spin=${spin} axis=y`, 'poly turned']) + ent('puck', [`pos ${puck[0]} 0.25 ${puck[1]}`, 'box 0.5 0.5 0.5', 'vel 0 0 0'])
  : H + ent('bar', ['pos 2 3.8', 'box 4 0.4', 'solid', t === 'rot' ? `rot 0 spin=${spin}` : `quat 0 0 0 1 sz=${spin}`, 'poly turned']) + ent('puck', [`pos ${puck[0]} ${puck[1]}`, 'box 0.5 0.5', 'vel 0 0']);

/**
 * Worked in floats apart from the engine, at the end of every tick against the bar as it stood when
 * the tick began: how often the bar's middle line went across the puck's middle within its reach
 * (it went through the puck), and how many ticks ended with the puck more than 0.02 inside it.
 */
function sweep(t: Turn, spin: number, at: [number, number]): { crossed: number; inside: number; hash: string } {
  const w = parseScene(BAR(t, spin, at)).world, bar = w.ids.get('bar')!, p = w.get(w.ids.get('puck')!, 'pos')!;
  const rot = w.get(bar, 'rot'), q = w.get(bar, 'quat');
  const U = t === 'roty' ? 'z' : 'x', V = t === 'roty' ? 'x' : 'y';
  const angle = (): number => rot ? ((rot.angle as number) / 65536) * Math.PI / 180 : 2 * Math.atan2(q!.z as number, q!.w as number);
  let crossed = 0, inside = 0, side0 = NaN;
  for (let i = 0; i < 240; i++) {
    const a = angle();
    step(w);
    const c = Math.cos(a), s = Math.sin(a), cu = (p[U] as number) / 65536 + 0.25 - 4, cv = (p[V] as number) / 65536 + 0.25 - 4;
    const along = t === 'roty' ? cv * c - cu * s : cu * c + cv * s, side = t === 'roty' ? cu * c + cv * s : cv * c - cu * s;
    if (Math.hypot(cu, cv) < 2 && side0 === side0 && Math.sign(side) !== Math.sign(side0) && Math.abs(side) + Math.abs(side0) < 2) crossed++;
    side0 = side;
    const e = 0.25 * (Math.abs(c) + Math.abs(s));
    const deep = Math.min(2 + e - Math.abs(along), 0.2 + e - Math.abs(side), 0.25 + (2 * Math.abs(c) + 0.2 * Math.abs(s)) - Math.abs(t === 'roty' ? cv : cu), 0.25 + (2 * Math.abs(s) + 0.2 * Math.abs(c)) - Math.abs(t === 'roty' ? cu : cv));
    if (deep > 0.02) inside++;
  }
  return { crossed, inside, hash: hash(w) };
}

test('a solid that spins fast goes through its turn in parts and never passes through what it sweeps', () => {
  // Before the turn was gone through in parts the puck was passed through 4, 79 and 60 times at 30, 60 and -45 a tick.
  const hashes: Record<string, string> = {};
  for (const t of ['rot', 'roty', 'quat'] as const) for (const spin of [90, 360, 900, 1800, 3600, -2700]) {
    const r = sweep(t, spin, [5, 2.6]);
    assert.deepEqual([r.crossed, r.inside], [0, 0], `${t} spin=${spin}`);
    hashes[`${t} ${spin}`] = r.hash;
  }
  for (const spin of [90, 1800, 3600]) assert.deepEqual([sweep('rot', spin, [4.2, 3]).crossed, sweep('rot', spin, [4.2, 3]).inside], [0, 0], `nearer the middle, spin=${spin}`);
  // A slow turn is one part, as before (9389a6f8 is pinned in turned.test.ts too); the rest so that every OS must agree.
  assert.deepEqual([hashes['rot 90'], hashes['rot 1800'], hashes['roty 3600'], hashes['quat 1800'], hashes['quat -2700']], ['9389a6f8', '77c2d3a7', '406a84a6', '8ed20f93', '81762d65']);
});
