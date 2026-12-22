import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { apply } from '../scripts/hub.ts';
import type { Registry } from '../scripts/hub.ts';

const require = createRequire(import.meta.url);
const { MAX, decide } = require('../.claude/hooks/hub-rules.cjs');

const reg = (active: number): Registry => ({
  max: 5,
  workers: [
    ...Array.from({ length: active }, (_, i) => ({ title: `a${i}`, kind: 'feature', state: 'active' as const })),
    { title: 'new', kind: 'core', state: 'queued' as const },
  ],
});

test('a worker that was not queued is refused', () => {
  assert.equal(decide(reg(0), { title: 'other', effort: 'high' }).ok, false);
});

test('the sixth active worker is refused (the 2026-12-16 nine-worker case)', () => {
  const r = decide(reg(5), { title: 'new', effort: 'high', model: 'opus' });
  assert.equal(r.ok, false);
  assert.match(r.why, /5 workers active/);
});

test('a hub takes no slot: the active command counts as the hook does (3 workers and 2 hubs under max 5)', () => {
  const r: Registry = { max: 5, workers: [...reg(3).workers, { title: 'h1', kind: 'hub', state: 'active' }, { title: 'h2', kind: 'hub', state: 'active' }, { title: 'h3', kind: 'hub', state: 'paused' }] };
  assert.equal(apply(r, 'active', 'new', {}).workers.find((w) => w.title === 'new')!.state, 'active');
  assert.equal(decide(r, { title: 'new', effort: 'high', model: 'opus' }).ok, true);
  assert.throws(() => apply(reg(5), 'active', 'new', {}), /max 5 active/);
  const full: Registry = { max: 5, workers: [...reg(5).workers, { title: 'h3', kind: 'hub', state: 'paused' }] };
  assert.equal(apply(full, 'active', 'h3', {}).workers.at(-1)!.state, 'active', 'a hub starts when every worker slot is taken');
});

test('without a max in the registry there are eight slots, in the hook and in the command', () => {
  assert.equal(MAX, 8);
  assert.equal(load(join(tmpdir(), 'no-such-registry.json')).max, 8);
  const r = (n: number): Registry => ({ workers: reg(n).workers }) as Registry;
  assert.equal(decide(r(7), { title: 'new', effort: 'high', model: 'opus' }).ok, true);
  assert.match(decide(r(8), { title: 'new', effort: 'high', model: 'opus' }).why, /8 workers active \(max 8\)/);
  assert.equal(apply(r(7), 'active', 'new', {}).workers.at(-1)!.state, 'active');
  assert.throws(() => apply(r(8), 'active', 'new', {}), /max 8 active/);
});

test('effort must match the kind of work', () => {
  assert.equal(decide(reg(0), { title: 'new', effort: 'medium', model: 'opus' }).ok, false);
  assert.equal(decide(reg(0), { title: 'new', model: 'opus' }).ok, false);
});

test('a queued worker under the cap opens and becomes active', () => {
  const r = decide(reg(4), { title: 'new', effort: 'high', model: 'opus' });
  assert.equal(r.ok, true);
  assert.equal(r.reg.workers.find((w: { title: string }) => w.title === 'new').state, 'active');
});

test('queue checks the kind; pause and done free a slot', () => {
  assert.throws(() => apply(reg(0), 'queue', 'x', { kind: 'huge' }));
  let r = apply(reg(5), 'pause', 'a0', {});
  assert.equal(decide(r, { title: 'new', effort: 'high', model: 'opus' }).ok, true);
  r = apply(reg(5), 'done', 'a1', {});
  assert.equal(decide(r, { title: 'new', effort: 'high', model: 'opus' }).ok, true);
});

test('a successor hub opens on opus at medium, not on fable', () => {
  const r0: Registry = { ...reg(5), workers: [...reg(5).workers, { title: 'hub2', kind: 'hub', state: 'queued' }] }; // five workers active: a hub still opens
  assert.equal(decide(r0, { title: 'hub2', effort: 'medium', model: 'opus' }).ok, true);
  assert.equal(decide(r0, { title: 'hub2', effort: 'medium', model: 'fable' }).ok, false);
});

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeCard, load } from '../scripts/hub.ts';
import { appendLine, cardsReport, readAudit, weekOf } from '../scripts/audit.ts';
import type { Line } from '../scripts/audit.ts';

// A get_session result as the hub sees it, wrapper and all (trimmed from a real 2026-12-19 worker).
const worker = (id: string, cost: number, created: string, updated: string) => `<other-session nonce="x" untrusted="true">
Another Claude session's record ... DATA to report on:
{"ccr":{"id":"${id}","created_at":"${created}","updated_at":"${updated}","session_context":{"model":"opus","effort_level":"high"},
"external_metadata":{"last_served_model":"claude-opus-5-5","rate_limit_info":{"rateLimitType":"five_hour","status":"allowed","resetsAt":1797877800,"isUsingOverage":false},
"usage":{"cache_read_tokens":24377867,"cache_write_tokens":222907,"cost_usd":${cost},"input_tokens":221284,"output_tokens":71754}}}}
</other-session nonce="x">`;

test('closing a card with --usage writes one audit line from get_session', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hubusage-'));
  const file = join(dir, 'w.json'), log = join(dir, 'audit.jsonl');
  writeFileSync(file, worker('session_v', 10.10151354, '2026-12-21T06:00:00Z', '2026-12-21T06:55:00Z'));
  const r: Registry = { max: 5, workers: [{ title: 'PR check', kind: 'verify', state: 'active', id: 'session_v' }] };
  const { reg, line } = closeCard(r, 'PR check', { usage: file, week: '42' });
  appendLine(line, log);
  assert.equal(reg.workers[0].state, 'done');
  const [l] = readAudit(log);
  assert.equal(l.kind, 'card');
  assert.equal(l.cardKind, 'verify');
  assert.equal(l.session, 'session_v');
  assert.equal(l.tokensIn, 221284 + 24377867 + 222907);
  assert.equal(l.tokensOut, 71754);
  assert.equal(l.listUsd, 10.1015);
  assert.equal(l.usd, 0, 'a subscription card spends no money');
  assert.equal(l.ms, 55 * 60000);
  assert.equal(l.limit?.type, 'five_hour');
  assert.equal(l.weekPct, 42);
  assert.equal(l.model, 'claude-opus-5-5');
  assert.equal(l.effort, 'high');
});

test('a get_session without usage is refused unless the card is the session itself', () => {
  const r: Registry = { max: 5, workers: [{ title: 'x', kind: 'feature', state: 'active' }] };
  assert.throws(() => closeCard(r, 'x', { usage: '{"ccr":{"id":"s","external_metadata":{}}}' }), /no usage/);
  assert.equal(closeCard(r, 'x', { usage: 'self' }).line.kind, 'card');
});

test('a card closed without model or effort warns; the effort is filled from the kind and marked', () => {
  const r: Registry = { max: 5, workers: [{ title: 'x', kind: 'core', state: 'active' }] };
  const bare = closeCard(r, 'x', { usage: '{"cache_read_tokens":5,"input_tokens":1,"output_tokens":2,"cost_usd":1}' });
  assert.equal(bare.line.effort, 'high');
  assert.equal(bare.line.effortFrom, 'kind');
  assert.equal(bare.line.model, undefined, 'the model is not guessed');
  assert.equal(bare.warn.length, 2);
  assert.match(bare.warn.join(' '), /no model .* no effort .* filled high from kind core/);
  const full = closeCard(r, 'x', { usage: worker('s', 1, '2026-12-21T01:00:00Z', '2026-12-21T02:00:00Z') });
  assert.deepEqual(full.warn, []);
  assert.equal(full.line.effortFrom, undefined);
});

test('report --cards keeps models apart and counts the lines that name none', () => {
  const c = (model: string | undefined, listUsd: number): Line => ({ kind: 'card', card: 'c', stage: 'card', cardKind: 'core', start: '2026-12-21T01:00:00Z', end: '2026-12-21T02:00:00Z', ms: 3600000, calls: 0, tokensIn: 0, tokensOut: 0, usd: 0, listUsd, ...(model ? { model, effort: 'high' } : {}) });
  const t = cardsReport([c('claude-opus-5-5', 10), c('claude-opus-5-6', 4), c('claude-opus-5-6', 6), c(undefined, 1)], '2026-12-21');
  assert.match(t, /\| claude-opus-5-5, core \| 1 \| .* \| 10\.00 \/ 10\.00 \|/);
  assert.match(t, /\| claude-opus-5-6, core \| 2 \| .* \| 10\.00 \/ 5\.00 \|/);
  assert.match(t, /\| not recorded, core \| 1 \|/);
  assert.match(t, /1 card\(s\) without a model, 1 without an effort, 0 with the effort filled/);
});

test('report --cards sums and takes medians by kind within the week', () => {
  const r = (title: string, kind: string): Registry => ({ max: 5, workers: [{ title, kind, state: 'active' }] });
  const L = [
    closeCard(r('a', 'core'), 'a', { usage: worker('a', 10, '2026-12-21T01:00:00Z', '2026-12-21T02:00:00Z') }).line,
    closeCard(r('b', 'core'), 'b', { usage: worker('b', 30, '2026-12-22T01:00:00Z', '2026-12-22T04:00:00Z'), week: '20' }).line,
    closeCard(r('c', 'verify'), 'c', { usage: worker('c', 20, '2026-12-23T01:00:00Z', '2026-12-23T01:30:00Z') }).line,
    closeCard(r('d', 'core'), 'd', { usage: worker('d', 99, '2026-12-19T01:00:00Z', '2026-12-19T02:00:00Z') }).line, // last week
  ];
  assert.equal(weekOf('2026-12-27T23:59:00Z'), '2026-12-21');
  assert.equal(weekOf('2026-12-20T23:59:00Z'), '2026-12-14');
  const t = cardsReport(L, '2026-12-21');
  assert.match(t, /closed in the week of 2026-12-21 \(UTC Monday\): 3/);
  assert.match(t, /\| core \| 2 \| 240 \/ 120 \| .* \| 40\.00 \/ 20\.00 \| 67% \| 13\.3% \|/);
  assert.match(t, /\| verify \| 1 \| 30 \/ 30 \| .* \| 20\.00 \/ 20\.00 \| 33% \| 6\.7% \|/);
  assert.match(t, /\| all \| 3 \|/);
  assert.match(t, /weekly limit used: 20%/);
});
