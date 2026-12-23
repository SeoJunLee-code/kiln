// #529 at 66f95db, 3D: floor plans plans.ts does not have, bodies crossing them any way at any speed: how many end in a hole their way does not meet, or go through the floor. What is asked is in CRITERIA.ko.md.
//   node fell.ts --root DIR --on box3d|rapier [--seed 1] [--n 60] [--only ball] [--dump]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box3d'), part = arg('--part', 'K'), SEED = +arg('--seed', '1'), EACH = +arg('--n', '60'), dump = process.argv.includes('--dump');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts');
await import(R + 'src/round.ts'); await loadBackend(on);
const rng = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const f = (v: number): string => String(+v.toFixed(4)), get = (w: any, n: string, c: string, k: string): number => w.get(w.ids.get(n), c)[k] / 65536;
const N = 24, make = (at: (x: number, y: number) => boolean): boolean[][] => Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => at(x, y)));
const MAPS: Record<string, (r: () => number) => boolean[][]> = {
  rings: (r) => { const p = 5 + Math.floor(r() * 3), c = 8 + r() * 8; return make((x, y) => Math.hypot(x - c, y - c) % p > 1.6); },
  spiral: (r) => { const w = 3 + Math.floor(r() * 2); return make((x, y) => { const d = Math.min(x, y, N - 1 - x, N - 1 - y); return d % (w + 1) !== w || (x - y === (d % 2 ? 1 : -1)); }); },
  blobs: (r) => { const k = 2 + Math.floor(r() * 2), p = 0.55 + 0.3 * r(), B = Array.from({ length: 400 }, () => r() < p); return make((x, y) => B[Math.floor(y / k) * 20 + Math.floor(x / k)]!); },
  bands: (r) => { const s = 1 + Math.floor(r() * 3), p = 6 + Math.floor(r() * 4); return make((x, y) => (Math.floor(x / s) + y) % p > 1); },
  lace: (r) => { const p = 0.78 + 0.15 * r(), B = Array.from({ length: N * N }, () => r() < p); return make((x, y) => B[y * N + x]!); },
};
const KINDS = Object.keys(MAPS), tiles = (g: boolean[][], D: number): string => `entity f\n  pos 0 0 0\n  tiles plane=xz solid=# depth=${D}\n    ${g.map((q) => q.map((c) => (c ? '#' : '.')).join('')).join('\n    ')}\n`;
const solid = (D: number): string => `entity f\n  pos -20 0 -20\n  box 64 ${D} 64\n  solid\n`, head = (hz: number, g: number): string => `world hz=${hz} gravity=0,${g} physics=${on}\nentity view\n  pos 0 -90 0\n  eye 0 -20 40\n`;
const ok = (g: boolean[][], x: number, z: number, m: number): boolean => { for (let a = Math.floor(x - m); a <= Math.floor(x + m); a++) for (let b = Math.floor(z - m); b <= Math.floor(z + m); b++) if (!g[b]?.[a]) return false; return true; };

let FATE = '';
for (const [nm, more] of [['ball', 'ball'], ['crate 0', 'friction=0'], ['crate 0.02', 'friction=0.02'], ['crate 0.1', 'friction=0.1'], ['crate 0.3', 'friction=0.3'], ['crate 0.5', '']] as [string, string][]) {
  if (!nm.includes(arg('--only', ''))) continue;
  let hole = 0, thru = 0, n = 0, slow = 0, stop = 0, hop = 0, lost = 0; const at: number[] = [0, 0, 0]; const cnt: number[] = [0, 0, 0];
  for (const kind of KINDS) { const r = rng(SEED * 1000 + 53); let done = 0, tries = 0; while (done < EACH && tries++ < 40 * EACH) {
    const g = MAPS[kind]!(r), D = [1, 0.25, 3][done % 3]!, d = 0.25 * 10 ** r(), L = 4, ang = 2 * Math.PI * r(), v = 0.5 * 30 ** r(), cx = Math.cos(ang), cz = Math.sin(ang); let x = 0, z = 0, free = false;
    for (let k = 0; k < 150 && !free; k++) { x = r() * N; z = r() * N; free = true; for (let q = 0; q <= L + 0.2 && free; q += 0.2) free = ok(g, x + cx * q, z + cz * q, 0.72 * d); } if (!free) continue; done++; n++;
    const go = (ground: string): [number, number] => { const w = parseScene(`${head(60, 20)}${ground}entity c\n  pos ${f(x - d / 2)} ${f(-d)} ${f(z - d / 2)}\n  box ${f(d)} ${f(d)} ${f(d)}\n  rigid ${more}\n  vel ${f(v * cx)} 0 ${f(v * cz)}\n`).world; let hi = 0; for (let t = 0; t < Math.min(600, Math.round((L / v) * 60)); t++) { step(w); hi = Math.max(hi, -d - get(w, 'c', 'pos', 'y')); const low = get(w, 'c', 'pos', 'y') + d; if (!FATE && low > 0.4 * d + 0.1) { const X = get(w, 'c', 'pos', 'x') + d / 2, Z = get(w, 'c', 'pos', 'z') + d / 2; FATE = ok(g, X, Z, 0.45 * d) ? 'THROUGH' : 'hole'; if (dump) console.log(`   ${nm} ${kind} thick ${D} size ${d.toFixed(2)} speed ${v.toFixed(2)} at ${X.toFixed(2)},${Z.toFixed(2)} from ${x.toFixed(2)},${z.toFixed(2)}: ${FATE}`); break; } } const way = (get(w, 'c', 'pos', 'x') + d / 2 - x) * cx + (get(w, 'c', 'pos', 'z') + d / 2 - z) * cz; freeLink(w); return [way, hi]; };
    FATE = ''; const a = go(tiles(g, D)); if (FATE === 'hole') hole++; if (FATE === 'THROUGH') thru++; FATE = 'x'; const b = go(solid(D)), of = a[0] / b[0], s = v < 1.5 ? 0 : v < 5 ? 1 : 2; cnt[s]!++; lost += Math.max(0, 1 - of);
    if (of < 0.8) { slow++; at[s]!++; if (dump) console.log(`   ${kind} thick ${D} size ${d.toFixed(2)} speed ${v.toFixed(2)} angle ${((ang * 180) / Math.PI).toFixed(0)}: ${of.toFixed(2)}`); } if (of < 0.2) stop++; if (a[1] > b[1] + 0.2) hop++;
  } }
  console.log(`${on} ${nm}: fell into a hole its way does not meet ${hole}/${n}, through the floor ${thru}, under 80% ${slow}, up over 0.2 ${hop}`);
}
process.exit(0);
