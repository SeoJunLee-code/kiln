// 100,000 entities: CI cannot hold the time of a tick (the machine moves it more than the code does,
// bench/CROWD.md), but it can hold how much a tick does and where it ends. bench/crowdwork.ts counts the
// blocks of the engine's code that run; two runs give the same count to the last digit.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Work } from '../bench/crowdwork.ts';

// Blocks per entity and tick, measured 2026-12-22 on Node 24: 3.003 for things that move, 22.98 while bodies
// fall and land, 9.01 once they slide. The ceilings leave about 15% for a Node that cuts its blocks another
// way; one more branch taken by every entity in the shortest loop is already over.
const MOST: Record<string, number> = { 'drift 30': 3.45, 'fall 30': 26.5, 'fall 120': 10.4 };
// The states those ticks end in, on every OS.
const HASH: Record<string, string> = { 'drift 30': '79102678', 'fall 30': '46ad4b93', 'fall 120': '04f9a507' };

test('a tick of 100,000 entities does no more work than it did, and ends in the same state', () => {
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('../bench/crowdwork.ts', import.meta.url))], { encoding: 'utf8' });
  const rows = out.trim().split('\n').map((l) => JSON.parse(l) as Work);
  assert.deepEqual(rows.map((r) => `${r.kind} ${r.tick}`), Object.keys(MOST));
  for (const r of rows) {
    const key = `${r.kind} ${r.tick}`;
    assert.equal(r.entities, 100_000);
    assert.ok(r.perEntity >= 1, `${key}: ${r.perEntity} blocks an entity: the count missed the loop over them`);
    assert.ok(r.perEntity <= MOST[key], `${key}: ${r.perEntity.toFixed(2)} blocks per entity and tick, at most ${MOST[key]}; most in ${r.most}`);
    assert.equal(r.hash, HASH[key], key);
  }
});
