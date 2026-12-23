// An expect can hold a text with a space in it: `at 60 over.label.text == "Game Over"`. What a line without one
// meant stays: every shape the parser took before quotes were read is split into the same words now, and every
// expect in the repository is one of those. The text of a label is compared with what it shows on the screen.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { run, splitInput } from '../src/run.ts';
import { expectWords, fixes, KilnFail, parseScene, serialize } from '../src/scene.ts';

const scene = (text: string, ...expects: string[]): string => `world hz=60\n\nentity over\n  pos 0 0\n  label ${text}\n\n${expects.map((e) => `expect ${e}\n`).join('')}`;
const verdicts = (s: string, input?: string): [boolean | undefined, string][] => run(s, { ticks: 6, input }).expects.map((e) => [e.ok, e.note]);
const SPACED = '"Game%20Over"';   // how a scene line holds a real space; a script just sets it

test('a text with a space is asked for in quotes, in a scene and in an input file', () => {
  const goals = ['at 5 over.label.text == "Game Over"', 'at 5 over.label.text != "Game Over"', 'at 5 over.label.text == "Game  Over"'];
  const want = [[true, 'actual Game Over'], [false, 'actual Game Over']];
  assert.deepEqual(verdicts(scene(SPACED, ...goals)).slice(0, 2), want);
  assert.deepEqual(verdicts(scene(SPACED), goals.map((g) => `expect ${g}`).join('\n')).slice(0, 2), want);
  // Two spaces are not one, and a scene written out keeps them.
  assert.equal(verdicts(scene(SPACED, ...goals))[2][0], false);
  const s = parseScene(scene(SPACED, ...goals)), again = parseScene(serialize(s.world, s.expects));
  assert.deepEqual(again.expects.map((e) => e.text), goals);
  assert.deepEqual(splitInput(`expect   at 5  over.label.text  ==  "Game  Over"  `).expects[0].text, goals[2]);
});

test('an event whose name has a space', () => {
  const mods = { pre: [], post: [(w: { tick: number; emit(n: string): void }) => { if (w.tick === 2) w.emit('game over'); }] };
  const r = run(scene('x', 'event "game over" by 5', 'count "game over" == 1 at 5', 'event "game won" by 5'), { ticks: 6, mods: mods as never });
  assert.deepEqual(r.expects.map((e) => e.ok), [true, true, false]);
});

test('no expect that was read before means anything else now', () => {
  // The shapes the parser took (src/expect.ts), with quote marks at any place in the words it did not look into.
  const words = ['a', '"', '"a', 'a"', '"a"', '""', "'a", 'x"y', '#a', 'by', 'at', '5', '=='], ops = ['<', '<=', '>', '>=', '==', '!='];
  // (An entity's name has none: `at 5 "a.pos.x ...` was K110 whatever came after it.)
  const took: string[] = [];
  for (const a of words) {
    took.push(`event ${a} by 5`);
    for (const op of ops) {
      took.push(`count ${a} ${op} 5 at 5`);
      took.push(`at 5 a.b.c ${op} ${a}`);
    }
  }
  for (const s of took) assert.deepEqual(expectWords(s), s.split(' '), s);
  // The other way round: a line that is read as quoted now was not one the parser took.
  const legal = (t: string[]): boolean => (t[0] === 'event' && t.length === 4 && t[2] === 'by' && /^\d+$/.test(t[3]))
    || (t[0] === 'count' && t.length === 6 && t[4] === 'at' && ops.includes(t[2]) && /^\d+$/.test(t[3]) && /^\d+$/.test(t[5]))
    || (t[0] === 'at' && t.length === 5 && !t[2].includes('"') && ops.includes(t[3]) && /^\d+$/.test(t[1]));
  let quoted = 0;
  const all = ['"', '"a', 'a"', 'a', 'by', 'at', '5', '=='];
  const walk = (t: string[]): void => {
    if (t.length > 1 && expectWords(t.join(' ')).length !== t.length) { quoted++; assert.ok(!legal(t), t.join(' ')); }
    if (t.length < 6) for (const x of all) walk([...t, x]);
  };
  for (const h of ['at', 'event', 'count', 'reach', 'never', 'gone']) walk([h]);
  assert.ok(quoted > 1000, `${quoted}`);
});

test('every expect in the repository is split as it was', () => {
  const files = execFileSync('git', ['ls-files', '*.kiln', '*.input'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter((f) => f && !f.includes('/sealed/'));
  let n = 0;
  for (const f of files) for (const l of readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').split(/\r?\n/)) {
    const m = /^\s*expect\s+(.*?)\s*$/.exec(l);
    if (!m) continue;
    // Quoted text is new here: none was written before 2026-12-22, and one written since is what this file is about.
    if (!/"[^"\s]*\s[^"]*"/.test(m[1])) assert.equal(expectWords(m[1]).join(' '), m[1].split(/\s+/).join(' '), `${f}: ${l}`);
    n++;
  }
  assert.ok(n > 1000, `${n} expects`);
});

test('the text of a label is what it shows: `_`, %20 and quotes around a word do not make another text', () => {
  const note = (label: string, e: string): [boolean | undefined, string] => verdicts(scene(label, e))[0];
  const holds: [string, string][] = [['GO', 'GO'], ['GO', '"GO"'], ['Game_Over', '"Game Over"'], ['Game_Over', 'Game_Over'], [SPACED, 'Game_Over'], [SPACED, SPACED], ['"GO"', '"GO"'], ['_', '_']];
  for (const [label, asked] of holds) {
    assert.equal(note(label, `at 5 over.label.text == ${asked}`)[0], true, `${label} == ${asked}`);
    // And a line that says it is another text does not pass over how it is written.
    assert.equal(note(label, `at 5 over.label.text != ${asked}`)[0], false, `${label} != ${asked}`);
  }
  assert.deepEqual(note('GO', 'at 5 over.label.text == STOP'), [false, 'actual GO']);
  assert.deepEqual(note('Game_Over', 'at 5 over.label.text == game_over'), [false, 'actual Game_Over'], 'letters are as drawn');
  assert.equal(note('GO', 'at 5 over.label.text != ""')[0], true);
  assert.match(note(SPACED, 'at 5 over.label.text == "Game # Over"')[1], /the quote does not close on the line/);
});

test('a label with values in it is compared with the values, and a miss says what the screen shows', () => {
  const s = (e: string): [boolean | undefined, string] => verdicts(`${scene('Best:_{bag.tally.n}_m', e)}entity bag\n  tally none\nentity n\n  pos 0 0\n  tally none\n  label Coins:_%\n`)[0];
  assert.equal(s('at 5 over.label.text == "Best: 0 m"')[0], true);
  assert.equal(s('at 5 over.label.text == Best:_0_m')[0], true);
  assert.equal(s('at 5 n.label.text == Coins:_0')[0], true);
  assert.equal(s('at 5 over.label.text == Best:_{bag.tally.n}_m')[0], true, 'as the scene writes it, as before');
  assert.deepEqual(s('at 5 over.label.text == "Best: 7 m"'), [false, 'actual Best:_{bag.tally.n}_m; the screen shows Best: 0 m']);
});

test('two values are compared: a difference with a number, one value with another and an offset', async () => {
  const two = (e: string): string => `world hz=60\nentity cam\n  pos 8 0\n  vel 6 0\nentity hero\n  pos 0 0\n  vel 6 0\n  tally none\nexpect ${e}\n`;
  const at = (e: string): [boolean | undefined, string] => verdicts(two(e))[0];
  assert.deepEqual(at('at 5 cam.pos.x - hero.pos.x == 8'), [true, 'actual 8.5 - 0.5 == 8']);
  assert.equal(at('at 5 cam.pos.x < hero.pos.x + 8.1')[0], true);
  assert.equal(at('at 5 cam.pos.x > hero.pos.x + 7.9')[0], true);
  assert.equal(at('at 5 hero.pos.x == cam.pos.x')[0], false);
  assert.equal(at('at 5 hero.tally.n + 8 == cam.pos.x - hero.pos.x')[0], true, 'a whole number and a length');
  assert.match((await command('test', { scene: two('at 5 cam.pos.x - hero.pos.x == 8.1') })).text, /FAIL .* -- actual 8\.5 - 0\.5 == 8\.1; near: 0\.1 too low/);
  assert.match((await command('test', { scene: two('at 5 cam.pos.x - her.pos.x == 8') })).text, /K110 .*'her' matches no entity .*did you mean 'hero'/);
  for (const bad of ['at 5 cam.pos.x hero.pos.x == 8', 'at 5 cam.pos.x - hero.pos.q == 8', 'at 5 1 + 1 == 2']) assert.match((await command('test', { scene: two(bad) })).text, /K111 .*cannot parse/, bad);
});

test('spaces without quotes: the line that was meant, as an edit', async () => {
  const lines = ['at 5 over.label.text == Game Over', "at 5 over.label.text == 'Game Over'", 'at 5 over.label.text == "Game Over', 'event game won by 5', 'count game won == 1 at 5'];
  const meant = ['at 5 over.label.text == "Game Over"', 'at 5 over.label.text == "Game Over"', 'at 5 over.label.text == "Game Over"', 'event "game won" by 5', 'count "game won" == 1 at 5'];
  for (const [i, l] of lines.entries()) {
    const text = scene('x', l);
    try { run(text); assert.fail('read'); } catch (e) {
      assert.ok(e instanceof KilnFail, String(e));
      assert.equal(e.diags[0].hint, `text with a space goes in quotes: expect ${meant[i]}`);
      const ed = fixes(e.diags, 'scene', text)[0];
      assert.equal(text.replace(ed.old, ed.new), scene('x', meant[i]));
    }
  }
  // What is not a text keeps the general answer.
  const r = await command('test', { scene: scene('x', 'at 5 over.pos.x == 1 2') });
  assert.match(r.text, /K111 .*cannot parse .*forms:/);
});
