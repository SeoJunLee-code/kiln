// trace.ts ROOT ENGINE RING LOAD STIFF CHARMS CS [HZ] [DENSITY]: where the ring is, in time
import { pathToFileURL } from 'node:url'; const [,, root, on, ring, load, stiff, charms, cs, hz = '30', dens = '1', damp = ''] = process.argv; const R = pathToFileURL(root + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const deep = on === 'box3d', z = (v: number) => deep ? ` ${v}` : '', d = +ring, H = +hz, m = d ** (deep ? 3 : 2) * +dens;
const b = (n: string, x: number, y: number, s: number, mass: number, j: string) => `entity ${n}\n  pos ${x - s / 2} ${y - s / 2}${z(-s / 2)}\n  box ${s} ${s}${z(s)}\n  rigid density=${(mass / s ** (deep ? 3 : 2)).toFixed(5)}\n  joint ${j}\n`;
let t = `world hz=${H} gravity=0,30 physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}` + b('ring', 0, 0, d, m, `spring world 0 -3${z(0)} length=3 stiff=${stiff} damp=${damp || Math.sqrt(+stiff * (+load + m)).toFixed(4)}`) + b('load', 0, 2, 1, +load, `rope ring 0 0${z(0)} length=2`);
for (let i = 0; i < +charms; i++) t += b(`e${i}`, i ? 1.5 : -1.5, 0, 0.3, 0.05, `spring ring 0 0${z(0)} length=1.5 stiff=${cs} damp=${Math.sqrt(+cs * 0.05).toFixed(4)}`);
const w = parseScene(t).world, at = (n: string) => { const i = w.ids.get(n)!, p = w.get(i, 'pos') as any, q = w.get(i, 'box') as any; return [(p.x + q.w / 2) / 65536, (p.y + q.h / 2) / 65536, deep ? (p.z + q.d / 2) / 65536 : 0]; };
const show = new Set([1, 2, 3, 5, 10, 15, 30, 60, 90, 150, 300, 450, 599, 600]); let say = '';
for (let q = 1; q <= 20 * H; q++) { step(w); if (show.has(q)) say += `\n ${q}: ring ${at('ring').map((v) => v.toFixed(3))} load ${at('load').map((v) => v.toFixed(3))}`; }
console.log(`${on} ring ${m.toFixed(4)} load ${load} want ${(((+load + m + +charms * 0.05) * 30) / +stiff).toFixed(4)}${say}`); process.exit(0);
