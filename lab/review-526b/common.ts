// #526: an ordinary crate (friction 0.5) that slides over the edge between ordinary ground (0.5) and ice (0.05). Where it stops, against the sum worked out.
//   node common.ts --root DIR --on rapier|box2d|box3d [--dump]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box2d');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
for (const deep of on === 'rapier' ? [false, true] : [on === 'box3d']) for (const way of ['ice to ground', 'ground to ice']) { let off = 0, edge = 0, n = 0; const z = (v: number): string => (deep ? ` ${v}` : '');
  for (const v of [4, 5, 6, 7, 8, 9]) for (const back of [0.6, 0.9, 1.3]) for (const w0 of [0.8, 2]) { const a = way === 'ice to ground' ? 0.1581 : 0.5, b = way === 'ice to ground' ? 0.5 : 0.1581, left = v * v - 2 * a * 20 * (back + w0 / 2); if (left < 2) continue; n++;
    // Its middle over the edge the ground under it changes: near enough for a flat crate (0.4 high).
    const want = 20 + left / (2 * b * 20) - w0 / 2, row = way === 'ice to ground' ? '~'.repeat(20) + '#'.repeat(30) : '#'.repeat(20) + '~'.repeat(30);
    const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}entity f\n  pos 0 0${z(-2)}\n  surface friction=0.05 chars=~\n  tiles solid=#~${deep ? ' depth=4' : ''}\n    ${row}\n    ${row}\nentity c\n  pos ${20 - back - w0} -0.4${z(-0.4)}\n  box ${w0} 0.4${z(0.8)}\n  rigid\n  vel ${v} 0\n`).world; for (let t = 0; t < 400; t++) step(w); const x = w.get(w.ids.get('c'), 'pos').x / 65536; freeLink(w); if (Math.abs(x - want) > 0.15 * Math.max(1, want - (20 - back - w0))) { off++; if (process.argv.includes('--dump')) console.log('  ', v, back, w0, 'went', (x - 20 + back + w0).toFixed(2), 'worked out', (want - 20 + back + w0).toFixed(2)); } if (Math.abs(x + w0 - 20) < 0.12) edge++; }
  console.log(`${on} ${deep ? '3D' : '2D'} ${way}: stops elsewhere by over 15% ${off}/${n}, dead at the edge ${edge}/${n}`); }
process.exit(0);
