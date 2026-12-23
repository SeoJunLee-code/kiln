// joins.ts (review-529b) with places and speeds at random: how often a crate without friction hops, is stopped, or leaves the floor, on many runs.
//   node hops.ts --root DIR --on box3d [--seed 1] [--n 3000]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box3d');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const f = (v: number): string => String(+v.toFixed(4)), get = (w: any, k: string): number => w.get(w.ids.get('c'), 'pos')[k] / 65536;

const N = +arg('--n', '3000'), SEED = +arg('--seed', '1'); let s = SEED * 7919; const r = (): number => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (const d of [0.5, 1, 1.5]) { let lost = 0, slow = 0, most = 0; const up = [0, 0, 0, 0], H = [0.1, 0.2, 0.5, 1];
  for (let i = 0; i < N; i++) { const S = [0.5, 1, 2][i % 3]!, v = 2 + 10 * r(), row = 1 + d / 2 + 0.05 + (3.9 - d) * r(), x0 = 1.5 + 2 * r();
    const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\nentity view\n  pos 0 -90 0\n  eye 0 -20 40\nentity f\n  pos 0 0 0\n  tiles plane=xz solid=# size=${S} depth=${S}\n    ${Array.from({ length: 12 }, (_, z) => Array.from({ length: 30 }, (_, x) => ((x % 6 === 4 && z % 5 === 0) || (z === 0 && x % 3 === 0) ? '.' : '#')).join('')).join('\n    ')}\nentity c\n  pos ${f((x0 - d / 2) * S)} ${f(-d * S)} ${f((row - d / 2) * S)}\n  box ${f(d * S)} ${f(d * S)} ${f(d * S)}\n  rigid friction=0\n  vel ${f(v * S)} 0 0\n`).world; let hi = 0; const T = Math.min(480, Math.round((20 / v) * 60)); for (let t = 0; t < T; t++) { step(w); hi = Math.max(hi, -get(w, 'y') / S - d); }
    if (get(w, 'y') / S + d > 0.3) lost++; if (get(w, 'x') / S + d / 2 < x0 + ((v * T) / 60) * 0.6) slow++; H.forEach((h, k) => { if (hi > h) up[k]!++; }); most = Math.max(most, hi); freeLink(w); }
  console.log(`${on} hops, crate of ${d}: up by over 0.1 / 0.2 / 0.5 / 1 cell ${up.join(' / ')} of ${N} (most ${most.toFixed(2)}), under 60% of its way ${slow}, left the floor ${lost}`); }
process.exit(0);
