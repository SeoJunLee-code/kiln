// Property tests, second round (2026-12-08): faults from the inventory of 2026-12-05 that
// tests/props.test.ts left out (docs/PROPS-2026-12-05.ko.md, "남은 성질"), each from the one scene
// that showed it to a rule over many seeded ones. PROPS_N=10 runs ten times as many seeds.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { loadBackend } from '../src/physics.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { Rng } from './propgen.ts';

const SCALE = Number(process.env.PROPS_N ?? 1);
const num = (v: unknown): number => ((v as number) ?? 0) / ONE;
const ent = (name: string, lines: string[]): string => [`entity ${name}`, ...lines.map((l) => `  ${l}`), ''].join('\n');
const skip = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

function forSeeds(n: number, prop: (seed: number) => string | null): void {
  const failed: string[] = [];
  for (let seed = 1; seed <= n * SCALE && failed.length < 3; seed++) { const out = prop(seed); if (out) failed.push(`seed ${seed}: ${out}`); }
  if (failed.length) assert.fail(failed.join('\n\n'));
}
/** Run a scene with an input script; `each` sees the world after every tick and may name a failure. */
function run(scene: string, input: string, ticks: number, each: (w: World) => string | null): string | null {
  const w = parseScene(scene).world, s = input ? parseInput(input) : undefined;
  for (let t = 0; t < ticks; t++) { step(w, s); const e = each(w); if (e) return `${e}\n${scene}--- input\n${input}`; }
  return null;
}
/** How far two boxes overlap along each axis (fixed point, 0 when apart or touching); the least of them. */
function overlap(w: World, a: number, b: number, axes: ('x' | 'y' | 'z')[]): number {
  const p = w.get(a, 'pos')!, q = w.get(b, 'pos')!, x = w.get(a, 'box')!, y = w.get(b, 'box')!, size = { x: 'w', y: 'h', z: 'd' } as const;
  let least = Infinity;
  for (const k of axes) {
    const d = Math.min((p[k] as number) + (x[size[k]] as number), (q[k] as number) + (y[size[k]] as number)) - Math.max(p[k] as number, q[k] as number);
    if (d <= 0) return 0;
    least = Math.min(least, d);
  }
  return least;
}

/**
 * B7 (audit 2026-12-01 #3, fixed 2312b31): a hero that pressed forward and jumped at a rigid crate
 * standing against a wall threw it at about 19 units a second, because the kinematic body was moved
 * along a straight line that cut the crate's corner. Over crate sizes, weights, how far the hero
 * starts, its speed and jump, and when it jumps: the crate is never thrown faster than the hero walks
 * (it may be pushed along, never launched).
 */
test('property (B7): a hero that walks and jumps at a rigid crate against a wall never launches it', { skip }, () => {
  forSeeds(40, (seed) => {
    const r = new Rng(seed), s = r.step(0.6, 1.4, 0.2), den = r.pick([0.3, 0.6, 1, 2]), sp = r.pick([3, 5, 7]), jump = r.pick([8, 11, 14]);
    const x = r.step(-0.4, 0.4, 0.1), start = r.step(-2, 0, 0.5), crateZ = -8 + r.step(0, 1, 0.25);
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n'
      + ent('hero', [`pos 0 -1.6 ${start}`, 'box 0.8 1.6 0.8', 'vel', 'body', `ctrl ${sp} ${jump} xz`])
      + ent('floor', ['pos -3 0 -8', 'box 6 1 10', 'solid']) + ent('wall', ['pos -3 -3 -9', 'box 6 4 1', 'solid'])
      + ent('crate', [`pos ${x} ${-s} ${crateZ}`, `box ${s} ${s} ${s}`, `rigid density=${den}`]);
    // Walk it to the wall, let go, then forward and jump in the same tick (as the audit did), or a few ticks apart.
    const go = r.int(100, 160), back = go + r.int(10, 30), j = back + r.pick([0, 0, 2, 6]);
    const input = `0 up down\n${go} up up\n${back} up down\n${j} a down\n${j + 5} a up\n`;
    const crate = (w: World): number => w.ids.get('crate')!;
    return run(scene, input, j + 60, (w) => {
      const v = w.get(crate(w), 'vel');
      if (!v) return null;
      const speed = Math.hypot(num(v.x), num(v.y), num(v.z));
      return speed > sp + 1 ? `tick ${w.tick}: the crate goes ${speed.toFixed(2)} units/s (the hero walks at ${sp})` : null;
    });
  });
});

/**
 * U10, U13 (ab22b16, 56117ee; 2026-12-02/03): a moving wall that met a standing body first lifted it
 * on top, then went through it; one that pushed it against a wall went on through both, and a lift
 * went on into the roof with its rider. Over sizes, speeds, gaps and step rates, sideways and up: no
 * one ends a tick inside the mover or the still wall, and the mover does not go into the still wall.
 */
test('property (U10, U13): a moving solid that pins a body against a wall stops, it never goes through either', () => {
  forSeeds(150, (seed) => {
    const r = new Rng(seed), hz = r.pick([60, 30, 50, 144]), up = r.chance(0.5), sp = r.pick([1, 2, 4, 8, 15]);
    const bw = r.step(0.5, 1.5, 0.25), bh = r.step(0.5, 1.5, 0.25), gap = r.step(0, 3, 0.25), mw = r.step(0.5, 2, 0.5);
    const pace = r.chance(0.5);
    // Along x: the mover comes from the left; the body stands on a floor; the wall stands to the right.
    // Along y (up): the lift rises from below with the body on it, under a roof.
    const scene = up
      ? `world hz=${hz} gravity=0,30\n`
        + ent('lift', ['pos 0 10', `box 4 ${mw}`, 'solid', ...(pace ? ['vel', `pace y 0 10 ${sp}`] : [`vel 0 -${sp}`])])
        + ent('hero', [`pos 1 ${10 - bh}`, `box ${bw} ${bh}`, 'vel', 'body'])
        + ent('roof', [`pos -2 ${10 - bh - gap - 1}`, 'box 8 1', 'solid'])
      : `world hz=${hz} gravity=0,30\n`
        + ent('floor', ['pos -10 10', 'box 30 1', 'solid'])
        + ent('mover', [`pos 0 ${10 - 2}`, `box ${mw} 2`, 'solid', ...(pace ? ['vel', `pace x 0 12 ${sp}`] : [`vel ${sp} 0`])])
        + ent('hero', [`pos ${mw + 0.5} ${10 - bh}`, `box ${bw} ${bh}`, 'vel', 'body'])
        + ent('wall', [`pos ${mw + 0.5 + bw + gap} 4`, 'box 1 6', 'solid']);
    const [m, wall] = up ? ['lift', 'roof'] : ['mover', 'wall'];
    return run(scene, '', hz * 4, (w) => {
      const id = (n: string): number => w.ids.get(n)!;
      for (const [a, b] of [['hero', m], ['hero', wall], [m, wall]]) {
        const d = overlap(w, id(a), id(b), ['x', 'y']);
        if (d > 0) return `tick ${w.tick}: ${a} inside ${b} by ${num(d)}`;
      }
      return null;
    });
  });
});
