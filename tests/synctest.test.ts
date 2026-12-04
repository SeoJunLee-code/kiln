// `synctest` (src/synctest.ts): the scene played as a network peer plays it, saving every tick
// and after each going back a few ticks to run them again with the same input. Every tick run
// again must give the same state and events; the first that does not is said, with what differs.
// It tests the save and restore network rollback uses (src/net.ts), so a part of the state they
// miss shows up here on one machine, as does a script that keeps state in a variable.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { restore, save } from '../src/net.ts';
import '../src/run.ts'; // the parts: nav, round, rules
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { stateDiff } from '../src/synctest.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const ex = (f: string): string => root(`examples/${f}`);
const rapier = existsSync(root('backends/rapier/node_modules'));
const cli = root('src/cli.ts');

const game = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-synctest-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return join(dir, 'g.kiln');
};
const ROOM = `world hz=60 gravity=0,0
entity hero
  pos 2 2
  box 1 1
  vel
  ctrl 4
entity wall
  pos 0 0
  box 12 1
  solid
expect at 60 hero.pos.x > 2
`;
const RIGHT = '0 right down\n';

// Each example over its first ticks: all of them over every tick take about 10 s, which `node
// src/cli.ts synctest` does for one (2026-12-04: every example passed over its whole input with
// rewind 1, 4, 8 and 30).
const TICKS = 120;

test('synctest: every example, with its input, gives the same game when it goes back and runs again', { timeout: 60000 }, async () => {
  const scenes = readdirSync(root('examples')).filter((f) => f.endsWith('.kiln')).sort();
  assert.ok(scenes.length >= 30);
  for (const f of scenes) {
    if (!rapier && /^world\b.*\sphysics=rapier/m.test(readFileSync(ex(f), 'utf8'))) continue;
    const r = await command('synctest', { file: ex(f), ticks: TICKS });
    assert.equal(r.code, 0, `${f}:\n${r.text}`);
    const lines = r.text.trimEnd().split('\n');
    assert.match(lines[0], new RegExp(`^synctest ${f.replace('.', '\\.')}: \\d+ ticks from tick 0, input ${f.replace('.kiln', '\\.input')}(, ended by load \\S+)?; back 4 after each, \\d+ ticks run again$`), f);
    assert.match(lines.at(-1)!, /^ok synctest ticks=\d+ rewind=4 again=\d+ tick=\d+ hash=[0-9a-f]{8}$/, f);
  }
});

test('synctest: the whole run of a scene ends with the hash run gives (examples/HASHES), and says how much it ran again', async () => {
  const r = await command('synctest', { file: ex('level1.kiln') });
  assert.equal(r.code, 0, r.text);
  const want = /^level1\.kiln tick=(\d+) hash=(\w+)/m.exec(readFileSync(ex('HASHES'), 'utf8'))!;
  assert.deepEqual(r.text.trimEnd().split('\n'), [
    `synctest level1.kiln: ${want[1]} ticks from tick 0, input level1.input, ended by load level2.kiln; back 4 after each, ${4 * +want[1] - 6} ticks run again`,
    `ok synctest ticks=${want[1]} rewind=4 again=${4 * +want[1] - 6} tick=${want[1]} hash=${want[2]}`,
  ]);
  // The same through the command line, with another distance and the input given after the scene.
  const c = spawnSync(process.execPath, [cli, 'synctest', ex('maze.kiln'), ex('maze.input'), '--rewind', '2', '--ticks', '30'], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stdout);
  assert.match(c.stdout, /^ok synctest ticks=30 rewind=2 again=59 tick=30 hash=[0-9a-f]{8}\n$/m);
});

test('synctest: a script that keeps state in a variable is caught at the tick it matters, with what differs', async () => {
  // The bell rings once, at tick 30, and pushes the hero down: run again from tick 27, the
  // variable says it has rung, so it does not, and tick 31 is not what it was.
  const file = game({
    'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', 'world hz=60 gravity=0,0\nuse ./bell.ts\n'),
    'g.input': RIGHT,
    'bell.ts': "export default (k) => {\n  let rung = false;\n  k.system((w) => {\n    if (rung || w.tick < 30) return;\n    rung = true;\n    w.emit('bell');\n    w.get(w.ids.get('hero'), 'pos').y += k.ONE;\n  });\n};\n",
  });
  const r = await command('synctest', { file });
  assert.equal(r.code, 1, r.text);
  const lines = r.text.trimEnd().split('\n');
  assert.equal(lines[0], 'synctest g.kiln: tick 31 of a run from tick 0, input g.input, going back 4 after each tick');
  assert.match(lines[1], /^E K163 tick 31 differs when run again after going back to tick 27: hash [0-9a-f]{8}, first run [0-9a-f]{8} \(hint: state outside the world: a variable in a script/);
  assert.deepEqual(lines.slice(2, 6), ['(- first run, + run again from tick 27)', '~ hero', '    - pos 4.06667 3', '    + pos 4.06667 2']);
  assert.ok(lines.some((l) => l === 'events of tick 31: first run bell; run again none'), r.text);
  assert.equal(lines.at(-1), 'fail synctest tick=31');
  // Going back one tick only: the same tick, found from tick 30.
  assert.match((await command('synctest', { file, rewind: 1 })).text, /^E K163 tick 31 differs when run again after going back to tick 30:/m);
});

test('synctest: a restore that leaves part of the state out is said as such, at the tick restored', async () => {
  // `players` is not in a save (a scene sets it once): a script that changes it as the game
  // runs stands for any part of the state a restore misses.
  const file = game({
    'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', 'world hz=60 gravity=0,0\nuse ./grow.ts\n'),
    'grow.ts': "export default (k) => {\n  k.system((w) => { if (w.tick === 20) w.players = 2; });\n};\n",
  });
  const r = await command('synctest', { file, ticks: 60 });
  assert.equal(r.code, 1, r.text);
  const lines = r.text.trimEnd().split('\n');
  assert.match(lines[1], /^E K163 restoring the save of tick 17 gives another state: hash [0-9a-f]{8}, saved [0-9a-f]{8} \(hint: a part of the world the save in src\/net\.ts does not hold has changed: /);
  assert.deepEqual(lines.slice(2, 6), ['(- as saved at tick 17, + as restored)', '~ world', '    - world hz=60 gravity=0,0 tick=17', '    + world hz=60 gravity=0,0 players=2 tick=17']);
  assert.equal(lines.at(-1), 'fail synctest tick=17');
});

test('save and restore keep where a reset: goes back to, from before the first step on (the gap synctest found)', async () => {
  // A rule that puts the hero back where the scene began keeps the scene as it began (w.origin),
  // decided at the first step. A save from before it must give that back undecided.
  const scene = `world hz=60 gravity=0,0
entity hero
  pos 1 1
  box 1 1
  vel 6 0
entity wall
  pos 6 0
  box 1 3
  trigger hero hit
entity rules
  when hit reset:hero
expect count hit >= 2 at 120
`;
  const w = parseScene(scene).world, first = hash(w), s = save(w);
  step(w);
  assert.ok(w.origin);
  restore(w, s);
  assert.equal(w.origin, undefined);
  assert.equal(hash(w), first);
  const r = await command('synctest', { file: game({ 'g.kiln': scene }) });
  assert.equal(r.code, 0, r.text);
  assert.match((await command('test', { file: game({ 'g.kiln': scene }) })).text, /^ok /m);
});

test('synctest: a cache the engine keeps that is wrong is said with its tick (K164, the cache check)', async () => {
  // A script that takes a component off by writing to its map, as only engine code should and then
  // raising world.version: the answer `find` keeps for that question is left as it was.
  const file = game({
    'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', 'world hz=60 gravity=0,0\nuse ./sly.ts\n'),
    'g.input': RIGHT,
    'sly.ts': "export default (k) => {\n  k.system((w) => { if (w.tick === 12) w.comps.get('ctrl').delete(w.ids.get('hero')); });\n};\n",
  });
  const r = await command('synctest', { file, ticks: 30 });
  assert.equal(r.code, 1, r.text);
  const lines = r.text.trimEnd().split('\n');
  assert.match(lines[1], /^E K164 a cache the engine keeps from tick to tick is wrong at tick 13: find\(ctrl vel\) keeps 1 entities, the world has 0/);
  assert.equal(lines.at(-1), 'fail synctest tick=13');
  // It is off again once synctest is done: a run that goes on is not checked.
  const { probe } = await import('../src/sim.ts');
  assert.equal(probe.check, false);
});

test('synctest: what it is given wrong is said', async () => {
  const file = game({ 'g.kiln': ROOM });
  for (const rewind of [0, 31, 1.5]) assert.match((await command('synctest', { file, rewind })).text, /^E K002 rewind must be a whole number from 1 to 30$/m);
  assert.match((await command('synctest', { file, ticks: 0 })).text, /^E K002 synctest needs at least one tick$/m);
  // No input and no expects past tick 60: 60 ticks; the first ticks go back as far as there are saves.
  assert.match((await command('synctest', { file })).text, /^synctest g\.kiln: 60 ticks from tick 0, no input; back 4 after each, 234 ticks run again\nok synctest ticks=60 rewind=4 again=234 /);
  const c = spawnSync(process.execPath, [cli, 'synctest', file, '--rewind', 'x'], { encoding: 'utf8' });
  assert.equal(c.status, 2);
  assert.equal(c.stdout, 'E K002 --rewind must be a positive integer\n');
});

test('stateDiff: by entity, an entity only one side has, the state line and the backend', () => {
  const a = 'world hz=60 gravity=0,0\nentity a\n  pos 1 1 0\nentity b\n  pos 2 2 0\n0000abcd';
  const b = 'world hz=60 gravity=0,0\nentity a\n  pos 1 2 0\nentity c\n  pos 3 3 0\nstate pressed=right\n0000abce';
  assert.deepEqual(stateDiff(a, b), ['~ a', '    - pos 1 1 0', '    + pos 1 2 0', '- b', '+ c', '+ state', '    + state pressed=right', '~ physics backend: exact state 0000abcd -> 0000abce']);
  assert.deepEqual(stateDiff(a, a), []);
});
