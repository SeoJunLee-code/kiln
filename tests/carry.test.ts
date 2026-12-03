// What a moving solid does to what stands on it or beside it: a platform that turns carries its
// rider round (`spin:`), a body that begins on a sinking lift rides it from the first tick
// (`sink:`), a `poly` or `round` solid pushes as a box does (`shove:`), and a solid that cannot
// push what it meets out of its way is stopped by it (`caught:`). The numbers are worked by hand
// in the comments. Each test runs all of its cases and names every one that fails.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fmtFx, ONE } from '../src/fx.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const ent = (name: string, x: number, y: number, w: number, h: number, more: string[] = []): string =>
  [`entity ${name}`, `  pos ${x} ${y}`, `  box ${w} ${h}`, ...more.map((m) => `  ${m}`), ''].join('\n');
/** The same with a third axis: pos and box as lists. */
const ent3 = (name: string, p: number[], b: number[], more: string[] = []): string =>
  [`entity ${name}`, `  pos ${p.join(' ')}`, `  box ${b.join(' ')}`, ...more.map((m) => `  ${m}`), ''].join('\n');
const G = 'world hz=60 gravity=0,30\n';
const AUDIT = (name: string): string => readFileSync(new URL(`./fixtures/audit-2026-12-01/${name}`, import.meta.url), 'utf8');
const num = (v: unknown): number => Number(fmtFx(v as number));
const near = (got: number, want: number, what: string, within = 0.00002): void => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, expected ${want}`);

/** `ry`: y as the fixed-point number itself, for what must hold exactly. */
interface Seen { tick: number; x: number; y: number; z: number; ry: number; vx: number; vy: number; grounded: number; ride: string }
const seenOf = (w: World, name: string, tick: number): Seen => {
  const id = w.ids.get(name)!, p = w.get(id, 'pos')!, v = w.get(id, 'vel'), b = w.get(id, 'body');
  return { tick, x: num(p.x), y: num(p.y), z: num(p.z), ry: p.y as number, vx: num(v?.x ?? 0), vy: num(v?.y ?? 0), grounded: (b?.grounded as number) ?? 0, ride: (b?.ride as string) ?? '' };
};
/** Run a scene tick by tick and say where each of `names` was after each tick (0 is the scene as written). */
function film(text: string, names: string[], ticks: number, input = ''): Record<string, Seen>[] {
  const { world: w } = parseScene(text);
  const script = input ? parseInput(input) : undefined;
  const at = (t: number): Record<string, Seen> => Object.fromEntries(names.map((n) => [n, seenOf(w, n, t)]));
  const seen = [at(0)];
  for (let t = 1; t <= ticks; t++) { step(w, script); seen.push(at(t)); }
  return seen;
}
/** Run every case, so that one failing does not hide another; a failure names its case. */
function cases(all: Record<string, () => void>): void {
  const failed: string[] = [];
  for (const [name, fn] of Object.entries(all)) {
    try { fn(); } catch (e) { failed.push(`${name}: ${(e as Error).message}`); }
  }
  if (failed.length) assert.fail(failed.join('\n'));
}

test('spin: a turning platform carries its rider round its middle, the way its outline turns', () => {
  cases({
    'A, a turntable': () => {
      // The table is 8 by 8 with its middle at x = z = 4, its top at y = 5, turning 90 degrees a second about y:
      // 1.5 degrees a tick. The hero (1 by 1 by 1) stands on it with its middle at (7, 4) in x, z: 3 from the
      // table's middle. About y the turn takes +z towards +x: with u = z - 4, v = x - 4 the point (u, v) goes to
      // (u cos a - v sin a, u sin a + v cos a), so (0, 3) is at (-3, 0) after 90 degrees: x = 4, z = 1.
      const s = film(G + ent3('table', [0, 5, 0], [8, 1, 8], ['solid', 'rot spin=90 axis=y', 'poly turned']) + ent3('hero', [6.5, 4, 3.5], [1, 1, 1], ['vel', 'body']), ['hero'], 241).map((x) => x.hero);
      // It lands on tick 1 and is carried from tick 2: 60 ticks later, at tick 61, a quarter turn, and so on.
      const want: [number, number, number][] = [[1, 6.5, 3.5], [61, 3.5, 0.5], [121, 0.5, 3.5], [181, 3.5, 6.5], [241, 6.5, 3.5]];
      for (const x of s.slice(1)) {
        assert.ok(x.grounded === 1 && x.ride === 'table', `tick ${x.tick}: grounded ${x.grounded}, ride '${x.ride}'`);
        near(x.y, 4, `tick ${x.tick}: y`);
        near(Math.hypot(x.x + 0.5 - 4, x.z + 0.5 - 4), 3, `tick ${x.tick}: from the middle at ${x.x},${x.z}`, 0.02);
      }
      for (const [t, wx, wz] of want) { near(s[t].x, wx, `tick ${t}: x`, 0.02); near(s[t].z, wz, `tick ${t}: z`, 0.02); }
    },
    'B, a turning bar (only the right sense of turn keeps the hero on it)': () => {
      // A bar 8 long on x and 2 wide on z, its middle at x = z = 4: the hero stands on its middle line, 3 from the
      // middle. Left where it is, the bar turns away from under it in about 25 ticks; carried the wrong way round,
      // sooner. Carried as the outline turns, it stays on the middle line.
      const s = film(G + ent3('bar', [0, 5, 3], [8, 1, 2], ['solid', 'rot spin=90 axis=y', 'poly turned']) + ent3('hero', [6.5, 4, 3.5], [1, 1, 1], ['vel', 'body']), ['hero'], 240).map((x) => x.hero);
      for (const x of s.slice(1)) assert.ok(x.grounded === 1 && x.ride === 'bar' && Math.abs(x.y - 4) <= 0.00002, `tick ${x.tick}: at ${x.x},${x.y},${x.z} grounded ${x.grounded}, ride '${x.ride}'`);
    },
    'C, a turning plank in 2D': () => {
      // The plank of outlines.test.ts: 8 by 0.5, middle (4, 4.25), turning 10 degrees a second, its left end up.
      // The crate lands on it at x = 1 about tick 15 and rides it to tick 150, some 22 degrees of turn. Turned
      // with the plank its middle, (-2.5, -0.75) from the plank's, goes to x = -2.5 cos 22 + 0.75 sin 22 = -2.0:
      // the crate's x is near 1.5 then, between 1.3 and 1.8 whatever point of it is carried.
      const s = film(G + ent('crate', 1, 2, 1, 1, ['vel', 'body']) + ent('plank', 0, 4, 8, 0.5, ['solid', 'rot 0 spin=10', 'poly turned']), ['crate'], 150).map((x) => x.crate);
      const on = s.filter((x) => x.ride === 'plank');
      assert.ok(on.length > 100, `rode the plank on ${on.length} ticks`);
      assert.ok(s[150].x >= 1.3 && s[150].x <= 1.8, `x at tick 150: ${s[150].x}`);
    },
    'D, a turntable that also moves': () => {
      // The table of A going to and fro on x at 2 a second as it turns. On tick 1 it moves 1/30 before the hero
      // has landed, so his middle is 3 - 1/30 = 2.967 from the table's; after that he is carried with both the
      // move and the turn, and that distance is kept.
      const table = ent3('table', [0, 5, 0], [8, 1, 8], ['solid', 'vel', 'pace x 0 12 2', 'rot spin=90 axis=y', 'poly turned']);
      const s = film(G + table + ent3('hero', [6.5, 4, 3.5], [1, 1, 1], ['vel', 'body']), ['hero', 'table'], 241);
      for (const { hero, table: t } of s.slice(1)) {
        const d = Math.hypot(hero.x + 0.5 - (t.x + 4), hero.z + 0.5 - (t.z + 4));
        assert.ok(hero.grounded === 1 && hero.ride === 'table' && Math.abs(hero.y - 4) <= 0.00002 && d >= 2.95 && d <= 3.05, `tick ${hero.tick}: at ${hero.x},${hero.y},${hero.z}, ${d} from the table's middle, grounded ${hero.grounded}, ride '${hero.ride}'`);
      }
    },
  });
});

test('sink: a body that begins standing on a sinking lift rides it from the first tick', () => {
  cases({
    'lift_down.kiln': () => {
      // The hero's feet are at y = 0, the lift's top; the lift sinks 3 units a second, 0.05 a tick. Riding it, the
      // feet are at the lift's top after every tick, to the last bit: hero.y + 1 = lift.y.
      const s = film(AUDIT('lift_down.kiln'), ['hero', 'lift'], 60);
      for (const { hero, lift } of s.slice(1)) {
        assert.ok(hero.grounded === 1 && hero.ride === 'lift', `tick ${hero.tick}: grounded ${hero.grounded}, ride '${hero.ride}'`);
        assert.equal(hero.ry + ONE, lift.ry, `tick ${hero.tick}: feet at ${fmtFx(hero.ry + ONE)}, lift at ${fmtFx(lift.ry)}`);
      }
    },
    'lift_down.kiln, holding jump': () => {
      // `3 a down` acts on tick 4 (as `10 a down` does on tick 11 in lift_jump): the hero goes up at once,
      // 9.5/60 up less the lift's 0.05 down, and by tick 6 it is more than 0.1 above where it began
      // (-0.85 - 0.108 - 0.15 - 0.142 = -1.25 against -1).
      const y = film(AUDIT('lift_down.kiln'), ['hero'], 6, AUDIT('lift_down.input')).map((x) => x.hero.y);
      assert.ok(y[4] < y[3] && y[6] < y[0] - 0.1, `y from tick 0: ${y.join(' ')}`);
    },
    'a sinking poly with a flat top': () => {
      // A triangle in a box 4 by 2: (0,0), (4,0), (4,2), so its top is the box's top, flat, from x = 0 to 4. The
      // hero, x 2.5 to 3.3, stands on it with its feet at y = 0; the wedge sinks as the lift does.
      const s = film(G + ent('wedge', 0, 0, 4, 2, ['solid', 'vel', 'pace y 0 10 3', 'poly 0,0,4,0,4,2']) + ent('hero', 2.5, -1, 0.8, 1, ['vel', 'body']), ['hero', 'wedge'], 60);
      for (const { hero, wedge } of s.slice(1)) {
        assert.ok(hero.grounded === 1 && hero.ride === 'wedge', `tick ${hero.tick}: grounded ${hero.grounded}, ride '${hero.ride}'`);
        near(hero.y + 1, wedge.y, `tick ${hero.tick}: feet on the wedge`, 0.001);
      }
    },
  });
});

// A floor with its top at y = 10 and a hero (0.8 by 1) standing on it at x = 5.
const FLOOR = ent('floor', 0, 10, 20, 1, ['solid']);
const HERO = ent('hero', 5, 9, 0.8, 1, ['vel', 'body']);

test('shove: a moving poly or round solid pushes what stands beside it as a box does', () => {
  // A pusher 2 by 2 on the floor, from x = 2, going right at 2 a second to x = 8. Its right side (the toe of the
  // wedge, whose slope faces the hero; the rightmost point of the ball, at the height of the hero's top) reaches
  // the hero at x = 5 when it is at 3, tick 30; after that the hero is 2 ahead of it: at tick 60 the pusher is at
  // 4 and the hero at 6, ... at tick 180 the pusher stops at 8, the hero at 10, and it goes back without him.
  const pushers: Record<string, string> = {
    'box wall (as today)': ent('wall', 2, 8, 2, 2, ['solid', 'vel', 'pace x 2 8 2']),
    wedge: ent('plow', 2, 8, 2, 2, ['solid', 'vel', 'poly 0,0,2,2,0,2', 'pace x 2 8 2']),
    ball: ent('ball', 2, 8, 2, 2, ['solid', 'vel', 'round', 'pace x 2 8 2']),
  };
  const ticks = [60, 90, 120, 180, 240], want = [6, 7, 8, 10, 10];
  cases({
    ...Object.fromEntries(Object.entries(pushers).map(([name, pusher]) => [name, () => {
      const s = film(G + FLOOR + pusher + HERO, ['hero'], 240).map((x) => x.hero);
      // Pushed along the floor, not lifted onto the slope or over the ball: y stays 9.
      const got = ticks.map((t) => `${s[t].x},${s[t].y}`);
      assert.ok(ticks.every((t, i) => Math.abs(s[t].x - want[i]) <= 0.002 && s[t].y === 9), `hero at ticks ${ticks.join(' ')}: ${got.join(' ')}, expected x ${want.join(' ')} and y 9`);
    }])),
    'a turned box in 3D': () => {
      // A gate 2 by 2 by 2 turned 45 degrees about y is a diamond in x, z: its tip is sqrt 2 from its middle, at
      // z = gate.z + 1 + 1.41421, and at x = 5, the middle of the hero's x 4.6 to 5.4. Going along z from 2 to 8 at
      // 2 a second, it pushes the hero along z ahead of the tip: hero.z = gate.z + 2.41422 (at tick 60 the gate is
      // at 4), and leaves him at 10.41422 when it turns back at 8 (tick 180).
      const s = film(G + ent3('floor', [0, 10, 0], [20, 1, 20], ['solid']) + ent3('gate', [4, 8, 2], [2, 2, 2], ['solid', 'vel', 'rot 45 axis=y', 'poly turned', 'pace z 2 8 2']) + ent3('hero', [4.6, 9, 6], [0.8, 1, 0.8], ['vel', 'body']), ['hero'], 240).map((x) => x.hero);
      const at = [60, 90, 120, 180, 240], wz = [6.41422, 7.41422, 8.41422, 10.41422, 10.41422];
      const got = at.map((t) => `${s[t].x},${s[t].y},${s[t].z}`);
      assert.ok(at.every((t, i) => Math.abs(s[t].z - wz[i]) <= 0.002 && s[t].x === 4.6 && s[t].y === 9), `hero at ticks ${at.join(' ')}: ${got.join(' ')}, expected z ${wz.join(' ')} at x 4.6, y 9`);
    },
  });
});

test('caught: a moving solid is stopped by what it cannot push out of its way, and turns back if it paces', () => {
  const STOP = ent('stop', 7, 8, 1, 2, ['solid']);
  cases({
    '(a) sideways, push_stop.kiln': () => {
      // The wall (1 wide) reaches the hero at x = 5 when it is at 4, and pushes him until his right side meets the
      // stop at 7: hero at 6.2, wall at 5.2, tick (5.2 - 2) * 30 = 96. There it can go no further and turns back:
      // at tick 150 it is at 5.2 - 54/30 = 3.4, or about that. Coming again, it is stopped at 5.2 again.
      const s = film(AUDIT('push_stop.kiln'), ['hero', 'wall'], 400);
      for (const { hero, wall } of s) assert.ok(wall.x + 1 <= hero.x + 1e-6 && hero.y === 9, `tick ${hero.tick}: wall at ${wall.x}, hero at ${hero.x},${hero.y}`);
      near(s[96].wall.x, 5.2, 'wall flush against the hero at tick 96', 0.002);
      near(s[96].hero.x, 6.2, 'hero against the stop at tick 96', 0.002);
      assert.ok(s[150].wall.x < 4, `turned back by tick 150: wall at ${s[150].wall.x}`);
    },
    '(b) up, a lift into a roof': () => {
      // The roof's underside is at y = 1. The lift (top at 6) carries the hero up at 2 a second; his head meets the
      // roof when he is at 1 and the lift at 2: 4 units, tick 120. It can go no further and turns back down, with
      // him on it: at tick 180 it is near 2 + 60/30 = 4.
      const s = film(G + ent('roof', 0, 0, 20, 1, ['solid']) + ent('lift', 4, 6, 3, 0.5, ['solid', 'vel', 'pace y 1.5 6 2']) + ent('hero', 5, 5, 0.8, 1, ['vel', 'body']), ['hero', 'lift'], 400);
      near(s[120].hero.y, 1, 'hero carried up to the roof at tick 120', 0.002);
      near(s[120].lift.y, 2, 'lift at tick 120', 0.002);
      for (const { hero, lift } of s) assert.ok(lift.y >= hero.y + 1 - 1e-6 && hero.y >= 1 - 1e-6, `tick ${hero.tick}: lift at ${lift.y}, hero at ${hero.y}`);
      const { hero, lift } = s[180];
      assert.ok(lift.y > 3 && Math.abs(hero.y - (lift.y - 1)) <= 0.002 && hero.ride === 'lift', `tick 180: lift at ${lift.y}, hero at ${hero.y} riding '${hero.ride}'`);
    },
    '(c) down, a press onto the hero': () => {
      // The press (3 by 1) comes down at 2 a second from y = 4; its underside reaches the hero's head at 9 when it
      // is at 8, tick 120. It turns back up there: at tick 150 it is near 8 - 30/30 = 7.
      const s = film(G + FLOOR + ent('press', 4, 4, 3, 1, ['solid', 'vel', 'pace y 4 8.5 2']) + HERO, ['hero', 'press'], 400);
      for (const { hero, press } of s) assert.ok(press.y + 1 <= hero.y + 1e-6 && hero.y === 9, `tick ${hero.tick}: press at ${press.y}, hero at ${hero.y}`);
      assert.ok(s[150].press.y < 7.5, `turned back by tick 150: press at ${s[150].press.y}`);
    },
    '(d) sideways, a wall with plain speed': () => {
      // As (a), without pace: stopped flush at 5.2 on tick 96, it loses its speed on x and stands there.
      const wall = ent('wall', 2, 8, 1, 2, ['vel 2 0', 'solid']);
      const s = film(G + FLOOR + wall + HERO + STOP, ['hero', 'wall'], 300);
      for (const { hero, wall: w } of s) assert.ok(w.x + 1 <= hero.x + 1e-6, `tick ${hero.tick}: wall at ${w.x}, hero at ${hero.x}`);
      near(s[200].wall.x, 5.2, 'wall at tick 200', 0.002);
      assert.equal(s[200].wall.vx, 0, 'wall speed on x at tick 200');
    },
    '(e) sideways, the wedge with the stop': () => {
      // The wedge of shove: its toe (x + 2) pushes the hero to the stop, hero at 6.2 and wedge at 4.2 (tick 66).
      const s = film(G + FLOOR + ent('plow', 2, 8, 2, 2, ['solid', 'vel', 'poly 0,0,2,2,0,2', 'pace x 2 8 2']) + HERO + STOP, ['hero', 'plow'], 400);
      for (const { hero, plow } of s) assert.ok(plow.x + 2 <= hero.x + 0.002 && hero.y === 9, `tick ${hero.tick}: wedge at ${plow.x}, hero at ${hero.x},${hero.y}`);
    },
    '(f) not caught: a hero who walks against the wall': () => {
      // As (a) without the stop, the hero walking left at 4 a second: the two meet at tick 20 (5 - 20/15 =
      // 3 + 20/30). The wall pushes him back the way he walks, nothing holds him, so it is not stopped: at ticks
      // 30, 60, 90, 120 it is at 3, 4, 5, 6 and he is flush against it, at wall.x + 1.
      const wall = ent('wall', 2, 8, 1, 2, ['vel', 'solid', 'pace x 2 8 2']);
      const s = film(G + FLOOR + wall + ent('hero', 5, 9, 0.8, 1, ['vel', 'body', 'ctrl 4 9']), ['hero', 'wall'], 120, '0 left down\n');
      const at = [30, 60, 90, 120];
      const got = at.map((t) => `${s[t].wall.x}/${s[t].hero.x}`);
      assert.ok(at.every((t, i) => Math.abs(s[t].wall.x - (3 + i)) <= 0.002 && Math.abs(s[t].hero.x - s[t].wall.x - 1) <= 0.002), `wall/hero x at ticks ${at.join(' ')}: ${got.join(' ')}, expected wall 3 4 5 6 and hero 1 ahead`);
    },
  });
});
