// The kept index of solids and the index of triggers (src/sim.ts, 2026-12-03): what they find
// must be what looking at every pair finds. The reference here compares every trigger with every
// entity it names, as step() did before the index, and the triggers' answer must be the same set
// of touching pairs after every tick, with the events of a tick in trigger id, then target id order.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crowd } from '../bench/crowd.ts';
import '../src/run.ts'; // the parts: nav, round, rules
import { parseScene, serialize } from '../src/scene.ts';
import { buildIndex, hash, meets, overlap, parseInput, probe, step } from '../src/sim.ts';
import type { InputScript } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const ex = (f: string): string => fileURLToPath(new URL(`../examples/${f}`, import.meta.url));
const fixture = (f: string): string => fileURLToPath(new URL(`fixtures/${f}`, import.meta.url));

/** Every trigger against every entity its target names: the `trigger:other` keys of those that touch. */
function reference(w: World): string[] {
  const out: string[] = [];
  const shaped = !!(w.comps.get('round')?.size || w.comps.get('poly')?.size);
  for (const t of w.query('trigger', 'pos', 'box')) {
    for (const o of w.match(w.get(t, 'trigger')!.target as string)) {
      if (o === t || !w.has(o, 'pos') || !w.has(o, 'box')) continue;
      const touching = shaped ? meets(w, t, o) : overlap(w.get(t, 'pos')!, w.get(t, 'box')!, w.get(o, 'pos')!, w.get(o, 'box')!);
      if (touching) out.push(`${w.names[t]}:${w.names[o]}`);
    }
  }
  return out.sort();
}

/**
 * Steps `w` for `ticks` ticks. After each: w.overlaps is the reference, and the trigger events
 * of that tick go by trigger id, then target id, each of a pair still touching or one of them gone.
 * Returns how many trigger events there were.
 */
function follow(w: World, ticks: number, label: string, script?: InputScript): number {
  const names = new Set(w.query('trigger').map((t) => w.get(t, 'trigger')!.event as string));
  let events = 0;
  for (let i = 0; i < ticks; i++) {
    const idOf = new Map<string, number>();
    w.names.forEach((n, id) => { if (n !== null) idOf.set(n, id); });
    const heard = w.events.length;
    step(w, script);
    assert.deepEqual([...w.overlaps].sort(), reference(w), `${label}: tick ${w.tick}`);
    const fresh = w.events.slice(heard).filter((e) => names.has(e.name) && idOf.has(e.a) && idOf.has(e.b));
    for (let k = 1; k < fresh.length; k++) {
      const [a0, b0, a1, b1] = [idOf.get(fresh[k - 1].a)!, idOf.get(fresh[k - 1].b)!, idOf.get(fresh[k].a)!, idOf.get(fresh[k].b)!];
      assert.ok(a0 < a1 || (a0 === a1 && b0 < b1), `${label}: tick ${w.tick}: ${fresh[k - 1].a}/${fresh[k - 1].b} came before ${fresh[k].a}/${fresh[k].b}`);
    }
    for (const e of fresh) assert.ok(w.overlaps.has(`${e.a}:${e.b}`) || !w.ids.has(e.a) || !w.ids.has(e.b), `${label}: tick ${w.tick}: event ${e.a}:${e.b} with no pair`);
    events += fresh.length;
  }
  return events;
}

test('triggers: moving triggers looking for a tag, and many triggers waiting for one thing, find what every pair would', () => {
  assert.ok(follow(crowd(600, 'swarm'), 120, 'swarm 600') > 0);
  assert.ok(follow(crowd(2000, 'coins'), 300, 'coins 2000') > 0);
});

// Targets by name and by tag; the hero is waited for by two triggers; triggers that take
// themselves or what they met away; and things that jump 5 units a tick (pace, no script),
// so that each tick they are in other cells of the index.
const MIXED = `world hz=60
entity hero
  pos 0 0
  box 1 1
  vel 0 0
  pace x 0 40 300
  tag runner
entity ghost
  pos 1 5
  box 1 1
  vel 0 0
  pace x 0 37 240
  tag runner
entity drifter
  pos 30 -6
  box 0.5 20
  vel 0 0
  pace x -4 44 180
entity bell
  pos 8 0
  box 3 2
  trigger hero ping
entity zone
  pos 7 -1
  box 6 8
  trigger #runner zone
entity coin1
  pos 10.5 0
  box 1 1
  trigger hero got despawn-self
entity coin2
  pos 19.6 0.5
  box 1 1
  trigger hero got despawn-self
entity mine
  pos 33 5
  box 2 2
  trigger #runner boom despawn-other
entity sweep
  pos 0 -8
  box 3 30
  vel 0 0
  pace x 0 40 120
  trigger drifter swept
entity net
  pos 20 -8
  box 4 30
  trigger #runner caught
`;

test('triggers: names and tags, one thing waited for twice, despawn-self and despawn-other, things that jump cells', () => {
  const w = parseScene(MIXED).world;
  const n = follow(w, 400, 'mixed');
  assert.ok(n > 10, `${n} trigger events`);
  const seen = new Set(w.events.map((e) => e.name));
  for (const e of ['ping', 'zone', 'got', 'boom', 'swept', 'caught']) assert.ok(seen.has(e), `no '${e}' event`);
  assert.ok(!w.ids.has('coin1') && !w.ids.has('ghost'), 'despawn-self and despawn-other took them away');
});

test('triggers: outlines that turn through a trigger (round, poly) are met as meets() says', () => {
  // As tests/alloc.test.ts has it, the blade turns below the hero's feet; raised, it sweeps through them.
  const text = readFileSync(fixture('shaped-solids.kiln'), 'utf8');
  follow(parseScene(text).world, 300, 'shaped-solids');
  const w = parseScene(text.replace('pos 0 -1 12', 'pos 0 0.3 12')).world;
  follow(w, 600, 'shaped-solids, blade raised');
  assert.ok(w.events.some((e) => e.name === 'brushed'), 'the blade never brushed the hero');
});

// Boxes with no width or no height, on the edges of the index's 4-unit cells.
const EDGES = `world hz=60
entity t1
  pos 4 0
  box 0 1
  trigger a1 hit
entity a1
  pos 3 0
  box 2 1
entity t2
  pos 7 4
  box 2 1
  trigger a2 hit
entity a2
  pos 8 4
  box 0 1
entity t3
  pos 12 8
  box 0 0
  trigger a3 hit
entity a3
  pos 12 8
  box 0 0
entity t4
  pos 16 12
  box 0 1
  trigger a4 hit
entity a4
  pos 16 12
  box 0 1
entity t5
  pos -4 0
  box 0 1
  trigger a5 hit
entity a5
  pos -5 0
  box 2 1
entity t6
  pos 18 14
  box 2 2
  trigger a6 hit
entity a6
  pos 20 14
  box 0 1
entity t7
  pos 24 16
  box 1 0
  trigger a7 hit
entity a7
  pos 24 15
  box 1 2
entity t8
  pos -8 -8
  box 0 4
  trigger a8 hit
entity a8
  pos -16.5 -8
  box 1 1
  vel 0 0
  pace x -16.5 0 240
`;

test('triggers: boxes of no size on the edges of the cells meet as every pair compared would', () => {
  const w = parseScene(EDGES).world;
  follow(w, 1, 'edges');
  // Those that overlap by the rule of overlap() (a box of no width inside one that has some),
  // and not those where both have none along an axis or only their edges touch.
  assert.deepEqual(w.events.filter((e) => e.name === 'hit').map((e) => e.a).sort(), ['t1', 't2', 't5', 't7']);
  // a8 jumps 4 units a tick, across the line of no width t8 stands on at a cell's edge.
  const n = follow(w, 120, 'edges moving');
  assert.ok(n > 0 && w.events.some((e) => e.a === 't8'), 'a8 never met t8');
});

test('triggers: a pair from a saved state is let go when the two part, and meets again', () => {
  // The key comes in with the scene text: this process has never made it itself.
  const text = `world hz=60
entity gate
  pos 0 0
  box 2 2
  trigger walker passed
entity walker
  pos 1 0
  box 1 1
  vel 0 0
  pace x 1 12 30
state overlaps=gate:walker
`;
  const w = parseScene(text).world;
  assert.deepEqual([...w.overlaps], ['gate:walker']);
  step(w);
  assert.equal(w.events.length, 0, 'still touching, as the saved state says: no new event');
  assert.ok(w.overlaps.has('gate:walker'));
  let parted = -1, again = -1;
  for (let i = 0; i < 60 && again < 0; i++) {
    step(w);
    assert.deepEqual([...w.overlaps].sort(), reference(w), `tick ${w.tick}`);
    if (parted < 0 && !w.overlaps.has('gate:walker')) parted = w.tick;
    if (w.events.some((e) => e.name === 'passed')) again = w.tick;
  }
  assert.ok(parted > 0, 'the key was never let go');
  assert.ok(again > parted, `no event when they met again (parted at ${parted})`);
  assert.equal(w.events.length, 1);
});

test('triggers: a run saved and read back every tick goes as the run that is not', () => {
  for (const name of ['garden', 'gauntlet', 'bounce']) {
    const text = readFileSync(ex(`${name}.kiln`), 'utf8');
    const script = parseInput(readFileSync(ex(`${name}.input`), 'utf8'));
    const whole = parseScene(text).world;
    let cut = parseScene(text).world;
    for (let i = 0; i < 300; i++) {
      step(whole, script);
      cut = parseScene(serialize(cut)).world;
      step(cut, script);
      assert.equal(hash(cut), hash(whole), `${name}: tick ${whole.tick}`);
    }
    assert.ok(whole.events.length > 0, `${name}: nothing happened`);
  }
});

test('index: the cells run along z on a 3D floor and along y in 2D', () => {
  const floor = crowd(200, 'floor3d');
  assert.equal(buildIndex(floor, floor.query('solid', 'pos', 'box')).ax, 2);
  const flat = crowd(200, 'statics');
  assert.equal(buildIndex(flat, flat.query('solid', 'pos', 'box')).ax, 1);
});

test('index: a platform that moves among solids that do not is not a reason to make the index anew', () => {
  const w = crowd(500, 'statics');
  for (const k of Object.keys(probe.n) as (keyof typeof probe.n)[]) probe.n[k] = 0;
  step(w);
  const first = probe.n.rebuilt;
  assert.ok(first >= 1);
  for (let i = 0; i < 120; i++) step(w);
  assert.equal(probe.n.rebuilt, first, 'made anew while no entity came or went');
  assert.ok(probe.n.moved >= 120, `the platform moved in the index ${probe.n.moved} times`);
});

test('crowd scenes end where they always have (the index changes how, not what)', () => {
  // The same with the code before the kept index (3119dbf^), and so the big ones:
  // statics 10000 b4a42544, floor3d 4000 9e0a6ca4, coins 10000 fd8a452a, swarm 4000 176c0727 (300 ticks).
  const want = { statics: [1000, '56f1808c'], floor3d: [400, '7151a6b7'], coins: [1000, '10632037'], swarm: [400, '79c788ac'] } as const;
  for (const [kind, [count, h]] of Object.entries(want) as [keyof typeof want, (typeof want)[keyof typeof want]][]) {
    const w = crowd(count, kind);
    for (let i = 0; i < 300; i++) step(w);
    assert.equal(hash(w), h, `${kind} ${count}`);
  }
});
