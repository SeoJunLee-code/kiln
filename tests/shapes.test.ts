// Slopes, rolling and bouncing: `poly` (an outline its corners name, which may bend inwards), `bounce` (what a
// mover gets back of its speed off what stops it), and a body with `step` that walks up and
// down slopes and ledges without leaving the ground. Rounding goes towards the mover, so a stop
// is never inside what stopped it: the distances below are checked to a hundredth of a
// thousandth, and from the right side where it matters.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { fmtFx } from '../src/fx.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, round, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const GRAVITY = 'world gravity=0,30\n';
const num = (v: unknown): number => Number(fmtFx(v as number));
const near = (got: number, want: number, what: string, within = 0.00002): void => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, expected ${want}`);

interface Seen { tick: number; x: number; y: number; vx: number; vy: number; grounded: number; ride: string; events: string[] }
/** Run a scene tick by tick and say where `name` was after each tick (0 is the scene as written). */
function watch(text: string, name: string, ticks: number): Seen[] {
  const { world: w } = parseScene(text);
  const id = w.ids.get(name)!, seen: Seen[] = [];
  const look = (t: number, w: World): void => {
    const p = w.get(id, 'pos')!, v = w.get(id, 'vel'), b = w.get(id, 'body');
    seen.push({ tick: t, x: num(p.x), y: num(p.y), vx: num(v?.x ?? 0), vy: num(v?.y ?? 0), grounded: (b?.grounded as number) ?? 0, ride: (b?.ride as string) ?? '', events: w.events.map((e) => e.name) });
  };
  look(0, w);
  for (let t = 1; t <= ticks; t++) { step(w); look(t, w); }
  return seen;
}

test('bounce: a box comes back off a wall with keep of its speed along that axis; bounce alone keeps all of it', () => {
  const wall = ent('wall', 5, -2, 1, 5, ['solid']);
  const half = watch(ent('crate', 0, 0, 1, 1, ['vel 3 0', 'bounce 0.5']) + wall, 'crate', 100);
  // It meets the wall at x = 4 and leaves at half the speed, the other way.
  const hit = half.findIndex((s) => s.vx < 0);
  assert.ok(hit > 0, 'it bounced');
  assert.deepEqual([half[hit].vx, half[100].vx, half[100].vy], [-1.5, -1.5, 0]);
  assert.ok(half[hit - 1].x <= 4 && half[100].x < half[hit].x);
  // Without bounce it stops there, as before.
  const dead = watch(ent('crate', 0, 0, 1, 1, ['vel 3 0']) + wall, 'crate', 100);
  assert.deepEqual([dead[100].x, dead[100].vx], [4, 0]);
  // `bounce` with no number keeps all of it: a puck between two walls goes on for ever at the same speed.
  const puck = watch(ent('puck', 0, 0, 1, 1, ['vel 3 0', 'bounce']) + wall + ent('back', -3, -2, 1, 5, ['solid']), 'puck', 600);
  assert.ok(puck.filter((s, i) => i && Math.sign(s.vx) !== Math.sign(puck[i - 1].vx)).length >= 4, 'it went to and fro');
  assert.ok(puck.every((s) => Math.abs(s.vx) === 3 && s.x >= -2 && s.x <= 4));
});

test('bounce: under gravity a box bounces lower each time, and once it meets the floor slower than two ticks of gravity it rests on it', () => {
  const s = watch(GRAVITY + ent('crate', 0, 0, 1, 1, ['vel', 'body', 'bounce 0.5']) + ent('floor', -5, 5, 10, 1, ['solid']), 'crate', 240);
  // Each time it turns upwards it has come off the floor.
  const ups = s.filter((x, i) => i && x.vy < 0 && s[i - 1].vy >= 0);
  assert.ok(ups.length >= 3, `bounced ${ups.length} times`);
  for (let i = 1; i < ups.length; i++) assert.ok(-ups[i].vy < -ups[i - 1].vy, 'lower each time');
  // Then it rests: on the floor, still, grounded, from some tick to the end.
  const settled = s.findIndex((x, i) => s.slice(i).every((y) => y.y === 4 && y.vy === 0 && y.grounded === 1));
  assert.ok(settled > 0 && settled < 120, `rests from tick ${settled}`);
});

// A slope of 1 in 2 going down to the right, and a floor at its foot.
const DOWNHILL = ent('down', 0, 6, 8, 4, ['poly 0,0,8,4,0,4', 'solid']) + ent('floor', 0, 10, 30, 1, ['solid']);

test('round + bounce 0: a ball does not rest on a slope but rolls down it, faster each tick, and on along the floor', () => {
  const s = watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body', 'bounce 0']) + DOWNHILL, 'orb', 150);
  // On a slope of 1 in 2 with gravity 30, the speed along x grows by 30 * (1/√5) * (2/√5) = 12 a second,
  // and it goes along the slope: half as fast down as across.
  near(s[60].vx - s[30].vx, 6, 'x speed gained in half a second', 0.001);
  near(s[45].vy, s[45].vx / 2, 'along the slope', 0.001);
  assert.ok(s.slice(30, 60).every((x) => x.grounded === 1), 'on the slope all the way down');
  // At the foot it goes on along the floor (nothing slows it: there is no friction).
  assert.equal(s[150].y, 9);
  assert.ok(s[150].x > 20 && s[150].vx > 13, `${s[150].x} ${s[150].vx}`);
});

test('round without bounce is as it was: on the slope it stays where it landed', () => {
  const s = watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body']) + DOWNHILL, 'orb', 150);
  const landed = s.findIndex((x) => x.grounded === 1);
  assert.ok(landed > 0);
  assert.ok(s.slice(landed).every((x) => x.x === s[landed].x && x.y === s[landed].y && x.vx === 0), 'it does not move after landing');
});

// Floor, a slope up, a flat top, a slope down, floor again: corners are x,y from the entity's pos.
const HILL = ent('floor', 0, 8, 24, 1, ['solid'])
  + ent('up', 4, 6, 4, 2, ['poly 0,2,4,0,4,2', 'solid'])
  + ent('top', 8, 6, 4, 2, ['solid'])
  + ent('down', 12, 6, 4, 2, ['poly 0,0,4,2,0,2', 'solid']);
/** The height of the ground under a box one wide whose left edge is at x: the highest point of the hill under it. */
const ground = (x: number): number => {
  const at = (u: number): number => (u <= 4 || u >= 16 ? 8 : u < 8 ? 8 - (u - 4) / 2 : u <= 12 ? 6 : 6 + (u - 12) / 2);
  return Math.min(...[x, x + 1, 4, 8, 12, 16].filter((u) => u >= x && u <= x + 1).map(at));
};

test('poly: a body with step walks up a slope and down the other side, on the ground every tick, its feet on the slope', () => {
  const s = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + HILL, 'hero', 360);
  const landed = s.findIndex((x) => x.grounded === 1);
  assert.ok(landed > 0 && landed < 20);
  for (const x of s.slice(landed)) {
    assert.equal(x.grounded, 1, `tick ${x.tick} at x=${x.x}`);
    assert.equal(x.vx, 3, `tick ${x.tick}: the slope does not slow it`);
    near(x.y + 1, ground(x.x), `tick ${x.tick}: feet at x=${x.x}`, 0.0001);
  }
  // Halfway up the first slope: the box's right edge is at 7, where the slope is 6.5 high.
  const mid = s.find((x) => x.x === 6)!;
  assert.equal(mid.y + 1, 6.5);
  assert.ok(s[360].x > 18, 'over the hill');
});

test('poly: a body without step meets a slope as a wall, in front of its foot', () => {
  const s = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body']) + HILL, 'hero', 120);
  assert.deepEqual([s[120].x, s[120].y, s[120].vx], [3, 7, 0]);
});

test('poly: a circle stops one radius away from a slanted side', () => {
  // The wedge's side runs from (5,4) to (9,0): x + y = 9. The ball's centre goes along y = 2.
  const s = watch(ent('ball', 0, 1, 2, 2, ['round', 'vel 3 0']) + ent('wedge', 5, 0, 4, 4, ['poly 0,4,4,0,4,4', 'solid']), 'ball', 120);
  const exact = 9 - 2 - Math.SQRT2 - 1;
  assert.equal(s[120].vx, 0);
  // Rounded towards the ball: never nearer than its radius.
  assert.ok(s[120].x <= exact && exact - s[120].x < 0.0001, `x ${s[120].x}, exactly ${exact}`);
  assert.equal(s[120].y, 1);
});

test('poly: a trigger goes by its polygon: a box over the empty part of its box sets nothing off', () => {
  // The pad's polygon is the lower right half of its box: x + y > 10.
  const s = watch(ent('pad', 0, 6, 4, 4, ['poly 4,0,4,4,0,4', 'trigger hero on']) + ent('hero', -3, 6.5, 1, 1, ['vel 2 0']), 'hero', 200);
  const first = s.find((x) => x.events.length)!;
  // The boxes overlap from x > -1, the polygon is reached when the hero's lower right corner (x+1, 7.5) crosses x + y = 10.
  assert.ok(s.some((x) => x.x > -0.5 && x.x < 1.4 && !x.events.length), 'over the empty half: nothing');
  assert.ok(first.x > 1.5 && first.x < 1.6, `on at x=${first.x}`);
  assert.deepEqual(first.events, ['on']);
});

test('step: walking off a ledge no higher than step stays on the ground; off a higher one it falls', () => {
  const s = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25'])
    + ent('a', 0, 8, 6, 1, ['solid']) + ent('b', 6, 8.2, 6, 1, ['solid']) + ent('c', 12, 8.7, 8, 1, ['solid']), 'hero', 260);
  const landed = s.findIndex((x) => x.grounded === 1);
  // Down 0.2 onto b: on the ground every tick, on b's top as soon as it is over it.
  const onB = s.filter((x) => x.tick > landed && x.x <= 11.95);
  assert.ok(onB.every((x) => x.grounded === 1), 'a drop of 0.2 is walked down');
  assert.equal(s.find((x) => x.x === 6)!.y, 7.2);
  // Down 0.5 onto c: it leaves the ground and falls, then lands on c.
  const off = s.filter((x) => x.x >= 12 && x.x < 12.5);
  assert.ok(off.length > 5 && off.every((x) => x.grounded === 0), 'a drop of 0.5 is a fall');
  assert.deepEqual([s[260].y, s[260].grounded], [7.7, 1]);
});

/** The names a run rode on, in order, each once however many ticks it lasted. */
const rides = (s: Seen[]): string[] => s.map((x) => x.ride).filter((r, i, all) => r !== all[i - 1]);

test('ride: a body on the ground names what it stands on, a slope as well as a flat top, every tick', () => {
  const hill = watch(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + HILL, 'hero', 360).slice(1);
  assert.ok(hill.every((x) => x.grounded === 1 && x.ride !== ''), `empty at ${hill.find((x) => !x.ride)?.x}`);
  assert.deepEqual(rides(hill), ['floor', 'up', 'top', 'down', 'floor']);
  // Halfway up and halfway down, where only the slope is under its feet.
  assert.equal(hill.find((x) => x.x === 6)!.ride, 'up');
  assert.equal(hill.find((x) => x.x === 14)!.ride, 'down');
  // Down a ledge it is snapped to (step), on the tick it goes down as on the next.
  const ledges = watch(GRAVITY + ent('hero', 1, 5, 1, 1, ['vel 3 0', 'body step=0.25'])
    + ent('a', 0, 6, 4, 1, ['solid']) + ent('b', 4, 6.2, 4, 1, ['solid']) + ent('c', 8, 6.4, 4, 1, ['solid']), 'hero', 200).slice(1);
  assert.deepEqual(rides(ledges), ['a', 'b', 'c']);
  assert.deepEqual([ledges[59].tick, ledges[59].ride, ledges[139].tick, ledges[139].ride], [60, 'b', 140, 'c']);
});

test('ride: something round names the slope it rolls down or rests on, and the corner it rests on', () => {
  const rolls = watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body', 'bounce 0']) + DOWNHILL, 'orb', 150);
  const down = rolls.filter((x) => x.grounded === 1);
  assert.deepEqual(rides(down), ['down', 'floor']);
  assert.ok(down.filter((x) => x.ride === 'down').length > 40, 'all the way down the slope');
  const rests = watch(GRAVITY + ent('orb', 0.5, 3, 1, 1, ['round', 'vel', 'body']) + DOWNHILL, 'orb', 150).filter((x) => x.grounded === 1);
  assert.deepEqual(rides(rests), ['down']);
  // Its box is over the block's corner, its circle on it.
  const corner = watch(GRAVITY + ent('orb', 0.3, 3, 1, 1, ['round', 'vel', 'body']) + ent('block', 1, 6, 4, 1, ['solid']), 'orb', 120).filter((x) => x.grounded === 1);
  assert.ok(corner.length > 90);
  assert.deepEqual(rides(corner), ['block']);
});

test('ride: a body on a slope that moves sideways goes with it', () => {
  // A wedge going right at 2 a second, its slope up to the right; the hero lands on the slope.
  const scene = GRAVITY + ent('lift', 0, 6, 4, 2, ['vel 2 0', 'solid', 'poly 0,2,4,0,4,2']) + ent('hero', 1.5, 3, 1, 1, ['vel', 'body']);
  const hero = watch(scene, 'hero', 120), lift = watch(scene, 'lift', 120);
  const on = hero.slice(40);
  assert.ok(on.every((x) => x.ride === 'lift' && x.grounded === 1), `off at tick ${on.find((x) => x.ride !== 'lift')?.tick}`);
  // Where it stands on the wedge does not change: it is carried, not left behind.
  near(hero[120].x - lift[120].x, hero[40].x - lift[40].x, 'place on the wedge', 0.00002);
  assert.ok(lift[120].x - lift[40].x > 2.6, 'the wedge did move');
});

// --- A polygon that bends inwards (2026-12-03): met as convex pieces, never as its box or its hull. ---

/** Twice the area of the ring of corners `c` (x,y,x,y,...), signed by the way it goes round. */
const area2 = (c: number[]): number => {
  let s = 0;
  for (let i = 0; i < c.length; i += 2) { const j = (i + 2) % c.length; s += c[i] * c[j + 1] - c[j] * c[i + 1]; }
  return s;
};

test('poly that bends inwards: it is cut into convex pieces that fill it, each corner one of its own', () => {
  const D = 131072; // corners come back doubled, in fixed point
  // A U open to the left (a notch 4 deep and 2 high in a 6 by 4 block): area 24 - 8 = 16, in 3 pieces.
  // An L (a step: 6 by 1, then 6 by 3): area 6 + 18 = 24, in 2. A convex ramp is its own one piece;
  // a square with a dent in its right side (to (2, 1)) is 16 less the dent, 4: two pieces.
  for (const [pts, n, area] of [['0,0,6,0,6,4,0,4,0,3,4,3,4,1,0,1', 3, 16], ['0,2,6,2,6,0,12,0,12,3,0,3', 2, 24], ['0,2,4,0,4,2', 1, 4], ['0,0,4,0,2,1,4,4,0,4', 2, 12]] as const) {
    const parts = round.parts!(pts), own = new Set(pts.split(',').map(Number).reduce<string[]>((o, v, i, a) => (i % 2 ? o : [...o, `${v},${a[i + 1]}`]), []));
    assert.equal(parts.length, n, pts);
    let sum = 0;
    for (const p of parts) {
      const c = p.map((v) => v / D);
      for (let i = 0; i < c.length; i += 2) assert.ok(own.has(`${c[i]},${c[i + 1]}`), `${pts}: corner ${c[i]},${c[i + 1]} is not one of the polygon's`);
      // Convex: the outline turns the same way at every corner.
      const turns = c.map((_, i) => i).filter((i) => i % 2 === 0).map((i) => {
        const m = c.length, ax = c[(i + 2) % m] - c[i], ay = c[(i + 3) % m] - c[i + 1], bx = c[(i + 4) % m] - c[(i + 2) % m], by = c[(i + 5) % m] - c[(i + 3) % m];
        return Math.sign(ax * by - ay * bx);
      });
      assert.ok(turns.every((t) => t >= 0) || turns.every((t) => t <= 0), `${pts}: a piece bends inwards: ${c}`);
      sum += Math.abs(area2(c)) / 2;
    }
    // Pieces that do not overlap and leave nothing out add up to the whole.
    assert.equal(sum, area, pts);
  }
});

// Seen from above: a U-shaped wall, its notch x 4..8 and y 3..5, open to the left.
const U = ent('u', 4, 2, 6, 4, ['poly 0,0,6,0,6,4,0,4,0,3,4,3,4,1,0,1', 'solid']);

test('poly that bends inwards: a mover goes into the notch of a U to its inner wall, a trigger in the notch fires, a ball meets an arm', () => {
  // Into the notch: its right side at the inner wall, x = 8 - 0.8. The box of the U would have stopped it at 4 - 0.8.
  const s = watch(ent('hero', 1, 3.6, 0.8, 0.8, ['vel 4 0']) + U + ent('pad', 7.5, 3.8, 0.4, 0.4, ['trigger hero inside']), 'hero', 150);
  assert.deepEqual([s[150].x, s[150].y, s[150].vx], [7.2, 3.6, 0]);
  // The pad is reached when the right side passes 7.5: x = 1 + 4t / 60 > 6.7 at tick 86.
  assert.equal(s.find((x) => x.events.includes('inside'))!.tick, 86);
  // In the notch it goes up and down as far as the arms: y 3, and 5 - 0.8.
  assert.equal(watch(ent('hero', 5, 4, 0.8, 0.8, ['vel 0 -4']) + U, 'hero', 60)[60].y, 3);
  assert.equal(watch(ent('hero', 5, 3.5, 0.8, 0.8, ['vel 0 4']) + U, 'hero', 60)[60].y, 4.2);
  // Level with an arm the U is in the way where its box is: x 4 - 0.8.
  assert.equal(watch(ent('hero', 1, 2.5, 0.8, 0.8, ['vel 4 0']) + U, 'hero', 120)[120].x, 3.2);
  // A ball whose centre (y 5.5) is level with the lower arm (y 5..6) meets its flat end: x = 4 - 0.6.
  const ball = watch(ent('ball', 1, 5.2, 0.6, 0.6, ['round', 'vel 5 0']) + U, 'ball', 120)[120];
  assert.deepEqual([ball.x, ball.vx], [3.4, 0]);
});

test('poly that bends inwards: a body stands at the foot of an L and stops at its step; a ball rests in a V and a body walks out of it', () => {
  // The L's low part is x 0..6 with its top at y 7, its high part x 6..12 with its top at y 5.
  const l = watch(GRAVITY + ent('hero', 1, 6, 0.8, 1, ['vel 3 0', 'body']) + ent('l', 0, 5, 12, 3, ['poly 0,2,6,2,6,0,12,0,12,3,0,3', 'solid']), 'hero', 150);
  assert.ok(l.slice(1).every((x) => x.grounded === 1 && x.ride === 'l' && x.y === 6), 'on the low part all the way');
  assert.deepEqual([l[150].x, l[150].vx], [5.2, 0]);
  // A V: down from (0, 5) to its lowest corner (3, 7) and up to (6, 5), sides of 2 in 3.
  const V = ent('v', 0, 5, 6, 3, ['poly 0,0,3,2,6,0,6,3,0,3', 'solid']);
  const ball = watch(GRAVITY + ent('ball', 0.5, 3, 0.6, 0.6, ['round', 'vel', 'body', 'bounce 0', 'friction 2']) + V, 'ball', 300);
  // It rolls down, up the other side and back, and ends over the corner, touching both sides: its centre
  // at x 3, above the corner by r / cos(atan(2/3)) = 0.3 * √13 / 3. Rounded towards the ball: never lower.
  // It comes to rest where a tick of rolling would take it into the other side (`wedged` in round.ts):
  // within a hair (0.002) of the corner, not on it.
  const rest = 7 - 0.1 * Math.sqrt(13) - 0.3;
  for (const x of ball.slice(200)) {
    assert.deepEqual([x.grounded, x.ride], [1, 'v'], `tick ${x.tick}`);
    near(x.x + 0.3, 3, `tick ${x.tick}: over the corner`, 0.002);
    assert.ok(x.y <= rest && rest - x.y < 0.002, `tick ${x.tick}: y ${x.y}, exactly ${rest}`);
  }
  // A body with step lands on the right side, walks down it and up the left side, its feet on the V every tick.
  const ground = (x: number): number => {
    const at = (u: number): number => 5 + (2 / 3) * Math.min(u, 6 - u);
    return Math.min(at(Math.max(0, x)), at(Math.min(6, x + 0.6)));
  };
  const walk = watch(GRAVITY + ent('hero', 5, 3.5, 0.6, 0.8, ['vel -3 0', 'body step=0.3']) + V, 'hero', 120);
  const landed = walk.findIndex((x) => x.grounded === 1);
  const along = walk.slice(landed).filter((x) => x.x >= 0);
  assert.ok(landed > 0 && along.length > 80, `landed at ${landed}, ${along.length} ticks on the V`);
  for (const x of along) {
    assert.deepEqual([x.grounded, x.ride, x.vx], [1, 'v', -3], `tick ${x.tick} at x=${x.x}`);
    near(x.y + 0.8, ground(x.x), `tick ${x.tick}: feet at x=${x.x}`, 0.0001);
  }
  assert.equal(along[along.length - 1].y + 0.8, 5, 'up to the top of the left side');
});

// Found 2026-12-03: in the V the ball rocked between x 2.69913 and 2.70087 every tick for ever, its speed
// +-0.1466 on x and 0.0978 on y, friction or not. Each tick one side turned gravity along itself, into the
// other side, and the next tick the other side did the same: only one side was ever met at a time. At the
// foot of a ramp against a wall a ball lay still with a speed of 0.13 down the ramp for ever. Now a slow
// ball whose next tick of rolling runs into something else it goes against has nowhere to roll (2026-12-05).
test('poly that bends inwards: a ball that has rolled into a V lies still in it, and one at the foot of a ramp against a wall', () => {
  const ball = watch(GRAVITY + ent('ball', 0.5, 3, 0.6, 0.6, ['round', 'vel', 'body', 'bounce 0', 'friction 2']) + ent('v', 0, 5, 6, 3, ['poly 0,0,3,2,6,0,6,3,0,3', 'solid']), 'ball', 300);
  assert.ok(ball.slice(200).every((x) => x.x === ball[300].x && x.y === ball[300].y && x.vx === 0 && x.vy === 0), `x ${ball[299].x} then ${ball[300].x}, speed ${ball[300].vx},${ball[300].vy}`);
  for (const fr of [0.5, 2]) {
    const foot = watch(GRAVITY + ent('ball', 1, 2, 0.6, 0.6, ['round', 'vel', 'body', 'bounce 0', `friction ${fr}`]) + ent('ramp', 0, 4, 6, 2, ['poly 0,0,6,2,0,2', 'solid']) + ent('wall', 6, 0, 1, 6, ['solid']), 'ball', 200);
    assert.ok(foot.slice(100).every((x) => x.x === 5.4 && x.y === foot[200].y && x.vx === 0 && x.vy === 0 && x.grounded === 1), `friction ${fr}: x ${foot[200].x}, speed ${foot[200].vx},${foot[200].vy}`);
  }
  // A ball that rolls fast along the floor into a wall still bounces off it (0.7 of 6 back), not stopped short.
  const floor = watch(GRAVITY + ent('ball', 3, 1.4, 0.6, 0.6, ['round', 'vel -6 0', 'body', 'bounce 0.7']) + ent('floor', -2, 2, 8, 1, ['solid']) + ent('wall', -1, 0, 1, 2, ['solid']), 'ball', 60);
  const back = floor.findIndex((x) => x.vx > 0);
  assert.ok(back > 0 && floor[back - 1].x === 0 && Math.abs(floor[back].vx - 4.2) < 0.0001, `turned at tick ${back}: x ${floor[back - 1]?.x}, speed ${floor[back]?.vx}`);
});

test('poly that bends inwards: the same scene gives the same state, pinned so that every OS must agree', () => {
  // The V and the U above, the body that walks the V, the ball that rolls into it, and a crate that is itself a polygon
  // that bends inwards (a box with a notch in its underside) walking along the top of the U and off it.
  const { world: w } = parseScene(GRAVITY + ent('hero', 5, 3.5, 0.6, 0.8, ['vel -3 0', 'body step=0.3']) + ent('ball', 0.5, 3, 0.6, 0.6, ['round', 'vel', 'body', 'bounce 0', 'friction 2'])
    + ent('v', 0, 5, 6, 3, ['poly 0,0,3,2,6,0,6,3,0,3', 'solid']) + ent('u', 8, 2, 6, 4, ['poly 0,0,6,0,6,4,0,4,0,3,4,3,4,1,0,1', 'solid']) + ent('crate', 13, 0, 1, 1, ['vel -2 0', 'body', 'poly 0,0,1,0,1,1,0.5,0.4,0,1']));
  for (let t = 0; t < 150; t++) step(w);
  const crate = w.get(w.ids.get('crate')!, 'pos')!;
  assert.deepEqual([num(crate.x), num(crate.y), w.get(w.ids.get('crate')!, 'body')!.ride], [8, 1, 'u'], 'the crate walks the top of the U on its two feet');
  for (let t = 150; t < 300; t++) step(w);
  assert.equal(hash(w), 'c809ad77');
});

test('check: K338 for a poly that is not one, has no inside or is out of its box; K339 for rigid with bounce; K340 for a body that cannot walk a slope', async () => {
  const says = async (scene: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => /^W K3(3[89]|40) /.test(l));
  const ramp = (pts: string, more: string[] = ['solid'], w = 4, h = 2): string => ent('r', 0, 0, w, h, [`poly ${pts}`, ...more]);
  assert.deepEqual(await says(ramp('0,2,4,0,4,2')), []);
  assert.match((await says(ramp('0,2,4,0')))[0], /^W K338 scene poly on 'r' is '0,2,4,0': it needs three corners or more/);
  assert.match((await says(ramp('0,2,4,0,4,x')))[0], /^W K338 .* three corners or more, as x,y,x,y,\.\.\. with no spaces/);
  // A polygon may bend inwards (it is met as convex pieces, above); one whose corners all lie on a line has no inside.
  assert.deepEqual(await says(ramp('0,0,4,0,2,1,4,4,0,4', ['solid'], 4, 4)), []);
  assert.match((await says(ramp('0,0,2,2,4,4', ['solid'], 4, 4)))[0], /^W K338 scene poly on 'r' has no inside: all its corners lie on a line/);
  assert.match((await says(ramp('0,2,5,0,4,2')))[0], /^W K338 scene poly on 'r' has a corner outside its box/);
  // A poly that moves goes by its polygon too (tests/outlines.test.ts): nothing to warn about.
  assert.deepEqual(await says(ramp('0,2,4,0,4,2', ['vel 1 0'])), []);
  assert.deepEqual(await says(ramp('0,2,4,0,4,2', ['solid', 'push'])), []);
  assert.deepEqual(await says(ramp('0,2,4,0,4,2', ['trigger hero on']) + ent('hero', 5, 0, 1, 1)), []);
  assert.match((await says('world physics=rapier\n' + ent('r', 0, 0, 1, 1, ['rigid', 'bounce'])))[0], /^W K339 scene 'r' has bounce and rigid/);
  // A body the keys move, under gravity, beside a slope: only without step and not round.
  const walker = (body: string, more: string[] = [], world = GRAVITY): string => world + ent('hero', 0, 0, 1, 1, ['vel', body, 'ctrl 4', ...more]) + ent('r', 2, 0, 4, 2, ['poly 0,2,4,0,4,2', 'solid']);
  assert.match((await says(walker('body')))[0], /^W K340 scene 'hero' has body without step, so the slope of 'r' stops it like a wall/);
  assert.deepEqual(await says(walker('body step=0.25')), []);
  assert.deepEqual(await says(walker('body', ['round'])), []);
  assert.deepEqual(await says(walker('body', [], '')), []);
});

test('guide shapes: what it shows checks clean, and what it says of the engine holds', async () => {
  const t = await command('guide', { topic: 'shapes' });
  assert.equal(t.code, 0);
  assert.match(t.text, /^KILN GUIDE: shapes {2}\(slopes, circles, bouncing and rolling\)$/m);
  // The ramp it shows is a real scene, and a body with the step it names walks it without a warning.
  const ramp = t.text.slice(t.text.indexOf('entity ramp'), t.text.indexOf('A poly is the outline')).replace(/ {2,}a slope.*$/m, '');
  const walker = GRAVITY + ent('hero', 0, 7, 1, 1, ['vel', 'body step=0.25', 'ctrl 4']) + ramp;
  const c = await command('check', { scene: walker });
  assert.equal(c.code, 0, c.text);
  assert.doesNotMatch(c.text, /K33[89]|K340/);
  assert.match(t.text, /body step=0\.25/);
  // Without step, the warning it names.
  assert.match((await command('check', { scene: walker.replace(' step=0.25', '') })).text, /^W K340 /m);
});

test('build: a game with a poly and nothing round carries the outline part; bounce alone does not need it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-shapes-'));
  const game = (text: string): { parts: string[]; written: string[] } => {
    writeFileSync(join(dir, 'game.kiln'), text);
    return build(join(dir, 'game.kiln'), mkdtempSync(join(tmpdir(), 'kiln-shapes-out-')));
  };
  const ramp = game(GRAVITY + ent('hero', 1, 7, 1, 1, ['vel 3 0', 'body step=0.25']) + HILL);
  assert.ok(ramp.parts.includes('round') && ramp.written.includes('engine/src/round.js'), ramp.parts.join());
  const box = game(ent('crate', 0, 0, 1, 1, ['vel 3 0', 'bounce']) + ent('wall', 5, -2, 1, 5, ['solid']));
  assert.ok(!box.parts.includes('round') && !box.written.includes('engine/src/round.js'), box.parts.join());
  // A script that adds a poly while the game runs brings it too.
  writeFileSync(join(dir, 'grow.ts'), "export default (k) => { k.add(0, 'poly', { pts: '0,1,1,0,1,1' }); };\n");
  const scripted = game('use ./grow.ts\n' + ent('a', 0, 0, 1, 1));
  assert.ok(scripted.parts.includes('round'), scripted.parts.join());
});
