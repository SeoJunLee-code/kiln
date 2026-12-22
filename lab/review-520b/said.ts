// #520: what the guide says of a spring without stiff=, measured. How far the lower body sinks (as a share of gravity / 40) and the ticks of one swing.
//   node said.ts --root DIR          (Rapier: npm ci --prefix backends/rapier)
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--root'), R = pathToFileURL(resolve(i > 0 ? process.argv[i + 1]! : '.') + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts');
const at = (w: any, n: string, k = 'y'): number => w.get(w.ids.get(n), 'pos')[k] / 65536, VIEW = 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n';
// The middle of a swing: ticks between two turning points on the same side, counted while it is still large.
const swing = (v: number[]): number => { const turns: number[] = []; for (let t = 2; t < v.length; t++) if ((v[t - 1]! - v[t - 2]!) * (v[t]! - v[t - 1]!) < 0 && Math.abs(v[t - 1]! - v.at(-1)!) > 0.01) turns.push(t); return turns.length > 2 ? (turns.at(-1)! - turns[0]!) / (turns.length - 1) * 2 : NaN; };
for (const on of ['box2d', 'box3d', 'rapier']) {
  await loadBackend(on); const z = on === 'box3d' ? ' -0.5' : '', head = (g: number): string => `world hz=60 gravity=0,${g} physics=${on}\n${on === 'box3d' ? VIEW : ''}`, body = (n: string, y: number, m: number, more: string): string => `entity ${n}\n  pos -0.5 ${y}${z}\n  box 1 1 1\n  rigid density=${m}\n${more}`, out: string[] = [];
  for (const m of [0.1, 1, 20]) { const y: number[] = [], w = parseScene(head(20) + body('c', 3, m, '  joint spring world 0 -3\n')).world; for (let t = 0; t < 900; t++) { step(w); y.push(at(w, 'c')); } freeLink(w); out.push(`world, ${m}: sinks ${((y.at(-1)! - 3) / 0.5).toFixed(2)}, ${swing(y).toFixed(0)} ticks`); }
  // From a rigid ring of mass 5 that is itself held in place.
  for (const m of [0.25, 1, 5, 25, 100]) { const y: number[] = [], w = parseScene(head(20) + body('ring', 0, 5, '  joint fixed world\n') + body('c', 3, m, '  joint spring ring\n')).world; for (let t = 0; t < 900; t++) { step(w); y.push(at(w, 'c') - at(w, 'ring')); } freeLink(w); out.push(`held ring 5, ${m}: sinks ${((y.at(-1)! - 3) / 0.5).toFixed(2)}, ${swing(y).toFixed(0)} ticks`); }
  // Two that float, pulled apart by a shove at the start.
  for (const [a, b] of [[1, 1], [1, 4], [1, 50]]) { const y: number[] = [], w = parseScene(head(0) + body('ring', 0, a!, '') + body('c', 3, b!, `  joint spring ring\n  vel 0 ${a === b ? 2 : 1}\n`)).world; for (let t = 0; t < 900; t++) { step(w); y.push(at(w, 'c') - at(w, 'ring')); } freeLink(w); out.push(`afloat ${a} and ${b}: ${swing(y).toFixed(0)} ticks`); }
  console.log(`${on}\n  ${out.join('\n  ')}`);
}
process.exit(0);
