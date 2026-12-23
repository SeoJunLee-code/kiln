// What agents guessed and were refused for, in recorded runs, and what they mean by it now (docs/EXP-ENGINEWASTE-2026-12-23.ko.md).
// Each test fails on the engine before it (aca04a3).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command, COMMANDS } from '../src/commands.ts';
import { meantTopic, TOPICS } from '../src/guide.ts';
import { argsSaid, engineArgs, optionMeant, READS, understood } from '../src/mcpargs.ts';
import { observe, run } from '../src/run.ts';

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const SCENE = 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 6\nentity b_go\n  button went key=c\nexpect at 30 hero.pos.x > 1\n';
/** A folder with SPEC.md and the game in ./game, as the agents of the records had it. */
function desk(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-guess-'));
  mkdirSync(join(dir, 'game'));
  for (const [f, text] of Object.entries({ 'SPEC.md': '# A game\n', 'game/main.kiln': SCENE, 'game/main.input': '1 right down\n', ...files })) writeFileSync(join(dir, f), text);
  return dir;
}
/** The tool, asked each call in turn. */
async function tool(cwd: string, ...calls: object[]): Promise<{ text: string; bad: boolean }[]> {
  const p = spawn(process.execPath, [cli, 'mcp'], { cwd, stdio: ['pipe', 'pipe', 'inherit'] }), out: { text: string; bad: boolean }[] = [];
  let buf = '';
  await new Promise<void>((ok, no) => {
    p.once('error', no); p.once('exit', () => out.length < calls.length && no(new Error('the server ended')));
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const r = JSON.parse(buf.slice(0, i)).result; out.push({ text: r.content[0].text, bad: r.isError }); }
      if (out.length >= calls.length) ok();
    });
    calls.forEach((a, id) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'kiln', arguments: a } }) + '\n'));
  });
  p.kill();
  return out;
}

test('guide: what agents asked for by another name is answered; expect and test bring the checks they asked for next', async () => {
  const checks = (await command('guide', { topic: 'checks' })).text.trimEnd();
  for (const topic of ['expect', 'test', 'Tests']) {
    const r = await command('guide', { topic });
    assert.equal(r.code, 0, topic);
    assert.match(r.text, /^\(no topic '\w+': this is EXPECT of the guide, INPUT of the guide, guide checks\)\nEXPECT /);
    assert.match(r.text, /^INPUT {2}one per line/m);
    assert.ok(r.text.includes(checks), topic);
  }
  // The others the records have: a section of the core guide, a component's own topic, a command.
  const want: Record<string, string> = { input: 'INPUT', scene: 'SCENE', start: 'SCENE', entry: 'SCENE', camera: 'SCREEN', car: 'cars', race: 'cars', solve: 'COMMANDS' };
  for (const [topic, part] of Object.entries(want)) assert.deepEqual(meantTopic(topic), [part], topic);
  for (const topic of Object.keys(TOPICS)) assert.deepEqual(meantTopic(topic), [topic]);
  for (const cmd of COMMANDS.filter((c) => c !== 'new' && c !== 'guide')) assert.ok(meantTopic(cmd), cmd);
  // Every part that is named is there to be printed, and what means nothing is still refused with the list.
  for (const topic of ['world', 'tiles', 'components', 'commands', 'output', 'workflow', 'music', 'recipe']) { const r = await command('guide', { topic }); assert.equal(r.code, 0, topic); assert.ok(r.text.length > 150, topic); }
  assert.match((await command('guide', { topic: 'zork' })).text, /^E K003 unknown guide topic 'zork' \(hint: valid: find /);
});

test('test of one scene has the NAME.input beside it, says so, and goes on through the scenes it names', async () => {
  const dir = desk({ 'game/two.kiln': SCENE.replace('expect at 30 hero.pos.x > 1', 'expect event load by 90').replace('button went', 'button went load:main.kiln'), 'game/two.input': '3 b_go tap\nscene main.kiln\n1 right down\nexpect at 20 hero.pos.x > 1\n' }), file = join(dir, 'game/main.kiln');
  const own = await command('test', { file }), folder = await command('test', { file: join(dir, 'game') });
  assert.equal(own.code, 0, own.text);
  assert.match(own.text, /^ok tick=30 .* passed=1 failed=0 input=main\.input$/m);
  assert.match(folder.text, /^main\.kiln ok tick=30 hash=\w+ passed=1 failed=0$/m);
  assert.equal(/hash=\w+/.exec(own.text)![0], /^main\.kiln .*(hash=\w+)/m.exec(folder.text)![1], 'the folder test and the scene test play the same');
  const through = await command('test', { file: join(dir, 'game/two.kiln') });
  assert.match(through.text, /^ok .* path=two\.kiln>main\.kiln input=two\.input$/m, through.text);
  // Without one: none, or an empty input. run plays what it is given.
  for (const without of [{ inputFile: 'none' }, { input: '' }]) assert.match((await command('test', { file, ...without })).text, /^fail tick=30 .* failed=1$/m);
  assert.match((await command('run', { file })).text, /^ok tick=30 hash=\w+$/m);
});

test('observe: many entities named alike are a few lines, and a few are all listed', () => {
  const cells = (n: number): string => `world hz=60\nentity hero\n  pos 1 2\n${Array.from({ length: n }, (_, i) => `entity cell${i}\n  pos ${i % 40} ${Math.floor(i / 40)}\n`).join('')}entity last\n  pos 9 9\n`;
  const many = observe(run(cells(1200), { ticks: 1 }).world);
  assert.ok(many.length < 400, `${many.length} characters`);
  assert.match(many, /^hero pos=1,2\ncell0 pos=0,0\ncell1 pos=1,0\ncell2 pos=2,0\n\.\.\. 1200 named cell# \(x 0\.\.39, y 0\.\.29\), 3 shown: watch=NAME says all of one, out=FILE writes them all\nlast pos=9,9\n$/);
  assert.equal(observe(run(cells(20), { ticks: 1 }).world).trim().split('\n').length, 22);
});

test('the tool: a guessed name of an argument, a number as text, and lists are read as what they mean, and it is said', async () => {
  const read = (call: Record<string, unknown>): Record<string, unknown> => understood(call).a;
  assert.deepEqual(understood({ cmd: 'look', scene: SCENE, tick: 3 }), { a: { cmd: 'look', scene: SCENE, ticks: 3 }, note: 'tick= read as ticks=' });
  assert.equal(read({ cmd: 'fuzz', scene: SCENE, runs: '20' }).runs, 20);
  assert.equal(read({ cmd: 'run', scene: SCENE, inputFile: 'a.input' }).input_file, 'a.input');
  assert.equal(read({ cmd: 'guide', file: 'ui' }).topic, 'ui');
  assert.equal(understood({ cmd: 'run', scene: SCENE, watch: ['a.pos', 'b.pos'], at: 30 }, { watch: { type: 'string' }, at: { type: 'string' } }).a.watch, 'a.pos,b.pos');
  // One that is given is not written over by another name of it, and what no table has is refused with the call put right.
  assert.deepEqual(read({ cmd: 'run', scene: SCENE, ticks: 5, tick: 9 }), { cmd: 'run', scene: SCENE, ticks: 5, tick: 9 });
  assert.match(argsSaid(read({ cmd: 'run', scene: 'x', watcch: 'a.pos' })).error!, /\ncall again: \{"cmd":"run","scene":"x","watch":"a\.pos"\}\nfail nothing was run\n$/);
  // No name of the tables is an argument its cmd reads already.
  for (const [cmd, reads] of Object.entries(READS)) for (const k of reads.split(' ')) assert.ok(Object.hasOwn(read({ cmd, [k]: 'x' }), k) || k === 'file' || k === 'scene' || k === 'files' || k === 'edits', `${cmd} ${k}`);
  // What a cmd does not read is left out, as the note says: this apply was refused whole for its set.
  assert.equal(engineArgs({ cmd: 'apply', file: 'x', set: '1 a vel' }, 9).set, undefined);
});

test('the tool: with the game in ./game, a file left out, or named without the folder, is that game', async () => {
  const dir = desk(), files = [{ path: 'main.kiln', old: 'ctrl 6', new: 'ctrl 7' }, { path: 'more.kiln', content: SCENE.replace('> 1', '>= 0') }];
  const [t, d, c, s, beside, nope] = await tool(dir, { cmd: 'test' }, { cmd: 'done', file: '.' }, { cmd: 'check', file: 'main.kiln' }, { cmd: 'run', scene: 'game/main.kiln', ticks: 2 }, { cmd: 'apply', files }, { cmd: 'apply', files: [{ path: 'SPEC.md', content: 'mine' }] });
  assert.match(t.text, /^main\.kiln ok .*\nnote: file left out: read as file=game\nok scenes=1 passed=1 failed=0$/m, t.text);
  assert.match(d.text, /^ok done scenes=1 /m, d.text);
  assert.match(c.text, /note: file=main\.kiln: read as file=game\/main\.kiln\nok /);
  assert.match(s.text, /note: scene= is the file game\/main\.kiln\nok tick=2 /);
  // Files of an apply go into the game (four were written beside it and then again), an entry with old and new is an edit.
  assert.match(beside.text, /^wrote 1 file, edited 1$/m, beside.text);
  assert.ok(existsSync(join(dir, 'game/more.kiln')) && readFileSync(join(dir, 'game/main.kiln'), 'utf8').includes('ctrl 7'));
  // What is plainly not the game's stays where it is.
  assert.ok(nope.text.startsWith('wrote 1 file'));
  assert.equal(readFileSync(join(dir, 'SPEC.md'), 'utf8'), 'mine');
  assert.deepEqual(readdirSync(dir).filter((f) => !f.startsWith('.')).sort(), ['SPEC.md', 'game']);
  // Two games: which one is not guessed.
  mkdirSync(join(dir, 'other')); writeFileSync(join(dir, 'other/main.kiln'), SCENE);
  assert.match((await tool(dir, { cmd: 'done' }))[0].text, /^E K001 no \.kiln files in \. \(hint: the scenes are in game, other: give file=game\)/);
});

test('the command line: the same names, the game that is here, and a wrong word told in a line', () => {
  const dir = desk(), sh = (...a: string[]): { status: number | null; stdout: string } => spawnSync(process.execPath, [cli, ...a], { cwd: dir, encoding: 'utf8' });
  assert.match(sh('run', 'main.kiln', '--tick=4', '--input-file', 'game/main.input').stdout, /^note: --tick read as --ticks, --input-file read as --input, main\.kiln: read as game\/main\.kiln\nok tick=4 /m);
  assert.match(sh('test').stdout, /^note: no scene given: read as game\nok scenes=1 passed=1 failed=0$/m);
  assert.equal(sh('check', 'game', '--edtion', 'lite').stdout, "E K002 unknown option '--edtion' (hint: did you mean '--edition'? kiln check game --edition lite)\n");
  const foo = sh('chekc', 'game');
  assert.equal(foo.status, 2);
  assert.match(foo.stdout, /^E K003 unknown command 'chekc' \(hint: did you mean 'check'\?/);
  assert.ok(foo.stdout.length < 400, 'and not the whole help');
  assert.equal(sh('help').status, 0);
  assert.equal(optionMeant('--max_states', ['--max-states']), '--max-states');
  assert.equal(optionMeant('--zork', ['--ticks']), undefined);
});

test('a button pressed like a key, a component before any entity, and schema world: the line that was meant', async () => {
  const r = await command('run', { scene: SCENE, input: '5 go down\n6 go up' });
  assert.match(r.text, /K200 input:1 unknown action 'go' \(hint: a button takes one line: TICK b_go tap\)/);
  const dir = desk({ 'game/main.kiln': `world hz=60\nsky #16324f light=1\n${SCENE.slice(12)}` }), bad = await command('check', { file: join(dir, 'game/main.kiln') });
  const { edits } = JSON.parse(/^fix (.*)$/m.exec(bad.text)![1]);
  assert.equal((await command('apply', { file: join(dir, 'game'), edits: edits.map((e: { old: string; new: string }) => ({ ...e, path: 'main.kiln' })) })).code, 0, 'the fix, sent as it is');
  assert.match((await command('schema', { focus: 'vel,world' })).text, /^vel .*\nworld hz=60 gravity=/);
});
