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
