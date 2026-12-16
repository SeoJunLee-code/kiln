// playtest (src/playtest.ts) and branch (src/branch.ts): players without a model, and the Time
// Machine. The values below are what one machine got; the same on every machine is the point
// (policies read fixed-point state and an integer stream, nothing else), so CI's three systems
// must give them too.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { branch } from '../src/branch.ts';
import { loadMods } from '../src/load.ts';
import { gameOf, play, playtest, replay } from '../src/playtest.ts';
import { run } from '../src/run.ts';

const at = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
const gameAt = async (path: string, ticks?: number) => {
  const file = at(path), text = readFileSync(file, 'utf8');
  return gameOf(text, file, await loadMods(text, file), '', ticks);
};

test('playtest: the planted escape and the coin that pays twice are found, cut down, and play again the same', async () => {
  const g = await gameAt('bench/playtest/planted.kiln');
  assert.deepEqual(g.caps, [{ name: 'score', event: 'coin', cap: 2, sources: 2 }]);
  const r = playtest(g, { runs: 3 });
  assert.equal(r.plays, 12);
  assert.equal(r.unequal, 0, 'a play whose input, played again through run, ends elsewhere');
  const f = Object.fromEntries(r.findings.map((x) => [x.f.kind, x]));
  assert.deepEqual(Object.keys(f).sort(), ['escape', 'resource']);
  assert.equal(f.escape.input, '386 down down\n417 left down\n');
  assert.equal(f.escape.f.expect, 'at 1435 hero.pos.x >= -12');
  assert.equal(f.resource.policy, 'exploit');
  assert.ok(f.escape.repro && f.resource.repro);
  // The cut-down input shows it through run, as kiln test plays it.
  assert.ok(replay(g, f.escape.input, 1500).found.some((x) => x.key === 'escape hero'));
});

test('playtest: taking key b first is a softlock, from the tick solve can no longer win it', async () => {
  const g = await gameAt('bench/playtest/keys.kiln');
  const r = playtest(g, { policies: ['random'], seed: 4, runs: 1 });
  assert.equal(r.findings.length, 1);
  const s = r.findings[0];
  assert.equal(s.f.kind, 'softlock');
  assert.equal(s.f.tick, 1271);
  assert.equal(s.input, '102 down down\n266 right down\n');
  assert.ok(s.repro);
});

test('playtest: in quest the guard removes the hero and nothing ends the game (a dead end)', async () => {
  const g = await gameAt('examples/quest.kiln');
  const r = playtest(g, { policies: ['explorer'], runs: 1 });
  assert.deepEqual(r.findings.map((x) => [x.f.kind, x.f.tick, x.input, x.repro]), [['deadend', 1593, '210 down down\n240 right down\n', true]]);
});

test('playtest: each policy plays the same twice, and its input played through run is the play', async () => {
  const g = await gameAt('bench/playtest/planted.kiln');
  const seen = new Set<string>();
  for (const p of ['random', 'explorer', 'survivor', 'exploit']) {
    const a = play(g, p, 7, 600), b = play(g, p, 7, 600);
    assert.equal(a.hash, b.hash, p);
    assert.equal(a.input, b.input, p);
    assert.equal(replay(g, a.input, a.ticks).hash, a.hash, `${p}: the look-aheads left a trace`);
    seen.add(a.hash);
  }
  assert.equal(seen.size, 4, 'four policies, four games');
  assert.deepEqual([...seen], ['79d75e6c', 'fb93af29', '9521379b', 'dac556be']);
});

test('branch: one saved tick, ways on from it, and where each first parts from the trunk', async () => {
  const file = at('examples/quest.kiln'), text = readFileSync(file, 'utf8'), mods = await loadMods(text, file);
  const input = readFileSync(at('examples/quest.input'), 'utf8');
  const r = branch({ text, file, mods, input, at: 200, ticks: 1600, branches: [
    { name: 'same', input },
    { name: 'left', input: '200 left down\n260 left up\n' },
    { name: 'fast', set: '200 foe pace x 1.1 13.1 6' },
    { name: 'survivor', policy: 'survivor', seed: 3 },
  ] });
  assert.equal(r.code, 0);
  const t = r.lines.join('\n');
  assert.match(t, /^branch quest\.kiln at tick 200: state (\w+), restored \1; 1600 ticks on/);
  assert.match(t, /^trunk +end tick 1800 hash 7e76f34d; events win@372$/m);
  assert.match(t, /^same +same as the trunk to tick 1800 \(hash 7e76f34d\)$/m);
  assert.match(t, /^left +first differs at tick 201: hero\.pos\.x 9\.93333 -> 9\.86667; hero\.vel\.x 4 -> 0$/m);
  assert.match(t, /^fast +first differs at tick 201: foe\.pace\.speed 3 -> 6$/m);
  assert.match(t, /^ +end tick 1800 hash fc323f5f: 3 fields differ .*; events win@372$/m);
  // The policy's branch is an input: the trunk to 200, then its keys; played from the start it ends where the branch did.
  const end = /^survivor +first differs[^\n]*\n +end tick 1800 hash (\w+)/m.exec(t)![1];
  assert.equal(run(text, { input: r.inputs.get('survivor'), file, mods, ticks: 1800 }).hash, end);
});
