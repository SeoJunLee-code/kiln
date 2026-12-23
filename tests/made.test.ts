// What sent an agent round in circles while it made a game (versus3, run 51274883369: proof/versus3-2026-12-23/CAUSES.ko.md), each
// as the answer that ends it: one play that comes back to a scene, a key nobody pressed, the game's own screen checks in
// `done`, what they print, a saved choice after the program is opened again, and Node's own word about a package.json.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { recipeText } from '../src/guide.ts';
import { proveCommand } from '../src/prove.ts';

const folder = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-made-'));
  for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body);
  return dir;
};
const button = (event: string, load: string, key = 'enter'): string => `entity go\n  pin center\n  box 4 1\n  label Go\n  button ${event} load:${load}${key && ` key=${key}`}\n`;
const GAME = {
  'kiln.json': '{"start":"title.kiln"}',
  'title.kiln': `world hz=60\n${button('start', 'game.kiln')}expect event start by 30\n`,
  'title.input': '10 enter down\n12 enter up\n',
  'game.kiln': 'world hz=60\nentity ball\n  pos 0 0\n  box 1 1\n  vel 6 0\n  tally hop\nentity wall\n  pos 5 0\n  box 1 1\n  trigger ball hit load:over.kiln\nexpect at 1 ball.pos.x < 1\nexpect at 30 ball.pos.x > 2\nexpect event hit by 60\n',
  'over.kiln': `world hz=60\n${button('again', 'game.kiln')}expect event again by 30\n`,
  'over.input': '10 enter down\n12 enter up\n',
};

test('one input that comes back to a scene judges there what it plays to, not what the first visit was for', async () => {
  const whole = '10 enter down\n12 enter up\nscene game.kiln\n5 a down\n6 a up\nscene over.kiln\n10 enter down\n12 enter up\nscene game.kiln\n2 a down\n3 a up\n';
  const dir = folder({ ...GAME, 'whole.input': whole });
  const play = (d: string): Promise<{ text: string; code: number }> => command('test', { file: join(d, 'title.kiln'), inputFile: join(d, 'whole.input'), follow: true });
  const r = await play(dir);
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^note: game\.kiln is played again, to tick 4: 2 of its expects ask for what comes later and are judged on the first visit only$/m);
  assert.match(r.text, /path=title\.kiln>game\.kiln>over\.kiln>game\.kiln/);
  // What the second visit does play to is judged: a game that does not begin anew is still seen.
  const stale = await play(folder({ ...GAME, 'whole.input': whole, 'game.kiln': GAME['game.kiln'].replace('  tally hop\n', '  tally hit\n  keep tally\n').replace('expect at 1 ball.pos.x < 1', 'expect at 1 ball.tally.n == 0'), 'over.kiln': `${GAME['over.kiln']}`.replace('expect', 'entity ball\n  tally hit\n  keep tally\nexpect') }));
  assert.equal(stale.code, 1, stale.text);
  assert.match(stale.text, /FAIL .*at 1 ball\.tally\.n == 0/);
});

test('an event of a button that nobody pressed comes with the input that presses it', async () => {
  const dir = folder({ 'a.kiln': GAME['title.kiln'], 'b.kiln': `world hz=60\n${button('start', 'a.kiln', '')}expect event start by 30\n` });
  const a = await command('test', { file: join(dir, 'a.kiln') });
  assert.match(a.text, /^next: nothing was pressed: write .*a\.input with the lines "10 enter down" and "12 enter up"$/m);
  writeFileSync(join(dir, 'a.input'), '10 enter down\n12 enter up\n');
  assert.equal((await command('test', { file: join(dir, 'a.kiln'), inputFile: join(dir, 'a.input') })).code, 0);
  assert.match((await command('test', { file: join(dir, 'b.kiln') })).text, /with the line "10 go tap"$/m);
  writeFileSync(join(dir, 'b.input'), '10 go tap\n');
  assert.equal((await command('test', { file: join(dir, 'b.kiln'), inputFile: join(dir, 'b.input') })).code, 0);
});

const CHECKS = `export default (c) => {
  c.row(1, (p) => p.screen().has('Go') ? p.pass() : p.fail());
  c.row(2, (p) => { p.tap('Enter').wait(0.2); console.log('boxes', p.screen().shapes().length); return p.screen().shapes().length === 2 ? p.pass('the game') : p.fail('still the title'); });
};
`;
test('done plays the checks.ts beside the scenes, and stops for a row that does not hold', async () => {
  const good = await command('done', { file: folder({ ...GAME, 'checks.ts': CHECKS }) });
  assert.equal(good.code, 0, good.text);
  assert.match(good.text, /^ok {3}checks\.ts: 2 of 2 rows hold on the screen$/m);
  const bad = await command('done', { file: folder({ ...GAME, 'checks.ts': CHECKS.replace("has('Go')", "has('Stop')") }) });
  assert.equal(bad.code, 1);
  assert.match(bad.text, /^FAIL checks\.ts: 1 of 2 rows hold[^]*^ {2}fail +1 [^]*open=checks\.ts$/m);
});

test('prove says what the checks print, and its last line fails when a row does', async () => {
  const dir = folder({ ...GAME, 'checks.ts': CHECKS.replace("has('Go')", "has('Stop')") }), r = await proveCommand([dir, join(dir, 'checks.ts')]);
  assert.match(r.text, /^log: boxes 2$/m);
  assert.match(r.text, /^fail prove rows=2 pass=1 fail=1 /m);
  assert.equal(r.code, 1);
});

test('prove: what the game saved is there when the program is opened again', async () => {
  const dir = folder({ 'a.kiln': 'world hz=60\nentity n\n  pin center\n  label Best_%\n  tally up\n  save tally on=up\nentity go\n  pin bottom\n  box 2 1\n  button up key=enter\n' });
  writeFileSync(join(dir, 'checks.ts'), "export default (c) => { c.row(1, (p) => { p.tap('Enter').wait(0.2); p.restart(); p.wait(0.1); return p.screen().has('Best 1') ? p.pass() : p.fail(p.screen().read()); }); };\n");
  const r = await proveCommand([dir, join(dir, 'checks.ts')]);
  assert.equal(r.code, 0, r.text);
});

test('a script below a package.json that names no type is run without a word of it', () => {
  const dir = folder({ 'package.json': '{"private":true}' }), game = join(dir, 'game');
  mkdirSync(game);
  writeFileSync(join(game, 'a.kiln'), 'world hz=60\nuse ./a.ts\nentity b\n  pos 0 0\n  box 1 1\nexpect at 1 b.pos.x == 0\n');
  writeFileSync(join(game, 'a.ts'), 'export default (k: { system(f: () => void): void }) => { k.system(() => {}); };\n');
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../src/cli.ts', import.meta.url)), 'test', 'game/a.kiln'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.doesNotMatch(r.stderr, /Module type|Reparsing/);
});

test('a recipe with rigid bodies is given on the physics that comes with Kiln, and holds its checks there', async () => {
  const { readFileSync } = await import('node:fs');
  for (const name of ['tumble3d', 'roll3d', 'quarry3d']) {
    const text = recipeText(name)!;
    assert.doesNotMatch(text, /^world .*rapier/m);
    const at = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
    const r = await command('test', { scene: readFileSync(at(`${name}.kiln`), 'utf8').replace(/^(world .*) physics=rapier\b/m, '$1'), input: readFileSync(at(`${name}.input`), 'utf8') });
    assert.equal(r.code, 0, `${name}: ${r.text}`);
  }
});
