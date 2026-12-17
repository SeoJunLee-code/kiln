// Parents (`parent to=NAME x y z`, src/kin.ts): what an entity carries goes and turns with it.
// Places against ones worked out by hand, chains, a parent that is despawned, collision with
// what is carried, rigid bodies on it, a pinned hash, and a state saved halfway that continues.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { turnVec } from '../src/kin.ts';
import { lint } from '../src/lint.ts';
import { restore, save } from '../src/net.ts';
import { loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import '../src/round.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const U = 65536;
const at = (w: World, name: string): number[] => { const p = w.get(w.ids.get(name)!, 'pos')!; return [p.x as number, p.y as number, p.z as number]; };
const near = (got: number[], want: number[], what: string, by = 2): void => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(got[i] - Math.round(want[i] * U)) <= by, `${what}: ${got.map((v) => v / U)} is not ${want}`);
};
const run = (w: World, ticks: number): World => { for (let i = 0; i < ticks; i++) step(w); return w; };

// A mast that turns 90 degrees a second about y; a turret on it that turns 45 more of its own; a gun on the turret.
const TURRET = `world hz=60
entity cart
  pos 0 0 0
  box 2 1 2
  rot spin=90 axis=y
entity turret
  parent cart 0 -1 0
  box 1 1 1
  rot 0 spin=45 axis=y
entity gun
  parent turret 1 0 0
  box 1 0.2 0.2
`;

test('parent: a child stands where its parent holds it from the first tick, and a chain turns as one', () => {
  const w = parseScene(TURRET).world;
  // Before any step: the turret's middle 1 above the cart's (1, 0.5, 1); the gun's 1 along x from the turret's.
  near(at(w, 'turret'), [0.5, -1, 0.5], 'turret at 0');
  near(at(w, 'gun'), [1.5, -0.6, 0.9], 'gun at 0');
  run(w, 60);
  // A second later the cart has turned 90 and the turret 45 on it: 135 about y. (1, 0, 0) turned so is
  // (cos 135, 0, -sin 135); the gun's middle is that from the turret's (1, -0.5, 1), less half its box.
  const c = Math.cos((135 * Math.PI) / 180), s = Math.sin((135 * Math.PI) / 180);
  near(at(w, 'turret'), [0.5, -1, 0.5], 'turret at 60');
  near(at(w, 'gun'), [1 + c - 0.5, -0.5 - 0.1, 1 - s - 0.1], 'gun at 60');
  const q = w.get(w.ids.get('gun')!, 'quat')!;
  // The gun has no turn of its own: it is turned as the turret is, 135 about y.
  assert.ok(Math.abs((q.y as number) - Math.round(Math.sin((67.5 * Math.PI) / 180) * U)) <= 2 && Math.abs((q.w as number) - Math.round(Math.cos((67.5 * Math.PI) / 180) * U)) <= 2, `gun quat ${q.x} ${q.y} ${q.z} ${q.w}`);
  assert.equal(q.x, 0);
  assert.equal(q.z, 0);
});

test('parent: a parent that moves takes the child along, and a child turned off its axes stays at its length', () => {
  const w = parseScene(`world hz=60
entity sled
  pos 0 0 0
  box 2 2 2
  vel 3 0 0
  quat 0.38268 0 0 0.92388
entity flag
  parent sled 0 -3 0
  box 0.5 0.5 0.5
`).world;
  run(w, 60);
  // The sled has gone 3 along x; turned 45 about x, (0, -3, 0) is (0, -3 cos 45, -3 sin 45).
  const r = 3 * Math.SQRT1_2;
  // (The quat is written to five places, so the turn is off by about 1/100,000 of the length.)
  near(at(w, 'flag'), [4 - 0.25, 1 - r - 0.25, 1 - r - 0.25], 'flag', 6);
  // The turn of a vector keeps its length to within a unit or two of fixed-point.
  const v = turnVec([12345, -23456, 34567, 51234], [5 * U, -7 * U, 11 * U], [0, 0, 0]);
  const len = Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2), want = Math.sqrt(25 + 49 + 121) * U;
  assert.ok(Math.abs(len - want) < 4, `length ${len / U} is not ${want / U}`);
});

test('parent: what a despawned parent carried goes with it, the same tick, down the chain', () => {
  const w = parseScene(`world hz=60
entity hero
  pos 0 0
  box 1 1
  vel 6 0
entity crate
  pos 3 0
  box 1 1
  trigger hero smash despawn-self
entity lid
  parent crate 0 -1
  box 1 0.2
entity knob
  parent lid 0 -0.3
  box 0.2 0.2
`).world;
  let gone = -1;
  for (let i = 0; i < 60 && gone < 0; i++) { step(w); if (!w.ids.has('crate')) gone = w.tick; }
  assert.ok(gone > 0, 'the crate was despawned');
  assert.equal(w.ids.has('lid'), false);
  assert.equal(w.ids.has('knob'), false);
});

test('parent: a solid that is carried blocks where it is carried to, and a trigger on it meets there', () => {
  // An arm slides along z at 1 a second carrying a door 3 along x from it; the hero walks -x into the door's way.
  const w = parseScene(`world hz=60
entity arm
  pos 0 0 0
  box 1 1 1
  vel 0 0 1
entity door
  parent arm 3 0 0
  box 0.2 1 2
  solid
entity hero
  pos 6 0 2.5
  box 0.6 1 0.6
  vel -2 0 0
entity post
  pos 0 0 0
  box 1 1 1
  rot 0 spin=90 axis=y
entity bell
  parent post -2 0 0
  box 0.5 1 0.5
  trigger watcher rang
entity watcher
  pos 2.3 0 0.3
  box 0.6 1 0.6
`).world;
  run(w, 100);
  // Without the door the hero would be at 6 - 2 * 100/60 = 2.67; the door, at x 3.4..3.6, stopped it at 3.6.
  near([at(w, 'hero')[0], 0, 0], [3.6, 0, 0], 'hero');
  // The bell starts across the post from the watcher and is carried round to it half a turn later (2 seconds).
  const rang = w.events.find((e) => e.name === 'rang');
  run(w, 60);
  const later = w.events.find((e) => e.name === 'rang');
  assert.equal(rang, undefined);
  assert.ok(later && later.tick > 100 && later.tick <= 160, `rang at ${later?.tick}`);
});

test('parent: the same state on every machine, and a state saved halfway continues exactly', () => {
  const text = TURRET.replace('entity cart\n  pos 0 0 0', 'entity cart\n  pos 0 0 0\n  vel 1 0 0.5');
  const whole = run(parseScene(text).world, 240);
  assert.equal(hash(whole), PINNED);
  const w = run(parseScene(text).world, 100);
  const snap = save(w);
  run(w, 37);
  restore(w, snap);
  run(w, 140);
  assert.equal(hash(w), hash(whole));
});
const PINNED = '7f4a1cee';

test('parent: check tells of a parent that is not there, a ring, and what does nothing on a child', () => {
  const warns = (text: string): string[] => lint(parseScene(text), 'k.kiln').map((d) => `${d.code} ${d.msg}`);
  const one = warns('world hz=60\nentity a\n  pos 0 0\n  box 1 1\nentity b\n  parent aa 1 0\n  box 1 1\n  vel 1 0\n');
  assert.ok(one.some((m) => /^K344 'b' has parent 'aa', but no entity has that name/.test(m)), one.join('\n'));
  assert.ok(one.some((m) => /^K344 'b' is put where 'aa' holds it every tick, so its vel does nothing/.test(m)), one.join('\n'));
  const ring = warns('world hz=60\nentity a\n  parent b\n  box 1 1\nentity b\n  parent a\n  box 1 1\n');
  assert.ok(ring.some((m) => /^K344 'a' is carried by 'b', which is carried, in the end, by 'a'/.test(m)), ring.join('\n'));
  const spin = warns('world hz=60\nentity a\n  pos 0 0 0\n  box 1 1 1\n  rot spin=10 axis=y\nentity b\n  parent a 1 0 0\n  box 1 1 1\n  quat sy=30\n');
  assert.ok(spin.some((m) => /^K344 'b' is turned as 'a' turns, so the spin of its quat is lost/.test(m)), spin.join('\n'));
  // Nothing to say of a plain one.
  assert.deepEqual(warns(TURRET).filter((m) => m.startsWith('K344')), []);
});

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

test('parent: a rigid body lands on a shelf that is carried, as on a shelf that moves by itself', { skip }, () => {
  const scene = (shelf: string): World => run(parseScene(`world gravity=0,30 physics=rapier hz=60
entity lift
  pos 0 0 0
  box 1 1 1
  vel 1 0 0
entity shelf
  ${shelf}
  box 4 0.4 4
  solid
entity ball
  pos 0.1 -6 0.1
  box 0.8 0.8 0.8
  rigid ball
`).world, 120);
  const w = scene('parent lift 0 -2 0'), b = at(w, 'ball'), s = at(w, 'shelf');
  // On the shelf (its top is at s[1]), not fallen through.
  assert.ok(Math.abs(b[1] + 0.8 * U - s[1]) < 0.05 * U, `ball bottom ${(b[1] + 0.8 * U) / U}, shelf top ${s[1] / U}`);
  // Where a shelf with vel of its own, at the same place, has it.
  near(b, at(scene('pos -1.5 -1.7 -1.5\n  vel 1 0 0'), 'ball').map((v) => v / U), 'ball', 0.01 * U);
});
