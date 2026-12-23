// #529 at 66f95db, 3D: one crate without friction sliding slowly over the join of two broad pieces, traced. The plan has one hole.
//   node one.ts --root DIR --on box3d|rapier [--fr 0] [--v 1.5] [--d 1] [--secs 20]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box3d'), fr = arg('--fr', '0'), v = +arg('--v', '1.5'), d = +arg('--d', '1'), secs = +arg('--secs', '20'), quiet = process.argv.includes('--count');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const PLAN = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x === 5 && y === 4) || (x === 10 && y === 9) ? '.' : '#')).join(''));
let bad = 0, n = 0, deepest = 0, stop = 0; const show: string[] = [];
for (const row of quiet ? Array.from({ length: 24 }, (_, i) => 1.1 + i * 0.57) : [+arg('--row', '6.3')]) for (const dir of [0, 1]) for (const at of quiet ? [1.2, 1.45, 1.7, 1.95] : [1.45]) {
  const x = dir ? row : at, z = dir ? at : row; if (row > 14.4) continue;
  // Its way meets no hole.
  let free = true; for (let q = 0; q < 12; q += 0.1) for (const e of [-0.72 * d, 0, 0.72 * d]) { const a = Math.floor(dir ? row + e : at + q), b = Math.floor(dir ? at + q : row + e); if (PLAN[b]?.[a] !== '#') free = false; } if (!free) continue; n++;
  const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\nentity view\n  pos 0 -90 0\n  eye 0 -20 40\nentity f\n  pos 0 0 0\n  tiles plane=xz solid=# depth=1\n    ${PLAN.join('\n    ')}\nentity c\n  pos ${x - d / 2} ${-d} ${z - d / 2}\n  box ${d} ${d} ${d}\n  rigid friction=${fr}\n  vel ${dir ? 0 : v} 0 ${dir ? v : 0}\n`).world, id = w.ids.get('c'), g = (c: string, k: string): number => w.get(id, c)[k] / 65536;
  let low = 0, at0 = 0; const T = quiet ? Math.round((11 / v) * 60) : secs * 60;
  for (let t = 0; t < T; t++) { step(w); const l = g('pos', 'y') + d, go = g('pos', dir ? 'z' : 'x') + d / 2; if (go > 14.6) break; if (l > low) { low = l; at0 = go; } if (!quiet && (t % 60 === 59 || (l > 0.02 && l < 0.2 && t % 6 === 0 && show.length < 30))) show.push(`t ${t} at ${go.toFixed(3)} low ${l.toFixed(3)} speed ${g('vel', dir ? 'z' : 'x').toFixed(3)} turn ${['x', 'y', 'z'].map((k) => (w.get(id, 'quat')?.[k] / 65536).toFixed(3)).join(',')}`); }
  const way = g('pos', dir ? 'z' : 'x') + d / 2 - at; if (low > 0.03) { bad++; if (show.length < 6 && quiet) show.push(`${dir ? 'z' : 'x'} row ${row.toFixed(2)} from ${at}: low ${low.toFixed(3)} at ${at0.toFixed(2)}`); } if (way < 5) stop++; deepest = Math.max(deepest, low); freeLink(w);
}
console.log(`${on} crate ${d}, friction ${fr}, speed ${v}: in the floor by over 0.03 ${bad}/${n} (deepest ${deepest.toFixed(3)}), went less than 5 of 11 cells ${stop}${show.length ? '\n   ' + show.join('\n   ') : ''}`);
process.exit(0);
