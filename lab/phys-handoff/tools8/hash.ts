// hashes of time.ts scenes and rides after 300 ticks, per checkout: node hash.ts DIR
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const R = pathToFileURL(resolve(process.argv[2]!) + '/').href, k = { ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') };
import { readFileSync } from 'node:fs'; import { stripTypeScriptTypes } from 'node:module';
const src = stripTypeScriptTypes(readFileSync(process.env.S + '/rv/lab/review-536b/time.ts', 'utf8')); const a = src.indexOf('let s = 5;'), b = src.indexOf('const text = make()');
for (const on of ['box2d', 'box3d']) { await k.loadBackend(on); for (const sc of ['heroes', 'lifts40', 'lifts300', 'none']) { const deep = on === 'box3d'; const text = new Function('on', 'sc', 'deep', 'z', src.slice(a, b) + '; return make();')(on, sc, deep, (v: number) => deep ? ` ${+v.toFixed(3)}` : ''); const w = k.parseScene(text).world; for (let t = 0; t < 400; t++) k.step(w); console.log(on, sc, k.physicsHash(w)); k.freeLink(w); } }
