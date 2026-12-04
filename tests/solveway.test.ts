// `solve` knows the way in 3D as in 2D, and reads what the scene says opens a door: a search
// that the straight line sent to a shut door for tens of thousands of states goes to the key.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const physics = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

async function solved(scene: string, stepTicks?: number): Promise<number> {
  const s = await command('solve', { scene, stepTicks });
  assert.equal(s.code, 0, s.text);
  const lines = s.text.trimEnd().split('\n');
  const r = await command('test', { scene, input: lines.slice(0, -1).join('\n') + '\n' });
  assert.equal(r.code, 0, r.text);
  return Number(/states=(\d+)/.exec(lines[lines.length - 1])![1]);
}

// The exit is in a room whose only door is far from its key, and nearer in a straight line
// than the key is.
const ROOMS = `    ##############################
    #@...........#...............#
    #............#...............#
    #............#.......g.......#
    #............#...............#
    #............#..##########...#
    #............#..#........#...#
    #............#..#...E....#...#
    #............#..#........#...#
    #............#..#........#...#
    #............#..####D#####...#
    #............#...............#
    #............#############...#
    #............................#
    #.......g....................#
    #............................#
    #...k........................#
    ##############################
`;
const flat = (key: string, more = ''): string => `world hz=60
prefab hero
  box 0.8 0.8
  vel
  ctrl 4
prefab g
  box 0.5 0.5
  tag gem
  trigger hero gem despawn-self
prefab key
  box 0.5 0.5
  ${key}
prefab door
  box 1 1
  solid
prefab exit
  box 0.8 0.8
  trigger hero win
${more}entity map
  pos 0 0
  tiles spawn=@:hero,k:key,D:door,E:exit,g:g
${ROOMS}expect gone #gem by 6000
expect event win by 6000
`;
const floorPlan = `world hz=60 gravity=0,30
prefab hero
  box 0.8 1 0.8
  vel
  body
  ctrl 4 0 xz
prefab g
  box 0.5 0.5 0.5
  tag gem
  trigger hero gem despawn-self
prefab key
  box 0.5 0.5 0.5
  trigger hero key despawn-self+despawn:door
prefab door
  box 1 1 1
  solid
prefab exit
  box 0.8 1 0.8
  trigger hero win
entity floor
  pos 0 0 0
  box 30 1 18
  solid
entity map
  pos 0 -1 0
  tiles plane=xz spawn=@:hero,k:key,D:door,E:exit,g:g
${ROOMS}expect gone #gem by 6000
expect event win by 6000
`;

test('solve: a shut door pulls toward the key that opens it', async () => {
  // 65,594 states before the search read the key's action.
  const states = await solved(flat('trigger hero key despawn-self+despawn:door'));
  assert.ok(states < 6_000, `states ${states}`);
});

test('solve: the key may open the door through a `when` line or a tally', async () => {
  const byWhen = await solved(flat('trigger hero key despawn-self', 'entity rule\n  when key despawn:door\n'));
  assert.ok(byWhen < 6_000, `when: states ${byWhen}`);
  const byTally = await solved(flat('trigger hero key despawn-self', 'entity rule\n  tally key hit=1 then=open\n  when open despawn:door\n'));
  assert.ok(byTally < 6_000, `tally: states ${byTally}`);
});

test('solve: a 3D floor plan is walked round its walls, the floor under the feet is not one', async () => {
  // 79,277 states while distance in 3D was a straight line.
  const states = await solved(floorPlan);
  assert.ok(states < 6_000, `states ${states}`);
});

test('solve: a key behind another door: the search goes for the first key first', async () => {
  const scene = `world hz=60
prefab hero
  box 0.8 0.8
  vel
  ctrl 4
entity red
  pos 1.2 5.2
  box 0.5 0.5
  trigger hero red despawn-self+despawn:reddoor
entity blue
  pos 19.2 5.2
  box 0.5 0.5
  trigger hero blue despawn-self+despawn:bluedoor
entity reddoor
  pos 12 5
  box 1 1
  solid
entity bluedoor
  pos 10 3
  box 1 1
  solid
entity exit
  pos 10.1 1.1
  box 0.8 0.8
  trigger hero win
entity map
  pos 0 0
  tiles spawn=@:hero
    #####################
    #......#.....#......#
    #......#.....#......#
    #......###.###......#
    #...........#.......#
    #.........@.........#
    #...........#.......#
    #####################
expect event win by 6000
`;
  // The exit's room opens with the blue key; the blue key's side opens with the red one.
  const states = await solved(scene);
  assert.ok(states < 8_000, `states ${states}`);
});

test('solve: 3D walls made of boxes, no map: the way goes round them', async () => {
  const scene = `world hz=60 gravity=0,30
entity hero
  pos 1 -1 1
  box 0.8 1 0.8
  vel
  body
  ctrl 4 0 xz
entity floor
  pos 0 0 0
  box 20 1 12
  solid
entity wall1
  pos 6 -2 0
  box 0.4 2 9
  solid
entity wall2
  pos 12 -2 3
  box 0.4 2 9
  solid
entity exit
  pos 18 -1 1
  box 1 1 1
  trigger hero win
entity pit
  pos -5 5 -5
  box 30 1 22
  trigger hero fell
expect event win by 3000
expect never hero pit
`;
  const states = await solved(scene);
  assert.ok(states < 1_500, `states ${states}`);
});

test('solve: when the walls are why, the failure says so; a door with a key is not that', async () => {
  const shut = (extra: string): string => 'entity map\n  pos 0 0\n  tiles\n    #######\n    #..#..#\n    #######\n' +
    'entity hero\n  pos 1.1 1.1\n  box 0.8 0.8\n  vel\n  ctrl 4\n' +
    'entity gem\n  pos 5.2 1.2\n  box 0.5 0.5\n  trigger hero gem despawn-self\n' + extra +
    'expect gone gem by 120\n';
  const r = await command('solve', { scene: shut('') });
  assert.equal(r.code, 1);
  assert.match(r.text, /still open: gone gem by 120.*; the walls leave no way to gem, and no trigger in the scene takes one of them away/);
  // A button could open it, which the search does not walk to: nothing is claimed about triggers then either way.
  const far = await command('solve', { scene: shut('entity key\n  pos 2.2 1.2\n  box 0.3 0.3\n  trigger hero key despawn:nothing\n') });
  assert.match(far.text, /the walls leave no way to gem/);
});

test('solve: two doors in a row, a key for each: both keys are fetched', async () => {
  const scene = `world hz=60
prefab hero
  box 0.8 0.8
  vel
  ctrl 4
entity k1
  pos 1.2 5.2
  box 0.5 0.5
  trigger hero k1 despawn-self+despawn:d1
entity k2
  pos 1.2 1.2
  box 0.5 0.5
  trigger hero k2 despawn-self+despawn:d2
entity d1
  pos 14 3
  box 1 1
  solid
entity d2
  pos 16 3
  box 1 1
  solid
entity exit
  pos 18.1 3.1
  box 0.8 0.8
  trigger hero win
entity map
  pos 0 0
  tiles spawn=@:hero
    ####################
    #............#######
    #............#######
    #.....@............#
    #............#######
    #............#######
    ####################
expect event win by 6000
`;
  const states = await solved(scene);
  assert.ok(states < 6_000, `states ${states}`);
});

// A ball the keys push, on an L of floor over a pit, no walls. Three agents built this level
// for a 3D spec; `solve` gave up on two of them after 60 seconds while it held keys for 5 ticks.
const track = `world hz=60 gravity=0,20,0 physics=rapier
entity ball
  pos -0.5 -1 -0.5
  box 1 1 1
  rigid shape=ball friction=0.8 damp=0.7 spin=0.7
  drive 6 plane=xz top=6
entity floor1
  pos -3 0 -16
  box 6 1 19
  solid
entity floor2
  pos 3 0 -16
  box 16 1 6
  solid
entity goal
  pos 15 -0.15 -15
  box 3.5 0.16 4
  trigger ball win load:won.kiln
entity pit
  pos -100 8 -120
  box 200 4 200
  trigger ball fell
expect event win by 900
expect count fell == 0 at 900
`;

test('solve: a rolled ball is steered with long holds first, and stays on its floor', { timeout: 120000 }, async () => {
  const states = await solved(track);
  assert.ok(states < 2_000, `states ${states}`);
});

test('solve: a 3D failure is drawn from above, and a pit under everything does not fill the picture', { timeout: 120000 }, async () => {
  const r = await command('solve', { scene: track.replace('box 16 1 6', 'box 5 1 6'), budget: 4 });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /holding keys for 20, 10 and 5 ticks/);
  assert.match(r.text, /^furthest attempt, tick \d+, from above:$/m);
  const rows = r.text.split('\n').filter((l) => /^[.#pbg@]+$/.test(l));
  assert.ok(rows.length > 5 && rows.length < 40 && rows.every((l) => l.length < 40), r.text);
});

// Two bends and edges to fall off. With short holds the search saw only where the ball was, not
// that a ball rolling at an edge faster than it can brake is as good as over it: it tried every
// way of falling first, and with holds of 5 ticks gave up after 40 s and 30,314 states. Now a
// rolled ball is looked up where it would come to rest with the keys held against it.
// Measured on 2026-11-30: 480 states with holds of 5, 273 with 10, 262 without --step.
const bends = `world hz=60 gravity=0,20 physics=rapier
entity f1
  pos -2 1 -2
  box 4 1 10
  solid
entity f2
  pos -2 1 -6
  box 14 1 4
  solid
entity f3
  pos 8 1 -16
  box 4 1 10
  solid
entity f4
  pos -6 1 -20
  box 18 1 4
  solid
entity w1
  pos 2 0 -2
  box 0.5 1 4
  solid
entity ball
  pos -0.4 0.2 6
  box 0.8 0.8 0.8
  rigid ball damp=0.4 spin=0.4
  drive 14 top=7
entity g1
  pos 9.5 0.3 -4.5
  box 0.5 0.5 0.5
  trigger ball gem despawn-self
entity g2
  pos 9.5 0.3 -14
  box 0.5 0.5 0.5
  trigger ball gem despawn-self
entity goal
  pos -5 0 -19
  box 2 1 2
  trigger ball win despawn-other
entity pit
  pos -60 8 -60
  box 120 1 120
  trigger ball fell
entity score
  tally gem 0 1
expect gone g1 by 1500
expect gone g2 by 1500
expect event win by 1800
expect count fell == 0 at 1800
`;

test('solve: a rolled ball with short holds is looked up where it would stop, so edges do not swallow the search', { skip: physics, timeout: 120000 }, async () => {
  const short = await solved(bends, 5);
  assert.ok(short < 2_500, `holds of 5: states ${short}`);
  // Before, 2,399.
  const mid = await solved(bends, 10);
  assert.ok(mid < 1_500, `holds of 10: states ${mid}`);
  const own = await solved(bends);
  assert.ok(own < 1_500, `without --step: states ${own}`);
});

test('solve: a rolled ball that is not solved is not sent to --step', { skip: physics, timeout: 120000 }, async () => {
  const cut = track.replace('box 16 1 6', 'box 5 1 6');
  const chosen = await command('solve', { scene: cut, stepTicks: 5, budget: 2 });
  assert.equal(chosen.code, 1, chosen.text);
  assert.doesNotMatch(chosen.text, /coarser/);
  assert.match(chosen.text, /without --step a rolled ball is tried with holds of 20, 10 and 5 ticks/);
  const own = await command('solve', { scene: cut, budget: 2 });
  assert.equal(own.code, 1, own.text);
  assert.doesNotMatch(own.text, /--step|coarser/);
});

// 3D jumping levels (2026-12-02): a walker on x/z gets holds of 20, 10 and 5 ticks and a way
// that knows heights and jumps, so these solve with the default options in a few hundred
// states. Before, the stairs alone gave up after 200,000.
const fixture = (p: string): string => fileURLToPath(new URL(`./fixtures/audit-2026-12-01/${p}`, import.meta.url));
for (const [name, file] of [['a stair to climb', fixture('b_nogem.kiln')], ['a gem on a tower reached by a stair behind the hero', fixture('b_tower.kiln')], ['the Standard game, level 1', fileURLToPath(new URL('../proof/standard/game/level1.kiln', import.meta.url))]]) {
  test(`solve 3D: ${name} is solved with the default options`, async () => {
    const s = await command('solve', { file, budget: 10 });
    assert.equal(s.code, 0, s.text);
    const lines = s.text.trimEnd().split('\n'), states = Number(/states=(\d+)/.exec(lines.at(-1)!)![1]);
    assert.ok(states < 5000, `${states} states`);
    const r = await command('test', { file, input: lines.slice(0, -1).join('\n') + '\n' });
    assert.equal(r.code, 0, r.text);
  });
}

// A trigger that waits for something pushed (2026-12-03): in alley the hero has to shove the dart into the notch
// (`expect event docked`), and the search did not know that the hero must get to the dart first; it gave up
// after 200,000 states. Now such a goal pulls the steered entity to the pushed thing, as `reach` of a crate does.
// Measured on 2026-12-03: 510 states.
test('solve: alley, whose trigger waits for a crate the hero shoves, is solved in a few hundred states', { timeout: 120000 }, async () => {
  const file = fileURLToPath(new URL('../examples/alley.kiln', import.meta.url));
  const s = await command('solve', { file, maxStates: 5000, budget: 60 });
  assert.equal(s.code, 0, s.text);
  const lines = s.text.trimEnd().split('\n'), states = Number(/states=(\d+)/.exec(lines.at(-1)!)![1]);
  assert.ok(states < 1_500, `${states} states`);
  const r = await command('test', { file, input: lines.slice(0, -1).join('\n') + '\n' });
  assert.match(r.text, /^pass \S+alley\.kiln:\d+ event docked by 600/m, r.text);
});

// Found 2026-12-03: the input solve gives lets go of the keys on the tick the dart is docked (370), and the dart
// stops at x 20.49612, so the scene's own `expect at 600 dart.pos.x == 20.5` fails on it while solve says solved.
// Since solve keeps `at` lines (a run that meets the goals is played on to the last tick a line reads) it passes.
test('solve: what alley is solved with passes every expect of alley', { timeout: 120000 }, async () => {
  const file = fileURLToPath(new URL('../examples/alley.kiln', import.meta.url));
  const s = await command('solve', { file, maxStates: 5000, budget: 60 });
  const r = await command('test', { file, input: s.text.trimEnd().split('\n').slice(0, -1).join('\n') + '\n' });
  assert.equal(r.code, 0, r.text);
});
