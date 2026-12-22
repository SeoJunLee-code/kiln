// Code put into a running game (src/try.ts): run inside one tick, as a script's system is, with
// what it gives, what it changed and how the run after it came out; no file of the game written.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';

const root = fileURLToPath(new URL('..', import.meta.url)), ex = (f: string): string => join(root, 'examples', f);
const cli = join(root, 'src', 'cli.ts');
const folder = (): string => mkdtempSync(join(tmpdir(), 'kiln-try-'));
const hashOf = (text: string): string => /^ok .*hash=(\w+)/m.exec(text)?.[1] ?? text;

const SCENE = `world hz=60 gravity=0,20
entity floor
  pos 0 5
  box 20 1
  solid
entity hero
  pos 1 4
  vel
  box 1 1
  body
  ctrl 3
entity coin
  pos 9 4
  box 1 1
  trigger hero got despawn-self
entity map
  pos 0 -4
  tiles
    ##
    #.
expect gone coin by 120
expect never hero map
`;
/** The scene with an input that walks right too short a time to reach the coin. */
function game(scene = SCENE, input = '0 right down\n60 right up\n', extra: Record<string, string> = {}): { dir: string; file: string } {
  const dir = folder(), file = join(dir, 'g.kiln');
  for (const [name, text] of Object.entries({ 'g.kiln': scene, 'g.input': input, ...extra })) writeFileSync(join(dir, name), text);
  return { dir, file };
}
const digest = (dir: string): string => readdirSync(dir).sort().map((f) => `${f} ${statSync(join(dir, f)).mtimeMs} ${createHash('sha1').update(readFileSync(join(dir, f))).digest('hex')}`).join('\n');

test('try: the value, the fields changed, and what became of the expects; no file is written; twice the same', async () => {
  const { dir, file } = game(), before = digest(dir);
  const a = { file, at: '60', code: "const p = w.get(w.ids.get('hero'), 'pos');\np.x += k.fx(5);\nreturn p" };
  const r = await command('try', a);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^try g\.kiln at tick 60, input g\.input$/m);
  assert.match(r.text, /^value \(pos 9 4\)$/m, 'a component is shown in units');
  assert.match(r.text, /^changed 1:\n  hero\.pos x 4 -> 9$/m);
  assert.match(r.text, /^expect .*g\.kiln:21 gone coin by 120: FAIL \(.*\) -> pass \(tick 61\)$/m);
  assert.match(r.text, /^ok try at=60 tick=120 hash=\w{8} changed=1 verdicts=1\n$/m);
  assert.equal((await command('try', a)).text, r.text);
  const own = spawnSync(process.execPath, [cli, 'try', file, '--at', '60', '--code', a.code], { encoding: 'utf8' });
  assert.equal(own.stdout, r.text, 'the command line says the same');
  assert.equal(digest(dir), before);
});

test('try: the same code moved into a script gives the same run', async () => {
  const code = "const v = w.get(w.ids.get('hero'), 'vel');\nv.x = k.fx(9); v.y = k.fx(-6); w.emit('hop'); w.rand();\nw.add(w.spawn('mark'), 'pos', { x: 0, y: 0, z: 0 });";
  const { file } = game();
  const tried = await command('try', { file, at: '40', code });
  const script = game(`use ./s.ts\n${SCENE}`, undefined, { 's.ts': `export default (k) => { k.system((w) => { if (w.tick === 40) {\n${code}\n} }); };\n` });
  const run = await command('run', { file: script.file, inputFile: join(script.dir, 'g.input') });
  assert.equal(hashOf(tried.text), hashOf(run.text), tried.text);
  assert.match(tried.text, /^  w\.seed 0 -> -?\d+ \(w\.rand\(\) was called\)$/m);
  assert.match(tried.text, /^  hero\.vel x 3 -> 9, y .* -> -6$/m);
  assert.match(tried.text, /^  mark new: pos 0 0$/m);
  assert.match(tried.text, /^  event hop$/m);
});

test('try: code that only reads changes nothing, and every example then ends as it does without it', async () => {
  for (const f of readdirSync(ex('')).filter((x) => x.endsWith('.kiln'))) {
    const file = ex(f), input = ex(f.replace(/\.kiln$/, '.input'));
    const plain = await command('run', { file, inputFile: existsSync(input) ? input : undefined, ticks: 90 });
    // A backend that is not installed here, or a scene that is over before.
    if (plain.code !== 0 || / load=/.test(plain.text)) continue;
    const r = await command('try', { file, at: '45', ticks: 45, code: "w.query('pos').map((id) => w.read(id, 'pos').x + (w.on('left') ? 1 : 0)).length" });
    assert.equal(r.code, 0, `${f}: ${r.text}`);
    assert.match(r.text, /^changed nothing$/m, f);
    assert.match(r.text, /, the same as without the code$/m, `${f}: ${r.text}`);
    assert.equal(hashOf(r.text), hashOf(plain.text), f);
  }
});

test('try: k.system in the code is a rule from that tick on; ticks= stops sooner, and an expect not come to is open', async () => {
  const { file } = game();
  const r = await command('try', { file, at: '30', ticks: 20, code: "k.system((w) => { w.get(w.ids.get('hero'), 'vel').x = 0; })" });
  assert.match(r.text, /^rules 1: run every tick from 30 on\nchanged nothing itself$/m);
  assert.match(r.text, /^on to tick 50: /m);
  assert.match(r.text, /^  hero\.pos x 3\.5 -> 2\.5$/m, r.text);
  assert.match(r.text, /^expects 1 pass, 1 open, as without the code$/m);
});

test('try: cells of a map, components put on and taken off, entities gone', async () => {
  const { file } = game();
  const r = await command('try', { file, at: '5', ticks: 1, code: "const m = w.get(w.ids.get('map'), 'tiles'); m.rows = m.rows.replace('.', '#');\nw.drop(w.ids.get('floor'), 'solid'); w.add(w.ids.get('floor'), 'tag', { name: 'x' }); w.despawn(w.ids.get('coin'));" });
  for (const l of ['map.tiles cell 1,1 . -> #', 'floor.solid off', 'floor.tag on: tag x', 'coin gone']) assert.ok(r.text.includes(`\n  ${l}\n`), `${l}\n${r.text}`);
});

test('try: a fault in the code is a K error with its line', async () => {
  const { file } = game(), says = async (code: string, at = '10'): Promise<string> => {
    const r = await command('try', { file, at, code });
    assert.equal(r.code, 2, r.text);
    assert.match(r.text, /\nfail errors=\d+\n$/);
    return r.text;
  };
  assert.match(await says('const a = 1;\nlet b = ;'), /^E K122 code:2 the code does not parse/);
  assert.match(await says('if (w.tick) {'), /^E K122 code:1 /);
  assert.match(await says("const a = 1;\n\nw.spawn('hero')"), /^E K124 code:3 .*duplicate entity 'hero'/);
  assert.match(await says("throw 'x'"), /^E K124 code:1 .*: x$/m);
  assert.match(await says('late = 1'), /^E K124 code:1 .*late is not defined/, 'strict, as a script is');
  assert.match(await says('const f = () => f();\nf()'), /^E K124 code:1 .*call stack/);
  assert.match(await says('w.tick\n+ Math.random()'), /^E K121 code:2 /);
  assert.match(await says("import('node:fs')"), /^E K121 code:1 /);
  assert.match(await says('let a;\nw.entities()'), /^E K126 code:2 /);
  assert.match(await says('', '1'), /^E K002 try needs code/);
  assert.match(await says("w.get(w.ids.get('heros'), 'pos').x"), /^W K008 code: nothing is called 'heros' .*hero.*\nE K124 code:1 /);
});

test('try: code that does not end is stopped, with the line of its loop', async () => {
  const { file } = game(), line = async (code: string): Promise<string> => /^E K138 (code:\d+) /.exec((await command('try', { file, at: '10', code })).text)?.[1] ?? 'none';
  assert.equal(await line('let n = 0;\nwhile (true) n++;'), 'code:2');
  assert.equal(await line('for (const x of [1, 2]) w.rand();\nlet n = 0;\nwhile (n >= 0) {\n  n = (n + 1) % 5;\n}'), 'code:3');
  assert.equal(await line('for (let i = 0; ; i++) {\n  for (let j = 0; j < 3; j++) w.rand();\n}'), 'code:1');
  assert.equal(await line('k.system((w) => {\n  while (w.tick > 20);\n})'), 'code:2', 'a rule, some ticks later');
});

test('try: the game failing after the code, a run that ends before it, a game that keeps state of its own', async () => {
  const script = "let n = 0;\nexport default (k) => { k.system((w) => {\n  const p = w.get(w.ids.get('hero'), 'pos');\n  if (p.x < -9999) n++;\n}); };\n";
  const broken = game(`use ./s.ts\n${SCENE}`, undefined, { 's.ts': script });
  const r = await command('try', { file: broken.file, at: '10', code: "w.despawn(w.ids.get('hero'))" });
  assert.equal(r.code, 2);
  assert.match(r.text, /^  hero gone$/m);
  assert.match(r.text, /^E K124 s\.ts:4 script failed while running/m);
  const kept = game(`use ./s.ts\n${SCENE}`, undefined, { 's.ts': "let n = 0;\nexport default (k) => { k.system((w) => { w.get(w.ids.get('coin'), 'pos').y = k.fx(4) + n++; }); };\n" });
  assert.match((await command('try', { file: kept.file, at: '10', code: 'w.tick' })).text, /^W K139 /m);
  const over = game(SCENE.replace('got despawn-self', 'got load:b.kiln').replace('pos 9 4', 'pos 3 4'), undefined, { 'b.kiln': SCENE });
  assert.match((await command('try', { file: over.file, at: '100', code: 'w.tick' })).text, /^E K153 try: the run ends at tick \d+ \(load b\.kiln\)/);
});

test('try over MCP: the same answer, and the server lives on after code that throws, hangs or fills its memory', async (t) => {
  const { dir, file } = game(), before = digest(dir), child = spawn(process.execPath, [cli, 'mcp'], { stdio: ['pipe', 'pipe', 'ignore'] });
  t.after(() => child.kill());
  let buf = '', id = 0;
  const waits = new Map<number, (r: { text: string; bad: boolean }) => void>();
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); waits.get(m.id)!({ text: m.result.content[0].text, bad: m.result.isError }); }
  });
  const ask = (args: Record<string, unknown>): Promise<{ text: string; bad: boolean }> => new Promise((ok) => {
    waits.set(++id, ok);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'kiln', arguments: { cmd: 'try', file, ...args } } })}\n`);
  });
  const code = "w.get(w.ids.get('hero'), 'pos').x = k.fx(8.5)";
  const one = await ask({ at: '60', code }), here = await command('try', { file, at: '60', code });
  assert.equal(one.text, here.text.replaceAll(join(dir, 'g.kiln'), 'g.kiln'));
  assert.equal(one.bad, false);
  const thrown = await ask({ at: '60', code: 'null.x' }), hung = await ask({ at: '60', code: 'for (;;);' }), full = await ask({ at: '60', code: 'while (true) w.emit(`x${w.events.length}`)' });
  assert.match(thrown.text, /^E K124 code:1 /);
  assert.match(hung.text, /^E K138 code:1 /);
  assert.match(full.text, /^E K\d+ /);
  for (const r of [thrown, hung, full]) assert.equal(r.bad, true);
  assert.match((await ask({ at: 60, code: 'w.tick' })).text, /^value 60$/m, 'and at= may be a number');
  assert.equal(digest(dir), before);
});
