// Gamepads in full (the part `pad`, src/pad.ts): the stick and triggers with their dead zone, quantised to hundredths
// on the page and recorded as input; actions bound to buttons and axes, changed while the game runs; rumble on events;
// a pad per player; the page's pause, restart and mute. The simulation reads only the recorded lines, so a replay is
// the same, and the hashes pinned here are what every OS must reach.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { bindings, makePad, padError, readPad, rumbleOf } from '../src/pad.ts';
import type { PadLike } from '../src/pad.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { INPUTS, hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const pad = (axes: number[] = [0, 0, 0, 0], pressed: number[] = [], values: Record<number, number> = {}): PadLike => ({
  axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) || (values[i] ?? 0) > 0.5, value: values[i] ?? +pressed.includes(i) })),
});
const FX = 65536;
const scene = (padLine = 'pad', more = '') => `world hz=10
entity hero
  pos 0 0
  box 1 1
  vel
  ctrl 4
  ${padLine}
${more}`;
const run = (text: string, input: string, ticks: number): World => {
  const w = parseScene(text).world, keys = parseInput(input);
  for (let t = 0; t < ticks; t++) step(w, keys);
  return w;
};
const check = async (text: string): Promise<string> => (await command('check', { scene: text })).text;

test('pad: the standard layout, and a map over it takes what it names and what it uses', () => {
  const std = bindings('');
  assert.deepEqual(std.filter(([a]) => a === 'a' || a === 'enter' || a === 'right'), [['right', '15'], ['right', '+0'], ['a', '0'], ['enter', '9']]);
  // a:2 moves jump to X; pause:9 takes Start from enter; left:- leaves left on nothing; sx:2,sy:3 walks by the right stick.
  const own = bindings('a:2,pause:9,left:-,sx:2,sy:-3');
  assert.deepEqual(own.slice(0, 4), [['a', '2'], ['pause', '9'], ['sx', '2'], ['sy', '-3']]);
  assert.ok(!own.some(([a]) => a === 'left') && !own.some(([a, s]) => a === 'a' && s === '0') && !own.some(([a]) => a === 'enter'));
  // A button a map gives to another action is that action's alone; an axis too.
  assert.ok(!bindings('b:0').some(([a, s]) => a === 'a' && s === '0'));
  const c = bindings('c:+0');
  assert.ok(!c.some(([a, s]) => a === 'right' && s === '+0') && c.some(([a, s]) => a === 'left' && s === '-0') && c.some(([a, s]) => a === 'sx' && s === '0'));
  // The stick's axes as a whole are not its ways past half way: sx:2 leaves the standard actions their axes.
  assert.ok(bindings('sx:1').some(([a, s]) => a === 'down' && s === '+1') && !bindings('sx:1').some(([a]) => a === 'sy'));
});

test('pad: the stick has a round dead zone and reaches 1 at most; the triggers have their own; values go to hundredths', () => {
  const v = (p: PadLike, dead = 0.2, map = '') => readPad(p, map, dead).v.slice(0, 2);
  assert.deepEqual(v(pad([0.15, -0.1])), [0, 0], 'inside the dead zone is rest');
  assert.deepEqual(v(pad([0.6, 0])), [0.5, 0], '(0.6 - 0.2) / 0.8');
  assert.deepEqual(v(pad([-0.6, 0])), [-0.5, 0]);
  assert.deepEqual(v(pad([1, 1])), [0.71, 0.71], 'a corner is no further than 1');
  assert.deepEqual(v(pad([0.123456, 0.9])), [0.12, 0.88], 'stretched by (0.908 - 0.2) / 0.8 / 0.908');
  assert.deepEqual(v(pad([0.6, 0]), 0), [0.6, 0], 'no dead zone');
  assert.deepEqual(readPad(pad([0, 0], [], { 6: 0.6, 7: 1 }), '', 0.2).v.slice(2), [0.5, 1], 'triggers are button values');
  assert.deepEqual(readPad(pad([0, 0], [], { 6: 0.1 }), '', 0.2).v.slice(2), [0, 0]);
  // The quantised value is exact as text: the line the page writes reads back to the same numbers.
  for (const x of [0.11, 0.29, 0.57, -0.83, 1]) assert.equal(Number(String(x)), x);
  // Remapped: the right stick walks, turned round on y.
  assert.deepEqual(v(pad([0, 0, 0.6, -0.6]), 0.2, 'sx:2,sy:-3'), [0.57, 0.57]);
  // A 3D view's turn: right is up there, so a stick to the right walks up.
  assert.deepEqual(readPad(pad([1, 0]), '', 0, (k) => ({ right: 'up', down: 'right', left: 'down', up: 'left' })[k]!).v.slice(0, 2), [0, -1]);
});

test('pad: actions come from buttons and from axes past half way, as a map binds them', () => {
  const on = (p: PadLike, map = '') => readPad(p, map, 0.2).on.sort();
  assert.deepEqual(on(pad([0.4, 0])), []);
  assert.deepEqual(on(pad([0.6, -0.7], [0])), ['a', 'right', 'up']);
  assert.deepEqual(on(pad([0, 0], [14, 1, 9])), ['b', 'enter', 'left']);
  assert.deepEqual(on(pad([0, 0], [0, 2, 9, 8]), 'a:2,pause:9,restart:8,c:0'), ['a', 'c', 'pause', 'restart']);
  assert.deepEqual(on(pad([0, 0, 0.9, 0]), 'right:+2'), ['right']);
});

test('pad: rumble entries, and what check says about a pad that is written wrong', async () => {
  assert.deepEqual(rumbleOf('hit:0.8:0.3,coin:0.2:0.05:0.6', 'coin'), [0.2, 0.6, 50]);
  assert.deepEqual(rumbleOf('hit:0.8:0.3', 'hit'), [0.8, 0.8, 300]);
  assert.equal(rumbleOf('hit:0.8:0.3', 'miss'), null);
  const ok = { map: 'a:2,pause:9,sx:2,sy:-3,lt:4,left:-', dead: 13107, rumble: 'hit:1:0.2', player: 1 };
  assert.equal(padError(ok, INPUTS), undefined);
  for (const [bad, said] of [
    [{ map: 'jump:2' }, /unknown action 'jump'/],
    [{ map: 'a' }, /must be ACTION:SOURCE/],
    [{ map: 'a:x' }, /'x' is not a source for a/],
    [{ map: 'lt:+4' }, /not a source for lt \(a button N/],
    [{ map: 'sx:+2' }, /not a source for sx \(an axis N or -N/],
    [{ dead: 65536 }, /dead must be 0 to below 1/],
    [{ rumble: 'hit:2:0.2' }, /rumble entry 'hit:2:0.2'/],
    [{ rumble: 'hit:0.5' }, /rumble entry/],
    [{ player: 0 }, /player must be 1 to 64/],
  ] as const) assert.match(padError({ ...ok, ...bad }, INPUTS) ?? '', said);
  const text = scene('pad map=jump:2 rumble=hit:0.5:0.1');
  assert.match(await check(text), /^W K350 scene pad on 'hero': map: unknown action 'jump'/m);
  assert.match(await check(scene('pad rumble=boom:0.5:0.1')), /^W K351 scene pad on 'hero' rumbles on 'boom', which nothing in the scene emits/m);
  assert.doesNotMatch(await check(scene('pad map=a:2,pause:9 dead=0.3 rumble=coin:0.5:0.1', 'entity coin\n  pos 3 0\n  box 1 1\n  trigger hero coin\n')), /K35[01]/);
});

test('pad: an input line holds the stick and triggers; the stick walks that share of the speed; it is state', () => {
  const keys = parseInput('2 pad 0.5 -0.25 0 1\n3 2:pad 0 0 0.5 0\n');
  assert.deepEqual(keys.get(2), [[`~1,${0.5 * FX},${-0.25 * FX},0,${FX}`, true]]);
  assert.deepEqual(keys.get(3), [['~2,0,0,32768,0', true]]);
  for (const bad of ['1 pad 0.5 0 0', '1 pad 1.5 0 0 0', '1 pad x 0 0 0', 'x pad 0 0 0 0']) {
    assert.throws(() => parseInput(bad), (e: Error) => /K200.*TICK pad SX SY LT RT/.test(e.message), bad);
  }
  // 4 units a second, at hz 10: a full key is 0.4 a tick; half the stick is 0.2, and a quarter up is -0.1.
  const w = run(scene(), '0 pad 0.5 -0.25 0 0.75\n', 1);
  const v = w.get(0, 'vel')!, p = w.get(0, 'pad')!;
  assert.deepEqual([v.x, v.y, p.sx, p.sy, p.lt, p.rt], [2 * FX, -1 * FX, FX / 2, -FX / 4, 0, 0.75 * FX]);
  // Held past half way the page also presses right; the stick still says how fast.
  const both = run(scene(), '0 pad 0.6 0 0 0\n0 right down\n', 1);
  assert.equal(both.get(0, 'vel')!.x, Math.round(0.6 * FX) * 4);
  // At rest the keys walk as before.
  assert.equal(run(scene(), '0 pad 0 0 0 0\n0 left down\n', 1).get(0, 'vel')!.x, -4 * FX);
  // Another player's pad leaves this one alone.
  assert.equal(run(scene(), '0 2:pad 1 0 0 0\n', 1).get(0, 'vel')!.x, 0);
  // Saved and loaded, the values come back, and so does the hash.
  const again = parseScene(serialize(w)).world;
  assert.equal(hash(again), hash(w));
  assert.equal(again.get(0, 'pad')!.rt, 0.75 * FX);
  // With a jump, the stick walks and does not jump (up past half way, a pressed action, does); plane=xz walks z.
  const plat = run(scene().replace('ctrl 4', 'ctrl 4 jump=8'), '0 pad -1 -1 0 0\n', 1).get(0, 'vel')!;
  assert.deepEqual([plat.x, plat.y], [-4 * FX, 0]);
  const flat = run(scene().replace('ctrl 4', 'ctrl 4 plane=xz'), '0 pad 0 1 0 0\n', 1).get(0, 'vel')!;
  assert.deepEqual([flat.y, flat.z], [0, 4 * FX]);
});

test('pad: what the page records from a pad replays to the same hash, the one every OS reaches', () => {
  // The page's side with a fake Gamepad API: the pad module asks it once a frame, presses actions and puts analog lines.
  const nav = globalThis.navigator as unknown as { getGamepads?: () => (PadLike | null)[] };
  const had = nav.getGamepads, hadDoc = (globalThis as { document?: unknown }).document;
  const clicks: string[] = [], felt: unknown[] = [];
  const one = pad(), two = pad();
  (one as { vibrationActuator: unknown }).vibrationActuator = { playEffect: (kind: string, o: unknown) => felt.push([kind, o]) };
  nav.getGamepads = () => [null, one, two];
  (globalThis as { document?: unknown }).document = { getElementById: (id: string) => ({ click: () => clicks.push(id) }) };
  try {
    const text = scene('pad map=a:2,pause:9,restart:8 rumble=coin:0.8:0.3', `entity two
  pos 5 5
  box 1 1
  vel
  ctrl 4 player=2
  pad player=2
entity coin
  pos 3 0
  box 1 1
  trigger hero coin despawn-self
`).replace('world hz=10', 'world hz=10 players=2');
    const w = parseScene(text).world, script = parseInput(''), log: string[] = [];
    const g = makePad({
      world: () => w,
      press: (k, d) => { log.push(`${w.tick} ${k} ${d ? 'down' : 'up'}`); for (const [t, e] of parseInput(log.at(-1)!)) script.set(t, [...(script.get(t) ?? []), ...e]); },
      put: (l) => { log.push(`${w.tick} ${l}`); for (const [t, e] of parseInput(log.at(-1)!)) script.set(t, [...(script.get(t) ?? []).filter((s) => s[0][0] !== '~' || s[0][1] !== e[0][0][1]), ...e]); },
      turn: (k) => k, stick: () => {}, wake: () => {},
    });
    // A frame as the page has it: the pads asked, a tick stepped, each new event rumbled.
    const frame = (n: number) => {
      for (let i = 0; i < n; i++) {
        g.frame(16);
        const e0 = w.events.length;
        step(w, script);
        for (let e = e0; e < w.events.length; e++) g.rumble(w.events[e].name);
      }
    };
    frame(2);
    one.axes[0] = 0.6;
    frame(3);
    one.axes[0] = 1;
    (one.buttons[2] as { pressed: boolean }).pressed = true;
    two.axes[1] = -0.9;
    frame(4);
    (one.buttons[2] as { pressed: boolean }).pressed = false;
    (one.buttons[9] as { pressed: boolean }).pressed = true;
    one.axes[0] = 0.05;
    frame(2);
    (one.buttons[9] as { pressed: boolean }).pressed = false;
    frame(1);
    (one.buttons[9] as { pressed: boolean }).pressed = true;
    frame(1);
    // A remap while the game runs: the map is state, so a script (here, the test, at tick 13 here and in the replay)
    // changes it and the next frame obeys.
    const remap = (x: World) => void (x.get(0, 'pad')!.map = 'a:3');
    remap(w);
    (one.buttons[3] as { pressed: boolean }).pressed = true;
    frame(2);
    assert.deepEqual(log, [
      '2 pad 0.5 0 0 0', '2 right down', '5 pad 1 0 0 0', '5 2:pad 0 -0.88 0 0', '5 a down', '5 2:up down', '9 pad 0 0 0 0', '9 a up', '9 right up',
      // The map no longer gives Start to pause, so it is enter's again, as the standard layout has it.
      '13 a down', '13 enter down',
    ]);
    assert.deepEqual(clicks, ['pause', 'pause'], 'Start is pause now, once each time it goes down');
    assert.equal(felt.length, 1, 'the coin was met once');
    assert.deepEqual(felt[0], ['dual-rumble', { startDelay: 0, duration: 300, strongMagnitude: 0.8, weakMagnitude: 0.8 }]);
    // Headless, from the log alone: the same world.
    const again = parseScene(text).world, keys = parseInput(log.join('\n'));
    while (again.tick < w.tick) { if (again.tick === 13) remap(again); step(again, keys); }
    assert.equal(hash(again), hash(w));
    assert.equal(hash(w), '7d746542', 'the same on every OS: the values are integers from the text');
  } finally {
    nav.getGamepads = had;
    (globalThis as { document?: unknown }).document = hadDoc;
  }
});
