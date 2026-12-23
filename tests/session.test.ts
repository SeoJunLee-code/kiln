// What the MCP server does so an agent pays less for the same work: answers it remembers,
// answers it folds, pictures in steps of detail, and the commands that turn several calls into
// one (done, map, apply solve, guide recipes). Also the script preflight in check.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { preflight } from '../src/preflight.ts';
import { Session, digestFolder, signature } from '../src/session.ts';
import { changedBox, crop, decodePng, shrink } from '../src/png.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const ex = (f: string): string => join(root, 'examples', f);
const cli = join(root, 'src', 'cli.ts');
const folder = (): string => mkdtempSync(join(tmpdir(), 'kiln-session-'));
const MAZE = readFileSync(ex('maze.kiln'), 'utf8');

test('session: passing expects are counted, the same error in several scenes is one line, a printed loop is one line', () => {
  const s = new Session();
  const passes = s.answer(1, null, { text: 'pass a.kiln:1 x\npass a.kiln:2 y\npass a.kiln:3 z\npass a.kiln:4 w\nok tick=9 hash=1 passed=4 failed=0\n', code: 0 });
  assert.deepEqual(passes.text.trimEnd().split('\n'), ['pass x4 (cmd=more id=1 lists them)', 'ok tick=9 hash=1 passed=4 failed=0']);
  assert.match(s.more(1).text, /^pass a\.kiln:4 w$/m, 'more gives the whole answer back');
  const few = s.answer(2, null, { text: 'pass a.kiln:1 x\nok passed=1\n', code: 0 });
  assert.match(few.text, /^pass a\.kiln:1 x$/m, 'a few passes stay listed');
  const same = s.answer(3, null, { text: [
    'a.kiln E K102 a.kiln:5 unknown component \'sollid\' (hint: did you mean \'solid\'?)',
    'b.kiln E K102 b.kiln:9 unknown component \'sollid\' (hint: did you mean \'solid\'?)',
    'c.kiln E K102 c.kiln:2 unknown component \'sollid\' (hint: did you mean \'solid\'?)',
    'log: tick', 'log: tick', 'log: tick', 'fail scenes=3',
  ].join('\n'), code: 2 });
  const lines = same.text.trimEnd().split('\n');
  assert.equal(lines.filter((l) => /K102/.test(l)).length, 1);
  assert.match(lines[0], /\(the same in 2 more: b\.kiln:9, c\.kiln:2\)$/);
  assert.ok(lines.includes('log: tick (x3)'));
});

test('session: warnings already reported are counted, not repeated; paths in the game folder are said from it', () => {
  const s = new Session(), dir = folder();
  const w = 'W K310 a.kiln tag \'x\' nothing refers to';
  s.answer(1, null, { text: `${w}\nok\n`, code: 0 });
  const again = s.answer(2, null, { text: `${w}\nW K311 a.kiln new one\nok\n`, code: 0 });
  assert.match(again.text, /^W x1 reported before in this session, not repeated \(cmd=more id=2\)$/m);
  assert.match(again.text, /^W K311 a\.kiln new one$/m);
  const rel = s.answer(3, null, { text: `FAIL ${dir}/a.kiln:4 reach a b by 9 -- never\nfail\n`, code: 1 }, { file: join(dir, 'a.kiln') });
  assert.match(rel.text, /^FAIL a\.kiln:4 reach a b by 9/m);
});

test('session: a warning said before is said again beside an error in the same file, where it may be the cause', () => {
  const s = new Session();
  const w = "W K128 rules.ts:32 'hb' holds 'box', which has no field 'x' (hint: its fields: w h d)";
  const e = "E K124 rules.ts:36 script failed while running: Cannot set properties of undefined (setting 'x')";
  s.answer(1, null, { text: `${w}\n${e}\ncheck fail errors=1\n`, code: 2 });
  const again = s.answer(2, null, { text: `${w}\nW K310 a.kiln 'x' has 'sprite' but no 'box'\n${e}\ncheck fail errors=1\n`, code: 2 });
  assert.match(again.text, /^W K128 rules\.ts:32 /m);
  // Not when the error is elsewhere, nor when nothing failed.
  s.answer(3, null, { text: 'W K310 a.kiln one\nok\n', code: 0 });
  const other = s.answer(4, null, { text: `W K310 a.kiln one\n${w}\nE K124 other.ts:3 boom\nfail\n`, code: 2 });
  assert.doesNotMatch(other.text, /^W K310 a\.kiln one$/m);
  assert.doesNotMatch(other.text, /^W K128 /m);
  const passing = s.answer(5, null, { text: `${w}\nok\n`, code: 0 });
  assert.doesNotMatch(passing.text, /^W K128 /m);
});

test('session: the same question on unchanged files gets the earlier answer, short ones whole, long ones cut to what failed', () => {
  const s = new Session();
  s.answer(1, 'k1', { text: '0 right down\nok solved tick=9 states=3\n', code: 0 });
  const short = s.recall('k1')!;
  assert.match(short.text, /^same as call #1 \(same arguments, no file changed since\)\n0 right down\nok solved/);
  const long = ['FAIL a.kiln:3 reach a b by 9 -- never', ...Array.from({ length: 100 }, (_, i) => `watch ${i} a.pos=${i},0,0`), 'fail tick=9 hash=2 passed=0 failed=1'].join('\n');
  s.answer(3, 'k2', { text: long, code: 1 });
  const cut = s.recall('k2')!;
  assert.equal(cut.code, 1);
  assert.deepEqual(cut.text.trimEnd().split('\n'), ['same as call #3 (same arguments, no file changed since)', 'FAIL a.kiln:3 reach a b by 9 -- never', '(cmd=more id=3 prints all 102 lines)', 'fail tick=9 hash=2 passed=0 failed=1']);
  assert.equal(s.recall('nope'), undefined);
  // A command stopped by the clock says nothing about the game, so it is asked again.
  s.answer(6, 'k3', { text: 'E K005 solve stopped after 240 s\nfail\n', code: 2 });
  assert.equal(s.recall('k3'), undefined);
  assert.match(s.more(99).text, /^E K003 nothing kept for call 99/);
});

test('session: a failure that comes back after three changes to the game gets a note, once per change', () => {
  const s = new Session(), dir = folder();
  const fail = { text: 'FAIL a.kiln:4 gone coin by 240 -- still alive\nfail tick=240\n', code: 1 };
  const at = (n: number): string => { writeFileSync(join(dir, 'a.kiln'), `# ${n}\n`); return s.answer(n, null, fail, { file: dir }).text; };
  assert.doesNotMatch(at(1), /^note:/m);
  assert.doesNotMatch(at(2), /^note:/m);
  assert.doesNotMatch(s.answer(3, null, fail, { file: dir }).text, /^note:/m, 'the same files again are not another try');
  const third = at(4);
  assert.match(third, /^note: back after 2 changes to the game \(calls #1, #2, #3, #4\): FAIL gone coin by 240\. Those changes did not reach the cause/m);
  assert.ok(third.trimEnd().endsWith('fail tick=240'), 'the verdict stays the last line');
  assert.equal(signature('E K101 a.kiln:3 duplicate component \'pos\''), signature('E K101 b.kiln:7 duplicate component \'pos\''));
});

test('session: the folder digest follows the files, and a game that reaches out of its folder is not remembered', () => {
  const dir = folder();
  writeFileSync(join(dir, 'a.kiln'), 'world hz=60\n');
  const one = digestFolder(dir);
  writeFileSync(join(dir, 'a.kiln'), 'world hz=30\n');
  assert.notEqual(digestFolder(dir), one);
  writeFileSync(join(dir, 'b.ts'), "import { x } from '../shared.ts';\n");
  assert.equal(digestFolder(dir), null);
});

test('png: shrink, crop and the box of what changed', () => {
  const p = { width: 4, height: 2, rgba: new Uint8Array(4 * 2 * 4).fill(0) };
  p.rgba.set([255, 255, 255, 255], (1 * 4 + 3) * 4);
  const half = shrink(p, 2);
  assert.deepEqual([half.width, half.height], [2, 1]);
  assert.equal(half.rgba[4], 64, 'the mean of a 2x2 block');
  assert.deepEqual(crop(p, 3, 1, 5, 5)!.rgba.slice(0, 4), new Uint8Array([255, 255, 255, 255]));
  assert.equal(crop(p, 9, 9, 1, 1), null);
  const q = { ...p, rgba: p.rgba.slice() };
  assert.deepEqual(changedBox(p, q), { box: null, share: 0 });
  q.rgba[0] = 200;
  assert.deepEqual(changedBox(p, q)!.box, { x: 0, y: 0, w: 1, h: 1 });
});

// A client for the server: one request at a time, the whole reply back.
function client() {
  const child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (m: any) => void>();
  let buf = '', id = 0;
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); waiting.get(m.id)?.(m.result); }
  });
  const call = (args: Record<string, unknown>): Promise<{ text: string; images: { data: string }[]; isError: boolean }> => new Promise((ok) => {
    waiting.set(++id, (r) => ok({ text: r.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join(''), images: r.content.filter((c: any) => c.type === 'image'), isError: r.isError }));
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'kiln', arguments: args } }) + '\n');
  });
  return { call, close: () => child.kill() };
}

test('mcp: the tool definition is the same bytes every time and stays small: it is sent on every turn', async (t) => {
  const child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => child.kill());
  const got: string[] = [];
  let buf = '';
  const both = new Promise<void>((ok) => child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) got.push(JSON.stringify(JSON.parse(buf.slice(0, i)).result.tools));
    if (got.length === 2) ok();
  }));
  for (const id of [1, 2]) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/list', params: {} }) + '\n');
  await both;
  assert.equal(got[0], got[1], 'nothing in it changes between calls, so it stays in the prompt cache');
  // Directories refuse a tool whose four hints are not all booleans.
  const a = JSON.parse(got[0])[0].annotations;
  for (const h of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof a[h], 'boolean', h);
  // 3,036 characters before 2026-12-01; 3,450 with done, map, more, solve, detail and focus.
  // 3,696 with the four MCP annotations (2026-12-07), which directories require.
  // ~3,810 with apply mode=preview|keep|undo (2026-12-07, ROADMAP N2): apply is every change's call.
  // ~3,986 with new from= (2026-12-21, starter templates): an agent that has only this tool (the
  // TTVG builder: no shell) could not reach a template otherwise.
  // ~3,994 with vary (2026-12-21): what other cmds say about themselves was cut to make room.
  // Raise it only for something an agent needs on every turn.
  assert.ok(got[0].length < 4000, `tool definition is ${got[0].length} characters`);
});

test('mcp: an unchanged test is answered from memory; a changed file is run again; more gives back what was folded', async (t) => {
  const dir = folder(), scene = join(dir, 'maze.kiln');
  writeFileSync(scene, MAZE);
  writeFileSync(join(dir, 'maze.input'), readFileSync(ex('maze.input'), 'utf8'));
  const server = client();
  t.after(server.close);
  const first = await server.call({ cmd: 'test', file: scene, input_file: join(dir, 'maze.input') });
  assert.match(first.text, /^pass x5 \(cmd=more id=1 lists them\)\nok tick=240 hash=\w+ passed=5 failed=0\n$/);
  const again = await server.call({ cmd: 'test', file: scene, input_file: join(dir, 'maze.input') });
  assert.match(again.text, /^same as call #1 \(same arguments, no file changed since\)\n/);
  assert.match(again.text, /passed=5 failed=0\n$/);
  writeFileSync(scene, MAZE.replace('ctrl 4', 'ctrl 1'));
  const changed = await server.call({ cmd: 'test', file: scene, input_file: join(dir, 'maze.input') });
  assert.doesNotMatch(changed.text, /^same as/);
  assert.equal(changed.isError, false);
  assert.match(changed.text, /^FAIL maze\.kiln:\d+ gone coin/m, 'paths are said from the game folder');
  const all = await server.call({ cmd: 'more', id: 1 });
  assert.equal(all.text.match(/^pass /gm)?.length, 5);
  const bad = await server.call({ cmd: 'look', file: scene, detail: 'huge' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /^E K002 look detail must be text, low, full or x,y,w,h/);
  // detail=text is a picture in characters and needs no browser.
  const text = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 60, detail: 'text' });
  assert.match(text.text, /#\.\.\.#/);
  assert.equal(text.images.length, 0);
});

test('mcp: look sends the frame at half size, then only what changed, and nothing when the same picture is asked again', { skip: findChrome() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async (t) => {
  const dir = folder(), scene = join(dir, 'maze.kiln');
  writeFileSync(scene, MAZE);
  writeFileSync(join(dir, 'maze.input'), readFileSync(ex('maze.input'), 'utf8'));
  const server = client();
  t.after(server.close);
  const size = (b64: string): [number, number] => { const b = Buffer.from(b64.slice(0, 64), 'base64'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  const start = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 0 });
  const [fw, fh] = /size=(\d+)x(\d+)/.exec(start.text)!.slice(1).map(Number);
  assert.deepEqual(size(start.images[0].data), [Math.floor(fw / 2), Math.floor(fh / 2)]);
  assert.match(start.text, /^image: half size/m);
  const later = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 120 });
  assert.match(later.text, /^image: what changed since call #1 \(tick 0\) only: x=\d+ y=\d+ \d+x\d+/m);
  const [w, h] = size(later.images[0].data);
  assert.ok(w * h < (fw / 2) * (fh / 2), `the part (${w}x${h}) is smaller than the half frame`);
  const same = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 120 });
  assert.equal(same.images.length, 0);
  assert.match(same.text, /^same as call #2/);
  const full = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 120, detail: 'full' });
  assert.deepEqual(size(full.images[0].data), [fw, fh]);
  const part = await server.call({ cmd: 'look', file: scene, input_file: join(dir, 'maze.input'), ticks: 120, detail: '0,0,100,50' });
  assert.deepEqual(size(part.images[0].data), [100, 50]);
});

test('MCP look runs a script as it is now, not as it was at the look before', { skip: !findChrome() && 'no browser' }, async (t) => {
  const dir = folder(), scene = join(dir, 'a.kiln'), script = (name: string): string => `export default (k) => { k.component('${name}', 'x', [{ name: 'n', type: 'int', def: 0 }]); k.system(() => {}); };\n`;
  const server = client();
  t.after(server.close);
  for (const name of ['first', 'second']) {
    writeFileSync(join(dir, 'a.ts'), script(name));
    writeFileSync(scene, `world hz=60\nuse ./a.ts\nentity hero\n  pos 0 0\n  box 2 1\n  ${name}\n`);
    assert.match((await server.call({ cmd: 'look', file: scene, ticks: 5 })).text, /^ok look/);
  }
});

test('MCP look: the picture is what a player sees, the whole window, and a pixel of a 960 x 540 view is one of the picture', { skip: !findChrome() && 'no browser' }, async (t) => {
  const dir = folder(), scene = join(dir, 'px.kiln'), server = client();
  t.after(server.close);
  writeFileSync(scene, 'entity view\n  pos 480 270\n  camera 960 540\nentity block\n  pos 100 200\n  box 60 40\n  sprite color=#ff2020\nexpect at 1 block.pos.x == 100\n');
  const red = (b64: string): number[] => { const p = decodePng(Buffer.from(b64, 'base64')), x: number[] = [], y: number[] = []; for (let i = 0; i < p.rgba.length; i += 4) if (p.rgba[i] > 200 && p.rgba[i + 1] < 90) { x.push((i / 4) % p.width); y.push(Math.floor(i / 4 / p.width)); } const lo = (a: number[]): number => a.reduce((m, v) => Math.min(m, v)), hi = (a: number[]): number => a.reduce((m, v) => Math.max(m, v)); return [p.width, p.height, lo(x), lo(y), hi(x) - lo(x) + 1, hi(y) - lo(y) + 1]; };
  assert.deepEqual(red((await server.call({ cmd: 'look', file: scene, detail: 'full' })).images[0].data), [960, 540, 100, 200, 60, 40]);
  assert.deepEqual(red((await server.call({ cmd: 'look', file: scene, detail: 'full', size: '480x270' })).images[0].data), [480, 270, 50, 100, 30, 20]);
  assert.match((await server.call({ cmd: 'look', file: scene, size: 'big' })).text, /^E K002 look size must be WxH/);
});

test('done: one verdict over check, expects, tests, loads and a play-through from the first scene', async () => {
  const ok = await command('done', { file: join(root, 'tests', 'fixtures', 'chain') });
  assert.equal(ok.code, 0, ok.text);
  assert.match(ok.text, /^ok {3}play-through: room\.kiln>end\.kiln$/m);
  assert.match(ok.text, /^ok done scenes=2 first=room\.kiln/m);
  const lost = await command('done', { file: join(root, 'tests', 'fixtures', 'loop') });
  assert.equal(lost.code, 1);
  assert.match(lost.text, /^FAIL loads: 1 load: names no scene\n {2}lost\.kiln loads nowhere\.kiln, which is not there$/m);
  assert.match(lost.text, /^fail done open=loads,play-through$/m);
  const dir = folder();
  writeFileSync(join(dir, 'a.kiln'), 'world hz=60\nentity a\n  pos 1 1\n');
  const silent = await command('done', { file: dir });
  assert.match(silent.text, /^FAIL expects: no expect lines in a\.kiln$/m);
});

test('map: scenes, scripts, inputs and what loads what in a few lines; focus finds where a name is defined and used', async () => {
  const m = await command('map', { file: join(root, 'tests', 'fixtures', 'chain') });
  assert.match(m.text, /^room\.kiln \(first\) entities=\d+\+tiles expects=\d+ input cases=trap loads=room\.kiln,end\.kiln$/m);
  assert.match(m.text, /^end\.kiln entities=1 expects=1 no-input$/m);
  assert.match(m.text, /^ok map scenes=2 scripts=0 first=room\.kiln/m);
  const p = await command('map', { file: ex('patrol.kiln') });
  assert.match(p.text, /^patrol\.ts defines=patrol\(min,max,speed\) systems=1 reads=pos,vel .*used-by=patrol\.kiln$/m);
  const f = await command('map', { file: ex('maze.kiln'), focus: 'coin' });
  assert.match(f.text, /^def maze\.kiln:\d+ entity coin$/m);
  assert.match(f.text, /^use maze\.kiln:\d+ expect gone coin by 240$/m);
  assert.match((await command('map', { file: ex('maze.kiln'), focus: 'nothing-is-called-this' })).text, /^fail focus/m);
});

test('apply solve=true: scenes with goals and no input are solved and the input is written, in the same call', async () => {
  const dir = folder();
  const r = await command('apply', { file: dir, files: [{ path: 'maze.kiln', content: MAZE.replace(/^expect at .*$/m, '') }], solve: true });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^solve maze\.kiln ok solved tick=\d+ states=\d+ wrote=maze\.input$/m);
  assert.match(r.text, /^test ok scenes=1 passed=1 failed=0$/m);
  assert.match(readFileSync(join(dir, 'maze.input'), 'utf8'), /^0 /);
  const again = await command('apply', { file: dir, files: [], solve: true });
  assert.doesNotMatch(again.text, /^solve /m, 'a scene with an input is left alone');
});

test('apply solve=true: the scenes share one budget, and those left when it is spent are said, not solved', async () => {
  const dir = folder();
  // The coin sits inside a solid, so solve searches until its time is up.
  const stuck = 'world hz=60\nentity hero\n  pos 0 0\n  vel\n  box 1 1\n  body\n  ctrl 3\nentity cage\n  pos 40 40\n  box 1 1\n  solid\n' +
    'entity coin\n  pos 40 40\n  box 1 1\n  trigger hero coin despawn-self\nexpect gone coin by 6000\n';
  const t = Date.now();
  const r = await command('apply', { file: dir, files: [{ path: 'a.kiln', content: stuck }, { path: 'b.kiln', content: stuck }], solve: true, budget: 3, test: false });
  assert.ok(Date.now() - t < 6000, `${Date.now() - t} ms`);
  assert.match(r.text, /^solve a\.kiln /m);
  assert.match(r.text, /^solve b\.kiln skipped: the 3 s apply gives solve are used up \(solve it alone with cmd=solve\)$/m);
});

test('guide recipes: the examples listed by what they use; one recipe is its scene and scripts', async () => {
  const list = await command('guide', { topic: 'recipes' });
  assert.equal(list.code, 0);
  assert.match(list.text, /^roll3d +A ball rolled by the keys.*\[.*timer.*\] 3D$/m);
  assert.match(list.text, /^patrol +.*script$/m);
  const one = await command('guide', { topic: 'recipes/patrol' });
  assert.match(one.text, /^--- patrol\.kiln\n# A guard walks/);
  assert.match(one.text, /^--- patrol\.ts\n/m);
  assert.equal((await command('guide', { topic: 'recipes/../package' })).code, 2);
  assert.equal((await command('guide', { topic: 'recipes/nope' })).code, 2);
});

test('preflight: methods, components and fields that do not exist are found before the script runs, also in code a second does not reach', async () => {
  const bad = `export default (k) => {
  k.component('lamp', 'a lamp, [on] or off', [{ name: 'on', type: 'int', def: 0 }]);
  k.sytem(() => {});
  k.system((w) => {
    for (const id of w.query('lamp', 'postion')) {
      w.get(id, 'lamp').of = 1;
      if (w.tick > 6000) w.emitt('win');
      w.add(id, 'vel', { x: 0 });
    }
  });
};`;
  const found = preflight([{ file: 'bad.ts', text: bad }]).map((f) => `${f.error ? 'E' : 'W'} ${f.code} ${f.line} ${f.msg}`);
  assert.deepEqual(found, [
    "E K126 3 'k.sytem' is not part of k",
    "E K127 5 'postion' is not a component (in w.query)",
    "E K128 6 'lamp' has no field 'of'",
    "E K126 7 'w.emitt' is not part of the world",
    "E K129 8 w.add of 'vel' leaves out y, z",
  ]);
  // Fields named as the guide's idiom does, ['on', 'n'].map(...), are fields (2026-12-09: they read as none,
  // and every use was an error: 8 of 23 calls of one build failed on it).
  const mapped = "export default (k) => {\n  k.component('lamp', 'a lamp', ['on', 'n'].map((name) => ({ name, type: 'int', def: 0 })));\n  k.system((w) => { for (const id of w.query('lamp')) { w.get(id, 'lamp').on = 1; w.get(id, 'lamp').of = 1; } });\n};";
  assert.deepEqual(preflight([{ file: 'm.ts', text: mapped }]).map((f) => `${f.code} ${f.msg}`), ["K128 'lamp' has no field 'of'"]);
  // A list it cannot read (a variable) is not checked.
  assert.deepEqual(preflight([{ file: 'v.ts', text: "const F = [{ name: 'on' }];\nexport default (k) => { k.component('lamp', 'x', [...F]); k.system((w) => { w.get(1, 'lamp').on = 1; }); };" }]), []);
  // A name that is also a loop variable may not be the world there: unsure, so a warning.
  const loop = "export default (k) => { k.system((w) => { for (const w of [1]) w.foo; }); };";
  assert.deepEqual(preflight([{ file: 'l.ts', text: loop }]).map((f) => f.error), [false]);
  // The examples' and the fixtures' scripts are clean.
  for (const f of [ex('patrol.ts'), join(root, 'tests', 'fixtures', 'vault.ts')]) assert.deepEqual(preflight([{ file: f, text: readFileSync(f, 'utf8') }]), [], f);
  // check says it before anything runs, with the line.
  const dir = folder();
  writeFileSync(join(dir, 'a.ts'), "export default (k) => { k.system((w) => { if (w.tick > 600) w.emitt('won'); }); };\n");
  writeFileSync(join(dir, 's.kiln'), 'world hz=60\nuse ./a.ts\nentity a\n  pos 1 1\n');
  const r = await command('check', { file: join(dir, 's.kiln') });
  assert.equal(r.code, 2);
  assert.match(r.text, /^E K126 a\.ts:1 'w\.emitt' is not part of the world \(hint: did you mean 'w\.emit'\?/m);
});

test('session: solve asked again on unchanged files with a larger budget is told it gave up there before', () => {
  const s = new Session(), dir = folder(), scene = join(dir, 'a.kiln');
  writeFileSync(scene, 'world hz=60\n');
  const gaveUp = { text: 'fail no input reaches the goals by tick 240; best run met 0/1\nfail tick=55 states=788\n', code: 1 };
  assert.doesNotMatch(s.answer(1, null, gaveUp, { cmd: 'solve', file: scene }).text, /^note:/m);
  const again = s.answer(2, null, gaveUp, { cmd: 'solve', file: scene, budget: 200 }).text;
  assert.match(again, /^note: solve gave up on these same files in call #1 too \(budget 60 s, step default, 788 states\); nothing in the game changed between the two\.$/m);
  writeFileSync(scene, 'world hz=30\n');
  assert.doesNotMatch(s.answer(3, null, gaveUp, { cmd: 'solve', file: scene, budget: 200 }).text, /^note:/m, 'after a change it is a new try');
});
