// vary (src/vary.ts): one game played with many values of its numbers, one row a variant. A row is
// what `test` and `solve` say of the scene with those values written into it, the same on any
// number of threads; a name that is not there, or a value that cannot be, is an error with its
// code before anything runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import type { CmdArgs } from '../src/commands.ts';
import { parseScene } from '../src/scene.ts';
import { parseVary, variantText } from '../src/vary.ts';

const root = (rel: string): string => fileURLToPath(new URL(`../${rel}`, import.meta.url));
const game = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-vary-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};
interface Row { n: number; values: Record<string, string>; ok: boolean; passed: number; failed: number; goals: number | null; tick: number; hash: string; error?: string; skipped?: boolean; fails: string[]; watch: Record<string, string>; solve?: { ok: boolean; tick: number; states: number } }
interface Json { params: string[]; variants: number; ran: number; pass: number; solved?: number; errors: number; scenes: { scene: string; plays: string[]; rows: Row[] }[] }
const json = async (a: CmdArgs): Promise<Json> => {
  const r = await command('vary', { ...a, json: true });
  assert.equal(r.code, 0, r.text);
  return JSON.parse(r.text) as Json;
};

// The puck (1 wide, from x=0) at V units a second overlaps the goal (from x=10.005) by tick 60 when
// V > 9.005, and touches the wall (from x=19.995) by tick 120 when V > 9.4975 (tests/tune.test.ts).
const SLIDE = root('tests/fixtures/solve/tune-slide.kiln');

test('vary: which values pass is what is worked out by hand, and the file is not touched', async () => {
  const was = readFileSync(SLIDE, 'utf8');
  const r = await json({ file: SLIDE, set: 'puck.vel.x=9,9.01,9.49,9.5' });
  assert.deepEqual(r.scenes[0].rows.map((x) => [x.n, x.values['puck.vel.x'], x.ok]), [[0, '3', false], [1, '9', false], [2, '9.01', true], [3, '9.49', true], [4, '9.5', false]]);
  assert.deepEqual([r.variants, r.ran, r.pass, r.errors], [4, 4, 2, 0]);
  assert.match(r.scenes[0].rows[1].fails[0], /^tune-slide\.kiln:\d+ reach puck goal by 60 -- /);
  assert.match(r.scenes[0].rows[4].fails[0], /^tune-slide\.kiln:\d+ never puck wall/);
  assert.equal(readFileSync(SLIDE, 'utf8'), was);
});

test('vary: a row is what test and solve say of the scene with the values written in it', async () => {
  const file = root('examples/gauntlet.kiln'), text = readFileSync(file, 'utf8');
  const r = await json({ file, set: 'foe.pace.speed=2,4;hero.ctrl.speed=4,6', solve: true });
  const rows = r.scenes[0].rows;
  assert.deepEqual(rows.map((x) => Object.values(x.values)), [['3', '4'], ['2', '4'], ['2', '6'], ['4', '4'], ['4', '6']], 'the first axis turns slowest');
  for (const row of rows) {
    const v = row.n ? variantText(text, row.values, file) : text;
    const scene = join(game({ 'g.kiln': v, 'g.input': readFileSync(root('examples/gauntlet.input'), 'utf8') }), 'g.kiln');
    const t = await command('test', { file: scene, inputFile: scene.replace(/kiln$/, 'input') });
    assert.match(t.text, new RegExp(`tick=${row.tick} hash=${row.hash} passed=${row.passed} failed=${row.failed}`));
    assert.equal(t.code === 0, row.ok);
    const s = await command('solve', { file: scene, threads: 1, maxStates: 20000 });
    assert.equal(s.code === 0, row.solve!.ok);
    if (row.solve!.ok) assert.match(s.text, new RegExp(`ok solved tick=${row.solve!.tick} states=${row.solve!.states}`));
  }
  // The scene as it is wins with its own input, at the tick the event came.
  assert.deepEqual([rows[0].ok, rows[0].goals], [true, 239]);
});

test('vary: the same call gives the same answer, on one thread and on three', async () => {
  const a = { file: root('examples/level1.kiln'), set: 'hero.ctrl.speed=3,4,5 ; coin.box.w=0.5,1', solve: true };
  const one = await command('vary', { ...a, threads: 1 });
  assert.equal(one.code, 0, one.text);
  assert.equal((await command('vary', { ...a, threads: 1 })).text, one.text, 'twice');
  assert.equal((await command('vary', { ...a, threads: 3 })).text, one.text, 'three threads');
  assert.match(one.text, /^vary level1\.kiln: 6 variants \(3 x 2\), played with level1\.input, level1\.wait\.input; n 0 is the scene as it is\nn +hero\.ctrl\.speed +coin\.box\.w +test +goals +end +solve +score\.tally\.n +hash +why\n0 /);
  assert.match(one.text, /\nok vary variants=6 pass=2 solved=6\n$/);
});

test('vary: parameters of one --set move together; one value goes with all', async () => {
  const { params, axes, diags } = parseVary('a.b.c=1,2 d.e.f=3,4 g.h.i=5\ngravity=7,8,9');
  assert.deepEqual([diags, axes], [[], [2, 3]]);
  assert.deepEqual(params.map((p) => [p.name, p.values, p.axis]), [['a.b.c', ['1', '2'], 0], ['d.e.f', ['3', '4'], 0], ['g.h.i', ['5', '5'], 0], ['world.gravity.y', ['7', '8', '9'], 1]]);
  // The command line: each --set is one more axis.
  const r = spawnSync(process.execPath, [root('src/cli.ts'), 'vary', SLIDE, '--set', 'puck.vel.x=5,9.2 puck.pos.x=1,0', '--set', 'goal.box.w=1,2', '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual((JSON.parse(r.stdout) as Json).scenes[0].rows.slice(1).map((x) => Object.values(x.values).join(' ')), ['5 1 1', '5 1 2', '9.2 0 1', '9.2 0 2']);
});

test('vary: a prefab, an entity like it, gravity and the seed are written where they stand', () => {
  const text = 'kiln 1\nworld hz=60 gravity=0,30 # falls\nprefab foe\n  box 1 2 # w h\n  vel\n  pace y 1 3 2\nentity a\n  like foe\n  pos 1 1\nentity b\n  pos 5 1\n  box 1 1\n  vel 3 # east\n';
  const v = (values: Record<string, string>): string => variantText(text, values, 'g.kiln');
  assert.equal(v({ 'foe.box.h': '4' }), text.replace('box 1 2 #', 'box 1 4 #'));
  assert.equal(v({ 'foe.vel.y': '4' }), text.replace('  vel\n', '  vel y=4\n'));
  assert.equal(v({ 'world.gravity.y': '9.5', 'world.seed': '7' }), text.replace('gravity=0,30 #', 'gravity=0,9.5 seed=7 #'));
  assert.equal(v({ 'world.gravity.z': '2' }), text.replace('gravity=0,30', 'gravity=0,30,2'));
  // An entity's own value over the prefab's: only that entity changes.
  const s = parseScene(v({ 'a.pace.speed': '5' })).world;
  assert.equal(s.get(s.ids.get('a')!, 'pace')!.speed, 5 * 65536);
  assert.equal(s.get(s.ids.get('a')!, 'pace')!.max, 3 * 65536);
  // A scene that names no world settings gets a line.
  assert.equal(parseScene(variantText('# x\nentity a\n  pos 0 0\n', { 'world.gravity.y': '5' }, 'g.kiln')).world.gy, 5 * 65536);
});

test('vary: names and values that cannot be are errors with a code, before anything runs', async () => {
  const file = root('examples/level1.kiln');
  const bad = async (set: string | undefined, line: RegExp, more: CmdArgs = {}): Promise<void> => {
    const r = await command('vary', { file, set, ...more });
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, line);
    assert.doesNotMatch(r.text, /ok vary/);
  };
  await bad(undefined, /^E K002 vary needs set/);
  await bad('her.ctrl.speed=4', /^E K152 set:1 no entity or prefab 'her' in level1\.kiln \(hint: did you mean 'hero'\?\)/);
  await bad('hero.ctrl.speed=4;hero.ctlr.speed=4', /^E K102 set:2 unknown component 'ctlr'/);
  await bad('hero.ctrl.sped=4', /^E K103 set:1 unknown field 'sped' on 'ctrl' \(hint: did you mean 'speed'\?\)/);
  await bad('hero.ctrl.speed=4,fast', /^E K104 set:1 'fast' is not a valid number for hero\.ctrl\.speed/);
  await bad('hero.friction.k=4', /^E K105 set:1 prefab 'hero' has no 'friction'/);
  await bad('coin1.box.w=1', /^E K15[24] set:1 /);
  await bad('hero.ctrl=4', /^E K150 set:1 'hero\.ctrl' must be NAME\.COMP\.FIELD/);
  await bad('hero.ctrl.speed', /^E K150 set:1 expected/);
  await bad('hero.ctrl.speed=1,2 hero.box.w=1,2,3', /^E K150 set:1 parameters of one --set move together/);
  await bad('hero.ctrl.speed=1;hero.ctrl.speed=2', /^E K150 set:2 'hero\.ctrl\.speed' is given twice/);
  await bad('hero.ctrl.plane=xy,up', /^E K104 .*plane must be xy or xz, got 'up'/);
  await bad(`hero.ctrl.speed=${Array.from({ length: 1001 }, (_, i) => i + 1).join(',')}`, /^E K002 1001 variants/);
  await bad('hero.ctrl.speed=4', /^E K002 vary does not take save/, { save: true });
});

test('vary: a folder plays the scenes that have the parameter; watch says which values to show', async () => {
  const title = 'world hz=60\nentity words\n  pos 0 0\n  label Hi\nexpect at 1 words.pos.x == 0\n';
  const level = 'world hz=60 gravity=0,10\nentity ball\n  pos 0 0\n  box 1 1\n  vel\n  body\nexpect at 60 ball.pos.y > 4\n';
  const dir = game({ 'a.kiln': title, 'b.kiln': level });
  for (const set of ['ball.vel.x=1,2', 'gravity=1,10']) {
    const r = await json({ file: dir, set, watch: 'ball.pos.x' });
    assert.deepEqual(r.scenes.map((s) => s.scene), ['b.kiln']);
    assert.equal(r.variants, 2);
  }
  const r = await json({ file: dir, set: 'ball.vel.x=1,2', watch: 'ball.pos.x' });
  assert.deepEqual(r.scenes[0].rows.map((x) => Math.round(+x.watch['ball.pos.x'])), [0, 1, 2]);
  const bad = await command('vary', { file: dir, set: 'bal.vel.x=1' });
  assert.match(bad.text, /^E K152 set:1 no entity or prefab 'bal'/);
});

test('vary: a script that throws on one variant is that row\'s answer; one that keeps state in a variable is refused', async () => {
  const scene = 'world hz=60\nuse ./r.ts\nentity g\n  pos 0 0\n  tally x\nexpect at 5 g.pos.x == 0\n';
  const file = join(game({ 'g.kiln': scene, 'r.ts': "export default (k) => k.system((w) => { const g = w.get(w.ids.get('g'), 'tally'); console.log('noise'); if (g.n === 2) null.x; });\n" }), 'g.kiln');
  const r = await json({ file, set: 'g.tally.n=1,2,3' });
  assert.deepEqual(r.scenes[0].rows.map((x) => x.error?.slice(0, 16) ?? x.ok), [true, true, 'E K124 r.ts:1 sc', true]);
  assert.equal(r.errors, 1);
  const kept = join(game({ 'g.kiln': scene, 'r.ts': "let n = 0;\nexport default (k) => k.system((w) => { w.get(w.ids.get('g'), 'tally').n = ++n; });\n" }), 'g.kiln');
  const again = await command('vary', { file: kept, set: 'g.pos.x=1,2' });
  assert.equal(again.code, 2);
  assert.match(again.text, /^E K162 g\.kiln played again gave another game/);
});

test('vary: over the budget no variant is started, and it is said', async () => {
  const r = await json({ file: SLIDE, set: 'puck.vel.x=1,2,3', budget: 0 });
  assert.equal(r.ran < r.variants, true);
  assert.equal(r.scenes[0].rows.at(-1)!.skipped, true);
  assert.match((await command('vary', { file: SLIDE, set: 'puck.vel.x=1,2,3', budget: 0 })).text, /not run \(budget\)\nok vary variants=3 ran=\d \(budget\) pass=/);
});

test('vary: over MCP, axes are parted by ; and the answer is the command line\'s', () => {
  const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'vary', file: SLIDE, set: 'puck.vel.x=9,9.2; goal.box.w=1,2' } } };
  const r = spawnSync(process.execPath, [root('src/cli.ts'), 'mcp'], { input: `${JSON.stringify(call)}\n`, encoding: 'utf8' });
  const said = JSON.parse(r.stdout).result;
  const cli = spawnSync(process.execPath, [root('src/cli.ts'), 'vary', SLIDE, '--set', 'puck.vel.x=9,9.2', '--set', 'goal.box.w=1,2'], { encoding: 'utf8' });
  assert.equal(said.isError, false);
  assert.equal(said.content[0].text, cli.stdout);
  assert.match(cli.stdout, /ok vary variants=4 pass=2\n$/);
});
