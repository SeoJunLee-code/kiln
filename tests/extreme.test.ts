// Long runs and extreme inputs: the state stays finite, integral (int32 fixed-point), deterministic and
// inside the world's edge (sim.ts `EDGE`, ±30000 units). Each test takes well under a few seconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ONE as F } from '../src/fx.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { Rng } from './propgen.ts';

const EDGE = 30000 * F;
const ent = (name: string, lines: string[]): string => [`entity ${name}`, ...lines.map((l) => `  ${l}`), ''].join('\n');
const num = (v: unknown): number => (v as number) / F;
const scene = (text: string): World => parseScene(text, 'extreme.kiln').world;

/** The first number in the state that is not an int32, or one of a position past the edge; null when there is none. */
function unsound(w: World): string | null {
  for (const [c, m] of w.comps) for (const [id, d] of m) for (const [k, v] of Object.entries(d)) {
    if (typeof v !== 'number') continue;
    if ((v | 0) !== v) return `tick ${w.tick}: ${w.names[id]}.${c}.${k} = ${v} is not an int32`;
    if (c === 'pos' && Math.abs(v) > EDGE) return `tick ${w.tick}: ${w.names[id]}.pos.${k} = ${num(v)} is past the edge`;
  }
  return null;
}

/** A room with a hero that walks and jumps on seeded input, a crate, a lift, a ball that bounces and a box with friction. */
function room(ticks: number, seed: number): { text: string; input: string } {
  const text = 'world hz=60 gravity=0,30\n'
    + ent('floor', ['pos 0 20', 'box 40 1', 'solid'])
    + ent('left', ['pos -1 -10', 'box 1 31', 'solid'])
    + ent('right', ['pos 40 -10', 'box 1 31', 'solid'])
    + ent('ledge', ['pos 8 16', 'box 6 0.5', 'solid'])
    + ent('step', ['pos 22 19', 'box 3 1', 'solid'])
    + ent('lift', ['pos 28 15', 'box 4 0.5', 'solid', 'vel', 'pace y 12 17 3'])
    + ent('crate', ['pos 18 19', 'box 1 1', 'solid', 'push'])
    + ent('ball', ['pos 5 2', 'box 1 1', 'vel 4 0', 'body', 'round', 'bounce 0.7'])
    + ent('slab', ['pos 34 5', 'box 1.5 1', 'vel -3 0', 'body', 'friction 3'])
    + ent('hero', ['pos 2 18', 'box 1 1', 'vel', 'body step=0.5', 'ctrl 6 jump=12']);
  const r = new Rng(seed), lines: string[] = [];
  for (let t = 0, held = new Set<string>(); t < ticks; t += 1 + r.int(40)) {
    const a = r.pick(['left', 'right', 'up', 'left', 'right']);
    lines.push(`${t} ${a} ${held.has(a) ? 'up' : 'down'}`);
    if (held.has(a)) held.delete(a); else held.add(a);
  }
  return { text, input: lines.map((l) => `${l}\n`).join('') };
}

test('a long run (20,000 ticks, seeded input) stays integral, inside the room and the same when run again', () => {
  const ticks = 20000, { text, input } = room(ticks, 7), script = parseInput(input);
  const run = (check: boolean): string[] => {
    const w = scene(text), seen: string[] = [];
    for (let t = 1; t <= ticks; t++) {
      step(w, script);
      if (t % 500) continue;
      seen.push(hash(w));
      if (!check) continue;
      const bad = unsound(w);
      assert.equal(bad, null, bad ?? '');
      // Nothing that moves gets out of the room: the walls are 1 unit thick and the floor is at 20.
      for (const name of ['hero', 'ball', 'slab', 'crate']) {
        const p = w.get(w.ids.get(name)!, 'pos')!;
        assert.ok(num(p.x) >= 0 && num(p.x) <= 40 && num(p.y) <= 20 && num(p.y) > -1000, `tick ${w.tick}: ${name} at ${num(p.x)}, ${num(p.y)}`);
      }
    }
    assert.equal(w.tick, ticks);
    return seen;
  };
  assert.deepEqual(run(false), run(true));
});

test('under extreme gravity a body falls to the edge and stops there: no NaN, no wrap, speed an int32', () => {
  // [gravity, where it starts, how many ticks]: 2000 down and up, and 32000, whose speed would pass
  // what an int32 holds about a second into its fall (it is held there instead).
  for (const [g, y0, ticks] of [[2000, 0, 3000], [-2000, 0, 3000], [32000, -30000, 600]]) {
    const w = scene(`world hz=60 gravity=0,${g}\n` + ent('a', [`pos 0 ${y0}`, 'box 1 1', 'vel', 'body'])), id = w.ids.get('a')!;
    let prev = y0 * F;
    for (let t = 0; t < ticks; t++) {
      step(w);
      const y = w.get(id, 'pos')!.y as number, vy = w.get(id, 'vel')!.y as number;
      assert.ok(Number.isFinite(vy) && (vy | 0) === vy && (y | 0) === y, `gravity ${g}, tick ${w.tick}: y ${y}, speed ${vy}`);
      assert.ok(g > 0 ? y >= prev : y <= prev, `gravity ${g}, tick ${w.tick}: y ${num(prev)} -> ${num(y)} turned back`);
      assert.ok(Math.abs(y) <= EDGE, `gravity ${g}, tick ${w.tick}: y ${num(y)} past the edge`);
      prev = y;
    }
    assert.equal(prev, Math.sign(g) * EDGE, `gravity ${g} ends at ${num(prev)}`);
    assert.equal(w.get(id, 'vel')!.y, 0, `gravity ${g}: a body at the edge has lost its speed outward`);
  }
});

test('at the edge a body with a box stops on the axis it hit, keeps moving on the others, and its box does not wrap', () => {
  // Falling (a 2 x 2 body) and sliding sideways along it; a moving solid and a box-less mover go there too.
  const w = scene('world hz=60 gravity=0,30\n'
    + ent('faller', ['pos 0 29990', 'box 2 2', 'vel 1 0', 'body'])
    + ent('slider', ['pos 29995 0', 'box 2 2', 'vel 100 0'])
    + ent('platform', ['pos 0 -29900', 'box 3 1', 'vel 0 -500', 'solid'])
    + ent('dot', ['pos -29999 0', 'vel -50 0']));
  const at = (name: string): Record<string, number> => w.get(w.ids.get(name)!, 'pos') as Record<string, number>;
  const vel = (name: string): Record<string, number> => w.get(w.ids.get(name)!, 'vel') as Record<string, number>;
  for (let t = 0; t < 300; t++) {
    step(w);
    assert.equal(unsound(w), null);
    const f = at('faller'), b = w.get(w.ids.get('faller')!, 'box')!;
    assert.ok(((f.y + (b.h as number)) | 0) === f.y + (b.h as number) && f.y + (b.h as number) > f.y, `tick ${w.tick}: the box's far side wrapped`);
  }
  assert.equal(at('faller').y, EDGE);
  assert.equal(vel('faller').y, 0);
  assert.equal(vel('faller').x, F, 'the speed along the edge is kept');
  assert.equal(at('faller').x, 5 * F, 'and it goes on along it (5 s at 1 unit a second)');
  assert.deepEqual([at('slider').x, vel('slider').x], [EDGE, 0]);
  assert.deepEqual([at('platform').y, vel('platform').y], [-EDGE, 0]);
  assert.deepEqual([at('dot').x, vel('dot').x], [-EDGE, 0]);
});

test('300 bodies fall onto a floor in 600 ticks and all come to rest on it', () => {
  let text = 'world hz=60 gravity=0,30\n' + ent('floor', ['pos -60 20', 'box 160 1', 'solid']);
  for (let i = 0; i < 300; i++) text += ent(`b${i}`, [`pos ${(i % 30) * 1.25} ${Math.floor(i / 30) * 1.5}`, 'box 0.5 0.5', `vel ${(i % 7) - 3} 0`, 'body', ...(i % 3 ? [] : ['friction 6'])]);
  const w = scene(text);
  for (let t = 0; t < 600; t++) step(w);
  assert.equal(w.tick, 600);
  assert.equal(unsound(w), null);
  for (let i = 0; i < 300; i++) {
    const id = w.ids.get(`b${i}`)!, p = w.get(id, 'pos')!, v = w.get(id, 'vel')!, body = w.get(id, 'body')!;
    // On the floor's top exactly, on the ground and not falling; within the floor's width.
    assert.deepEqual([num(p.y), body.grounded, v.y], [19.5, 1, 0], `b${i} at ${num(p.x)}, ${num(p.y)}`);
  }
});

test('at hz=1 and hz=144 a scene advances, lands on the floor exactly and stays integral', () => {
  for (const hz of [1, 144]) {
    const w = scene(`world hz=${hz} gravity=0,30\n`
      + ent('floor', ['pos -50 10', 'box 100 1', 'solid'])
      + ent('a', ['pos 0 0', 'box 1 1', 'vel 2 0', 'body'])
      + ent('hero', ['pos 3 9', 'box 1 1', 'vel', 'body', 'ctrl 5 jump=10']));
    const script = parseInput(`0 right down\n${hz} up down\n${hz + 1} up up\n${3 * hz} right up\n`);
    for (let t = 0; t < 5 * hz; t++) { step(w, script); assert.equal(unsound(w), null); }
    assert.equal(w.tick, 5 * hz);
    const a = w.get(w.ids.get('a')!, 'pos')!, hero = w.get(w.ids.get('hero')!, 'pos')!;
    // However long a tick, the fall is swept: it lands on top of the floor, not inside or through it.
    assert.equal(num(a.y), 9, `hz ${hz}: a at y ${num(a.y)}`);
    assert.equal(num(hero.y), 9, `hz ${hz}: hero at y ${num(hero.y)}`);
    assert.ok(num(a.x) > 0 && num(hero.x) > 3, `hz ${hz}: they moved`);
  }
});
