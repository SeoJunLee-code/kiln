import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { s1, s4 } from '../scripts/blackbox.ts';

const game = (p: string): string => fileURLToPath(new URL(`../proof/ttvg/${p}/run/game`, import.meta.url));
const of = (r: Record<string, { v: string }>, v: string): string[] => Object.keys(r).filter((k) => r[k].v === v);
/** A copy of a game with one thing in its script broken. */
function broken(p: string, a: string, b: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-blackbox-'));
  cpSync(game(p), dir, { recursive: true });
  const f = join(dir, 'life.ts'), s = readFileSync(f, 'utf8');
  assert.ok(s.includes(a));
  writeFileSync(f, s.replace(a, b));
  return dir;
}

test('blackbox: a recorded S4 game its judge passed passes, and a copy with Escape broken fails that check', async () => {
  const good = await s4(game('v12/S4-kiln-3'));
  assert.deepEqual(of(good, 'none'), []);
  assert.deepEqual(of(good, 'fail').filter((k) => k !== '4 fast'), []); // a drag in one move: the engine's part, #392
  assert.ok(of(await s4(broken('v12/S4-kiln-3', 'if (esc && !g.esc) g.sel = 0;', '')), 'fail').includes('13'));
});

test('blackbox: a recorded S1 game whose judge failed the pause fails it here, and nothing else', async () => {
  const r = await s1(game('v1/S1-kiln-3'));
  assert.deepEqual(of(r, 'fail'), ['9']);
});

test('blackbox: a game whose player and camera move through a still world is played like one that scrolls', async () => {
  const r = await s1(fileURLToPath(new URL('../templates/runner', import.meta.url)));
  // The starter has no bar that moves up and down (4, 11) and one colour of sky (10); the rest it does.
  assert.deepEqual(of(r, 'pass'), ['1', '2', '3', '5', '6', '7', '8', '9', '12'], JSON.stringify(r));
});
