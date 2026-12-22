// A pause the game makes itself (the part `pause`, Godot's tree.paused): the action pause pauses (or, paused, goes on)
// and resume goes on. Paused, the tick counts on but nothing moves and no trigger, timer or script runs; buttons, `when`s
// and tallies still answer, and a `menu` entity is drawn and its button heard only then. The paused state is game state:
// written by serialize (`state paused=1`), so it is saved, hashed and replayed. A game without it carries none of it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import '../src/rules.ts';
import { restore, save } from '../src/net.ts';
import { run } from '../src/run.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import { pack, unpack } from '../src/solvethreads.ts';
import type { World } from '../src/world.ts';

const FX = 65536;
const SCENE = `world hz=10 gravity=0,10
entity floor
  pos 0 5
  box 30 1
  solid
entity hero
  pos 0 0
  box 1 1
  vel 1 0
  body
entity clock
  timer 100 tock
entity coin
  pos 3 4
  box 1 1
  trigger hero got despawn-self
entity count
  tally press
entity esc
  pin top-left
  box 1 1
  button paused pause key=escape
entity resume
  pin center
  box 2 1
  label Resume
  button resumed resume key=enter
  menu
entity ping
  pin center 0 2
  box 2 1
  button press key=c
  menu
entity outside
  pin bottom
  box 1 1
  button press key=c
`;
// A script's system (Godot: a node's _process): how many ticks it ran.
let ran = 0;
const mods = { pre: [(): void => { ran++; }], post: [] };
const INPUT = '5 escape down\n6 escape up\n8 c down\n9 c up\n12 enter down\n13 enter up\n15 c down\n16 c up\n';

const load = async (): Promise<World> => { ran = 0; return run(SCENE, { ticks: 0, mods }).world; };
const look = (w: World): Record<string, number> => ({
  tick: w.tick, paused: w.paused, x: Math.round(w.get(w.ids.get('hero')!, 'pos')!.x / FX * 1000) / 1000,
  left: w.get(w.ids.get('clock')!, 'timer')!.left, n: w.get(w.ids.get('count')!, 'tally')!.n, runs: ran,
});

test('pause: escape pauses; nothing moves, no timer or script runs; menu buttons answer; resume goes on', async () => {
  const w = await load(), keys = parseInput(INPUT), seen: Record<string, number>[] = [];
  for (let t = 0; t < 20; t++) { step(w, keys); seen.push(look(w)); }
  // The step from tick 5 pauses at its buttons: its move and script ran before, its timer not. From tick 6 to the
  // step from 12, nothing moves and the timer and the script stand; that step resumes at its buttons, and its timer runs.
  assert.deepEqual(seen[4], { tick: 5, paused: 0, x: 0.5, left: 995, n: 0, runs: 5 });
  assert.deepEqual(seen[5], { tick: 6, paused: 1, x: 0.6, left: 995, n: 0, runs: 6 });
  assert.deepEqual(seen[11], { tick: 12, paused: 1, x: 0.6, left: 995, n: 2, runs: 6 });
  // c while paused: the menu's button and the one outside it both answer (2); after resume only the one outside (3).
  assert.deepEqual(seen[12], { tick: 13, paused: 0, x: 0.6, left: 994, n: 2, runs: 6 });
  assert.deepEqual(seen[19], { tick: 20, paused: 0, x: 1.3, left: 987, n: 3, runs: 13 });
  assert.equal(w.events.filter((e) => e.name === 'paused').length, 1);
  assert.equal(w.events.filter((e) => e.name === 'resumed').length, 1);
});

test('pause: a menu button is not heard while the game runs, and the key that pauses does not also press it', async () => {
  // enter before any pause: the menu's resume is not heard. escape on both a pause button and a menu button: pauses.
  const w = await load();
  w.get(w.ids.get('resume')!, 'button')!.key = 'escape';
  const keys = parseInput('2 enter down\n3 enter up\n4 escape down\n5 escape up\n8 escape down\n9 escape up\n');
  for (let t = 0; t < 6; t++) step(w, keys);
  assert.deepEqual(w.events.map((e) => e.name), ['paused']);
  assert.equal(w.paused, 1);
  // Paused, escape presses both: pause goes back (toggle), resume keeps it so.
  for (let t = 6; t < 10; t++) step(w, keys);
  assert.equal(w.paused, 0);
});

test('pause: saved while paused and loaded, it is still paused and goes on to the same hash; replays alike; pinned', async () => {
  const keys = parseInput(INPUT);
  const whole = await load();
  for (let t = 0; t < 20; t++) step(whole, keys);
  const w = await load();
  for (let t = 0; t < 10; t++) step(w, keys);
  const text = serialize(w);
  assert.match(text, /^state.* paused=1$/m);
  const back = parseScene(text).world;
  assert.equal(back.paused, 1);
  back.pre = mods.pre;
  assert.equal(hash(back), hash(w));
  for (let t = 10; t < 20; t++) step(back, keys);
  assert.equal(hash(back), hash(whole));
  // Paused and not: two states, two hashes.
  assert.notEqual(hash(parseScene(text.replace(/ paused=1/, '')).world), hash(w));
  // Replaying the input from the start reaches the same hash, pinned for every OS.
  const again = run(SCENE, { input: INPUT, ticks: 20, mods });
  assert.equal(again.world.tick, 20);
  assert.equal(again.hash, hash(whole));
  assert.equal(hash(whole), 'e98db07f');
});

// A game went on (or stood still) after it was put back to a tick on the other side of a pause: online play's rollback,
// kiln playtest's looks ahead and solve's copies all left the pause out (2026-12-22).
test('pause: a save, a copy and a copy for another thread hold it, so a game put back goes on as it did', async () => {
  const keys = parseInput(INPUT), ends = async (from: number, on: (w: World) => World): Promise<void> => {
    const whole = await load(), w = await load();
    for (let t = 0; t < 20; t++) step(whole, keys);
    for (let t = 0; t < from; t++) step(w, keys);
    const back = on(w);
    for (let t = from; t < 20; t++) step(back, keys);
    assert.equal(hash(back), hash(whole), `from ${from}`);
  };
  const ahead = (n: number) => (w: World): World => { const s = save(w); for (let t = 0; t < n; t++) step(w, keys); restore(w, s); return w; };
  // Over the tick it pauses at (5), and over the one it goes on at (12).
  await ends(3, ahead(6));
  await ends(9, ahead(6));
  await ends(9, cloneWorld);
  await ends(9, (w) => unpack(pack(w)!, w));
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pause-')), file = join(dir, 'a.kiln');
  writeFileSync(file, SCENE); writeFileSync(join(dir, 'a.input'), INPUT);
  const r = await command('synctest', { file, ticks: 20 });
  assert.match(r.text, /^ok synctest ticks=20 /m);
});

test('pause: an action of a trigger, a timer or a when pauses too, and only actions it knows are accepted', async () => {
  const w = parseScene('world hz=10\nentity a\n  pos 0 0\n  box 1 1\n  vel 1 0\nentity b\n  pos 2 0\n  box 1 1\n  trigger a hit pause\n').world;
  const xs: number[] = [];
  for (let t = 0; t < 40; t++) { step(w, new Map()); xs.push(w.get(w.ids.get('a')!, 'pos')!.x); }
  assert.equal(w.paused, 1);
  assert.deepEqual(w.events.map((e) => `${e.tick} ${e.name}`), ['11 hit']);
  // It stands from the tick the trigger paused it.
  assert.ok(xs[10] > xs[9] && xs[39] === xs[11], `${xs.slice(8, 13)} ${xs[39]}`);
  const bad = await command('check', { scene: 'world hz=10\nentity a\n  box 1 1\n  button go pausee\n' });
  assert.match(bad.text, /^E K104 .*unknown button action 'pausee'/m);
});

test('pause: check warns of a menu that nothing in the scene pauses (K370)', async () => {
  const lone = (await command('check', { scene: 'world hz=10\nentity r\n  pin center\n  box 2 1\n  button go resume\n  menu\n' })).text;
  assert.match(lone, /^W K370 .*'r' is a pause menu, but nothing in the scene pauses/m);
  const ok = (await command('check', { scene: 'world hz=10\nentity e\n  pin top\n  box 1 1\n  button p despawn-self+pause key=escape\nentity r\n  pin center\n  box 2 1\n  button go resume\n  menu\n' })).text;
  assert.doesNotMatch(ok, /K370/);
});

test('pause: a game without it carries none of its code; with it, about 400 bytes more', () => {
  const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
  const game = (extra: string): { out: string; parts: string[]; bytes: number } => {
    const d = mkdtempSync(join(tmpdir(), 'kiln-pause-game-'));
    for (const f of ['maze.kiln', 'platformer.kiln', 'hero.svg']) copyFileSync(root(`examples/${f}`), join(d, f));
    writeFileSync(join(d, 'menu.kiln'), extra);
    const out = mkdtempSync(join(tmpdir(), 'kiln-pause-out-')), b = build(join(d, 'maze.kiln'), out);
    return { out, parts: b.parts, bytes: b.engineBytes };
  };
  // Against a game with the same buttons doing nothing: what pause adds, not what buttons bring.
  const plain = game('entity e\n  box 1 1\n  button p none key=escape\n'), menu = game('entity e\n  box 1 1\n  button p pause key=escape\nentity r\n  box 1 1\n  button q resume\n  menu\n');
  const files = ['src/sim.js', 'src/world.js', 'src/scene.js', 'web/player.js'];
  const text = (o: string): string => files.map((f) => readFileSync(join(o, `engine/${f}`), 'utf8')).join('\n');
  assert.deepEqual([plain.parts.includes('pause'), menu.parts.includes('pause')], [false, true]);
  assert.doesNotMatch(text(plain.out), /\.paused\b|'menu'|'resume'/);
  assert.match(text(menu.out), /'menu'/);
  assert.doesNotMatch(text(menu.out), /\/\*\/?pause\*\//);
  // Measured 382 bytes (2D Lite) on 2026-12-17.
  assert.ok(menu.bytes - plain.bytes < 400, `the part pause is ${menu.bytes - plain.bytes} bytes`);
  for (const f of files) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(menu.out, `engine/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
});
