import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import { pack, unpack } from '../src/solvethreads.ts';

const CELL = 'prefab cell\n  pos 5 5\n  box 1 1\n  sprite color=red\n  tag c\n';
/** A game folder: a scene and its script. */
function game(scene: string, script: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-prefab-'));
  writeFileSync(join(dir, 's.kiln'), `use ./s.ts\n${scene}`);
  writeFileSync(join(dir, 's.ts'), `export default (k) => { k.system((w) => { ${script} }); };\n`);
  return join(dir, 's.kiln');
}
const at = (r: { text: string }, name: string): string | undefined => new RegExp(`^${name} (.*)$`, 'm').exec(r.text)?.[1];

test('prefab: a script makes entities like it, numbered after the first, each with its own components', async () => {
  const file = game(CELL, "if (w.tick < 3) { const id = w.spawn('cell'); w.get(id, 'pos').x = k.fx(w.tick); }");
  const r = await command('run', { file, ticks: 5, observe: true });
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(['cell', 'cell2', 'cell3', 'cell4'].map((n) => at(r, n)?.split(' ')[0]), ['pos=0,5', 'pos=1,5', 'pos=2,5', undefined]);
  assert.doesNotMatch((await command('check', { file })).text, /K343|K109/, 'a prefab a script spawns is used');
});

test('prefab: pos is its default place; an entity like it keeps its own, and a tile cell gives its own', () => {
  const w = parseScene(`${CELL}entity a\n  like cell\nentity b\n  like cell\n  pos 1 2\nentity map\n  pos 0 0\n  tiles spawn=o:cell\n    .o\n`).world;
  const pos = (n: string): number[] => { const p = w.get(w.ids.get(n)!, 'pos')!; return [p.x / 65536, p.y / 65536]; };
  assert.deepEqual([pos('a'), pos('b'), pos('cell')], [[5, 5], [1, 2], [1, 0]]);
});

test('prefab: an entity of the same name is not like it, and a script still makes one beside it', async () => {
  const file = game(`${CELL}entity cell\n  pos 9 9\n`, "if (w.tick === 0) w.spawn('cell');");
  const r = await command('run', { file, ticks: 1, observe: true });
  assert.match(at(r, 'cell')!, /^pos=9,9/);
  assert.match(at(r, 'cell2')!, /^pos=5,5/);
});

test('prefab: what is not a prefab spawns as before', async () => {
  const twice = await command('run', { file: game(CELL, "w.spawn('dot');"), ticks: 2 });
  assert.match(twice.text, /E K124 .*duplicate entity 'dot'/);
  const wrong = await command('run', { file: game('prefab cell\n  boxx 1 1\n', "w.spawn('cell');"), ticks: 2 });
  assert.match(wrong.text, /boxx/, 'a mistake in the prefab is named');
});

// (Until 2026-12-22 `w.spawn()` made an entity that was in no saved text and so in no hash, and any other name a scene could not
// write one whose text could not be read back; to a mover with `blocked`, one without a name stood in the way as nothing.)
test('spawn: a name is one a scene could write; else the run stops with one that is', async () => {
  const says = async (arg: string): Promise<string> => (await command('run', { file: game(CELL, `w.spawn(${arg});`), ticks: 1 })).text;
  for (const none of ["''", '', 'null']) assert.match(await says(none), /E K124 .*a new entity needs a name: w\.spawn\('shot' \+ w\.tick\)/, none);
  for (const [bad, near] of [['shot 1', 'shot_1'], ['shot.1', 'shot_1'], ['#shot', 'shot'], ['a, b!', 'a_b'], ['1', 'n1'], ['-1', 'n-1'], ['총알 7', '_7']]) {
    assert.ok((await says(`'${bad}'`)).includes(`'${bad}' cannot name an entity (letters, digits, _ or -, no digit first), its state could not be saved: write '${near}'`), await says(`'${bad}'`));
    assert.doesNotMatch(await says(`'${near}'`), /^E/m, near);
  }
});

test('spawn: with any name it takes, the state is written as text and goes on from it alike', () => {
  for (const name of ['shot_1', 'shot-1', '_', 'constructor', '__proto__']) {
    const w = parseScene('entity a\n  pos 0 0\n').world, id = w.spawn(name);
    w.add(id, 'pos', { x: 5, y: 0, z: 0 }); w.add(id, 'vel', { x: 65536, y: 0, z: 0 });
    step(w);
    const v = parseScene(serialize(w)).world;
    assert.equal(hash(v), hash(w), name);
    step(v); step(w);
    assert.equal(hash(v), hash(w), name);
  }
});

test('prefab: not in the hash nor in a scene without a script; saved with one, and an old save without it is read', () => {
  const s = parseScene(CELL + 'entity a\n  like cell\n'), w = s.world, h = hash(w);
  assert.doesNotMatch(serialize(w), /prefab/);
  assert.doesNotMatch(serialize(w, [], [], true), /prefab/, 'no script to use it');
  w.pre = [() => {}];
  const text = serialize(w, [], ['./s.ts'], true);
  assert.match(text, /^prefab cell\n {2}pos 5 5\n/m);
  for (const saved of [text, serialize(w, [], ['./s.ts'])]) {
    const again = parseScene(saved).world;
    assert.equal(hash(again), h);
    assert.equal(again.prefabs?.has('cell') ?? false, saved === text);
  }
});

test('prefab: a copy of a world, here or for another thread, spawns the same', () => {
  const w = parseScene(CELL).world, copies = [cloneWorld(w), unpack(structuredClone(pack(w)!), w)];
  const [h, ...rest] = [w, ...copies].map((c) => { c.spawn('cell'); c.spawn('cell'); assert.equal(c.query('box').length, 2); return hash(c); });
  assert.deepEqual(rest, [h, h]);
});

test('prefab: solve goes on from an input to a goal that needs one more made', async () => {
  const file = game(`${CELL}entity hero\n  pos 0 0\n  vel\n  box 1 1\n  ctrl 5\nexpect event made by 60\n`,
    "const x = w.get(w.ids.get('hero'), 'pos').x; if (x > k.fx(2) && !w.ids.has('cell')) { w.get(w.spawn('cell'), 'pos'); w.emit('made'); }");
  const r = await command('solve', { file, input: '0 right down\n10 right up\n' });
  assert.match(r.text, /^ok solved/m, r.text);
});
