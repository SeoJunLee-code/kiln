// A tile map in Rapier by size of cell: how many of 100 random ones throw. node crash.ts DIR
import { pathToFileURL } from 'node:url';
const R = pathToFileURL(process.argv[2] + '/').href, { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await loadBackend('rapier');
let seed = 7; const r = () => { seed = Math.imul(seed ^ seed >>> 15, seed | 1) ^ seed + 0x6D2B79F5 | 0; return (seed >>> 8) / 2 ** 24; };
for (const deep of [false, true]) for (const S of [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 4, 16, 32]) { let bad = 0, msg = '', small = ''; const N = 100;
  for (let i = 0; i < N; i++) { const W = 2 + i % 24, H = 1 + i % 9, rows = Array.from({ length: H }, () => Array.from({ length: W }, () => r() < 0.4 + 0.5 * (i % 3) / 2 ? '#' : '.').join(''));
    let w; try { w = parseScene(`world hz=60 gravity=0,20 physics=rapier\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}entity f\n  pos ${(i % 5) * 3.7} ${i % 4}\n  tiles solid=# size=${S}\n    ${rows.join('\n    ')}\nentity c\n  pos -9 -9\n  box 1 1\n  rigid\n`).world; step(w); freeLink(w); } catch (e) { bad++; msg = String(e).slice(0, 60); if (!small || rows.join('').length < small.length) small = rows.join('/'); } }
  console.log(deep ? '3D' : '2D', S, `${bad}/${N}`, msg, small); }
process.exit(0);
