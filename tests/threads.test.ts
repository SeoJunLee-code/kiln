// solve, fuzz in threads (src/worker.ts, BORROW row 25): the ways of solve's plan run side by
// side, and the answer is the first success in the order of the plan (solvePick), never the
// first to finish, so one thread and many give the same input to the letter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { solve, solvePick, solvePlan, solveTry } from '../src/solve.ts';
import type { SolveResult } from '../src/solve.ts';
import { solveInThreads } from '../src/worker.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const fixture = (name: string): string => root(`tests/fixtures/solve/${name}`);
/** What solve printed but its last line, which says how many threads. */
const answer = (text: string): string => text.trimEnd().split('\n').slice(0, -1).join('\n');

test('solve threads: 1 and 3 threads give the same input, to the letter, for arena3d, crypt3d and roll3d', { timeout: 60000 }, async () => {
  for (const name of ['arena3d', 'crypt3d', 'roll3d']) {
    const file = root(`examples/${name}.kiln`);
    const one = await command('solve', { file, threads: 1 }), three = await command('solve', { file, threads: 3 });
    assert.equal(one.code, 0, one.text);
    assert.equal(three.code, 0, three.text);
    assert.equal(answer(three.text), answer(one.text), name);
    assert.match(one.text, /^ok solved tick=\d+ states=\d+ threads=1$/m);
    assert.match(three.text, /^ok solved tick=\d+ states=\d+ threads=3$/m);
    // The last line is the same but for the threads: the states counted are those of the ways the answer needed.
    assert.equal(three.text.trimEnd().split('\n').at(-1)!.replace('threads=3', ''), one.text.trimEnd().split('\n').at(-1)!.replace('threads=1', ''));
  }
});

// A test for each scene and number of threads: in one, all nine together went past its 60 s on a busy machine.
for (const name of ['examples/crypt3d.kiln', 'tests/fixtures/solve/island3d.kiln', 'proof/standard/game/level3.kiln']) {
  const file = root(name), text = readFileSync(file, 'utf8'), opts = { file, rounds: 2000, maxStates: 32000 };
  let alone: ReturnType<typeof solve>;
  test(`solve threads: in rounds of states, ${name} is solved`, { timeout: 60000 }, () => {
    alone = solve(text, opts);
    assert.ok(alone.ok, `${name}: ${alone.note}`);
    if (name.includes('level3')) assert.equal(alone.states, 3642, 'level 3: holds of 20 fail at 2,000 states, holds of 10 then solve it');
  });
  for (const threads of [1, 2, 4]) test(`solve threads: in rounds of states, ${threads} of them give what solve gives with the same options (${name})`, { timeout: 60000 }, async () => {
    assert.deepEqual(await solveInThreads(text, opts, threads), alone ??= solve(text, opts));
  });
}

test('solve threads: the first success in the order of the plan is the answer, not the first to finish', async () => {
  const plan = { tries: [{ stepTicks: 20, share: 1 }, { stepTicks: 10, share: 1 }, { stepTicks: 5, share: 1 }], kind: 'a 3D walker' as const, rounds: false };
  const ok = (input: string, states: number): SolveResult => ({ ok: true, input, tick: 100, states, note: '' });
  const failed: SolveResult = { ok: false, input: '0 right down\n', tick: 300, states: 900, note: 'gave up after 900 states; best run met 0/1, still open: gone gem by 600', end: 'states', met: 0, far: 5 };
  // The last way is done first, and succeeds: nothing is decided while the ways before it are not known.
  assert.deepEqual(solvePick(plan, [null, null, ok('5 ticks\n', 40)]), { done: false, drop: [] });
  // The first fails: still the second is waited for.
  assert.equal(solvePick(plan, [failed, null, ok('5 ticks\n', 40)]).done, false);
  // The second succeeds: it is the answer, though the third finished before it. The states are
  // those of the ways up to the answer: what one thread would have spent.
  const picked = solvePick(plan, [failed, ok('10 ticks\n', 70), ok('5 ticks\n', 40)]);
  assert.equal(picked.done, true);
  assert.equal(picked.result!.input, '10 ticks\n');
  assert.equal(picked.result!.states, 900 + 70);
  // The first succeeds: the others no longer matter, and are dropped while not known.
  assert.deepEqual(solvePick(plan, [ok('20 ticks\n', 10), null, null]).drop, [1, 2]);

  // A real scene: crypt3d's holds of 20 run out of inputs (987 states); holds of 10 and of 5 both
  // solve it. The answer is that of the holds of 10, with any number of threads.
  const file = root('examples/crypt3d.kiln'), text = readFileSync(file, 'utf8'), opts = { file };
  const p = solvePlan(text, opts), first = solveTry(text, opts, 0, p), second = solveTry(text, opts, 1, p), third = solveTry(text, opts, 2, p);
  assert.equal(first.ok, false);
  assert.equal(first.end, 'none');
  assert.ok(second.ok && third.ok);
  assert.notEqual(second.input, third.input, 'the two holds find different inputs, so the test can tell them apart');
  for (const threads of [1, 3]) assert.equal((await solveInThreads(text, opts, threads)).input, second.input, `${threads} threads`);
});

test('solve threads: ways that can no longer matter are not started, or are stopped', { timeout: 30000 }, async () => {
  // A pen with no gate: every hold runs out of inputs in its first round, so its later rounds
  // are dropped. The holds of 20 are done first (in this thread): none of their later rounds is
  // ever started. A thread that comes free while the holds of 10 and 5 are still searching
  // takes the next way (a round of 10 or 5 that may yet matter), and is stopped when it no longer does.
  const file = fixture('pen3d.kiln'), text = readFileSync(file, 'utf8'), opts = { file, rounds: 2000 };
  assert.equal(solvePlan(text, opts).tries.length, 24);
  const started: number[] = [];
  const r = await solveInThreads(text, opts, 3, text, started);
  assert.equal(r.ok, false);
  assert.equal(r.end, 'none');
  started.sort((a, b) => a - b);
  assert.deepEqual(started.slice(0, 3), [0, 1, 2]);
  assert.deepEqual(started.filter((i) => i > 0 && i % 3 === 0), [], `started: ${started}`);
  assert.ok(started.length < 10, `started: ${started}`);
  assert.deepEqual(r, solve(text, opts));
  // solvePick says so: a hold that ran out of inputs is not tried again with more states.
  const plan = solvePlan(text, opts), first = solveTry(text, opts, 0, plan);
  assert.deepEqual(solvePick(plan, [first], opts).drop, [3, 6, 9, 12, 15, 18, 21]);
});

test('solve threads: a budget that runs out reports the furthest attempt, in about that time', { timeout: 30000 }, async () => {
  // The deck of island3d with no ramp up to it: there is no answer to find.
  const scene = readFileSync(fixture('island3d.kiln'), 'utf8').replace(/^entity ramp\n(?: {2}.*\n)+/m, '');
  assert.doesNotMatch(scene, /^entity ramp/m);
  const began = performance.now();
  const r = await command('solve', { scene, budget: 2, threads: 3 });
  const took = performance.now() - began;
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^fail gave up after 2 s \(\d+ states, holding keys for 20, 10 and 5 ticks; --budget SECONDS for longer\); best run met 0\/1, still open: gone gem by 1500/m);
  assert.match(r.text, /^furthest attempt, tick \d+, from above:$/m);
  assert.match(r.text, /^fail tick=\d+ states=\d+ threads=3$/m);
  assert.ok(took < 5000, `took ${Math.round(took)} ms`);
});

test('solve threads: bad numbers are said', async () => {
  const file = root('examples/crypt3d.kiln');
  assert.match((await command('solve', { file, rounds: -1 })).text, /^E K002 rounds must be a non-negative integer/);
  assert.match((await command('solve', { file, stepTicks: 0.5 })).text, /^E K002 step must be a positive integer/);
});
