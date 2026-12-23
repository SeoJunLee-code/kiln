// #526 with #529's 928f89b, 3D: creep.ts (review-529f) with ice among the cells (--plain: the same maps with no surface). Slow bodies with next to no friction, any way, over floor plans. How many are over 0.1 of a cell low while the whole of them is over solid cells, for how long, and whether they go through.
//   node icecreep.ts --root DIR --on box3d [--plain] [--seed 101] [--n 200] [--dump]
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

const plain = process.argv.includes('--plain');
for (const [fr, ice] of [[0, 0], [0, 0.05], [0.5, 0], [0.5, 0.05]] as const) { let n = 0, dip = 0, long = 0, thru = 0, hole = 0, most = 0, mostT = 0; const by: number[] = [0, 0, 0];
  for (const kind of KINDS) { const r = rng(SEED * 1000 + 61); let done = 0, tries = 0; while (done < EACH && tries++ < 40 * EACH) {
    const g = MAPS[kind]!(r), D = [1, 0.25, 3][done % 3]!, d = 0.3 * (2.5 / 0.3) ** r(), L = 4, ang = 2 * Math.PI * r(), v = 0.3 * 10 ** r(), cx = Math.cos(ang), cz = Math.sin(ang); let x = 0, z = 0, free = false;
    for (let k = 0; k < 150 && !free; k++) { x = r() * N; z = r() * N; free = true; for (let q = 0; q <= L + 0.2 && free; q += 0.2) free = ok(g, x + cx * q, z + cz * q, 0.72 * d); } if (!free) continue; done++; n++;
    const q = rng(done * 97 + SEED), c5 = Array.from({ length: 6 }, () => [q() * N, q() * N, 2 + q() * 3]), mix = done % 2, floor = `entity f\n  pos 0 0 0\n  tiles plane=xz solid=#~ depth=${D}\n    ${g.map((l, b) => l.map((c, a) => (!c ? '.' : (mix ? q() < 0.4 : c5.some(([A, B, R]) => Math.hypot(a - A!, b - B!) < R!)) ? '~' : '#')).join('')).join('\n    ')}\n${plain ? '' : `  surface friction=${ice} chars=~\n`}`;
    const w = parseScene(`${head(60, 20)}${floor}entity c\n  pos ${f(x - d / 2)} ${f(-d)} ${f(z - d / 2)}\n  box ${f(d)} ${f(d)} ${f(d)}\n  rigid friction=${fr}\n  vel ${f(v * cx)} 0 ${f(v * cz)}\n`).world; let low = 0, over = 0, T = 0, gone = '';
    for (let t = 0; t < Math.min(900, Math.round((L / v) * 60)); t++) { step(w); const e = get(w, 'c', 'pos', 'y') + d, X = get(w, 'c', 'pos', 'x') + d / 2, Z = get(w, 'c', 'pos', 'z') + d / 2, on = ok(g, X, Z, 0.5 * d); if (e > 0.4 * d + 0.1) { gone = ok(g, X, Z, 0.45 * d) ? 'thru' : 'hole'; break; } if (on) { low = Math.max(low, e); if (e > 0.05) { over++; T = Math.max(T, over); } else over = 0; } else over = 0; } freeLink(w);
    if (gone === 'thru') thru++; if (gone === 'hole') hole++; if (low > 0.1) { dip++; by[v < 0.65 ? 0 : v < 1.4 ? 1 : 2]!++; if (dump) console.log(`   ${kind} thick ${D} size ${d.toFixed(2)} speed ${v.toFixed(2)} angle ${((ang * 180) / Math.PI).toFixed(0)} from ${x.toFixed(2)},${z.toFixed(2)}: low ${low.toFixed(3)}, ${T} ticks`); } if (T > 30) long++; most = Math.max(most, low); mostT = Math.max(mostT, T); } }
  console.log(`${on} ${plain ? 'plain ' : ''}icecreep friction ${fr}, ice ${ice}: dipped over 0.1 on whole ground ${dip}/${n} (speed under 0.65, under 1.4, over: ${by.join(' ')}), most ${most.toFixed(3)}, over 0.05 low for more than 30 ticks ${long} (longest ${mostT}), through ${thru}, into a hole ${hole}`); }
process.exit(0);
