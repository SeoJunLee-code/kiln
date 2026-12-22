// Going back with rigid bodies: a world saved at any tick, played on, put back and played again is the game it was
// (network play rolls back so, src/net.ts; solve, prove and find put saved worlds back too). Until 2026-12-22 the box2d
// and box3d backends' adapters forgot which movers they had given a speed: a lift or a hero that stopped right after a
// world was put back drifted on inside the backend.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadMods } from '../src/load.ts';
import { restore, save } from '../src/net.ts';
import { freeLink, loadBackend, physicsHash } from '../src/physics.ts';
import type { Mods } from '../src/run.ts';
import { parseScene } from '../src/scene.ts';
import { hash, parseInput, step } from '../src/sim.ts';
import { synctest } from '../src/synctest.ts';
import type { World } from '../src/world.ts';
import '../src/round.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const BACKENDS = ['rapier', 'box2d', 'box3d'].filter((b) => b !== 'rapier' || existsSync(join(root, 'backends/rapier/node_modules')));
for (const b of BACKENDS) await loadBackend(b);
const on = (text: string, b: string): string => (/^world\b.*\sphysics=/m.test(text) ? text.replace(/^(world\b.*\sphysics=)\w+/m, `$1${b}`) : /^world\b/m.test(text) ? text.replace(/^world\b/m, `world physics=${b}`) : `world physics=${b}\n${text}`);
/** Saved every tick, and after each back five ticks and on again: the first tick that differs, or ''. */
const sync = async (text: string, file: string, ticks: number, input?: string): Promise<string> => {
  const r = await synctest({ text, file, script: input ? parseInput(input) : new Map(), ticks, rewind: 5, mods: (): Promise<Mods> => loadMods(text, file), input });
  return r.code ? r.lines.find((l) => l.startsWith('E ')) ?? 'fails' : '';
};

const FLOOR = { box3d: 'world hz=60 gravity=0,30\nentity eye\n  pos 0 -10 -20\n  eye 0 0 0\nentity floor\n  pos -10 0 -10\n  box 20 1 20\n  solid\n', box2d: 'world hz=60 gravity=0,30\nentity floor\n  pos -10 0\n  box 20 1\n  solid\n' };
const crates = (n: number, flat: boolean): string => Array.from({ length: n }, (_, i) => `entity r${i}\n  pos ${((i % 4) * 1.1 - 2).toFixed(2)} ${(-1.5 - Math.floor(i / 4) * 1.1).toFixed(2)}${flat ? '' : ` ${((i % 3) * 0.4).toFixed(2)}`}\n  box 1 1${flat ? '' : ' 1'}\n  rigid\n`).join('');
const MOVERS: Record<string, (flat: boolean) => string> = {
  'a lift through crates': (flat) => `entity lift\n  pos -6 -0.6${flat ? '' : ' 0'}\n  box 2 0.5${flat ? '' : ' 2'}\n  vel\n  pace x -7 5 3\n${crates(12, flat)}`,
  'a hero that walks and stops': (flat) => `entity hero\n  pos -6 -1.3${flat ? '' : ' 0'}\n  box 0.8 1.2${flat ? '' : ' 0.8'}\n  vel\n  body\n  ctrl 4${flat ? ' 12' : ' 0 xz'}\n${crates(8, flat)}`,
};
const WALK = '5 right down\n21 right up\n26 right down\n70 right up\n74 left down\n83 left up\n';

for (const b of BACKENDS) for (const [what, make] of Object.entries(MOVERS)) test(`rewind: ${what} on ${b}: one save at any tick, put back five ticks later, ends the same`, async () => {
  const flat = b === 'box2d', text = on(FLOOR[flat ? 'box2d' : 'box3d'] + make(flat), b), script = parseInput(WALK), END = 90;
  const play = (w: World, to: number): World => { while (w.tick < to) step(w, script); return w; };
  const state = (w: World): string => { const s = hash(w) + physicsHash(w); freeLink(w); return s; };
  const want = state(play(parseScene(text).world, END)), bad: number[] = [];
  for (let t = 1; t <= END - 10; t++) {
    const w = play(parseScene(text).world, t), s = save(w);
    play(w, t + 5);
    restore(w, s);
    if (state(play(w, END)) !== want) bad.push(t);
  }
  assert.deepEqual(bad, [], `saved at these ticks it ends elsewhere, of ${END - 10}`);
  assert.equal(await sync(text, join(root, 'examples/none.kiln'), 120, WALK), '');
});

// Every scene here with a rigid body, on every backend that takes it: 2D ones on all three.
const DIRS = ['examples', 'templates/race', 'bench/physbench/swap2d', 'tests/fixtures/flat', 'tests/fixtures/shapes', 'tests/fixtures/audit-2026-12-01'];
const SCENES = DIRS.flatMap((d) => readdirSync(join(root, d)).filter((f) => f.endsWith('.kiln')).map((f) => `${d}/${f}`)).filter((f) => /^\s+rigid\b/m.test(readFileSync(join(root, f), 'utf8')));
test('rewind: every scene with a rigid body goes back from any tick and plays the same again, on each backend', async () => {
  const bad: string[] = [], ran: Record<string, number> = {};
  for (const f of SCENES) for (const b of BACKENDS) {
    const file = join(root, f), text = on(readFileSync(file, 'utf8'), b), input = file.replace(/\.kiln$/, '.input');
    try {
      const said = await sync(text, file, 220, existsSync(input) ? readFileSync(input, 'utf8') : undefined);
      ran[b] = (ran[b] ?? 0) + 1;
      if (said) bad.push(`${f} on ${b}: ${said}`);
    } catch (e) {
      // A 3D scene on box2d; a fixture that is there for not being read.
      if (!/2D only|E K10\d/.test((e as Error).message)) throw e;
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(ran.box2d >= 8 && ran.box3d >= 14, JSON.stringify(ran));
});
