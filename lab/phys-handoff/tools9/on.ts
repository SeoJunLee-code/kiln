// on.ts ROOT ON SCENE : at ticks, loads on their lift (over it within 0.05) / asleep / contact pairs moved
import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs'; import { stripTypeScriptTypes } from 'node:module';
const [root, on, sc] = process.argv.slice(2), R = pathToFileURL(root + '/').href;
const k = { ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') }; await k.loadBackend(on);
const src = stripTypeScriptTypes(readFileSync(process.env.W + '/rev/lab/review-536b/time.ts', 'utf8')), a = src.indexOf('let s = 5;'), b = src.indexOf('const text = make()'), deep = on === 'box3d';
const w = k.parseScene(new Function('on', 'sc', 'deep', 'z', src.slice(a, b) + '; return make();')(on, sc, deep, (v: number) => deep ? ` ${+v.toFixed(3)}` : '')).world, n = sc === 'lifts300' ? 300 : 40, m = sc === 'lifts300' ? 1 : 2; const out = [];
let moved = 0, asleep = 0, onl = 0, c = 0; for (let t = 0; t < 600; t++) { k.step(w); if (t < 60) continue; for (let i = 0; i < n; i++) { const l = w.get(w.ids.get('l' + i), 'pos'); if (w.get(w.ids.get('l' + i), 'vel').y) moved++; for (let j = 0; j < m; j++) { const id = w.ids.get(`c${i}_${j}`), p = w.get(id, 'pos'); c++; if (Math.abs((l.y - p.y) / 65536 - 0.8) < 0.05) onl++; if (w.link.world.asleep(id)) asleep++; } } }
console.log(root.split('/').pop(), on, sc, `loads on their lift ${(100 * onl / c).toFixed(1)}%, asleep ${(100 * asleep / c).toFixed(1)}%`);
