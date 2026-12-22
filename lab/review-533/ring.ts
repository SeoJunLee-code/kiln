// #533: a small ring (density 1) on a stiff spring from the world, with a load tied to the ring. How far the ring sags, over what stiff= says.
//   node ring.ts --root DIR --on box2d|box3d|rapier [--deep]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, on = arg('--on', 'box3d'), deep = on === 'box3d' || process.argv.includes('--deep');
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts'); await loadBackend(on);
const z = (v: number): string => (deep ? ` ${v}` : ''), G = 30, out: string[] = []; let wrong = 0, n = 0;
for (const hz of [30, 60, 120]) for (const d of [0.2, 0.3, 0.5]) for (const load of [1, 20]) for (const stiff of [200, 800, 3000]) for (const tie of ['ball', 'fixed', 'rope']) {
  const m = d ** (deep ? 3 : 2), damp = Math.sqrt(stiff * (load + m)).toFixed(2), O = deep ? '0 0 0' : '0 0';
  const w = parseScene(`world hz=${hz} gravity=0,${G} physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}entity ring\n  pos ${-d / 2} ${-d / 2}${z(-d / 2)}\n  box ${d} ${d}${z(d)}\n  rigid\n  joint spring world 0 -3${z(0)} length=3 stiff=${stiff} damp=${damp}\nentity load\n  pos -0.5 0.5${z(-0.5)}\n  box 1 1${z(1)}\n  rigid density=${load}\n  joint ${tie} ring ${tie === 'rope' ? `${O} length=1` : `0 -1${z(0)}`}\n`).world;
  for (let t = 0; t < 20 * hz; t++) step(w);
  const sag = w.get(w.ids.get('ring'), 'pos').y / 65536 + d / 2, want = ((load + m) * G) / stiff, by = sag / want; n++; if (!(Math.abs(by - 1) < 0.05)) { wrong++; } if (hz === 60 && tie === 'rope') out.push(`ring ${d} load ${load} stiff ${stiff}: ${sag.toFixed(3)} for ${want.toFixed(3)}`); freeLink(w); }
console.log(`${on}${deep ? ' 3D' : ' 2D'}: sag off by over 5%: ${wrong}/${n}\n   ${out.join('\n   ')}`); process.exit(0);
