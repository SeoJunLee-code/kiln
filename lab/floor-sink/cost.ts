// What a tick costs while crates of 0.4 to 1.4 fall into a heap, over several scenes: the p50 and p95 of each scene's ticks.
//   node lab/floor-sink/cost.ts [--physics box2d|box3d] [--bodies 500] [--ticks 300] [--seeds 6] [--root DIR]   (KILN_BOX2D_DIR, KILN_BOX3D_DIR: another build)
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href, physics = opt('--physics', 'box2d'), d3 = physics === 'box3d';
const bodies = Number(opt('--bodies', '500')), ticks = Number(opt('--ticks', '300')), seeds = Number(opt('--seeds', '6'));
const { parseScene } = await import(new URL('src/scene.ts', root).href), { step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
await loadBackend(physics);
const wide = d3 ? Math.ceil(Math.sqrt(bodies) * 1.2) : Math.ceil(bodies / 12) + 8, z = (v: number): string => (d3 ? ` ${v.toFixed(3)}` : '');
for (let seed = 0; seed <= seeds; seed++) { // (seed 0 warms the engine up and is not said)
  let at = 7 + seed * 1009; const rnd = (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296; rnd();
  let text = `world gravity=0,30 physics=${physics}\n${d3 ? 'entity view\n  pos 0 -5 20\n  eye 0 0 0\n' : ''}entity floor\n  pos -10 0${z(-10)}\n  box ${wide + 20} 1${z(wide + 20)}\n  solid\n`;
  for (const [i, x] of [-2, wide + 1].entries()) text += `entity w${i}\n  pos ${x} -60${z(-10)}\n  box 1 60${z(wide + 20)}\n  solid\n`;
  if (d3) for (const [i, x] of [-2, wide + 1].entries()) text += `entity v${i}\n  pos -10 -60 ${x}\n  box ${wide + 20} 60 1\n  solid\n`;
  for (let i = 0; i < bodies; i++) text += `entity c${i}\n  pos ${(rnd() * (wide - 1.4)).toFixed(3)} ${(-2 - rnd() * 24).toFixed(3)}${z(rnd() * (wide - 1.4))}\n  box ${(0.4 + rnd()).toFixed(2)} ${(0.4 + rnd()).toFixed(2)}${z(0.4 + rnd())}\n  rigid\n`;
  const w = parseScene(text).world, ms: number[] = [];
  for (let t = 0; t < ticks; t++) { const a = performance.now(); step(w); ms.push(performance.now() - a); }
  freeLink(w); ms.splice(0, 10); ms.sort((a, b) => a - b);
  if (seed) console.log(`${physics} ${bodies} seed=${seed} p50=${ms[ms.length >> 1]!.toFixed(4)} p95=${ms[Math.floor(ms.length * 0.95)]!.toFixed(4)} sum=${ms.reduce((a, b) => a + b).toFixed(2)}`);
}
process.exit(0);
