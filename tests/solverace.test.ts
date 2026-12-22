// solve drives a race (src/racer.ts): the player's car goes round to the end, the answer passes `test`, and it is the
// same whatever the number of threads. A scene with no race to drive is not touched. The six saved games are timed in
// docs/SOLVE-RACE-2026-12-22.ko.md; here is a small one, and one with rigid bodies that the plain styles do.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { raced } from '../src/racer.ts';
import { run } from '../src/run.ts';

const box = (name: string, x: number, z: number, w: number, d: number, more = ''): string => `entity ${name}\n  pos ${x} 0 ${z}\n  box ${w} 1 ${d}\n${more}\n`;
/** A track three wide round a block, four gates; `rival`: a car the computer drives. No name says what a thing is. */
const track = (expects: string[], rival = true): string => `world hz=60

entity r
  race laps=2 gates=g count=1 end=over

${box('g1', 1, 9, 3, 1, '  tag g\n')}${box('g2', 9, 1, 1, 3, '  tag g\n')}${box('g3', 16, 9, 3, 1, '  tag g\n')}${box('g4', 9, 16, 1, 3, '  tag g\n')}
${box('block', 4, 4, 12, 12, '  solid\n')}${box('n', 0, 0, 20, 1, '  solid\n')}${box('s', 0, 19, 20, 1, '  solid\n')}${box('w', 0, 1, 1, 18, '  solid\n')}${box('e', 19, 1, 1, 18, '  solid\n')}
entity me
  car top=9
  pos 1.5 0.2 11
  vel
  box 0.8 0.5 0.8

${rival ? 'entity you\n  car top=6 path=2.5,2.5;17.5,2.5;17.5,17.5;2.5,17.5\n  pos 2.8 0.2 11\n  vel\n  box 0.8 0.5 0.8\n' : ''}
${expects.map((e) => `expect ${e}\n`).join('')}`;

const answer = (text: string): string => text.split('\n').filter((l) => /^\d+ \w+ (down|up)$/.test(l)).join('\n');

for (const rival of [true, false]) test(`a race is driven to its end ${rival ? 'by the way the computer drives' : 'by its gates alone'}`, async () => {
  const s = track(['event over by 1500'], rival), r = await command('solve', { scene: s, threads: 1, budget: 40 });
  assert.match(r.text, /^ok solved tick=\d+/m, r.text);
  const played = run(s, { input: answer(r.text) });
  assert.ok(played.ok);
  assert.deepEqual(played.world.events.filter((e) => e.name === 'over').map((e) => e.a), ['me']);
  assert.equal(played.world.events.filter((e) => e.name === 'lap' && e.a === 'me').length, 2);
});

test('an end at a tick a line reads: the same answer on one thread and on three', async () => {
  const s = track(['event over by 1500', 'at 1300 me.car.lap == 2', 'at 1300 r.race.over == 0', 'at 1306 r.race.over == 1']);
  const one = await command('solve', { scene: s, threads: 1, budget: 60 }), three = await command('solve', { scene: s, threads: 3, budget: 60 });
  assert.match(one.text, /^ok solved tick=13\d\d/m, one.text);
  assert.ok(run(s, { input: answer(one.text) }).ok);
  assert.equal(three.text, one.text);
});

test('a saved game with cones and walls: the player finishes, and test agrees', async () => {
  const file = fileURLToPath(new URL('../proof/spec-checks/S2/race.kiln', import.meta.url));
  const r = await command('solve', { file, threads: 1 });
  assert.match(r.text, /^ok solved tick=\d+/m, r.text);
  const t = await command('test', { file, input: answer(r.text) });
  assert.match(t.text, /event finish by 2500 -- tick \d+/, t.text);
  assert.equal(t.code, 0, t.text);
});

test('what is no race to drive goes to the search as it did', () => {
  assert.equal(raced(track(['event over by 1500'])), 1);
  assert.equal(raced(track(['reach me g2 by 900'])), 0.5);
  assert.equal(raced(track(['event go by 200'])), 0);
  assert.equal(raced(track(['at 5 me.car.lap == 1'])), 0);
  // Nobody the keys drive; no race.
  assert.equal(raced(track(['event over by 1500']).replace('car top=9', 'car top=9 path=1,1;5,5')), 0);
  assert.equal(raced(track(['reach me g2 by 900']).replace(/^ {2}race .*$/m, '  tag r')), 0);
  assert.equal(raced(readFileSync(new URL('../examples/maze.kiln', import.meta.url), 'utf8')), 0);
});

test('a race that cannot be won says how far the best drive got', async () => {
  const r = await command('solve', { scene: track(['event over by 200']), threads: 1, budget: 3 });
  assert.equal(r.code, 1);
  assert.match(r.text, /^fail gave up after \d+ s \(\d+ races driven, none that meets every expect; that does not say it cannot be done; --budget SECONDS for longer\); best drive met 0\/1, \d+ gates? passed, still open: event over by 200/m, r.text);
  // What to do next is for a race: more time, not a goal halfway or keys by hand.
  assert.match(r.text, /^next: not found is not impossible: solve \S+ --budget 180/m, r.text);
  assert.doesNotMatch(r.text, /a part at a time|by hand/);
});

test('test of a race not won says to have solve drive it, once, with the line it needs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-racenext-')), file = join(dir, 'race.kiln');
  const say = async (text: string): Promise<string | undefined> => { writeFileSync(file, text); return /^next: (.*)$/m.exec((await command('test', { file })).text)?.[1]; };
  const drive = "solve race.kiln --out race.input drives me round and writes its keys, within the scene's other expects; then test race.kiln --input race.input";
  assert.equal(await say(track(['event over by 1500'])), drive);
  // A lap read from a field is no goal for solve: the line to add is given, and with it solve does the rest.
  const lap = await say(track(['at 700 me.car.lap == 2']));
  assert.equal(lap, `add \`expect event lap of me by 700\` to race.kiln, then ${drive}`);
  writeFileSync(file, `${track(['at 700 me.car.lap == 2'])}${/`(.*)`/.exec(lap!)![1]}\n`);
  assert.equal((await command('solve', { file, out: join(dir, 'race.input'), threads: 1 })).code, 0);
  assert.equal((await command('test', { file, inputFile: join(dir, 'race.input') })).code, 0);
  // Nothing is said where solve cannot drive, or of a line that is not about how far the car got.
  assert.equal(await say(track(['at 5 me.pos.x == 9'])), undefined);
  assert.equal(await say(track(['event lap of you by 5'])), undefined);
  assert.equal(await say(track(['event over by 90']).replace('car top=9', 'car top=9 path=1,1;5,5')), undefined);
  assert.equal(await say(track(['event over by 90'], false).replace('gates=g', 'gates=none')), undefined);
  assert.equal(await say('entity a\n  pos 0 0\n\nexpect event finish by 5\n'), undefined);
});
