// The finish exam (bench/finish, docs/FINISH-2026-12-23.ko.md) without a model and without its sealed games: the sums have known answers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answers, atMost, caught, enough, flips, lines, looks, LUCK, over, tEdge, type Exam, type Run } from '../bench/finish/six.ts';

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
