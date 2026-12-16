// Named clips of a sprite sheet (`anim clips=`): a sheet of rows, frames held longer than
// others, the clip the state picks (idle, run, jump, fall, up, down), a clip an action asks for,
// actions on a frame and at the end of a clip played once. All of it is state: saved, hashed
// and replayed the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { clipsOf } from '../src/clips.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { frameOf, hash, parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';

const check = async (text: string): Promise<string> => (await command('check', { scene: text })).text;
/** The sheet frame `id` shows at each tick from 0 to `ticks`, stepping with `input`. */
const frames = (w: World, ticks: number, input = '', id = 0): number[] => {
  const keys = parseInput(input), out: number[] = [];
  for (let t = 0; t <= ticks; t++) { out.push(frameOf(w, id)); if (t < ticks) step(w, keys); }
  return out;
};

test('clips: written as NAME:FRAMES, held frames repeat, and what is wrong is said', () => {
  const c = clipsOf('idle:0-1,run:8-10@12,hit:4;5*3>emit:bang;6-5!despawn-self+emit:gone,die:7!');
  assert.ok(typeof c !== 'string');
  assert.deepEqual(c.get('idle'), { frames: [0, 1], acts: ['', ''], fps: 0, once: false, end: '' });
  assert.deepEqual(c.get('run')!.frames, [8, 9, 10]);
  assert.equal(c.get('run')!.fps, 12);
  // 5*3 is three steps of frame 5, and the action goes with its first; 6-5 counts down.
  assert.deepEqual(c.get('hit'), { frames: [4, 5, 5, 5, 6, 5], acts: ['', 'emit:bang', '', '', '', ''], fps: 0, once: true, end: 'despawn-self+emit:gone' });
  assert.deepEqual(c.get('die'), { frames: [7], acts: [''], fps: 0, once: true, end: '' });
  for (const [bad, said] of [
    ['idle', /not NAME:FRAMES/], ['idle:0,idle:1', /named twice/], ['run:0-3@0', /fps 0/], ['run:x', /a frame is A/],
    ['run:1*0', /a frame is A/], ['run:1>jump', /a frame is A/], ['die:1!explode', /unknown action 'explode'/],
  ] as const) assert.match(String(clipsOf(bad)), said, bad);
});

test('clips: the state picks idle, run, jump and fall; a sheet of rows; the same frames after a save', async () => {
  // fps 60 at hz 60: one step a tick, so the frame names the tick.
  const scene = `world hz=60 gravity=0,30
entity hero
  pos 2 2
  box 1 1
  vel
  body
  ctrl 4 jump=10
  sprite @ white sheet.png
  anim 16 fps=60 cols=4 clips=idle:0-1,run:4-7,jump:8,fall:12-13
entity floor
  pos 0 3
  box 20 1
  solid
`;
  const w = parseScene(scene).world;
  // Still on the floor, then right held, then a jump: up, then down, then landed and still.
  const seen = frames(w, 80, '3 right down\n7 right up\n10 up down\n12 up up\n');
  assert.deepEqual(seen.slice(0, 4), [0, 0, 1, 0], 'idle loops 0 1 (tick 0 shows the first clip before any step)');
  assert.deepEqual(seen.slice(4, 8), [4, 5, 6, 7], 'run 4..7 from its first tick');
  assert.ok(seen.slice(11, 20).every((f) => f === 8), `rising shows jump: ${seen.slice(11, 20)}`);
  assert.ok(seen.slice(20).includes(12) && seen.slice(20).includes(13), `falling shows fall: ${seen.slice(20)}`);
  assert.ok([0, 1].includes(seen[80]), 'landed and still: idle again');
  const text = serialize(w);
  assert.match(text, /^ {2}anim 16 60 0 1 4 idle:0-1,run:4-7,jump:8,fall:12-13 idle \d+$/m);
  // A saved world shows and goes on the same.
  const again = parseScene(text).world;
  assert.equal(hash(again), hash(w));
  assert.deepEqual(frames(again, 30), frames(w, 30));
  assert.doesNotMatch(await check(scene), /K344/);
});

test('clips: moving along y only shows up or down; run when there is no such clip', () => {
  const top = (clips: string): World => parseScene(`world hz=60\nentity a\n  pos 0 0\n  box 1 1\n  vel\n  ctrl 4\n  sprite @ white s.png\n  anim 8 fps=60 clips=${clips}\n`).world;
  assert.deepEqual(frames(top('idle:0,run:1,up:2,down:3'), 3, '0 up down\n2 up up\n2 down down\n'), [0, 2, 2, 3]);
  assert.deepEqual(frames(top('idle:0,run:1'), 2, '0 down down\n'), [0, 1, 1]);
});

test('clips: an action shows a clip, its frames act as they begin, and its end acts once', async () => {
  // A crate hit by the hero plays `hit` once: frame 5 emits `bang` when it shows, and at the end
  // it goes back to the state's clip and emits `done`; `boom` plays once more and despawns it.
  const scene = `world hz=60
entity hero
  pos 0 0
  box 1 1
  vel 2 0
entity crate
  pos 3 0
  box 1 1
  sprite c white crate.png
  anim 8 fps=30 clips=idle:0,hit:4;5>emit:bang;6!anim:+emit:done,boom:7*2!despawn-self
  trigger hero touch anim:hit
  when done anim:boom
entity score
  tally bang
`;
  const w = parseScene(scene).world, crate = w.ids.get('crate')!, events: string[] = [];
  const seen: [number, number][] = [];
  for (let t = 0; t < 100 && w.names[crate]; t++) {
    step(w);
    for (const e of w.events) if (e.tick === w.tick && e.name !== 'touch') events.push(`${w.tick}:${e.name}:${e.a}`);
    if (w.names[crate]) seen.push([w.tick, frameOf(w, crate)]);
  }
  const hitAt = seen.find(([, f]) => f === 4)![0];
  // Two ticks a step at fps 30: 4 4 5 5 6 6, then the end (anim: back to idle, done), then boom 7 7 7 7, then despawned.
  const from = seen.findIndex(([t]) => t === hitAt);
  assert.deepEqual(seen.slice(from, from + 6).map(([, f]) => f), [4, 4, 5, 5, 6, 6]);
  assert.deepEqual(events.filter((e) => !e.includes('anim')), [`${hitAt + 2}:bang:crate`, `${hitAt + 6}:done:crate`]);
  assert.deepEqual(seen.slice(from + 6).map(([, f]) => f), [7, 7, 7, 7], 'boom holds frame 7 for two steps, then the crate is gone');
  assert.equal(w.names[crate], null, 'despawned by the end of boom');
  assert.equal(w.get(w.ids.get('score')!, 'tally')!.n, 1, 'bang was emitted once');
  // A replay gives the same state, and a save in the middle of a clip goes on the same.
  const a = parseScene(scene).world, b = parseScene(scene).world;
  for (let t = 0; t < hitAt + 3; t++) { step(a); step(b); }
  const resumed = parseScene(serialize(a)).world;
  for (let t = 0; t < 20; t++) { step(b); step(resumed); }
  assert.equal(hash(resumed), hash(b));
  assert.doesNotMatch(await check(scene), /K344/);
});

test('clips: check says what does not fit', async () => {
  const one = (anim: string, more = ''): string => `entity a\n  pos 0 0\n  box 1 1\n  vel\n  sprite @ white s.png\n  ${anim}\n${more}`;
  assert.match(await check(one('anim 4 clips=run:0-5')), /^W K344 scene clip 'run' of 'a' shows frame 4, but its sheet has 4 frames/m);
  assert.match(await check(one('anim 4 play=jump clips=run:0-3')), /^W K344 scene anim on 'a' plays 'jump', which is not one of its clips/m);
  assert.match(await check(one('anim 4 clips=run:0-3', '  trigger b touch anim:hti\nentity b\n  pos 5 5\n  box 1 1\n')), /^W K344 scene 'a' does anim:hti, but has no clip 'hti'/m);
  assert.match(await check(one('anim 4 clips=run:0-3!anim:rnu')), /^W K344 scene 'a' does anim:rnu, but has no clip 'rnu'/m);
  assert.match(await check('entity a\n  pos 0 0\n  box 1 1\n  timer 1 go anim:x\n'), /^W K344 scene 'a' does anim:x, but has no 'anim'/m);
  assert.match(await check(one('anim 4 clips=run:0-3@0')), /^E K104 .*anim clips: clip 'run' has fps 0/m);
  assert.match(await check(one('anim 4', '  trigger b touch anim:\nentity b\n  pos 5 5\n  box 1 1\n')), /^(?!.*K344)/);
});
