// A failed solve or done says why, from a fixed list, and one or two things to try next
// (src/failnext.ts), between its first line and its last; a passing one is as it was. The
// next steps were chosen from what agents did in the recorded TTVG builds (scripts/failnext.ts).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { failNext } from '../src/failnext.ts';
import { defaultLogs, summary } from '../scripts/failnext.ts';

const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-failnext-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

// A corridor with a coin at its end, eleven units from the hero.
const scene = (goal: string): string => `world hz=60
entity hero
  pos 1 1
  box 1 1
  vel
  ctrl 4
entity end
  pos 12 1
  box 1 1
  tag coin
  trigger hero coin despawn-self
${goal}
`;

/** The why= kind and the next: lines of a reply; its first and last lines. */
const read = (text: string): { why: string; next: string[]; first: string; last: string } => {
  const lines = text.trimEnd().split('\n');
  return { why: /^why=(.*)$/m.exec(text)?.[1] ?? '', next: lines.filter((l) => l.startsWith('next: ')), first: lines[0], last: lines.at(-1)! };
};

test('solve no-goal: only at lines, so the input is written by hand or a goal is added', async () => {
  const dir = folder({ 'a.kiln': scene('expect at 10 hero.pos.x == 1') });
  const r = read((await command('solve', { file: join(dir, 'a.kiln') })).text);
  assert.equal(r.why, 'no-goal');
  assert.match(r.first, /^fail nothing to solve/);
  assert.equal(r.last, 'fail tick=0 states=0');
  assert.match(r.next[0], /write the input yourself: key lines .* in a\.input, run a\.kiln --input a\.input --watch/);
  assert.match(r.next[1], /expect event NAME by TICK/);
});

test('solve unreachable: every input tried; the goal line is named with its line number', async () => {
  const dir = folder({ 'a.kiln': scene('expect gone #coin by 20') });
  const res = await command('solve', { file: join(dir, 'a.kiln') });
  assert.equal(res.code, 1);
  const r = read(res.text);
  assert.equal(r.why, 'unreachable');
  assert.match(r.next[0], /`gone #coin by 20` \(a\.kiln:12\) in time: give it a later tick/);
  assert.match(r.last, /^fail tick=\d+ states=\d+$/);
  // With nothing the keys can move, the search has almost nothing to try: the game is what to check.
  const still = folder({ 'b.kiln': scene('expect gone #coin by 600').replace('  ctrl 4\n', '') });
  const s = read((await command('solve', { file: join(still, 'b.kiln') })).text);
  assert.equal(s.why, 'unreachable');
  assert.match(s.next[0], /the keys hardly change the game/);
});

test('solve too-late: the goal is due before where the input leaves the game', async () => {
  const dir = folder({ 'a.kiln': scene('expect gone #coin by 200'), 'p.input': '0 left down\n300 left up\n' });
  const r = read((await command('solve', { file: join(dir, 'a.kiln'), inputFile: join(dir, 'p.input') })).text);
  assert.equal(r.why, 'too-late');
  assert.match(r.next[0], /due at tick 200, before tick 301 where the search starts/);
  assert.equal(r.next.length, 1);
});

test('solve states: a part at a time first, then a longer step; with a long step, by hand', async () => {
  const dir = folder({ 'a.kiln': scene('expect gone #coin by 600') });
  const r = read((await command('solve', { file: join(dir, 'a.kiln'), maxStates: 3 })).text);
  assert.equal(r.why, 'states');
  assert.match(r.first, /^fail gave up after 3 states/);
  assert.match(r.next[0], /solve a part at a time: .* in a\.kiln:12 .* --input a\.1\.input/);
  assert.match(r.next[1], /--step 10/);
  const long = read((await command('solve', { file: join(dir, 'a.kiln'), maxStates: 3, stepTicks: 20 })).text);
  assert.match(long.next[1], /write the input by hand/);
});

test('solve time: read from the reply, with the closest gap the best run got to', () => {
  const reply = 'fail gave up after 100 s (25844 states; --budget SECONDS for longer, --step N for coarser moves); best run met 0/1, still open: reach player gate3 by 900 (closest gap 6 at tick 368, player at 28.8,-0.6,9.8)\nfail tick=370 states=25844\n';
  const n = failNext('solve', reply, { file: 'game/race.kiln', scene: 'world hz=60\nexpect reach player gate3 by 900\n', step: 5 });
  assert.deepEqual(n.map((x) => x.why), ['time', 'time']);
  assert.match(n[0].say, /race\.kiln:2 .*within 6 at tick 368/);
  assert.equal(n[1].tag, 'solve:step');
});

test('solve breaks-after, one-line errors, replay and error', async () => {
  // The coin is quick to take, but the guard walks into the hero standing there afterwards (tests/tools.test.ts).
  const guarded = `world hz=60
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
  const after = read((await command('solve', { file: join(folder({ 'g.kiln': guarded }), 'g.kiln') })).text);
  assert.equal(after.why, 'breaks-after');
  assert.match(after.next[0], /after the input ends, an expect fails: add the goal that ends the level .* to g\.kiln/);
  assert.match(after.last, /^fail the goals are met at tick \d+/);
  // A reply of one line (E K133 here) keeps it first; the lines go after it.
  const away = folder({ 'a.kiln': scene('expect gone #coin by 600').replace('despawn-self', 'despawn-self+load:b.kiln'), 'b.kiln': 'world hz=60\n', 'p.input': '0 right down\n200 right up\n' });
  const left = await command('solve', { file: join(away, 'a.kiln'), inputFile: join(away, 'p.input') });
  assert.equal(left.code, 2);
  assert.match(left.text, /^E K133 solve: the input leaves the scene/);
  assert.match(read(left.text).why, /^error K133$/);
  // An argument the call refuses is left as it was.
  assert.equal((await command('solve', { file: join(away, 'a.kiln'), rounds: -1 })).text, 'E K002 rounds must be a non-negative integer\n');
  const replay = failNext('solve', 'E K131 solver answer failed replay: event lap by 1500 (hint: ...)\n', { file: 'game/race.kiln' });
  assert.equal(replay[0].why, 'replay');
  assert.match(replay[0].say, /without --input/);
  // A wrong scene: the error code is the reason, and the line it names is what to fix.
  const dir = folder({ 'a.kiln': scene('expect gone #coin by 600').replace('  vel\n', '  vel\n  bogus 1\n') });
  const res = await command('solve', { file: join(dir, 'a.kiln') });
  const r = read(res.text);
  assert.match(r.why, /^error K\d+$/);
  assert.match(r.next.join('\n'), /a\.kiln:\d+/);
  assert.match(r.last, /^fail /);
  // A path given as scene text.
  assert.equal(failNext('solve', "E K108 scene:1 unknown directive 'game/main.kiln'\nfail errors=1\n")[0].tag, 'file');
});

test('a solve that passes is as it was: no why, no next', async () => {
  const dir = folder({ 'a.kiln': scene('expect gone #coin by 600') });
  const r = await command('solve', { file: join(dir, 'a.kiln') });
  assert.equal(r.code, 0, r.text);
  assert.doesNotMatch(r.text, /^(why=|next: )/m);
  assert.deepEqual(r, await command('solve', { file: join(dir, 'a.kiln'), bare: true }));
});

test('done: why is the first open item; next names the line or the command', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'kiln-failnext-'));
  mkdirSync(join(empty, 'game'));
  writeFileSync(join(empty, 'game', 'a.kiln'), scene('expect gone #coin by 600'));
  const none = await command('done', { file: join(empty, 'game', 'nothing') });
  assert.match(read(none.text).why, /^error K001$/);

  const silent = read((await command('done', { file: folder({ 'a.kiln': 'world hz=60\nentity a\n  pos 0 0\n' }) })).text);
  assert.equal(silent.why, 'expects');
  assert.match(silent.next[0], /say what working means in a\.kiln/);

  // A scene with a goal and no input: solve writes one.
  const lacking = await command('done', { file: folder({ 'a.kiln': scene('expect gone #coin by 600') }) });
  const l = read(lacking.text);
  assert.equal(l.why, 'test');
  assert.match(l.next[0], /apply file=GAME solve=true/);
  assert.match(l.last, /^fail done open=test/);

  // An input that no longer meets the goal: the line, and solve to write a new one.
  const stale = read((await command('done', { file: folder({ 'a.kiln': scene('expect gone #coin by 600'), 'a.input': '0 left down\n' }) })).text);
  assert.equal(stale.why, 'test');
  assert.match(stale.next[0], /a\.kiln:12 gone #coin by 600 is not met with a\.input: solve a\.kiln --out a\.input/);

  const lost = read((await command('done', { file: folder({ 'a.kiln': `${scene('expect at 1 hero.pos.x == 1')}`.replace('despawn-self', 'despawn-self+load:b.kiln') }) })).text);
  assert.equal(lost.why, 'loads');
  assert.match(lost.next[0], /make b\.kiln, or change the load: line in a\.kiln/);
});

test('done play-through and spec, read from recorded replies', () => {
  const k137 = "FAIL play-through: from title.kiln: E K137 the input goes on in 'race.kiln' (line 3), but the game ended in title.kiln (hint: ...)\nfail done open=play-through\n";
  assert.equal(failNext('done', k137)[0].why, 'play-through');
  assert.match(failNext('done', k137)[0].say, /fix title\.input or its load:/);
  const bad = "FAIL play-through: from title.kiln: fail errors=1\n  E K200 game/race.input:46 expected 'TICK ACTION down|up'\nfail done open=play-through\n";
  assert.match(failNext('done', bad)[0].say, /^fix race\.input:46 \(E K200\)/);
  const spec = 'FAIL spec: 1 thing(s) SPEC.md names that no scene or script mentions\n  key left: nothing reads it\nfail done open=spec\n';
  assert.match(failNext('done', spec)[0].say, /key left: nothing reads it/);
  const at = 'FAIL test: scenes=3 passed=2 failed=1\n  FAIL game/race.kiln:9 at 1800 player.car.lap == 2 -- actual 1\nfail done open=test,play-through\n';
  assert.match(failNext('done', at)[0].say, /race\.kiln:9 at 1800 .*watch it/);
});

test('mcp: a failed solve keeps its why and next lines through the session', { timeout: 60000 }, async () => {
  const dir = folder({ 'c.kiln': scene('expect gone #coin by 600') });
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
  rpc(2, 'tools/call', { name: 'kiln', arguments: { cmd: 'solve', file: join(dir, 'c.kiln'), max_states: 3 } });
  rpc(3, 'tools/call', { name: 'kiln', arguments: { cmd: 'solve', file: join(dir, 'c.kiln'), max_states: 3 } });
  await got;
  child.kill();
  for (const id of [2, 3]) {
    const text: string = replies[id].result.content[0].text;
    assert.match(text, /^why=states$/m, text);
    assert.match(text, /^next: solve a part at a time/m, text);
  }
});

test('recorded builds: every failed solve and done gets a reason', () => {
  const s = summary(defaultLogs());
  assert.ok(s.episodes.length >= 20, `${s.episodes.length} episodes`);
  for (const e of s.episodes) assert.ok(e.next.length && e.next[0].why, `${e.log} ${e.cmd}: ${e.first.reply.slice(0, 200)}`);
});
