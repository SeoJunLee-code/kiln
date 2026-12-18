// One-way platforms (the part `oneway`, Godot's one_way_collision): a solid box with `oneway`, or the tiles of a map
// whose characters `oneway chars=` names, blocks only what comes down onto its top along gravity. A body that jumps up
// from below goes through and lands on it; one that walks along inside it is not caught; a ctrl body standing on it
// drops through with down and up held. One that moves lifts what stands on it and pushes nothing aside. The step's
// side is marked in src/sim.ts, a game without it carries none of it, and the hashes pinned here are what every OS reaches.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const FX = 65536;
const scene = (hero: string, more = ''): string => `world hz=60 gravity=0,20
entity floor
  pos 0 10
  box 20 1
  solid
entity ledge
  pos 0 6
  box 6 0.5
  solid
  oneway
entity hero
  pos ${hero}
  box 1 1
  vel
  body
  ctrl 4 14
${more}`;
const run = (text: string, input: string, ticks: number, each?: (w: World) => void): World => {
  const w = parseScene(text).world, keys = parseInput(input);
  for (let t = 0; t < ticks; t++) { step(w, keys); each?.(w); }
  return w;
};
const hero = (w: World): { x: number; y: number; grounded: number; ride: string } => {
  const id = w.ids.get('hero')!, p = w.get(id, 'pos')!, b = w.get(id, 'body')!;
  return { x: p.x / FX, y: p.y / FX, grounded: b.grounded, ride: b.ride };
};

test('oneway: a body falling onto it lands and stands on it', () => {
  assert.deepEqual(hero(run(scene('2 2'), '', 120)), { x: 2, y: 5, grounded: 1, ride: 'ledge' });
  // The same ledge without oneway is solid from every side: the same landing.
  assert.deepEqual(hero(run(scene('2 2').replace('  oneway\n', ''), '', 120)), { x: 2, y: 5, grounded: 1, ride: 'ledge' });
});

test('oneway: a body jumping up from below goes through and lands on top; a solid one stops it', () => {
  let top = 99;
  const w = run(scene('2 9'), '1 up down\n10 up up', 120, (v) => { top = Math.min(top, hero(v).y); });
  assert.ok(top < 5, `the jump went up through the ledge (highest ${top})`);
  assert.deepEqual(hero(w), { x: 2, y: 5, grounded: 1, ride: 'ledge' });
  // Without oneway the head hits the ledge's underside and the body falls back to the floor.
  top = 99;
  const solid = run(scene('2 9').replace('  oneway\n', ''), '1 up down\n10 up up', 120, (v) => { top = Math.min(top, hero(v).y); });
  assert.equal(top, 6.5);
  assert.deepEqual(hero(solid), { x: 2, y: 9, grounded: 1, ride: 'floor' });
});

test('oneway: moving sideways inside it does not snag, and a jump short of its top falls back through', () => {
  // Up into the ledge and right along inside it: the speed along x is the keys' all the way.
  const xs: number[] = [];
  run(scene('1 9'), '1 up down\n3 up up\n3 right down', 30, (w) => xs.push(hero(w).x));
  for (let i = 4; i < xs.length; i++) assert.ok(Math.abs(xs[i] - xs[i - 1] - 4 / 60) < 1e-3, `tick ${i + 1}: ${xs[i - 1]} -> ${xs[i]}`);
  // A short hop that ends inside the ledge (its feet never above the top) goes back down through it.
  const short = run(scene('2 9').replace('ctrl 4 14', 'ctrl 4 12'), '1 up down\n10 up up', 150);
  assert.deepEqual(hero(short), { x: 2, y: 9, grounded: 1, ride: 'floor' });
});

test('oneway: down and up on it drop through to the floor; up alone jumps; on the floor down and up jump', () => {
  const dropped = run(scene('2 2'), '100 down down\n101 up down\n103 up up\n103 down up', 220);
  assert.deepEqual(hero(dropped), { x: 2, y: 9, grounded: 1, ride: 'floor' });
  let top = 99;
  run(scene('2 2'), '100 up down\n103 up up', 220, (w) => { if (w.tick > 100) top = Math.min(top, hero(w).y); });
  assert.ok(top < 4, `up alone jumps off the ledge (highest ${top})`);
  // On a solid floor (not one-way) down and up still jump.
  top = 99;
  run(scene('8 2'), '100 down down\n101 up down\n103 up up', 220, (w) => { if (w.tick > 100) top = Math.min(top, hero(w).y); });
  assert.ok(top < 8, `on the floor down and up jump (highest ${top})`);
});

test('oneway: tiles whose characters it names are one-way, the others stay solid', () => {
  const map = (heroAt: string): string => `world hz=60 gravity=0,20
entity map
  pos 0 0
  tiles
    ..........
    ..........
    ..........
    ..........
    ..........
    ..........
    ----..####
    ..........
    ..........
    ..........
    ##########
  oneway chars=-
entity hero
  pos ${heroAt}
  box 1 1
  vel
  body
  ctrl 4 14
`;
  assert.deepEqual(hero(run(map('1 1'), '', 120)), { x: 1, y: 5, grounded: 1, ride: '' });
  // From below: through the '-' tiles onto them, but not through the '#' ones.
  assert.deepEqual(hero(run(map('1 9'), '1 up down\n10 up up', 120)), { x: 1, y: 5, grounded: 1, ride: '' });
  assert.deepEqual(hero(run(map('7 9'), '1 up down\n10 up up', 120)), { x: 7, y: 9, grounded: 1, ride: '' });
  // Dropping through a '-' tile.
  assert.deepEqual(hero(run(map('1 1'), '100 down down\n101 up down\n103 up up', 220)), { x: 1, y: 9, grounded: 1, ride: '' });
});

test('oneway: one that moves carries what stands on it and pushes nothing aside', () => {
  const lifts = (ow: string): string => `world hz=60 gravity=0,20
entity floor
  pos 0 10
  box 20 1
  solid
entity lift
  pos 0 7
  box 3 0.5
  solid
  vel
  pace y 2 9 2
  ${ow}
entity rider
  pos 1 6
  box 1 1
  vel
  body
entity under
  pos 1.5 9
  box 1 1
  vel
  body
entity ferry
  pos 10 9.5
  box 2 0.5
  solid
  vel
  pace x 6 14 3
  ${ow}
entity beside
  pos 12.5 9.5
  box 0.5 0.5
  vel
  body
`;
  const at = (w: World, n: string): number[] => { const p = w.get(w.ids.get(n)!, 'pos')!; return [p.x / FX, p.y / FX]; };
  // The lift sinks into the one standing under it and goes on through it; its rider goes down with it.
  const w = run(lifts('oneway'), '', 58);
  const lift = at(w, 'lift');
  assert.ok(lift[1] > 8.5, `the lift went down past the top of the one under it (${lift})`);
  assert.equal(at(w, 'rider')[1], lift[1] - 1);
  assert.deepEqual(at(w, 'under'), [1.5, 9]);
  // The ferry went right through where the small one stands, and left it there.
  assert.ok(at(w, 'ferry')[0] + 2 > 13, `${at(w, 'ferry')}`);
  assert.deepEqual(at(w, 'beside'), [12.5, 9.5]);
  // Solid, the lift is stopped by the one under it, and the ferry shoves the small one along.
  const s = run(lifts(''), '', 58);
  assert.ok(at(s, 'lift')[1] <= 8.5, `solid lift ${at(s, 'lift')}`);
  assert.ok(at(s, 'beside')[0] > 12.5, `solid ferry ${at(s, 'beside')}`);
});

test('oneway: a run saved half way and loaded goes on to the same state; the end state is pinned for every OS', () => {
  const text = scene('2 9', `entity map
  pos 10 0
  tiles
    ...
    ...
    ...
    ...
    ...
    ...
    ---
  oneway chars=-
`);
  const input = '1 up down\n10 up up\n40 right down\n70 right up\n120 down down\n121 up down\n124 up up\n124 down up\n150 left down\n200 left up\n';
  const whole = run(text, input, 260);
  const w = run(text, input, 130);
  const back = parseScene(serialize(w)).world, keys = parseInput(input);
  assert.equal(hash(back), hash(w));
  for (let t = 130; t < 260; t++) step(back, keys);
  assert.equal(hash(back), hash(whole));
  assert.equal(hash(whole), '07fe70eb');
});

test('oneway: check warns of oneway on what is not solid, and on tiles with no chars (K369)', async () => {
  const warn = (await command('check', { scene: 'world hz=60\nentity a\n  pos 0 0\n  box 1 1\n  oneway\nentity m\n  pos 0 0\n  tiles\n    #-\n  oneway\nentity ok\n  pos 0 0\n  box 1 1\n  solid\n  oneway\n' })).text;
  assert.match(warn, /^W K369 .*'oneway' on 'a', which is not solid/m);
  assert.match(warn, /^W K369 .*'oneway' on 'm' names no characters/m);
  assert.doesNotMatch(warn, /'ok'/);
});

test('oneway: a game without it carries none of its code; with it, about 1 kB more', () => {
  const root = (f: string): string => fileURLToPath(new URL(`../${f}`, import.meta.url));
  const game = (extra: string): { out: string; parts: string[]; bytes: number } => {
    const dir = mkdtempSync(join(tmpdir(), 'kiln-oneway-'));
    for (const f of ['maze.kiln', 'platformer.kiln', 'hero.svg']) copyFileSync(root(`examples/${f}`), join(dir, f));
    if (extra) writeFileSync(join(dir, 'one.kiln'), extra);
    const out = mkdtempSync(join(tmpdir(), 'kiln-oneway-out-')), b = build(join(dir, 'maze.kiln'), out);
    return { out, parts: b.parts, bytes: b.engineBytes };
  };
  const plain = game(''), one = game('entity ledge\n  pos 0 3\n  box 3 0.5\n  solid\n  oneway\n');
  const files = ['src/sim.js', 'src/world.js', 'src/kernel.js'].filter((f) => { try { readFileSync(join(one.out, `engine/${f}`)); return true; } catch { return false; } });
  const text = (o: string): string => files.map((f) => readFileSync(join(o, `engine/${f}`), 'utf8')).join('\n');
  assert.deepEqual([plain.parts.includes('oneway'), one.parts.includes('oneway')], [false, true]);
  assert.doesNotMatch(text(plain.out), /oneway|OWD|\bthru\b/);
  assert.match(text(one.out), /'oneway'/);
  assert.doesNotMatch(text(one.out), /\/\*\/?oneway\*\//);
  // Measured 1,002 bytes (2D Lite) on 2026-12-17.
  assert.ok(one.bytes - plain.bytes < 1_060, `the part oneway is ${one.bytes - plain.bytes} bytes`);
  for (const f of files) execFileSync(process.execPath, ['--check', '--input-type=module'], { input: readFileSync(join(one.out, `engine/${f}`)), stdio: ['pipe', 'pipe', 'pipe'] });
});
