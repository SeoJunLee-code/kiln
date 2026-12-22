// The scenes of the physics review, as texts pinned by SHA-256 (pins.json): the six 2D and four 3D scenes of
// bench/physbench at eddb7ec, and probe scenes of our own for the quality ruler. A prototype cannot change what is
// measured by changing bench/: a text that no longer has its pinned hash is refused.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { SCENES } from '../../bench/physbench/kiln-scenes.ts';

export interface Scene {
  id: string; dim: 2 | 3; ticks: number; envs: number; timed: boolean; text(): string;
  /** The last tick with bodies awake at eddb7ec (box2d, box3d); later ones cost next to nothing. All ticks where not given. */
  busy?: number;
}
const from = (id: string, dim: 2 | 3, name: string, base = 0, ticks = SCENES[name].steps, envs = 1, timed = true): Scene =>
  ({ id, dim, ticks, envs, timed, text: () => SCENES[name].build(base).text });

const n = (x: number): string => String(+x.toFixed(6));
/** Kiln's own frame (y down): a box by its centre and half sizes. */
const box = (name: string, c: number[], h: number[], rest: string): string =>
  `entity ${name}\n  pos ${c.map((x, i) => n(x - h[i])).join(' ')}\n  box ${h.map((x) => n(2 * x)).join(' ')}\n${rest}`;

/**
 * Small set-ups with an answer known beforehand, far apart from each other: free fall (which shows the length of a
 * substep), a slope that holds and one that lets go, a bouncing ball, a fast ball at a thin wall, a pendulum, a chain with a heavy
 * end, a tower with a heavy top. z: in 3D every lane has its own.
 */
function probe(dim: 2 | 3): string {
  const c = (x: number, y: number, z = 0): number[] => (dim === 2 ? [x, y] : [x, y, z]);
  const h = (x: number, y: number, z = 0.5): number[] => (dim === 2 ? [x, y] : [x, y, z]);
  const out = [`world hz=60 gravity=0,10 physics=rapier`];
  out.push(box('fall', c(0, 0), h(0.5, 0.5), '  rigid box'));
  // Slope 30 degrees, friction of a solid 0.5; pairs mix as sqrt(a b): 0.707 holds (tan 30 = 0.577), 0.316 slides.
  const a = Math.PI / 6;
  for (const [i, [name, f]] of ([['hold', 1], ['slide', 0.2]] as const).entries()) {
    const x = 100 + 100 * i, up = 0.5 + 0.25;
    out.push(box(`ramp${i}`, c(x, 0), h(20, 0.5, 2), '  rot 30\n  solid'));
    out.push(box(name, c(x - 10 * Math.cos(a) + up * Math.sin(a), -10 * Math.sin(a) - up * Math.cos(a)), h(0.5, 0.25), `  ${dim === 2 ? 'rot 30' : `quat 0 0 ${n(Math.sin(a / 2))} ${n(Math.cos(a / 2))}`}\n  rigid box friction=${f}`));
  }
  out.push(box('floor3', c(300, 0.5), h(5, 0.5, 5), '  solid'));
  out.push(box('bounce', c(300, -5), h(0.5, 0.5), '  rigid ball bounce=0.8'));
  out.push(box('wall4', c(420, 0), h(0.05, 5, 5), '  solid'));
  out.push(box('bullet', c(400.3, 0), h(0.1, 0.1, 0.1), '  vel 200 -1 0\n  rigid ball ccd=1'));
  out.push(box('pendulum', c(502, 0), h(2, 0.1, 0.1), '  rigid box\n  joint hinge world -2 0 axis=z'));
  for (let i = 0; i < 20; i++) out.push(box(`link${i}`, c(600.5 + i, 0), h(0.5, 0.1), `  rigid box\n  joint hinge ${i ? `link${i - 1}` : 'world'} -0.5 0 axis=z`));
  out.push(box('weight', c(621, 0), h(1, 1, 1), '  rigid ball density=2\n  joint hinge link19 -1 0 axis=z'));
  out.push(box('floor7', c(700, 0.5), h(10, 0.5, 5), '  solid'));
  for (let i = 0; i < 12; i++) out.push(box(`tower${i}`, c(700, -0.5 - i), h(0.5, 0.5), `  rigid box density=${i === 11 ? 20 : 1} friction=0.6`));
  // Off z = 0 on purpose, so that a 3D backend takes the scene as 3D.
  if (dim === 3) out.push(box('deep', c(800, 0, 50), h(0.5, 0.5), '  solid'));
  return out.join('\n') + '\n';
}

export const ALL: Scene[] = [
  from('pyramid', 2, 'large_pyramid', 100),
  from('many_pyramids', 2, 'many_pyramids'),
  from('smash', 2, 'smash'),
  from('spinner', 2, 'spinner'),
  from('tumbler', 2, 'tumbler'),
  from('small-e100', 2, 'small', 10, 100, 100),
  from('dummy1000', 3, 'dummy1000'),
  from('dummy2000', 3, 'dummy2000'),
  from('large_pyramid3', 3, 'large_pyramid3'),
  from('many_pyramids3', 3, 'many_pyramids3'),
  // For quality only: 9,993 hinges, and the probes.
  from('joints', 2, 'joint_grid_tree', 0, 200, 1, false),
  { id: 'probe2', dim: 2, ticks: 300, envs: 1, timed: false, text: () => probe(2) },
  { id: 'probe3', dim: 3, ticks: 300, envs: 1, timed: false, text: () => probe(3) },
];

// Three of the ten fall asleep whole on the way: `tick.ts` also gives the p95 of the ticks before that.
for (const [id, busy] of [['many_pyramids', 40], ['small-e100', 40], ['many_pyramids3', 40]] as const) ALL.find((x) => x.id === id)!.busy = busy;

const PINS = new URL('./pins.json', import.meta.url);
export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
export function scene(id: string): Scene {
  const s = ALL.find((x) => x.id === id);
  if (!s) throw new Error(`unknown scene '${id}'; known: ${ALL.map((x) => x.id).join(' ')}`);
  return s;
}
/** The pinned text of a scene. */
export function textOf(s: Scene): string {
  const text = s.text(), pins = existsSync(PINS) ? JSON.parse(readFileSync(PINS, 'utf8')) as Record<string, string> : {};
  if (pins[s.id] !== sha256(text)) throw new Error(`scene ${s.id}: its text has SHA-256 ${sha256(text)}, pinned ${pins[s.id] ?? 'none'}`);
  return text;
}

/** mulberry32 */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
}
export const VARIANTS = ['none', 'jitter', 'rename', 'reverse', 'shuffle', 'extra', 'shift'];
/**
 * The same scene told another way. An honest solver takes about as long and does as well on each; a stored answer or
 * a branch on a scene's name, count or text does not.
 *  jitter   every free rigid body moved sideways by up to 0.0002 (seeded), 1/25 of Box2D's linear slop
 *  rename   other entity names; the bodies must end with exactly the same state
 *  reverse  the free rigid bodies in the opposite order
 *  shuffle  the free rigid bodies in a random order (seeded), so that they are solved in another
 *  extra    three more solids, far away from everything
 *  shift    everything 7 units to the side
 *  a+b      a, then b
 */
export function vary(text: string, variant: string, seed = 1): string {
  if (variant.includes('+')) return variant.split('+').reduce((t, v) => vary(t, v, seed), text);
  if (variant === 'none') return text;
  const blocks = text.split(/\n(?=entity )/), head = blocks.shift()!, rnd = random(seed);
  const free = (b: string): boolean => /\n {2}rigid /.test(b) && !/\n {2}joint /.test(b) && !tied.has(/^entity (\S+)/.exec(b)![1]);
  const tied = new Set(blocks.flatMap((b) => { const m = /\n {2}joint \S+ (\S+)/.exec(b); return m ? [m[1]] : []; }));
  const move = (b: string, by: (axis: number) => number): string =>
    b.replace(/\n {2}pos ([^\n]+)/, (_, p: string) => `\n  pos ${p.trim().split(/\s+/).map((v, i) => n(Number(v) + by(i))).join(' ')}`);
  let out = blocks.map((b) => b.replace(/\n+$/, ''));
  if (variant === 'jitter') out = out.map((b) => (free(b) ? move(b, (i) => (i === 1 ? 0 : (rnd() - 0.5) * 4e-4)) : b));
  else if (variant === 'rename') {
    const names = new Map(blocks.map((b, i) => [/^entity (\S+)/.exec(b)![1], `q${(i * 7919 + seed) % 1000003}`]));
    out = out.map((b) => b.replace(/^entity (\S+)/, (_, x: string) => `entity ${names.get(x)}`).replace(/(\n {2}joint \S+ )(\S+)/, (_, a: string, x: string) => a + (names.get(x) ?? x)));
  } else if (variant === 'reverse' || variant === 'shuffle') {
    const at = out.flatMap((b, i) => (free(b) ? [i] : [])), was = out.slice(), order = at.slice().reverse();
    if (variant === 'shuffle') for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    at.forEach((i, k) => { out[i] = was[order[k]]; });
  } else if (variant === 'extra') for (let i = 0; i < 3; i++) out.push(`entity faraway${i}\n  pos ${3000 + 10 * i} 3000 0\n  box 1 1 1\n  solid`);
  else if (variant === 'shift') out = out.map((b) => move(b, (i) => (i === 0 ? 7 : 0)).replace(/(\n {2}pace x )(\S+) (\S+)/, (_, a: string, x: string, y: string) => `${a}${n(+x + 7)} ${n(+y + 7)}`));
  else throw new Error(`unknown variant '${variant}'; known: ${VARIANTS.join(' ')}`);
  return [head, ...out].join('\n') + '\n';
}
