// An expect can hold a text with a space in it: `at 60 over.label.text == "Game Over"`. What a line without one
// meant stays: every shape the parser took before quotes were read is split into the same words now, and every
// expect in the repository is one of those. A comparison that fails (or passes) over quotes alone says the line to write.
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

test('a comparison that turns on quotes, _ or %20 alone says the line to write, and the verdict stays', () => {
  const note = (label: string, e: string): [boolean | undefined, string] => verdicts(scene(label, e))[0];
  assert.deepEqual(note('GO', 'at 5 over.label.text == "GO"'), [false, 'actual GO; write expect at 5 over.label.text == GO']);
  // This one passes for the wrong reason: the quote marks are what differs.
  assert.deepEqual(note('GO', 'at 5 over.label.text != "GO"'), [true, 'actual GO; write expect at 5 over.label.text != GO']);
  assert.deepEqual(note('Game_Over', 'at 5 over.label.text == "Game Over"'), [false, 'actual Game_Over; write expect at 5 over.label.text == Game_Over']);
  assert.deepEqual(note(SPACED, 'at 5 over.label.text == Game_Over'), [false, 'actual Game Over; write expect at 5 over.label.text == "Game Over"']);
  assert.deepEqual(note(SPACED, `at 5 over.label.text == ${SPACED}`), [false, 'actual Game Over; write expect at 5 over.label.text == "Game Over"']);
  assert.match(note('GO', 'at 5 over.label.text != ""')[1], /^actual GO; "" is two quote marks here, not empty text/);
  assert.match(note(SPACED, 'at 5 over.label.text == "Game # Over"')[1], /the quote does not close on the line/);
  // Another text is only said, as before: the engine does not offer the answer it found as the one that was wanted.
  assert.deepEqual(note('GO', 'at 5 over.label.text == STOP'), [false, 'actual GO']);
  assert.deepEqual(note('"GO"', 'at 5 over.label.text == "GO"'), [true, 'actual "GO"']);
});

test('spaces without quotes: the line that was meant, as an edit', async () => {
  const lines = ['at 5 over.label.text == Game Over', "at 5 over.label.text == 'Game Over'", 'at 5 over.label.text == "Game Over', 'event game over by 5', 'count game over == 1 at 5'];
  const meant = ['at 5 over.label.text == "Game Over"', 'at 5 over.label.text == "Game Over"', 'at 5 over.label.text == "Game Over"', 'event "game over" by 5', 'count "game over" == 1 at 5'];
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
