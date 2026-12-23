// #543 at be1707fb. What is asked is in CRITERIA.ko.md.
//   node star.ts --root DIR --on box2d|box3d --part S|T|U [--n 300] [--hz 30] [--seed 1]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box2d'), part = arg('--part', 'S'), N = +arg('--n', '300'), SEED = arg('--seed', '1'), hz = +arg('--hz', '30'), deep = on === 'box3d';
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts');
await import(R + 'src/round.ts'); await loadBackend(on);
const ONE = 65536;
const rng = (s: string) => { let a = 2166136261; for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const lu = (r: () => number, a: number, b: number): number => a * (b / a) ** r();
const f = (v: number): string => v.toFixed(5), z = deep ? ' 0' : '';
const head = (g: number): string => `world hz=${hz} gravity=0,${g} physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}`;
const body = (n: string, x: number, y: number, s: number, m: number, joint: string): string => `entity ${n}\n  pos ${f(x - s / 2)} ${f(y - s / 2)}${deep ? ' ' + f(-s / 2) : ''}\n  box ${f(s)} ${f(s)}${deep ? ' ' + f(s) : ''}\n  rigid density=${f(m / (deep ? s ** 3 : s * s))}\n${joint}`;
const mid = (w: any, n: string): number[] => { const i = w.ids.get(n), p = w.get(i, 'pos'), b = w.get(i, 'box'); return [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, deep ? (p.z + b.d / 2) / ONE : 0]; };
const speed2 = (w: any, n: string): number => { const v = w.get(w.ids.get(n), 'vel'); return (v.x ** 2 + v.y ** 2 + (v.z ?? 0) ** 2) / ONE ** 2; };

if (part === 'S') {
  let over = 0, bad = 0, most = 0; const ex: string[] = [];
  for (let k = 0; k < N; k++) {
    const r = rng(`S${SEED}/${hz}/${k}`), n = 2 + Math.floor(r() * 4), hub = lu(r, 0.003, 0.3), names = ['hub'], ms = [hub], S: { to: string; stiff: number; len: number; x: number; y: number }[] = [];
    let t = head(0) + body('hub', 0, 0, 0.4, hub, ''), E0 = 0; const say: string[] = [];
    for (let i = 0; i < n; i++) {
      // An end on the world is a held body: a spring joins one body to one other, and the hub has no joint of its own.
      const held = r() < 0.25, a = (2 * Math.PI * (i + 0.6 * r())) / n, d = 1.5 + 1.5 * r(), stiff = lu(r, 10, 30000), m = lu(r, 0.01, 3), zeta = r() < 0.4 ? 0 : lu(r, 0.01, 0.5), len = d * (0.8 + 0.45 * r()), moves = held ? hub : (m * hub) / (m + hub), x = d * Math.cos(a), y = d * Math.sin(a), damp = 2 * zeta * Math.sqrt(stiff * moves);
      const mm = held ? 1000 : m; names.push(`e${i}`); ms.push(mm); S.push({ to: `e${i}`, stiff, len, x, y }); E0 += (stiff * (d - len) ** 2) / 2; say.push(`${stiff.toFixed(0)}/${zeta.toFixed(2)}`);
      t += body(`e${i}`, x, y, 0.4, mm, `  joint spring hub 0 0${z} length=${f(len)} stiff=${f(stiff)}${damp ? ` damp=${f(damp)}` : ''}\n`);
    }
    const w = parseScene(t).world; let top = 0, nan = false;
    for (let q = 0; q < 20 * hz; q++) {
      step(w); let e = 0; const h = mid(w, 'hub');
      names.forEach((name, i) => { e += (ms[i]! * speed2(w, name)) / 2; });
      for (const s of S) { const p = mid(w, s.to); e += (s.stiff * (Math.hypot(p[0]! - h[0]!, p[1]! - h[1]!, p[2]! - h[2]!) - s.len) ** 2) / 2; }
      if (!Number.isFinite(e)) { nan = true; break; } top = Math.max(top, e / E0);
    }
    freeLink(w); if (nan) { bad++; continue; } most = Math.max(most, top);
    if (top > 1.2) { over++; if (ex.length < 4) ex.push(`#${k} hub ${hub.toFixed(3)} springs ${say.join(' ')}: ${top.toFixed(2)}`); }
  }
  console.log(`${on} S ${hz} Hz: energy over 1.2 ${over}/${N}, NaN ${bad}, most ${most.toFixed(2)}   ${ex.join('; ')}`);
} else {
  let off = 0, twice = 0, lost = 0; const ex: string[] = [];
  for (let k = 0; k < N; k++) {
    const r = rng(`${part}${SEED}/${hz}/${k}`), T = part === 'T', d = T ? lu(r, 0.1, 0.6) : lu(r, 0.15, 0.35), load = lu(r, 1, 20), stiff = T ? lu(r, 200, 5000) : lu(r, 1000, 6000), zeta = T ? lu(r, 0.01, 1) : 0.5, m = d ** (deep ? 3 : 2), charms = T ? 1 + Math.floor(3 * r()) : 0;
    let extra = 0, t = head(30) + body('ring', 0, 0, d, m, `  joint spring world 0 -2${z} length=2 stiff=${f(stiff)} damp=${f(2 * zeta * Math.sqrt(stiff * load))}\n`) + body('load', 0, 2, 0.6, load, `  joint rope ring 0 0${z} length=2\n`); const say: string[] = [];
    for (let i = 0; i < charms; i++) {
      const cs = lu(r, 30, 3000), cm = lu(r, 0.02, 0.3), a = (i - 1) * 0.9 + 0.45, cz = r(), bare = r() < 0.5; extra += cm; say.push(bare ? 'bare' : `${cs.toFixed(0)}/${cz.toFixed(2)}`);
      t += body(`e${i}`, 1.2 * Math.sin(a), 1.2 * Math.cos(a), 0.2, cm, `  joint spring ring 0 0${z}${bare ? '' : ` stiff=${f(cs)} damp=${f(2 * cz * Math.sqrt(cs * cm))}`}\n`);
    }
    // The mean of the last 5 s of 40, so that a load on a spring of little damping counts by where it hangs, not by where it is in its swing.
    const w = parseScene(t).world; let sum = 0, c = 0;
    for (let q = 0; q < 40 * hz; q++) { step(w); if (q >= 35 * hz) { sum += mid(w, 'ring')[1]!; c++; } }
    freeLink(w); const by = sum / c / (((load + m + extra) * 30) / stiff);
    if (!Number.isFinite(by)) lost++;
    if (!(Math.abs(by - 1) < 0.05)) { off++; if (ex.length < 5) ex.push(`#${k} ring ${d.toFixed(2)} load ${load.toFixed(1)} stiff ${stiff.toFixed(0)}/${zeta.toFixed(2)} charms ${say}: ${by.toFixed(2)}`); }
    if (!(by < 2 && by > 0)) twice++;
  }
  console.log(`${on} ${part} ${hz} Hz: sag off by 5% ${off}/${N}, over twice ${twice}, NaN ${lost}   ${ex.join('; ')}`);
}
process.exit(0);
