// Commands by name with a log that undoes them, and the state read as plain data (src/edit.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Edits, state } from '../src/edit.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';

const SCENE = 'world hz=60\nentity hero\n  pos 0 0\n  box 1 1\n  vel 3 0\n  tag player\nentity wall\n  pos 6 0\n  box 1 1\n  solid\n';

test('edit: set, spawn, drop and despawn by name; every one undone gives the world it had back', () => {
  const w = parseScene(SCENE).world, at0 = serialize(w), log = new Edits();
  assert.equal(log.apply(w, { op: 'set', name: 'hero', comp: 'vel', values: { x: -2 } }), '');
  assert.equal(state(w, { ref: 'hero', comps: ['vel'] }).entities[0].comps.vel.x, '-2');
  assert.equal(log.apply(w, { op: 'spawn', name: 'coin', comps: { pos: { x: 3, y: 0 }, box: { w: 0.5, h: 0.5 }, trigger: { target: 'hero', event: 'got' } } }), '');
  assert.deepEqual(state(w, { ref: 'coin', comps: ['pos'] }).entities[0].comps.pos, { x: '3', y: '0', z: '0' });
  assert.equal(log.apply(w, { op: 'drop', name: 'wall', comp: 'solid' }), '');
  assert.equal(log.apply(w, { op: 'despawn', name: 'hero' }), '');
  assert.equal(w.ids.has('hero'), false);
  assert.equal(log.text().split('\n').length, 5);
  while (log.undo(w));
  assert.equal(serialize(w), at0, 'back to the scene as it was');
});

test('edit: a command the scene would refuse changes nothing and says why with the scene\'s code', () => {
  const w = parseScene(SCENE).world, at0 = serialize(w), log = new Edits();
  assert.match(log.apply(w, { op: 'set', name: 'hero', comp: 'pace', values: { axis: 'q', min: 0, max: 1, speed: 1 } }), /^E K104 /);
  assert.match(log.apply(w, { op: 'set', name: 'ghost', comp: 'vel', values: { x: 1 } }), /^E K152 /);
  assert.match(log.apply(w, { op: 'spawn', name: 'hero' }), /^E K101 /);
  assert.match(log.apply(w, { op: 'spawn', name: 'rock', comps: { box: { w: 'big' } } }), /^E K104 /);
  assert.match(log.apply(w, { op: 'set', name: 'hero', comp: 'velocity', values: {} }), /^E K102 /);
  assert.equal(serialize(w), at0);
  assert.equal(log.log.length, 0);
});

test('edit: a log replayed on the same scene gives the same world, and the same run after it', () => {
  const a = parseScene(SCENE).world, log = new Edits();
  log.apply(a, { op: 'set', name: 'hero', comp: 'vel', values: { x: 5 } });
  log.apply(a, { op: 'spawn', name: 'crate', comps: { pos: { x: 3, y: 0 }, box: { w: 1, h: 1 }, solid: {}, push: {} } });
  const b = parseScene(SCENE).world;
  assert.deepEqual(new Edits().replay(b, log.text()), []);
  assert.equal(serialize(b), serialize(a));
  for (let i = 0; i < 120; i++) { step(a); step(b); }
  assert.equal(hash(a), hash(b));
  assert.deepEqual(state(a, { ref: '#player' }).entities.map((e) => e.name), ['hero']);
});
