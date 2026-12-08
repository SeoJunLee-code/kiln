// Borrow 40: the render graph's plan (web/graph.ts), made without a GPU.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan } from '../web/graph.ts';
import type { Kind } from '../web/graph.ts';

const K = (w: number, format = 'rgba16float', samples = 1): Kind => ({ w, h: w, format, samples });

test('graph: the WebGPU frame today, shadow then main into the imported target', () => {
  const kinds = new Map([['shadow', K(2048, 'depth32float')], ['color', K(640, 'bgra8unorm', 4)], ['depth', K(640, 'depth24plus', 4)]]);
  const p = plan([
    { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'out'] },
    { name: 'shadow', reads: [], writes: ['shadow'] },
  ], ['out'], kinds);
  assert.deepEqual(p.order, ['shadow', 'main']);
  assert.deepEqual([...p.slot], [['shadow', 0], ['color', 1], ['depth', 2]]);
  assert.equal(p.slot.has('out'), false, 'an imported texture has no slot');
});

test('graph: a pass nothing kept needs is left out', () => {
  const p = plan([
    { name: 'a', reads: [], writes: ['x'] },
    { name: 'debug', reads: ['x'], writes: ['y'] },
    { name: 'b', reads: ['x'], writes: ['out'] },
  ], ['out'], new Map([['x', K(8)], ['y', K(8)]]));
  assert.deepEqual(p.order, ['a', 'b']);
  assert.equal(p.slot.has('y'), false);
});

test('graph: textures of a kind share a slot when their uses do not overlap', () => {
  // A post-effect chain: hdr -> bloom -> blur -> tone; bloom is done before blur2 begins.
  const kinds = new Map([['hdr', K(64)], ['bloom', K(32)], ['blur', K(32)], ['blur2', K(32)]]);
  const p = plan([
    { name: 'scene', reads: [], writes: ['hdr'] },
    { name: 'bright', reads: ['hdr'], writes: ['bloom'] },
    { name: 'blurx', reads: ['bloom'], writes: ['blur'] },
    { name: 'blury', reads: ['blur'], writes: ['blur2'] },
    { name: 'tone', reads: ['hdr', 'blur2'], writes: ['out'] },
  ], ['out'], kinds);
  assert.deepEqual(p.order, ['scene', 'bright', 'blurx', 'blury', 'tone']);
  assert.equal(p.slot.get('blur2'), p.slot.get('bloom'), 'blur2 takes the slot bloom left');
  assert.notEqual(p.slot.get('blur'), p.slot.get('bloom'));
  assert.notEqual(p.slot.get('hdr'), p.slot.get('bloom'), 'another kind never shares');
  assert.equal(p.slots.length, 3);
});

test('graph: the same graph gives the same plan; mistakes are said', () => {
  const passes = [{ name: 'b', reads: ['x'], writes: ['out'] }, { name: 'a', reads: [], writes: ['x'] }];
  const kinds = new Map([['x', K(4)]]);
  assert.deepEqual(plan(passes, ['out'], kinds), plan(passes, ['out'], kinds));
  assert.throws(() => plan([{ name: 'a', reads: [], writes: ['x'] }, { name: 'b', reads: [], writes: ['x'] }], ['x'], kinds), /written by a and b/);
  assert.throws(() => plan([{ name: 'a', reads: ['y'], writes: ['x'] }, { name: 'b', reads: ['x'], writes: ['y'] }], ['x'], new Map([['x', K(4)], ['y', K(4)]])), /cycle/);
  assert.throws(() => plan([{ name: 'a', reads: ['x'], writes: ['out'] }], ['out'], kinds), /reads x, which nothing writes/);
  assert.throws(() => plan([], ['out'], kinds), /nothing writes out/);
});

test('graph: post effects (web/post.ts) put the glow chain between the main pass and the frame', async () => {
  const { postPasses, postKinds } = await import('../web/post.ts');
  const own = [{ name: 'shadow', reads: [], writes: ['shadow'] }, { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'frame'] }];
  const kinds = postKinds(new Map([['shadow', K(2048, 'depth32float')], ['color', K(640, 'bgra8unorm', 4)], ['depth', K(640, 'depth24plus', 4)]]), 640, 640);
  const p = plan(postPasses(own), ['frame'], kinds);
  assert.deepEqual(p.order, ['shadow', 'main', 'bright', 'down2', 'down3', 'down4', 'up3', 'up2', 'up1', 'tone']);
  // The main pass draws into a multisampled linear-light target, resolved into `hdr`.
  assert.deepEqual(kinds.get('color'), K(640, 'rgba16float', 4));
  assert.deepEqual(kinds.get('hdr'), K(640));
  assert.deepEqual([1, 2, 3, 4].map((k) => kinds.get(`d${k}`)!.w), [320, 160, 80, 40]);
  // A level and the one coming back up at its size are both alive in the pass between them.
  assert.notEqual(p.slot.get('d1'), p.slot.get('u1'));
  // The renderer's own list is left as it was.
  assert.deepEqual(own[1].writes, ['color', 'depth', 'frame']);
});

test('graph: ambient occlusion (sky ao) reads the main pass\'s depth; alone it leaves the glow chain out', async () => {
  const { postPasses, postKinds } = await import('../web/post.ts');
  const own = [{ name: 'shadow', reads: [], writes: ['shadow'] }, { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'frame'] }];
  const base = new Map([['shadow', K(2048, 'depth32float')], ['color', K(640, 'bgra8unorm', 4)], ['depth', K(640, 'depth24plus', 4)]]);
  const kinds = postKinds(base, 640, 640, false, true);
  const p = plan(postPasses(own, false, true), ['frame'], kinds);
  assert.deepEqual(p.order, ['shadow', 'main', 'ao', 'blur', 'tone']);
  assert.deepEqual([kinds.get('o1'), kinds.get('o2')], [K(320, 'r8unorm'), K(320, 'r8unorm')]);
  assert.ok(!kinds.has('d1') && !kinds.has('u1'), 'no glow textures');
  // `u1` has no kind, so tone's read of it is of an imported texture (the part binds a black stand-in).
  assert.ok(!p.slot.has('u1'));
  // The depth is alive until the blur, which reads it to keep edges; the blur's output cannot take the occlusion's slot.
  assert.notEqual(p.slot.get('o1'), p.slot.get('o2'));
  // Both effects: the glow chain, then the occlusion, then tone.
  const both = plan(postPasses(own, true, true), ['frame'], postKinds(base, 640, 640, true, true));
  assert.deepEqual(both.order, ['shadow', 'main', 'bright', 'down2', 'down3', 'down4', 'up3', 'up2', 'up1', 'ao', 'blur', 'tone']);
  // Glow alone, as before: tone reads `o2`, which has no kind (a white stand-in).
  assert.ok(!plan(postPasses(own), ['frame'], postKinds(base, 640, 640)).slot.has('o2'));
});

test('graph: post effects change the renderer\'s own main shader, and say so if it no longer has the lines', async () => {
  const { readFileSync } = await import('node:fs');
  const { linearMain } = await import('../web/post.ts');
  const main = /const MAIN = `([^`]*)`;/.exec(readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8'))![1];
  const out = linearMain(main);
  // Metallic-roughness materials leave tone mapping to the pass `tone`; the plain material is written in linear light with alpha 0.
  assert.doesNotMatch(out, /pow\(neutral\(linear\)/);
  assert.match(out, /return vec4f\(mix\(linear, pow\(frame\.sky\.rgb, vec3f\(2\.2\)\), fog\), 1\.0\);/);
  assert.match(out, /return vec4f\(pow\(mix\(c, frame\.sky\.rgb, fog\), vec3f\(2\.2\)\), 0\.0\);/);
  assert.throws(() => linearMain(main.replace('neutral(linear)', 'linear')), /no longer has/);
});
