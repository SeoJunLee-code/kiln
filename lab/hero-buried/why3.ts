// The rooms of why.ts in 3D: a hero in a walled room, crates (or balls) that rain on it, random keys. How deep did it get into one?
//   node lab/hero-buried/why3.ts [--root DIR] [--runs 1000] [--seed 0] [--physics box3d|rapier] [--shape box|ball] [--list]
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const { parseScene } = await import(new URL('src/scene.ts', root).href), { parseInput, step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
const physics = opt('--physics', 'box3d'), runs = Number(opt('--runs', '1000')), seed = Number(opt('--seed', '0')), shape = opt('--shape', 'box'), list = args.includes('--list');
await loadBackend(physics);
const ONE = 65536, random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
type V = number[];
const dot = (a: V, b: V): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!, cross = (a: V, b: V): V => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const X: V[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Least overlap of an unturned box (half `h`) and one turned by quat `q` (half `g`), `d` apart, over their 15 axes; 0 or less: apart. */
function depth(h: V, g: V, d: V, q: V): number {
  const [x, y, z, w] = q as [number, number, number, number], A: V[] = [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]];
  let least = Infinity;
  for (const n0 of [...X, ...A, ...X.flatMap((e) => A.map((a) => cross(e, a)))]) {
    const l = Math.hypot(...n0); if (l < 1e-3) continue;
    const n = n0.map((c) => c / l);
    least = Math.min(least, h[0]! * Math.abs(n[0]!) + h[1]! * Math.abs(n[1]!) + h[2]! * Math.abs(n[2]!) + g[0]! * Math.abs(dot(A[0]!, n)) + g[1]! * Math.abs(dot(A[1]!, n)) + g[2]! * Math.abs(dot(A[2]!, n)) - Math.abs(dot(d, n)));
  }
  return least;
}
const rnd = random(177 + seed * 1009); let some = 0, deep = 0, leaps = 0, flung = 0, gone = 0; const worst: number[] = [];
for (let k = 0; k < runs; k++) {
  const n = 4 + Math.floor(rnd() * 9), S: V[] = [], g = 20 + rnd() * 15;
  let text = `world hz=60 gravity=0,${g.toFixed(1)} physics=${physics}\nentity floor\n  pos -8 0 -8\n  box 16 1 16\n  solid\n`;
  for (const [i, b] of ['-8 -9 -8\n  box 16 1 16', '-5 -8 -5\n  box 1 8 10', '4 -8 -5\n  box 1 8 10', '-5 -8 -5\n  box 10 8 1', '-5 -8 4\n  box 10 8 1'].entries()) text += `entity w${i}\n  pos ${b}\n  solid\n`;
  text += 'entity hero\n  pos -0.4 -1 -0.4\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12 xz\n';
  for (let i = 0; i < n; i++) {
    const w = 0.5 + rnd(), h = shape === 'ball' ? w : 0.5 + rnd(), d = shape === 'ball' ? w : 0.5 + rnd(); S.push([w / 2, h / 2, d / 2]);
    text += `entity c${i}\n  pos ${(-3.9 + rnd() * 6.2).toFixed(3)} ${(-7.9 + rnd() * 4.5).toFixed(3)} ${(-3.9 + rnd() * 6.2).toFixed(3)}\n  box ${w.toFixed(3)} ${h.toFixed(3)} ${d.toFixed(3)}\n  rigid ${shape} density=${(0.5 + rnd() * 4).toFixed(1)}\n`;
  }
  const keys: [number, string][] = [];
  for (let t = 1; t < 230; t += 10 + Math.floor(rnd() * 40)) {
    const key = ['right', 'left', 'up', 'down'][Math.floor(rnd() * 4)]!; keys.push([t, `${key} down`], [t + 10 + Math.floor(rnd() * 30), `${key} up`]);
    if (rnd() < 0.6) { const u = t + Math.floor(rnd() * 15); keys.push([u, 'a down'], [u + 12, 'a up']); }
  }
  const w = parseScene(text).world, input = parseInput(`${keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n')}\n`), hero = w.ids.get('hero')!;
  let most = 0, leap = 0, up = 0, was: V | null = null; const old: number[] = [];
  for (let t = 0; t < 240; t++) {
    step(w, input);
    const p: any = w.get(hero, 'pos'), c = [p.x / ONE + 0.4, p.y / ONE + 0.5, p.z / ONE + 0.4];
    if (was) leap = Math.max(leap, Math.hypot(c[0]! - was[0]!, c[2]! - was[2]!)); was = c;
    for (let i = 0; i < n; i++) {
      const id = w.ids.get(`c${i}`)!, b: any = w.get(id, 'pos'), q: any = w.get(id, 'quat'), v: any = w.get(id, 'vel'), s = S[i]!, at = [b.x / ONE + s[0]!, b.y / ONE + s[1]!, b.z / ONE + s[2]!], d = at.map((e, j) => e - c[j]!);
      if (Math.abs(at[0]!) > 4 || Math.abs(at[2]!) > 4 || at[1]! > 0 || at[1]! < -8) gone++;
      up = Math.max(up, -(v?.y ?? 0) / ONE);
      if (Math.hypot(...d) > 0.9 + Math.hypot(...s)) continue;
      const e = shape === 'ball' ? s[0]! - Math.hypot(...d.map((o, j) => Math.max(Math.abs(o) - [0.4, 0.5, 0.4][j]!, 0))) : depth([0.4, 0.5, 0.4], s, d, q ? [q.x / ONE, q.y / ONE, q.z / ONE, q.w / ONE] : [0, 0, 0, 1]);
      if (list && most <= 0.1 && e > 0.1) console.log(`  #${k} tick ${t} c${i} ${(old[i] ?? 0).toFixed(3)} -> ${e.toFixed(3)} at ${d.map((o) => o.toFixed(2))} crate v ${[v.x, v.y, v.z].map((o: number) => (o / ONE).toFixed(1))}`);
      most = Math.max(most, e); old[i] = e;
    }
  }
  freeLink(w);
  worst.push(most); if (most > 0.02) some++; if (most > 0.1) deep++; if (leap > 0.15) leaps++; if (up > 10) flung++;
}
console.log(`3D rooms ${runs} ${physics} ${shape} seed=${seed} 0.02=${some} 0.1=${deep} deepest=${Math.max(...worst).toFixed(3)} leapt=${leaps} | crates out of the room=${gone} thrown up faster than 10=${flung}`);
