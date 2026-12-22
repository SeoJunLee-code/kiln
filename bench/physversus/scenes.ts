// The scenes of the physics comparison, told once and in no engine's own words: metres, seconds, y up, gravity 10.
// Each engine's adapter (kiln.ts, physx.cpp) builds the same bodies from this. `mu` and `e` are what the *pair* must
// have: engines mix two surfaces differently (root, mean, least), so an adapter gives both surfaces what makes the pair so.
export interface Body { name: string; kind: 'static' | 'dynamic' | 'kinematic'; shape: 'box' | 'ball'; half: number[]; at: number[]; /** about z, degrees */ turn?: number; density?: number; e?: number; vel?: number[]; ccd?: boolean; /** kinematic: to and fro along x (0) or y (1), its middle between the two places, at this speed; at an end it sets off away from it */ pace?: [0 | 1, number, number, number] }
export interface Hinge { /** a pin about z, unless it is a ball joint */ ball?: boolean; a: string; /** '' is the world */ b: string; /** where it holds, in the world, as placed */ at: number[]; /** degrees either way from as placed */ limit?: number; /** degrees a second about z, and the most torque */ motor?: [number, number]; /** instead of a pin, from middle to middle: a rope of this length */ rope?: number; /** or a spring: its length at rest, and its force for a metre */ spring?: [number, number] }
export interface Scene { id: string; about: string; ticks: number; /** a state is kept every so many ticks (1) */ every?: number; /** has no 2D form */ space?: boolean; /** so touchy that one run says little: this many, each begun a little otherwise (`ID@1`...), and the middle one counts */ runs?: number; mu: number; bodies: Body[]; hinges: Hinge[]; data: Record<string, any> }

export const G = 10, DT = 1 / 60, RAD = Math.PI / 180;

function slope(): Scene {
  const angles = [15, 24, 24.5, 25, 25.5, 26, 26.5, 27, 27.5, 28, 28.5, 29, 35, 45], bodies: Body[] = [];
  angles.forEach((deg, i) => {
    const a = deg * RAD, x = 50 * (i - (angles.length - 1) / 2);
    bodies.push({ name: `ramp${i}`, kind: 'static', shape: 'box', half: [15, 0.5, 2], at: [x, 0, 0], turn: deg });
    const s = 8, up = 0.75; // up the slope, and off its middle: half the ramp and half the crate
    bodies.push({ name: `crate${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.25, 0.5], at: [x + s * Math.cos(a) - up * Math.sin(a), s * Math.sin(a) + up * Math.cos(a), 0], turn: deg });
  });
  return { id: 'slope', about: 'crates at rest on slopes, friction 0.5: they let go at atan 0.5 = 26.57 degrees, then slide at g (sin - 0.5 cos)', ticks: 300, mu: 0.5, bodies, hinges: [], data: { angles } };
}
function bounce(): Scene {
  const es = [0, 0.3, 0.5, 0.8, 1], bodies: Body[] = [];
  es.forEach((e, i) => {
    const x = 10 * (i - 2);
    bodies.push({ name: `floor${i}`, kind: 'static', shape: 'box', half: [3, 0.5, 3], at: [x, -0.5, 0], e });
    bodies.push({ name: `ball${i}`, kind: 'dynamic', shape: 'ball', half: [0.5, 0.5, 0.5], at: [x, 5.5, 0], e });
  });
  return { id: 'bounce', about: 'balls fall 5 m and come back to 5 e^2', ticks: 300, mu: 0.5, bodies, hinges: [], data: { es, drop: 5 } };
}
/** A bar let go level: its angle is known from integrating one equation finely. */
function pendulum(): Scene {
  return { id: 'pendulum', about: 'a 4 m bar on a hinge, let go level, 10 s against a fine solution', ticks: 600, mu: 0.5,
    bodies: [{ name: 'bar', kind: 'dynamic', shape: 'box', half: [2, 0.1, 0.1], at: [2, 0, 0] }], hinges: [{ a: 'bar', b: '', at: [0, 0, 0] }], data: { half: 2, thin: 0.1 } };
}
/** 20 links, then a ball `times` as heavy as a link, let go level. */
function chain(times = 100): Scene {
  const n = 20, link = 1 * 0.2 * 0.2, r = 0.5, bodies: Body[] = [], hinges: Hinge[] = [];
  for (let i = 0; i < n; i++) {
    bodies.push({ name: `link${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.1, 0.1], at: [i + 0.5, 0, 0] });
    hinges.push({ a: `link${i}`, b: i ? `link${i - 1}` : '', at: [i, 0, 0] });
  }
  bodies.push({ name: 'weight', kind: 'dynamic', shape: 'ball', half: [r, r, r], at: [n + r, 0, 0], density: (times * link) / ((4 / 3) * Math.PI * r ** 3) });
  hinges.push({ a: 'weight', b: `link${n - 1}`, at: [n, 0, 0] });
  return { id: times === 100 ? 'chain' : 'chain_light', about: `20 links and a ball of ${times} links' mass, let go level: no joint may open`, ticks: 600, mu: 0.5, bodies, hinges, data: {} };
}
/** Ten crates, the top one `times` as heavy: nothing should move. */
function tower(times = 100, n = 10): Scene {
  const bodies: Body[] = [{ name: 'floor', kind: 'static', shape: 'box', half: [10, 0.5, 5], at: [0, -0.5, 0] }];
  for (let i = 0; i < n; i++) bodies.push({ name: `crate${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [0, 0.5 + i, 0], density: i === n - 1 ? times : 1 });
  return { id: times === 100 ? 'tower' : 'tower_light', about: `ten crates, the top one ${times} times as heavy, stand for 10 s`, ticks: 600, mu: 0.5, bodies, hinges: [], data: { n } };
}
/** Fifty crates of the same weight. */
function tower50(): Scene {
  const s = tower(1, 50);
  return { ...s, id: 'tower50', about: 'fifty crates of one weight stand for 10 s' };
}
/** A pyramid of n rows, as in a wall: each crate over the gap of two. */
function pyramid(n: number, id: string, about: string, ticks: number, every: number): Scene {
  const bodies: Body[] = [{ name: 'floor', kind: 'static', shape: 'box', half: [n + 5, 0.5, 5], at: [0, -0.5, 0] }];
  for (let row = 0; row < n; row++) for (let i = 0; i < n - row; i++) bodies.push({ name: `c${row}_${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [1.1 * (i - (n - row - 1) / 2), 0.5 + row, 0] });
  return { id, about, ticks, every, mu: 0.5, bodies, hinges: [], data: {} };
}
/** A crate on a pin through its middle with a motor: it gains speed at torque / inertia, then keeps the speed asked for. (Not a ball: in 2D that is a disc, of another inertia.) */
function motor(): Scene {
  const r = 0.5, I = 1 / 6, speed = 360, torque = I * speed * RAD; // 1 s to reach it
  return { id: 'motor', about: 'a motor turns a crate on a pin: 1 s to 360 degrees a second, then that speed', ticks: 300, mu: 0.5,
    bodies: [{ name: 'wheel', kind: 'dynamic', shape: 'box', half: [r, r, r], at: [0, 0, 0] }], hinges: [{ a: 'wheel', b: '', at: [0, 0, 0], motor: [speed, torque] }], data: { speed } };
}
/** The pendulum's bar with a stop at 30 degrees. */
function limit(): Scene {
  const s = pendulum();
  return { ...s, id: 'limit', about: 'a 4 m bar let go level, with a stop 30 degrees down: it may not pass, and rests there', hinges: [{ ...s.hinges[0], limit: 30 }], data: { ...s.data, stop: 30 } };
}
/** A cart on four ball wheels, each with a motor of 180 degrees a second: rolling, it goes at that times the radius. */
function cart(): Scene {
  const bodies: Body[] = [{ name: 'floor', kind: 'static', shape: 'box', half: [30, 0.5, 10], at: [0, -0.5, 0] }, { name: 'cart', kind: 'dynamic', shape: 'box', half: [1.5, 0.25, 0.4], at: [0, 0.8, 0] }], hinges: Hinge[] = [];
  [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([x, z], i) => {
    bodies.push({ name: `wheel${i}`, kind: 'dynamic', shape: 'ball', half: [0.5, 0.5, 0.5], at: [x, 0.5, z] });
    hinges.push({ a: `wheel${i}`, b: 'cart', at: [x, 0.5, z], motor: [-180, 20] });
  });
  return { id: 'cart', about: 'a cart on four motor wheels, 180 degrees a second, radius 0.5 m: it rolls at 1.571 m/s', ticks: 600, space: true, mu: 0.5, bodies, hinges, data: { speed: 180 * RAD * 0.5 } };
}
/** A crate on a platform that sets off at 2 m/s at once and turns back at once: friction gives the crate 5 m/s^2, so it slips 0.4 m, then 1.6 m back. */
function platform(): Scene {
  return { id: 'platform', about: 'a crate on a platform that sets off at 2 m/s and turns after 3 s: it slips v^2 / (2 mu g) = 0.4 m, then 1.6 m the other way', ticks: 330, mu: 0.5,
    bodies: [{ name: 'deck', kind: 'kinematic', shape: 'box', half: [4, 0.25, 2], at: [0, 0, 0], pace: [0, 0, 6, 2] }, { name: 'crate', kind: 'dynamic', shape: 'box', half: [0.5, 0.25, 0.5], at: [0, 0.5, 0] }], hinges: [], data: { first: 0.4, second: 1.6 } };
}
/** Three crates on a lift going up at 2 m/s: they stay on it, one on the other. */
function lift(): Scene {
  const bodies: Body[] = [{ name: 'deck', kind: 'kinematic', shape: 'box', half: [2, 0.25, 2], at: [0, 0, 0], pace: [1, 0, 100, 2] }];
  for (let i = 0; i < 3; i++) bodies.push({ name: `crate${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [0, 0.75 + i, 0] });
  return { id: 'lift', about: 'three crates on a lift that goes up at 2 m/s for 5 s', ticks: 300, mu: 0.5, bodies, hinges: [], data: {} };
}
/** A doll of eleven parts on ball joints, let fall on its side. No joint may open, and it comes to rest. */
function doll(v = 0): Scene {
  const bodies: Body[] = [{ name: 'floor', kind: 'static', shape: 'box', half: [10, 0.5, 10], at: [0, -0.5, 0] }], hinges: Hinge[] = [];
  const part = (name: string, half: number[], at: number[], to?: string, pin?: number[]): void => { bodies.push({ name, kind: 'dynamic', shape: 'box', half, at: [at[0], at[1] + 2, at[2]] }); if (to) hinges.push({ ball: true, a: name, b: to, at: [pin![0], pin![1] + 2, pin![2]] }); };
  part('hips', [0.2, 0.15, 0.12], [0, 1, 0]);
  part('chest', [0.22, 0.25, 0.12], [0, 1.4, 0], 'hips', [0, 1.15, 0]);
  part('head', [0.12, 0.14, 0.12], [0, 1.82, 0], 'chest', [0, 1.66, 0]);
  for (const [n, s] of [['left', -1], ['right', 1]] as const) {
    part(`${n}arm`, [0.16, 0.06, 0.06], [s * 0.4, 1.55, 0], 'chest', [s * 0.23, 1.55, 0]);
    part(`${n}hand`, [0.16, 0.05, 0.05], [s * 0.74, 1.55, 0], `${n}arm`, [s * 0.57, 1.55, 0]);
    part(`${n}leg`, [0.08, 0.2, 0.08], [s * 0.11, 0.63, 0], 'hips', [s * 0.11, 0.84, 0]);
    part(`${n}foot`, [0.07, 0.2, 0.07], [s * 0.11, 0.21, 0], `${n}leg`, [s * 0.11, 0.42, 0]);
  }
  bodies.find((b) => b.name === 'chest')!.vel = [2 + 0.1 * v, 0, 1 - 0.05 * v];
  return { id: 'doll', about: 'a doll of eleven parts on ball joints falls 2 m, thrown five ways that differ by 0.1 m/s; the middle value', ticks: 900, runs: 5, mu: 0.5, bodies, hinges, data: {} };
}
/** Four balls on 2 m ropes, each under something that goes to and fro at 1, 2, 4 and 8 m/s and turns within a tick. */
function rope(): Scene {
  const bodies: Body[] = [], hinges: Hinge[] = [], speeds = [1, 2, 4, 8];
  speeds.forEach((v, i) => {
    const y = 20 * i;
    bodies.push({ name: `mover${i}`, kind: 'kinematic', shape: 'box', half: [0.25, 0.25, 0.25], at: [0, y, 0], pace: [0, 0, 4, v] });
    bodies.push({ name: `ball${i}`, kind: 'dynamic', shape: 'ball', half: [0.25, 0.25, 0.25], at: [0, y - 2, 0] });
    hinges.push({ a: `ball${i}`, b: `mover${i}`, at: [0, y, 0], rope: 2 });
  });
  return { id: 'rope', about: 'balls on 2 m ropes under movers that turn within a tick, at 1, 2, 4 and 8 m/s: a rope may not get longer', ticks: 1200, mu: 0.5, bodies, hinges, data: { speeds, long: 2 } };
}
/** Two crates, of 1 and 2 kg, falling freely with a spring between them: how they swing about each other knows no gravity. */
function spring(): Scene {
  const k = 40, m = (1 * 2) / 3;
  return { id: 'spring', about: 'two crates of 1 and 2 kg swing on a spring as they fall: period 2 pi sqrt(m / k) = 0.811 s, and no swing is lost', ticks: 300, mu: 0.5,
    bodies: [{ name: 'light', kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [-1.25, 0, 0] }, { name: 'heavy', kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [1.25, 0, 0], density: 2 }],
    hinges: [{ a: 'light', b: 'heavy', at: [0, 0, 0], spring: [2, k] }], data: { rest: 2, start: 0.5, period: 2 * Math.PI * Math.sqrt(m / k) } };
}
/** Twelve small fast balls, each started a little further back, at a wall thinner than a tick's travel. */
function bullet(): Scene {
  const bodies: Body[] = [], n = 12;
  for (let i = 0; i < n; i++) {
    const y = 10 * i;
    bodies.push({ name: `wall${i}`, kind: 'static', shape: 'box', half: [0.05, 2, 2], at: [10, y, 0] });
    bodies.push({ name: `ball${i}`, kind: 'dynamic', shape: 'ball', half: [0.1, 0.1, 0.1], at: [-(i * 200 * DT) / n, y, 0], vel: [200, 0, 0], ccd: true });
  }
  return { id: 'bullet', about: '12 balls of 0.1 m at 200 m/s, continuous collision asked for, at walls 0.1 m thick: none may pass', ticks: 60, mu: 0.5, bodies, hinges: [], data: { n, wall: 10 } };
}
/** n x n x layers crates, a little apart, let fall in a walled yard: for speed, all of them land at about the same time. */
function heap(n: number, layers: number): Scene {
  const bodies: Body[] = [], w = n * 0.6 + 1, wall = (name: string, half: number[], at: number[]): void => { bodies.push({ name, kind: 'static', shape: 'box', half, at }); };
  wall('floor', [w + 1, 0.5, w + 1], [0, -0.5, 0]);
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(([x, z], i) => wall(`wall${i}`, x ? [0.5, 10, w + 1] : [w + 1, 10, 0.5], [x * (w + 0.5), 10, z * (w + 0.5)]));
  for (let k = 0; k < layers; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    bodies.push({ name: `c${k}_${i}_${j}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [(i - (n - 1) / 2) * 1.2 + 0.1 * (k % 3), 1 + 1.3 * k, (j - (n - 1) / 2) * 1.2 + 0.1 * (k % 2)] });
  return { id: `heap${n * n * layers}`, about: `${n * n * layers} crates fall in a walled yard, 300 ticks`, ticks: 300, mu: 0.5, bodies, hinges: [], data: {} };
}
/** The same in 2D: `wide` crates to a row between two walls, a little apart. */
function wall2(wide: number, rows: number): Scene {
  const bodies: Body[] = [], w = wide * 0.6 + 1, tall = rows + 10;
  bodies.push({ name: 'floor', kind: 'static', shape: 'box', half: [w + 1, 0.5, 0.5], at: [0, -0.5, 0] });
  for (const s of [-1, 1]) bodies.push({ name: s < 0 ? 'left' : 'right', kind: 'static', shape: 'box', half: [0.5, tall, 0.5], at: [s * (w + 0.5), tall, 0] });
  for (let k = 0; k < rows; k++) for (let i = 0; i < wide; i++) bodies.push({ name: `c${k}_${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.5, 0.5], at: [(i - (wide - 1) / 2) * 1.2 + 0.1 * (k % 3), 0.6 + 1.1 * k, 0] });
  return { id: `flat${wide * rows}`, about: `${wide * rows} crates fall between two walls, 300 ticks`, ticks: 300, mu: 0.5, bodies, hinges: [], data: {} };
}
/** 40 chains of 20 links, each let go level from its own nail, too far from each other to touch: 800 links on 800 joints. */
function chains(): Scene {
  const bodies: Body[] = [], hinges: Hinge[] = [];
  for (let c = 0; c < 40; c++) for (let i = 0; i < 20; i++) {
    const x = 50 * ((c % 8) - 4), y = 50 * (Math.floor(c / 8) - 2);
    bodies.push({ name: `l${c}_${i}`, kind: 'dynamic', shape: 'box', half: [0.5, 0.1, 0.1], at: [x + i + 0.5, y, 0] });
    hinges.push({ a: `l${c}_${i}`, b: i ? `l${c}_${i - 1}` : '', at: [x + i, y, 0] });
  }
  return { id: 'chains800', about: '40 chains of 20 links let go level, 300 ticks', ticks: 300, mu: 0.5, bodies, hinges, data: {} };
}
/** Timed by speed.ts in 2D and 3D: joints, and a stack. */
export const MIXED: Record<string, () => Scene> = { chains800: chains, wall820: () => pyramid(40, 'wall820', '820 crates in a pyramid of 40 rows stand, 300 ticks', 300, 1) };
/** Timed by speed.ts --dim 2. */
export const FLATS: Record<string, () => Scene> = { flat1000: () => wall2(50, 20), flat5000: () => wall2(125, 40), flat10000: () => wall2(200, 50) };
/** Timed by speed.ts, not measured by the ruler. */
export const HEAPS: Record<string, () => Scene> = { heap1000: () => heap(10, 10), heap4800: () => heap(20, 12), heap10000: () => heap(25, 16) };
export const SCENES: Record<string, () => Scene> = { slope, bounce, pendulum, chain_light: () => chain(1), chain: () => chain(), tower_light: () => tower(1), tower: () => tower(), tower50, pyramid: () => pyramid(20, 'pyramid', '210 crates in a pyramid of 20 rows stand for 10 s', 600, 1), rest: () => pyramid(5, 'rest', '15 crates in a pyramid left alone for 10 minutes', 36000, 60), motor, limit, cart, platform, lift, doll: () => doll(), rope, spring, bullet };
/** A scene by its name; `doll@2` is the doll begun the third way. */
export const sceneOf = (id: string): Scene => { const [name, v] = id.split('@'); return v && name === 'doll' ? doll(Number(v)) : { ...SCENES, ...HEAPS, ...FLATS, ...MIXED }[name](); };

/** A run: for each state kept (after every tick, or every `every` ticks), 13 numbers for each body that moves, in scene order: place, turn x y z w, speed, spin (rad/s). */
export type Run = number[][];
export const dynamics = (s: Scene): Body[] => s.bodies.filter((b) => b.kind !== 'static');

/** The scene as flat text for the native drivers. */
export function plain(s: Scene): string {
  const index = new Map(s.bodies.map((b, i) => [b.name, i])), out = [`${s.ticks} ${s.every ?? 1} ${s.mu} ${s.bodies.length} ${s.hinges.length}`];
  for (const b of s.bodies) out.push([['static', 'dynamic', 'kinematic'].indexOf(b.kind), b.shape === 'ball' ? 1 : 0, ...b.half, ...b.at, (b.turn ?? 0) * RAD, b.density ?? 1, b.e ?? 0, ...(b.vel ?? [0, 0, 0]), b.ccd ? 1 : 0, ...(b.pace ?? [0, 0, 0, 0])].join(' '));
  for (const h of s.hinges) out.push([index.get(h.a), h.b ? index.get(h.b) : -1, ...h.at, (h.limit ?? 0) * RAD, (h.motor?.[0] ?? 0) * RAD, h.motor?.[1] ?? 0, h.ball ? 1 : h.rope ? 2 : h.spring ? 3 : 0, h.rope ?? h.spring?.[0] ?? 0, h.spring?.[1] ?? 0].join(' '));
  return out.join('\n') + '\n';
}
