// #520, a spring without stiff=: where it does not do what the guide says ("swings about once a second whatever it holds"; the PR: hangs 0.75 lower under gravity 30).
//   node springs.ts --root DIR          (Rapier: npm ci --prefix backends/rapier)
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const i = process.argv.indexOf('--root'), R = pathToFileURL(resolve(i > 0 ? process.argv[i + 1]! : '.') + '/').href;
const { parseScene } = await import(R + 'src/scene.ts'), { step } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'); await import(R + 'src/round.ts');
const crate = (n: string, x: number, y: number, size: number, mass: number, joint = ''): string => `entity ${n}\n  pos ${x - size / 2} ${y - size / 2} ${-size / 2}\n  box ${size} ${size} ${size}\n  rigid density=${(mass / size ** 3).toFixed(4)}\n${joint && `  joint ${joint}\n`}`;
// Wheels of 0.5 stand on the floor; the body's underside is 1 above it.
const car = (m: number, more = ''): string => 'entity floor\n  pos -9 5.5 -5\n  box 18 1 10\n  solid\n' + `entity a\n  pos -1.5 3.9 -0.8\n  box 3 0.6 1.6\n  rigid density=${(m / 2.88).toFixed(4)}\n` + [[-1.2, -0.7], [1.2, -0.7], [-1.2, 0.7], [1.2, 0.7]].map(([x, z], k) => `entity wheel${k}\n  pos ${x! - 0.4} 4.7 ${z! - 0.4}\n  box 0.8 0.8 0.8\n  rigid ball density=1.865\n  joint spring a ${x} 0 ${z}${more}\n`).join('');
const CASES: [string, string][] = [
  ['a crate of 1 from the world (what the guide says)', crate('a', 0, 3, 1, 1, 'spring world 0 -3')],
  ...[1, 5, 20].map((m): [string, string] => [`a crate of ${m} from a hook of 1 that is fixed to the world`, crate('hook', 0, 0, 0.5, 1, 'fixed world 0 0 0') + crate('a', 0, 3, 1, m, 'spring hook')]),
  ...[1, 5].map((m): [string, string] => [`a car body of ${m} on four wheels of 0.5 (1.0: it lies on the floor)`, car(m)]),
  ['a crate held where it is: spring world 0 0', crate('a', 0, 0, 1, 1, 'spring world 0 0')],
  ['the same, stiff=40 damp=2 written (main too)', crate('a', 0, 0, 1, 1, 'spring world 0 0 stiff=40 damp=2')],
];
for (const on of ['box3d', 'rapier']) { await loadBackend(on); for (const [what, text] of CASES) { const w = parseScene(`world hz=60 gravity=0,30 physics=${on}\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\n${text}`).world, y = (): number => (w.get(w.ids.get('a')!, 'pos')!.y as number) / 65536, from = y(); for (let t = 0; t < 900; t++) step(w); console.log(`${on.padEnd(7)} ${what.padEnd(74)} ${(y() - from).toFixed(2)} lower after 15 s`); freeLink(w); } } process.exit(0);
