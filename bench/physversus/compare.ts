// Quality: every scene on every engine and setting, one ruler. Each run is a new process, done twice: both must be the same.
//   node bench/physversus/compare.ts [--dim 2 | --vs godot2|jolt|godot3] [--scenes a,b] [--out FILE.jsonl]     (needs setup.sh)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { measure } from './ruler.ts';
import type { Errors } from './ruler.ts';
import { SCENES, plain, sceneOf } from './scenes.ts';
import type { Run } from './scenes.ts';

const opt = (k: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? undefined : process.argv[i + 1]; };
const here = fileURLToPath(new URL('.', import.meta.url)), deps = `${here}.deps`;
/**
 * name, its part in the verdict, what it is, how to run it. PhysX: solver, position and velocity iterations, substeps, articulation.
 * Kiln passes a figure when it is no worse than both the other engine's default and the one setting its documents
 * recommend, the same in every scene. The rest are for reference and decide nothing.
 */
const px = (...a: (string | number)[]) => (id: string): string[] => [`${deps}/physx`, `${deps}/${id}.txt`, ...a.map(String)];
const kiln = (b: string) => (id: string): string[] => [process.execPath, `${here}kiln.ts`, id, b];
const JOINTED = ['pendulum', 'chain_light', 'chain'];
type Part = 'kiln' | 'default' | 'recommended' | 'reference';
type Side = [string, Part, string, (id: string) => string[], string[]?];
const b2 = (exe: string, ...a: number[]) => (id: string): string[] => [`${deps}/${exe}`, `${deps}/${id}.txt`, ...a.map(String)];
const gd = (engine: string, rate: number) => (id: string): string[] => [process.execPath, `${here}godot.ts`, `${deps}/${id}.txt`, engine, String(rate)];
const godot = (name: string, engine: string, me: Side): Side[] => [me,
  [`${name} default`, 'default', "a new project's own settings: 60 physics ticks a second", gd(engine, 60)],
  [`${name} recommended`, 'recommended', "240 physics ticks a second, as many as Kiln's substeps: more ticks are what Godot's page on troubleshooting physics advises for stacks and fast bodies", gd(engine, 240)],
];
/** What Godot has no word for, so that there is nothing to compare. */
const UNSAID: Record<string, string[]> = {
  godot2: ['rope', 'motor'], // no rope; a 2D motor has no most torque
  jolt: ['rope'], godot3: ['rope', 'spring'], // the spring of Generic6DOFJoint3D does nothing under Godot Physics
};
const FLAT: Side[] = [
  ['Kiln 2D', 'kiln', 'box2d (Box2D 3 as WASM), as shipped: 4 substeps', kiln('box2d')],
  ['Box2D 2.4 default', 'default', "for Unity's Rigidbody 2D: 8 velocity and 3 position iterations, what Box2D's docs/hello.md suggests", b2('box2d2', 8, 3, 1, 0)],
  ['Box2D 2.4 recommended', 'recommended', "10 and 8, as in Box2D's docs/dynamics.md, in 4 steps a tick, as many as Kiln takes", b2('box2d2', 10, 8, 4, 0)],
  ['Box2D 3.2', 'reference', "for the low-level 2D API of Unity 6.3: native, its defaults, 4 substeps", b2('box2d3-run', 4)],
  ['2.4 default, skin allowed for', 'reference', 'the default with every box made 7.5 mm smaller a side, so that they rest where drawn', b2('box2d2', 8, 3, 1, 7.5)],
  ['2.4 recommended, skin allowed for', 'reference', 'the recommended so', b2('box2d2', 10, 8, 4, 7.5)],
  ['(bad on purpose)', 'reference', 'Box2D 2.4 with 1 and 1: the ruler has to see it', b2('box2d2', 1, 1, 1, 0)],
];
const SPACE: Side[] = [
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
const vs = opt('vs'), flat = opt('dim') === '2' || vs === 'godot2', me = flat ? 'Kiln 2D' : 'Kiln 3D';
const SIDES = vs === 'godot2' ? godot('Godot 2D', 'flat', FLAT[0]) : vs === 'jolt' ? godot('Godot Jolt', 'jolt', SPACE[0]) : vs === 'godot3' ? godot('Godot Physics', 'godot3', SPACE[0]) : flat ? FLAT : SPACE;
if (vs && !UNSAID[vs]) throw new Error(`--vs ${vs}: godot2, jolt or godot3`);
if (!existsSync(`${deps}/${vs ? 'godot' : flat ? 'box2d2' : 'physx'}`)) throw new Error('nothing to compare with here: bash bench/physversus/setup.sh');
const ids = opt('scenes')?.split(',') ?? Object.keys(SCENES).filter((id) => (!flat || !SCENES[id]().space) && !(vs && UNSAID[vs].includes(id))), lines: string[] = [], lost: string[] = [], tally = [0, 0];
const read = (out: string): Run => (out[0] === '[' ? JSON.parse(out) : out.trim().split('\n').map((l) => l.trim().split(' ').map(Number)));
mkdirSync(deps, { recursive: true });
console.log(SIDES.map(([n, part, what]) => `- ${n} (${part}): ${what}`).join('\n'));
for (const id of ids) {
  const s = SCENES[id]();
  const starts = s.runs ? Array.from({ length: s.runs }, (_, k) => `${id}@${k}`) : [id];
  for (const x of starts) writeFileSync(`${deps}/${x}.txt`, plain(sceneOf(x)));
  const got: [string, Errors][] = [];
  for (const [name, , , cmd, only] of SIDES) {
    if (only && !only.includes(id)) continue;
    const all = starts.map((x) => {
      const [exe, ...args] = cmd(x), go = (): string => execFileSync(exe, args, { encoding: 'utf8', maxBuffer: 1 << 28 }), out = go();
      if (go() !== out) throw new Error(`${x} on ${name}: two runs differ`);
      return measure(sceneOf(x), read(out), flat);
    });
    const e = Object.fromEntries(Object.keys(all[0]).map((k) => [k, all.map((x) => x[k]).sort((x, y) => x - y)[all.length >> 1]]));
    got.push([name, e]); lines.push(JSON.stringify({ scene: id, side: name, errors: e, ...(all.length > 1 ? { runs: all } : {}) }));
  }
  console.log(`\n### ${id}: ${s.about}\n\n| error | ${me} passes | ${got.map(([n]) => n).join(' | ')} |\n|---|---|${got.map(() => '---:').join('|')}|`);
  const by = (part: string): Errors => got.find(([n]) => n === SIDES.find((x) => x[1] === part)![0])![1];
  for (const k of Object.keys(got[0][1])) {
    const mine = by('kiln')[k], ok = (part: string): boolean => mine <= by(part)[k] + SAME, d = ok('default'), r = ok('recommended');
    tally[d && r ? 0 : 1]++; if (!(d && r)) lost.push(`${id}: ${k}: ${+mine.toPrecision(3)} against ${+by('default')[k].toPrecision(3)} and ${+by('recommended')[k].toPrecision(3)}`);
    console.log(`| ${k} | ${d && r ? 'yes' : d ? 'NO: recommended' : r ? 'NO: default' : 'NO: both'} | ${got.map(([, e]) => (Math.abs(e[k]) < 5e-4 ? '0' : String(+e[k].toPrecision(3)))).join(' | ')} |`);
  }
}
// Box2D 2.4 keeps crates 15 mm apart, which a scene can allow for: passing against the kinder of the two for each figure is the harder test.
if (flat && !vs) {
  const all = lines.map((l) => JSON.parse(l) as { scene: string; side: string; errors: Errors }), of = (scene: string, side: string, k: string): number => all.find((x) => x.scene === scene && x.side === side)!.errors[k];
  const mine = all.filter((x) => x.side === me).flatMap((x) => Object.keys(x.errors).map((k) => ['default', 'recommended'].every((w) => x.errors[k] <= Math.min(of(x.scene, `Box2D 2.4 ${w}`, k), of(x.scene, `2.4 ${w}, skin allowed for`, k)) + SAME)));
  console.log(`\n${me} passes ${mine.filter(Boolean).length} of ${mine.length} figures when each of the two is also tried with its skin allowed for and the better value counts.`);
}
console.log(`\n${me} passes ${tally[0]} of ${tally[0] + tally[1]} figures. Lost (Kiln, then the other engine\'s default, recommended):\n${lost.map((l) => `- ${l}`).join('\n')}`);
if (opt('out')) writeFileSync(opt('out')!, lines.join('\n') + '\n');
