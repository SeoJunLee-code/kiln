// node room.ts ROOT K SEED [FROM TO] : one room of movergate `rooms`, ticks where hero or the crate it touches moves
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const [root0, ks, ss, f0, t0] = process.argv.slice(2), R = pathToFileURL(resolve(root0!) + '/').href, K = Number(ks), seed = Number(ss ?? 0), F = Number(f0 ?? 0), T = Number(t0 ?? 300);
const { run } = await import(R + 'src/run.ts'), { loadBackend } = await import(R + "src/physics.ts"); const { freeLink } = await import(R + "src/physics.ts"); await loadBackend('box2d'); const ONE = 65536;
const random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
const room = `world gravity=0,30 physics=box2d\nentity map\n  pos 0 0\n  tiles\n    ${'#'.repeat(20)}\n${`    #${'.'.repeat(18)}#\n`.repeat(8)}    ${'#'.repeat(20)}\n`;
const rnd = random(77 + seed * 1009);
for (let k = 0; k <= K; k++) {
  const crates = 3 + Math.floor(rnd() * 7); let text = `${room}entity hero\n  pos 1.2 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
  for (let i = 0; i < crates; i++) { const w = +(0.5 + rnd()).toFixed(2), h = +(0.5 + rnd()).toFixed(2); text += `entity c${i}\n  pos ${(2.5 + rnd() * 14.5).toFixed(3)} ${(1.2 + rnd() * 5.5).toFixed(3)}\n  box ${w} ${h}\n  rigid density=${(0.5 + rnd() * 4).toFixed(1)}\n`; }
  const keys: [number, string][] = [];
  for (let t = 1; t < 290; t += 10 + Math.floor(rnd() * 50)) { const key = rnd() < 0.7 ? 'right' : 'left', len = 10 + Math.floor(rnd() * 40); keys.push([t, `${key} down`], [t + len, `${key} up`]); if (rnd() < 0.6) { const u = t + Math.floor(rnd() * 15); keys.push([u, 'up down'], [u + 12, 'up up']); } }
  if (k < K && !process.env.SCAN) continue;
  if (process.env.SCAN) { let was = NaN, leap = 0, at = 0; freeLink(run(text, { ticks: 300, input: keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n') + '\n', each: (w: any) => { const x = w.get(w.ids.get('hero'), 'pos').x / ONE; if (Math.abs(x - was) > leap) { leap = Math.abs(x - was); at = w.tick; } was = x; } }).world); if (leap > 0.15) console.log(`seed ${seed} room ${k} leap ${leap.toFixed(3)} at ${at}`); continue; }
  if (process.env.SCENE) console.log(text);
  const g = (w: any, n: any, c: string, f: string): number => (w.get(typeof n === 'string' ? w.ids.get(n) : n, c)?.[f] ?? 0) / ONE; let was = NaN;
  console.log(keys.map((e) => e.join(' ')).join(', '));
  run(text, { ticks: 300, input: keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n') + '\n', each: (w: any) => {
    const lw = w.link?.world; if (lw && !lw.tapped && process.env.TAP) { lw.tapped = 1; const pu = lw.push.bind(lw), mv = lw.moveKinematic.bind(lw); lw.push = (id: any, j: any, at: any) => { if (w.tick >= F - 1 && w.tick <= T) console.log('   push', w.names[id], j.map((v: number) => v.toFixed(3)).join(','), new Error().stack!.split('\n').slice(2, 4).map((l) => l.trim().split(' ')[1]).join('<')); pu(id, j, at); }; lw.moveKinematic = (id: any, a: any, put: any, r: any) => { if (w.tick >= F - 1 && w.tick <= T) console.log('   move', w.names[id], a.map((v: number) => v.toFixed(3)).join(','), put); mv(id, a, put, r); }; }
    const x = g(w, 'hero', 'pos', 'x'), y = g(w, 'hero', 'pos', 'y'), h = w.ids.get('hero'), d = x - was; was = x;
    if (w.tick < F || w.tick > T) return;
    const l = w.link, near = l ? l.world.touching(h) : [], ang = (n: any): number => { const q = w.get(n, 'quat'); return 2 * Math.atan2(q.z, q.w) * 57.3; };
    console.log(`${w.tick}${Math.abs(d) > 0.15 ? ' LEAP' : ''} hero ${x.toFixed(3)} ${y.toFixed(3)} d ${d.toFixed(3)} v ${g(w, h, 'vel', 'x').toFixed(2)} ${g(w, h, 'vel', 'y').toFixed(2)}` + (process.env.ALL ? process.env.ALL.split(',').map((n) => ({ key: w.ids.get(n), j: near.find((t: any) => t.key === w.ids.get(n))?.j ?? [] })) : near).map((t: any) => t.key === undefined || !w.has(t.key, 'rigid') ? '' : ` | ${w.names[t.key]} at ${(g(w, t.key, 'pos', 'x') + g(w, t.key, 'box', 'w') / 2).toFixed(3)} ${(g(w, t.key, 'pos', 'y') + g(w, t.key, 'box', 'h') / 2).toFixed(3)} ang ${ang(t.key).toFixed(1)} v ${g(w, t.key, 'vel', 'x').toFixed(2)} ${g(w, t.key, 'vel', 'y').toFixed(2)} w ${g(w, t.key, 'spin', 'z').toFixed(2)} j ${t.j.map((v: number) => v.toFixed(2)).join(',')} m ${l.world.mass(t.key).toFixed(2)}`).join(''));
  } });
}
