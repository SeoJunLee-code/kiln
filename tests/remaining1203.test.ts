// What was left over on 2026-12-03: three levels `solve` gave up on, a body that begins on a
// sinking lift, moving outlines that push, a turntable that carries, and a zone that stands turned.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { fmtFx } from '../src/fx.ts';
import { run } from '../src/run.ts';

const path = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const AUDIT = (name: string): string => readFileSync(path(`tests/fixtures/audit-2026-12-01/${name}`), 'utf8');
const rapier = existsSync(path('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

/** Fields of entities (NAME.COMP.FIELD) at every tick of a run, from tick 0, joined by commas. */
const track = (scene: string, paths: string[], ticks: number, input?: string): string[] => {
  const out: string[] = [];
  run(scene, {
    input, ticks, each: (w) => {
      out.push(paths.map((p) => {
        const [name, comp, field] = p.split('.'), v = w.get(w.ids.get(name)!, comp)?.[field];
        return typeof v === 'number' && comp !== 'body' ? fmtFx(v) : String(v);
      }).join(','));
    },
  });
  return out;
};

// --- solve ---

/**
 * Solve with the default options (a time limit only), replay the answer, and say how many states it took.
 * The budget (seconds) is a ceiling for a slow machine, not a measure of cost: a 3D walker is searched
 * with holds of 20, 10 and 5 ticks, and the first pass, which finds these levels, gets a quarter of it.
 * What guards the cost of the search is the bound on states each test asserts.
 */
async function solved(file: string, budget: number): Promise<number> {
  const s = await command('solve', { file, budget });
  assert.equal(s.code, 0, s.text.split('\n')[0]);
  const lines = s.text.trimEnd().split('\n');
  const r = await command('test', { file, input: lines.slice(0, -1).join('\n') + '\n' });
  assert.equal(r.code, 0, r.text);
  return Number(/states=(\d+)/.exec(lines.at(-1)!)![1]);
}

// Before, nothing pulled the hero to the dart: the trigger waits for the dart, and the dart
// stays where it is until it is shoved. 200,000 states, none past tick 5.
test('solve: a crate a trigger waits for is gone to first (alley)', async () => {
  const file = path('examples/alley.kiln');
  const s = await command('solve', { file, budget: 20 });
  assert.equal(s.code, 0, s.text.split('\n')[0]);
  const lines = s.text.trimEnd().split('\n'), states = Number(/states=(\d+)/.exec(lines.at(-1)!)![1]);
  assert.ok(states < 5000, `${states} states`);
  // The goal is the event. (The scene also says where the dart lies at tick 600, to the last
  // digit: an `at` line is not searched for, and the answer leaves the dart 0.004 short of it.)
  const r = run(readFileSync(file, 'utf8'), { input: lines.slice(0, -1).join('\n') + '\n', file });
  assert.ok(r.world.events.some((e) => e.name === 'docked'), 'the dart is docked');
});

// Before, the hero ran past the crate to the foot of the ledge (the cell beside a way counted
// as on it, whatever its height) and jumped there until the time was up.
test('solve 3D: a crate is shoved to a ledge too high to jump and climbed (e_crate)', { skip: rapier }, async () => {
  const states = await solved(path('tests/fixtures/audit-2026-12-01/e_crate.kiln'), 120);
  assert.ok(states < 5000, `${states} states`);
});

test('solve 3D: the Standard game, level 2 (a lift to ride, then a crate to shove and climb)', { skip: rapier }, async () => {
  const states = await solved(path('proof/standard/game/level2.kiln'), 200);
  assert.ok(states < 20000, `${states} states`);
});

// --- a body that begins on a sinking lift ---

test('lift: a body that begins on a sinking lift rides it from the first tick', () => {
  // Before: in the air for 11 ticks, until its fall caught up with the lift.
  const g = track(AUDIT('lift_down.kiln'), ['hero.body.grounded', 'hero.body.ride'], 60);
  assert.deepEqual([...new Set(g.slice(1))], ['1,lift'], g.join(' '));
  // It stays on the lift's top all the way: the lift is 0.5 lower at tick 10, and so is the hero.
  const y = track(AUDIT('lift_down.kiln'), ['hero.pos.y', 'lift.pos.y'], 10)[10].split(',').map(Number);
  assert.deepEqual(y, [-0.5, 0.5]);
  // One that begins above the lift, not on it, still falls to it.
  const above = track(AUDIT('lift_down.kiln').replace('pos 3 -1 0', 'pos 3 -1.5 0'), ['hero.body.grounded'], 30);
  assert.equal(above[1], '0');
  assert.equal(above[30], '1');
});

// --- moving outlines push ---

const PUSH = (outline: string, box = '1 2'): string => `world hz=60 gravity=0,30
entity floor
  pos 0 10 0
  box 20 1
  solid
entity wall
  pos 2 8
  box ${box}
  vel
  solid
  ${outline}
  pace x 2 8 2
entity hero
  pos 5 9
  box 0.8 1
  vel
  body
`;

test('push: a moving poly or round solid pushes a body ahead of it, as a box does', () => {
  const at = (scene: string, ticks: number[]): string[] => {
    const t = track(scene, ['hero.pos.x', 'hero.pos.y'], 240);
    return ticks.map((n) => t[n]);
  };
  // A polygon that fills its box, as the box of `push_side` does (before: the hero stayed at 5).
  assert.deepEqual(at(PUSH('poly 0,0,1,0,1,2,0,2'), [60, 90, 120, 180, 240]), ['5,9', '6,9', '7,9', '9,9', '9,9']);
  // A wedge whose upright side leads.
  assert.deepEqual(at(PUSH('poly 0,0,1,2,0,2'), [60, 90, 120, 180, 240]), ['5,9', '6,9', '7,9', '9,9', '9,9']);
  // A disc two wide: its rim at the height of its middle is what meets the hero's top corner.
  assert.deepEqual(at(PUSH('round', '2 2'), [30, 60, 90, 120, 180]), ['5,9', '6,9', '7,9', '8,9', '10,9']);
  // Held against a wall behind it, the body stays on the floor and the outline stops against it.
  const held = at(PUSH('poly 0,0,1,0,1,2,0,2') + 'entity stop\n  pos 7 8\n  box 1 2\n  solid\n', [90, 120, 150, 180]);
  assert.deepEqual(held, ['6,9', '6.2,9', '6.2,9', '6.2,9']);
});

// Caught between a moving solid and a wall. Before 2026-12-03 the body was left where it was held
// and the solid went on through it; under a roof the lift that rose under the body even put it back
// on its top every tick, into the roof (y 3.03 where the roof is 3 to 4). Now a moving solid that
// cannot push a body out of its way stops where the two touch, and one that paces turns back.
test('push: a moving solid stops at what is caught between it and a wall, and a pacer turns back', () => {
  // Against a wall of tiles at x = 7: the wall (1 wide) pushes the hero to 6.2 and stops flush at 5.2
  // (tick 96), then goes back; it never overlaps him.
  const tiles = track(PUSH('tag wall') + 'entity map\n  pos 7 8\n  tiles 1 #\n    #\n    #\n', ['hero.pos.x', 'hero.pos.y', 'wall.pos.x'], 180).map((s) => s.split(',').map(Number));
  assert.deepEqual([90, 120, 150, 180].map((n) => tiles[n].slice(0, 2).join()), ['6,9', '6.2,9', '6.2,9', '6.2,9']);
  assert.ok(tiles.every(([x, , wx]) => wx + 1 <= x + 1e-6), 'the wall never overlaps the hero');
  assert.ok(Math.abs(Math.max(...tiles.map((t) => t[2])) - 5.2) <= 0.002 && tiles[180][2] < 4, `the wall stops flush at 5.2 and turns back: at tick 180 it is at ${tiles[180][2]}`);
  const up = `world hz=60 gravity=0,30
entity lift
  pos 0 10 0
  box 4 1
  solid
  vel
  pace y 4 10 2
entity roof
  pos 0 3 0
  box 4 1
  solid
entity hero
  pos 1 9
  box 0.8 1
  vel
  body
`;
  const t = track(up, ['hero.pos.y', 'lift.pos.y', 'hero.body.ride'], 460), y = t.map((s) => s.split(',').slice(0, 2).map(Number));
  // The lift carries the hero up at 2 a second until his head meets the roof's underside at 4: hero at 4,
  // lift at 5, after 5 units, tick 150. It can go no further, so it stops there, flush, and turns back
  // down with him on it: on tick 151 it stands, then goes down 1/30 a tick (at tick 180, 29 ticks later,
  // 5.96667). At 10 it turns up again (tick 301) and is stopped at 5 again (tick 451).
  assert.deepEqual([60, 150, 151, 180, 451].map((n) => t[n]), ['7,8,lift', '4,5,lift', '4,5,lift', '4.96667,5.96667,lift', '4,5,lift']);
  for (let n = 1; n < t.length; n++) {
    const [hy, ly] = y[n];
    assert.ok(hy >= 4 - 1e-6, `tick ${n}: hero at ${hy}, into the roof`);
    assert.ok(ly >= 5 - 1e-6 && Math.abs(hy + 1 - ly) <= 1e-6 && t[n].endsWith(',lift'), `tick ${n}: hero at ${hy}, lift at ${ly}: the lift is never into him, and he rides it all the way`);
  }
});

// --- a turntable carries what stands on it ---

const TABLE = (more: string): string => `world hz=60 gravity=0,30
entity table
  pos 0 0 0
  box 6 1 6
  solid
  rot 0 spin=90 axis=y
${more}entity hero
  pos 4.6 -1 2.6
  box 0.8 1 0.8
  vel
  body
`;

test('turntable: a solid that stands turned and spins about y takes its rider round with it', () => {
  const t = track(TABLE('  poly turned\n'), ['hero.pos.x', 'hero.pos.z', 'hero.body.ride'], 241).map((s) => s.split(','));
  const off = (n: number): number[] => [Number(t[n][0]) + 0.4 - 3, Number(t[n][1]) + 0.4 - 3];
  const near = (got: number[], want: number[], what: string): void => assert.ok(Math.abs(got[0] - want[0]) < 0.01 && Math.abs(got[1] - want[1]) < 0.01, `${what}: ${got} for ${want}`);
  // It lands on tick 1 and is carried from tick 2: a quarter turn of the table is 60 ticks.
  // (x, z) from the middle of the table: (2, 0), then round as the table is drawn turning.
  near(off(1), [2, 0], 'at the start');
  near(off(61), [0, -2], 'a quarter turn');
  near(off(121), [-2, 0], 'half a turn');
  near(off(241), [2, 0], 'all the way round, where it began');
  assert.equal(t[241][2], 'table');
  // (Before: it stood at (2, 0) while the table turned under it.) Since 2026-12-16 a table with no `poly turned`
  // that a rot turns is met turned all the same, and carries its rider round the same way.
  const plain = track(TABLE(''), ['hero.pos.x', 'hero.pos.z', 'hero.body.ride'], 241).map((s) => s.split(','));
  assert.deepEqual(plain[241], t[241]);
});

// --- a zone that stands turned ---

test('trigger: a zone with rot and poly turned is met as it stands turned', () => {
  // A strip 10 by 1 with its middle at (5, 5), turned 45 degrees: it runs from (1.5, 1.5) to (8.5, 8.5).
  const heard = (x: number, y: number, more = '  rot 45\n  poly turned\n'): string => {
    const r = run(`world hz=60\nentity zone\n  pos 0 4.5\n  box 10 1\n${more}  trigger hero hit\nentity hero\n  pos ${x} ${y}\n  box 0.5 0.5\n  vel\n`, { ticks: 2 });
    return r.world.events.map((e) => e.name).join();
  };
  assert.equal(heard(4.75, 4.75), 'hit', 'the middle');
  assert.equal(heard(7.5, 7.5), 'hit', 'on the strip, outside the box as written (before: nothing)');
  assert.equal(heard(1.6, 1.6), 'hit', 'its other end');
  assert.equal(heard(8, 4.75), '', 'in the box as written, off the strip (before: hit)');
  assert.equal(heard(2, 7), '', 'beside it');
  // Without rot it is the box as written; with rot alone (2026-12-16) it is turned as with poly turned.
  for (const more of ['  poly turned\n', '']) {
    assert.equal(heard(8, 4.75, more), 'hit', more);
    assert.equal(heard(7.5, 7.5, more), '', more);
  }
  assert.deepEqual([heard(8, 4.75, '  rot 45\n'), heard(7.5, 7.5, '  rot 45\n')], ['', 'hit']);
});
