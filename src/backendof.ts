// The physics backend each scene runs on, asked as a game asks it: with the parts loaded, then the scene's scripts
// (src/load.ts), then `physicsOf` (src/physics.ts). `build` runs this in a process of its own for a scene that does not
// parse without its scripts, so that what a script defines stays out of the building process.
//
//   node src/backendof.ts SCENE...   one line per scene: the backend ('' for none), or '!' and why its scripts did not load
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import './run.ts';
import { loadMods } from './load.ts';
import { physicsOf } from './physics.ts';

for (const file of process.argv.slice(2)) {
  try {
    const text = readFileSync(file, 'utf8');
    await loadMods(text, resolve(file));
    console.log(physicsOf(text));
  } catch (e) {
    console.log(`!${(e as Error).message.split('\n')[0]}`);
  }
}
