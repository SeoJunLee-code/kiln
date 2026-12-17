// The move stage's kernel (src/kernel.ts) at its edges, written by the verifier of PR #153 (not its author):
// the 2048-mover line it starts at, movers coming and going across that line, and changes made from outside a step
// (gravity, a slider's speed, the floor it stands on, a component added) that must end every slider and flyer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseScene } from '../src/scene.ts';
import { hash, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

/** A floor with pillars and a ledge, `count` movers: most bodies that land and slide, some far above (flyers), some with no box. */
function scene(count: number): string {
  let seed = 7;
  const rnd = (n: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
  const width = 600, out = ['world hz=60 gravity=0,30', `entity floor\n  pos 0 60\n  box ${width} 2\n  solid`];
  for (let i = 0; i < 12; i++) out.push(`entity pillar${i}\n  pos ${i * 50 + 20} 57\n  box 1 3\n  solid`);
  out.push(`entity ledge\n  pos ${width} 64\n  box 50 2\n  solid`);
  for (let i = 0; i < count; i++) {
    const k = i % 10;
    if (k === 9) out.push(`entity m${i}\n  pos ${rnd(width)} ${rnd(50)}\n  vel ${rnd(9) - 4} ${rnd(9) - 4}`);
    else if (k === 8) out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${-200 - rnd(50)}\n  box 0.5 0.5\n  vel ${rnd(5) - 2} 0\n  body`);
    else out.push(`entity m${i}\n  pos ${rnd(width - 1)}.${rnd(9)} ${rnd(55)}\n  box 0.8 0.8\n  vel ${rnd(9) - 4} 0\n  body`);
  }
  return out.join('\n') + '\n';
}

/**
 * Steps two copies, one with the kernel as the engine picks it (`on`: undefined, from 2048 movers) or forced (true), one
 * without; `poke` changes both alike before tick t. The first tick whose hashes differ, or -1.
 */
function apart(src: string, ticks: number, on: boolean | undefined, poke?: (w: World, t: number) => void): number {
  const a = parseScene(src).world, b = parseScene(src).world;
  try {
    for (let t = 1; t <= ticks; t++) {
      if (poke) { poke(a, t); poke(b, t); }
      probe.kernel = on; step(a);
      probe.kernel = false; step(b);
      if (hash(a) !== hash(b)) return t;
    }
  } finally { probe.kernel = undefined; }
  return -1;
}

test('kernel edges: 2047, 2048 and 2049 movers end alike with the kernel as picked and without it', () => {
  for (const n of [2047, 2048, 2049]) assert.equal(apart(scene(n), 240, undefined), -1, String(n));
});

test('kernel edges: movers going under 2048 and back (a despawn, a spawn) end alike', () => {
  const poke = (w: World, t: number): void => {
    if (t === 90) w.despawn(w.ids.get('m5')!);
    if (t === 140) { const id = w.spawn('late1'); w.add(id, 'pos', { x: 100 * 65536, y: 0, z: 0 }); w.add(id, 'vel', { x: 65536, y: 0, z: 0 }); w.add(id, 'box', { w: 52429, h: 52429, d: 65536 }); w.add(id, 'body', {}); }
    if (t === 190) w.despawn(w.ids.get('m6')!);
  };
  assert.equal(apart(scene(2048), 260, undefined, poke), -1);
});

test('kernel edges: changes from outside a step end every slider and flyer', () => {
  const poke = (w: World, t: number): void => {
    // A slider's speed along x, through its view: fast enough to reach a pillar or the floor's end within its horizon.
    if (t === 100) for (let i = 1; i < 2100; i += 10) { const v = w.get(w.ids.get(`m${i}`)!, 'vel')!; v.x = (i % 20 === 1 ? 1 : -1) * 40 * 65536; }
    // Gravity, stronger, then weaker.
    if (t === 130) w.gy = 60 * 65536;
    if (t === 160) w.gy = 10 * 65536;
    // The floor, up a little under everything that slides on it.
    if (t === 180) w.get(w.ids.get('floor')!, 'pos')!.y = (w.get(w.ids.get('floor')!, 'pos')!.y as number) - 32768;
    // A friction added to a slider.
    if (t === 200) w.add(w.ids.get('m2')!, 'friction', { k: 5 * 65536 });
    // The rate.
    if (t === 220) w.hz = 30;
  };
  assert.equal(apart(scene(2100), 260, true, poke), -1);
});

test('kernel edges: a body speed a script wrote as a fraction or as nothing is made whole every tick, as before the late gravity', () => {
  // Before PR #153 the gravity pass wrote every body's speed through `most` on every axis, gravity or not: 1.5 became 1,
  // nothing became 0. Skipping axes without gravity (and `late`) must not let a fraction stay and move the body otherwise.
  for (const g of ['0,30', '0,0']) {
    for (const [val, want] of [[1.5, 1], [-2.25, -2], [undefined, 0]] as const) {
      const w = parseScene(`world hz=60 gravity=${g}\nentity p\n  pos 1 8\n  box 1 1\n  vel 0 0\n  body\n`).world;
      const id = w.ids.get('p')!;
      w.get(id, 'vel')!.x = val;
      w.get(id, 'vel')!.z = val;
      step(w);
      assert.equal(w.get(id, 'vel')!.x, want, `gravity ${g}, x ${val}`);
      assert.equal(w.get(id, 'vel')!.z, want, `gravity ${g}, z ${val}`);
    }
  }
});
