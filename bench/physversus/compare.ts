// Quality: every scene on every engine and setting, one ruler. Each run is a new process, done twice: both must be the same.
//   node bench/physversus/compare.ts [--scenes a,b] [--out FILE.jsonl]     (needs setup.sh for PhysX)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { measure } from './ruler.ts';
import type { Errors } from './ruler.ts';
import { SCENES, plain } from './scenes.ts';
import type { Run } from './scenes.ts';

const opt = (k: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const here = new URL('.', import.meta.url).pathname, deps = `${here}.deps`;
/** name, what it is, how to run it. PhysX: solver, position and velocity iterations, substeps, articulation. */
const px = (...a: (string | number)[]) => (id: string): string[] => [`${deps}/physx`, `${deps}/${id}.txt`, ...a.map(String)];
const kiln = (b: string) => (id: string): string[] => [process.execPath, `${here}kiln.ts`, id, b];
const JOINTED = ['pendulum', 'chain_light', 'chain'];
const SIDES: [string, string, (id: string) => string[], string[]?][] = [
  ['Kiln 2D', 'box2d, as shipped: 4 substeps', kiln('box2d')],
  ['Kiln 3D', 'box3d, as shipped: 4 substeps', kiln('box3d')],
  ['PhysX default', 'the SDK as it comes: PGS, 4 position and 1 velocity iterations', px('pgs', 4, 1, 1, 0)],
  ['PhysX Unity-like', "Unity's documented defaults: PGS, 6 and 1", px('pgs', 6, 1, 1, 0)],
  ['PhysX TGS', 'the solver Unity recommends for heavy loads and joints: TGS, 6 and 1', px('tgs', 6, 1, 1, 0)],
  ['PhysX TGS x4', 'the same in 4 substeps, as many as Kiln takes', px('tgs', 6, 1, 4, 0)],
  ['PhysX articulation', "jointed bodies as one articulation, TGS, 6 and 1, the SDK's joint friction of 0.05", px('tgs', 6, 1, 1, 1), JOINTED],
  ['PhysX articulation x4', 'the same in 4 substeps', px('tgs', 6, 1, 4, 1), JOINTED],
  ['PhysX articulation x4, free', 'the same with no joint friction, as the scene says', px('tgs', 6, 1, 4, 2), JOINTED],
  ['(bad on purpose)', 'PhysX PGS with 1 iteration: the ruler has to see it', px('pgs', 1, 0, 1, 0)],
];
if (!existsSync(`${deps}/physx`)) throw new Error('no PhysX here: bash bench/physversus/setup.sh');
const ids = opt('scenes')?.split(',') ?? Object.keys(SCENES), lines: string[] = [];
const read = (out: string): Run => (out[0] === '[' ? JSON.parse(out) : out.trim().split('\n').map((l) => l.trim().split(' ').map(Number)));
mkdirSync(deps, { recursive: true });
console.log(SIDES.map(([n, what]) => `- ${n}: ${what}`).join('\n'));
for (const id of ids) {
  const s = SCENES[id]();
  writeFileSync(`${deps}/${id}.txt`, plain(s));
  const got: [string, Errors][] = [];
  for (const [name, , cmd, only] of SIDES) {
    if (only && !only.includes(id)) continue;
    const [exe, ...args] = cmd(id), go = (): string => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1 << 28 }), out = go();
    if (go() !== out) throw new Error(`${id} on ${name}: two runs differ`);
    const e = measure(s, read(out));
    got.push([name, e]); lines.push(JSON.stringify({ scene: id, side: name, errors: e }));
  }
  console.log(`\n### ${id}: ${s.about}\n\n| error | ${got.map(([n]) => n).join(' | ')} |\n|---|${got.map(() => '---:').join('|')}|`);
  for (const k of Object.keys(got[0][1])) console.log(`| ${k} | ${got.map(([, e]) => (Math.abs(e[k]) < 5e-4 ? '0' : String(+e[k].toPrecision(3)))).join(' | ')} |`);
}
if (opt('out')) writeFileSync(opt('out')!, lines.join('\n') + '\n');
