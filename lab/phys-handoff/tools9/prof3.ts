// prof3.ts ROOT SCENE : one checkout's own scene, for the backend's timings
import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs'; import { stripTypeScriptTypes } from 'node:module';
const [root, scene, phys] = process.argv.slice(2), R = pathToFileURL(root + '/').href;
const k = { ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') }; await k.loadBackend(phys);
const src = stripTypeScriptTypes(readFileSync(process.env.W + '/lifts/lab/floor-sink/big.ts', 'utf8')), a = src.indexOf('function text('), b = src.indexOf('const all');
const text = new Function('d3', 'bodies', 'scene', 'physics', 'z', src.slice(a, b) + ';return text')(phys === 'box3d', 1000, scene, phys, (v: number) => phys === 'box3d' ? ` ${v.toFixed(3)}` : '');
const T = +(process.env.TICKS ?? 60); for (let s = 0; s < 5; s++) { const w = k.parseScene(text(s)).world; for (let t = 0; t < T; t++) k.step(w); k.freeLink(w); }
