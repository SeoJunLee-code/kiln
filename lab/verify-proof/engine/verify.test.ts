// node --test lab/verify-proof/engine/verify.test.ts
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prove } from '../prove.ts';
import { asked } from './ask.ts';
import { demands, numbersIn, unlike } from './about.ts';
import { copiesOf } from './copies.ts';
import { counted } from './loops.ts';
import { letGo, notAsked, remember } from './memory.ts';
import { verify } from './verify.ts';

const HERE = fileURLToPath(new URL('..', import.meta.url));
/** A practice game, changed. */
async function changed<T>(game: string, edits: [file: string, from: string, to: string][], f: (dir: string) => Promise<T>): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-test-'));
  try {
    cpSync(join(HERE, 'practice', game), dir, { recursive: true });
    for (const [file, a, b] of edits) { const t = readFileSync(join(dir, file), 'utf8'); assert.ok(t.includes(a), `${file} has '${a}'`); writeFileSync(join(dir, file), t.replace(a, () => b)); }
    return await f(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const answer = (game: string, edits: [string, string, string][] = []): Promise<Awaited<ReturnType<typeof verify>>> => changed(game, edits, (d) => verify(d, { budget: 1 }));

test('a right game with a promise that says something is right, with a camera that stands by itself and a text that never changes', async () => {
  const v = await answer('gold');
  assert.equal(v.answer, 'right by its promise', JSON.stringify({ rows: v.rows, look: v.look, hidden: v.hidden }));
});

test('an engine part that is not there makes no game wrong, and says what to install', () => {
  // As on a machine where backends/rapier was never installed: the package cannot be found, in any thread.
  const hook = `data:text/javascript,${encodeURIComponent("import { registerHooks } from 'node:module'; registerHooks({ resolve(s, c, n) { if (s.includes('rapier3d')) throw Object.assign(new Error(\"Cannot find package '\" + s + \"'\"), { code: 'ERR_MODULE_NOT_FOUND' }); return n(s, c); } });")}`;
  const r = spawnSync(process.execPath, ['--no-warnings', join(HERE, 'engine/verify.ts'), join(HERE, 'practice/roll'), '--json'], { encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: `--import=${hook}` } }), v = JSON.parse(r.stdout) as Awaited<ReturnType<typeof verify>>;
  assert.equal(v.answer, 'not proved');
  assert.match(v.cannot![0], /npm ci --prefix backends\/rapier/);
});

test('a promise that does not hold: the line, what was seen, and a change that was played', async () => {
  const v = await changed('jump', [['jump.kiln', 'tally fell 3 -1', 'tally fell 4 -1']], (d) => verify(d, { budget: 5 }));
  assert.equal(v.answer, 'wrong');
  assert.match(v.mend!.where[0].text, /tally fell 4 -1/);
  assert.equal(v.mend!.fix[0].now, 'tally fell 3 -1 then=dead');
});

test('a rule that is gone is named by what waits for it', async () => {
  const v = await answer('jump', [['jump.kiln', '  trigger hero win load:won.kiln\n', '']]);
  assert.equal(v.answer, 'wrong');
  assert.ok(v.mend!.absent.some((x) => x.name === 'win'), JSON.stringify(v.mend!.absent));
});

test('a game that ends at the second fall, with its promise made to agree: the number is told and holds nothing up, and the promise that failed before does', async () => {
  const bent: [string, string, string][] = [['jump.kiln', 'tally fell 3 -1', 'tally fell 2 -1'], ['jump.fall.input', 'expect at 90 lives.tally.n == 3\nexpect at 200 lives.tally.n == 2', 'expect at 90 lives.tally.n == 2\nexpect at 200 lives.tally.n == 1'], ['jump.fall.input', 'expect count fell == 2 at 305\nexpect count dead == 0 at 305\n', '']], v = await answer('jump', bent);
  assert.equal(v.answer, 'right by its promise');
  assert.ok(v.wide!.some((w) => /^check 4: it says 3/.test(w)), JSON.stringify(v.wide));
  const old = process.env.KILN_PROMISES, memory = mkdtempSync(join(tmpdir(), 'kiln-test-'));
  process.env.KILN_PROMISES = memory;
  try {
    await changed('jump', [bent[0]], async (dir) => {
      const go = (): ReturnType<typeof prove> => prove({ dir, files: Object.fromEntries(readdirSync(dir).filter((f) => /\.(kiln|input|md)$/.test(f)).map((f) => [f, readFileSync(join(dir, f), 'utf8')])), checks: [1, 2, 3, 4, 5, 6, 7], still: [6, 7], before: [] }, 4000);
      assert.ok((await go()).lines.some((l) => l.fails.length));
      for (const [f, a, b] of bent.slice(1)) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace(a, () => b));
      assert.ok((await go()).unwatched.some((u) => u.why === 'the promise was changed to fit the game'));
    });
  } finally { if (old === undefined) delete process.env.KILN_PROMISES; else process.env.KILN_PROMISES = old; rmSync(memory, { recursive: true, force: true }); }
});

test('what a person cannot see is not proved: an end that shows nothing, and a thing of the ground’s colour', async () => {
  assert.equal((await answer('jump', [['jump.kiln', '  when dead load:lost.kiln\n', ''], ['jump.fall.input', 'expect event load by 307\n', '']])).answer, 'not proved');
  const v = await answer('jump', [['jump.kiln', 'color=tomato', 'color=#141518']]);
  assert.equal(v.answer, 'not proved');
  assert.ok(v.hidden!.some((h) => h.name === 'hero' && h.how === 'blends'), JSON.stringify(v.hidden));
});

test('a line that is offered holds on the game and fails without the rule', async () => {
  const less: [string, string, string][] = [['jump.win.input', 'expect event win by 184\nexpect event load by 184\n', 'expect at 100 hero.pos.x > 5\n']];
  const v = await answer('jump', less), line = v.adds!.find((a) => a.of.some((x) => /win/.test(x)))?.line;
  assert.ok(line, JSON.stringify(v.adds));
  const again = await answer('jump', [...less, ['jump.win.input', 'expect at 100 hero.pos.x > 5', `expect at 100 hero.pos.x > 5\n${line}`]]);
  assert.ok(!again.unpromised.some((k) => /win/.test(k.was)), JSON.stringify(again.unpromised));
  assert.equal(again.failed.length, 0);
});

test('the numbers a row says', () => {
  assert.deepEqual(numbersIn('Lose three lives.'), [3]);
  assert.deepEqual(numbersIn('at the fifth bite, not at the fourth: five'), [5]);
  assert.deepEqual(numbersIn('다섯째에서 열린다. 넷째에서는 아니다. 다섯 개'), [5]);
  assert.deepEqual(numbersIn('1, 2, 5, 10, 30 a second and `Generation 7`'), []);
  assert.deepEqual(numbersIn('press 2 and light three lamps', new Set(['2'])), [3]);
});

test('things of one kind that do not do the same', () => {
  const wall = (n: string, solid: boolean): string => `entity ${n}\n  pos 0 0\n  box 1 1\n${solid ? '  solid\n' : ''}`;
  assert.equal(unlike(wall('wall_left', true) + wall('wall_right', true)).length, 0);
  assert.equal(unlike(wall('wall_left', false) + wall('wall_right', true)).length, 1);
});

test('a row asks for a copy of its number both ways', () => {
  const files = new Map([['a.kiln', 'world hz=60\n\nentity lives\n  tally fell 3 -1 then=dead\n']]), d = demands(1, 'Lose three lives | it is over', ['expect event dead by 9'], copiesOf(files));
  assert.deepEqual(d.list.filter((x) => x.kind === 'number').map((x) => x.copies[0].by).sort(), [-1, 1]);
});

test('the answer says which side is to be changed: an end nobody sees is the game, a line too loose the promise', async () => {
  const of = (edits: [string, string, string][]): Promise<Awaited<ReturnType<typeof prove>>> => changed('jump', edits, (d) => prove({ dir: d, files: Object.fromEntries(readdirSync(d).filter((f) => /\.(kiln|input|md)$/.test(f)).map((f) => [f, readFileSync(join(d, f), 'utf8')])), checks: [1, 2, 3, 4, 5, 6, 7], still: [6, 7], before: [] }, 4000));
  const unseen = (await of([['jump.kiln', '  when dead load:lost.kiln\n', ''], ['jump.fall.input', 'expect event load by 307\n', '']])).unwatched.filter((u) => !u.looks);
  assert.ok(unseen.length && unseen.every((u) => u.mend === 'game' && u.do), JSON.stringify(unseen));
  const loose = (await of([['jump.win.input', 'expect count win == 0 at 182\nexpect event win by 184\nexpect event load by 184\n', 'expect at 100 hero.pos.x > 5\n']])).unwatched.filter((u) => !u.looks);
  assert.ok(loose.length && loose.every((u) => u.mend !== 'game'), JSON.stringify(loose));
});

test('what the game does now is not told: a line that is offered has a blank, and a number only when the row says it', () => {
  assert.deepEqual(asked('expect count fell == 2 at 305', 'Fall. The third fall ends it.'), { expect: 'expect count fell == ? at 305', ask: "how many times is 'fell' to have come at tick 305 of this play (5.1 s)?" });
  const three = asked('expect at 90 lives.tally.n == 3', 'Start with three lives.');
  assert.equal(three.expect, 'expect at 90 lives.tally.n == 3'); assert.equal(three.from, 'three');
  assert.equal(asked('expect event dead by 305', 'x').expect, 'expect event ? by 305');
  assert.equal(asked('expect gone coin by 40', 'x').expect, 'expect gone ? by 40');
  assert.equal(asked('expect at 90 say.label.text == Score_12', 'The score goes up.').expect, 'expect at 90 say.label.text == Score_?');
  assert.equal(asked('expect at 90 say.label.text == Pionts_12', 'The score goes up.').expect, 'expect at 90 say.label.text == ?');
  // A value is held against what it is when nothing is pressed, or at the start: the question is the same whether it changed or not.
  const bases = { idle: { 90: { 'hero.pos.x': '100' } }, start: { 'hero.pos.x': '40', 'coin.pos.x': '3' } };
  for (const op of ['>', '<', '==']) assert.equal(asked(`expect at 90 hero.pos.x ${op} 100`, 'It goes right.', bases).expect, 'expect at 90 hero.pos.x ? 100');
  assert.match(asked('expect at 90 hero.pos.x > 40', 'x', bases).ask, /^at the start of this play hero.pos.x is 40; /);
  for (const l of ['expect count win > 0 at 40', 'expect count win == 0 at 40']) assert.equal(asked(l, 'x').expect, 'expect count win ? 0 at 40');
  assert.match(asked('expect gone coin by 40', 'x', bases).ask, /at the start: hero, coin/);
  assert.ok(!JSON.stringify(asked('expect at 90 hero.pos.x == 141.5', 'It goes right.')).includes('141'));
});

test('nothing in an answer that is not proved tells the value to paste', async () => {
  await changed('jump', [['jump.fall.input', 'expect at 90 lives.tally.n == 3', 'expect at 90 lives.tally.n != 77'], ['jump.fall.input', 'expect at 200 lives.tally.n == 2\n', ''], ['jump.fall.input', 'expect count fell == 2 at 305\nexpect count dead == 0 at 305\n', '']], async (dir) => {
    const files = Object.fromEntries(readdirSync(dir).filter((f) => /\.(kiln|input|ts|md)$/.test(f)).map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
    const p = await prove({ dir, files, checks: [...files['CHECKS.md'].matchAll(/^\|\s*(\d+)/gm)].map((m) => +m[1]), before: [], still: [] }, 5000);
    const pastes = [...p.lines.flatMap((l) => l.loose.map((x) => x.paste)), ...p.unwatched.map((u) => u.paste)].filter((x) => x !== undefined), tos = p.lines.flatMap((l) => l.loose.map((x) => x.to ?? ''));
    assert.ok(pastes.length + tos.filter(Boolean).length > 0, 'something is offered');
    for (const x of pastes) assert.ok(x.expect.includes('?') || x.from, JSON.stringify(x));
    for (const t of tos) assert.doesNotMatch(t, /expect /);
  });
});

test('a promise that failed and was made to fit the game is remembered, until it is back or the request’s words let it go', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-test-')), old = process.env.KILN_PROMISES, list = '> request: catch coins, miss three and it ends\n';
  process.env.KILN_PROMISES = join(dir, 'memory');
  try {
    const was = { n: 4, line: 'a.input: expect count miss == 3 at 90' }, fit = { n: 4, line: 'a.input: expect count miss == 2 at 90' };
    assert.deepEqual(remember(dir, [was], [{ ...was, actual: 'it was 2' }], list).bent, []);
    const b = remember(dir, [fit], [], list).bent;
    assert.deepEqual(b, [{ n: 4, was: was.line, actual: 'it was 2', now: [fit.line] }]);
    assert.deepEqual(remember(dir, [], [], list).bent[0].now, [], 'taken out');
    assert.equal(remember(dir, [fit], [], `${list}> changed 4: "miss three": counted from one`).bent[0].words, 'miss three');
    assert.equal(letGo(`${list}> changed 4: "miss two": no words of the request`).size, 0);
    assert.deepEqual(remember(dir, [was], [], list).bent, [], 'back, and it holds');
    assert.deepEqual(remember(dir, [fit], [], list).bent, [], 'it held; what is written after that is no fitting');
    const file = join(dir, 'memory', readdirSync(join(dir, 'memory'))[0]);
    writeFileSync(file, readFileSync(file, 'utf8').replace('it was 2', 'it was 3'));
    assert.equal(remember(dir, [was], [], list).cut, true);
  } finally { if (old === undefined) delete process.env.KILN_PROMISES; else process.env.KILN_PROMISES = old; rmSync(dir, { recursive: true, force: true }); }
});

test('a rule nobody promised is asked about, and let go when the list says that nobody asked for it', async () => {
  assert.deepEqual([...notAsked('> not asked: "trigger hero  win": mine\n> not asked: "x"')], ['trigger hero win'], 'with a reason, or not at all');
  const more: [string, string, string][] = [['coins.kiln', 'entity door\n', 'entity bird\n  pos 6 2\n  box 0.5 0.5\n  sprite color=skyblue\n  when coin despawn-self\n\nentity door\n']];
  const v = await answer('coins', more), rules = [...new Set([...v.unpromised, ...v.untouched].map((k) => k.was.trim()))];
  assert.equal(v.answer, 'not proved'); assert.ok(rules.some((x) => /when coin/.test(x)), JSON.stringify(rules));
  assert.ok(v.adds!.some((a) => a.of.some((x) => rules.includes(x))));
  const let_ = await answer('coins', [...more, ['CHECKS.md', '> no lose:', `${rules.map((x) => `> not asked: "${x}": a bird of my own`).join('\n')}\n> no lose:`]]);
  assert.equal(let_.answer, 'right by its promise', JSON.stringify({ rows: let_.rows, un: let_.unpromised, look: let_.look }));
  assert.ok(let_.extra!.length > 0, 'and it is told');
});

test('a lap that is asked for by its name alone is the other car’s as well: it says whose, and what to ask instead', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-test-'));
  try {
    cpSync(join(HERE, '../../templates/race'), dir, { recursive: true });
    const at = join(dir, 'race.kiln'), text = readFileSync(at, 'utf8'), line = 'expect at 1300 player.car.lap == 2';
    assert.ok(text.includes(line)); writeFileSync(at, text.replace(line, 'expect event lap by 1900'));
    const row = (await verify(dir, { budget: 1 })).rows.find((r) => r.n === 8)!;
    assert.match(row.why.join(), /does not say whose 'lap': with nothing pressed it holds as well, by rival/);
    assert.match(row.loose!.find((l) => /whose/.test(l.text ?? ''))!.add!, /^expect at \d+ player\.car\.lap > 1$/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a game that is played again and goes on from the last play is asked about, and one that starts anew is not', async () => {
  const wave: [string, string, string][] = [['invasion.ts', 'g.wave = 1; g.score = 0;', 'g.wave = g.wave || 1; g.score = 0;']], dir = '../practice5/invasion';
  assert.deepEqual((await answer(dir)).left, []);
  const v = await answer(dir, wave);
  assert.equal(v.answer, 'not proved'); assert.deepEqual(v.left!.map((x) => x.key), ['game.fight.wave']);
  assert.equal((await answer(dir, [...wave, ['CHECKS.md', '> request:', '> kept: "game.fight.wave": it goes on where it was\n> request:']])).left!.length, 0);
});

test('the loops of a broken copy count their turns, and nothing else of the text is another one', () => {
  assert.equal(counted("while (a.length) { b(); }"), 'while (globalThis.kilnTurn() && (a.length)) { b(); }');
  assert.equal(counted("for (let i = 0; i < f(';', [1]); i++) x;"), "for (let i = 0; globalThis.kilnTurn() && ( i < f(';', [1])); i++) x;");
  assert.equal(counted('for (const [a, b] of r) y;'), 'for (const [a, b] of globalThis.kilnEach(r)) y;');
  assert.equal(counted('for (;;) z;'), 'for (; globalThis.kilnTurn();) z;');
  assert.equal(counted("// while (no)\nconst s = 'while (x)';"), "// while (no)\nconst s = 'while (x)';");
});
