// A trigger says who leaves it (its field `exit`, the part `exit`; Godot's body_exited, Unity's OnTriggerExit): the event is
// emitted once for each that was in and no longer is, however it left: walked, teleported, despawned, or no longer what the
// trigger waits for. A state saved, copied or written as text while something is inside goes on alike.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from '../src/build.ts';
import { command } from '../src/commands.ts';
import { restore, save } from '../src/net.ts';
import '../src/run.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { cloneWorld } from '../src/solve.ts';
import { pack, unpack } from '../src/solvethreads.ts';
import type { World } from '../src/world.ts';

const F = 65536, ZONE = 'entity zone\n  pos 5 0\n  box 3 3\n  trigger #m in exit=out\n';
const mover = (name: string, x: number, vel = 'vel 6'): string => `entity ${name}\n  pos ${x} 1\n  box 1 1\n  ${vel}\n  tag m\n`;
type Act = (w: World, t: number) => void;
const go = (w: World, ticks: number, act?: Act): World => { for (let t = 0; t < ticks; t++) { act?.(w, w.tick); step(w); } return w; };
const run = (text: string, ticks: number, act?: Act): World => go(parseScene(text).world, ticks, act);
const said = (w: World): string[] => w.events.map((e) => `${e.tick} ${e.name} ${e.a} ${e.b}`);
const at = (w: World, n: string): Record<string, number> => w.get(w.ids.get(n)!, 'pos') as Record<string, number>;

test('exit: said once as each one leaves, with who left; without the field nothing more is said', () => {
  // At 0.1 a tick from 0, its right side passes 5 at tick 41 and its left side stands at 8 at tick 80.
  assert.deepEqual(said(run(ZONE + mover('a', 0) + mover('b', 1), 200)), ['31 in zone b', '41 in zone a', '70 out zone b', '80 out zone a']);
  assert.deepEqual(said(run(ZONE.replace(' exit=out', '') + mover('a', 0), 200)), ['41 in zone a']);
  // In and out again, twice.
  assert.deepEqual(said(run(ZONE + mover('a', 0, 'vel\n  pace x 3 5 12'), 55)).map((e) => e.split(' ')[1]), ['in', 'out', 'in', 'out']);
});

test('exit: a teleport leaves, one through the trigger between two ticks is not seen, one from trigger to trigger leaves before it comes in', () => {
  const two = `${ZONE}entity next\n  pos 20 0\n  box 3 3\n  trigger #m in exit=out\n${mover('a', 6, 'vel')}`;
  assert.deepEqual(said(run(two, 20, (w, t) => { if (t === 10) at(w, 'a').x = 21 * F; if (t === 15) at(w, 'a').x = 40 * F; })), ['1 in zone a', '11 out zone a', '11 in next a', '16 out next a']);
  assert.deepEqual(said(run(two, 20, (w, t) => { if (t === 10) { at(w, 'a').x = 21 * F; at(w, 'a').x = 6 * F; } })), ['1 in zone a']);
  // Of several in one tick: by the trigger's id, then by theirs, not in the order they came in.
  const many = ZONE + `entity z2\n  pos 5 0\n  box 9 3\n  trigger #m in exit=out\n` + mover('a', 0, 'vel') + mover('b', 0, 'vel') + mover('c', 0, 'vel');
  const w = run(many, 30, (v, t) => { for (const [n, when] of [['c', 2], ['a', 4], ['b', 6]] as const) if (t === when) at(v, n).x = 6 * F; if (t === 20) for (const n of ['b', 'c', 'a']) at(v, n).x = 0; });
  assert.deepEqual(said(w).filter((e) => e.includes(' out ')), ['21 out zone a', '21 out zone b', '21 out zone c', '21 out z2 a', '21 out z2 b', '21 out z2 c']);
});

test('exit: what is despawned has left, by an action, a script or the trigger itself; a trigger that goes says nothing', () => {
  const still = mover('a', 6, 'vel');
  assert.deepEqual(said(run(ZONE + still, 20, (w, t) => { if (t === 10) w.despawn(w.ids.get('a')!); })), ['1 in zone a', '10 out zone a']);
  // Caught and despawned in the tick it came in: in, then out, and a tally hears both that tick.
  const eats = ZONE.replace('in exit', 'in despawn-other exit') + still + 'entity n\n  tally out\nentity i\n  tally in\n';
  const w = run(eats, 1);
  assert.deepEqual(said(w), ['1 in zone a', '1 out zone a']);
  assert.deepEqual([w.get(w.ids.get('n')!, 'tally')!.n, w.get(w.ids.get('i')!, 'tally')!.n], [1, 1]);
  assert.deepEqual(said(run(ZONE + still, 20, (v, t) => { if (t === 10) v.despawn(v.ids.get('zone')!); })), ['1 in zone a']);
  // A `when` answers it, and what it does is done the same tick.
  const door = run(`${ZONE}${mover('a', 6)}entity door\n  pos 0 0\n  box 1 1\n  solid\nentity rule\n  when out despawn:door\n`, 60);
  assert.equal(door.ids.has('door'), false);
});

test('exit: one that loses the tag or the box it was met by has left; put back by reset it has left if that took it out', () => {
  const still = mover('a', 6, 'vel');
  assert.deepEqual(said(run(ZONE + still, 20, (w, t) => { if (t === 10) (w.get(w.ids.get('a')!, 'tag') as Record<string, string>).name = 'x'; })), ['1 in zone a', '11 out zone a']);
  assert.deepEqual(said(run(ZONE + still, 20, (w, t) => { if (t === 10) w.drop(w.ids.get('a')!, 'box'); })), ['1 in zone a', '11 out zone a']);
  const reset = (what: string, x: number): string[] => said(run(`${ZONE}${mover('a', x)}entity rule\n  timer 1 back reset:${what}\n`, 100)).filter((e) => !e.includes('back'));
  // From 0 it is in at 41; put back at tick 60 it leaves, and comes in again 41 ticks later.
  assert.deepEqual(reset('a', 0).slice(0, 2), ['41 in zone a', '61 out zone a']);
  // Begun inside and put back inside it never left: nothing is said, and it does not come in twice.
  assert.deepEqual(said(run(`${ZONE}${still}entity rule\n  timer 1 back reset:a\n`, 100)).filter((e) => !e.includes('back')), ['1 in zone a']);
  // When all is put back the scene begins again: nothing left it.
  assert.deepEqual(reset('all', 0).filter((e) => e.includes('out')), []);
});

test('exit: a run saved while one is inside goes on alike: rolled back, copied for a search or a thread, and written as text', () => {
  const text = ZONE + mover('a', 0) + mover('b', 1) + mover('c', 0.5) + 'entity n\n  tally out\n', whole = run(text, 120), late = said(whole).filter((e) => +e.split(' ')[0] > 60);
  assert.deepEqual(late, ['70 out zone b', '75 out zone c', '80 out zone a']);
  const half = (): World => run(text, 60), on = (w: World): void => { go(w, 60); assert.deepEqual(said(w).filter((e) => +e.split(' ')[0] > 60), late); assert.equal(hash(w), hash(whole)); };
  const back = half(), snap = save(back);
  go(back, 60); restore(back, snap); on(back);
  on(cloneWorld(half()));
  on(unpack(pack(half())!, half()));
  on(parseScene(serialize(half())).world);
});

test('exit: an expect waits for it, solve finds a way to it, and check says what cannot work', async () => {
  const text = `${ZONE.replace('#m', 'hero')}entity hero\n  pos 0 1\n  box 1 1\n  vel\n  ctrl 6\nexpect event out of hero by 300\n`;
  assert.equal((await command('solve', { scene: text, budget: 20 })).code, 0);
  const warn = (await command('check', { scene: `${ZONE.replace('in exit', 'in despawn-self exit')}${mover('a', 0)}entity n\n  when out emit:x\n  sound on=out:a.wav\n` })).text;
  assert.match(warn, /^W K388 .*trigger on 'zone' has exit=out, but it despawns itself/m);
  assert.doesNotMatch(warn, /nothing in the scene emits/);
});

test('exit: a built game carries it only when a trigger has it, and ends as headless does', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-exit-'));
  const sim = (name: string, text: string, script = ''): string => {
    writeFileSync(join(dir, 's.ts'), script || 'export default () => {};\n'); writeFileSync(join(dir, `${name}.kiln`), text);
    build(join(dir, `${name}.kiln`), join(dir, name));
    return ['sim', 'world'].map((f) => readFileSync(join(dir, name, `engine/src/${f}.js`), 'utf8')).join('');
  };
  const plain = ZONE.replace(' exit=out', '') + mover('a', 0);
  assert.doesNotMatch(sim('without', plain), /farewell|['"]exit['"]/);
  assert.match(sim('named', ZONE + mover('a', 0)), /farewell/);
  const from = (rel: string): Promise<any> => import(pathToFileURL(join(dir, 'named/engine/src', rel)).href), scene = await from('scene.js'), built = await from('sim.js');
  const w = scene.parseScene(ZONE + mover('a', 0)).world;
  for (let t = 0; t < 120; t++) built.step(w);
  assert.deepEqual(said(w), ['41 in zone a', '80 out zone a']);
  assert.equal(built.hash(w), hash(run(ZONE + mover('a', 0), 120)));
  assert.match(sim('fourth', plain.replace('trigger #m in', 'trigger #m in none out')), /farewell/);
});
