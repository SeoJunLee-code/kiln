// What src/solve.ts gained on 2026-12-03 (BORROW rows 4 and 25): buttons on the screen are
// pressed, the way-finding grid knows outlines, a plan whose ways can run apart (solvePlan,
// solveTry, solvePick), and rounds of states instead of seconds. The numbers are those its
// author measured; a change that moves them is one to look at.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { solve, solvePick, solvePlan, solveTry } from '../src/solve.ts';
import type { SolveOptions, SolveResult } from '../src/solve.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const fixture = (name: string): string => root(`tests/fixtures/solve/${name}`);
const solved = (file: string, opts: SolveOptions = {}): SolveResult => solve(readFileSync(file, 'utf8'), { file, ...opts });

test('solve: a button on the screen is tapped when it does something, and not when it does nothing', async () => {
  const door = await command('solve', { file: fixture('tap-door.kiln') });
  assert.equal(door.code, 0, door.text);
  assert.equal(door.text.split('\n')[0], '0 lever tap', 'the button that opens the door, first');
  assert.ok(+/states=(\d+)/.exec(door.text)![1] < 500, door.text);
  const input = door.text.trimEnd().split('\n').slice(0, -1).join('\n') + '\n';
  assert.equal((await command('test', { file: fixture('tap-door.kiln'), input })).code, 0, 'the answer passes test');
  const title = solved(fixture('tap-title.kiln'));
  assert.equal(title.ok, true, title.note);
  assert.equal(title.input, '0 start tap\n');
  // Buttons nothing answers are not pressed: the search is the one it would be without them.
  const idle = solved(fixture('tap-idle.kiln'));
  assert.equal(idle.ok, true, idle.note);
  assert.doesNotMatch(idle.input, /tap/);
  assert.equal(idle.states, 109);
});

test('solve: a button a script makes later is tapped once it is one, and the input that does so passes test', async () => {
  // Before, only the buttons the scene began with were tapped: the search gave up after 24,685 states.
  const late = await command('solve', { file: fixture('tap-late.kiln') });
  assert.equal(late.code, 0, late.text);
  assert.match(late.text, /^(3[0-9]|[4-9]\d|1\d\d) bell tap$/m, 'tapped at tick 30 or after, when it is a button');
  assert.match(late.text, /states=922\b/);
  const input = late.text.trimEnd().split('\n').slice(0, -1).join('\n') + '\n';
  assert.equal((await command('test', { file: fixture('tap-late.kiln'), input })).code, 0, 'the answer passes test');
});

test('solve: a button a script makes under a name the scene does not begin with is tapped by that name, and test replays it', async () => {
  // Before, a name the scene did not begin with was not one an input could tap: the search gave up after 24,685 states.
  const made = await command('solve', { file: fixture('tap-new.kiln') });
  assert.equal(made.code, 0, made.text);
  assert.match(made.text, /^(3[0-9]|[4-9]\d|1\d\d) gong tap$/m, 'tapped at tick 30 or after, once the script has made it');
  assert.match(made.text, /states=922\b/);
  const input = made.text.trimEnd().split('\n').slice(0, -1).join('\n') + '\n';
  const replay = await command('test', { file: fixture('tap-new.kiln'), input });
  assert.equal(replay.code, 0, replay.text);
  // The same answer in one thread and in three (the script is loaded again in each worker).
  for (const threads of [1, 3]) {
    const t = await command('solve', { file: fixture('tap-new.kiln'), threads });
    assert.equal(t.text.trimEnd().split('\n').slice(0, -1).join('\n') + '\n', input, `${threads} threads`);
  }
});

test('test: with a script, a tap of a name the scene does not begin with is checked at its tick (K201)', async () => {
  const at = async (input: string) => (await command('test', { file: fixture('tap-new.kiln'), input })).text;
  // Before tick 30 there is no gong yet; a name nothing ever has is never one.
  assert.match(await at('\n10 gong tap\n'), /^E K201 input:2 input taps 'gong' at tick 10, which is not an entity with 'button' then \(hint: the scene has no button at tick 10\)$/m);
  assert.match(await at('40 gongg tap\n'), /^E K201 input:1 input taps 'gongg' at tick 40, which is not an entity with 'button' then \(hint: did you mean 'gong'\?\)$/m);
  assert.match(await at('40 gong tap\n'), /^ok /m);
  // An expect of the input's own keeps its line: the tap's line is the line in the file.
  assert.match(await at('expect event rung by 9\n5 bell tap\n'), /K201 input:2 .*'bell' at tick 5/);
});

test('solve: goals that come by themselves are not pulled towards, and steep slopes are walked up from their foot', () => {
  // turnstile: a bolt that flies and a puck that is swept in are goals no key brings nearer; ranked as if they were
  // the search ran out of 200,000 states.
  const turn = solved(root('examples/turnstile.kiln'));
  assert.equal(turn.ok, true, turn.note);
  assert.equal(turn.states, 356);
  // A ramp twice as steep as island3d's, whose first cell of the grid is higher than the hero steps up.
  const steep = solved(fixture('steep3d.kiln'));
  assert.equal(steep.ok, true, steep.note);
  assert.ok(steep.states < 500, `steep3d: ${steep.states} states`);
});

test('solve: the way-finding grid knows outlines: a corner a slanted solid leaves free is a way', () => {
  const notch = solved(fixture('notch.kiln'));
  assert.equal(notch.ok, true, notch.note);
  assert.ok(notch.states < 1000, `notch: ${notch.states} states (5,882 when the grid took the outline for its box)`);
  // 3D: a ramp is the way up onto a deck, though as a box it is a block as high as the deck.
  const island = solved(fixture('island3d.kiln'));
  assert.equal(island.ok, true, island.note);
  assert.ok(island.states < 500, `island3d: ${island.states} states (8,519 before)`);
  const slant = solved(fixture('slant3d.kiln'));
  assert.equal(slant.ok, true, slant.note);
});

test('solve: the ways picked in any order of finishing give what solve gives', { timeout: 60000 }, () => {
  // Every order the three ways could finish in. A way that what is known has made needless is
  // not run (a thread would have been stopped), as solveInThreads does.
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const name of ['proof/standard/game/level1.kiln', 'examples/arena3d.kiln', 'examples/crypt3d.kiln', 'tests/fixtures/solve/island3d.kiln']) {
    const file = root(name), text = readFileSync(file, 'utf8'), opts = { file, maxStates: 30000 };
    const plan = solvePlan(text, opts), whole = solve(text, opts);
    assert.equal(plan.tries.length, 3, name);
    const each = plan.tries.map((_, i) => solveTry(text, opts, i, plan));
    for (const order of orders) {
      const results: (SolveResult | null)[] = [null, null, null];
      let picked: ReturnType<typeof solvePick> = { done: false, drop: [] };
      for (const i of order) {
        if (picked.drop.includes(i)) continue;
        results[i] = each[i];
        picked = solvePick(plan, results, opts);
        if (picked.done) break;
      }
      assert.ok(picked.done, `${name} ${order}`);
      assert.deepEqual(picked.result, whole, `${name}, finished in the order ${order}`);
    }
  }
});

test('solve: in rounds of states the answer is the same every time, and a hold out of inputs is not tried again', { timeout: 60000 }, () => {
  const level3 = root('proof/standard/game/level3.kiln'), opts = { rounds: 2000, maxStates: 32000 };
  const a = solved(level3, opts), b = solved(level3, opts);
  assert.equal(a.ok, true, a.note);
  assert.deepEqual(a, b);
  assert.equal(a.states, 3642, 'holds of 20 fail at 2,000 states, then holds of 10 solve it');
  // crypt3d: holds of 20 try every input they have in 987 states; the later rounds of 20 are dropped.
  const file = root('examples/crypt3d.kiln'), text = readFileSync(file, 'utf8'), plan = solvePlan(text, { file, rounds: 2000 });
  const first = solveTry(text, { file, rounds: 2000 }, 0, plan);
  assert.deepEqual([first.ok, first.states, first.end], [false, 987, 'none']);
  const drop = solvePick(plan, [first], { file, rounds: 2000 }).drop;
  for (let i = 3; i < plan.tries.length; i += 3) assert.ok(drop.includes(i), `way ${i} (holds of ${plan.tries[i].stepTicks}) is dropped`);
  assert.ok(plan.tries.every((t, i) => t.stepTicks === [20, 10, 5][i % 3]));
});

test('solve: a time budget is kept, and a budget of states gives the same failure every time', { timeout: 60000 }, () => {
  // island3d with no ramp: the deck cannot be climbed.
  const text = readFileSync(fixture('island3d.kiln'), 'utf8').replace(/^entity ramp\n(?: {2}.*\n)+/m, ''), file = fixture('island3d.kiln');
  assert.doesNotMatch(text, /^entity ramp/m);
  const began = performance.now(), timed = solve(text, { file, budgetMs: 2000 }), took = performance.now() - began;
  assert.equal(timed.ok, false);
  assert.match(timed.note, /^gave up after 2 s \(\d+ states, holding keys for 20, 10 and 5 ticks; --budget SECONDS for longer\)/);
  assert.ok(took >= 1990 && took < 2600, `took ${Math.round(took)} ms`);
  const counted = solve(text, { file, rounds: 500, maxStates: 4000 });
  assert.match(counted.note, /^gave up after 4000 states/);
  assert.equal(counted.states, 22536);
  assert.deepEqual(solve(text, { file, rounds: 500, maxStates: 4000 }), counted);
});
