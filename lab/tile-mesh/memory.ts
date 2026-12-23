// Memory of the bodies of a 200 by 200 map in a 3D scene, after it is made, after 3,000 cells changed, and after 600 more with the world saved at each (as a rewind does, 60 kept).
//   node --expose-gc lab/tile-mesh/memory.ts ROOT [cave|noise]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const R = pathToFileURL(resolve(process.argv[2]!) + '/').href, kind = process.argv[3] ?? 'noise', { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { loadBackend, saveLink } = await import(R + 'src/physics.ts'); await loadBackend('box3d');
let seed = 7; const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296, n = 200; let g = Array.from({ length: n }, () => Array.from({ length: n }, () => rnd() < (kind === 'noise' ? 0.35 : 0.45)));
if (kind === 'cave') for (let k = 0; k < 5; k++) g = g.map((row, r) => row.map((_, c) => { let s = 0; for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) s += g[r + y]?.[c + x] ?? true ? 1 : 0; return s > 4; }));
const mb = (): string => { (globalThis as any).gc?.(); return (process.memoryUsage().rss / 1048576).toFixed(0); }, before = mb();
const w = parseScene(`world hz=60 gravity=0,20 physics=box3d\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity m\n  pos 0 0 0\n  tiles plane=xz solid=#\n${g.map((r) => '    ' + r.map((c) => (c ? '#' : '.')).join('')).join('\n')}\nentity b\n  pos 5 -3 5\n  box 1 1 1\n  rigid\n`).world, t = w.get(w.ids.get('m'), 'tiles');
step(w); const made = mb(), change = (): void => { const l = t.rows.split('\n'), r = Math.floor(rnd() * n), x = Math.floor(rnd() * n); l[r] = l[r].slice(0, x) + (l[r][x] === '#' ? '.' : '#') + l[r].slice(x + 1); t.rows = l.join('\n'); step(w); };
for (let i = 0; i < 3000; i++) change(); const changed = mb(), kept: unknown[] = []; for (let i = 0; i < 600; i++) { change(); kept.push(saveLink(w)); if (kept.length > 60) kept.shift(); }
console.log(`${process.argv[2]!.split('/').at(-1)} ${kind}: MB before ${before}, map made ${made}, after 3,000 changes ${changed}, after 600 more each saved ${mb()}; one save ${((kept[0] as any).bytes / 1024).toFixed(0)} KB`); process.exit(0);
