// creep.ts ROOT ON : how deep a load gets into a slow lift, where a kept contact or a skipped sweep could go stale
import { pathToFileURL } from 'node:url'; const [root, on] = process.argv.slice(2), R = pathToFileURL(root + '/').href, deep = on === 'box3d', z = (v: number) => deep ? ` ${v}` : '';
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), P = await import(R + 'src/physics.ts'); await P.loadBackend(on);
let s = 9; const r = () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296; const out: string[] = [];
for (const kind of ['slow', 'tiny', 'roof', 'ice', 'far', 'stack']) { s = 9; let worst = 0, over = 0, h = ''; const N = 60;
  for (let k = 0; k < N; k++) { const X = kind === 'far' ? 3000 : 0, sp = 0.2 + 0.9 * r(), a = kind === 'tiny' ? 0.08 + 0.15 * r() : 0.3 + 0.7 * r(), n = kind === 'stack' ? 4 : 2, ice = kind === 'ice' ? 'surface friction=0.02\n  ' : '';
    let t = `world gravity=0,20 physics=${on}\n${deep ? `entity view\n  pos ${X} -90 0\n  eye 0 -20 40\n` : ''}entity g\n  pos ${X - 10} 4${z(-10)}\n  box 24 1${z(20)}\n  solid\n`;
    if (kind === 'roof') t += `entity roof\n  pos ${X - 5} ${(-0.9 - a - 0.6 * r()).toFixed(3)}${z(-5)}\n  box 14 0.5${z(10)}\n  solid\n`;
    const ax = kind === 'ice' ? `x ${X - 3} ${X + 3}` : `y -2 2`; t += `entity l\n  pos ${X} 0${z(-2)}\n  box 4 0.4${z(4)}\n  vel\n  ${ice}pace ${ax} ${sp.toFixed(2)}\n`;
    for (let i = 0; i < n; i++) t += `entity c${i}\n  pos ${(X + (kind === 'stack' ? 1.5 : 0.8 + 1.5 * i)).toFixed(3)} ${(-0.02 - a - (kind === 'stack' ? i * (a + 0.02) : 0)).toFixed(3)}${z(-0.3)}\n  box ${a.toFixed(3)} ${a.toFixed(3)}${z(+a.toFixed(3))}\n  rigid friction=${kind === 'ice' ? 0.02 : 0.5}\n`;
    const w = parseScene(t).world, l = w.ids.get('l'); let m = 0;
    for (let q = 0; q < 600; q++) { step(w); const lp = w.get(l, 'pos'); for (let i = 0; i < n; i++) { const c = w.ids.get('c' + i), p = w.get(c, 'pos'), e = p.x / 65536 + a / 2; if (e > lp.x / 65536 && e < lp.x / 65536 + 4 && p.y < lp.y) m = Math.max(m, (p.y - lp.y) / 65536 + a); } }
    worst = Math.max(worst, m); if (m > 0.05) over++; h = P.physicsHash(w) + h.slice(0, 40); P.freeLink(w); }
  let c = 0; for (const x of h) c = (Math.imul(c, 31) + x.charCodeAt(0)) >>> 0; out.push(`${kind}: over 0.05 ${over}/${N}, deepest ${worst.toFixed(4)} ${c.toString(16)}`); }
console.log(root.split('/').pop(), on, process.env.KILN_PHYS_THREADS ?? '', '\n  ' + out.join('\n  '));
