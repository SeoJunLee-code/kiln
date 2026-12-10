// The move stage's kernel (src/kernel.ts) against the general way, and its cache check.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crowd } from '../bench/crowd.ts';
import { MAKE } from '../bench/workloads.ts';
import { parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

/** Steps two copies of a world, one with the kernel and one without, and returns the first tick where they differ (-1: none). */
function apart(make: () => World, ticks: number, every = 10): number {
  const a = make(), b = make();
  try {
    for (let t = 1; t <= ticks; t++) {
      probe.kernel = true; step(a);
      probe.kernel = false; step(b);
      if (t % every === 0 && hash(a) !== hash(b)) return t;
    }
  } finally { probe.kernel = undefined; }
  return -1;
}

test('kernel: every W1 scene and the index scenes end alike with and without it', () => {
  for (const k of Object.keys(MAKE)) assert.equal(apart(() => MAKE[k](800), 200), -1, k);
  for (const k of ['statics', 'floor3d', 'coins', 'swarm'] as const) assert.equal(apart(() => crowd(800, k), 200), -1, k);
});

// Bodies that land on a floor and slide, a pillar in the way of some, a ledge some slide off: sliders begin and end.
const SLIDE = `world hz=60 gravity=0,30
entity floor
  pos 0 10
  box 40 2
  solid
entity pillar
  pos 20 7
  box 1 3
  solid
entity low
  pos 41 14
  box 10 2
  solid
${Array.from({ length: 40 }, (_, i) => `entity b${i}\n  pos ${(i * 0.9 + 0.3).toFixed(1)} ${(i % 5) + 2}\n  box 0.8 0.8\n  vel ${((i % 7) - 3) * 0.7} 0\n  body`).join('\n')}
`;

test('kernel: sliders end alike with the general way, and the cache check holds them to it', () => {
  assert.equal(apart(() => parseScene(SLIDE).world, 400, 1), -1);
  const w = parseScene(SLIDE).world;
  probe.check = true; probe.kernel = true;
  try { for (let t = 0; t < 400; t++) step(w); } finally { probe.check = false; probe.kernel = undefined; }
});

test('kernel: a slider moved from outside a step is caught by the cache check, or let go when it was moved through its view', () => {
  // Through the view (a script, a tool): `Table.writes` ends every slider, so the kernel and the general way stay alike.
  const lift = (w: World, view: boolean): void => {
    const id = w.ids.get('b3')!;
    if (view) w.get(id, 'pos')!.y -= 65536;
    else { const t = w.comps.get('pos')!; (t.col(1) as Int32Array)[t.at(id)] -= 65536; }
  };
  const a = parseScene(SLIDE).world, b = parseScene(SLIDE).world;
  try {
    for (let t = 0; t < 200; t++) { probe.kernel = true; step(a); probe.kernel = false; step(b); }
    lift(a, true); lift(b, true);
    for (let t = 0; t < 100; t++) { probe.kernel = true; step(a); probe.kernel = false; step(b); }
  } finally { probe.kernel = undefined; }
  assert.equal(hash(a), hash(b));
  // Into the column, past the count (an engine loop that forgot to): the cache check names it.
  const w = parseScene(SLIDE).world;
  probe.kernel = true;
  try {
    for (let t = 0; t < 200; t++) step(w);
    lift(w, false);
    probe.check = true;
    assert.throws(() => { for (let t = 0; t < 5; t++) step(w); }, /cache check failed at tick \d+: slider b3/);
  } finally { probe.check = false; probe.kernel = undefined; }
});

// Bodies falling through empty space far above a floor: flyers, each with a run of ticks it is sure to meet nothing in.
const FLY = `world hz=60 gravity=0,30
entity floor
  pos 0 400
  box 100 2
  solid
${Array.from({ length: 20 }, (_, i) => `entity f${i}\n  pos ${i * 4 + 1} ${i % 3}\n  box 0.5 0.5\n  vel ${(i % 5) - 2} 0\n  ${i % 2 ? 'round\n  bounce 0.6\n  ' : ''}body`).join('\n')}
`;

test('kernel: flyers end alike with the general way, and one put in the way of a floor behind the counts is caught', () => {
  assert.equal(apart(() => parseScene(FLY).world, 400, 1), -1);
  const w = parseScene(FLY).world;
  probe.kernel = true;
  for (let t = 0; t < 20; t++) step(w);
  // Into the column, past the count: just above the floor, where the general way lands it and the flyer would go on.
  const id = w.ids.get('f3')!, t = w.comps.get('pos')!;
  (t.col(1) as Int32Array)[t.at(id)] = 400 * 65536 - 32768 - 100;
  probe.check = true;
  try { assert.throws(() => { for (let k = 0; k < 5; k++) step(w); }, /cache check failed at tick \d+: flyer f3/); } finally { probe.check = false; probe.kernel = undefined; }
});
