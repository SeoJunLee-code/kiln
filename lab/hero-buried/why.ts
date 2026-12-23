// The rooms of bench/physbench/movergate.ts (the same scenes, keys and seeds), told apart by what was going on when the hero got 0.1 into a crate.
//   node lab/hero-buried/why.ts [--root DIR] [--runs N rooms] [--seed 0] [--floor tiles|solid] [--list] [--one K: every tick of room K] [--physics box2d]
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const { run } = await import(new URL('src/run.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
const physics = opt('--physics', 'box2d'), runs = Number(opt('--runs', '300')), seed = Number(opt('--seed', '0')), solid = opt('--floor', 'tiles') === 'solid', list = args.includes('--list'), one = Number(opt('--one', '-1'));
await loadBackend(physics);
const ONE = 65536, val = (w: any, name: string, c: string, f: string): number => ((w.get(w.ids.get(name)!, c)?.[f] as number | undefined) ?? 0) / ONE;
// `--old`: as movergate.ts told a crate's turn until this fix. `w || 1` takes a crate turned exactly half round (w = 0) for one stood on its end.
const old180 = args.includes('--old');
const angle = (w: any, n: string): number => { const q = w.get(w.ids.get(n)!, 'quat'); return !q ? 0 : 2 * Math.atan2(q.z / ONE, old180 ? q.w / ONE || 1 : q.w / ONE); };
const random = (at: number) => (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
const tiles = `entity map\n  pos 0 0\n  tiles\n    ${'#'.repeat(20)}\n${`    #${'.'.repeat(18)}#\n`.repeat(8)}    ${'#'.repeat(20)}\n`;
const walls = 'entity top\n  pos 0 0\n  box 20 1\n  solid\nentity left\n  pos 0 1\n  box 1 8\n  solid\nentity right\n  pos 19 1\n  box 1 8\n  solid\nentity floor\n  pos 0 9\n  box 20 1\n  solid\n';
// depth, and across which axis (0 x, 1 y of the world; 2, 3 the crate's own)
function depth(x: number, y: number, cx: number, cy: number, w: number, h: number, a: number, W = 0.8, H = 1): number[] {
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), dx = cx - x - W / 2, dy = cy - y - H / 2;
  const d = [(W + c * w + s * h) / 2 - Math.abs(dx), (H + s * w + c * h) / 2 - Math.abs(dy), (c * W + s * H + w) / 2 - Math.abs(dx * Math.cos(a) + dy * Math.sin(a)), (s * W + c * H + h) / 2 - Math.abs(dy * Math.cos(a) - dx * Math.sin(a))];
  const m = Math.min(...d); return [m, d.indexOf(m), dx, dy];
}
const round = (x: number, y: number, px: number, py: number, r: number): number[] => { const dx = px - x - 0.4, dy = py - y - 0.5, ox = Math.abs(dx) - 0.4, oy = Math.abs(dy) - 0.5; return [r - (ox < 0 && oy < 0 ? Math.max(ox, oy) : Math.hypot(Math.max(ox, 0), Math.max(oy, 0))), 0, dx, dy]; };
const rnd = random(77 + seed * 1009), n = runs; let some = 0, deep = 0, leaps = 0, wall = 0, out = 0, flung = 0; const shape = opt('--shape', 'box'); const kinds: Record<string, number> = {};
for (let k = 0; k < n; k++) {
  const crates = 3 + Math.floor(rnd() * 7), size: number[][] = []; let text = `world gravity=0,30 physics=${physics}\n${solid ? walls : tiles}entity hero\n  pos 1.2 8\n  box 0.8 1\n  vel\n  body\n  ctrl 4 12\n`;
  for (let i = 0; i < crates; i++) {
    const w = +(0.5 + rnd()).toFixed(2), tall = +(0.5 + rnd()).toFixed(2), h = shape === 'ball' ? w : tall; size.push([w, h]);
    text += `entity c${i}\n  pos ${(2.5 + rnd() * 14.5).toFixed(3)} ${(1.2 + rnd() * 5.5).toFixed(3)}\n  box ${w} ${h}\n  rigid ${shape === 'box' ? '' : `${shape} `}density=${(0.5 + rnd() * 4).toFixed(1)}\n`;
  }
  const keys: [number, string][] = [];
  for (let t = 1; t < 290; t += 10 + Math.floor(rnd() * 50)) {
    const key = rnd() < 0.7 ? 'right' : 'left', len = 10 + Math.floor(rnd() * 40); keys.push([t, `${key} down`], [t + len, `${key} up`]);
    if (rnd() < 0.6) { const u = t + Math.floor(rnd() * 15); keys.push([u, 'up down'], [u + 12, 'up up']); }
  }
  if (one >= 0 && k !== one) continue;
  let inWall = 0, gone = false, up = 0, most = 0, leap = 0, was = NaN, wasY = NaN, wasD: number[] = [], told = '', start = -1; const prev: number[][] = [];
  const { world } = run(text, { ticks: 300, input: `${keys.sort((a, b) => a[0] - b[0]).map((e) => e.join(' ')).join('\n')}\n`, each: (w: any) => {
    const x = val(w, 'hero', 'pos', 'x'), y = val(w, 'hero', 'pos', 'y'); if (!Number.isNaN(was)) leap = Math.max(leap, Math.abs(x - was));
    for (let i = 0; i < crates; i++) {
      const px = val(w, `c${i}`, 'pos', 'x') + size[i]![0]! / 2, py = val(w, `c${i}`, 'pos', 'y') + size[i]![1]! / 2, a = angle(w, `c${i}`);
      const [d, ax, dx, dy] = (shape === 'ball' ? round(x, y, px, py, size[i]![0]! / 2) : depth(x, y, px, py, size[i]![0]!, size[i]![1]!, a)) as [number, number, number, number], old = wasD[i] ?? 0, p = prev[i] ?? [px, py, a];
      { // the crate itself: how far a corner of it is past the room's walls, floor or ceiling, and how fast it rises
        const c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a)), ex = shape === 'ball' ? size[i]![0]! / 2 : (c * size[i]![0]! + sn * size[i]![1]!) / 2, ey = shape === 'ball' ? ex : (sn * size[i]![0]! + c * size[i]![1]!) / 2;
        inWall = Math.max(inWall, 1 - (px - ex), px + ex - 19, 1 - (py - ey), py + ey - 9); if (px < 1 || px > 19 || py < 1 || py > 9) gone = true;
        if (py - p[1]! < 0) up = Math.max(up, (p[1]! - py) * 60);
      }
      const hvx = x - was, hvy = y - wasY, bvx = px - p[0]!, bvy = py - p[1]!;
      if (one >= 0 && d > -0.03) console.log(`${w.tick} hero ${x.toFixed(4)} ${y.toFixed(4)} (${hvx.toFixed(4)} ${hvy.toFixed(4)}) vel ${val(w, 'hero', 'vel', 'x').toFixed(2)} ${val(w, 'hero', 'vel', 'y').toFixed(2)} c${i} ${px.toFixed(4)} ${py.toFixed(4)} a ${a.toFixed(4)} (${bvx.toFixed(4)} ${bvy.toFixed(4)} ${(a - p[2]!).toFixed(4)}) size ${size[i]} depth ${d.toFixed(4)} axis ${ax}`);
      if (old <= 0.02 && d > 0.02) start = w.tick;
      if (most <= 0.1 && d > 0.1) {
        const [d0] = depth(was, wasY, px, py, size[i]![0]!, size[i]![1]!, a) as [number];  // had the hero stayed
        const [d1] = depth(x, y, p[0]!, p[1]!, size[i]![0]!, size[i]![1]!, p[2]!) as [number]; // had the crate stayed
        const where = Math.abs(dy) / (1 + size[i]![1]!) > Math.abs(dx) / (0.8 + size[i]![0]!) ? (dy > 0 ? 'under' : 'over') : 'beside';
        const by = d1 - old > d0 - old ? 'hero moved' : 'crate moved', fast = d - old > 0.06 ? 'at once' : 'slowly';
        told = `${where}, ${by}, ${fast}`;
        if (list) console.log(`  #${k} tick ${w.tick} c${i} ${told}: ${old.toFixed(3)} -> ${d.toFixed(3)} (hero stayed ${d0.toFixed(3)}, crate stayed ${d1.toFixed(3)}) since ${start} hero ${hvx.toFixed(3)} ${hvy.toFixed(3)} crate ${bvx.toFixed(3)} ${bvy.toFixed(3)} at ${dx.toFixed(2)} ${dy.toFixed(2)}`);
      }
      most = Math.max(most, d); wasD[i] = d; prev[i] = [px, py, a];
    }
    was = x; wasY = y;
  } });
  freeLink(world);
  if (most > 0.02) some++; if (most > 0.1) { deep++; kinds[told] = (kinds[told] ?? 0) + 1; } if (leap > 0.15) leaps++; if (inWall > 0.1) wall++; if (gone) out++; if (up > 8) flung++;
}
console.log(`rooms ${n} floor=${solid ? 'solid' : 'tiles'} seed=${seed} 0.02=${some} 0.1=${deep} leapt=${leaps} | crates: 0.1 into a wall or the floor=${wall} out of the room=${out} thrown up faster than 8=${flung}`);
for (const [a, b] of Object.entries(kinds).sort((p, q) => q[1] - p[1])) console.log(`  ${String(b).padStart(4)} ${a}`);
