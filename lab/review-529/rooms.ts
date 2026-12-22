// #529 on Rapier: a crate put at rest in a closed room of tiles goes into the wall (2D, cells of 0.5 and less), and one without bounce hops as it lands.
//   node rooms.ts --root DIR [--on rapier|box2d|box3d]          (Rapier: npm ci --prefix backends/rapier)
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'rapier');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const VIEW = 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n', at = (w: any, f: string): number => w.get(w.ids.get('c'), 'pos')[f] / 65536;
for (const deep of on === 'rapier' ? [false, true] : [on === 'box3d']) {
  const head = (g: string): string => `world hz=60 gravity=${g} physics=${on}\n${deep ? VIEW : ''}`, z = (v: number): string => deep ? ` ${v}` : '';
  // A room of 12 x 8 cells, gravity in turn to each of its walls; the crate is half a cell wide.
  const out: string[] = [];
  for (const S of [0.1, 0.25, 0.5, 0.6, 0.75, 1, 2]) { let n = 0; for (const g of ['0,20', '0,-20', '20,0', '-20,0']) { const w = parseScene(`${head(g)}entity f\n  pos 0 0${z(-2 * S)}\n  tiles solid=# size=${S} depth=${4 * S}\n    ${['#'.repeat(12), ...Array(6).fill('#..........#'), '#'.repeat(12)].join('\n    ')}\nentity c\n  pos ${5.75 * S} ${3.75 * S}${z(-0.2 * S)}\n  box ${S / 2} ${S / 2} ${0.4 * S}\n  rigid\n`).world; for (let t = 0; t < 200; t++) step(w); const x = at(w, 'x') / S, y = at(w, 'y') / S; if (!(x > 0.8 && x < 10.7 && y > 0.8 && y < 6.7)) n++; freeLink(w); } out.push(`${S}: ${n}/4`); }
  console.log(`${on} ${deep ? '3D' : '2D'}: ends more than 0.2 cell inside a wall, by size of cell: ${out.join(', ')}`);
  // Dropped without bounce on random ground: how high it comes up again, in cells.
  let seed = 44, hops = 0, most = 0; const r = (): number => { seed = Math.imul(seed ^ seed >>> 15, seed | 1) ^ seed + 0x6D2B79F5 | 0; return (seed >>> 8) / 2 ** 24; };
  for (let i = 0; i < 160; i++) { const S = [1, 0.75, 2, 1][i % 4]!, rows = Array.from({ length: 5 }, (_, y) => Array.from({ length: 14 }, () => y === 4 || (y > 1 && r() < 0.3) ? '#' : '.').join('')), x = 1 + Math.floor(r() * 12); const w = parseScene(`${head('0,20')}entity f\n  pos 0 0${z(-2 * S)}\n  tiles solid=# size=${S} depth=${4 * S}\n    ${rows.join('\n    ')}\nentity c\n  pos ${(x + 0.25) * S} ${(-1.5 - r()) * S}${z(-S / 4)}\n  box ${S / 2} ${S / 2} ${S / 2}\n  rigid\n`).world; let low = -99, up = 0; for (let t = 0; t < 200; t++) { step(w); const y = at(w, 'y') / S; if (y > low) low = y; else up = Math.max(up, low - y); } if (up > 0.1) hops++; most = Math.max(most, up); freeLink(w); }
  console.log(`${on} ${deep ? '3D' : '2D'}: dropped without bounce, comes up again by more than 0.1 cell: ${hops}/160, at most ${most.toFixed(2)}`);
}
process.exit(0);
