// Slopes, rolling and bouncing: `poly` (an outline its corners name), `bounce` (what a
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
import { step } from '../src/sim.ts';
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

test('check: K338 for a poly that is not one, crosses itself, lies on a line or is out of its box (not for one that bends inwards); K339 for rigid with bounce; K340 for a body that cannot walk a slope', async () => {
  const says = async (scene: string): Promise<string[]> => (await command('check', { scene })).text.split('\n').filter((l) => /^W K3(3[89]|40) /.test(l));
  const ramp = (pts: string, more: string[] = ['solid'], w = 4, h = 2): string => ent('r', 0, 0, w, h, [`poly ${pts}`, ...more]);
  assert.deepEqual(await says(ramp('0,2,4,0,4,2')), []);
  assert.match((await says(ramp('0,2,4,0')))[0], /^W K338 scene poly on 'r' is '0,2,4,0': it needs three corners or more/);
  assert.match((await says(ramp('0,2,4,0,4,x')))[0], /^W K338 .* three corners or more, as x,y,x,y,\.\.\. with no spaces/);
  // A polygon may bend inwards (it is cut into triangles: tests/turned.test.ts), in either order round.
  assert.deepEqual(await says(ramp('0,0,4,0,2,1,4,4,0,4', ['solid'], 4, 4)), []);
  assert.deepEqual(await says(ramp('0,4,4,4,2,1,4,0,0,0', ['solid'], 4, 4)), []);
  assert.deepEqual(await says(ramp('0,0,1,0,1,3,5,3,5,0,6,0,6,4,0,4', ['solid'], 6, 4)), []);
  // One whose sides cross (a bow tie), or that comes back to touch itself at a corner, is met as if convex, and warned about.
  assert.match((await says(ramp('0,0,4,4,4,0,0,4', ['solid'], 4, 4)))[0], /^W K338 scene poly on 'r' crosses or touches itself: it is met as if it were convex, which it is not \(hint: name the corners in order round the outline, each once; it may bend inwards\)/);
  assert.match((await says(ramp('0,0,4,0,4,4,2,0,0,4', ['solid'], 4, 4)))[0], /^W K338 scene poly on 'r' crosses or touches itself/);
  assert.match((await says(ramp('0,0,2,2,4,4', ['solid'], 4, 4)))[0], /^W K338 scene poly on 'r' has all its corners on a line: it is met as if it were convex/);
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
