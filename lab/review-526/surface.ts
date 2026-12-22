// #526, `surface` changed while the game runs: what is lost with it.
//   node surface.ts --root DIR          (Rapier: npm ci --prefix backends/rapier)
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--root'), R = pathToFileURL(resolve(i > 0 ? process.argv[i + 1]! : '.') + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts');
const ONE = 65536, at = (w: any, n: string, f: string): number => w.get(w.ids.get(n), 'pos')[f] / ONE;
const run = (text: string, before: number, act: ((w: any, id: number) => void) | null, after: number): any => { const w = parseScene(text).world; for (let t = 0; t < before; t++) step(w); act?.(w, w.ids.get('f')); for (let t = 0; t < after; t++) step(w); freeLink(w); return w; };
const melt = (w: any, id: number): void => { w.get(id, 'surface').friction = ONE / 2; };
// 1. Rapier: `late` has `pass f`, and falls onto it after the ice melted. It must fall through, to 5.20.
await loadBackend('rapier');
for (const kind of ['  box 10 1\n  solid\n', '  tiles solid=~\n    ~~~~~~~~~~\n']) for (const act of [null, melt]) console.log(`1 pass, ${kind.includes('tiles') ? 'tiles' : 'solid'}, ${act ? 'melted' : 'untouched'}: y ${at(run(`world hz=60 gravity=0,20 physics=rapier\nentity f\n  pos 0 0\n${kind}  surface friction=0.05\nentity low\n  pos -5 6\n  box 30 1\n  solid\nentity late\n  pos 8 -20\n  box 0.8 0.8\n  rigid\n  pass f\n`, 30, act, 200), 'late', 'y').toFixed(2)} (5.20)`);
for (const on of ['box2d', 'box3d', 'rapier']) {
  await loadBackend(on); const deep = on === 'box3d', z = deep ? ' 0' : '', head = `world hz=60 gravity=0,20 physics=${on}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}`;
  // 2. Ice (friction 0) melts to 0.5 under a crate at speed 6: it stops 1.80 on. In the same tick, or before, the first cell of the ice is broken, far behind it.
  const ice = `${head}entity f\n  pos 0 0${deep ? ' -5' : ''}\n  surface friction=0\n  tiles solid=~ depth=10\n    ${'~'.repeat(60)}\nentity c\n  pos 3 -0.4${z}\n  box 2 0.4 1\n  rigid\n  vel 6 0\n`;
  const plain = at(run(ice, 30, null, 0), 'c', 'x'), broken = (w: any, id: number): void => { const t = w.get(id, 'tiles'); t.rows = '.' + t.rows.slice(1); melt(w, id); };
  console.log(`2 ${on}: slides ${(at(run(ice, 30, melt, 200), 'c', 'x') - plain).toFixed(2)} after it melts, ${(at(run(ice, 30, broken, 200), 'c', 'x') - plain).toFixed(2)} with a cell broken too (1.80)`);
  // 3. A bar on a hinge that may turn 30 degrees, a crate on a spring without length=: both hang from the solid.
  for (const j of ['hinge f -1.5 0 min=-30 max=30', 'spring f stiff=20 damp=2']) { const s = `${head}entity f\n  pos -1 0${deep ? ' -1' : ''}\n  box 1 1 2\n  solid\n  surface friction=0.05\nentity c\n  pos 0.1 0.25${z}\n  box 3 0.5 1\n  rigid\n  joint ${j}\n`; console.log(`3 ${on} ${j}: y ${at(run(s, 40, null, 600), 'c', 'y').toFixed(2)}, once the surface was written ${at(run(s, 40, melt, 600), 'c', 'y').toFixed(2)}`); }
}
process.exit(0);
