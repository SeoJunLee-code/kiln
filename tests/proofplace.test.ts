// DRAFT (docs/PROOF-PLACE-2026-12-22.ko.md): the proof of a promise comes out of `test DIR` and `done`, and only for a
// CHECKS.md in the form of a promise.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { newGame } from '../src/new.ts';
import { promised, proof } from '../src/proof.ts';

const KEPT = (process.env.KILN_PROMISES = mkdtempSync(join(tmpdir(), 'kiln-promises-')));
const NEW = '> request: walk to the flag in time\n| # | Is | Do | See | Words |\n|---|---|---|---|---|\n| 1 | control | press right | it goes right | walk |\n| 2 | win | reach the flag | the next scene opens | to the flag |\n| 3 | lose | none | at two seconds it is over | in time |\n';
const OLD = '| # | Do | See |\n|---|---|---|\n| 1 | press right | it goes right |\n| 2 | reach the flag | the next scene opens |\n| 3 | none | at two seconds it is over |\n';
const game = (checks: string, ticks: number): string => {
  const d = mkdtempSync(join(tmpdir(), 'kiln-place-'));
  const files: Record<string, string> = {
    'CHECKS.md': checks, 'kiln.json': '{"start": "a.kiln"}\n',
    'a.kiln': `world hz=60\nentity hero\n  pos 1 5\n  vel\n  box 1 1\n  ctrl 5\n  sprite color=#e07a5f\nentity flag\n  pos 8 5\n  box 1 1\n  trigger hero win load:won.kiln\n  sprite color=#3d85c6\nentity clock\n  timer ${ticks / 60} lose load:over.kiln\n\n# check 1\nexpect at 20 hero.pos.x > 1\n# check 2\nexpect count win == 1 at 85\n`,
    'a.input': '1 right down\n', 'a.slow.input': '# check 3\nexpect count lose == 0 at 119\nexpect count lose == 1 at 121\n',
    'won.kiln': 'world hz=60\nentity t\n  pos 1 1\n  label Won 1\nexpect at 1 t.pos.x == 1\n', 'over.kiln': 'world hz=60\nentity t\n  pos 1 1\n  label Over 1\nexpect at 1 t.pos.x == 1\n',
  };
  for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t);
  return d;
};

test('only a table with Is and Words is a promise', () => {
  assert.equal(promised(game(NEW, 120)), true);
  assert.equal(promised(game(OLD, 120)), false);
  assert.equal(promised(tmpdir()), false);
});

test('a game with the old table is answered without a word of the proof', async () => {
  for (const ticks of [120, 60]) for (const cmd of ['test', 'done']) assert.doesNotMatch((await command(cmd, { file: game(OLD, ticks) })).text, /proof|proves|WRONG|^ {2}(where|fix) /m);
});

test('a promise that is not kept: test says the line and a change, and so does done', async () => {
  const d = game(NEW, 60), t = await command('test', { file: d });
  assert.equal(t.code, 1);
  assert.match(t.text, /check 3 WRONG[\s\S]*where {3}a\.kiln:14 {2}timer 1 lose load:over\.kiln/);
  const done = await command('done', { file: d });
  assert.equal(done.code, 1);
  assert.match(done.text, /FAIL test: [\s\S]*where {3}a\.kiln:14[\s\S]*FAIL proof: not run/);
});

test('a promise that is kept: test is quick about it, done gives the proof', async () => {
  const d = game(NEW, 120), t = await command('test', { file: d });
  assert.equal(t.code, 0, t.text);
  assert.match(t.text, /every check holds; done proves/);
  const done = await command('done', { file: d });
  assert.equal(done.code, 0, done.text);
  assert.match(done.text, /ok {3}proof: right: .*\(3 checks: /);
});

test('kept and not proved: done passes and says so on top, or fails, by the one switch', async () => {
  // Check 2 would hold for any game.
  const d = game(NEW, 120);
  writeFileSync(join(d, 'a.kiln'), readFileSync(join(d, 'a.kiln'), 'utf8').replace('expect count win == 1 at 85', 'expect count win >= 0 at 85'));
  const [soft, hard] = [await proof(d, undefined, false), await proof(d, undefined, true)];
  assert.equal(soft.ok, true); assert.match(soft.top.join('\n'), /^NOT PROVED, and done passes all the same: unproved[\s\S]*check 2 not shown/);
  assert.equal(hard.ok, false); assert.deepEqual(hard.top, []); assert.match(hard.detail.join('\n'), /check 2 not shown/);
  const done = await command('done', { file: d });
  assert.equal(done.code, 0, done.text);
  assert.match(done.text, /^NOT PROVED[\s\S]*ok {3}proof: not proved: see the top\nok done .* proof=unproved/);
});

test('the first promise is kept when apply or check first sees it, and the one of a new game is nobody\'s', async () => {
  const d = join(mkdtempSync(join(tmpdir(), 'kiln-place-')), 'g'), kept = (): number => readdirSync(KEPT).length, was = kept();
  newGame(d);
  await command('check', { file: d });
  assert.equal(kept(), was);
  await command('apply', { file: d, files: [{ path: 'CHECKS.md', content: NEW }] });
  assert.equal(kept(), was + 1);
  // A game without a promise leaves nothing behind.
  await command('check', { file: game(OLD, 120) });
  assert.equal(kept(), was + 1);
});
