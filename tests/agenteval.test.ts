// scripts/agenteval.ts without a key: a fake client answers, the engine grades for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TASKS, evaluate, files, grade, main, usdOf, worstUsd } from '../scripts/agenteval.ts';
import type { Client } from '../scripts/agenteval.ts';

const coin = TASKS.find((t) => t.id === 'coin')!;
const good = '```kiln\nworld hz=60 gravity=0,0\nentity hero\n  pos 1 1\n  box 1 1\n  vel\n  ctrl 5\nentity coin\n  pos 5 3\n  box 1 1\n  trigger hero got action=despawn-self\n```';
const usage = { input_tokens: 100, output_tokens: 1000, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0 };

/** A client that answers from a list, and remembers what it was sent. */
function fake(replies: string[]): Client & { sent: Record<string, unknown>[] } {
  const sent: Record<string, unknown>[] = [];
  return { sent, messages: { create: async (p) => { sent.push(structuredClone(p)); return { content: [{ type: 'text', text: replies[sent.length - 1] ?? '' }], usage, stop_reason: 'end_turn' }; } } };
}
const tmp = (): string => mkdtempSync(join(tmpdir(), 'agenteval-test-'));

test('files takes the first kiln block and the input block', () => {
  assert.deepEqual(files('x\n```kiln\na\n```\n```input\n0 left down\n```'), { scene: 'a\n', input: '0 left down\n' });
  assert.equal(files('no blocks').scene, undefined);
});

test('grade: a scene that does not check fails with the engine\'s words; a good one passes through solve', () => {
  const bad = grade(join(tmp(), 'a'), coin, '```kiln\nentity hero\n  bogus 1\n```');
  assert.equal(bad.pass, false);
  assert.match(bad.diag, /kiln check[\s\S]*E /);
  assert.equal(grade(join(tmp(), 'b'), coin, good).pass, true);
});

test('a failure goes back to the model with the diagnosis, and a fix counts', async () => {
  const api = fake(['I forgot the file.', good]);
  const { results, spent, stopped } = await evaluate({ models: ['claude-opus-5-5'], tasks: [coin], maxUsd: 10, effort: 'medium', fixes: 2, out: tmp(), system: 'SYSTEM' }, api, undefined, () => {});
  assert.equal(stopped, false);
  assert.deepEqual([results[0].pass, results[0].fixes, results[0].calls], [true, 1, 2]);
  assert.equal(spent, 2 * usdOf('claude-opus-5-5', usage));
  const second = api.sent[1] as { messages: { role: string; content: unknown }[]; system: { cache_control?: unknown }[] };
  assert.match(String(second.messages[2].content), /no ```kiln block/);
  assert.deepEqual(second.system[0].cache_control, { type: 'ephemeral' });
});

test('a model that never gets it right stops after the fixes allowed', async () => {
  const api = fake(['a', 'b', 'c', 'd']);
  const { results } = await evaluate({ models: ['claude-sonnet-5-5'], tasks: [coin], maxUsd: 10, effort: 'medium', fixes: 2, out: tmp(), system: 'S' }, api, undefined, () => {});
  assert.deepEqual([results[0].pass, results[0].calls], [false, 3]);
});

test('the cap stops before a call whose worst case would pass it', async () => {
  const api = fake([good]);
  const cap = worstUsd('claude-opus-5-5', 10) / 2;
  const { results, stopped } = await evaluate({ models: ['claude-opus-5-5'], tasks: [coin], maxUsd: cap, effort: 'medium', fixes: 2, out: tmp(), system: 'S' }, api, undefined, () => {});
  assert.equal(stopped, true);
  assert.equal(api.sent.length, 0);
  assert.match(results[0].stop ?? '', /^cap/);
});

test('--dry sends nothing; a run writes results, a summary and a ledger line per model', async () => {
  const lines: string[] = [];
  let made = 0;
  assert.equal(await main(['--dry', '--tasks', 'coin'], { system: 'S', log: (s) => lines.push(s), client: async () => { made++; return fake([]); } }), 0);
  assert.equal(made, 0);
  assert.match(lines.at(-1)!, /nothing sent/);
  const out = tmp(), ledger = join(out, 'ledger.jsonl');
  const code = await main(['--tasks', 'coin', '--out', out, '--ledger', ledger], { system: 'S', log: () => {}, client: async () => fake([good, good]) });
  assert.equal(code, 0);
  const r = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
  assert.equal(r.results.length, 2);
  assert.match(readFileSync(join(out, 'summary.md'), 'utf8'), /\| claude-opus-5-5 \| 1\/1 \|/);
  const rows = readFileSync(ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(rows.map((x) => [x.spec, x.model, x.note]), [['agenteval', 'claude-opus-5-5', 'passed 1/1 tasks'], ['agenteval', 'claude-sonnet-5-5', 'passed 1/1 tasks']]);
});
