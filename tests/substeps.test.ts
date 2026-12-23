// `world substeps=`: how many steps the physics makes of a tick. More of them hold stiffer contacts and joints, so a stack sinks less and
// a chain opens less, on every backend; 4 is what a scene has that does not say. `kiln test` says when a scene would gain from it, with both numbers.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { command } from '../src/commands.ts';
import { restore, save } from '../src/net.ts';
import { loadBackend } from '../src/physics.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';
import { withSubsteps } from '../src/strain.ts';
import type { World } from '../src/world.ts';

const BACKENDS = ['box2d', 'box3d', ...(existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? ['rapier'] : [])];
before(async () => { for (const b of BACKENDS) await loadBackend(b); });

/** Ten crates, the top one `times` as heavy. */
const tower = (b: string, times: number): string => `world gravity=0,10 physics=${b}\nentity floor\n  pos -5 0\n  box 10 1\n  solid\n${Array.from({ length: 10 }, (_, i) => `entity c${i}\n  pos 0 ${-1 - i}\n  box 1 1 1\n  rigid density=${i === 9 ? times : 1}\n`).join('')}`;
/** Twenty links and a ball of 100 of them, let go level. */
const chain = (b: string): string => `world gravity=0,10 physics=${b}\n${Array.from({ length: 20 }, (_, i) => `entity l${i}\n  pos ${i} 0\n  box 1 0.2 0.2\n  rigid\n  joint hinge ${i ? `l${i - 1}` : 'world'} -0.5 0\n`).join('')}entity ball\n  pos 20 -0.4\n  box 1 1 1\n  rigid ball density=7.6\n  joint hinge l19 -0.5 0\n`;
const go = (text: string, ticks: number, each?: (w: World) => void): World => { const w = parseScene(text).world; for (let i = 0; i < ticks; i++) { step(w); each?.(w); } return w; };
const y = (w: World, n: string): number => (w.get(w.ids.get(n)!, 'pos')!.y as number) / 65536;

test('substeps: a tower sinks less than half as far at 8 as at 4, on every backend', (t) => {
  for (const b of BACKENDS) {
    const sunk = [4, 8].map((n) => 10 + y(go(withSubsteps(tower(b, 1), n), 300), 'c9'));
    t.diagnostic(`${b}: ${sunk.map((s) => (1000 * s).toFixed(2)).join(' then ')} mm`);
    assert.ok(sunk[1]! < sunk[0]! / 2, `${b}: ${sunk}`);
  }
});

test('substeps: 4 is what a scene has that does not say, and the word is kept in saved text and in a saved world', () => {
  for (const b of BACKENDS) {
    const said = parseScene(withSubsteps(tower(b, 1), 4)).world, none = parseScene(tower(b, 1)).world;
    for (let i = 0; i < 60; i++) { step(said); step(none); }
    assert.equal(hash(said), hash(none), b);
    const w = go(withSubsteps(chain(b), 9), 40), snap = save(w);
    assert.match(serialize(w), /^world .*substeps=9/m);
    for (let i = 0; i < 40; i++) step(w);
    const once = hash(w);
    restore(w, snap);
    for (let i = 0; i < 40; i++) step(w);
    assert.equal(hash(w), once, `${b}, put back`);
  }
  for (const bad of ['3', '33', 'x', '4.5']) assert.throws(() => parseScene(`world substeps=${bad}\n`), /K104.*substeps must be 4 to 32/s);
});

test('substeps: test says what opened and what sank, as it is and with twice the sub-steps, and nothing of a scene that holds', async () => {
  const said = async (scene: string): Promise<string> => (await command('test', { scene })).text;
  for (const b of ['box2d', 'box3d']) {
    const end = (n: string): string => `expect at 300 ${n}.pos.y < 99\n`;
    assert.match(await said(tower(b, b === 'box2d' ? 200 : 100) + end('c9')), /^sunk: 'c\d' lies in what it touches by 0\.0\d+, \d% of its size \(with world substeps=8 (under )?0\.0\d+; kiln guide physics\)$/m, b);
    // (In 2D this chain opens by less than what is said.)
    if (b === 'box3d') assert.match(await said(`${chain(b)}expect at 500 ball.pos.y < 99\n`), /^loose: the joint of '\w+' opened at tick \d+ by 0\.\d+, \d+% of its size \(with world substeps=8 (under )?0\.0\d+; kiln guide physics\)$/m, b);
    assert.doesNotMatch(await said(tower(b, 1) + end('c9')), /^(sunk|loose):/m, b);
  }
});
