// The Standard proof game (proof/standard): every level is won by its recorded input, the
// whole game plays from the title to the end in one command, its negative cases hold, and
// its character model has the clips the game asks for. Then the engine faults found while
// building it (fixed 2026-12-02): each failed then and passes now.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { loadGltf } from '../web/gltf.ts';

const root = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const GAME = root('proof/standard/game');
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';

test('standard game: the folder checks clean at the Standard edition', { skip }, async () => {
  const r = await command('check', { file: GAME });
  assert.equal(r.code, 0, r.text);
  assert.doesNotMatch(r.text, /^[WE] K/m, r.text);
  assert.match(r.text, /^ok scenes=6 .*edition=standard$/m);
});

test('standard game: every level is won by its input, and every case holds', { skip }, async () => {
  const r = await command('test', { file: GAME });
  assert.equal(r.code, 0, r.text);
  for (const level of ['level1', 'level2', 'level3']) assert.match(r.text, new RegExp(`^${level}\\.kiln ok .*passed=3 failed=0 load=`, 'm'), r.text);
  for (const c of ['level1.door', 'level1.fall', 'level2.nocrate', 'level3.bite']) assert.match(r.text, new RegExp(`^${c.replace('.', '\\.')}\\.input ok `, 'm'), r.text);
  assert.match(r.text, /^ok scenes=6 cases=4 passed=\d+ failed=0$/m);
});

test('standard game: played from the title to the end, the gems of all three levels are carried', { skip }, async () => {
  const r = await command('test', { file: `${GAME}/title.kiln`, inputFile: `${GAME}/title.input`, follow: true, watch: 'score.tally.n,lives.tally.n' });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /path=title\.kiln>level1\.kiln>level2\.kiln>level3\.kiln>win\.kiln>title\.kiln$/m);
  // --watch follows the scenes: the last value of level 3 and the first of the end screen.
  const lines = r.text.split('\n'), win = lines.findIndex((l) => l.startsWith('scene level3.kiln'));
  assert.match(lines[win - 1], /score\.tally\.n=12 lives\.tally\.n=3$/);
  assert.match(lines[win + 1], /^watch 0 score\.tally\.n=12 /);
});

test('standard game: the character model is skinned and has the clips the scenes play', async () => {
  const at = `${GAME}/hero.glb`;
  const model = await loadGltf(new Uint8Array(readFileSync(at)), async () => new Uint8Array());
  assert.deepEqual(model.warnings, []);
  assert.deepEqual(model.clips.map((c) => c.name).sort(), ['idle', 'jump', 'run']);
  assert.equal(model.rig.skins.length, 1);
  // Made in another tool (the spec asks for it): Blender's own glTF exporter wrote it
  // (proof/standard/blender/hero.py), with its automatic weights, so some vertices follow two bones.
  const json = JSON.parse(new TextDecoder().decode(readFileSync(at).subarray(20, 20 + readFileSync(at).readUInt32LE(12))));
  assert.match(json.asset.generator, /^Khronos glTF Blender I\/O/);
  const pieces = model.rig.pieces as { skin: number; weights: Float64Array }[];
  assert.ok(pieces.some((p) => p.skin >= 0 && p.weights.some((x, i) => i % 4 === 1 && x > 0.05)), 'no vertex follows two bones');
  // The engine's own face turns the model and picks its clip: no level brings a script for it.
  for (const level of ['level1', 'level2', 'level3']) {
    const text = readFileSync(`${GAME}/${level}.kiln`, 'utf8');
    assert.match(text, /^entity hero\n(  .*\n)*  face\n/m, `${level}: the hero has face`);
    assert.doesNotMatch(text, /^use /m, `${level} has a use line`);
  }
});

test('standard game: like and face leave the levels as they ran before (same hashes)', { skip }, async () => {
  for (const [level, tick, hash] of [['level1', 417, '0e0fbbfa'], ['level2', 1123, 'a5406f3f']] as const) {
    const r = await command('run', { file: `${GAME}/${level}.kiln`, inputFile: `${GAME}/${level}.input` });
    assert.match(r.text, new RegExp(`^ok tick=${tick} hash=${hash}`, 'm'), `${level}: ${r.text}`);
  }
});

// --- engine faults found on the way (src/sim.ts, src/rigid.ts, src/nav.ts), fixed 2026-12-02 ---

const LAUNCH = `world hz=60 gravity=0,30 physics=rapier
entity hero
  pos 0 -1.6 0
  box 0.8 1.6 0.8
  vel
  body
  ctrl 5 11 xz
entity floor
  pos -3 0 -8
  box 6 1 10
  solid
entity wall
  pos -3 -3 -9
  box 6 4 1
  solid
entity crate
  pos -0.1 -1 -3
  box 1 1 1
  rigid density=0.6
`;
test('fault: a crate pushed against a wall is not launched when the hero jumps at it', { skip }, async () => {
  // Push the crate to the wall, let go, then press forward and jump in the same tick.
  const input = '0 up down\n180 up up\n200 up down\n200 a down\n205 a up\n';
  const r = await command('run', { scene: LAUNCH, input, ticks: 240, watch: 'crate.vel', at: '210,215' });
  for (const z of r.text.matchAll(/crate\.vel=[-\d.]+,[-\d.]+,([-\d.]+)/g)) assert.ok(Math.abs(+z[1]) < 3, `crate thrown at ${z[1]} units/s: ${r.text}`);
});

test('fault: walking on a rising lift does not teleport the rider', async () => {
  const scene = 'world hz=60 gravity=0,30\nentity hero\n  pos 3 3 0\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 10 xz\nentity lift\n  pos 0 4 0\n  box 8 0.5 4\n  solid\n  vel\n  pace y -2 4 2\n';
  const r = await command('run', { scene, input: '10 right down\n40 right up\n', ticks: 30, watch: 'hero.pos.x', at: '11' });
  const x = +/watch 11 hero\.pos\.x=([-\d.]+)/.exec(r.text)![1];
  assert.ok(x > 3, `the rider went from x=3 to ${x}`);
});

test('fault: a pacing guard blocked on its way out turns back instead of freezing', async () => {
  const scene = 'world hz=60\nentity wall\n  pos 5 0\n  box 1 1\n  solid\nentity east\n  pos 1 0\n  box 0.8 0.8\n  vel\n  pace x 0 8 2\n';
  const r = await command('run', { scene, ticks: 600, watch: 'east.pos.x', at: '120,600' });
  assert.notEqual(/watch 120 east\.pos\.x=([-\d.]+)/.exec(r.text)![1], /watch 600 east\.pos\.x=([-\d.]+)/.exec(r.text)![1], r.text);
});

test('fault: a nav chaser does not reach a target standing high above it', async () => {
  const scene = `world hz=60 gravity=0,30
entity hero
  pos 4 -5 4
  box 0.8 1 0.8
entity shelf
  pos 2 -4 2
  box 5 1 5
  solid
entity floor
  pos -10 0 -10
  box 30 1 30
  solid
entity wolf
  pos -6 -1 4
  box 0.8 1 0.8
  vel
  body
  nav hero 3 reach=1 plane=xz event=bitten
expect count bitten == 0 at 600
`;
  const r = await command('test', { scene });
  assert.equal(r.code, 0, r.text);
});
