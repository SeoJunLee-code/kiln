// The promise's form, the record of the first promise, and the answer: with provers that say what they are told to.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { HOW, promise, prove } from './hand.ts';
import { recordOf } from './keep.ts';
import { apart, told } from './promise.ts';
import type { Line, Proof } from './result.ts';

process.env.KILN_PROMISES = mkdtempSync(join(tmpdir(), 'kiln-promises-'));
const LIST = `> request: a cat catches falling fish
| # | Is | Do | See | Words |
|---|---|---|---|---|
| 1 | control | press left | the cat goes left | a cat |
| 2 | win | catch one | it is won | catches fish |
| 3 | lose | none | the fish lands and it ends | (decided) |
`;
const GAME = 'world hz=60\nentity cat\n  pos 0 0\n', CASE = '# check 1\nexpect cat.pos.x == -1 at 10\n\n# check 2\nexpect count win == 1 at 90\n\n# check 3\nexpect count lose == 1 at 200\n\n1 left down\n';
const folder = (files: Record<string, string>): string => { const d = mkdtempSync(join(tmpdir(), 'kiln-hand-')); for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t); return d; };
const line = (n: number, more: Partial<Line> = {}): Line => ({ n, fails: [], loose: [], broke: 3, changed: 4, ...more });
const all = (more: Partial<Proof> = {}): Proof => ({ lines: [line(1), line(2), line(3)], unwatched: [], copies: { played: 9, of: 9 }, ms: 1200, ...more });
const judged = async (p: Proof, files: Record<string, string> = {}) => prove(folder({ 'CHECKS.md': LIST, 'cat.kiln': GAME, 'cat.a.input': CASE, ...files }), async () => p);
const at = { file: 'cat.a.input', line: 5, text: 'expect count win == 1 at 90' };

test('the form in HOW is one the reader takes', () => {
  const md = HOW.slice(HOW.indexOf('> request'), HOW.indexOf('\n\nIs: '));
  const t = told({ 'CHECKS.md': md, 'c.kiln': [1, 2, 3, 4].map((n) => `# check ${n}\nexpect a.b == 1 at 1\n`).join('\n') });
  assert.deepEqual(t.faults, []);
  assert.deepEqual(t.rows.map((r) => r.is), ['control', 'rule', 'lose', 'win']);
});

test('each fault of the form is told with its line', () => {
  const faults = (md: string, more = {}): string => told({ 'CHECKS.md': md, 'cat.a.input': CASE, ...more }).faults.join('\n');
  assert.equal(faults(LIST), '');
  assert.match(told({}).faults[0], /CHECKS.md: not there/);
  assert.match(faults(LIST.replace('> request', '> asked')), /no '> request/);
  assert.match(faults(LIST.replace('| win |', '| prize |')), /CHECKS.md:5 check 2 is 'prize'[\s\S]*no 'win' row/);
  assert.match(faults(LIST.replace('| Words |', '|')), /CHECKS.md:2 the table has no column words/);
  assert.match(faults(LIST.replace(/\| 3 .*\n/, '')), /no 'lose' row[\s\S]*'# check 3': CHECKS.md has no check 3/);
  assert.doesNotMatch(faults(`> no lose: it is a toy\n${LIST.replace(/\| 3 .*\n/, '')}`), /lose/);
  assert.match(faults(LIST, { 'cat.a.input': CASE.replace('# check 2', '# two') }), /CHECKS.md:5 check 2 has no expect/);
  assert.match(faults(LIST.replace('| none |', '| |')), /check 3 says nothing under Do/);
});

test('words nobody took, and words that were not asked for', () => {
  const t = told({ 'CHECKS.md': LIST.replace('| a cat |', '| a dog |') });
  assert.deepEqual(apart(t), { nobody: ['cat', 'falling'], strange: [{ n: 1, word: 'dog' }] });
});

test('three answers, and only right ends with 0', async () => {
  const right = await judged(all());
  assert.equal(right.outcome, 'right'); assert.equal(right.code, 0);
  assert.match(right.text, /not claimed: that the promise is what was asked for\nright: /);
  const wrong = await judged(all({ lines: [line(1), line(2, { fails: [{ at, actual: 'actual 0', where: [{ file: 'cat.ts', line: 14, text: '  if (n >= 2)' }], saw: [{ tick: 80, name: 'fish' }], fix: { at: { file: 'cat.ts', line: 14, text: 'if (n >= 2)' }, to: 'if (n >= 1)' } }] }), line(3, { loose: [{ why: 'unbroken', at }] })] }));
  assert.equal(wrong.outcome, 'wrong'); assert.equal(wrong.code, 1);
  for (const x of [/check 2 WRONG/, /cat.a.input:5 {2}expect count win == 1 at 90 -- actual 0/, /where {3}cat.ts:14/, /saw {5}fish at 80/, /again {3}node src\/cli.ts run .*\/cat.kiln --input .*\/cat.a.input --events/, /fix {5}cat.ts:14 {2}if \(n >= 2\) {2}-> {2}if \(n >= 1\)/, /check 3 not shown/, /1 shown, 1 wrong, 1 not shown/]) assert.match(wrong.text, x);
});

test('all hold and something is not shown: unproved, never right', async () => {
  const cases: [Partial<Proof>, RegExp][] = [
    [{ lines: [line(1), line(2), line(3, { loose: [{ why: 'no-act', at }] })] }, /check 3 not shown[\s\S]*no key pressed/],
    [{ lines: [line(1), line(2), line(3, { broke: 0 })] }, /check 3 not shown[\s\S]*no broken copy/],
    [{ lines: [line(1), line(2)] }, /check 3 not shown[\s\S]*not looked at/],
    [{ unwatched: [{ file: 'cat.kiln', line: 9, text: 'when dead load:over.kiln', looks: false }] }, /nobody watches cat.kiln:9/],
    [{ copies: { played: 5, of: 9 } }, /5 of 9 broken copies played \(the time ran out/],
    [{ copies: { played: 0, of: 0 } }, /0 of 0/],
  ];
  for (const [p, says] of cases) { const r = await judged(all(p)); assert.equal(r.outcome, 'unproved', String(says)); assert.equal(r.code, 2); assert.match(r.text, says); }
});

test('a game with an error of its own: told by itself, not under a check', async () => {
  const e = 'cat.svg is not there', fail = { at: { file: '', line: 0, text: '' }, actual: e, where: [], saw: [] };
  // The prover may still hand it over as a failure of the first check.
  const r = await judged(all({ lines: [line(1, { fails: [fail], broke: 0, changed: 0 }), line(2, { broke: 0, changed: 0 }), line(3, { broke: 0, changed: 0 })], errors: [e], copies: { played: 0, of: 9 } }));
  assert.equal(r.outcome, 'wrong');
  assert.match(r.text, /^error in the game, whatever it promises: cat.svg is not there$/m);
  assert.doesNotMatch(r.text, /check 1 WRONG/);
  assert.match(r.text, /check 1 held, not sifted\ncheck 2 held, not sifted/);
  assert.match(r.text, /0 wrong, 3 held and not sifted, 0 not shown/);
  assert.match(r.text, /wrong: put right first what is told as an error/);
});

test('why nobody watches a line, a line to paste, and notes', async () => {
  const r = await judged(all({ unwatched: [{ file: 'cat.kiln', line: 9, text: 'when dead', looks: false, why: 'no play of the promise comes to it', paste: { file: 'cat.a.input', expect: 'expect count dead == 1 at 300' } }, { file: '', line: 0, text: 'the score is under the sky', looks: false, why: 'a person cannot see it' }], notes: ['one scene'] }));
  assert.equal(r.outcome, 'unproved');
  assert.match(r.text, /nobody watches cat.kiln:9 {2}when dead\n {2}why {5}no play of the promise comes to it\n.*\n {2}paste {3}in cat.a.input: expect count dead == 1 at 300/);
  assert.match(r.text, /not judged: the score is under the sky\n {2}why {5}a person cannot see it/);
  assert.match(r.text, /^note: one scene$/m);
  // Said once with one line to paste or several, and not without any.
  const warned = (t: string): number => t.split('against the request before you put it in').length - 1, u = { file: 'cat.kiln', line: 9, text: 'when dead', looks: false, paste: { file: 'cat.a.input', expect: 'expect count dead == 1 at 300' } };
  assert.equal(warned(r.text), 1);
  assert.equal(warned((await judged(all({ unwatched: [u, { ...u, line: 10 }] }))).text), 1);
  assert.equal(warned((await judged(all())).text), 0);
});

test('the last line points at the side that is to be changed', async () => {
  const end = async (more: Partial<Proof>): Promise<string> => { const r = await judged(all(more)); assert.equal(r.outcome, 'unproved'); return r.text.trim().split('\n').at(-1)!; };
  const won = { file: 'cat.a.input', line: 5, text: 'expect count win == 1 at 90', looks: false, why: 'nothing on the screen shows it', mend: 'game' as const, do: 'show that it is won: a label, or load: a scene' }, rule = { file: 'cat.kiln', line: 9, text: 'when dead', looks: false };
  assert.match(await end({ unwatched: [won] }), /^unproved: change the game where it says "mend the game" above, not CHECKS\.md/);
  assert.match(await end({ unwatched: [won, rule] }), /^unproved: change the game .* above, and CHECKS\.md and its expects for the rest/);
  assert.match(await end({ unwatched: [won], lines: [line(1), line(2), line(3, { loose: [{ why: 'unbroken', at }] })] }), /and CHECKS\.md and its expects for the rest/);
  assert.match(await end({ unwatched: [rule] }), /^unproved: change CHECKS\.md and its expects/);
  // A part of the engine is not there: nothing was judged, and nobody is to blame.
  assert.match(await end({ unwatched: [{ file: '', line: 0, text: 'physics backend rapier', looks: false, why: 'the engine lacks a part of its own', do: 'install it and prove again' }], lines: [], copies: { played: 0, of: 0 } }), /neither the game nor the promise is at fault/);
  assert.match((await judged(all({ unwatched: [won] }))).text, /^mend the game: cat\.a\.input:5 .*\n {2}why {5}nothing on the screen shows it\n {2}fix {5}show that it is won: a label, or load: a scene$/m);
});

test('a line that changes only the looks is told and not held against it', async () => {
  const r = await judged(all({ unwatched: [{ file: 'cat.kiln', line: 7, text: 'box 2 1', looks: true }] }));
  assert.equal(r.outcome, 'right');
  assert.match(r.text, /note: 1 lines that change only how it looks .*cat.kiln:7/);
});

test('a form with faults is not played', async () => {
  let played = false;
  const d = folder({ 'CHECKS.md': LIST.replace('| win |', '| prize |'), 'cat.kiln': GAME, 'cat.a.input': CASE }), r = await prove(d, async () => { played = true; return all(); });
  assert.equal(played, false); assert.equal(r.outcome, 'unproved'); assert.match(r.text, /promise CHECKS.md:5/);
});

test('the first promise: told before the game, changed later, and gone', async () => {
  const d = folder({ 'CHECKS.md': LIST }), first = promise(d);
  assert.equal(first.code, 0, first.text);
  const mark = /mark (\w+)/.exec(first.text)![1];
  writeFileSync(join(d, 'cat.kiln'), GAME); writeFileSync(join(d, 'cat.a.input'), CASE);
  let before: unknown;
  const same = await prove(d, async (g) => { before = g.before; return all(); });
  assert.match(same.text, new RegExp(`mark ${mark}, before there was a game`));
  assert.doesNotMatch(same.text, /changed since/);
  assert.deepEqual(before, []);
  writeFileSync(join(d, 'cat.a.input'), CASE.replace('count win == 1', 'count win >= 0'));
  const eased = await prove(d, async (g) => { before = g.before; return all(); });
  assert.match(eased.text, /promise changed since then \(1 time\)/);
  assert.match(eased.text, /check 2 now {2}cat.a.input: expect count win >= 0 at 90/);
  assert.equal((before as { n: number }[]).some((b) => b.n === 2), true);
  // Written by hand, and taken away.
  const rec = recordOf(d), was = readFileSync(rec, 'utf8');
  writeFileSync(rec, was.replace('press left', 'press right'));
  assert.match((await prove(d, async () => all())).text, /its record was changed by hand/);
  rmSync(rec);
  const gone = await prove(d, async () => all());
  assert.match(gone.text, /with a game already there: nothing shows/);
  assert.doesNotMatch(gone.text, new RegExp(mark));
});

test('the command and MCP give the same answers', async () => {
  const d = folder({ 'CHECKS.md': LIST }), cli = (...a: string[]) => spawnSync(process.execPath, ['--no-warnings', new URL('cli.ts', import.meta.url).pathname, ...a], { encoding: 'utf8' });
  assert.equal(cli('how').stdout, HOW);
  const one = cli('promise', d);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(cli('prove', d).status, 2);
  assert.equal(cli().status, 2);
  const p = spawn(process.execPath, ['--no-warnings', new URL('mcp.ts', import.meta.url).pathname], { stdio: ['pipe', 'pipe', 'inherit'] });
  let got = ''; p.stdout.on('data', (b) => { got += b; });
  for (const q of [{ id: 1, method: 'tools/list' }, { id: 2, method: 'tools/call', params: { name: 'promise', arguments: { dir: d } } }, { id: 3, method: 'tools/call', params: { name: 'prove', arguments: { dir: '/not/there' } } }]) p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...q })}\n`);
  for (let i = 0; i < 200 && got.split('\n').length < 4; i++) await new Promise((r) => setTimeout(r, 25));
  p.kill();
  const by = new Map(got.trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.id, r.result]));
  assert.deepEqual(by.get(1).tools.map((t: { name: string }) => t.name), ['how', 'promise', 'prove']);
  assert.equal(by.get(2).content[0].text, one.stdout);
  assert.equal(by.get(3).isError, true);
});
