import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { apply } from '../scripts/hub.ts';
import type { Registry } from '../scripts/hub.ts';

const require = createRequire(import.meta.url);
const { decide } = require('../.claude/hooks/hub-rules.cjs');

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
