// Particles over a dot's life: its colour goes to `to`, its size to `grow` times, and with
// `hit` it bounces off solids and solid tiles instead of going through. The part runs here as
// it runs in the player (web/particles.ts), stepped after each tick; the dots are read as the
// boxes the 3D view draws (the 2D view draws the same places, colours and sizes).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { command } from '../src/commands.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';
import '../src/rules.ts';
import { makeParticles } from '../web/particles.ts';
import type { Box3 } from '../web/mesh.ts';

const run = (scene: string, ticks: number, each?: (t: number, b: Box3[]) => void) => {
  const w = parseScene(scene).world, dots = makeParticles();
  dots.update(w);
  for (let t = 1; t <= ticks; t++) { step(w); dots.update(w); each?.(w.tick, dots.boxes(w)); }
  return { w, dots };
};

test('particles: the colour goes to `to` and the size to `grow` times over a dot\'s life', () => {
  // One dot at tick 1 that does not move, living one second: at tick 1 + 60f it is f through its life.
  const scene = (more: string): string => `world hz=60\nentity e\n  pos 0 0\n  box 1 1\n  timer 0.0167 go\n  particles on=go count=1 speed=0 life=1 size=0.5 color=#ff0000 ${more}\n`;
  const seen = new Map<number, Box3[]>();
  run(scene('to=#0000ff grow=3'), 70, (t, b) => seen.set(t, b));
  const born = [...seen].find(([, b]) => b.length)![0];
  // Its life is a share of `life` drawn from its name and tick, so f is read from its colour, which goes
  // from red to blue as f goes from 0 to 1: f grows by the same step each tick, and the size goes with it.
  const fs: number[] = [];
  for (let t = born; seen.get(t)?.length; t++) {
    const b = seen.get(t)![0], f = b.color[2];
    assert.ok(Math.abs(b.color[0] - (1 - f)) < 1e-9 && b.color[1] === 0, `colour at tick ${t}: ${b.color}`);
    // In 3D a dot fades by shrinking: size x (1 + (grow - 1) f) x (1 - f).
    assert.ok(Math.abs(b.s[0] - 0.5 * (1 + 2 * f) * (1 - f)) < 1e-9, `size at ${f}: ${b.s[0]}`);
    fs.push(f);
  }
  assert.equal(fs[0], 0, 'red at its birth');
  assert.ok(fs.length > 40 && fs.length <= 60, `it lives 0.7 to 1 of a second: ${fs.length} ticks`);
  for (let i = 1; i < fs.length; i++) assert.ok(Math.abs(fs[i] - fs[i - 1] - fs[1]) < 1e-9, 'f grows evenly');
  assert.ok(fs[fs.length - 1] > 0.95, 'nearly blue at its end');
  // Without to and grow it keeps its colour and size, but for the fade.
  const plain = new Map<number, Box3[]>();
  run(scene(''), 70, (t, b) => plain.set(t, b));
  assert.deepEqual(plain.get(born + 30)![0].color, [1, 0, 0]);
  const half = plain.get(born + 10)![0];
  assert.ok(half.s[0] < 0.5 && half.s[0] > 0.3, `fading by shrinking: ${half.s[0]}`);
});

test('particles: with hit a dot bounces off a solid and a solid tile; without it goes through', () => {
  // A drip straight down from (2.5, 1.5) with gravity, onto a solid box (y 4..5) and a wall of tiles (y 6..).
  const scene = (hit: string, floor: string): string => `world hz=60
entity tap
  pos 2 1
  box 1 1
  particles rate=10 angle=90 spread=0 speed=6 gravity=20 life=2 size=0.1 color=#00ffff ${hit}
${floor}`;
  const box = 'entity floor\n  pos 0 4\n  box 6 1\n  solid\n';
  const tiles = 'entity map\n  pos 0 0\n  tiles size=1\n    ......\n    ......\n    ......\n    ......\n    ......\n    ......\n    ######\n';
  for (const [name, floor, top] of [['box', box, 4], ['tiles', tiles, 6]] as const) {
    let lowest = 0, rose = false, below = 0;
    const last = new Map<number, number>();
    run(scene('hit=0.5', floor), 150, (t, b) => b.forEach((d, i) => {
      const y = d.p[1] + d.s[1] / 2;
      lowest = Math.max(lowest, y);
      if (y > top) below++;
      if ((last.get(i) ?? -1) > y + 1e-9) rose = true;
      last.set(i, y);
    }));
    assert.ok(lowest <= top && lowest > top - 0.5, `${name}: dots come down to the top of the solid (${top}) and no further: lowest ${lowest}`);
    assert.equal(below, 0, `${name}: no dot is below the top`);
    assert.ok(rose, `${name}: a dot goes back up after it meets the solid`);
    let through = 0;
    run(scene('', floor), 150, (t, b) => { for (const d of b) if (d.p[1] > top + 0.5) through++; });
    assert.ok(through > 0, `${name}: without hit the drip goes through`);
  }
});

test('particles: the same dots after a rewind, a bouncing dot where its path had it', () => {
  const scene = 'world hz=60\nentity tap\n  pos 2 1\n  box 1 1\n  particles rate=20 angle=80 spread=40 speed=6 gravity=20 life=1.5 size=0.1 hit=0.6\nentity floor\n  pos 0 4\n  box 9 1\n  solid\n';
  const { w, dots } = run(scene, 90);
  const at90 = JSON.stringify(dots.boxes(w));
  // The player puts the world back at a tick and steps on from there with the same part.
  const again = parseScene(scene).world, other = makeParticles();
  other.update(again);
  for (let t = 1; t <= 90; t++) { step(again); other.update(again); }
  assert.equal(JSON.stringify(other.boxes(again)), at90, 'a replay draws the same dots');
});

test('particles: check reads the new fields', async () => {
  const check = async (line: string, more = ''): Promise<string> => (await command('check', { scene: `entity a\n  pos 0 0\n  box 1 1\n  ${line}\n${more}` })).text;
  assert.doesNotMatch(await check('particles rate=5 to=navy grow=0 hit=0.5 add=1'), /^W K3(?!00)/m);
  assert.match(await check('particles rate=5 image=sprite'), /^W K332 scene particles on 'a' are drawn as its sprite's image, but 'a' has no sprite image/m);
  assert.doesNotMatch(await check('particles rate=5 image=sprite\n  sprite @ white a.png'), /K332/);
  assert.match(await check('particles rate=5 image=spark'), /^W K332 scene particles on 'a' have image 'spark', which is not a picture/m);
  assert.match(await check('particles rate=5 hit=2'), /^W K332 scene particles on 'a' have hit=2 grow=1/m);
  // Drawn in 3D too now: no K323.
  assert.doesNotMatch(await check('particles rate=5', 'entity cam\n  pos 0 0\n  eye 0 -8 9\n'), /K323/);
});
