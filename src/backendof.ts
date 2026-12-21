// The physics backend a scene runs on, asked as a game asks it: with the parts loaded, then the scene's scripts
// (src/load.ts), then `physicsOf` (src/physics.ts). `build` runs this once per scene, in a process of its own, for a scene
// with rigid bodies, scripts and no backend named: what one scene's scripts define stays out of the building process and
// out of the next scene's answer, as a page loads one scene's scripts.
//
//   node src/backendof.ts SCENE ANSWER   writes ANSWER (a file, not stdout: a script may print) as JSON:
//                                        {"physics":"box2d"} ('' for none), or {"error":"why its scripts did not load"}
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import './run.ts';
import { loadMods } from './load.ts';
import { physicsOf } from './physics.ts';

const [file, answer] = process.argv.slice(2) as [string, string];
let said: { physics: string } | { error: string };
try {
  const text = readFileSync(file, 'utf8');
  await loadMods(text, resolve(file));
  said = { physics: physicsOf(text) };
} catch (e) {
  said = { error: (e as Error).message.split('\n')[0] ?? 'unknown' };
}
writeFileSync(answer, JSON.stringify(said));
