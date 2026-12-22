// Speed, 3D: the whole tick of a heap falling (or --scenes chains800,wall820: joints, and a stack), new processes taken in turn, with exactly the settings whose quality compare.ts measures.
//   node bench/physversus/speed.ts [--dim 2] [--vs godot [--layers]] [--only TEXT] [--runs 5] [--scenes a,b] [--threads 1,4] [--out FILE.jsonl]     nothing else may run (about 10 min)
// Kiln is WASM in Node and its tick includes its own layer; PhysX is native code: two columns, never one figure. The first
// tick (it makes the bodies) is left out. A body asleep costs nothing and the engines let bodies sleep at different times, so
// the figure to compare is over the ticks before the first at which any side has a body asleep: the same ticks for all, with
// every body awake. The p95 of all ticks, as a game would see it, stands beside it. Each is the middle run (least-most).
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FLATS, HEAPS, dynamics, plain, sceneOf } from './scenes.ts';
import type { Scene } from './scenes.ts';

const opt = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const here = fileURLToPath(new URL('.', import.meta.url)), deps = `${here}.deps`, runs = Number(opt('runs', '5')), lines: string[] = [];
interface Out { ms: number[]; awake: number[]; end: number[] }
/** alone: it has one thread and no more, so it is timed with one and left out of the rest. */
type Side = [string, (id: string, th: number) => Out, 'alone'?];
const flat = opt('dim', '3') === '2', heaps = flat ? FLATS : HEAPS;
const native = (exe: string, ...a: (string | number)[]) => (id: string, th: number): Out => {
  const [ms, awake, end] = execFileSync(`${deps}/${exe}`, [`${deps}/${id}.txt`, ...a.map(String), String(th)], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').map((l) => l.trim().split(' ').map(Number));
  return { ms, awake, end };
};
const kiln = (b: string) => (id: string, th: number): Out => JSON.parse(execFileSync(process.execPath, [`${here}kiln.ts`, id, b, 'time'], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, KILN_PHYS_THREADS: String(th) } }));
// Godot: from one physics step to the next, headless and as fast as it goes, so its nodes and an idle frame that draws nothing are in it, as Kiln's own layer is in Kiln's.
const godot = (engine: string, rate: number, bare = false) => (id: string, th: number): Out => {
  const [ms, awake, end] = execFileSync(process.execPath, [`${here}godot.ts`, `${deps}/${id}.txt`, engine, String(rate), String(th), ...(bare ? ['server'] : [])], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').map((l) => l.trim().split(' ').map(Number));
  return { ms, awake, end };
};
/** Like layer against like: the physics alone (Kiln: its backend's step, before anything is written back; Godot: bodies of the PhysicsServer, no nodes), and a tick of the game. */
const alone = (b: string) => (id: string, th: number): Out => { const o = kiln(b)(id, th) as Out & { solver: number[] }; return { ...o, ms: o.solver }; };
const layers = (k: string, b: string, g: string, e: string): Side[] => [
  [`Kiln ${k}, physics alone`, alone(b)], [`${g} default, physics alone`, godot(e, 60, true)], [`${g} recommended, physics alone`, godot(e, 240, true)],
  [`Kiln ${k}, game tick`, kiln(b)], [`${g} default, game tick`, godot(e, 60)], [`${g} recommended, game tick`, godot(e, 240)],
];
const SIDES: Side[] = process.argv.includes('--layers') ? flat ? layers('2D', 'box2d', 'Godot 2D', 'flat') : layers('3D', 'box3d', 'Godot Jolt', 'jolt') : opt('vs', '') === 'godot' ? flat ? [
  ['Kiln 2D (WASM, box2d)', kiln('box2d')], ['Godot 2D default (native)', godot('flat', 60)], ['Godot 2D recommended (native)', godot('flat', 240)],
] : [
  ['Kiln 3D (WASM, box3d)', kiln('box3d')], ['Godot Jolt default (native)', godot('jolt', 60)], ['Godot Jolt recommended (native)', godot('jolt', 240)], ['Godot Physics default (native)', godot('godot3', 60)], ['Godot Physics recommended (native)', godot('godot3', 240)],
] : flat ? [
  ['Kiln 2D (WASM, box2d)', kiln('box2d')], ['Box2D 2.4 default (native, 1 thread)', native('box2d2', 8, 3, 1, 0), 'alone'], ['Box2D 2.4 recommended (native, 1 thread)', native('box2d2', 10, 8, 4, 0), 'alone'], ['Box2D 3.2 (native)', native('box2d3-run', 4)],
] : [
  ['Kiln 3D (WASM, box3d)', kiln('box3d')],
  ['PhysX default (native)', native('physx', 'pgs', 6, 1, 1, 0)], ['PhysX recommended (native)', native('physx', 'tgs', 6, 1, 4, 0)],
];
// --only TEXT: just the sides with this in their name (Kiln is in all of them).
const only = opt('only', '');
for (let i = SIDES.length - 1; only && i >= 0; i--) if (!SIDES[i][0].includes(only) && !SIDES[i][0].startsWith('Kiln')) SIDES.splice(i, 1);
const mid = (xs: number[]): string => { const a = [...xs].sort((x, y) => x - y), f = (x: number): string => x.toPrecision(3); return `${f(a[a.length >> 1])} (${f(a[0])}-${f(a[a.length - 1])})`; };
const sorted = (ms: number[], to: number): number[] => ms.slice(1, to).sort((x, y) => x - y), p95 = (a: number[]): number => a[Math.ceil(0.95 * a.length) - 1];
/** How far the lowest corner of a crate is under the floor at the end, at worst (mm), and how many left the yard. */
function state(end: number[], edge: number): { deep: number; out: number } {
  let deep = 0, out = 0;
  for (let c = 0; c < end.length; c += 13) {
    const [x, y, z, qx, qy, qz, qw] = end.slice(c, c + 7);
    if (Math.abs(x) > edge || Math.abs(z) > edge || y < -1) { out++; continue; }
    deep = Math.max(deep, -1000 * (y - 0.5 * (Math.abs(2 * (qx * qy + qw * qz)) + Math.abs(1 - 2 * (qx * qx + qz * qz)) + Math.abs(2 * (qy * qz - qw * qx)))));
  }
  return { deep, out };
}
/** How far the two ends of a hinge are from each other at the end, at worst (mm). */
function apart(s: Scene, end: number[]): number {
  const list = dynamics(s), by = new Map(list.map((b, i) => [b.name, i]));
  const at = (name: string, p: number[]): number[] => { // where the point p of the world, as placed, has gone with the body (nothing in these scenes is placed turned)
    if (!name) return p;
    const i = by.get(name)!, [x, y, z, a, b, c, w] = end.slice(13 * i, 13 * i + 7), [u, v, t] = p.map((k, n) => k - list[i].at[n]);
    const e = 2 * (b * t - c * v), f = 2 * (c * u - a * t), g = 2 * (a * v - b * u);
    return [x + u + w * e + b * g - c * f, y + v + w * f + c * e - a * g, z + t + w * g + a * f - b * e];
  };
  return 1000 * Math.max(0, ...s.hinges.map((h) => { const p = at(h.a, h.at), q = at(h.b, h.at); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }));
}
console.log('| scene | threads | side | all awake for all: ticks | p95 ms | slowest ms | as shipped, all ticks: p95 ms | slowest ms | fewest awake | in the floor, mm | out of the yard | joints open, mm |\n|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const id of opt('scenes', Object.keys(heaps).join(',')).split(',')) {
  const s = sceneOf(id), count = dynamics(s).length, edge = s.bodies[0].half[0];
  writeFileSync(`${deps}/${id}.txt`, plain(s));
  for (const th of opt('threads', '1,4').split(',').map(Number)) {
    const got: Out[][] = SIDES.map(() => []), out = (i: number): boolean => th > 1 && SIDES[i][2] === 'alone';
    for (let r = 0; r < runs; r++) for (let k = 0; k < SIDES.length; k++) {
      const i = (k + r) % SIDES.length;
      if (out(i)) continue;
      const o = SIDES[i][1](id, th);
      if (o.ms.length !== s.ticks || o.awake.length !== s.ticks || o.end.length !== 13 * count) throw new Error(`${id} on ${SIDES[i][0]}: not a whole run`);
      got[i].push(o);
    }
    const until = Math.min(...got.flat().map((o) => { const t = o.awake.findIndex((n) => n < count); return t < 0 ? s.ticks : t; }));
    got.forEach((g, i) => {
      if (out(i)) return;
      const rows = g.map((o, run) => { const a = sorted(o.ms, until), b = sorted(o.ms, s.ticks); return { scene: id, threads: th, side: SIDES[i][0], run, until, p95: p95(a), max: a[a.length - 1], allP95: p95(b), allMax: b[b.length - 1], awake: Math.min(...o.awake), ...(s.hinges.length ? { deep: 0, out: 0 } : state(o.end, edge)), open: apart(s, o.end) }; });
      lines.push(...rows.map((x) => JSON.stringify(x)));
      console.log(`| ${id} | ${th} | ${SIDES[i][0]} | ${until - 1} | ${mid(rows.map((x) => x.p95))} | ${mid(rows.map((x) => x.max))} | ${mid(rows.map((x) => x.allP95))} | ${mid(rows.map((x) => x.allMax))} | ${Math.min(...rows.map((x) => x.awake))} of ${count} | ${rows[0].deep.toPrecision(3)} | ${rows[0].out} | ${s.hinges.length ? rows[0].open.toPrecision(3) : ''} |`);
    });
  }
}
if (opt('out', '')) writeFileSync(opt('out', ''), lines.join('\n') + '\n');
