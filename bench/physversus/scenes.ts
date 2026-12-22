// The scenes of the physics comparison, told once and in no engine's own words: metres, seconds, y up, gravity 10.
// Each engine's adapter (kiln.ts, physx.cpp) builds the same bodies from this. `mu` and `e` are what the *pair* must
// have: engines mix two surfaces differently (root, mean, least), so an adapter gives both surfaces what makes the pair so.
export interface Body { name: string; kind: 'static' | 'dynamic'; shape: 'box' | 'ball'; half: number[]; at: number[]; /** about z, degrees */ turn?: number; density?: number; e?: number; vel?: number[]; ccd?: boolean }
export interface Hinge { a: string; /** '' is the world */ b: string; /** where it holds, in the world, as placed */ at: number[]; /** degrees either way from as placed */ limit?: number; /** degrees a second about z, and the most torque */ motor?: [number, number] }
export interface Scene { id: string; about: string; ticks: number; /** a state is kept every so many ticks (1) */ every?: number; mu: number; bodies: Body[]; hinges: Hinge[]; data: Record<string, any> }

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
/** Timed by speed.ts, not measured by the ruler. */
export const HEAPS: Record<string, () => Scene> = { heap1000: () => heap(10, 10), heap4800: () => heap(20, 12), heap10000: () => heap(25, 16) };
export const SCENES: Record<string, () => Scene> = { slope, bounce, pendulum, chain_light: () => chain(1), chain: () => chain(), tower_light: () => tower(1), tower: () => tower(), tower50, pyramid: () => pyramid(20, 'pyramid', '210 crates in a pyramid of 20 rows stand for 10 s', 600, 1), rest: () => pyramid(5, 'rest', '15 crates in a pyramid left alone for 10 minutes', 36000, 60), motor, limit, bullet };

/** A run: for each state kept (after every tick, or every `every` ticks), 13 numbers for each dynamic body in scene order: place, turn x y z w, speed, spin (rad/s). */
export type Run = number[][];
export const dynamics = (s: Scene): Body[] => s.bodies.filter((b) => b.kind === 'dynamic');

/** The scene as flat text for the native drivers. */
export function plain(s: Scene): string {
  const index = new Map(s.bodies.map((b, i) => [b.name, i])), out = [`${s.ticks} ${s.every ?? 1} ${s.mu} ${s.bodies.length} ${s.hinges.length}`];
  for (const b of s.bodies) out.push([b.kind === 'dynamic' ? 1 : 0, b.shape === 'ball' ? 1 : 0, ...b.half, ...b.at, (b.turn ?? 0) * RAD, b.density ?? 1, b.e ?? 0, ...(b.vel ?? [0, 0, 0]), b.ccd ? 1 : 0].join(' '));
  for (const h of s.hinges) out.push([index.get(h.a), h.b ? index.get(h.b) : -1, ...h.at, (h.limit ?? 0) * RAD, (h.motor?.[0] ?? 0) * RAD, h.motor?.[1] ?? 0].join(' '));
  return out.join('\n') + '\n';
}
