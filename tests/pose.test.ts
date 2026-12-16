// Crossfades between clips (`clip NAME fade=S`, src/pose.ts and web/gltf.ts): what the engine
// keeps of the clip that was left, when `face` or a script changes it; the pose drawn halfway,
// against the two clips it mixes; a pinned hash; a state saved halfway that continues exactly;
// and a scene without `fade` written and hashed as before.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { restore, save } from '../src/net.ts';
import '../src/pose.ts';
import { compLine, parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { registry } from '../src/world.ts';
import type { Vals, World } from '../src/world.ts';
import { loadGltf, poseModel } from '../web/gltf.ts';
import type { Model } from '../web/gltf.ts';

const U = 65536;
const ex = (f: string): string => new URL(`../examples/${f}`, import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const run = (w: World, ticks: number): World => { for (let i = 0; i < ticks; i++) step(w); return w; };
const clipOf = (w: World, name: string): Vals => w.get(w.ids.get(name)!, 'clip')!;

// A character dropped from above: in the air `face` plays its jump clip, on landing its idle one.
const DROP = (fade: string): string => `world hz=60 gravity=0,30
entity floor
  pos -5 0 -5
  box 10 1 10
  solid
entity hopper
  pos 0 -7 0
  box 1 3 1
  vel
  body
  face idle=bend run=bend jump=wave
  clip wave${fade}
`;

test('fade: on landing, face changes the clip and the engine keeps the one it left and its start', () => {
  const w = parseScene(DROP(' fade=0.5')).world;
  let landed = 0;
  for (let t = 0; t < 90 && !landed; t++) { step(w); if (clipOf(w, 'hopper').name === 'bend') landed = w.tick; }
  assert.ok(landed > 20 && landed < 40, `landed at ${landed}`);
  const c = clipOf(w, 'hopper');
  assert.deepEqual([c.name, c.from, c.was, c.wf, c.now, c.nf], ['bend', landed, 'wave', 0, 'bend', landed]);
  // Standing still, nothing more changes: the fade is a function of the tick from here on.
  run(w, 60);
  assert.deepEqual([c.name, c.from, c.was, c.wf], ['bend', landed, 'wave', 0]);
  assert.equal(hash(w), '12dd653e');
});

test('fade: a script that changes the clip is followed too, after it has run', () => {
  const w = parseScene(DROP(' fade=0.25')).world;
  w.post.push((x: World) => { if (x.tick === 80) { const c = clipOf(x, 'hopper'); c.name = 'wave'; c.from = x.tick; } });
  run(w, 80);
  const c = clipOf(w, 'hopper');
  assert.deepEqual([c.name, c.from, c.was], ['wave', 80, 'bend']);
  assert.ok((c.wf as number) > 20 && (c.wf as number) < 40, `the bend clip began at ${c.wf}`);
});

test('fade: a state saved halfway through a fade continues exactly, and as text too', () => {
  const whole = run(parseScene(DROP(' fade=0.5')).world, 120);
  const w = run(parseScene(DROP(' fade=0.5')).world, 45);
  assert.equal(clipOf(w, 'hopper').was, 'wave');
  const snap = save(w), text = serialize(w);
  run(w, 10);
  restore(w, snap);
  assert.equal(hash(run(w, 75)), hash(whole));
  assert.equal(hash(run(parseScene(text).world, 75)), hash(whole));
});

test('fade: without it the clip keeps nothing more, and is written as before', () => {
  const w = run(parseScene(DROP('')).world, 90);
  const c = clipOf(w, 'hopper');
  assert.deepEqual([c.name, c.was ?? '', c.now ?? ''], ['bend', '', '']);
  assert.match(compLine(registry.get('clip')!, c), /^ {2}clip bend 1 \d+$/);
  const faded = parseScene(DROP(' fade=0.5')).world;
  assert.equal(compLine(registry.get('clip')!, clipOf(faded, 'hopper')), '  clip wave 1 0 1 0.5');
});

const posed = (m: Model, clip: string, seconds: number, left?: [string, number, number]): Float32Array[] => {
  const out = m.parts.map((p) => new Float32Array(p.data.length));
  assert.ok(poseModel(m, clip, seconds, true, out, left), clip);
  return out;
};
const round = (parts: Float32Array[]): number[][] => parts.map((d) => [...d].map((x) => +x.toFixed(4) + 0));
// The left-most x of the bar (part 0), and the top of the flag (part 1); y points down.
const lean = (parts: Float32Array[]): number => Math.min(...[...parts[0]].filter((_, i) => i % 8 === 0));
const top = (parts: Float32Array[]): number => Math.min(...[...parts[1]].filter((_, i) => i % 8 === 1));

test('fade: the pose drawn mixes the clip left and the one coming in by their weights', async () => {
  const m = await loadGltf(new Uint8Array(readFileSync(ex('bend.glb'))), async () => new Uint8Array());
  // `bend` turns the bar's bones, `wave` raises the flag: each moves what the other leaves at rest.
  const bend = posed(m, 'bend', 0.25), wave = posed(m, 'wave', 1);
  assert.deepEqual(round(posed(m, 'bend', 0.25, ['wave', 1, 0])), round(bend), 'nothing of the clip left');
  assert.deepEqual(round(posed(m, 'bend', 0.25, ['wave', 1, 1])), round(wave), 'all of the clip left');
  // Halfway: the bar leans and the flag has risen, each part of the way.
  const half = posed(m, 'bend', 0.25, ['wave', 1, 0.5]), rest = m.parts.map((p) => p.data);
  assert.ok(lean(half) > lean(bend) + 0.05 && lean(half) < lean(rest) - 0.05, `lean ${lean(half)} between ${lean(bend)} and ${lean(rest)}`);
  assert.ok(top(half) < top(rest) - 0.05 && top(half) > top(wave) + 0.05, `flag ${top(half)} between ${top(rest)} and ${top(wave)}`);
  // A clip left that the model does not have is not mixed in.
  assert.deepEqual(round(posed(m, 'bend', 0.25, ['dance', 1, 0.5])), round(bend));

  // What a renderer is handed for a clip component at a tick: the weight falls from 1 at `from`
  // to 0 `fade` seconds later, and the clip left goes on from its own start.
  const buffers = m.poses(() => [] as Float32Array[], (into, data) => { into.length = 0; into.push(...data.map((d) => d.slice())); });
  const clip = { name: 'bend', speed: U, from: 30, loop: 1, fade: U / 2, was: 'wave', wf: 0 };
  const at = (tick: number): Float32Array[] => buffers.of(clip, tick, 60)!;
  assert.deepEqual(round(at(45)), round(posed(m, 'bend', 0.25, ['wave', 0.75, 0.5])));
  assert.deepEqual(round(at(30)), round(posed(m, 'bend', 0, ['wave', 0.5, 1])));
  assert.deepEqual(round(at(60)), round(posed(m, 'bend', 0.5)));
  assert.deepEqual(round(buffers.of({ ...clip, fade: 0 }, 45, 60)!), round(posed(m, 'bend', 0.25)), 'without fade');
});
