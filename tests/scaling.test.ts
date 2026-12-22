import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENES } from '../bench/scaling.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

// With many solids that move, a mover asks the solid index which of them are near it, instead
// of looking at every one; with many events, tallies and whens look up how many of theirs came
// instead of each reading them all (2026-12-08, bench/scaling.ts). The two ways must end alike on
// every tick: `probe.scan` makes the engine do it as it did before (and work out each share of a speed by
// tickShare's divisions, and look up what each body rides every tick).

function rng(seed: number): (n: number) => number {
  return (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
}

/** Lifts and walls that go both ways under a ceiling, with crates, bodies and pacing movers among them. */
function tangle(seed: number, plane: 'xy' | 'xz'): string {
  const rnd = rng(seed), out = ['world hz=60 gravity=0,30'];
  const at = (x: number, y: number, z: number): string => (plane === 'xy' ? `${x} ${y}` : `${x} ${y} ${z}`);
  const box = (w: number, h: number, d: number): string => (plane === 'xy' ? `${w} ${h}` : `${w} ${h} ${d}`);
  out.push(`entity floor\n  pos ${at(0, 30, 0)}\n  box ${box(40, 1, 40)}\n  solid`);
  out.push(`entity roof\n  pos ${at(0, 12, 0)}\n  box ${box(40, 1, 40)}\n  solid`);
  for (let i = 0; i < 40; i++) {
    const x = rnd(36), y = 16 + rnd(12), z = rnd(36), up = i % 3 !== 2;
    out.push(`entity l${i}\n  pos ${at(x, y, z)}\n  box ${box(2 + rnd(3), 0.5, 2 + rnd(3))}\n  solid\n  vel ${up ? '0 -3' : '4 0'}${plane === 'xz' ? ' 0' : ''}\n  pace ${up ? `y ${y - 5} ${y}` : `x ${Math.max(0, x - 6)} ${x}`} ${up ? 3 : 4}`);
  }
  for (let i = 0; i < 6; i++) out.push(`entity c${i}\n  pos ${at(rnd(36), 14 + rnd(14), rnd(36))}\n  box ${box(1, 1, 1)}\n  solid\n  push\n  vel ${plane === 'xy' ? '0 0' : '0 0 0'}\n  body`);
  for (let i = 0; i < 120; i++) {
    const x = rnd(38), y = 13 + rnd(16), z = rnd(38);
    out.push(`entity m${i}\n  pos ${at(x, y, z)}.${rnd(9)}\n  box ${box(0.6, 0.6, 0.6)}\n  vel ${rnd(5) - 2} 0${plane === 'xz' ? ` ${rnd(5) - 2}` : ''}\n  body`);
  }
  return out.join('\n') + '\n';
}

/** Hash on every tick, with the index asked or with every solid looked at. */
function hashes(make: () => World, ticks: number, scan: boolean): { each: string[]; rode: number } {
  probe.scan = scan;
  try {
    const w = make(), each: string[] = [];
    let rode = 0;
    for (let t = 0; t < ticks; t++) {
      step(w);
      each.push(hash(w));
      for (const b of w.comps.get('body')?.values() ?? []) if (b.ride && w.ids.has(b.ride as string) && w.has(w.ids.get(b.ride as string)!, 'vel')) rode++;
    }
    return { each, rode };
  } finally {
    probe.scan = false;
  }
}

// A comes at the mover from the left; B has come down just to its right. B holds the mover, so A
// is stopped where the two touch and put back there in the middle of the tick (the index is told).
// Twenty far-off walls make enough moving solids for the index to be asked at all.
const CAUGHT = ['world hz=60',
  'entity m\n  pos 5 5\n  box 1 1\n  vel 0 0',
  'entity a\n  pos 3.5 5\n  box 1 1\n  solid\n  vel 60 0',
  'entity b\n  pos 6.2 3.4\n  box 1 1\n  solid\n  vel 0 60',
  ...Array.from({ length: 20 }, (_, i) => `entity far${i}\n  pos ${100 + 3 * i} 100\n  box 1 1\n  solid\n  vel 0 1`),
].join('\n') + '\n';

test('scaling: a solid stopped by what it caught is put back, asked or scanned', () => {
  for (const scan of [false, true]) {
    probe.scan = scan;
    try {
      const w = parseScene(CAUGHT).world;
      step(w);
      const at = (n: string): number[] => { const p = w.get(w.ids.get(n)!, 'pos')!; return [p.x as number, p.y as number]; };
      const how = scan ? 'scanned' : 'asked';
      assert.deepEqual(at('m'), [(5.2 * 65536) | 0, 5 * 65536], how);
      assert.deepEqual(at('a'), [(4.2 * 65536) | 0, 5 * 65536], how);
      assert.equal(w.get(w.ids.get('a')!, 'vel')!.x, 0, how);
    } finally {
      probe.scan = false;
    }
  }
});

for (const [name, make] of [
  ['fall', () => SCENES.fall(400)],
  // A second of 7 ticks: shares that do not come out even.
  ['fall at 7 ticks a second', () => { const w = SCENES.fall(400); w.hz = 7; return w; }],
  ['lifts', () => SCENES.lifts(400)],
  // A hundred lifts, and a floor with a hundred pillars: enough boxes for the index's grid.
  ['lifts, a hundred', () => SCENES.lifts(1000)],
  ['floor3d', () => SCENES.floor3d(400)],
  ['sweep', () => SCENES.sweep(400)],
  ['rules', () => SCENES.rules(300)],
  ['tangle 2D', () => parseScene(tangle(7, 'xy')).world],
  ['tangle 2D, another seed', () => parseScene(tangle(99, 'xy')).world],
  ['tangle 3D', () => parseScene(tangle(7, 'xz')).world],
] as const) {
  test(`scaling: ${name} ends alike, tick by tick, asked or scanned`, () => {
    const near = hashes(make, 300, false), scan = hashes(make, 300, true);
    for (let t = 0; t < near.each.length; t++) assert.equal(near.each[t], scan.each[t], `tick ${t + 1}`);
    assert.equal(near.rode, scan.rode);
    // What is tested is there: bodies ride things that move.
    if (name.startsWith('lifts') || name.startsWith('tangle')) assert.ok(near.rode > 0, 'nothing rode a lift');
  });
}

// The backend's joints are looked over only when a body came, left or changed its kind, or something wrote to a joint (src/rigid.ts `sync`):
// 1.17 of the 1.97 ms a tick of 800 chain links took in 2D went there. A motor turned round, a stop moved, a length changed, a joint given,
// taken away, broken and lost with its other end must all reach the backend the same tick.
for (const backend of ['box2d', 'box3d']) test(`scaling: joints on ${backend} end alike, tick by tick, asked or scanned`, async () => {
  await loadBackend(backend);
  const flat = backend === 'box2d', z = flat ? '' : ' 0', d = flat ? '' : ' 1', of: string[][] = [];
  const box = (n: string, x: number, y: number, more: string): string => `entity ${n}\n  pos ${x} ${y}${z}\n  box 1 1${d}\n  rigid\n${more}`;
  const text = `world gravity=0,20 physics=${backend}\n${flat ? '' : 'entity view\n  pos 0 -9 0\n  eye 0 -9 30\n'}entity floor\n  pos -20 9${flat ? '' : ' -5'}\n  box 60 1${flat ? '' : ' 10'}\n  solid\n`
    + box('wheel', 0, 0, '  joint hinge world 0 0 axis=z motor=90 power=200\n') + box('door', 4, 0, '  joint hinge world -0.5 0 axis=z min=-30 max=30\n') + box('bob', 8, 0, '  joint rope world 0 -4 length=4\n')
    + box('a', 12, 0, '  joint fixed world\n') + box('b', 13, 0, '  joint fixed a -0.5 0 event=gone\n') + box('free', 18, 0, '') + box('c', 22, 0, '  joint fixed world\n') + box('e', 23, 0, '  joint rope c 0 0 length=1\n');
  for (const scan of [false, true]) {
    probe.scan = scan;
    try {
      const w = parseScene(text).world, id = (n: string): number => w.ids.get(n)!, each: string[] = [];
      for (let t = 1; t <= 240; t++) {
        if (t === 30) w.get(id('wheel'), 'joint')!.motor = -90 * 65536;
        if (t === 50) w.get(id('door'), 'joint')!.max = 80 * 65536;
        if (t === 70) w.get(id('bob'), 'joint')!.length = 2 * 65536;
        if (t === 90) w.add(id('free'), 'impulse', { x: 0, y: 0, z: 0, ox: 0, oy: 0, oz: 0 });
        if (t === 110) w.drop(id('door'), 'joint');
        // It breaks for a load it bore till now.
        if (t === 120) { assert.ok(w.has(id('b'), 'joint')); w.get(id('b'), 'joint')!.break = 10 * 65536; }
        if (t === 130) w.despawn(id('c'));
        step(w); each.push(hash(w));
      }
      if (!scan) assert.ok(!w.has(id('b'), 'joint') && w.has(id('bob'), 'joint'), 'one joint broke, one held');
      freeLink(w);
      of.push(each);
    } finally { probe.scan = false; }
  }
  for (let t = 0; t < 240; t++) assert.equal(of[0]![t], of[1]![t], `tick ${t + 1}`);
});

test('scaling: with the cache check on, the index and its grid hold every box where it is', () => {
  probe.check = true;
  try {
    for (const w of [SCENES.lifts(1000), SCENES.floor3d(400), SCENES.sweep(1000)]) for (let t = 0; t < 120; t++) step(w);
  } finally {
    probe.check = false;
  }
});

test('scaling: tallies and whens hear each of many events once', () => {
  // Ten timers go off on the first tick: e ten times. The tally on e passes 7 on the way (`seven`,
  // once); each e makes the when emit f, so f ten times.
  const lines = ['world hz=60', ...Array.from({ length: 10 }, (_, i) => `entity t${i}\n  timer 0.01 e none`),
    'entity te\n  tally e 0 1 7 seven', 'entity ts\n  tally seven', 'entity on\n  when e emit:f', 'entity tf\n  tally f'];
  for (const scan of [false, true]) {
    probe.scan = scan;
    try {
      const w = parseScene(lines.join('\n') + '\n').world;
      step(w);
      const n = (name: string): unknown => w.get(w.ids.get(name)!, 'tally')!.n;
      assert.deepEqual([n('te'), n('ts'), n('tf')], [10, 1, 10], scan ? 'scanned' : 'counted');
    } finally {
      probe.scan = false;
    }
  }
});

test('scaling: a game gets the part crowd when its scenes have many movers, moving solids or rules, or a script names it', async () => {
  const { usedParts } = await import('../src/build.ts');
  const { readFileSync } = await import('node:fs');
  const { serialize } = await import('../src/scene.ts');
  const has = (file: string, text: string): boolean => usedParts(file, text).includes('crowd');
  assert.ok(has('lifts.kiln', serialize(SCENES.lifts(400))), 'forty lifts');
  assert.ok(has('rules.kiln', serialize(SCENES.rules(20))), 'twenty timers, whens and tallies each');
  assert.ok(!has('maze.kiln', readFileSync(new URL('../examples/maze.kiln', import.meta.url), 'utf8')), 'maze');
  const walls = (k: number): string => ['world hz=60', ...Array.from({ length: k }, (_, i) => `entity s${i}\n  pos ${i} 0\n  box 1 1\n  solid\n  vel 1 0`)].join('\n') + '\n';
  assert.ok(!has('a.kiln', walls(16)) && has('b.kiln', walls(17)), 'more than sixteen moving solids');
  const movers = (k: number): string => ['world hz=60', ...Array.from({ length: k }, (_, i) => `entity m${i}\n  pos ${i} 0\n  box 1 1\n  vel 1 0`)].join('\n') + '\n';
  assert.ok(!has('a.kiln', movers(64)) && has('b.kiln', movers(65)), 'more than sixty-four movers');
  assert.ok(has('game.ts', "export default (w) => w.add(0, 'crowd' ? 'vel' : '', {});") && !has('game.ts', 'export default () => {};'));
});
