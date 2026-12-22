// fuzz (src/fuzz.ts): one scene played with random keys from a seed, headless. It says what a
// random player finds that the game's own tests do not: a script that throws, an entity that
// leaves the level, a never line broken, a game that is not the same twice from one input.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { inputFor, keysOf } from '../src/fuzz.ts';

const game = (files: Record<string, string>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-fuzz-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return join(dir, 'g.kiln');
};
const ROOM = `world hz=60 gravity=0,0
entity hero
  pos 5 5
  box 1 1
  vel
  ctrl 4
entity top
  pos 0 0
  box 12 1
  solid
entity bottom
  pos 0 11
  box 12 1
  solid
entity left
  pos 0 0
  box 1 12
  solid
entity right
  pos 11 0
  box 1 12
  solid
expect at 120 hero.pos.x > 0
`;

test('fuzz: the same seed gives the same inputs; another seed others; only the keys the scene reads', () => {
  const keys = keysOf(ROOM, 'g.kiln');
  assert.deepEqual(keys.moves, [[], ['right'], ['left'], ['down'], ['up']]);
  assert.equal(inputFor(1, 3, keys, 0, 300), inputFor(1, 3, keys, 0, 300));
  assert.notEqual(inputFor(1, 3, keys, 0, 300), inputFor(2, 3, keys, 0, 300));
  assert.notEqual(inputFor(1, 3, keys, 0, 300), inputFor(1, 4, keys, 0, 300));
  // A platformer jumps with up; a 3D walker with a; a key a button has, and a name a script uses, are pressed too.
  const jumper = keysOf('entity p\n  pos 0 0\n  box 1 1\n  vel\n  body\n  ctrl 4 10\n', 'g.kiln');
  assert.ok(jumper.moves.some((m) => m.join() === 'up,right') && !jumper.moves.flat().includes('a'));
  const walker = keysOf('entity p\n  pos 0 0 0\n  box 1 1 1\n  vel\n  body\n  ctrl 4 10 plane=xz\n', 'g.kiln');
  assert.ok(walker.moves.some((m) => m.join() === 'right,a'));
  const menu = keysOf('entity go\n  pos 0 0\n  box 2 1\n  button start key=enter\n', 'g.kiln', "w.on('b')");
  assert.deepEqual([menu.taps, menu.moves.map((m) => m.join())], [['go'], ['', 'b', 'enter']]);
  // Every line is an input line the engine reads, inside the run.
  for (const l of inputFor(7, 1, menu, 0, 600).trim().split('\n')) assert.match(l, /^\d+ (go tap|(enter|b) (down|up))$/);
  // Player 2's keys carry 2:.
  const two = keysOf('world players=2\nentity p\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 4\n', 'g.kiln');
  assert.match(inputFor(1, 1, two, 0, 600), /^\d+ 2:(left|right|up|down) down$/m);
});

test('fuzz: a closed room with no script is clean', async () => {
  const r = await command('fuzz', { file: game({ 'g.kiln': ROOM }), runs: 30 });
  assert.equal(r.code, 0, r.text);
  assert.deepEqual(r.text.trimEnd().split('\n').map((l) => l.replace(/slowest=\d+ms/, 'slowest=Nms')), [
    'fuzz 30 runs of 120 ticks, seed 1, keys right left down up',
    'ok runs=30 errors=0 warnings=0 slowest=Nms',
  ]);
});

test('fuzz: a script that throws on a path the tests never took is found, with the input that takes it', async () => {
  const file = game({
    'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', 'world hz=60 gravity=0,0\nuse ./rule.ts\n'),
    // Fine until the hero goes far right, which the scene's own expect never needs.
    'rule.ts': "export default (k) => {\n  k.system((w) => {\n    const p = w.get(w.ids.get('hero'), 'pos');\n    if (p.x > 8 * k.ONE) w.get(w.ids.get('nobody'), 'pos').x = 1;\n  });\n};\n",
  });
  assert.equal((await command('test', { file })).code, 0);
  const r = await command('fuzz', { file, runs: 40 });
  assert.equal(r.code, 1, r.text);
  const m = /^E K124 rule\.ts:4 script failed while running: .* -- runs? ([\d,.]+) \(\d+ of 40\); input of run (\d+):$/m.exec(r.text);
  assert.ok(m, r.text);
  assert.match(r.text, /^ {2}\d+ right down$/m);
  assert.match(r.text, /^fail runs=40 errors=1 warnings=0 slowest=\d+ms$/m);
  // case=N plays that run's input again, as test does, and the error is there again.
  const again = await command('fuzz', { file, runs: 40, case: +m[2] });
  assert.match(again.text, new RegExp(`^input of run ${m[2]}:\\n {2}\\d+ `));
  assert.match(again.text, /^E K124 rule\.ts:4 script failed while running/m);
});

test('fuzz: a game that is not the same twice from one input is an error: a script keeps state in a variable', async () => {
  const file = game({
    'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', 'world hz=60 gravity=0,0\nuse ./count.ts\n'),
    'count.ts': "let n = 0;\nexport default (k) => {\n  k.system((w) => {\n    n++;\n    if (n === 10) w.get(w.ids.get('hero'), 'pos').y += k.ONE;\n  });\n};\n",
  });
  const r = await command('fuzz', { file, runs: 5 });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /^E K162 run 1 played again gave another game \(hash \w+, then \w+\) \(hint: a script keeps state in a variable; keep it in components\) -- run 1 \(1 of 5\)$/m);
});

test('fuzz: an entity that leaves the level and a never line some input breaks are warnings, with the run that shows each', async () => {
  // A ledge with a pit under its middle: a fall from the middle is caught, but walking off
  // either end falls past the pit, for ever. (The example platformer had the same hole.)
  const file = game({ 'g.kiln': `world hz=60 gravity=0,30
entity hero
  pos 1 4
  box 1 1
  vel
  body
  ctrl 4 10
entity ledge
  pos 0 5
  box 3 1
  solid
entity ledge2
  pos 6 5
  box 3 1
  solid
entity pit
  pos 3 9
  box 3 1
  trigger hero fell
expect never hero pit
expect at 300 hero.body.grounded == 1
` });
  const r = await command('fuzz', { file, runs: 30 });
  assert.equal(r.code, 0, r.text);
  assert.match(r.text, /^W K160 hero left the level at tick \d+ \(pos -?[\d.]+,[\d.]+\) \(hint: .*\) -- runs? [\d,.]+ \(\d+ of 30\), fuzz case=\d+ replays it$/m);
  assert.match(r.text, /^W K161 .*g\.kiln:20 never hero pit broken \(first: tick \d+\) -- runs? [\d,.]+ \(\d+ of 30\), fuzz case=\d+ replays it$/m);
  assert.match(r.text, /^ok runs=30 errors=0 warnings=2 /m);
});

test('fuzz: what it cannot fuzz, and bad numbers, are said', async () => {
  const still = game({ 'g.kiln': 'entity a\n  pos 0 0\n  box 1 1\n' });
  assert.deepEqual(await command('fuzz', { file: still }), { text: 'fail nothing to fuzz: no ctrl, drive, button or script reads a key\n', code: 1 });
  assert.match((await command('fuzz', { file: still, runs: 0 })).text, /^E K002 runs must be a positive integer/);
  assert.match((await command('fuzz', { file: still, seed: -1 })).text, /^E K002 seed must be a non-negative integer/);
});

test('fuzz: a run cut short by the time budget says so', async () => {
  const r = await command('fuzz', { file: game({ 'g.kiln': ROOM }), runs: 100000, ticks: 600, budget: 1 });
  assert.match(r.text, /^ok runs=\d+\/100000 \(budget\) errors=0 warnings=0 /m);
});

test('fuzz --threads: the runs shared out over threads give the same text as one after another', { timeout: 60000 }, async () => {
  const withScript = (name: string, script: string): string => game({ 'g.kiln': ROOM.replace('world hz=60 gravity=0,0\n', `world hz=60 gravity=0,0\nuse ./${name}\n`), [name]: script });
  const files = [
    // a script that throws on a path the tests never took: the runs it is found in, and the first one's input
    withScript('rule.ts', "export default (k) => {\n  k.system((w) => {\n    const p = w.get(w.ids.get('hero'), 'pos');\n    if (p.x > 8 * k.ONE) w.get(w.ids.get('nobody'), 'pos').x = 1;\n  });\n};\n"),
    // a script that keeps state in a variable: run 1 played again by the thread that played it
    withScript('count.ts', "let n = 0;\nexport default (k) => {\n  k.system((w) => {\n    n++;\n    if (n === 10) w.get(w.ids.get('hero'), 'pos').y += k.ONE;\n  });\n};\n"),
    // a hero that walks off a ledge and falls for ever
    game({ 'g.kiln': 'world hz=60 gravity=0,30\nentity hero\n  pos 1 4\n  box 1 1\n  vel\n  body\n  ctrl 4 10\nentity ledge\n  pos 0 5\n  box 3 1\n  solid\nexpect at 300 hero.body.grounded == 1\n' }),
  ];
  const cut = (t: string): string => t.replace(/ slowest=\d+ms$/m, '');
  for (const file of files) {
    const one = await command('fuzz', { file, runs: 23, threads: 1 });
    assert.notEqual(one.code, 2, one.text);
    assert.match(one.text, /(E K12[45]|E K162|W K160)/, one.text);
    for (const threads of [2, 3]) assert.equal(cut((await command('fuzz', { file, runs: 23, threads })).text), cut(one.text), `${file}, ${threads} threads`);
  }
  // A budget that runs out: the runs counted are those from 1 with no gap.
  const r = await command('fuzz', { file: game({ 'g.kiln': ROOM }), runs: 100000, ticks: 600, budget: 1, threads: 3 });
  assert.match(r.text, /^ok runs=\d+\/100000 \(budget\) errors=0 warnings=0 /m);
});

test('fuzz: a script that reads where the mouse is gets it, on the things that are on the screen; many buttons are pressed often', async () => {
  const script = `export default (k) => {
  k.system((w) => {
    if (w.tick === 1) { const id = w.spawn('gem'); w.add(id, 'pos', { x: k.fx(4), y: k.fx(3), z: 0 }); w.add(id, 'box', { w: k.ONE, h: k.ONE, d: k.ONE }); w.add(id, 'sprite', { color: 'red' }); }
    const at = w.pointer;
    if (w.on('mouse') && at && at.x >= k.fx(4) && at.x < k.fx(5) && at.y >= k.fx(3) && at.y < k.fx(4)) w.get(w.ids.get('nobody'), 'pos').x = 0;
  });
};
`, scene = 'use ./g.ts\nworld hz=60\nentity cam\n  pos 8 5\n  box 0 0\n  camera 16 10\nentity far\n  pos 40 40\n  box 1 1\n  sprite color=blue\n';
  const r = await command('fuzz', { file: game({ 'g.kiln': scene, 'g.ts': script }), runs: 5 });
  assert.equal(r.code, 1, r.text);
  assert.match(r.text, /keys mouse$/m);
  assert.match(r.text, /^ {2}\d+ pointer 4(\.\d+)? 3(\.\d+)?\n {2}\d+ mouse down$/m);
  assert.doesNotMatch(r.text, / pointer 40/);

  const cards = Array.from({ length: 12 }, (_, i) => `entity c${i}\n  pos ${i} 0\n  box 1 1\n  button open\n`).join(''), hero = 'entity p\n  pos 0 5\n  box 1 1\n  vel\n  ctrl 4\n';
  const { pressesOf } = await import('../src/fuzz.ts'), lines = inputFor(1, 1, pressesOf(hero + cards, { file: 'g.kiln' }), 0, 2000).split('\n'), taps = lines.filter((l) => l.endsWith(' tap')).length;
  assert.ok(taps > 40, `${taps} taps in 2000 ticks`);
  assert.equal(pressesOf(hero, { file: 'g.kiln' }).spots, undefined);
});
