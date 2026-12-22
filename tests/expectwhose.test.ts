// Whose event a line asks for: `expect event lap of player by 1200`. A race emits `lap` for every car, so
// `expect event lap by N` was met by the car the computer drives with no key pressed (docs/SOLVE-RACE-2026-12-22.ko.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { run } from '../src/run.ts';
import { fixes, KilnFail, parseScene } from '../src/scene.ts';

const codeOf = (text: string): string => { try { run(text, { ticks: 1 }); return 'ok'; } catch (e) { assert.ok(e instanceof KilnFail, String(e)); return `${e.diags[0].code} ${e.diags[0].msg} | ${e.diags[0].hint}`; } };

/** A straight road there and back through two gates; the rival goes round it by itself. */
const race = (...expects: string[]): string => `world hz=60

entity race
  race laps=1 gates=gate count=0 end=finish

entity gate1
  tag gate
  pos 0 0 0
  box 2 1 2

entity gate2
  tag gate
  pos 10 0 0
  box 2 1 2

entity player
  car top=9
  pos 0 0 6
  vel
  box 0.5 0.5 1

entity rival
  car top=9 path=1,1;11,1
  pos 3 0 0.5
  vel
  box 0.5 0.5 1

${expects.map((e) => `expect ${e}\n`).join('')}`;

test("a rival's lap meets `event lap`, not `event lap of player`", async () => {
  const goals = ['event lap by 1200', 'event lap of rival by 1200', 'event lap of player by 1200', 'count lap >= 1 at 1200', 'count lap of rival >= 1 at 1200', 'count lap of player == 0 at 1200'];
  const r = run(race(...goals), { ticks: 1200 });
  assert.deepEqual(r.expects.map((e) => e.ok), [true, true, false, true, true, true]);
  assert.match(r.expects[0].note, /^tick \d+, by rival: for player's own write expect event lap of player by 1200$/);
  assert.match(r.expects[2].note, /; lap was rival's, not player's$/);
  assert.match(r.expects[3].note, /any car's: for player's own write expect count lap of player >= 1 at 1200$/);
  // check says so before anything is run, and says nothing of a line that names the car or asks for no lap at all.
  const c = await command('check', { scene: race(...goals, 'count lap == 0 at 3') });
  assert.deepEqual(c.text.match(/K355 .*/g)?.map((l) => /hint: (.*)\)$/.exec(l)?.[1]), ['expect event lap of player by 1200', 'expect count lap of player >= 1 at 1200'], c.text);
});

test('of WHO: the one that gave the event, or that touched the trigger that did', () => {
  const s = `world hz=60\n\nentity hero\n  pos 0 0\n  vel 6 0\n  box 1 1\n  tag who\n\nentity foe\n  pos 0 5\n  box 1 1\n  tag who\n\nentity coin\n  pos 3 0\n  box 1 1\n  trigger #who got despawn-self\n\n`;
  const r = run(`${s}expect event got of hero by 60\nexpect event got of coin by 60\nexpect event got of foe by 60\nexpect event got by 60\n`, { ticks: 60 });
  assert.deepEqual(r.expects.map((e) => e.ok), [true, true, false, true]);
  assert.match(codeOf(`${s}expect event got of her by 60\n`), /^K110 'her' matches no entity \| did you mean 'hero'\?/);
  assert.match(codeOf(`${s}expect event got of #who by 60\n`), /^K111 'of #who': an event is of one entity/);
});

test('the word that was meant, as an edit', () => {
  for (const [was, is] of [['event lap by player by 90', 'event lap of player by 90'], ['count lap by player >= 1 at 90', 'count lap of player >= 1 at 90'], ['event my lap of player by 90', 'event "my lap" of player by 90']]) {
    const text = race(was);
    try { run(text, { ticks: 1 }); assert.fail(was); } catch (e) {
      assert.ok(e instanceof KilnFail, String(e));
      assert.ok(e.diags[0].hint!.endsWith(`: expect ${is}`), e.diags[0].hint);
      const f = fixes(e.diags, 'scene', text)[0];
      assert.equal(text.replace(f.old, f.new), race(is));
    }
  }
  // Two readings: both said, no edit.
  assert.match(codeOf(race('event lap player by 90')), /expect event lap of player by 90; one name with a space: expect event "lap player" by 90$/);
});

test('an event named `of`, and a scene without a race, are as they were', async () => {
  const s = 'world hz=60\n\nentity a\n  pos 0 0\n  timer 0.1 of\n\nexpect event of by 60\n';
  assert.equal(parseScene(s).expects[0].text, 'event of by 60');
  const c = await command('check', { scene: 'entity a\n  pos 0 0\n  timer 0.1 lap\n\nexpect event lap by 60\n' });
  assert.doesNotMatch(c.text, /K355/);
});

test("solve keeps a forbidden event to the one it is of, and does not take another's for the goal", async () => {
  const s = `world hz=60 gravity=0,0\n\nentity hero\n  ctrl 6\n  pos 0 0\n  vel\n  box 1 1\n  tag who\n\nentity foe\n  pos 8 5\n  vel -6 0\n  box 1 1\n  tag who\n\nentity line\n  pos 5 -20\n  box 1 40\n  trigger #who cross\n\n`;
  const any = await command('solve', { scene: `${s}expect event cross by 120\n` }), mine = await command('solve', { scene: `${s}expect event cross of hero by 120\n` });
  assert.doesNotMatch(any.text, /right down/, any.text);
  assert.match(mine.text, /right down/, mine.text);
  const kept = await command('solve', { scene: `${s}expect event cross of hero by 120\nexpect count cross of foe == 1 at 120\nexpect count cross of line == 2 at 120\n` });
  assert.match(kept.text, /^ok|solved/m, kept.text);
});
