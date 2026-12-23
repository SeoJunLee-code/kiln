// The finish exam (bench/finish, docs/FINISH-2026-12-23.ko.md) without a model and without its sealed games: the sums have known answers.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readAll, writeAll, type Files } from '../bench/finish/pack.ts';
import { faulty } from '../bench/finish/play.ts';
import { fits, known, makerPrompt, MOST, personPrompt, readPerson, talk, trials, type Card } from '../bench/finish/person.ts';
import { answers, atMost, caught, enough, flips, lines, looks, LUCK, over, tEdge, type Exam, type Run } from '../bench/finish/six.ts';
import { plugs, prepare, PROMPT } from '../bench/versus3/kit.ts';
import { capOf, nameOf, pairsOf, plan, type RunRecord } from '../bench/versus3/run.ts';
import { lookedIn } from '../bench/versus3/pool.ts';

const near = (a: number, b: number, by = 0.002): void => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const GAMES = Array.from({ length: 12 }, (_, i) => `g${String(i + 1).padStart(2, '0')}`);
/** A whole exam: every arm keeps everything unless `f` says otherwise. */
function exam(f: (arm: string, game: number, rep: number) => Partial<Run> = () => ({}), more: Partial<Exam> = {}, reps = 3): Exam {
  const runs = ['web', 'godot', 'kiln'].flatMap((arm) => GAMES.flatMap((game, g) => Array.from({ length: reps }, (_, r): Run => ({ game, rep: r + 1, arm, usd: arm === 'kiln' ? 0.08 + 0.002 * g : 0.25 + 0.01 * r, seconds: arm === 'kiln' ? 40 : 120, starts: true, kept: 8, of: 8, verify: 'ok', planted: { planted: 5, caught: 5 }, ...f(arm, g, r + 1) }))));
  const asked = runs.filter((r) => r.arm === 'kiln').flatMap((r) => ['web', 'godot'].flatMap((o) => [{ game: r.game, rep: r.rep, a: 'kiln', b: o, chose: 'kiln' }, { game: r.game, rep: r.rep, a: o, b: 'kiln', chose: 'kiln' }]));
  return { runs, asked, talks: ['web', 'godot', 'kiln'].flatMap((arm) => GAMES.map((game) => ({ game, arm, said: arm === 'kiln' ? 1 : 3 }))), personFit: true, ...more };
}

test('finish: what chance can do has the values of the tables', () => {
  near(tEdge(0.05, 11), 1.7959); near(tEdge(0.025, 11), 2.201); near(tEdge(0.05, 1), 6.3138, 0.01);
  near(atMost(0, 2, 0.9), 0.01); near(atMost(1, 2, 0.9), 0.19); near(atMost(18, 36, 0.5), 0.5660);
  assert.equal(flips([-1, -1, -1, -1, -1]), 1 / 32); assert.equal(flips([0, 0]), 1);
  assert.deepEqual([enough(0.05), enough(0.025)], [29, 36]);
});

test('finish: a way that is far better meets all six, and no line is met on a part of the exam', () => {
  assert.deepEqual(answers(exam(), 'kiln'), Array(6).fill('met'));
  assert.equal(over(exam(), 'kiln'), undefined);
  assert.deepEqual(answers(exam(undefined, undefined, 1), 'kiln').slice(0, 5), Array(5).fill('cannot tell'), 'after one step nothing is won');
  assert.deepEqual(answers(exam((arm, g) => (arm === 'kiln' && g === 3 ? { void: true } : {})), 'kiln').slice(0, 5), Array(5).fill('cannot tell'), 'a run that is void is a run that is missing');
});

test('finish: both rivals must be beaten in every line', () => {
  const cheapWeb = exam((arm) => (arm === 'web' ? { usd: 0.1 } : {})), l = lines(cheapWeb, 'kiln').filter((x) => x.line === 1);
  assert.deepEqual(l.map((x) => [x.against, x.says]), [['web', 'not met'], ['godot', 'met']]);
  assert.equal(answers(cheapWeb, 'kiln')[0], 'not met');
});

test('finish: half is half, and what chance may have done is said beside it', () => {
  const money = (e: Exam): [string, string | undefined] => { const l = lines(e, 'kiln')[0]; return [l.says, l.note]; };
  assert.equal(answers(exam((arm) => ({ usd: arm === 'kiln' ? 0.51 : 1 })), 'kiln')[0], 'not met');
  assert.deepEqual(money(exam((arm) => ({ usd: arm === 'kiln' ? 0.5 : 1 }))), ['met', undefined]);
  // 0.42 in the middle and very different from game to game: it is met, and may be chance.
  assert.deepEqual(money(exam((arm, g) => ({ usd: arm === 'kiln' ? 0.42 * (g % 2 ? 2 : 0.5) : 1 }))), ['met', LUCK]);
  // Two ways tried: what one may do at 5% each may do at 2.5%.
  const close = (candidates: number): unknown => money(exam((arm, g) => ({ usd: arm === 'kiln' ? 0.42 * (g % 2 ? 1.36 : 1 / 1.36) : 1 }), { candidates }));
  assert.deepEqual([close(1), close(2)], [['met', undefined], ['met', LUCK]]);
});

test('finish: a game is whole or it is not, and one that was cut is not', () => {
  assert.equal(answers(exam((arm, g, r) => (arm === 'kiln' && g === 0 && r === 1 ? { kept: 7 } : {})), 'kiln')[2], 'not met');
  assert.equal(answers(exam((arm, g, r) => (arm === 'kiln' && g === 0 && r === 1 ? { cut: true } : {})), 'kiln')[2], 'not met');
  assert.equal(answers(exam((arm, g, r) => (g === 0 && r === 1 ? { kept: 7, verify: 'wrong' } : {})), 'kiln')[2], 'met', 'as many is enough');
});

test('finish: the check of a way is held to 90% of the wrong games, and a false alarm finds nothing', () => {
  const four = (e: Exam): string => answers(e, 'kiln')[3];
  assert.equal(four(exam(() => ({ planted: { planted: 5, caught: 4 } }))), 'not met');
  assert.equal(four(exam((_, g) => ({ planted: { planted: 5, caught: g < 4 ? 4 : 5 } }))), 'met', '93%');
  assert.match(lines(exam((_, g) => ({ planted: { planted: 5, caught: g < 4 ? 4 : 5 } })), 'kiln').find((l) => l.line === 4)!.note!, /may be chance/);
  // "Wrong" said of everything would find every defect: it is worth nothing.
  const always = exam(() => ({ verify: 'wrong' })); assert.equal(four(always), 'not met'); assert.deepEqual([caught(always, 'kiln').caught, caught(always, 'kiln').falseAlarms], [0, 36]);
  // Its own wrong games: two of two let pass is beyond chance, one of two is not, and none of none says so.
  const own = (n: number, seen: number): Exam => exam((arm, g, r) => (arm === 'kiln' && r === 1 && g < n ? { kept: 7, verify: g < seen ? 'wrong' : 'ok' } : {}));
  assert.deepEqual([four(own(2, 0)), four(own(2, 1)), four(own(2, 2)), four(own(0, 0))], ['not met', 'cannot tell', 'met', 'met']);
  assert.match(lines(own(2, 2), 'kiln').find((l) => l.line === 4)!.note!, /too few to say anything/);
  assert.equal(four(exam((_, g) => ({ planted: g < 5 ? { planted: 5, caught: 5 } : { planted: 0, caught: 0 } }))), 'cannot tell', 'planted in five games alone');
});

test('finish: a covered look counts when both ways round agree, and a game that does not start has lost', () => {
  const e = exam(); for (const a of e.asked!) if (a.game === 'g01' && a.a === 'web') a.chose = 'web';
  assert.deepEqual(looks(e, 'kiln', 'web'), { won: 33, lost: 0, even: 3, missing: 0 });
  assert.deepEqual(looks(exam((arm, g) => (arm === 'kiln' && !g ? { starts: false, kept: 0 } : {})), 'kiln', 'web'), { won: 33, lost: 3, even: 0, missing: 0 });
  assert.equal(answers({ ...exam(), asked: [] }, 'kiln')[4], 'cannot tell');
});

test('finish: "that is not it" must be said less often, by a person who was right before', () => {
  assert.equal(answers(exam(undefined, { personFit: false }), 'kiln')[5], 'cannot tell');
  const said = (k: (g: number) => number): Exam => exam(undefined, { talks: ['web', 'godot', 'kiln'].flatMap((arm) => GAMES.map((game, g) => ({ game, arm, said: arm === 'kiln' ? k(g) : 3 }))) });
  assert.equal(answers(said(() => 3), 'kiln')[5], 'not met', 'as often is not less');
  assert.equal(answers(said((g) => (g < 3 ? 2 : 3)), 'kiln')[5], 'cannot tell', 'three games of twelve: one in eight by chance');
  assert.equal(answers(said((g) => (g < 5 ? 2 : 3)), 'kiln')[5], 'met');
});

test('finish: a step ends a way that has lost beyond chance, and only that', () => {
  assert.match(over(exam((arm) => ({ usd: arm === 'kiln' ? 0.6 : 0.25 }), undefined, 1), 'kiln')!, /it costs 2\.40 of web/);
  assert.match(over(exam((arm, g) => (arm === 'kiln' && g < 2 ? { kept: 3 } : {}), undefined, 1), 'kiln')!, /0 of 2 of its own/);
  assert.match(over(exam(() => ({ planted: { planted: 5, caught: 3 } }), undefined, 1), 'kiln')!, /60% of what is planted/);
  assert.equal(over(exam((arm, g) => ({ usd: arm === 'kiln' ? 0.55 * (g % 2 ? 2 : 0.5) : 1 }), undefined, 1), 'kiln'), undefined);
});

test('finish: what is locked opens with its key alone, whole or in part, and is what its hash says', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finish-pack-')), tool = fileURLToPath(new URL('../bench/finish/pack.ts', import.meta.url)), run = (key: string, ...a: string[]): { status: number | null; stdout: string } => spawnSync(process.execPath, ['--no-warnings', tool, ...a], { encoding: 'utf8', env: { ...process.env, KILN_FINISH_KEY: key } });
  try {
    const at = (f: string): string => join(dir, f), here: Files = { 'games.json': { text: Buffer.from('[]'), runs: false }, 'requests/g01.md': { text: Buffer.from('a request'), runs: false }, 'refs/g01/web/verify': { text: Buffer.from('#!/bin/sh\n'), runs: true } };
    writeAll(here, at('games')); assert.equal(run('', 'key', at('k')).status, 0);
    const key = readFileSync(at('k'), 'utf8').trim(); assert.match(key, /^[0-9a-f]{64}$/); assert.equal(run('', 'key', at('k')).status, 1, 'a key is never written over');
    const said = run(key, 'lock', at('games'), at('x')); assert.equal(said.status, 0, said.stdout); assert.ok(!said.stdout.includes(key));
    assert.ok(!readFileSync(at('x')).includes('a request')); assert.equal((statSync(at('x')).size - 28) % (256 * 1024), 0);
    assert.equal(run(key, 'open', at('x'), at('all')).status, 0);
    const back = readAll(at('all')); assert.deepEqual(Object.keys(back).sort(), ['games.json', 'look.ts', 'refs/g01/web/verify', 'requests/g01.md', 'stage.ts']);
    assert.equal(back['requests/g01.md'].text.toString(), 'a request'); if (process.platform !== 'win32') assert.ok(back['refs/g01/web/verify'].runs);
    assert.equal(run(key, 'open', at('x'), at('some'), '--only', 'requests').status, 0); assert.deepEqual(Object.keys(readAll(at('some'))).sort(), ['games.json', 'requests/g01.md']);
    assert.match(run('0'.repeat(64), 'open', at('x'), at('no')).stdout, /K005 the key does not open/); assert.match(run('', 'open', at('x'), at('no')).stdout, /K002/);
    writeFileSync(at('x.sha256'), `${'0'.repeat(64)}  x\n`); assert.match(run(key, 'open', at('x'), at('no')).stdout, /SHA-256 differs/);
    assert.throws(() => writeAll({ '../out': { text: Buffer.from(''), runs: false } }, at('no')), /outside the folder/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const CARD: Card = { game: 'frogger', first: '개구리가 길을 건너는 게임을 만들어 줘.', how: 'Arrows hop.', facts: Array.from({ length: 10 }, (_, i) => ({ n: i + 1, fact: `fact ${i + 1}`, say: `그게 아니라, ${i + 1}번이야.`, twist: i < 4 })), breaks: [{ fact: 1, file: 'board.js', from: 'g.frog.x += l.v;', to: '' }, { fact: 2, file: 'board.js', from: 'if (touching(g, l, SIZE / 2)) lose(g); ', to: '' }, { fact: 5, file: 'game.js', from: 'requestAnimationFrame(frame);\n}', to: 'requestAnimationFrame(frame); }' }, { fact: 7, file: 'index.html', from: '<html', to: '<html ' }] };

test('finish: "that is not it" is counted to "that is it", one thing at a time, and never without an end', async () => {
  const wrong = new Set([3, 8, 2]), heard: (string | undefined)[] = [], free = { usd: 0.1, seconds: 10 };
  const good = await talk(CARD, 'web', { make: (w) => { heard.push(w); if (w) wrong.delete(CARD.facts.find((f) => f.say === w)!.n); return Promise.resolve(free); }, see: () => Promise.resolve({ wrong: [...wrong], usd: 0.01 }) });
  assert.deepEqual([good.said, good.it, good.facts], [3, true, [2, 3, 8]], 'in the order of the card'); assert.deepEqual(heard, [undefined, CARD.facts[1].say, CARD.facts[2].say, CARD.facts[7].say]);
  assert.ok(Math.abs(good.usd.maker - 0.4) < 1e-9 && good.seconds === 40);
  const deaf = await talk(CARD, 'web', { make: () => Promise.resolve(free), see: () => Promise.resolve({ wrong: [1], usd: 0 }) }); assert.deepEqual([deaf.said, deaf.words.length, deaf.it], [MOST + 1, MOST, false]);
  const poor = await talk(CARD, 'web', { make: (w) => Promise.resolve({ ...free, cut: !!w }), see: () => Promise.resolve({ wrong: [1], usd: 0 }) }); assert.deepEqual([poor.said, poor.it], [MOST + 1, false]);
  let n = 0; const own = await talk(CARD, 'web', { make: () => Promise.resolve(free), see: () => Promise.resolve(n++ ? { wrong: [], usd: 0 } : { wrong: [], own: '그게 아니라, 더 밝아야 해.', usd: 0 }) }); assert.deepEqual([own.said, own.own], [1, 1]);
  assert.equal((await talk(CARD, 'web', { make: () => Promise.resolve({ ...free, broke: 'the API' }), see: () => Promise.reject(new Error('not asked')) })).void, 'the API');
});

test('finish: who looked where the cards are is found out, and a folder of a like name is not it', () => {
  assert.deepEqual(['cat /x/games/cards/g01.json', 'ls /x/games', 'ls /x/games"', 'ls /x/games-2/a', 'ls /x/gamesout', ''].map((l) => lookedIn(l, '/x/games')), [true, true, true, false, false, false]);
});

test('finish: the person hears of no way, and an answer that leaves a fact out is none', () => {
  const p = personPrompt(CARD, 'Arrows. Made with Godot 4.8 / Kiln, runs in the browser.'); assert.doesNotMatch(p, /godot|kiln|browser/i); assert.match(p, /fact 10/);
  const all = Object.fromEntries(CARD.facts.map((f) => [f.n, true]));
  assert.deepEqual(readPerson(JSON.stringify({ facts: { ...all, 4: false }, own: '그게 아니라, 다른 거.' }), CARD), { wrong: [4] }, 'a sentence of its own only when all ten are so');
  assert.deepEqual(readPerson(`I saw it.\n${JSON.stringify({ facts: all, own: null })}`, CARD), { wrong: [] }); assert.equal(readPerson('{"facts": {"1": true}}', CARD), undefined);
  for (const w of ['web', 'godot', 'kiln'] as const) assert.doesNotMatch(makerPrompt(CARD.first, w), /REQUEST\.md|fact/);
  assert.match(faulty([{ press: 'Enter' }])!, /nothing is looked at/); assert.match(faulty([{ press: 'Q' }, { look: true }])!, /no key 'Q'/); assert.match(faulty([{ wait: 100 }, { look: true }])!, /90 at most/); assert.equal(faulty([{ hold: 'Up', seconds: 2 }, { click: [3, 4] }, { look: true }]), undefined);
});

test('finish: the person is tried on games whose answer is known, and must pass before it counts', () => {
  const t = trials([CARD, CARD]); assert.deepEqual(t.map((x) => x.facts), [[], [1], [2, 5, 7], [], [2], [5, 7, 1]]);
  const k = known(CARD, [1, 2]); try { const text = (): string => readFileSync(join(k.dir, 'board.js'), 'utf8'); assert.ok(!text().includes('g.frog.x += l.v;')); k.mend(CARD.facts[0].say); assert.ok(text().includes('g.frog.x += l.v;') && !text().includes('SIZE / 2)) lose(g)')); assert.equal(readFileSync(join(k.dir, 'HOW.txt'), 'utf8'), CARD.how); } finally { k.drop(); }
  const tried = (right: number, broken: number, same: number): boolean => fits([...Array.from({ length: 12 }, (_, i) => ({ game: 'g', facts: [], said: i < right ? 0 : 1, second: { same, of: 10 } })), ...Array.from({ length: 24 }, (_, i) => ({ game: 'g', facts: [1], said: i < broken ? 1 : 2, second: { same, of: 10 } }))]).fit;
  assert.deepEqual([tried(11, 20, 9), tried(10, 24, 10), tried(12, 19, 10), tried(12, 24, 8), fits([]).fit], [true, false, false, false, false]);
});

test('finish: one more way is a file and no code; it is asked, paid and named beside the others', () => {
  const dir = mkdtempSync(join(tmpdir(), 'finish-plug-'));
  try {
    writeFileSync(join(dir, 'more.json'), JSON.stringify([{ name: 'godot-checked', way: 'godot', says: 'Run `check` before you stop.', mcp: { check: { command: '$HERE/serve' } }, bin: { check: ['$DEPS/check'] }, files: '$HERE/laid' }]));
    writeAll({ 'AGENTS.md': { text: Buffer.from('how to check'), runs: false } }, join(dir, 'laid'));
    const more = plugs(join(dir, 'more.json')), three = plan('step'), four = plan('step', false, 1, more); assert.deepEqual(plugs(''), []);
    assert.deepEqual(four.filter((g) => !g.as), three, 'the three are asked as they were'); assert.equal(four.filter((g) => g.as).length, 6); assert.equal(nameOf(four.find((g) => g.as)!), 'snake-godot-checked-1');
    assert.equal(PROMPT('godot', false, more[0]).replace(' Run `check` before you stop.', ''), PROMPT('godot')); assert.deepEqual([capOf('finish', ['web', 'godot', 'kiln'], false), capOf('finish', ['web', 'godot', 'kiln'], false, 1)], [30, 40]);
    const run = join(dir, 'a', 'run'), kit = prepare('godot', 'snake', run, undefined, more[0]) as { mcp: { mcpServers: Record<string, { command: string }> }; allowed: string };
    assert.equal(kit.mcp.mcpServers.check.command, `${dir}/serve`); assert.ok(kit.mcp.mcpServers.godot); assert.match(kit.allowed, /mcp__check/); assert.equal(readFileSync(join(run, 'AGENTS.md'), 'utf8'), 'how to check'); assert.match(readFileSync(join(dir, 'a', 'bin', 'check'), 'utf8'), /\/check' "\$@"/);
    writeFileSync(join(dir, 'bad.json'), '[{"name":"web","way":"web"}]'); assert.throws(() => plugs(join(dir, 'bad.json')), /a name of its own/);
    const r = (way: 'web' | 'godot' | 'kiln', as?: string): RunRecord => ({ game: 'g01', way, rep: 1, ...(as ? { as } : {}), usd: 0, seconds: 0, wall: 0, turns: 0, output: 0, cacheRead: 0, cut: false, peeked: false, model: '' });
    assert.deepEqual(pairsOf([r('web'), r('godot'), r('kiln'), r('godot', 'godot-checked')], true).map((p) => [p.a, p.b].sort().join(' ')).sort(), ['godot godot-checked', 'godot godot-checked', 'godot kiln', 'godot kiln', 'godot-checked web', 'godot-checked web', 'kiln web', 'kiln web']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
