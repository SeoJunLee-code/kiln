// Box2D and Box3D hold 128 physics worlds at once. Until 2026-12-22 the 129th was no world and nobody said so: a crate on it sank
// into the floor (Box2D) or the engine crashed (Box3D). `kiln test DIR` left a world behind for every scene, so in a folder of 200
// the last 72 were judged wrong; `kiln find` left one for every try, a search of `kiln prove` kept one for every play that waited. Now one too many stops with
// K144, a command frees what it made (src/owned.ts), and a waiting play is a saved state (src/prove.ts `layBy`).
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { command } from '../src/commands.ts';
import type { CmdArgs } from '../src/commands.ts';
import { findCommand } from '../src/find.ts';
import { freeLink, loadBackend, watch } from '../src/physics.ts';
import { prove } from '../src/prove.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const BOTH = ['box2d', 'box3d'];
before(async () => { for (const b of BOTH) await loadBackend(b); });
const FALLS = (b: string): string => `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -9 1\n  box 24 1\n  solid\nentity c\n  pos 0 -4\n  box 1 1\n  rigid\n`;
/** How many worlds the backends hold more at the end of `job` than at its start, and the most at any time. */
async function count(job: () => unknown): Promise<{ left: number; most: number; made: number }> {
  const was = { ...watch }, n = { left: 0, most: 0, made: 0 };
  watch.made = (w) => { was.made?.(w); n.made++; n.most = Math.max(n.most, ++n.left); };
  watch.freed = (w) => { was.freed?.(w); n.left--; };
  try { await job(); } finally { Object.assign(watch, was); }
  return n;
}

test('worlds: a 129th at once is refused, with what to do; one freed makes room, and freeing twice frees one', () => {
  for (const b of BOTH) {
    const all: World[] = [], one = (): string => { const w = parseScene(FALLS(b)).world; for (let t = 0; t < 60; t++) step(w); all.push(w); return hash(w); };
    try {
      const first = one();
      for (let i = 1; i < 128; i++) assert.equal(one(), first, `${b} world ${i + 1}`);
      assert.throws(one, (e: Error) => { assert.match(e.message, new RegExp(`K144 .*physics=${b} holds 128 worlds at once.*freeLink`)); return true; });
      const link = all[5].link as { world: { free(): void } };
      freeLink(all[5]); link.world.free();
      assert.equal(one(), first);
      assert.throws(one, /K144/);
    } finally { for (const w of all) freeLink(w); }
  }
});

test('worlds: test DIR judges the 200th physics scene as the first', async () => {
  for (const b of BOTH) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-worlds-'));
    for (let i = 0; i < 200; i++) writeFileSync(join(dir, `s${i}.kiln`), `${FALLS(b)}expect at 60 c.pos.y > -0.1\n`);
    const r = await command('test', { file: dir });
    assert.match(r.text, /\nok scenes=200 passed=200 failed=0\n$/, b);
  }
});

const GAME = (b: string, by: number): string => `world hz=60 gravity=0,20 physics=${b}\nentity floor\n  pos -9 6\n  box 24 1\n  solid\nentity hero\n  pos 0 5\n  box 1 1\n  vel\n  body\n  ctrl speed=5\n  sprite white\nentity c\n  pos 3 4\n  box 1 1\n  rigid\n  sprite red\nentity goal\n  pos 6 5\n  box 1 1\n  trigger c win despawn:said\n  sprite lime\nentity said\n  pos 0 0\n  label waiting\nexpect event win by ${by}\n`;

test('worlds: no command leaves one behind, whether it ends well or not', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-worlds-')), file = join(dir, 'g.kiln'), bad = join(dir, 'bad.kiln'), input = '0 right down\n';
  writeFileSync(file, GAME('box2d', 200)); writeFileSync(bad, GAME('box2d', 5)); writeFileSync(join(dir, 'g.input'), input); writeFileSync(join(dir, 'bad.input'), input);
  const calls: [string, CmdArgs][] = [['run', { file, ticks: 30, observe: true }], ['run', { file, input, ticks: 30, before: bad }], ['test', { file, input }], ['test', { file: dir }], ['test', { file: bad, input, why: true }],
    ['solve', { file, budget: 5 }], ['done', { file }], ['done', { file: dir }], ['diff', { file, against: bad, input }], ['fuzz', { file, runs: 2, ticks: 30 }], ['try', { file, at: '10', code: 'w.tick' }],
    ['synctest', { file, ticks: 30 }], ['vary', { file, set: 'c.pos.y=4,3', input }], ['profile', { file, ticks: 10 }], ['apply', { file, edits: [] }]];
  let made = 0;
  for (const [cmd, a] of calls) {
    const n = await count(async () => { const r = await command(cmd, a); assert.doesNotMatch(r.text, /^E K/m, `${cmd}: ${r.text.slice(0, 200)}`); });
    assert.equal(n.left, 0, `${cmd} ${JSON.stringify(a)} left ${n.left} of ${n.made}`);
    made += n.made;
  }
  assert.ok(made > 60, `${made} worlds were made`);
});

test('worlds: a search of prove keeps hundreds of plays waiting and few worlds, and what it finds plays again to the same state', async () => {
  for (const b of BOTH) {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-worlds-')), checks = join(dir, 'checks.mjs');
    writeFileSync(join(dir, 'g.kiln'), GAME(b, 900));
    writeFileSync(checks, `let kept;
export default (c) => {
  c.row(1, (p) => {
    const r = p.search({ goal: () => false, keys: ['ArrowLeft', 'ArrowRight', 'ArrowUp'], choices: [[], ['ArrowLeft'], ['ArrowRight'], ['ArrowRight', 'ArrowUp'], ['ArrowLeft', 'ArrowUp']], step: 0.1, seconds: 9, states: 700, width: 200 });
    return p.pass('tried ' + r.tried);
  });
  c.row(2, (p) => { const r = p.search({ goal: (s) => !s.has('waiting'), keys: ['ArrowRight', 'ArrowLeft'], seconds: 9, states: 4000 }); kept = r.found; return r.found ? r.found.pass('won') : p.fail(r.why); });
  c.row(3, () => { const f = kept.fork(); f.wait(1); kept.wait(1); return f.stateKey() === kept.stateKey() ? kept.pass('alike') : kept.fail('apart'); });
};\n`);
    let rows: { v: string; why: string; evidence?: unknown }[] = [];
    const n = await count(async () => { rows = (await prove(dir, checks, {})).rows; });
    assert.deepEqual(rows.map((r) => [r.v, r.why]), [['pass', 'tried 700'], ['pass', 'won'], ['pass', 'alike']], b);
    assert.ok(n.made > 700 && n.most < 10 && n.left === 0, `${b}: ${JSON.stringify(n)}`);
  }
});

test('worlds: find tries hundreds of games, and searches for an input, with a world or two at a time', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kiln-worlds-')), 'g.sketch');
  // 200 places for the crate, of which 5 hold it where the first check wants it.
  writeFileSync(file, `check lands: expect at 90 c.pos.x > 5; expect at 90 c.pos.x < 5.06
check pushed solve: event far by 400
world hz=60 gravity=0,20 physics=box2d
entity floor: pos -9 6; box 40 1; solid
entity hero: pos 0 5; box 1 1; vel; body; ctrl 6
entity c: pos ?4..6/0.01 4; box 1 1; rigid
entity goal: pos 9 5; box 1 1; trigger c far
`);
  let text = '';
  const n = await count(async () => { text = (await findCommand([file, '--evals', '400'])).text; });
  assert.match(text, /^ok find checks=2\/2 /m, text);
  assert.ok(n.made > 150 && n.most < 5 && n.left === 0, JSON.stringify(n));
});
