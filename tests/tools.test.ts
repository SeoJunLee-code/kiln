// Agent-facing tools, as fixed on 2026-12-01 after an audit of what an agent building a
// 3D game would run into: solve goes on from an input and checks what follows its goal,
// test --follow over a folder starts where the game starts, apply is all or nothing, watch
// says when a name is wrong and follows the scenes, diff blames the right side, and the MCP
// server passes on what the guide tells an agent to give.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-tools-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

// A corridor: the coin at the end, a second coin halfway.
const CORRIDOR = `world hz=60
entity hero
  pos 1 1
  box 1 1
  vel
  ctrl 4
entity half
  pos 6 1
  box 1 1
  tag coin
  trigger hero coin despawn-self
entity end
  pos 12 1
  box 1 1
  tag coin
  trigger hero coin despawn-self
expect gone #coin by 600
`;

test('solve --input: the search goes on from where the input leaves the game, and the answer starts with it', async () => {
  const dir = folder({ 'c.kiln': CORRIDOR, 'pre.input': '0 right down\n70 down down\n' });
  const r = await command('solve', { file: join(dir, 'c.kiln'), inputFile: join(dir, 'pre.input'), out: join(dir, 'won.input') });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^0 right down$/m);
  assert.match(r.text, /^71 down up$/m, 'what the input still held is let go where the search starts');
  assert.match(r.text, /^71 right up$/m);
  assert.match(r.text, /^ok solved tick=\d+ states=\d+ from=71 wrote=/m);
  const played = await command('test', { file: join(dir, 'c.kiln'), inputFile: join(dir, 'won.input') });
  assert.equal(played.code, 0, played.text);
  // An input that already leaves the scene leaves nothing to search.
  const away = folder({ 'a.kiln': `${CORRIDOR.replace('despawn-self\nexpect', 'despawn-self+load:b.kiln\nexpect')}`, 'b.kiln': 'world hz=60\n', 'p.input': '0 right down\n200 right up\n' });
  const left = await command('solve', { file: join(away, 'a.kiln'), inputFile: join(away, 'p.input') });
  assert.equal(left.code, 2, left.text);
  assert.match(left.text, /^E K133 solve: the input leaves the scene at tick \d+ \(load b\.kiln\)/m);
});

test('solve: an answer that meets the goals and then breaks what test checks is not reported as solved', async () => {
  // The coin is quick to take, but the guard walks into the hero standing there afterwards.
  const scene = `world hz=60
entity hero
  pos 1 1
  box 1 1
  vel
  ctrl 4
entity coin
  pos 3 1
  box 1 1
  trigger hero coin despawn-self
entity guard
  pos 12 1
  box 1 1
  vel
  pace x 0 12 3
expect event coin by 120
expect never hero guard
expect count coin == 1 at 400
`;
  const r = await command('solve', { scene });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^FAIL never hero guard/m);
  assert.match(r.text, /^fail the goals are met at tick \d+, but after the input ends this breaks/m);
  assert.doesNotMatch(r.text, /ok solved/);
});

test('solve: running out of states says that coarser holds and going on from an input exist', async () => {
  const r = await command('solve', { scene: CORRIDOR, maxStates: 3 });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^fail gave up after 3 states.*--step 10 or --step 20.*--input FILE/m);
});

test('test DIR --follow: runs start at scenes nothing loads, and a scene played on the way is not run alone', async () => {
  const dir = folder({
    'level1.kiln': 'world hz=60\nentity hero\n  pos 1 1\n  box 1 1\n  vel\n  ctrl 4\nentity coin\n  pos 3 1\n  box 1 1\n  trigger hero coin despawn-self\nentity score\n  tally coin\n  keep tally\nentity door\n  pos 5 1\n  box 1 1\n  trigger hero next load:level2.kiln\nexpect event next by 120\n',
    'level1.input': '0 right down\n',
    // Alone, level 2 starts with the score its file says (0); followed, with the one carried (1).
    'level2.kiln': 'world hz=60\nentity score\n  tally coin\n  keep tally\nexpect at 1 score.tally.n == 1\n',
  });
  const alone = await command('test', { file: dir });
  assert.equal(alone.code, 1, alone.text);
  const followed = await command('test', { file: dir, follow: true });
  assert.equal(followed.code, 0, followed.text);
  assert.match(followed.text, /^level1\.kiln ok .*path=level1\.kiln>level2\.kiln$/m);
  assert.match(followed.text, /^level2\.kiln ok played in the run from level1\.kiln$/m);
});

test('apply: one change that fails writes nothing, and an edit already made is said to be', async () => {
  const dir = folder({ 'a.kiln': CORRIDOR });
  const r = await command('apply', { file: dir, edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }, { path: 'a.kiln', old: 'no such text', new: 'x' }] });
  assert.equal(r.code, 2, r.text);
  assert.match(r.text, /^nothing written: 1 of the 2 changes failed$/m);
  assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'), CORRIDOR);
  const ok = await command('apply', { file: dir, edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }], test: false });
  assert.equal(ok.code, 0, ok.text);
  const again = await command('apply', { file: dir, edits: [{ path: 'a.kiln', old: 'ctrl 4', new: 'ctrl 5' }] });
  assert.match(again.text, /this edit looks applied/);
});

test('watch: a name the scene does not have is warned about with the nearest one, and values follow the scenes', async () => {
  const r = await command('run', { scene: CORRIDOR, ticks: 2, watch: 'heroo.pos,hero.poss,hero.pos.q' });
  assert.match(r.text, /^W K008 watch 'heroo\.pos': no entity 'heroo' at the start \(hint: did you mean 'hero'\?\)$/m);
  assert.match(r.text, /^W K008 watch 'hero\.poss': no component 'poss'/m);
  assert.match(r.text, /^W K008 watch 'hero\.pos\.q': 'pos' has no field 'q' \(hint: x y z\)$/m);
});

test('diff: an against that is not there is the caller\'s error, not the engine\'s', async () => {
  const dir = folder({ 'c.kiln': CORRIDOR });
  const r = await command('diff', { file: join(dir, 'c.kiln'), input: '0 right down\n', against: join(dir, 'missing.input') });
  assert.equal(r.code, 2, r.text);
  assert.match(r.text, /^E K001 --against /m);
  assert.doesNotMatch(r.text, /K125/);
});

test('mcp: out and max_states reach solve', { timeout: 60000 }, async () => {
  const dir = folder({ 'c.kiln': CORRIDOR });
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const replies: Record<string, any> = {};
  let buf = '';
  const got = new Promise<void>((res) => child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); replies[m.id] = m; }
    if (replies[2] && replies[3]) res();
  }));
  const rpc = (id: number, method: string, params: unknown = {}) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  rpc(2, 'tools/call', { name: 'kiln', arguments: { cmd: 'solve', file: join(dir, 'c.kiln'), out: join(dir, 'won.input') } });
  rpc(3, 'tools/call', { name: 'kiln', arguments: { cmd: 'solve', file: join(dir, 'c.kiln'), max_states: 3 } });
  await got;
  child.kill();
  assert.match(replies[2].result.content[0].text, /wrote=/);
  assert.ok(existsSync(join(dir, 'won.input')));
  assert.match(replies[3].result.content[0].text, /gave up after 3 states/);
});

// 2026-12-02: a scene with errors in its components and in its expect lines is reported whole,
// by check and by test alike, so one fix-and-rerun round mends all of it.
const BROKEN = `world hz=60
prefab gem
  box 1 1 1
  trigger hero gem despawn-self
entity hero
  pos 0 0
  box 1 1
  vel
  ctrl 5 0 plane=zx
entity gem_a
  like gme
  pos 3 0
  glow 1
expect at 10 hero.pos.q == 1
expect gone
`;

test('check, test and run: errors in the scene and in its expect lines come in one reply', async () => {
  const dir = folder({ 'broken.kiln': BROKEN });
  const want = [
    /^E K104 \S+:9 ctrl plane must be xy or xz, got 'zx'$/,
    /^E K102 \S+:13 unknown component 'glow'$/,
    /^E K110 \S+:11 unknown prefab 'gme' \(hint: did you mean 'gem'\?\)$/,
    /^E K111 \S+:14 unknown field 'pos\.q'/,
    /^E K111 \S+:15 cannot parse 'expect gone'/,
  ];
  for (const cmd of ['check', 'test', 'run'] as const) {
    for (const r of [await command(cmd, { file: join(dir, 'broken.kiln') }), await command(cmd, { scene: BROKEN })]) {
      assert.equal(r.code, 2, r.text);
      const lines = r.text.trimEnd().split('\n');
      assert.equal(lines.length, want.length + 1, `${cmd}:\n${r.text}`);
      want.forEach((re, i) => assert.match(lines[i], re, `${cmd}:\n${r.text}`));
      assert.equal(lines.at(-1), 'fail errors=5');
    }
  }
  // Expect lines given with the input are read with the scene the same way, and named after it.
  const own = await command('test', { scene: BROKEN.replace(/^expect.*\n/gm, ''), input: 'expect gone\n', inputFile: 'broken.case.input' });
  assert.match(own.text, /^E K111 broken\.case\.input:1 cannot parse 'expect gone'/m, own.text);
  assert.match(own.text, /^fail errors=4$/m, own.text);
});
