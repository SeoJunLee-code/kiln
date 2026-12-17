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
  // The main pass also writes the share of its light that is ambient, multisampled as its color and resolved, for tone to occlude.
  assert.deepEqual(postPasses(own, false, true).find((x) => x.name === 'main')!.writes, ['color', 'depth', 'hdr', 'ambient', 'share']);
  assert.deepEqual([kinds.get('ambient'), kinds.get('share')], [K(640, 'r8unorm', 4), K(640, 'r8unorm')]);
  assert.ok(p.slot.has('share') && p.slot.get('share') !== p.slot.get('o2'));
  // Both effects: the glow chain, then the occlusion, then tone.
  const both = plan(postPasses(own, true, true), ['frame'], postKinds(base, 640, 640, true, true));
  assert.deepEqual(both.order, ['shadow', 'main', 'bright', 'down2', 'down3', 'down4', 'up3', 'up2', 'up1', 'ao', 'blur', 'tone']);
  // Glow alone, as before: tone reads `o2` and `share`, which have no kind (white and black stand-ins), and the main pass writes one target.
  const glow = plan(postPasses(own), ['frame'], postKinds(base, 640, 640));
  assert.ok(!glow.slot.has('o2') && !glow.slot.has('share') && !glow.slot.has('ambient'));
});

test('graph: temporal upscaling (sky taa) draws the main pass at its share and rebuilds the frame before glow and tone', async () => {
  const { postPasses, postKinds } = await import('../web/post.ts');
  const own = [{ name: 'shadow', reads: [], writes: ['shadow'] }, { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'frame'] }];
  const base = new Map([['shadow', K(2048, 'depth32float')], ['color', K(640, 'bgra8unorm', 4)], ['depth', K(640, 'depth24plus', 4)]]);
  const kinds = postKinds(base, 640, 640, true, true, 0.5);
  const p = plan(postPasses(own, true, true, true), ['frame'], kinds);
  assert.deepEqual(p.order, ['shadow', 'main', 'taa', 'bright', 'down2', 'down3', 'down4', 'up3', 'up2', 'up1', 'ao', 'blur', 'tone']);
  // The main pass, its depth and the occlusion at the share drawn; the glow from the rebuilt frame, at half the whole.
  assert.deepEqual([kinds.get('color'), kinds.get('depth'), kinds.get('hdr')], [K(320, 'rgba16float', 4), K(320, 'depth24plus', 4), K(320)]);
  assert.equal(kinds.get('o1')!.w, 160);
  assert.equal(kinds.get('d1')!.w, 320);
  // `t`, the rebuilt frame, is the part's own (kept from frame to frame): no slot, and glow and tone read it.
  assert.ok(!p.slot.has('t'));
  const passes = postPasses(own, true, false, true);
  assert.deepEqual(passes.find((x) => x.name === 'bright')!.reads, ['t']);
  assert.deepEqual(passes.find((x) => x.name === 'tone')!.reads, ['t', 'u1', 'o2', 'share']);
  // Alone: upscaling then tone.
  assert.deepEqual(plan(postPasses(own, false, false, true), ['frame'], postKinds(base, 640, 640, false, false, 1, true)).order, ['shadow', 'main', 'taa', 'tone']);
  // The main pass also writes how far each surface moved (multisampled, resolved into `motion`), which `taa` reads.
  assert.deepEqual(passes.find((x) => x.name === 'main')!.writes, ['color', 'depth', 'hdr', 'moved', 'motion']);
  assert.deepEqual(passes.find((x) => x.name === 'taa')!.reads, ['hdr', 'depth', 'motion']);
  const moving = postKinds(base, 640, 640, false, false, 0.5, true);
  assert.deepEqual([moving.get('moved'), moving.get('motion')], [K(320, 'rg16float', 4), K(320, 'rg16float')]);
  assert.ok(!kinds.has('motion'));
});

test('graph: temporal upscaling\'s matrices and sample places', async () => {
  const { invert, halton } = await import('../web/post.ts');
  const m = [2, 0, 0, 0, 0, 1.5, 0, 0, 0, 0, -1.001, -1, 0.3, -0.2, -0.2, 1];
  const i = invert(m);
  // m times its inverse is the identity (by columns).
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    const v = [0, 1, 2, 3].reduce((s, k) => s + m[k * 4 + r] * i[c * 4 + k], 0);
    assert.ok(Math.abs(v - +(r === c)) < 1e-9, `(${r}, ${c}) = ${v}`);
  }
  assert.deepEqual([1, 2, 3, 4].map((n) => halton(n, 2)), [0.5, 0.25, 0.75, 0.125]);
  assert.deepEqual([1, 2, 3].map((n) => +halton(n, 3).toFixed(4)), [0.3333, 0.6667, 0.1111]);
});

test('graph: post effects change the renderer\'s own main shader, and say so if it no longer has the lines', async () => {
  const { readFileSync } = await import('node:fs');
  const { linearMain } = await import('../web/post.ts');
  const gpu = readFileSync(new URL('../web/gpu.ts', import.meta.url), 'utf8');
  const main = /const MAIN = (?:\/\*shader\*\/ )?`([^`]*)`;/.exec(gpu)![1].replace('${FRAME}', /const FRAME = (?:\/\*shader\*\/ )?`([^`]*)`;/.exec(gpu)![1].replace('${MAX_LAMPS}', '8'));
  const out = linearMain(main);
  // Metallic-roughness materials leave tone mapping to the pass `tone`; the plain material is written in linear light with alpha 0.
  assert.doesNotMatch(out, /pow\(neutral\(linear\)/);
  assert.match(out, /return vec4f\(mix\(linear, pow\(haze, vec3f\(2\.2\)\), fog\), 1\.0\);/);
  assert.match(out, /return vec4f\(pow\(mix\(c, haze, fog\), vec3f\(2\.2\)\), 0\.0\);/);
  // Temporal upscaling moves the samples by frame.count.zw (0 without it).
  assert.match(out, /o\.clip = vec4f\(o\.clip\.xy \+ frame\.count\.zw \* o\.clip\.w, o\.clip\.zw\);/);
  assert.throws(() => linearMain(main.replace('neutral(linear)', 'linear')), /no longer has/);
  assert.doesNotMatch(out, /Lit/);
  // With occlusion both ends also return the share of their light that is ambient (after fog), at location 1;
  // the plain material's is of its constant term, before the gamma.
  const ao = linearMain(main, true);
  assert.match(ao, /front: bool\) -> Lit \{/);
  assert.match(ao, /struct Lit \{ @location\(0\) light: vec4f, @location\(1\) ambient: vec4f \}/);
  assert.match(ao, /let l = mix\(linear, pow\(haze, vec3f\(2\.2\)\), fog\);\n  return Lit\(vec4f\(l, 1\.0\), vec4f\(dot\(ambient \* frame\.sky\.a \* \(1\.0 - fog\), Y\)/);
  assert.match(ao, /let l = mix\(c, haze, fog\);\n  return Lit\(vec4f\(pow\(l, vec3f\(2\.2\)\), 0\.0\), vec4f\(dot\(f\.color \* 0\.30 \* frame\.sky\.a/);
  assert.doesNotMatch(ao, /-> @location\(0\) vec4f \{\n  let base/);
  assert.throws(() => linearMain(main.replace('vec3f(0.30 + ', 'vec3f(0.25 + '), true), /no longer has/);
  // With the motion (temporal upscaling) each end also returns how far the surface moved on screen, after the ambient share
  // if there is one, from the instance's matrix of the frame before (a third vertex buffer) and the camera's (`frame.was`).
  for (const [withAo, at] of [[false, 1], [true, 2]] as const) {
    const moved = linearMain(main, withAo, true);
    assert.match(moved, new RegExp(`@location\\(${at}\\) motion: vec4f \\}`));
    assert.equal(moved.match(/f\.now\.xy \/ f\.now\.w - f\.was\.xy \/ f\.was\.w/g)!.length, 2);
    assert.match(moved, /lamps: array<Lamp, \d+>, was: mat4x4f/);
    assert.match(moved, /@location\(11\) p3: vec4f/);
    assert.match(moved, /o\.now = o\.clip;\n  o\.was = frame\.was \* \(mat4x4f\(v\.p0, v\.p1, v\.p2, v\.p3\) \* vec4f\(v\.pos, 1\.0\)\);\n  o\.clip = vec4f\(o\.clip\.xy \+ frame\.count\.zw/);
  }
  assert.doesNotMatch(linearMain(main, true), /motion|frame\.was/);
});

test('graph: depth of field (sky dof, the part dof) blurs the light into `focus` after taa, before the glow and tone', async () => {
  const { postPasses, postKinds } = await import('../web/post.ts');
  const own = [{ name: 'shadow', reads: [], writes: ['shadow'] }, { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'frame'] }];
  const base = new Map([['shadow', K(2048, 'depth32float')], ['color', K(640, 'bgra8unorm', 4)], ['depth', K(640, 'depth24plus', 4)]]);
  // Alone: the main pass, dof reading its light and depth, tone reading what dof wrote.
  const alone = postPasses(own, false, false, false, true);
  assert.deepEqual(alone.slice(2), [{ name: 'dof', reads: ['hdr', 'depth'], writes: ['focus'] }, { name: 'tone', reads: ['focus', 'u1', 'o2', 'share'], writes: ['frame'] }]);
  const kinds = postKinds(base, 640, 480, false, false, 1, false, true);
  assert.deepEqual(plan(alone, ['frame'], kinds).order, ['shadow', 'main', 'dof', 'tone']);
  assert.deepEqual(kinds.get('focus'), { w: 640, h: 480, format: 'rgba16float', samples: 1 });
  // With glow and temporal upscaling: taa, then dof on its whole frame, then the glow chain from dof's light.
  const all = postPasses(own, true, false, true, true);
  const p = plan(all, ['frame'], postKinds(base, 640, 480, true, false, 0.5, true, true));
  assert.deepEqual(p.order, ['shadow', 'main', 'taa', 'dof', 'bright', 'down2', 'down3', 'down4', 'up3', 'up2', 'up1', 'tone']);
  assert.deepEqual([all.find((x) => x.name === 'dof')!.reads, all.find((x) => x.name === 'bright')!.reads], [['t', 'depth'], ['focus']]);
  // Without it nothing changes: no pass, no texture.
  assert.ok(!postPasses(own, true, true, true).some((x) => x.name === 'dof') && !postKinds(base, 640, 480).has('focus'));
});
