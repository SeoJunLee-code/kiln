// hash.ts ROOT : physics hashes of ten scenes, per backend
import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs'; import { stripTypeScriptTypes } from 'node:module';
const root = process.argv[2], R = pathToFileURL(root + '/').href;
const k = { ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') };
const src = stripTypeScriptTypes(readFileSync(process.env.W + '/lifts/lab/floor-sink/big.ts', 'utf8')), a = src.indexOf('function text('), b = src.indexOf('const all'); const out: string[] = [];
for (const phys of (process.argv[3] ?? 'box2d,box3d').split(',')) { await k.loadBackend(phys); for (const scene of ['pour', 'stacked']) for (const bounce of ['', '  bounce 0.7\n']) {
  const text = new Function('d3', 'bodies', 'scene', 'physics', 'z', src.slice(a, b) + ';return text')(phys === 'box3d', 300, scene, phys, (v: number) => phys === 'box3d' ? ` ${v.toFixed(3)}` : '');
  const w = k.parseScene(text(3).replaceAll('  rigid\n', `  rigid${bounce ? ' bounce=0.7' : ''}\n`)).world; for (let t = 0; t < 240; t++) k.step(w); out.push(k.physicsHash(w)); k.freeLink(w); } }
console.log(root.split('/').pop(), out.join(' '));
