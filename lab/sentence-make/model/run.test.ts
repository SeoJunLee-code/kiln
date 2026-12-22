// The harness, with no key and no money: node --test lab/sentence-make/model/run.test.ts
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { answerGiven } from '../answer.ts';
import { PRACTICE } from '../practice.ts';
import { CALL_USD, SYSTEM, givenOf, request, run, worst } from './run.ts';
import type { Reply, Send } from './run.ts';
const OWL = 'an owl drops pebbles on mice that run along the ground, 12 mice before dawn', GOOD = SYSTEM.slice(SYSTEM.indexOf('{"drop":["touch t1 t2"]')), out = (): string => mkdtempSync(join(tmpdir(), 'kiln-m2-')), quiet = (): void => { /* */ };
const says = (text: string, output = 400): Reply => ({ text, first: 400, last: 1500, usage: { input_tokens: 1200, output_tokens: output }, stop: 'end_turn' });
const M = ['claude-opus-5-6', 'claude-sonnet-5-6'];

test('the example the model is shown is a game the engine proves', async () => { const a = await answerGiven(OWL, givenOf(GOOD)!, out()); assert.match(a.text, /^rules ok/m, a.text); });
test('no sentence that is measured, and no answer of one, is in the prompt', () => {
  const sets = [1, 2].flatMap((n) => JSON.parse(readFileSync(new URL(`../blind/${n}.json`, import.meta.url), 'utf8')) as { s: string; must: string[]; win?: string; lose?: string }[]);
  assert.equal(sets.length, 60);
  for (const x of [...sets.flatMap((q) => [q.s, ...q.must, q.win ?? q.s, q.lose ?? q.s]), ...PRACTICE.map((p) => p.text)]) if (!/^not said/.test(x)) assert.ok(!SYSTEM.includes(x), x);
});
test('no call can cost more than its cap', () => { for (const m of M) for (const s of ['짧은 문장', 'x'.repeat(300), '가'.repeat(300)]) assert.ok(worst(m, request(m, s)) <= CALL_USD + 1e-9); });
test('it stops before the call that could pass the cap', async () => { let n = 0; const send: Send = async () => { n++; return says(GOOD); }; const r = await run(Array(20).fill(OWL), M, send, { max: 0.06, out: out(), log: quiet }); assert.match(r.stopped!, /^cap/); assert.ok(r.spent <= 0.06); assert.equal(r.rows.length, n); });
test('it stops after five when four broke the form', async () => { let n = 0; const send: Send = async () => { n++; return says('I cannot'); }; const r = await run(Array(20).fill(OWL), M, send, { max: 4, out: out(), log: quiet }); assert.equal(n, 5); assert.match(r.stopped!, /5 broke the form/); });
test('it stops when calls fail, and counts them as if billed', async () => { let n = 0; const send: Send = async () => { n++; throw new Error('529 overloaded'); }; const r = await run(Array(20).fill(OWL), M, send, { max: 4, out: out(), log: quiet }); assert.equal(n, 3); assert.ok(r.spent > 0.03); });
test('a good reply is proved, and its time is the model and the proof together', async () => { const r = await run([OWL], ['claude-sonnet-5-6'], async () => says('```json\n' + GOOD + '\n```'), { max: 4, out: out(), log: quiet }); const q = r.rows[0]; assert.ok(q.form && q.proved && q.in5, JSON.stringify(q)); assert.ok(q.total > 1500 && Math.abs(q.total - q.last - q.proof) < 1); assert.ok(Math.abs(q.usd - (1200 * 2 + 400 * 10) / 1e6) < 1e-9); });
