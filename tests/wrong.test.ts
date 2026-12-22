// `test` says which line decides an expect that does not hold, and a change with which every expect holds (src/proof/).
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { command } from '../src/commands.ts';
import { TURNS, counted } from '../src/proof/loops.ts';
import { edit } from '../src/proof/wrong.ts';

const memory = mkdtempSync(join(tmpdir(), 'kiln-wrong-memory-'));
process.env.KILN_PROMISES = memory;
after(() => rmSync(memory, { recursive: true, force: true }));
const PIT = `world hz=60 gravity=0,0 seed=1

entity hero
  pos 1 5
  box 1 1
  sprite color=tomato
  vel
  ctrl 6 0
entity pit
  pos 4 5
  box 1 1
  sprite color=black
  trigger hero fell reset:hero
entity lives
  pin top-left 0.5 0.5
  label Lives_%
  tally fell 3 -1 then=dead
entity over
  pin center
  label _
  when dead emit:end
`;
// Falls at 20, 41 and 62 or so: three lives.
const FALLS = `0 right down

# check 1
expect at 10 hero.pos.x > 1

# check 2
expect at 5 lives.tally.n == 3
expect event dead by 90
`;
async function folder<T>(files: Record<string, string>, f: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-wrong-test-'));
  try { for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t); return await f(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const why = (text: string): string[] => text.split('\n').filter((l) => /^why |^  (missing|try|each) /.test(l));

test('a game that holds is answered as without it, and one that does not says the line and a change that apply takes', async () => {
  await folder({ 'pit.kiln': PIT, 'pit.input': FALLS }, async (dir) => {
    const plain = await command('test', { file: dir });
    assert.equal(plain.code, 0, plain.text);
    assert.equal((await command('test', { file: dir, why: true })).text, plain.text);
    writeFileSync(join(dir, 'pit.kiln'), PIT.replace('tally fell 3 -1', 'tally fell 4 -1'));
    const began = performance.now(), bad = await command('test', { file: dir, why: true }), said = why(bad.text);
    assert.ok(performance.now() - began < 5000);
    assert.equal(bad.code, 1);
    assert.match(said[0], /^why pit\.input:7 expect at 5 lives\.tally\.n == 3: pit\.kiln:17$/);
    const edits = (JSON.parse(/^  try (\{.*\})  \(played: /.exec(said.at(-1)!)![1]) as { edits: { path: string; old: string; new: string }[] }).edits;
    assert.equal((await command('apply', { file: dir, edits })).code, 0);
    assert.equal(readFileSync(join(dir, 'pit.kiln'), 'utf8'), PIT);
    // Not asked for, nothing is played: a program that calls many tests waits for none of it.
    writeFileSync(join(dir, 'pit.kiln'), PIT.replace('tally fell 3 -1', 'tally fell 4 -1'));
    assert.deepEqual(why((await command('test', { file: dir })).text), []);
    // One scene with its own input, apply and done say it as well.
    assert.ok(why((await command('test', { file: join(dir, 'pit.kiln'), inputFile: join(dir, 'pit.input'), why: true })).text).length);
    assert.match((await command('done', { file: dir, why: true })).text, /^ {2}why pit\.input:7 .*: pit\.kiln:17$/m);
  });
});

test('no edit is offered when changes that pass play differently: the line and what holds are said', async () => {
  // One life, two or three: with each he is dead by 90, and the expects do not say how many there are.
  await folder({ 'pit.kiln': PIT.replace('tally fell 3 -1', 'tally fell 6 -1'), 'pit.input': FALLS.replace('lives.tally.n == 3', 'lives.tally.n < 4') }, async (dir) => {
    const said = why((await command('test', { file: dir, why: true })).text);
    assert.match(said[0], /: pit\.kiln:17\b/);
    assert.ok(!said.some((l) => l.startsWith('  try ')), said.join('\n'));
    assert.match(said.at(-1)!, /^ {2}each of these makes every expect hold, and they play differently, so no edit is offered .*: pit\.kiln:17 '6' -> '3' or /);
  });
});

test('of a rule that is not there: what waits for it, by its name', async () => {
  await folder({ 'pit.kiln': PIT.replace('  trigger hero fell reset:hero\n', ''), 'pit.input': FALLS.replace('expect at 5 lives.tally.n == 3\n', '') }, async (dir) => {
    assert.match(why((await command('test', { file: dir, why: true })).text).join('\n'), /  missing pit\.kiln:16 waits for the event 'fell', and nothing gives it/);
  });
});

test('of a key that a field or the focus takes it is not said that nothing takes it', async () => {
  const says = async (line: string, key: string): Promise<string> => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-wrong-field-'));
    try {
      writeFileSync(join(dir, 'a.kiln'), `world hz=60\n\nentity name\n  pin center\n  box 6 1\n  label Name\n  ${line}\nentity n\n  pin top\n  label %\n  tally sent 0\n\nexpect at 20 n.tally.n == 1\n`);
      writeFileSync(join(dir, 'a.input'), `5 ${key} down\n7 ${key} up\n`);
      return (await command('test', { file: dir, why: true })).text;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  for (const key of ['enter', 'k']) assert.doesNotMatch(await says('field max=8 event=sent', key), /and nothing in a\.kiln takes it/, key);
  assert.match(await says('sprite color=red', 'enter'), /the play presses 'enter', and nothing in a\.kiln takes it/);
});

test('a change that makes a script loop for ever is ended by its turns, and a game where nothing holds yet is not searched', async () => {
  const script = `export default (k) => {
  k.system((w) => {
    const n = w.get(w.ids.get('n'), 'tally');
    let i = 0;
    while (i < 4) { i += 1; }
    if (w.tick === 3) n.n = i;
  });
};
`, scene = 'use ./n.ts\nworld hz=60 gravity=0,0 seed=1\n\nentity n\n  pin top-left 0 0\n  label %\n  tally none 0\n';
  await folder({ 'n.kiln': `${scene}\nexpect at 5 n.tally.n == 3\n`, 'n.ts': script }, async (dir) => {
    const began = performance.now(), said = why((await command('test', { file: dir, why: true })).text).join('\n');
    assert.ok(performance.now() - began < 5000);
    assert.match(said, /: n\.ts:5/);
  });
  await folder({ 'n.kiln': `${scene}\n${Array.from({ length: 13 }, (_, i) => `expect at ${i + 5} n.tally.n == 9`).join('\n')}\n`, 'n.ts': script }, async (dir) => assert.deepEqual(why((await command('test', { file: dir, why: true })).text), []));
  assert.ok(TURNS >= 1e6);
  assert.equal(counted('while (a.length) { b(); }'), 'while (globalThis.kilnTurn() && (a.length)) { b(); }');
  assert.equal(counted("for (let i = 0; i < f(';', [1]); i++) x;"), "for (let i = 0; globalThis.kilnTurn() && ( i < f(';', [1])); i++) x;");
  assert.equal(counted('for (const [a, b] of r) y;'), 'for (const [a, b] of globalThis.kilnEach(r)) y;');
  assert.equal(counted("// while (no)\nconst s = 'while (x)';"), "// while (no)\nconst s = 'while (x)';");
});

test('an edit matches one place of the file, and a file with the line ends of Windows is edited in its own', async () => {
  const text = 'entity a\n  box 1 1\nentity b\n  box 1 1\n\n';
  assert.deepEqual(edit(text, { file: 'f', line: 4, was: '  box 1 1', now: '  box 2 1' }), { path: 'f', old: 'entity b\n  box 1 1', new: 'entity b\n  box 2 1' });
  assert.deepEqual(edit(text, { file: 'f', line: 4, was: '  box 1 1', now: '' }), { path: 'f', old: 'entity b\n  box 1 1', new: 'entity b' });
  await folder({ 'pit.kiln': PIT.replace('tally fell 3 -1', 'tally fell 4 -1').replace(/\n/g, '\r\n'), 'pit.input': FALLS }, async (dir) => {
    const said = why((await command('test', { file: dir, why: true })).text).at(-1)!, edits = (JSON.parse(/^  try (\{.*\})  \(/.exec(said)![1]) as { edits: { path: string; old: string; new: string }[] }).edits;
    const r = await command('apply', { file: dir, edits });
    assert.equal(r.code, 0, r.text);
  });
});
