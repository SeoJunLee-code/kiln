// Changing a game while it runs (src/set.ts): at a tick, a component takes new values and the
// run goes on; the same lines can be written into the scene; watch NAME reads all of an entity.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { loadBackend } from '../src/physics.ts';
import { fmt, parseSets, writeSets } from '../src/set.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const skip = existsSync(root('backends/rapier/node_modules')) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

const SCENE = `world hz=60 gravity=0,20
entity floor
  pos 0 5
  box 20 1
  solid
entity hero
  pos 1 4
  vel
  box 1 1   # one cell
  body
  ctrl 3
entity coin
  pos 9 4
  box 1 1
  trigger hero coin despawn-self
expect event coin by 120
`;
const INPUT = '0 right down\n';
const game = (scene = SCENE): { dir: string; file: string; input: string } => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-set-'));
  writeFileSync(join(dir, 'a.kiln'), scene);
  writeFileSync(join(dir, 'a.input'), INPUT);
  return { dir, file: join(dir, 'a.kiln'), input: join(dir, 'a.input') };
};
const hashOf = (text: string): string => /hash=(\w+)/.exec(text)![1];

test('set: at a tick the value changes and the run goes on from there; the verdict says it was changed', async () => {
  const g = game();
  const plain = await command('test', { file: g.file, inputFile: g.input });
  assert.equal(plain.code, 1, plain.text); // 3 units a second does not reach the coin in 2 seconds
  const fast = await command('test', { file: g.file, inputFile: g.input, set: '60 hero ctrl 9', watch: 'hero.ctrl.speed,hero.pos.x', at: '59,60,61' });
  assert.equal(fast.code, 0, fast.text);
  assert.match(fast.text, /^watch 59 hero\.ctrl\.speed=3 hero\.pos\.x=3\.95$/m);
  assert.match(fast.text, /^watch 60 hero\.ctrl\.speed=9 hero\.pos\.x=4$/m);
  // The tick after the change is the first that moves at the new speed.
  assert.match(fast.text, /^watch 61 hero\.ctrl\.speed=9 hero\.pos\.x=4\.15$/m);
  assert.match(fast.text, /^ok tick=120 hash=\w+ passed=1 failed=0 set=1$/m);
  // The scene file is untouched without save.
  assert.equal(readFileSync(g.file, 'utf8'), SCENE);
});

test('set: a change at the first tick is the same game as the scene written with that value', async () => {
  const g = game();
  const set = await command('run', { file: g.file, inputFile: g.input, ticks: 90, set: '0 hero ctrl 9; 0 hero rot spin=45' });
  const edited = await command('run', { scene: SCENE.replace('  ctrl 3', '  ctrl 9\n  rot 0 45'), file: g.file, inputFile: g.input, ticks: 90 });
  assert.equal(set.code, 0, set.text);
  assert.equal(hashOf(set.text), hashOf(edited.text));
  // The same lines give the same run every time.
  const again = await command('run', { file: g.file, inputFile: g.input, ticks: 90, set: '0 hero ctrl 9; 0 hero rot spin=45' });
  assert.equal(hashOf(again.text), hashOf(set.text));
});

test('set: -COMP takes a component off; a component the entity lacks is added with its defaults', async () => {
  const g = game();
  const r = await command('test', { file: g.file, inputFile: g.input, set: '30 coin -trigger\n30 coin vel y=-2', watch: 'coin', at: '30' });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^watch 30 coin\{pos 9 4; vel 0 -2; box 1 1\}$/m);
  assert.match(r.text, /^FAIL .*event coin by 120/m);
});

test('set: every fault in the lines is said at once, with its line, before anything runs', async () => {
  const g = game();
  const r = await command('test', { file: g.file, set: 'hero vel 1\n10 hero vell 1; 10 hero vel q=1\n10 hero ctrl x; 10 hero vel 1 2 3 4; 10 hero tiles; 10 hero -vel 1' });
  assert.equal(r.code, 2);
  assert.deepEqual(r.text.trimEnd().split('\n'), [
    "E K150 set:1 expected 'TICK ENTITY COMPONENT [values]' or 'TICK ENTITY -COMPONENT' (hint: e.g. 120 ball vel y=-3)",
    "E K102 set:2 unknown component 'vell' (hint: did you mean 'vel'?)",
    "E K103 set:3 unknown field 'q' on 'vel' (hint: did you mean 'x'?)",
    "E K104 set:4 'x' is not a valid number for ctrl.speed",
    "E K107 set:5 too many values for 'vel' (hint: usage: vel [x] [y] [z])",
    "E K151 set:6 'tiles' cannot be changed while the game runs (hint: edit the scene file)",
    'E K150 set:7 -vel takes no values',
    'fail errors=7',
  ]);
  // A comment and blank parts are fine; a #tag is a value, not a comment.
  assert.deepEqual(parseSets('# tuning\n10 hero nav #coin 2 ;; 20 hero vel   # stop').diags, []);
  assert.equal(parseSets('10 hero nav #coin 2').sets[0].values.to, '#coin');
});

test('set: a change that cannot be made is an error, not a run that quietly differs', async () => {
  const g = game();
  const r = await command('test', { file: g.file, inputFile: g.input, set: '100 coin vel 1; 10 nobody vel; 50 hero pace q 0 1 2; 900 hero vel; 20 floor pace x 0 1', ticks: 120 });
  assert.equal(r.code, 2);
  assert.deepEqual(r.text.trimEnd().split('\n'), [
    "E K152 set:2 no entity 'nobody' at tick 10 (hint: it may be gone by then; watch it to see)",
    "E K105 set:5 'pace' is missing 'speed' (floor does not have one to change)",
    "E K104 set:3 pace axis must be x, y or z, got 'q' (hint: usage: pace axis min max speed)",
    // The coin is gone by tick 100 only if the hero is fast; here it is still there, so line 1 is made.
    'E K153 set:4 tick 900 is outside the run (ticks 0 to 120) (hint: give ticks=900 or more)',
    'fail errors=4',
  ]);
  const gone = await command('test', { file: g.file, inputFile: g.input, set: '0 hero ctrl 9; 100 coin vel 1' });
  assert.match(gone.text, /^E K152 set:2 no entity 'coin' at tick 100/m);
});

test('set: without ticks the run goes on to the last change, and set goes only with run and test of one scene', async () => {
  const g = game(SCENE.replace('expect event coin by 120\n', ''));
  const r = await command('run', { file: g.file, set: '45 hero vel x=1' });
  assert.match(r.text, /^ok tick=45 hash=\w+ set=1$/m);
  assert.match((await command('check', { file: g.file, set: '1 hero vel' })).text, /^E K002 set and save work with run and test/m);
  assert.match((await command('test', { file: g.dir, set: '1 hero vel' })).text, /^E K002 set needs one scene file, not a folder/m);
  assert.match((await command('run', { scene: SCENE, set: '1 hero vel', save: true })).text, /^E K002 save needs set and a scene file/m);
  assert.match((await command('run', { file: g.file, save: true })).text, /^E K002 save needs set and a scene file/m);
  assert.match((await command('test', { file: g.file, set: '1 hero vel', before: 'HEAD' })).text, /^E K002 set cannot go with before/m);
});

test('set: a ; inside a value is the value\'s, `x=4.4,z=5.4` is two values, and with follow the lines are the first scene\'s', async () => {
  const path = '6,20;6,6;18,6', two = parseSets(`0 a car path=${path};5 b vel x=1; 6 b vel y=2,x=3`);
  assert.deepEqual(two.diags, []);
  assert.deepEqual(two.sets.map((s) => [s.tick, s.name, s.comp]), [[0, 'a', 'car'], [5, 'b', 'vel'], [6, 'b', 'vel']]);
  assert.equal(two.sets[0].values.path, path);
  assert.deepEqual(two.sets[2].values, { y: 2 * 65536, x: 3 * 65536 });
  const dir = mkdtempSync(join(tmpdir(), 'kiln-set-')), a = join(dir, 'a.kiln');
  writeFileSync(a, 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  vel 0 0\nentity out\n  pos 5 0\n  box 1 1\n  trigger hero go load:b.kiln\nexpect event go by 90\n');
  writeFileSync(join(dir, 'b.kiln'), 'world hz=60\nentity hero\n  pos 0 0\n  vel 0 0\nexpect at 20 hero.pos.x == 0\n');
  const r = await command('test', { file: a, set: '3 hero vel x=6', follow: true });
  assert.match(r.text, /^ok .* path=a\.kiln>b\.kiln set=1$/m, r.text);
});

test('save: when the run passes, the values go into the scene lines; comments, indentation and the rest stay', async () => {
  const g = game();
  const r = await command('test', { file: g.file, inputFile: g.input, set: '60 hero ctrl 9\n0 hero box w=0.8\n0 hero rot spin=30\n0 coin -trigger\n0 coin trigger hero coin despawn-self', save: true });
  assert.equal(r.code, 0, r.text);
  // The trigger taken off and put back as it was leaves its line as it was.
  assert.match(r.text, /^saved a\.kiln lines=3$/m);
  assert.equal(readFileSync(g.file, 'utf8'), SCENE
    .replace('  box 1 1   # one cell', '  box 0.8 1   # one cell')
    .replace('  ctrl 3', '  ctrl 9\n  rot 0 30'));
  // The scene now passes by itself.
  assert.equal((await command('test', { file: g.file, inputFile: g.input })).code, 0);
});

test('save: a run that fails writes nothing; an entity spawned from a tile map is changed in its prefab, not here', async () => {
  const g = game();
  const r = await command('test', { file: g.file, inputFile: g.input, set: '0 hero ctrl 1', save: true });
  assert.equal(r.code, 1);
  assert.match(r.text, /^not saved: the test failed$/m);
  assert.equal(readFileSync(g.file, 'utf8'), SCENE);
  const tiled = 'prefab gem\n  box 1 1\nentity map\n  pos 0 0\n  tiles spawn=o:gem\n    o.\n';
  const w = writeSets(tiled, parseSets('0 gem vel 1; 0 map sprite x').sets, 'g.kiln');
  assert.deepEqual(w.diags.map((d) => `${d.code} ${d.line} ${d.msg}`), ["K154 1 'gem' has no entity lines in g.kiln (spawned from a tile map)"]);
  assert.equal(w.text, tiled);
  // A component written after a tile map's rows goes after the rows; CRLF stays CRLF.
  const crlf = writeSets('entity map\r\n  pos 0 0\r\n  tiles\r\n    #.\r\n', parseSets('0 map sprite x').sets);
  assert.equal(crlf.text, 'entity map\r\n  pos 0 0\r\n  tiles\r\n    #.\r\n  sprite x\r\n');
});

// The edits of `play`'s panel by hand (web/inspect.ts) are lines too: an entity made, as a copy or with
// nothing, one taken out, a cell of a map painted.
test('set: +entity makes an entity, -entity takes one out, tile paints a cell; save writes the same game into the scene', async () => {
  const scene = 'world gravity=0,0\nentity hero\n  pos 1 1\n  vel 2 0\n  box 1 1   # mover\nentity wall\n  pos 9 1\n  box 1 1\n  solid\nentity map\n  pos 0 4\n  tiles\n    #...\n    ....\n';
  const g = game(scene);
  const lines = '0 hero2 +entity hero; 0 hero2 pos y=2; 0 wall -entity; 0 map tile 1,0=#; 0 blank +entity; 0 blank pos 3 3; 0 blank box 1 1';
  const set = await command('run', { file: g.file, ticks: 60, set: lines, watch: 'hero2.pos.x,blank.pos.y', at: '60' });
  assert.equal(set.code, 0, set.text);
  assert.match(set.text, /^watch 60 hero2\.pos\.x=3 blank\.pos\.y=3$/m);
  const w = writeSets(scene, parseSets(lines).sets, 'a.kiln');
  assert.deepEqual(w.diags, []);
  assert.equal(w.text, 'world gravity=0,0\nentity hero\n  pos 1 1\n  vel 2 0\n  box 1 1   # mover\nentity map\n  pos 0 4\n  tiles\n    ##..\n    ....\nentity hero2\n  pos 1 2\n  vel 2\n  box 1 1\nentity blank\n  pos 3 3\n  box 1 1\n');
  // The cell is a wall at once: the hero stops at it when it runs into the map.
  const into = await command('run', { file: g.file, ticks: 60, set: '0 map tile 2,0=#; 0 hero pos 2 1; 0 hero vel 0 3; 0 hero body', watch: 'hero.pos.y', at: '60' });
  assert.match(into.text, /^watch 60 hero\.pos\.y=3$/m, into.text);
  const pass = await command('run', { file: g.file, ticks: 60, set: '0 hero pos 2 1; 0 hero vel 0 3; 0 hero body', watch: 'hero.pos.y', at: '60' });
  assert.match(pass.text, /^watch 60 hero\.pos\.y=4$/m, pass.text);
  // Each fault with its line: a name taken, nothing to copy, a cell off the map, a character that spawns.
  const bad = await command('run', { file: g.file, ticks: 5, set: '0 hero +entity; 0 x +entity ghost; 0 map tile 9,0=#; 1 hero tile 0,0=#' });
  assert.equal(bad.code, 2);
  assert.match(bad.text, /E K156 set:1 there is already an entity 'hero'/);
  assert.match(bad.text, /E K152 set:2 no entity 'ghost' to copy/);
  assert.match(bad.text, /E K155 set:3 cell 9,0 is outside 'map'/);
  assert.match(bad.text, /E K155 set:4 'hero' has no tiles/);
  assert.match(parseSets('0 a tile 1,1=').diags.map(fmt).join(), /K150 set:1 expected 'TICK MAP tile COL,ROW=CHAR'/);
  const spawning = 'prefab gem\n  box 1 1\nentity map\n  pos 0 0\n  tiles spawn=o:gem\n    o..\n';
  assert.deepEqual(writeSets(spawning, parseSets('0 map tile 1,0=o; 0 map tile 0,0=#').sets).diags.map((d) => `${d.code} ${d.line}`), ['K155 1', 'K155 2']);
  const named = 'entity a\n  pos 0 0\n  box 1 1\nentity b\n  pos 2 0\n  box 1 1\n';
  // Taken out and made again under its name; a copy of a copy; made and taken out leaves the scene as it was.
  assert.equal(writeSets(named, parseSets('0 b -entity; 1 b +entity a; 2 c +entity b; 2 c pos x=5; 3 d +entity; 4 d -entity').sets).text,
    'entity a\n  pos 0 0\n  box 1 1\nentity b\n  pos 0 0\n  box 1 1\nentity c\n  pos 5 0\n  box 1 1\n');
});

test('watch NAME: all of an entity at a tick, as the scene lines it has now', async () => {
  const g = game();
  const r = await command('run', { file: g.file, inputFile: g.input, ticks: 30, watch: 'hero,coin.trigger.event', at: '30' });
  assert.match(r.text, /^watch 30 hero\{pos 2\.5 4; vel 3; box 1 1; body 1 floor; ctrl 3\} coin\.trigger\.event=coin$/m);
});

test('set: a rigid body put somewhere and given a speed follows from there', { skip }, async () => {
  const scene = `world gravity=0,30 physics=rapier
entity floor
  pos -10 5 -10
  box 20 1 20
  solid
entity ball
  pos 0 0 0
  box 1 1 1
  rigid ball
expect at 120 ball.pos.x > 3
`;
  const g = game(scene);
  const still = await command('test', { file: g.file });
  assert.equal(still.code, 1, still.text);
  const r = await command('test', { file: g.file, set: '60 ball vel x=8', watch: 'ball.vel.x', at: '60,61' });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^watch 61 ball\.vel\.x=[78]\.\d+$/m);
});

test('mcp: set and save reach the command', async () => {
  const { spawn } = await import('node:child_process');
  const g = game();
  const child = spawn(process.execPath, [root('src/cli.ts'), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines: string[] = [];
  let buf = '';
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  const ask = async (id: number, params: object): Promise<{ result: { content: { text: string }[] } }> => {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params }) + '\n');
    for (;;) {
      const hit = lines.find((l) => JSON.parse(l).id === id);
      if (hit) return JSON.parse(hit);
      await new Promise((ok) => setTimeout(ok, 20));
    }
  };
  try {
    const r = await ask(1, { name: 'kiln', arguments: { cmd: 'test', file: g.file, input_file: g.input, set: '60 hero ctrl 9', save: true } });
    assert.match(r.result.content[0].text, /^saved a\.kiln lines=1\nok tick=120 hash=\w+ passed=1 failed=0 set=1\n$/m);
    assert.match(readFileSync(g.file, 'utf8'), /^  ctrl 9$/m);
  } finally { child.kill(); }
});
