// The cache check (BORROW 47, sim.ts `probe.check`) and what it guards: the answers `find` keeps,
// the solid and trigger indexes kept from tick to tick (which since 2026-12-04 look again only at
// what a step moves by itself while the world counts no change and no script runs), and what
// rigid.ts keeps of the physics backend. With the check on every scene must run as it does without
// it; a cache that is wrong is an error at the tick it is first used.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadMods } from '../src/load.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { run } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { applySets, parseSets } from '../src/set.ts';
import '../src/nav.ts';
import { restore, save } from '../src/net.ts';
import { hash, now, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const here = (d: string): string => fileURLToPath(new URL(d, import.meta.url));
const scenesIn = (dir: string): string[] => readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort().map((f) => dir + f);

/** Runs `f` with the check on, and puts it back off whatever happens. */
function checked<T>(f: () => T): T {
  probe.check = true;
  try { return f(); } finally { probe.check = false; }
}

test('cache check: every example and fixture runs to the same state with the check on as off', async () => {
  const files = [...scenesIn(here('../examples/')), ...scenesIn(here('fixtures/')), ...scenesIn(here('fixtures/audit-2026-12-01/'))];
  assert.ok(files.length > 50, `${files.length} scenes`);
  for (const file of files) {
    const scene = readFileSync(file, 'utf8'), stem = file.replace(/\.kiln$/, '');
    const input = existsSync(`${stem}.input`) ? readFileSync(`${stem}.input`, 'utf8') : undefined;
    await loadBackend(physicsOf(scene), file);
    const mods = await loadMods(scene, file);
    let plain;
    try { plain = run(scene, { input, file, mods }); } catch { continue; } // a fixture of a scene error (g_parse)
    const seen = checked(() => run(scene, { input, file, mods }));
    assert.equal(seen.hash, plain.hash, file);
    assert.equal(seen.world.tick, plain.world.tick, file);
  }
});

const WALK = 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  vel 6 0\nentity wall\n  pos 20 0\n  box 1 1\n  solid\nentity coin\n  pos 30 0\n  box 1 1\n  trigger hero got\n';
const x = (w: World, name: string): number => w.get(w.ids.get(name)!, 'pos')!.x as number;

test('cache check: a table of world.comps changed without raising world.version is seen all the same', () => {
  const w = parseScene(WALK).world;
  for (let i = 0; i < 5; i++) step(w);
  // As a tool that wrote to the tables directly would: the vel goes, the world's count of changes stays.
  // Each table counts its own changes (src/store.ts), so the kept answers are made again, and the check finds them right.
  w.comps.get('vel')!.delete(w.ids.get('hero')!);
  const at = x(w, 'hero');
  checked(() => step(w));
  assert.equal(x(w, 'hero'), at, 'without its vel the hero stays where it was');
});

test('index: a still wall moved from outside a step is seen once the world counts it (set does); the check catches one that is not', () => {
  // Without a count: the solid index still has the wall where it was, and the check says so.
  const quiet = parseScene(WALK).world;
  for (let i = 0; i < 10; i++) step(quiet);
  quiet.get(quiet.ids.get('wall')!, 'pos')!.x = 3 << 16;
  assert.throws(() => checked(() => step(quiet)), /cache check failed at tick 10: solid index: wall is kept at \[1310720 /);

  // Through set: the wall is in the hero's way at once and stops him there, with the check on all the way.
  const w = parseScene(WALK).world;
  checked(() => {
    for (let i = 0; i < 10; i++) step(w);
    assert.deepEqual(applySets(w, parseSets('10 wall pos 3 0').sets), []);
    for (let i = 0; i < 30; i++) step(w);
  });
  assert.equal(x(w, 'hero'), 2 << 16);

  // The same for a trigger: a coin set down in the hero's path is got.
  const c = parseScene(WALK.replace('pos 20 0\n  box 1 1\n  solid', 'pos 90 0\n  box 1 1\n  solid')).world;
  checked(() => {
    for (let i = 0; i < 10; i++) step(c);
    assert.deepEqual(applySets(c, parseSets('10 coin pos 4 0').sets), []);
    for (let i = 0; i < 30; i++) step(c);
  });
  assert.ok(c.events.some((e) => e.name === 'got'), 'the coin moved by set was met');
});

test('index: with a script every box is looked at again, so a wall a script moves blocks where it is', () => {
  const w = parseScene(WALK).world;
  // A script that brings the wall nearer every tick, writing its position as scripts do.
  w.pre = [(v) => { const p = v.get(v.ids.get('wall')!, 'pos')!; if ((p.x as number) > 3 << 16) p.x = (p.x as number) - (1 << 16); }];
  checked(() => { for (let i = 0; i < 60; i++) step(w); });
  assert.equal(x(w, 'wall'), 3 << 16);
  assert.equal(x(w, 'hero'), 2 << 16);
});

test('index: lists that stay as they were are read flat; the check catches a flat list that is not the grid', () => {
  // A hundred still pillars (enough for the grid) and a runner among them.
  const pillars = Array.from({ length: 100 }, (_, i) => `entity p${i}\n  pos ${(i % 10) * 6} ${Math.floor(i / 10) * 6 + 3}\n  box 1 1\n  solid`);
  const make = (): World => parseScene(`world hz=60\nentity runner\n  pos 0 0\n  box 1 1\n  vel 5 0\n${pillars.join('\n')}\n`).world;
  const w = make();
  checked(() => { for (let i = 0; i < 20; i++) step(w); });
  const index = now.index;
  assert.equal(index.flatGen, index.gen, 'the still pillars are read flat');
  // A box kept elsewhere than it is, and a box said to be in one cell only when it is not: both are errors.
  for (const [at, by] of [[2, 1 << 16], [1, 1]] as const) {
    const v = make();
    for (let i = 0; i < 20; i++) step(v);
    const flat = now.index.flat!;
    flat[at] = at === 1 ? 1 - flat[at] : flat[at] + by;
    assert.throws(() => checked(() => step(v)), /cache check failed at tick 20: solid index: the flat lists keep/);
  }
});

test('restore: a walker restored in the same world moves its own components, not those of the tables before', () => {
  // `find` keeps each walker's components (nav's `also`); restore gives the world copies of its tables
  // with the same counts of changes, so the kept components must be read again from the copies.
  const text = 'world hz=60\nentity hero\n  pos 12 0\n  box 1 1\nentity hound\n  pos 0 0\n  box 1 1\n  vel\n  nav hero 3\n';
  const plain = parseScene(text).world;
  for (let i = 0; i < 120; i++) step(plain);
  const w = parseScene(text).world;
  for (let i = 0; i < 30; i++) step(w);
  const snap = save(w);
  for (let i = 0; i < 20; i++) step(w);
  restore(w, snap);
  for (let i = 30; i < 120; i++) step(w);
  assert.equal(x(w, 'hound'), x(plain, 'hound'));
  assert.equal(hash(w), hash(plain));
});
