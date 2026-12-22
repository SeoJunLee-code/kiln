import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url));
// V8 optimizes on a background thread, so on a busy machine (other tests, CI) the step may still be
// running unoptimized in the middle of the measurement: tumble3d read 17 to 790 bytes a tick with two other
// jobs running (2026-12-05), and 18 in six runs out of six with optimizing done on the main thread.
const FLAGS = ['--min-semi-space-size=64', '--max-semi-space-size=64', '--no-concurrent-recompilation'];

// What a tick that changes nothing may still allocate. On the reference PC it is a byte
// or two in these scenes (it was 5,000 to 10,000); the ceiling leaves room for another
// OS or Node version and still fails if a list or iterator made every tick comes back.
const CEILING = 400;

test('a tick in which nothing happens allocates nearly nothing', () => {
  // shaped-solids: solids that are not boxes moving, pushing, carrying a rider round and turning through a trigger
  // (2026-12-03; the engine measured 27 to 62 bytes a tick for such scenes with the heap sampler).
  // fast-spin: two bars, by quat and by rot, whose 40-degree turns are gone through in parts for the pucks they
  // sweep (9,040 bytes a tick before the parts were kept out of objects and keyed loads; 1 after, 2026-12-03).
  // tumble3d: rigid bodies at rest, asleep, and the player standing against one (2026-12-05: about 19,000 bytes a
  // tick before, most of it Rapier's bindings making objects for what was handed over and back; after, 17 once V8 has
  // optimized the physics step, and about 300 in a run where it has not yet by the middle of the measurement).
  // roll3d: a ball the keys roll among rigid bodies, the scene starting over every 20 seconds (2026-12-05: 7 to 40).
  // chase: two `nav` walkers that plan again at every cell, one after a pacing #tag, one after the other walker
  // (2026-12-16: about 2,800 bytes a tick before each tick's targets, the walker's ground and the plan's lists were
  // kept and written in place; 23 after).
  for (const scene of ['maze', 'platformer', 'level1', 'lift', '../tests/fixtures/shaped-solids', '../tests/fixtures/fast-spin', 'tumble3d', 'roll3d', '../tests/fixtures/chase']) {
    // One scene to a process: what else was run in it changes the numbers.
    const out = execFileSync(process.execPath, [...FLAGS, here('../bench/alloc.ts'), here(`../examples/${scene}.kiln`)], { encoding: 'utf8' });
    const [r] = JSON.parse(out) as { idleBytesPerTick: number }[];
    // Below zero the collector ran inside the measurement, which would say nothing.
    assert.ok(r.idleBytesPerTick >= 0 && r.idleBytesPerTick < CEILING, `${scene}: ${r.idleBytesPerTick} bytes per idle tick`);
  }
});

// Rigid bodies that go on moving, on the backends that hand their state over in one block: nothing at all (2026-12-22).
// stir2d, stir3d: a motor stirs two dozen bodies, three movers go back and forth through them and are pushed by them, one
// body has a force on it (3,836 and 6,212 bytes a tick before: mostly lists and answers made anew for every sweep).
// quarry3d: a marble that rolls among turned solids and triggers (192 before).
test('rigid bodies that keep moving allocate nothing per tick on box2d and box3d', () => {
  for (const [scene, backend] of [['../tests/fixtures/stir2d', 'box2d'], ['../tests/fixtures/stir3d', 'box3d'], ['quarry3d', 'box3d']]) {
    const out = execFileSync(process.execPath, [...FLAGS, here('../bench/alloc.ts'), '--moving', backend, here(`../examples/${scene}.kiln`)], { encoding: 'utf8' });
    const [r] = JSON.parse(out) as { bytesPerTick: number; awake: number; lost: number }[];
    assert.ok(r.awake > 0 && r.lost < 5, `this run says nothing: ${out}`);
    assert.equal(r.bytesPerTick, 0, `${scene} on ${backend}: ${out}`);
  }
});

// On Rapier a rigid body that moves is read back every tick, and Rapier hands each of the 13 values it writes from
// WebAssembly to JavaScript as a new number: about 200 bytes a tick for each body awake, which Kiln cannot
// avoid through Rapier's calls. quarry3d keeps a marble rolling, and a mover touches what moves (2026-12-05:
// 18,800 bytes a tick before, 400 to 490 after). The ceiling holds what Kiln itself does to nothing.
test('a rigid body that keeps moving on Rapier costs only what reading it back costs', () => {
  const out = execFileSync(process.execPath, [...FLAGS, here('../bench/alloc.ts'), here('../examples/quarry3d.kiln')], { encoding: 'utf8' });
  const [r] = JSON.parse(out) as { idleBytesPerTick: number }[];
  assert.ok(r.idleBytesPerTick >= 0 && r.idleBytesPerTick < 1000, `quarry3d: ${r.idleBytesPerTick} bytes per tick`);
});

// One byte per entity and tick would be 10,000 here: whatever a tick allocates, it must
// not grow with the number of entities. `statics` (10,000 solids kept in the index while a
// platform moves among them) and `coins` (10,000 triggers asked by the one thing they wait
// for) were 13 bytes a tick each on 2026-12-03, as drift and fall are.
// 2026-12-04: statics came out at about 6,500 in some runs (3 in 10 at 600 ticks, every run at 3,000, and
// 4 in 10 at 3,000 on main before it): a `for...of` over the moving solids for each body in the air, whose
// iterators V8 takes away only in some of its compiled forms of the step. It is an indexed loop now.
test('ten thousand moving entities allocate nearly nothing per tick', () => {
  const program = `
    import { crowd } from ${JSON.stringify(new URL('../bench/crowd.ts', import.meta.url).href)};
    import { median } from ${JSON.stringify(new URL('../bench/alloc.ts', import.meta.url).href)};
    import { step } from ${JSON.stringify(new URL('../src/sim.ts', import.meta.url).href)};
    const out = {};
    for (const kind of ['drift', 'fall', 'statics', 'coins']) {
      const w = crowd(10000, kind);
      for (let i = 0; i < 600; i++) step(w);
      out[kind] = median(() => { for (let i = 0; i < 20; i++) step(w); }, 20, 11);
    }
    console.log(JSON.stringify(out));`;
  const out = JSON.parse(execFileSync(process.execPath, [...FLAGS, '--input-type=module', '-e', program], { encoding: 'utf8' })) as Record<string, number>;
  for (const [kind, bytes] of Object.entries(out)) assert.ok(bytes >= 0 && bytes < 2000, `${kind}: ${bytes} bytes per tick`);
});
