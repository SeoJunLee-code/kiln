// #529 at 66f95db, 3D: floor plans plans.ts does not have, bodies put down on them (K) and crossing them any way at any speed (T). What is asked is in CRITERIA.ko.md.
//   node wide.ts --root DIR --on box3d|rapier --part K|T [--seed 1] [--n 60] [--only ball] [--dump]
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

if (part === 'K') {
  const BOD: [string, number, string, number][] = [['ball', 0.2, 'ball', 1], ['ball', 0.5, 'ball', 1], ['ball', 1, 'ball', 1], ['ball', 2, 'ball', 1], ['crate slick', 0.8, 'friction=0', 1], ['crate', 0.3, '', 1], ['crate', 1.5, '', 1], ['capsule', 0.5, 'capsule', 1], ['cylinder', 0.6, 'cylinder', 1], ['stack of 5', 1.2, '', 5]];
  for (const [nm, d, more, k] of BOD) {
    if (!nm.includes(arg('--only', ''))) continue;
    let n = 0, off = 0, sunk = 0, most = 0; const by: Record<string, number> = {};
    for (const kind of KINDS) { const r = rng(SEED * 1000 + 31 + Math.round(d * 100)); for (let i = 0; i < EACH; i++) {
      const g = MAPS[kind]!(r), D = [1, 0.25, 3][i % 3]!, hz = [30, 60, 120][Math.floor(i / 3) % 3]!, G = [10, 20, 40][Math.floor(i / 9) % 3]!, long = nm === 'capsule' ? 2 * d : d; let x = 0, z = 0, tries = 0;
      do { x = r() * N; z = r() * N; } while (!ok(g, x, z, long / 2) && tries++ < 4000); if (tries >= 4000) continue; n++;
      // A capsule is made upright and laid along x by a quarter turn about its middle.
      const w = parseScene(`${head(hz, G)}${tiles(g, D)}${Array.from({ length: k }, (_, q) => `entity c${q}\n  pos ${f(x - d / 2)} ${f(-d * (q + 0.5) - long / 2)} ${f(z - d / 2)}\n  box ${d} ${long} ${d}\n  rigid ${more}\n${long > d ? '  quat 0 0 0.70711 0.70711\n' : ''}`).join('')}`).world;
      for (let t = 0; t < 10 * hz; t++) step(w);
      let o = 0; for (let q = 0; q < k; q++) o = Math.max(o, Math.hypot(get(w, `c${q}`, 'pos', 'x') + d / 2 - x, get(w, `c${q}`, 'pos', 'z') + d / 2 - z)); const s = get(w, 'c0', 'pos', 'y') + long / 2 + d / 2; freeLink(w);
      if (o > 0.05) { off++; by[kind] = (by[kind] ?? 0) + 1; if (dump) console.log(`   ${kind} thick ${D} ${hz} Hz g ${G} at ${f(x)},${f(z)}: moved ${o.toFixed(2)}, low ${s.toFixed(3)}`); } if (s > 0.03) sunk++; most = Math.max(most, o);
    } }
    console.log(`${on} K ${nm} ${d}: moved over 0.05 ${off}/${n} (most ${most.toFixed(2)}), sunk over 0.03 ${sunk}   ${JSON.stringify(by)}`);
  }
}
if (part === 'T') for (const [nm, more] of [['ball', 'ball'], ['crate slick', 'friction=0'], ['crate 0.1', 'friction=0.1'], ['crate 0.3', 'friction=0.3']] as [string, string][]) {
  if (!nm.includes(arg('--only', ''))) continue;
  let n = 0, slow = 0, stop = 0, hop = 0, lost = 0; const at: number[] = [0, 0, 0]; const cnt: number[] = [0, 0, 0];
  for (const kind of KINDS) { const r = rng(SEED * 1000 + 53); let done = 0, tries = 0; while (done < EACH && tries++ < 40 * EACH) {
    const g = MAPS[kind]!(r), D = [1, 0.25, 3][done % 3]!, d = 0.25 * 10 ** r(), L = 4, ang = 2 * Math.PI * r(), v = 0.5 * 30 ** r(), cx = Math.cos(ang), cz = Math.sin(ang); let x = 0, z = 0, free = false;
    for (let k = 0; k < 150 && !free; k++) { x = r() * N; z = r() * N; free = true; for (let q = 0; q <= L + 0.2 && free; q += 0.2) free = ok(g, x + cx * q, z + cz * q, 0.72 * d); } if (!free) continue; done++; n++;
    const go = (ground: string): [number, number] => { const w = parseScene(`${head(60, 20)}${ground}entity c\n  pos ${f(x - d / 2)} ${f(-d)} ${f(z - d / 2)}\n  box ${f(d)} ${f(d)} ${f(d)}\n  rigid ${more}\n  vel ${f(v * cx)} 0 ${f(v * cz)}\n`).world; let hi = 0; for (let t = 0; t < Math.min(600, Math.round((L / v) * 60)); t++) { step(w); hi = Math.max(hi, -d - get(w, 'c', 'pos', 'y')); } const way = (get(w, 'c', 'pos', 'x') + d / 2 - x) * cx + (get(w, 'c', 'pos', 'z') + d / 2 - z) * cz; freeLink(w); return [way, hi]; };
    const a = go(tiles(g, D)), b = go(solid(D)), of = a[0] / b[0], s = v < 1.5 ? 0 : v < 5 ? 1 : 2; cnt[s]!++; lost += Math.max(0, 1 - of);
    if (of < 0.8) { slow++; at[s]!++; if (dump) console.log(`   ${kind} thick ${D} size ${d.toFixed(2)} speed ${v.toFixed(2)} angle ${((ang * 180) / Math.PI).toFixed(0)}: ${of.toFixed(2)}`); } if (of < 0.2) stop++; if (a[1] > b[1] + 0.2) hop++;
  } }
  console.log(`${on} T ${nm}: under 80% ${slow}/${n} (speed under 1.5, 5, 15: ${at.map((v, i) => `${v}/${cnt[i]}`)}), under 20% ${stop}, up over 0.2 ${hop}, way lost on average ${((100 * lost) / n).toFixed(1)}%`);
}
process.exit(0);
