// The M2 run with a model that is written here: what is sent, what it may cost, what each arm is told. Nothing is sent.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CALL_USD, filesIn, judge, request, run, system, table } from './m2.ts';
import { keys, open, publish, usable } from './m2seal.ts';
import type { Reply, Send } from './m2.ts';

const M = 'claude-sonnet-5-6', dir = (): string => mkdtempSync(join(tmpdir(), 'kiln-m2-test-')), SYS = 'x'.repeat(30000);
const reply = (text: string, more: Partial<Reply> = {}): Reply => ({ content: [{ type: 'text', text }], text, usage: { input_tokens: 100, output_tokens: 4000 }, stop: 'end_turn', ms: 5, ...more });
const GAME = '=== CHECKS.md\n> request: a\n=== game.kiln\nworld hz=60\n';
const problems = [{ n: 1, s: 'one' }, { n: 2, s: 'two' }], quiet = (): void => {};

test('files of a reply, with and without fences', () => {
  assert.deepEqual(filesIn('ok\n=== CHECKS.md\n```md\n> a\n```\n=== a.b.input\n1 left down\n'), { files: { 'CHECKS.md': '> a\n', 'a.b.input': '1 left down\n' }, wrong: [] });
  assert.equal(filesIn('=== ../x.ts\nhi').wrong.length, 1);
  assert.equal(filesIn('=== /etc/x.ts\nhi').wrong.length, 1);
  assert.equal(filesIn('sorry').wrong.length, 1);
});

test('no measured request or answer is in what is sent, and the prompt ends with the form', () => {
  const s = system(), set = JSON.parse(readFileSync(new URL('../sentence-make/blind/2.json', import.meta.url), 'utf8')) as { s: string; must: string[] }[];
  for (const x of set.slice(0, 10)) for (const t of [x.s, ...x.must]) assert.ok(!s.includes(t), t);
  assert.match(s, /=== NAME[\s\S]*> request:/);
  assert.doesNotMatch(s, /unproved|Then prove DIR/);
  assert.match(s, /2\. Then the game: SCENE/);
});

test('a call is never made that could cost more than its cap', () => {
  for (const m of [M, 'claude-opus-5-6']) for (const tokens of [0, 20000, 60000]) { const { worst } = request(m, SYS, { turns: [], tokens }, 'q', 'medium'); assert.ok(worst <= CALL_USD + 1e-9 || tokens > 20000, `${m} ${tokens} ${worst}`); }
});

test('both arms go on from one draft, and each hears only its own answer', async () => {
  const sent: Record<string, any>[] = [], heard: string[] = [], out = dir();
  const send: Send = async (r) => { sent.push(structuredClone(r)); return reply(GAME); };
  const got = await run({ problems, models: [M], effort: 'medium', max: 4, out, sys: SYS, log: quiet }, send, (arm) => { heard.push(arm); return { text: `answer of ${arm}\nwrong: x`, ok: false, ms: 1 }; });
  assert.equal(got.calls, 2 * (1 + 2 * 3));
  assert.deepEqual(got.rows.map((r) => `${r.n}${r.arm}${r.fixes}${r.ended}`), ['1prove3fixes used', '1test3fixes used', '2test3fixes used', '2prove3fixes used']);
  for (const r of sent) { const t = JSON.stringify(r.messages); assert.ok(!(t.includes('answer of prove') && t.includes('answer of test'))); }
  assert.equal(got.rows[0].proof, 'wrong');
  // The folders to be counted do not tell the arm.
  assert.equal(readdirSync(join(out, 'finished')).length, 4);
  for (const id of readdirSync(join(out, 'finished'))) assert.match(id, /^[0-9a-f]{8}$/);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(out, 'arms.json'), 'utf8'))).length, 4);
});

test('what goes out does not tell the arm, and the key opens the rest', async () => {
  const work = dir(), out = dir(), k = keys();
  const got = await run({ problems, models: [M], effort: 'medium', max: 4, out: work, sys: SYS, log: quiet }, async () => reply(GAME), (arm) => ({ text: `answer of ${arm}\nwrong: x`, ok: false, ms: 1 }));
  publish(work, out, k.pub, '14 calls');
  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  for (const f of files) { assert.equal(statSync(f).mtimeMs, 1000); assert.doesNotMatch(readFileSync(f, 'utf8'), /prove|"test"|answer of/, f); }
  assert.deepEqual(readdirSync(out).sort(), ['finished', 'sealed.json', 'totals.md']);
  const sealed = readFileSync(join(out, 'sealed.json'), 'utf8'), back = open(sealed, k.pem);
  assert.deepEqual(Object.keys(JSON.parse(back['arms.json'])).sort(), got.rows.map((r) => r.id).sort());
  assert.throws(() => open(sealed, keys().pem));
  // Asked before anything is sent.
  assert.throws(() => usable('')); assert.throws(() => usable('no key')); usable(k.pub);
});

test('it stops at an answer that is ok, at the calls of a pilot, and at the cap', async () => {
  let k = 0;
  const ok = await run({ problems, models: [M], effort: 'low', max: 4, out: dir(), sys: SYS, log: quiet }, async () => reply(GAME), (arm) => ({ text: 'right: x', ok: arm === 'test' || k++ > 0, ms: 1 }));
  assert.equal(ok.rows.filter((r) => r.ended === 'ok').length, 4);
  const seen: string[] = [];
  const pilot = await run({ problems, models: ['claude-opus-5-6', M], effort: 'low', max: 4, calls: 5, fixes: 1, out: dir(), sys: SYS, log: quiet }, async (r) => { seen.push(r.model as string); return reply(GAME); }, () => ({ text: 'wrong: x', ok: false, ms: 1 }));
  assert.deepEqual(seen, ['claude-opus-5-6', 'claude-opus-5-6', 'claude-opus-5-6', M, M]);
  assert.equal(pilot.calls, 5); assert.match(pilot.stopped!, /5 calls made/);
  const cap = await run({ problems, models: [M], effort: 'low', max: 0.3, out: dir(), sys: SYS, log: quiet }, async () => reply(GAME, { usage: { input_tokens: 9000, output_tokens: 9000 } }), () => ({ text: 'wrong: x', ok: false, ms: 1 }));
  assert.ok(cap.spent <= 0.3); assert.match(cap.stopped!, /at the most for the next, of \$0.3/);
  const failing = await run({ problems, models: [M], effort: 'low', max: 0.4, out: dir(), sys: SYS, log: quiet }, async () => { throw new Error('no net'); }, () => ({ text: '', ok: false, ms: 1 }));
  assert.ok(failing.spent > 0 && failing.spent <= 0.4);
});

test('a reply that was cut off makes a void game, not a wrong one', async () => {
  const got = await run({ problems: [problems[0]], models: [M], effort: 'low', max: 4, out: dir(), sys: SYS, log: quiet }, async () => reply(GAME, { stop: 'max_tokens' }), () => ({ text: 'wrong: x', ok: false, ms: 1 }));
  assert.equal(got.calls, 1);
  assert.deepEqual(got.rows.map((r) => r.ended), ['cut off', 'cut off']);
  assert.match(table(got.rows), /\| prove \| 0 \| 1 \| 0 \|/);
});

test('the prover works in the locked process, and one that fails is no answer to a game', async () => {
  const d = dir(), says = judge(dir());
  const files: Record<string, string> = {
    'CHECKS.md': '> request: walk right\n> no win: a toy\n> no lose: a toy\n| # | Is | Do | See | Words |\n|---|---|---|---|---|\n| 1 | control | press right | it goes right | walk right |\n',
    'a.kiln': 'world hz=60\nentity cat\n  pos 2 5\n  vel\n  box 1 1\n  ctrl 4\n',
    'a.right.input': '# check 1\nexpect at 1 cat.pos.x <= 3\nexpect at 20 cat.pos.x > 2\n\n1 right down\n20 right up\n',
  };
  for (const [f, t] of Object.entries(files)) writeFileSync(join(d, f), t);
  const a = says('prove', d);
  assert.match(a.text.trim().split('\n').at(-1)!, /^(right|unproved)/, a.text);
  assert.equal(a.broke, undefined);
  const got = await run({ problems: [problems[0]], models: [M], effort: 'low', max: 4, out: dir(), sys: SYS, log: quiet }, async () => reply(GAME), (arm) => ({ text: arm === 'prove' ? 'Error: no such place' : 'ok', ok: arm === 'test', ms: 1, broke: arm === 'prove' }));
  assert.deepEqual(got.rows.map((r) => [r.arm, r.ended, r.proof]), [['prove', 'error', 'none'], ['test', 'ok', 'none']]);
});

test('a script of the model cannot read outside the engine and its game, nor see a key', () => {
  const d = dir(), kept = dir(), secret = join(dir(), 'secret.txt');
  writeFileSync(secret, 'hidden-words'); process.env.ANTHROPIC_API_KEY ??= 'not-a-key-hidden';
  writeFileSync(join(d, 'game.kiln'), 'world hz=60\nuse ./g.ts\nentity a\n  pos 0 0\nexpect at 1 a.pos.x == 0\n');
  const g = (body: string): string => { writeFileSync(join(d, 'g.ts'), `const P = (globalThis as any)['pro' + 'cess'], fs = P.getBuiltinModule('fs'), cp = P.getBuiltinModule('child_' + 'pro' + 'cess');\nlet got = '';\ntry { ${body} } catch (e) { got = 'no ' + e.code; }\nthrow new Error('got ' + got);\n`); return judge(kept)('test', d).text; };
  assert.match(g(`got = fs.readFileSync(${JSON.stringify(secret)}, 'utf8')`), /ERR_ACCESS_DENIED/);
  assert.match(g("got = fs.readFileSync('/pr' + 'oc/' + P.ppid + '/environ', 'utf8')"), /ERR_ACCESS_DENIED/);
  assert.match(g("got = cp.execSync('id').toString()"), /ERR_ACCESS_DENIED/);
  assert.match(g("got = String(P.env.ANTHROPIC_API_KEY)"), /got undefined/);
  assert.ok(existsSync(secret));
});
