// The spec's pass checks and the expects that show them (src/speccheck.ts): `test DIR` says which
// rows it answers for, which a person must see, and which no expect says anything of.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { newGame } from '../src/new.ts';
import { checksIn, tagsIn } from '../src/speccheck.ts';

// Made-up specs, not the sealed ones (proof/compare/sealed).
test('checksIn: the rows of a # table; without one, the numbered list', () => {
  assert.deepEqual(checksIn('1. a rule\n\n| # | Do | See |\n|---|---|---|\n| 1 | Press A. | It jumps. |\n| 2 | Wait. | Nothing. |\n'),
    [{ n: 1, text: 'Press A. -> It jumps.' }, { n: 2, text: 'Wait. -> Nothing.' }]);
  assert.deepEqual(checksIn('| File | Checks |\n|---|---|\n| 1 | 2 |\n'), [], 'a table of something else');
  assert.deepEqual(checksIn('1. A box falls\n   and stops.\n2. Then it goes.\n\n1. Another list.\n'),
    [{ n: 1, text: 'A box falls and stops.' }, { n: 2, text: 'Then it goes.' }]);
});

test('tagsIn: a comment holds down to a blank line or the next check; words need a colon', () => {
  const t = tagsIn('# check 1, 2: falls\nexpect a\n# judge 2: its colour\nexpect b\n\nexpect c\n# check 3\n# check 4 of the walls is solid\n', 'x.kiln');
  assert.deepEqual(t.map((x) => [x.kind, x.n, x.expects.join()]), [['check', 1, '2,4'], ['check', 2, '2,4'], ['judge', 2, ''], ['check', 3, '']]);
  assert.equal(t[2].why, 'its colour');
});

const SCENE = `entity box
  pos 0 0
  box 1 1
  vel 6 0
entity wall
  pos 5 0
  box 1 1
  trigger box bump

# check 1
expect event bump by 100
# check 2
expect at 30 box.pos.x == 3
# judge 2: it moves smoothly
# judge 3: the wall is red
`;
const CHECKS = '| # | Do | See |\n|---|---|---|\n| 1 | Wait. | Bump. |\n| 2 | Look. | It moves. |\n| 3 | Look. | A red wall. |\n| 4 | Wait. | A sound. |\n| 5 | Wait again. | No bump early. |\n';

test('test DIR: each check is pass, part, judge, open or FAIL, and a case input counts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-speccheck-'));
  const put = (f: string, s: string): void => writeFileSync(join(dir, f), s);
  put('game.kiln', SCENE);
  const bare = await command('test', { file: dir });
  assert.doesNotMatch(bare.text, /^check/m, 'no list of checks, nothing said');
  put('CHECKS.md', CHECKS);
  put('game.early.input', '# check 5\nexpect count bump == 0 at 20\n');
  const ok = await command('test', { file: dir });
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.text, /^check 2 part, a person looks: it moves smoothly$/m);
  assert.match(ok.text, /^check 3 judge, a person looks: the wall is red$/m);
  assert.match(ok.text, /^check 4 open -- Wait\. -> A sound\.$/m, 'open does not fail the test, but it is said');
  assert.match(ok.text, /^checks CHECKS\.md: 2 of 5 shown by test alone \(40%\) \[1,5\] part=1 judge=1 open=1 FAIL=0\nok /m);

  // A game broken on purpose: the checks its expects show say so, the others stay as they were.
  put('game.kiln', SCENE.replace('trigger box bump', 'trigger box other').replace('expect event bump', 'expect  event  bump'));
  const bad = await command('test', { file: dir });
  assert.equal(bad.code, 1);
  assert.match(bad.text, /^check 1 FAIL game\.kiln:11 -- Wait\. -> Bump\.$/m);
  assert.match(bad.text, /^checks .* 1 of 5 .* \[5\] part=1 judge=1 open=1 FAIL=1$/m);

  // A scene that does not load shows nothing.
  put('game.kiln', SCENE.replace('  vel 6 0', '  vell 6 0'));
  assert.match((await command('test', { file: dir })).text, /^checks .* 0 of 5 .* FAIL=3$/m);

  // The scene's own expects do not run when its input carries others: what they are tagged with is not shown.
  put('game.kiln', SCENE);
  put('game.input', '# check 9\nexpect at 1 box.vel.x == 6\n# check 4\n');
  const own = await command('test', { file: dir });
  assert.match(own.text, /^check 1 FAIL game\.kiln:11 \(not run\)/m);
  assert.match(own.text, /^W game\.input:1 '# check 9': CHECKS\.md has no check 9$/m);
  assert.match(own.text, /^W game\.input:3 '# check 4' has no expect line under it$/m);
});

test('test DIR --spec: another list, and a SPEC.md is read only when the game has such comments', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-speccheck-'));
  writeFileSync(join(dir, 'game.kiln'), SCENE.replace(/^# (check|judge).*\n/gm, ''));
  writeFileSync(join(dir, 'SPEC.md'), '1. A box moves.\n');
  assert.doesNotMatch((await command('test', { file: dir })).text, /^check/m);
  assert.match((await command('test', { file: dir, spec: join(dir, 'SPEC.md') })).text, /^check 1 open -- A box moves\.$/m);
  assert.match((await command('test', { file: dir, spec: join(dir, 'none.md') })).text, /^E K001 spec: /);
  assert.ok(readFileSync(join(dir, 'game.kiln'), 'utf8').includes('expect event bump'));
});

test('test DIR --spec: a starter\'s comments number its own CHECKS.md, not the rows of another spec', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'kiln-speccheck-')), 'game'), spec = join(dir, '..', 'SPEC.md');
  newGame(dir, 'runner');
  const head = '| # | Do | See |\n|---|---|---|\n', rows = readFileSync(join(dir, 'CHECKS.md'), 'utf8').split('\n').filter((l) => /^\| \d+ \|/.test(l));
  writeFileSync(spec, head + Array.from({ length: 12 }, (_, i) => `| ${i + 1} | Do ${i + 1}. | See ${i + 1}. |\n`).join(''));
  const other = (await command('test', { file: dir, spec })).text;
  assert.match(other, /^checks SPEC\.md: 0 of 12 shown by test alone \(0%\) part=0 judge=0 open=12 FAIL=0$/m);
  assert.match(other, /^W \d+ '# check N' and '# judge N' comments number rows of CHECKS\.md that SPEC\.md does not have; they are not counted/m);
  // The rows the two lists share are the same check; the game's own list is read as before.
  writeFileSync(spec, `${head}${rows.slice(0, 4).join('\n')}\n| 5 | Do 5. | See 5. |\n`);
  assert.match((await command('test', { file: dir, spec })).text, /^checks SPEC\.md: 4 of 5 shown .* \[1,2,3,4\] part=0 judge=0 open=1 FAIL=0$/m);
  for (const f of [undefined, join(dir, 'CHECKS.md')]) assert.match((await command('test', { file: dir, spec: f })).text, /^checks CHECKS\.md: 10 of 11 shown /m);
});
