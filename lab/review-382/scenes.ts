// Private scenes for the review of #382 (bodies that hit a mover in 3D, loads on lifts). One checkout and one backend a process.
//   node lab/review-382/scenes.ts --root DIR --physics box3d|rapier --out F [--only PREFIX] [--runs N] [--seed S]
// Every run comes from (cell, seed, k), so two checkouts play the same ones. What each cell and metric means: README.ko.md.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bodies, separation, turn } from '../review-phys/geometry.ts';

const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box3d'), only = arg('--only', ''), SEED = Number(arg('--seed', '38201')), RUNS = Number(arg('--runs', '0'));
const { parseScene } = await import(`${root}src/scene.ts`), { parseInput, step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`);
await import(`${root}src/round.ts`);
await loadBackend(physics);

const ONE = 65536, HZ = 60, f = (x: number): string => (Math.abs(x) < 5e-7 ? 0 : x).toFixed(5);
type R = () => number;
const rng = (s: string): R => { let a = 2166136261; for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const u = (r: R, a: number, b: number): number => a + (b - a) * r(), pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
type V = number[];

// ---- a scene, written in a frame where up is -y, and turned to another by `frame` (which real axis, which sign) ----
interface Frame { ax: V; sg: V }
const STD: Frame = { ax: [0, 1, 2], sg: [1, 1, 1] };
const FRAMES: Record<string, Frame> = { '-y': { ax: [0, 1, 2], sg: [1, -1, 1] }, '+x': { ax: [1, 0, 2], sg: [1, 1, 1] }, '-x': { ax: [1, 0, 2], sg: [1, -1, 1] }, '+z': { ax: [0, 2, 1], sg: [1, 1, 1] }, '-z': { ax: [0, 2, 1], sg: [1, -1, 1] } };
const real = (F: Frame, v: V): V => { const o = [0, 0, 0]; for (let i = 0; i < 3; i++) o[F.ax[i]!] = F.sg[i]! * v[i]!; return o; };
const size = (F: Frame, v: V): V => { const o = [0, 0, 0]; for (let i = 0; i < 3; i++) o[F.ax[i]!] = v[i]!; return o; };
const back = (F: Frame, v: V): V => [0, 1, 2].map((i) => F.sg[i]! * v[F.ax[i]!]!);
/** An entity by its centre and half sizes. */
const ent = (F: Frame, n: string, c: V, h: V, rest: string): string => { const p = real(F, c), s = size(F, h); return `entity ${n}\n  pos ${p.map((x, i) => f(x - s[i]!)).join(' ')}\n  box ${s.map((x) => f(2 * x)).join(' ')}\n${rest}`; };
const vel = (F: Frame, v: V): string => `  vel ${real(F, v).map(f).join(' ')}\n`;
const head = (F: Frame, g: V): string => `world hz=60 gravity=${real(F, g).map((x) => +x.toFixed(4)).join(',')} physics=${physics}\nentity view\n  pos 0 -40 0\n  eye 0 -40 60\n`;

type Shape = 'box' | 'ball' | 'capsule' | 'cylinder' | 'hull';
interface Body { n: string; shape: Shape; h: V }
const HEX = [0.25, 0, 0.75, 0, 1, 0.5, 0.75, 1, 0.25, 1, 0, 0.5];
const volume = (s: Shape, h: V): number => (s === 'box' ? 8 * h[0]! * h[1]! * h[2]! : s === 'ball' ? (4 / 3) * Math.PI * h[0]! ** 3 : s === 'cylinder' ? Math.PI * h[0]! ** 2 * 2 * h[1]! : s === 'capsule' ? Math.PI * h[0]! ** 2 * (2 * h[1]! - 2 * h[0]!) + (4 / 3) * Math.PI * h[0]! ** 3 : 0.75 * 8 * h[0]! * h[1]! * h[2]!);
const rigid = (s: Shape, h: V, density: number, more = ''): string => `  rigid ${s === 'hull' ? 'box' : s} density=${density.toFixed(4)}${more}\n${s === 'hull' ? `  poly ${HEX.map((x, i) => f(x * 2 * h[i % 2]!)).join(',')}\n` : ''}`;

const centre = (w: any, F: Frame, n: string): V => { const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'); return back(F, [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, (p.z + b.d / 2) / ONE]); };
const B = bodies(2, 3);
function put(w: any, i: number, n: string, s: Shape | 'solid'): void {
  const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'), q = s === 'solid' ? undefined : w.get(id, 'quat');
  B.shape[i] = s === 'ball' ? 1 : 0; B.hx[i] = b.w / 2 / ONE; B.hy[i] = b.h / 2 / ONE; B.hz[i] = b.d / 2 / ONE;
  B.x[i] = p.x / ONE + B.hx[i]!; B.y[i] = p.y / ONE + B.hy[i]!; B.z[i] = p.z / ONE + B.hz[i]!;
  turn(B, i, (q?.x ?? 0) / ONE, (q?.y ?? 0) / ONE, (q?.z ?? 0) / ONE, (q?.w ?? ONE) / ONE);
}
/** How deep a body is inside an unturned box (a mover, a solid): boxes and balls exactly; others by their lowest point over the box's top. */
function deep(w: any, F: Frame, box: string, b: Body): number {
  if (b.shape === 'box' || b.shape === 'ball') { put(w, 0, box, 'solid'); put(w, 1, b.n, b.shape); return -separation(B, 0, 1); }
  const c = centre(w, F, b.n), l = centre(w, F, box), id = w.ids.get(box), bx = w.get(id, 'box'), h = [bx.w, bx.h, bx.d].map((x) => x / 2 / ONE), q = w.get(w.ids.get(b.n), 'quat');
  if (Math.abs(c[0]! - l[0]!) > h[0]! || Math.abs(c[2]! - l[2]!) > h[2]! || c[1]! > l[1]!) return -1;
  // Rows of the turn's matrix along y: the body's own axes seen along up (these shapes are only used where up is -y).
  const [x, y, z, k] = [q.x, q.y, q.z, q.w].map((v: number) => v / ONE) as [number, number, number, number], m = [2 * (x * y + z * k), 1 - 2 * (x * x + z * z), 2 * (y * z - x * k)], r = b.h[0]!, hy = b.h[1]!;
  const low = b.shape === 'capsule' ? Math.abs(m[1]!) * (hy - r) + r : b.shape === 'cylinder' ? Math.abs(m[1]!) * hy + r * Math.sqrt(Math.max(0, 1 - m[1]! ** 2))
    : Math.max(...[0, 1, 2, 3, 4, 5].map((i) => m[0]! * (HEX[2 * i]! * 2 - 1) * b.h[0]! + m[1]! * (HEX[2 * i + 1]! * 2 - 1) * b.h[1]!)) + Math.abs(m[2]!) * b.h[2]!;
  return c[1]! + low - (l[1]! - h[1]!);
}
const play = (text: string, ticks: number, each: (w: any, t: number) => void, input = '', first?: (w: any) => void): void => {
  const w = parseScene(text).world, keys = input ? parseInput(input) : undefined;
  first?.(w);
  for (let t = 1; t <= ticks; t++) { step(w, keys); each(w, t); }
  freeLink(w);
};
const setVel = (w: any, F: Frame, n: string, v: V): void => { const r = real(F, v), o = w.get(w.ids.get(n), 'vel'); o.x = Math.round(r[0]! * ONE); o.y = Math.round(r[1]! * ONE); o.z = Math.round(r[2]! * ONE); };

const out: Record<string, Record<string, (number | boolean)[]>> = {};
const tell = (cell: string, r: Record<string, boolean | number>): void => { const c = (out[cell] ??= {}); for (const [k, x] of Object.entries(r)) (c[k] ??= []).push(typeof x === 'number' ? +x.toFixed(5) : x); };
const cell = (name: string, runs: number, go: (r: R, k: number, name: string) => void): void => {
  if (!name.startsWith(only)) return;
  const t = performance.now();
  for (let k = 0; k < (RUNS || runs); k++) go(rng(`${name}|${SEED}|${k}`), k, name);
  process.stderr.write(`${name} ${((performance.now() - t) / 1000).toFixed(0)}s\n`);
};
const G = 30;
/** --solid (added after the first results): every lift is a solid one, which moves by code #382 does not touch, so it keeps its way in both. */
const SOLID = process.argv.includes('--solid') ? '  solid\n' : '';

// ==== 1. thrown bodies ==== `off`: not where the momentum says. `want`, `got` along the blow.
const SHAPES: Shape[] = ['box', 'ball', 'capsule', 'cylinder', 'hull'];
const some = (r: R, s: Shape, a = 0.25, b = 0.5): V => { const x = u(r, a, b); return s === 'ball' ? [x, x, x] : s === 'capsule' ? [x * 0.6, x, x * 0.6] : s === 'cylinder' ? [x * 0.7, x, x * 0.7] : [x, u(r, a, b), u(r, a, b)]; };
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const heroText = (h: V, more = '  vel\n  body\n', c: V = [0, 0, 0]): string => ent(STD, 'hero', c, h, more);
const vol = (h: V): number => 8 * h[0]! * h[1]! * h[2]!;

for (const shape of SHAPES) cell(`throw/straight/${shape}`, 240, (r, k, name) => {
  const hh = [u(r, 0.4, 0.8), u(r, 0.4, 0.8), u(r, 0.4, 0.8)], h = some(r, shape, 0.2, 0.38), m = Math.exp(u(r, Math.log(0.2), Math.log(5))) * vol(hh), v = u(r, 2, 14), d = DIRS[k % 6]!, a = d.findIndex((x) => x !== 0);
  const from = hh[a]! + h[a]! + v / 30 + 0.2, want = (v * m) / (vol(hh) * HZ);
  let at: V = [0, 0, 0], worst = -1;
  play(head(STD, [0, 0, 0]) + heroText(hh) + ent(STD, 'b', d.map((x) => -x * from), h, `${vel(STD, d.map((x) => x * v))}${rigid(shape, h, m / volume(shape, h), ' friction=0')}`), 500, (w) => { at = centre(w, STD, 'hero'); if (shape === 'box' || shape === 'ball') worst = Math.max(worst, deep(w, STD, 'hero', { n: 'b', shape, h })); });
  const got = at.reduce((s, x, i) => s + x * d[i]!, 0), side = Math.max(...at.map((x, i) => (i === a ? 0 : Math.abs(x))));
  tell(name, { off: Math.abs(got - want) > 0.1 * want + 0.01, wrongWay: got < -0.002, none: got < 0.1 * want, side: side > 0.02 * want + 0.01, deep: worst > 0.1, want, got });
});
for (const shape of ['box', 'ball'] as const) cell(`throw/slant/${shape}`, 240, (r, k, name) => {
  const hh = [u(r, 0.6, 1), u(r, 0.6, 1), u(r, 0.6, 1)], h = some(r, shape, 0.15, 0.25), m = u(r, 0.2, 1.5) * vol(hh), v = u(r, 3, 12), n = DIRS[k % 6]!, a = n.findIndex((x) => x !== 0), t1 = u(r, -0.8, 0.8), t2 = u(r, -0.8, 0.8);
  const d = n.map((x, i) => (i === a ? x : i === (a + 1) % 3 ? t1 : t2)), l = Math.hypot(...d), dir = d.map((x) => x / l), go = 0.6 + v / 30;
  // It meets the face a little before its middle, so that it slides over the middle and not off the edge at once.
  const hit = dir.map((x, i) => (i === a ? -n[a]! * (hh[a]! + h[a]!) : -Math.sign(x) * Math.min(0.35 * hh[i]!, Math.abs(x) * 0.5))), c = hit.map((x, i) => x - dir[i]! * go), vn = v * Math.abs(dir[a]!), want = (vn * m) / (vol(hh) * HZ);
  let at: V = [0, 0, 0];
  play(head(STD, [0, 0, 0]) + heroText(hh) + ent(STD, 'b', c, h, `${vel(STD, dir.map((x) => x * v))}${rigid(shape, h, m / volume(shape, h), ' friction=0')}`), 400, (w) => { at = centre(w, STD, 'hero'); });
  const got = at[a]! * n[a]!, side = Math.max(...at.map((x, i) => (i === a ? 0 : Math.abs(x))));
  tell(name, { off: got < 0.5 * want - 0.01 || got > 1.1 * want + 0.01, wrongWay: got < -0.002, none: got < 0.1 * want, side: side > 0.1 * want + 0.01, want, got });
});
cell('throw/many, not opposed', 300, (r, k, name) => {
  const hh = [u(r, 0.6, 1), u(r, 0.6, 1), u(r, 0.6, 1)], want = [0, 0, 0], side = [0, 1, 2].map(() => (r() < 0.5 ? 0 : 1)), at0 = DIRS.filter((_, i) => i % 2 === side[i >> 1]); let text = head(STD, [0, 0, 0]) + heroText(hh), n = 0;
  for (const d of at0) {
    if (n && r() < 0.25) continue;
    const a = d.findIndex((x) => x !== 0), shape = pick(r, ['box', 'ball'] as const), m = u(r, 0.1, 1.5) * vol(hh), v = u(r, 3, 12), h = some(r, shape, 0.15, 0.22), late = u(r, 0, 0.15), twin = r() < 0.4;
    for (let j = 0; j < (twin ? 2 : 1); j++) { const c = d.map((x) => -x * (hh[a]! + h[a]! + 0.3 + v * late)); if (twin) c[(a + 1) % 3] = j ? 0.3 : -0.3; text += ent(STD, `b${n++}`, c, h, `${vel(STD, d.map((x) => x * v))}${rigid(shape, h, m / volume(shape, h), ' friction=0')}`); want[a]! += (d[a]! * v * m) / (vol(hh) * HZ); }
  }
  let at: V = [0, 0, 0], leap = 0;
  play(text, 500, (w) => { const c = centre(w, STD, 'hero'); leap = Math.max(leap, Math.hypot(...c.map((x, i) => x - at[i]!))); at = c; });
  tell(name, { off: at.some((x, i) => Math.abs(x - want[i]!) > 0.2 * Math.abs(want[i]!) + 0.02), wrongWay: at.some((x, i) => x * Math.sign(want[i]!) < -0.01), leap: leap > (2 * 12 * Math.sqrt(3)) / HZ });
});
cell('throw/both sides alike', 200, (r, k, name) => {
  const hh = [0.6, 0.6, 0.6], a = k % 3, shape = pick(r, ['box', 'ball'] as const), m = u(r, 0.1, 3) * vol(hh), v = u(r, 3, 12), h = some(r, shape, 0.2, 0.3), one = (v * m) / (vol(hh) * HZ); let text = head(STD, [0, 0, 0]) + heroText(hh), at: V = [0, 0, 0], worst = -1;
  for (const s of [-1, 1]) { const d = [0, 0, 0]; d[a] = s; text += ent(STD, `b${s + 1}`, d.map((x) => -x * (hh[a]! + h[a]! + 0.5)), h, `${vel(STD, d.map((x) => x * v))}${rigid(shape, h, m / volume(shape, h), ' friction=0')}`); }
  play(text, 300, (w) => { at = centre(w, STD, 'hero'); for (const n of ['b0', 'b2']) worst = Math.max(worst, deep(w, STD, 'hero', { n, shape, h })); });
  tell(name, { off: Math.abs(at[a]!) > Math.max(v / HZ, 0.02), deep: worst > 0.1 });
});
cell('throw/back to a wall', 300, (r, k, name) => {
  const hh = [0.4, 0.5, 0.4], shape = pick(r, ['box', 'ball'] as const), m = u(r, 0.1, 6), v = u(r, 3, 14), h = some(r, shape), d = DIRS[k % 6]!, a = d.findIndex((x) => x !== 0), wh = [3, 3, 3], gap = r() < 0.5 ? 0 : u(r, 0, 0.03), c = d.map((x) => x * (hh[a]! + 3 + gap));
  wh[a] = 3; let into = 0, worst = -1, at: V = [0, 0, 0];
  play(head(STD, [0, 0, 0]) + ent(STD, 'wall', c, wh, '  solid\n') + heroText(hh) + ent(STD, 'b', d.map((x, i) => -x * (hh[a]! + h[a]! + 0.6) + (i === a ? 0 : u(r, -0.2, 0.2))), h, `${vel(STD, d.map((x) => x * v))}${rigid(shape, h, m / volume(shape, h))}`), 200, (w) => { at = centre(w, STD, 'hero'); into = Math.max(into, at[a]! * d[a]! - gap); worst = Math.max(worst, deep(w, STD, 'hero', { n: 'b', shape, h })); });
  tell(name, { inWall: into > 0.0005, deep: worst > 0.1 });
});
cell('throw/on the edge of a floor', 400, (r, k, name) => {
  // Hero stands on a ledge whose end is 0.05..0.5 past its own; the body comes along, from above at a slant, or from below at a slant.
  const hh = [0.4, 0.5, 0.4], shape = pick(r, ['box', 'ball'] as const), m = u(r, 0.1, 4), v = u(r, 4, 14), h = some(r, shape, 0.2, 0.4), s = r() < 0.5 ? -1 : 1, slope = pick(r, [0, 0, 0.7, -0.5]), over = u(r, 0.05, 0.5), l = Math.hypot(1, slope), dv = [(s * v) / l, (v * slope) / l, 0], T = 0.35;
  const hit = [-s * (0.4 + h[0]!), u(r, -0.2, 0.05), u(r, -0.2, 0.2)], c = [hit[0]! - dv[0]! * T, hit[1]! - dv[1]! * T - 0.5 * G * T * T * 0, hit[2]!]; if (slope === -0.5) c[1] = Math.min(c[1]!, 0.5 - h[1]!);
  let inside = 0, at: V = [0, 0, 0], worst = -1, leap = 0, moved = 0;
  play(head(STD, [0, G, 0]) + ent(STD, 'floor', [s * (0.4 + over) - s * 6, 1, 0], [6, 0.5, 4], '  solid\n') + heroText(hh) + ent(STD, 'b', c, h, `${vel(STD, dv)}${rigid(shape, h, m / volume(shape, h), ` friction=${u(r, 0, 0.8).toFixed(2)}`)}`), 150, (w, t) => { const p = centre(w, STD, 'hero'); leap = Math.max(leap, Math.abs(p[0]! - at[0]!)); at = p; if (t === 60) moved = p[0]! * s; const onto = (0.4 + over) * 1 - p[0]! * s; if (onto > -0.4) inside = Math.max(inside, Math.min(p[1]! - 0, onto + 0.4)); worst = Math.max(worst, deep(w, STD, 'hero', { n: 'b', shape, h })); });
  tell(name, { inFloor: inside > 0.0005, wrongWay: at[0]! * s < -0.02, deep: worst > 0.1, leap: leap > (v + 1) / HZ, tooFar: at[0]! * s > (1.2 * v * m) / (vol(hh) * HZ) + 0.03, moved });
});
cell('throw/rain on a hero', 300, (r, k, name) => {
  let text = head(STD, [0, G, 0]) + ent(STD, 'floor', [0, 1, 0], [6, 0.5, 6], '  solid\n') + heroText([0.4, 0.5, 0.4]); const bs: Body[] = [];
  for (const [i, [x, z]] of [[-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5]].entries()) text += ent(STD, `w${i}`, [x!, -4, z!], [x ? 0.5 : 3, 6, x ? 3 : 0.5], '  solid\n');
  for (let i = 0; i < 8; i++) { const shape = pick(r, ['box', 'ball'] as const), h = some(r, shape); bs.push({ n: `b${i}`, shape, h }); text += ent(STD, `b${i}`, [u(r, -1.2, 1.2), -2 - i * 1.1, u(r, -1.2, 1.2)], h, `${vel(STD, [u(r, -5, 5), u(r, 0, 8), u(r, -5, 5)])}${rigid(shape, h, u(r, 0.5, 4))}`); }
  let at: V = [0, 0, 0], worst = 0, inFloor = 0, leap = 0, way = 0, air = 0;
  play(text, 420, (w, t) => { const p = centre(w, STD, 'hero'), g = w.get(w.ids.get('hero'), 'body').grounded; const s = Math.hypot(p[0]! - at[0]!, p[2]! - at[2]!); leap = Math.max(leap, s); if (t > 320) { way += Math.hypot(...p.map((x, i) => x - at[i]!)); air += g ? 0 : 1; } at = p; inFloor = Math.max(inFloor, p[1]!, Math.abs(p[0]!) - 1.6, Math.abs(p[2]!) - 1.6); for (const b of bs) worst = Math.max(worst, deep(w, STD, 'hero', b)); });
  tell(name, { inSolid: inFloor > 0.0005, deep: worst > 0.1, in: worst > 0.02, leap: leap > 0.25, trembles: way > 0.1, air: air > 5, way });
});
// ==== a hero on and among crates (its sign changed too): does standing, jumping and pushing stay as good
cell('hero/stands on crates, then jumps', 300, (r, k, name) => {
  const tall = 1 + (k % 3), den = u(r, 0.3, 4), h = u(r, 0.3, 0.6), ground = 0.5; let text = head(STD, [0, G, 0]) + ent(STD, 'floor', [0, ground + 0.5, 0], [8, 0.5, 8], '  solid\n'), y = ground;
  for (let i = 0; i < tall; i++) { text += ent(STD, `b${i}`, [u(r, -0.03, 0.03), y - h - 0.002, u(r, -0.03, 0.03)], [0.6, h, 0.6], rigid('box', [0.6, h, 0.6], den)); y -= 2 * h + 0.002; }
  text += heroText([0.4, 0.5, 0.4], '  vel\n  body\n  ctrl 4 12 xz\n', [u(r, -0.4, 0.4), y - 0.55, u(r, -0.4, 0.4)]);
  let air = 0, top = 0, at = 0, way = 0, x0 = 0, slid = 0;
  play(text, 260, (w, t) => { const p = centre(w, STD, 'hero'); if (t > 60 && t < 200) { air += w.get(w.ids.get('hero'), 'body').grounded ? 0 : 1; way += Math.abs(p[1]! - at); slid = Math.max(slid, Math.abs(p[0]! - x0)); } if (t <= 60) x0 = p[0]!; if (t < 200) at = p[1]!; else top = Math.max(top, at - p[1]!); }, '200 a down\n203 a up\n');
  tell(name, { air: air > 2, trembles: way > 0.05, noJump: top < 1.5, slid: slid > 0.05, airTicks: air, top });
});
cell('hero/pushes crates against a wall, walks about', 300, (r, k, name) => {
  let text = head(STD, [0, G, 0]) + ent(STD, 'floor', [0, 1, 0], [12, 0.5, 6], '  solid\n') + ent(STD, 'wall', [5, -2, 0], [0.5, 3, 6], '  solid\n') + heroText([0.4, 0.5, 0.4], '  vel\n  body\n  ctrl 4 12 xz\n', [-1, 0, 0]); const bs: Body[] = [], n = 1 + (k % 3);
  for (let i = 0; i < n; i++) { const shape = pick(r, ['box', 'box', 'ball'] as const), h = shape === 'ball' ? [0.45, 0.45, 0.45] : [0.45, 0.45, 0.6]; bs.push({ n: `b${i}`, shape, h }); text += ent(STD, `b${i}`, [0.6 + i * 1.1, 0.5 - h[1]!, u(r, -0.3, 0.3)], h, rigid(shape, h, u(r, 0.3, 4))); }
  let worst = 0, at: V = [0, 0, 0], back = 0, far = -9, way = 0;
  play(text, 420, (w, t) => { const p = centre(w, STD, 'hero'); if (t < 300) { back = Math.max(back, far - p[0]!); far = Math.max(far, p[0]!); } if (t > 200 && t < 300) way += Math.abs(p[0]! - at[0]!); at = p; for (const b of bs) worst = Math.max(worst, deep(w, STD, 'hero', b)); }, '10 right down\n300 right up\n310 left down\n400 left up\n');
  tell(name, { deep: worst > 0.1, in: worst > 0.02, thrownBack: back > 0.15, trembles: way > 1.5, stuck: at[0]! > far - 2, far });
});

// ==== 2, 3. lifts ==== the lift is 3 x 1 x 3, its centre starts at 0 0 0 and its top is at y -0.5.
// fell: a load's middle went under the lift's top; deep: over 0.1 in the lift (or roof); held: it is over 0.1 off the way it was told
type Path = (t: number, r: V) => V; // speed in tick t
const sq = (t: number, period: number): number => (Math.floor(t / period) % 2 ? -1 : 1);
const PATHS: Record<string, [draw: (r: R) => V, Path]> = {
  'up and down': [(r) => [u(r, 0.5, 3), u(r, 40, 110)], (t, p) => [0, -p[0]! * sq(t, p[1]!), 0]],
  'along': [(r) => [u(r, 0.3, 1.2), u(r, 40, 150), r() < 0.5 ? 0 : 1], (t, p) => (p[2] ? [0, 0, p[0]! * sq(t, p[1]!)] : [p[0]! * sq(t, p[1]!), 0, 0])],
  'slant': [(r) => [u(r, 0.2, 1.8) * pick(r, [-1, 1]), u(r, 0.5, 2.5), u(r, -1.2, 1.2), u(r, 40, 110)], (t, p) => [p[0]!, -p[1]! * sq(t, p[3]!), p[2]!]],
  'turns on every axis': [(r) => [u(r, 0.2, 0.8), u(r, 0.4, 2.5), u(r, 0.2, 0.8), u(r, 30, 90), u(r, 30, 90), u(r, 30, 90)], (t, p) => [p[0]! * sq(t, p[3]!), -p[1]! * sq(t, p[4]!), p[2]! * sq(t, p[5]!)]],
  'smoothly round': [(r) => [u(r, 0.3, 1.2), u(r, 0.3, 2), u(r, 120, 300)], (t, p) => [p[0]! * Math.sin((2 * Math.PI * t) / p[2]!), -p[1]! * Math.cos((2 * Math.PI * t) / p[2]!), 0.3 * Math.sin((4 * Math.PI * t) / p[2]!)]],
};
const TOP = -0.5;
interface Load { text: string; bodies: Body[] }
type LoadOf = (r: R, F: Frame) => Load;
const made = (F: Frame, bs: [Body, V, number, string?][]): Load => ({ bodies: bs.map((b) => b[0]), text: bs.map(([b, c, den, more]) => ent(F, b.n, c, b.h, `${rigid(b.shape, b.h, den)}${more ?? ''}`)).join('') });
const LOADS: Record<string, LoadOf> = {
  ...Object.fromEntries(SHAPES.map((shape) => [`one ${shape}`, (r: R, F: Frame) => { const h = some(r, shape); return made(F, [[{ n: 'b0', shape, h }, [u(r, -0.6, 0.6), TOP - h[1]! - 0.005, u(r, -0.6, 0.6)], u(r, 0.3, 5)]]); }])),
  'barrel lying': (r, F) => { const shape = pick(r, ['capsule', 'cylinder'] as const), h = [0.35, 0.55, 0.35], a = u(r, 0, Math.PI), s = Math.SQRT1_2; // on its side, and turned about its own axis by a
    return made(F, [[{ n: 'b0', shape, h }, [u(r, -0.4, 0.4), TOP - 0.36, u(r, -0.4, 0.4)], u(r, 0.5, 3), `  quat ${f(s * Math.cos(a / 2))} ${f(s * Math.sin(a / 2))} ${f(s * Math.sin(a / 2))} ${f(s * Math.cos(a / 2))}\n`]]); },
  'side by side': (r, F) => { const n = 2 + Math.floor(r() * 3), bs: [Body, V, number][] = []; for (let i = 0; i < n; i++) { const h = [0.3, u(r, 0.2, 0.5), 0.3]; bs.push([{ n: `b${i}`, shape: 'box', h }, [i % 2 ? 0.45 : -0.45, TOP - h[1]! - 0.004, i > 1 ? 0.45 : -0.45], u(r, 0.3, 5)]); } return made(F, bs); },
  'stack': (r, F) => { const n = 2 + Math.floor(r() * 3), bs: [Body, V, number][] = [], h = [0.45, 0.3, 0.45]; for (let i = 0; i < n; i++) bs.push([{ n: `b${i}`, shape: 'box', h }, [u(r, -0.08, 0.08), TOP - 0.3 - 0.603 * i, u(r, -0.08, 0.08)], u(r, 0.5, 2)]); return made(F, bs); },
  'heavy on light': (r, F) => { const h = [0.5, 0.3, 0.5]; return made(F, [[{ n: 'b0', shape: 'box', h }, [0, TOP - 0.301, 0], 0.5], [{ n: 'b1', shape: 'box', h }, [u(r, -0.05, 0.05), TOP - 0.904, u(r, -0.05, 0.05)], u(r, 5, 25)]]); },
  'tilted, dropped': (r, F) => { const h = [0.4, 0.3, 0.45], q = [u(r, -0.4, 0.4), u(r, -0.6, 0.6), u(r, -0.4, 0.4), 1], l = Math.hypot(...q); return made(F, [[{ n: 'b0', shape: 'box', h }, [u(r, -0.4, 0.4), TOP - 0.9, u(r, -0.4, 0.4)], u(r, 0.3, 5), `  quat ${q.map((x) => f(x / l)).join(' ')}\n`]]); },
  'a little inside': (r, F) => { const h = [0.45, 0.4, 0.45]; return made(F, [[{ n: 'b0', shape: 'box', h }, [u(r, -0.5, 0.5), TOP - 0.4 + u(r, 0.005, 0.06), u(r, -0.5, 0.5)], u(r, 0.3, 8)]]); },
};
interface More { F?: Frame; g?: V; lift?: string; extra?: (r: R) => string; ticks?: number; roof?: string; others?: Body[]; scale?: number; half?: V }
function ride(name: string, r: R, load: Load, path: string, o: More = {}): void {
  const F = o.F ?? STD, g = o.g ?? [0, u(r, 12, 40), 0], [draw, go] = PATHS[path]!, p = draw(r), T = o.ticks ?? 600, half = o.half ?? [1.5, 0.5, 1.5], sc = o.scale ?? 1;
  const v = (t: number): V => go(t, p).map((x) => x * sc), text = head(F, g) + (o.extra?.(r) ?? '') + ent(F, 'lift', [0, 0, 0], half, `${vel(F, v(0))}${o.lift ?? SOLID}`) + load.text;
  let fell = 0, worst = 0, firstDeep = 0, off = 0, bad = false; const want = [0, 0, 0];
  play(text, T, (w, t) => {
    const l = centre(w, F, 'lift'), s = v(t - 1); for (let i = 0; i < 3; i++) { want[i]! += s[i]! / HZ; off = Math.max(off, Math.abs(l[i]! - want[i]!)); }
    for (const b of load.bodies) { const c = centre(w, F, b.n); if (!c.every(Number.isFinite)) bad = true; if (c[1]! > l[1]! - half[1]!) fell ||= t; if (!fell) { const d = Math.max(deep(w, F, 'lift', b), o.roof ? deep(w, F, o.roof, b) : -1); worst = Math.max(worst, d); if (d > 0.1) firstDeep ||= t; } }
    for (const b of o.others ?? []) worst = Math.max(worst, deep(w, F, 'lift', b), o.roof ? deep(w, F, o.roof, b) : -1);
    setVel(w, F, 'lift', v(t));
  });
  tell(name, { fell: fell > 0, deep: worst > 0.1, unheld: off > 0.1, bad, fellAt: fell, depth: worst, off });
}
for (const path of Object.keys(PATHS)) for (const load of Object.keys(LOADS)) cell(`lift/${path}/${load}`, 90, (r, k, name) => ride(name, r, LOADS[load]!(r, STD), path));
// Gravity that is not down y, on one axis: the same scenes turned. And gravity at a slant: a load that friction holds (tan up to 0.3).
for (const [fr, F] of Object.entries(FRAMES)) for (const path of ['up and down', 'slant', 'turns on every axis']) for (const load of ['one box', 'side by side', 'stack']) cell(`gravity ${fr}/${path}/${load}`, 60, (r, k, name) => ride(name, r, LOADS[load]!(r, F), path, { F }));
for (const path of ['up and down', 'along', 'slant']) for (const load of ['one box', 'side by side', 'a little inside']) {
  cell(`gravity slant/${path}/${load}`, 90, (r, k, name) => { const g = u(r, 15, 35), a = u(r, 0, 2 * Math.PI), t = u(r, 0.05, 0.3); ride(name, r, LOADS[load]!(r, STD), path, { g: [g * t * Math.cos(a), g, g * t * Math.sin(a)], scale: path === 'up and down' ? 1 : 0.5 }); });
  // Mostly along x (the load lies on the lift's x side) but with a little y, which the code takes for the axis of falling.
  cell(`gravity mostly x, a little y/${path}/${load}`, 90, (r, k, name) => { const g = u(r, 15, 35), F = FRAMES['+x']!; ride(name, r, LOADS[load]!(r, F), path, { F, g: [g * u(r, 0.02, 0.2) * pick(r, [-1, 1]), g, 0], scale: path === 'up and down' ? 1 : 0.5 }); });
}
// A solid lift moves by another part of the code, which #382 does not touch.
cell('solid lift/slant/stack', 60, (r, k, name) => ride(name, r, LOADS['stack']!(r, STD), 'slant', { lift: '  solid\n' }));
// Roofs, ledges, walls. Lift goes up 0.5..2.5 and down, 400 ticks.
const wave = (r: R): V => [u(r, 0.8, 2.5), u(r, 60, 130)];
PATHS['up first'] = [wave, (t, p) => [0, -p[0]! * sq(t, p[1]!), 0]];
cell('roof/over all', 200, (r, k, name) => { const l = LOADS['side by side']!(r, STD); ride(name, r, l, 'up first', { ticks: 400, roof: 'roof', extra: (q) => ent(STD, 'roof', [0, TOP - 1.2 - u(q, 0.1, 1.2) - 0.5, 0], [4, 0.5, 4], '  solid\n') }); });
for (const n of [2, 3, 4]) cell(`roof/over one of ${n}`, 200, (r, k, name) => {
  const at = [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]], jam = k % n, y = TOP - 1 - u(r, 0.1, 1.2), order = [0, 1, 2, 3].slice(0, n).sort(() => r() - 0.5), h = [0.4, 0.5, 0.4], p = at[jam]!;
  ride(name, r, made(STD, order.map((i) => [{ n: `b${i}`, shape: 'box', h }, [at[i]![0]! + u(r, -0.05, 0.05), TOP - 0.502, at[i]![1]! + u(r, -0.05, 0.05)], u(r, 0.5, 5)])), 'up first', { ticks: 400, roof: 'roof', extra: () => ent(STD, 'roof', [p[0]!, y - 0.25, p[1]!], [0.55, 0.25, 0.55], '  solid\n') });
});
cell('roof/over the end of a stack', 200, (r, k, name) => { const l = LOADS['stack']!(r, STD), n = l.bodies.length; ride(name, r, l, 'up first', { ticks: 400, roof: 'roof', extra: (q) => ent(STD, 'roof', [0, TOP - 0.603 * n - u(q, 0.1, 1) - 0.25, 0], [0.8, 0.25, 0.8], '  solid\n') }); });
cell('roof/a beam over the side of one', 200, (r, k, name) => { const h = [0.45, 0.45, 0.45]; ride(name, r, made(STD, [[{ n: 'b0', shape: 'box', h }, [0.5, TOP - 0.452, 0], u(r, 0.5, 4)]]), 'up first', { ticks: 400, roof: 'roof', extra: (q) => ent(STD, 'roof', [0.95 + u(q, -0.1, 0.35) + 0.5, TOP - 0.9 - u(q, 0.1, 1) - 0.25, 0], [0.5, 0.25, 2], '  solid\n') }); });
// A wall the load runs into while the lift goes on under it.
cell('wall/scrapes a load off a lift going along', 200, (r, k, name) => { PATHS['one way'] = [(q) => [u(q, 0.5, 2.5)], (t, p) => [t < 240 ? p[0]! : -p[0]!, 0, 0]]; const h = [0.4, u(r, 0.3, 0.6), 0.4]; ride(name, r, made(STD, [[{ n: 'b0', shape: 'box', h }, [0.3, TOP - h[1]! - 0.003, u(r, -0.5, 0.5)], u(r, 0.3, 5)]]), 'one way', { ticks: 400, roof: 'wall', extra: (q) => ent(STD, 'wall', [0.7 + u(q, 0.1, 1.5) + 0.25, TOP - 1.05 - u(q, 0, 0.03), 0], [0.25, 1, 4], '  solid\n') }); });
// Things beside the lift: on a floor level with its top (it slides along in a slot), on a ledge as it goes past, in front of it, under it.
cell('beside/a crate half on a floor level with the top', 200, (r, k, name) => { const h = [0.4, 0.4, 0.4], e = u(r, -0.012, 0.012); ride(name, r, made(STD, []), 'along', { others: [{ n: 'c', shape: 'box', h }], extra: (q) => ent(STD, 'floor', [0, 0.0 + e, 2.6], [9, 0.5, 1.05], '  solid\n') + ent(STD, 'c', [u(q, -1, 1), TOP - 0.405, 1.5 + u(q, -0.2, 0.3)], h, rigid('box', h, u(q, 0.3, 4))) }); });
for (const load of ['one box', 'stack']) cell(`beside/past a crate on a ledge, ${load}`, 200, (r, k, name) => { const h = [0.45, 0.45, 0.45]; ride(name, r, LOADS[load]!(r, STD), 'up first', { others: [{ n: 'c', shape: 'box', h }], extra: (q) => { const y = u(q, -2, 1.5); return ent(STD, 'ledge', [1.54 + 1.5, y + 0.5, 0], [1.5, 0.5, 2], '  solid\n') + ent(STD, 'c', [1.505 + 0.45 + u(q, 0, 0.04), y - 0.452, u(q, -0.8, 0.8)], h, rigid('box', h, u(q, 0.3, 4))); } }); });
cell('beside/shoves crates on the ground, with a load', 200, (r, k, name) => { const h = [0.4, 0.4, 0.4], bs: Body[] = [0, 1].map((i) => ({ n: `c${i}`, shape: 'box', h })); ride(name, r, LOADS['one box']!(r, STD), 'along', { others: bs, extra: (q) => ent(STD, 'floor', [0, 1.02, 0], [12, 0.5, 12], '  solid\n') + bs.map((b, i) => ent(STD, b.n, [1.6 + u(q, 0.45, 1.2), 0.11, i ? 0.7 : -0.7], h, rigid('box', h, u(q, 0.2, 1)))).join('') }); });
cell('beside/comes down on a crate, with a load', 200, (r, k, name) => { PATHS['down first'] = [wave, (t, p) => [0, p[0]! * sq(t, p[1]!), 0]]; const h = [0.4, 0.4, 0.4]; ride(name, r, LOADS['side by side']!(r, STD), 'down first', { ticks: 400, others: [{ n: 'c', shape: 'box', h }], extra: (q) => { const y = 0.5 + 0.8 + u(q, 0.1, 1.5); return ent(STD, 'floor', [0, y + 0.5, 0], [6, 0.5, 6], '  solid\n') + ent(STD, 'c', [u(q, -1.2, 1.2), y - 0.402, u(q, -1.2, 1.2)], h, rigid('box', h, u(q, 0.3, 5))); } }); });
// A hero (a body, no solid lift: they pass through each other) shares the lift's space with the load: pushed by it, it must not get into it.
cell('beside/a hero walks into the load', 200, (r, k, name) => {
  const h = [0.4, 0.4, 0.4], b: Body = { n: 'b0', shape: 'box', h }, sp = u(r, 0.3, 1.5), per = u(r, 40, 90); let worst = 0, fell = false, inFloor = 0, off = 0; const want = [0, 0, 0];
  play(head(STD, [0, G, 0]) + ent(STD, 'floor', [0, 0.2, -3.6], [8, 0.5, 2], '  solid\n') + ent(STD, 'lift', [0, 0, 0], [1.5, 0.5, 1.5], '  vel\n  solid\n') + ent(STD, 'b0', [u(r, -0.5, 0.5), TOP - 0.402, u(r, -0.3, 0.6)], h, rigid('box', h, u(r, 0.3, 4))) + heroText([0.3, 0.5, 0.3], '  vel\n  body\n  ctrl 3 9 xz\n', [u(r, -1.1, 1.1), TOP - 0.55, -1]), 400, (w, t) => { const l = centre(w, STD, 'lift'), c = centre(w, STD, 'hero'); want[1]! -= t > 1 ? (sp * sq(t - 1, per)) / HZ : 0; off = Math.max(off, Math.abs(l[1]! - want[1]!)); worst = Math.max(worst, deep(w, STD, 'hero', b)); if (Math.abs(c[0]! - l[0]!) < 1.7 && Math.abs(c[2]! - l[2]!) < 1.7 && c[1]! < l[1]!) inFloor = Math.max(inFloor, c[1]! + 0.5 - (l[1]! - 0.5)); if (centre(w, STD, 'b0')[1]! > l[1]!) fell = true; setVel(w, STD, 'lift', [0, -sp * sq(t, per), 0]); }, '40 down down\n80 down up\n100 right down\n130 right up\n150 left down\n200 left up\n');
  tell(name, { deep: worst > 0.1, inLift: inFloor > 0.02, off: off > 0.1 });
});
// After the load is gone the lift comes back over it and past it.
cell('after/the load is knocked off, the lift goes on', 200, (r, k, name) => { const h = [0.4, 0.4, 0.4]; const b: Body = { n: 'b0', shape: 'box', h }; ride(name, r, made(STD, []), 'up first', { others: [b], extra: (q) => ent(STD, 'floor', [0, 2.6, 0], [9, 0.5, 9], '  solid\n') + ent(STD, 'b0', [u(q, 0.9, 1.45), TOP - 0.402, u(q, -0.8, 0.8)], h, `${vel(STD, [u(q, 0, 3), 0, 0])}${rigid('box', h, u(q, 0.3, 4))}`) }); });

// ==== 4. the three cells that got worse, by scenes of our own (① also by the maker's generator, see README) ====
/** ② Speed 5, three crates (one under two or two under one), a turn every 0.8 s, begun anywhere in it; 100 ticks, so that main carries some to the end. */
for (const [n, T] of [['100 ticks', 100], ['600 ticks', 600]] as const) cell(`worse2/speed 5, three crates, ${n}`, T === 100 ? 6000 : 600, (r, k, name) => {
  const h = [0.5, 0.5, 0.5], ph = u(r, 0, 48); PATHS['fast'] = [() => [], (t) => [0, -5 * sq(t + ph, 48), 0]];
  ride(name, r, made(STD, [0, 1, 2].map((i) => [{ n: `b${i}`, shape: 'box', h }, i ? [u(r, -0.15, 0.15), TOP - 0.502 - 1.003 * i, u(r, -0.15, 0.15)] : [0, TOP - 0.502, 0], 1])), 'fast', { ticks: T, g: [0, 30, 0] });
});
/** ③ One crate, a lift between two turns 5 apart past a crate on a ledge. */
cell('worse3/past a crate on a ledge', 3000, (r, k, name) => { const h = [0.5, 0.5, 0.5], sp = u(r, 1, 4); PATHS['ledge'] = [() => [], (t) => [0, -sp * sq(t, 300 / sp), 0]]; ride(name, r, made(STD, [[{ n: 'b0', shape: 'box', h }, [u(r, -0.7, 0.7), TOP - 0.505, u(r, -0.7, 0.7)], 1]]), 'ledge', { g: [0, 30, 0], others: [], extra: (q) => ent(STD, 'ledge', [1.53 + 1.5, 0, 1], [1.5, 0.5, 2.5], '  solid\n') + ent(STD, 'c', [1.502 + u(q, 0, 0.02) + 0.5, -1, 1], h, rigid('box', h, 1)) }); });

// ==== added after the first results (not part of the fixed criteria): how the squeeze under a roof goes with the lift's speed
for (const sp of [1, 2, 3, 5]) cell(`posthoc/roof over all at speed ${sp}`, 200, (r, k, name) => { PATHS['at'] = [(q) => [u(q, 60, 130)], (t, p) => [0, -sp * sq(t, p[0]!), 0]]; ride(name, r, LOADS['side by side']!(r, STD), 'at', { ticks: 300, roof: 'roof', extra: (q) => ent(STD, 'roof', [0, TOP - 1.2 - u(q, 0.1, 1.2) - 0.5, 0], [4, 0.5, 4], '  solid\n') }); });

writeFileSync(arg('--out', '/dev/stdout'), JSON.stringify(out));
