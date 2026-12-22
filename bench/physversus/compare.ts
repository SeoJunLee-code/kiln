// Quality: every scene on every engine and setting, one ruler. Each run is a new process, done twice: both must be the same.
//   node bench/physversus/compare.ts [--scenes a,b] [--out FILE.jsonl]     (needs setup.sh for PhysX)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { measure } from './ruler.ts';
import type { Errors } from './ruler.ts';
import { SCENES, plain, sceneOf } from './scenes.ts';
import type { Run } from './scenes.ts';

const opt = (k: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const here = new URL('.', import.meta.url).pathname, deps = `${here}.deps`;
/**
 * name, its part in the verdict, what it is, how to run it. PhysX: solver, position and velocity iterations, substeps, articulation.
 * Kiln 3D passes a figure when it is no worse than both the other engine's default and the one setting its documents
 * recommend, the same in every scene. The rest are for reference and decide nothing.
 */
const px = (...a: (string | number)[]) => (id: string): string[] => [`${deps}/physx`, `${deps}/${id}.txt`, ...a.map(String)];
const kiln = (b: string) => (id: string): string[] => [process.execPath, `${here}kiln.ts`, id, b];
const JOINTED = ['pendulum', 'chain_light', 'chain'];
const SIDES: [string, 'kiln' | 'default' | 'recommended' | 'reference', string, (id: string) => string[], string[]?][] = [
  ['Kiln 2D', 'reference', 'box2d, as shipped: 4 substeps (no 2D opponent yet)', kiln('box2d')],
  ['Kiln 3D', 'kiln', 'box3d, as shipped: 4 substeps', kiln('box3d')],
  ['PhysX default', 'default', "Unity's documented defaults: PGS, 6 position and 1 velocity iterations", px('pgs', 6, 1, 1, 0)],
  ['PhysX recommended', 'recommended', 'TGS, which PxSolverDefs/PxSceneDesc.h and the Unity manual recommend for heavy loads and joints, 6 and 1, in 4 substeps, as many as Kiln takes', px('tgs', 6, 1, 4, 0)],
  ['PhysX SDK default', 'reference', 'the SDK as it comes: PGS, 4 and 1', px('pgs', 4, 1, 1, 0)],
  ['PhysX TGS x1', 'reference', 'TGS, 6 and 1, one step', px('tgs', 6, 1, 1, 0)],
  ['PhysX articulation x4', 'reference', "jointed bodies as one articulation, TGS, 6 and 1, 4 substeps, the SDK's joint friction of 0.05", px('tgs', 6, 1, 4, 1), JOINTED],
  ['PhysX articulation x4, free', 'reference', 'the same with no joint friction, as the scene says', px('tgs', 6, 1, 4, 2), JOINTED],
  ['(bad on purpose)', 'reference', 'PhysX PGS with 1 iteration: the ruler has to see it', px('pgs', 1, 0, 1, 0)],
];
/** Two figures this close (in their own unit: mm, %, degrees) are the same: Kiln's places are read in 1/65536 m, 0.015 mm. */
const SAME = 0.02;
if (!existsSync(`${deps}/physx`)) throw new Error('no PhysX here: bash bench/physversus/setup.sh');
const ids = opt('scenes')?.split(',') ?? Object.keys(SCENES), lines: string[] = [], lost: string[] = [], tally = [0, 0];
const read = (out: string): Run => (out[0] === '[' ? JSON.parse(out) : out.trim().split('\n').map((l) => l.trim().split(' ').map(Number)));
mkdirSync(deps, { recursive: true });
console.log(SIDES.map(([n, part, what]) => `- ${n} (${part}): ${what}`).join('\n'));
for (const id of ids) {
  const s = SCENES[id]();
  const starts = s.runs ? Array.from({ length: s.runs }, (_, k) => `${id}@${k}`) : [id];
  for (const x of starts) writeFileSync(`${deps}/${x}.txt`, plain(sceneOf(x)));
  const got: [string, Errors][] = [];
  for (const [name, , , cmd, only] of SIDES) {
    if ((only && !only.includes(id)) || (s.space && name === 'Kiln 2D')) continue;
    const all = starts.map((x) => {
      const [exe, ...args] = cmd(x), go = (): string => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1 << 28 }), out = go();
      if (go() !== out) throw new Error(`${x} on ${name}: two runs differ`);
      return measure(sceneOf(x), read(out));
    });
    const e = Object.fromEntries(Object.keys(all[0]).map((k) => [k, all.map((x) => x[k]).sort((x, y) => x - y)[all.length >> 1]]));
    got.push([name, e]); lines.push(JSON.stringify({ scene: id, side: name, errors: e, ...(all.length > 1 ? { runs: all } : {}) }));
  }
  console.log(`\n### ${id}: ${s.about}\n\n| error | Kiln 3D passes | ${got.map(([n]) => n).join(' | ')} |\n|---|---|${got.map(() => '---:').join('|')}|`);
  const by = (part: string): Errors => got.find(([n]) => n === SIDES.find((x) => x[1] === part)![0])![1];
  for (const k of Object.keys(got[0][1])) {
    const mine = by('kiln')[k], ok = (part: string): boolean => mine <= by(part)[k] + SAME, d = ok('default'), r = ok('recommended');
    tally[d && r ? 0 : 1]++; if (!(d && r)) lost.push(`${id}: ${k}: ${+mine.toPrecision(3)} against ${+by('default')[k].toPrecision(3)} and ${+by('recommended')[k].toPrecision(3)}`);
    console.log(`| ${k} | ${d && r ? 'yes' : d ? 'NO: recommended' : r ? 'NO: default' : 'NO: both'} | ${got.map(([, e]) => (Math.abs(e[k]) < 5e-4 ? '0' : String(+e[k].toPrecision(3)))).join(' | ')} |`);
  }
}
console.log(`\nKiln 3D passes ${tally[0]} of ${tally[0] + tally[1]} figures. Lost (Kiln, then PhysX default, recommended):\n${lost.map((l) => `- ${l}`).join('\n')}`);
if (opt('out')) writeFileSync(opt('out')!, lines.join('\n') + '\n');
