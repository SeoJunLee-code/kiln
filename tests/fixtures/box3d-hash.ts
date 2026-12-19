// Runs a 3D physics scene on the box3d backend and prints its state hash (src/sim.ts `hash`) after N ticks.
// tests/box3d.test.ts runs it in fresh processes with KILN_PHYS_THREADS set, so that thread counts are compared
// (and so on every OS, through the test workflow).
//   node tests/fixtures/box3d-hash.ts SCENE.kiln TICKS
import { readFileSync } from 'node:fs';
import { loadBackend } from '../../src/physics.ts';
import { parseScene } from '../../src/scene.ts';
import { hash, step } from '../../src/sim.ts';
import '../../src/round.ts';

const [file, ticks] = process.argv.slice(2);
const text = readFileSync(file, 'utf8').replace(/physics=rapier/, 'physics=box3d');
await loadBackend('box3d', file, text);
const w = parseScene(text, file).world;
for (let t = 0; t < +ticks; t++) step(w);
console.log(hash(w));
// The backend's pool threads keep the event loop alive.
process.exit(0);
