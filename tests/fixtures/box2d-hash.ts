// Runs a 2D physics scene on the box2d backend and prints its state hash (src/sim.ts `hash`) after N ticks.
// tests/box2d.test.ts runs it in fresh processes with KILN_PHYS_THREADS and KILN_BOX2D_BUILD set, so that
// one thread and four, and the SIMD build and the plain one, are each compared with the others.
//   node tests/fixtures/box2d-hash.ts SCENE.kiln TICKS [right-held-until]
import { readFileSync } from 'node:fs';
import { loadBackend } from '../../src/physics.ts';
import { parseScene } from '../../src/scene.ts';
import { hash, step } from '../../src/sim.ts';
import '../../src/round.ts';

const [file, ticks, held] = process.argv.slice(2);
const text = readFileSync(file, 'utf8').replace(/physics=rapier/, 'physics=box2d');
await loadBackend('box2d', file, text);
const w = parseScene(text).world;
const input = held ? new Map([[0, [['right', true]] as [string, boolean][]], [+held, [['right', false]] as [string, boolean][]]]) : undefined;
for (let t = 0; t < +ticks; t++) step(w, input);
console.log(hash(w));
