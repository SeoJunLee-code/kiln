// The lines of the request that no expect speaks of (src/proof/asked.ts): `done` says them first, and stops for none of it.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { expectsOf, newGame } from '../src/new.ts';
import { asked, empty } from '../src/proof/asked.ts';
import { open } from '../src/proof/plays.ts';
import { specOf } from '../src/speccheck.ts';

const GAME = `world hz=60 gravity=0,0

entity hero
  pos 1 5
  box 1 1
  vel
  ctrl 6 0
entity coin
  pos 4 5
  box 1 1
  trigger hero got despawn-self
entity score
  pin top-left 0 0
  label Score:_%
  tally got 0
entity title
  pin top
  label Coin_run
`;
const ROWS = '| # | Do | See |\n|---|---|---|\n| 1 | none | The name, `Coin run`. |\n| 2 | Walk into the coin. | The score goes up by 1. |\n| 3 | Look. | A gold coin. |\n';
const INPUT = '2 right down\n60 right up\n';
async function folder(files: Record<string, string>, f: (dir: string) => Promise<void>): Promise<void> {
  const top = mkdtempSync(join(tmpdir(), 'kiln-asked-')), dir = join(top, 'game');
  mkdirSync(dir);
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t);
  try { await f(dir); } finally { rmSync(top, { recursive: true, force: true }); }
}
const done = (dir: string): Promise<{ text: string; code: number }> => command('done', { file: dir, why: true });

test('done: the first line says which rows of the request no expect speaks of, and it stops nothing', async () => {
  const one = `${GAME}\n# check 1\nexpect at 1 title.label.text == Coin_run\n# judge 3: it is gold\n`;
  await folder({ 'game.kiln': one, 'game.input': INPUT, 'CHECKS.md': ROWS }, async (dir) => {
    const r = await done(dir), [first, how, hint] = r.text.split('\n');
    assert.equal(r.code, 0, r.text);
    assert.equal(first, 'ok done, but 1 of 3 lines of the request (CHECKS.md) have no expect under a "# check N" that can fail: 2 "Walk into the coin. -> The score goes up by 1." (1 more left to a person by # judge)');
    assert.match(how, /put for \? what the request says, not what is there now/);
    // The field to ask for, and never its value as an answer.
    assert.equal(hint, '  2: "# check 2", then `expect at N score.tally.n == ?` (now "Score: 1", game.kiln)');
    assert.match(r.text.trimEnd().split('\n').at(-1)!, /^ok done scenes=1 .*the first line says what of the request is not tested/);
  });
  await folder({ 'game.kiln': `${one}# check 2\nexpect at 60 score.tally.n == 1\n`, 'game.input': INPUT, 'CHECKS.md': ROWS }, async (dir) => {
    const r = await done(dir);
    assert.equal(r.code, 0, r.text);
    assert.doesNotMatch(r.text, /of the request/);
  });
  // Not done yet: it is said all the same, without the hints.
  await folder({ 'game.kiln': one.replace('== Coin_run', '== Coin_walk'), 'game.input': INPUT, 'CHECKS.md': ROWS }, async (dir) => {
    const r = await done(dir);
    assert.equal(r.code, 1);
    assert.match(r.text, /^not done, and 1 of 3 lines of the request/);
    assert.doesNotMatch(r.text, /expect at N/);
  });
});

test('an expect that cannot fail is none', async () => {
  const of = async (line: string): Promise<boolean> => { let none = false; await folder({ 'game.kiln': `${GAME}\n# check 1, 3\nexpect at 1 title.label.text == Coin_run\n\n# check 2\n${line}\n`, 'game.input': INPUT, 'CHECKS.md': ROWS }, async (dir) => { none = /^1 of 3 .*: 2 "/.test((await asked(dir))?.first ?? ''); }); return none; };
  for (const l of ['expect count got >= 0 at 60', 'expect count nothing == 0 at 60', 'expect at 60 score.tally.n != 9', 'expect at 60 hero.pos.x > 0']) assert.ok(await of(l), l);
  // A count that something gives, a value that was another one before, and a limit that is reached.
  for (const l of ['expect count got == 0 at 3', 'expect count got <= 1 at 60', 'expect at 60 score.tally.n >= 1', 'expect at 60 hero.pos.x > 3', 'expect at 60 score.tally.n <= 1', 'expect event got by 60', 'expect gone coin by 60']) assert.ok(!(await of(l)), l);
  // An event whose name a script puts together is not known to be nobody's.
  await folder({ 'game.kiln': 'use ./n.ts\nworld hz=60\n', 'n.ts': "export default (k) => { k.system((w) => { w.emit('hit' + w.tick, 0, 0); }); };\n" }, async (dir) => assert.equal(empty('expect count hit3 == 0 at 2', open(dir)), false));
});

test('a request that is written nowhere, one beside the game, and the rows a starter came with', async () => {
  const none = { first: 'not compared with what was asked for: no list of it is here', more: [], none: true };
  await folder({ 'game.kiln': `${GAME}\nexpect event got by 60\n`, 'game.input': INPUT }, async (dir) => {
    // No rows to go by: that is said, and it is not told to copy the request first.
    assert.deepEqual(await asked(dir), none);
    const said = (await command('done', { file: dir, why: true })).text;
    assert.match(said, /^ok done, but not compared with what was asked for: no list of it is here\n/);
    assert.doesNotMatch(said, /CHECKS\.md|the first line says/);
    writeFileSync(join(dir, '..', 'SPEC.md'), '1. A coin to walk into.\n2. A score.\n');
    assert.match((await asked(dir))!.first, /^2 of 2 lines of the request \(SPEC\.md\) have no expect .*: 1 "A coin to walk into\.", 2 "A score\."$/);
  });
  const top = mkdtempSync(join(tmpdir(), 'kiln-asked-')), dir = join(top, 'game');
  try {
    newGame(dir, 'runner');
    assert.deepEqual(await asked(dir), none);
    // The starter's comments number the starter's rows, not the request's.
    writeFileSync(join(top, 'SPEC.md'), '1. A runner in the rain.\n2. Umbrellas to pick up.\n');
    assert.match((await asked(dir))!.first, /^2 of 2 lines of the request \(SPEC\.md\) .* CHECKS\.md and its "# check" comments are the starter 'runner''s/);
    // A row of its own among the starter's: only that one is asked about, and an expect still as the starter had it is no answer.
    const at = join(dir, 'CHECKS.md'), run = join(dir, 'run.kiln'), of = readFileSync(at, 'utf8'), old = expectsOf(readFileSync(run, 'utf8'))[0];
    writeFileSync(at, `${of.trimEnd()}\n| 12 | Open an umbrella. | The rain stops. |\n`);
    assert.match((await asked(dir))!.first, /^1 of 1 lines of the request \(CHECKS\.md\) .*: 12 "Open an umbrella\. -> The rain stops\."\. Rows and expects still as the starter 'runner' had them are not counted$/);
    writeFileSync(run, `${readFileSync(run, 'utf8').trimEnd()}\n\n# check 12\n${old}\n`);
    assert.match((await asked(dir))!.first, /^1 of 1 /);
    writeFileSync(run, `${readFileSync(run, 'utf8').trimEnd()}\nexpect event rain by 12\n`);
    assert.equal(await asked(dir), undefined);
  } finally { rmSync(top, { recursive: true, force: true }); }
});

test('a SPEC.md where the command runs is the request of a game in there, and of no other', () => {
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'kiln-asked-'))), was = process.cwd();
  for (const d of ['here', 'here/a', 'here/a/game', 'away', 'away/a', 'away/a/game']) mkdirSync(join(top, d));
  writeFileSync(join(top, 'here', 'SPEC.md'), '1. A coin.\n');
  try {
    process.chdir(join(top, 'here'));
    assert.equal(specOf(join('a', 'game')), 'SPEC.md');
    assert.equal(specOf(join(top, 'away', 'a', 'game')), undefined);
  } finally { process.chdir(was); rmSync(top, { recursive: true, force: true }); }
});

test('done and look say of a 3D scene lit by lamps that a browser without WebGPU shows it near black', async () => {
  const { lampLit } = await import('../src/look.ts'), scene = (sky: string, lamp = '  light white range=9\n'): string => `entity cam\n  pos 0 0 0\n  eye 0 0 1\n${sky}${lamp}expect at 1 cam.pos.x == 0\n`;
  assert.match(lampLit(scene('  sky #0b1230 light=0.3\n'))!, /^a browser without WebGPU draws no 'light', .* sky light=0\.3 alone/);
  for (const well of [scene(''), scene('  sky #0b1230 light=0.9\n'), scene('  sky #0b1230 light=0.3\n', '')]) assert.equal(lampLit(well), undefined);
  await folder({ 'game.kiln': scene('  sky #0b1230 light=0.3\n') }, async (dir) => assert.match((await command('done', { file: dir })).text, /^dark for some: game\.kiln: a browser without WebGPU/m));
});
