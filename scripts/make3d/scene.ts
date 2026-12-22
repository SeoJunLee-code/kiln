// The scene that uses the object (bench/compare3d/CONTRACT.ko.md, "scene.kiln"): a person walks right
// into it, goes round it and on to a flag, and the moving parts begin as the person comes near. The
// parts are over before the flag can be reached by any way: from the line that starts them to the flag
// is further than the person walks in that time, even straight through the object.
// Lengths here are worked out in floats and written as short decimals; the scene itself runs on
// fixed-point alone.
import { glb } from './glb.ts';
import type { Mover, Plan } from './layout.ts';
import { box, round } from './shapes.ts';
import type { Mesh, V3 } from './shapes.ts';

/** How long the parts move, in ticks (60 a second), and how far a spin goes, in degrees. */
export const TICKS = 120, SPIN = 400;
/** The last tick the contract lets the expect name. */
const LATEST = 1800;

/** Half the side of a hinge's box, too small to be seen: it only has a middle to turn about. */
const PIN = 0.0005;

/** A length as the scene writes it: no exponent, no more digits than fixed-point keeps apart. */
const n = (v: number): string => { const t = v.toFixed(5).replace(/\.?0+$/, ''); return t === '-0' ? '0' : t; };
const up = (v: number, to: number): number => Math.ceil(v / to - 1e-9) * to;

/** The box that holds a mover all the way from its first place to its last. */
export function sweep(m: Mover): { lo: V3; hi: V3 } {
  const lo = [...m.lo] as V3, hi = [...m.hi] as V3, a = 'xyz'.indexOf(m.axis);
  if (m.kind === 'slide') {
    if (m.sign > 0) hi[a] += m.amount; else lo[a] -= m.amount;
    return { lo, hi };
  }
  const u = (a + 1) % 3, v = (a + 2) % 3, all = m.kind === 'spin' ? 360 : m.amount, steps = Math.ceil(all / 5);
  for (let i = 1; i <= steps; i++) {
    const t = (m.sign * all * i * Math.PI) / (180 * steps), c = Math.cos(t), s = Math.sin(t);
    for (const x of [m.lo[u], m.hi[u]]) for (const y of [m.lo[v], m.hi[v]]) {
      const p = x - m.pivot[u], q = y - m.pivot[v], pu = m.pivot[u] + p * c - q * s, pv = m.pivot[v] + p * s + q * c;
      lo[u] = Math.min(lo[u], pu); hi[u] = Math.max(hi[u], pu); lo[v] = Math.min(lo[v], pv); hi[v] = Math.max(hi[v], pv);
    }
  }
  return { lo, hi };
}

const SCRIPT = `// The parts of the object move once the player is past the line, slowly at first
// and at the end; the view stays between the player and the object, and the player faces where it walks.
export default (k: any) => {
  k.component('stage', 'line: x the player passes to start the parts. ticks: how long they move. t: how long they have. mid: x of the object', [
    { name: 'line', type: 'fx', def: 0 }, { name: 'ticks', type: 'int', def: 1 }, { name: 't', type: 'int', def: 0 }, { name: 'mid', type: 'fx', def: 0 }]);
  k.component('moves', 'how far this goes in all: turn degrees about its rot, x y z units', ['turn', 'x', 'y', 'z'].map((name) => ({ name, type: 'fx', def: 0 })));
  k.system((w: any) => {
    const id = w.ids.get('player'), p = w.get(id, 'pos'), b = w.get(id, 'box'), v = w.get(id, 'vel'), r = w.get(id, 'rot');
    const s = w.get(w.ids.get('view'), 'stage');
    if (v.x || v.z) r.angle = (v.x > 0 ? 90 : v.x < 0 ? 270 : v.z > 0 ? 0 : 180) * k.ONE;
    w.get(w.ids.get('view'), 'pos').x = Math.floor((2 * p.x + b.w + 2 * s.mid) / 4);
    if (s.t >= s.ticks || (!s.t && p.x + b.w < s.line)) return;
    // Whole numbers below 2^53 all the way: the share of all that is done after t of n ticks.
    const n = s.ticks, done = (all: number, t: number) => Math.trunc((all * (t * t * (3 * n - 2 * t))) / (n * n * n));
    s.t += 1;
    for (const h of w.query('moves')) {
      const m = w.get(h, 'moves'), at = w.get(h, 'pos'), rot = w.get(h, 'rot');
      if (m.turn) rot.angle = done(m.turn, s.t);
      for (const a of ['x', 'y', 'z']) if (m[a]) at[a] += done(m[a], s.t) - done(m[a], s.t - 1);
    }
  });
};
`;

type Part = { color: string; mesh: Mesh };
/** Someone `h` tall in a box `w` wide and deep, looking to +z. */
function person(w: number, h: number): Uint8Array {
  const b = (color: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Part => ({ color, mesh: box([x0 * w, y0 * h, z0 * w], [x1 * w, y1 * h, z1 * w], 0.02 * w) });
  return glb([
    b('#2b3a67', -0.27, -0.03, 0, 0.42, -0.18, 0.18), b('#2b3a67', 0.03, 0.27, 0, 0.42, -0.18, 0.18),
    b('#e4572e', -0.3, 0.3, 0.42, 0.76, -0.24, 0.24), b('#e4572e', -0.5, -0.3, 0.46, 0.75, -0.13, 0.13), b('#e4572e', 0.3, 0.5, 0.46, 0.75, -0.13, 0.13),
    b('#f2c79b', -0.25, 0.25, 0.76, 0.95, -0.25, 0.25), b('#3b2a20', -0.27, 0.27, 0.93, 1, -0.28, 0.27), b('#3b2a20', -0.27, 0.27, 0.8, 0.93, -0.3, -0.25),
    b('#f7f3e8', -0.24, 0.24, 0.46, 0.72, -0.5, -0.24), b('#3b2a20', -0.22, 0.22, 0.925, 0.955, 0.2, 0.5),
  ]);
}
function flag(w: number, h: number): Uint8Array {
  return glb([
    { color: '#f4e3b2', mesh: round([-w / 2, 0, -w / 2], [w / 2, 0.06 * h, w / 2], 1, 0.02 * w) },
    { color: '#fafafa', mesh: round([-0.05 * w, 0.06 * h, -0.05 * w], [0.05 * w, h, 0.05 * w], 1, 0.01 * w, 1, 12) },
    { color: '#f5a300', mesh: box([0.05 * w, 0.66 * h, -0.03 * w], [0.5 * w, 0.97 * h, 0.03 * w], 0.01 * w) },
  ]);
}
function tree(w: number, h: number): Uint8Array {
  return glb([
    { color: '#7a5230', mesh: round([-0.1 * w, 0, -0.1 * w], [0.1 * w, 0.32 * h, 0.1 * w], 1, 0.01 * w, 1, 12) },
    { color: '#3f8f52', mesh: round([-w / 2, 0.3 * h, -w / 2], [w / 2, 0.72 * h, w / 2], 1, 0.02 * w, 0.55, 12) },
    { color: '#57a868', mesh: round([-0.36 * w, 0.71 * h, -0.36 * w], [0.36 * w, h, 0.36 * w], 1, 0.02 * w, 0.3, 12) },
  ]);
}

/** Every file of the scene but object.glb, by its name in the folder. */
export function sceneOf(plan: Plan): Map<string, Uint8Array | string> {
  const files = new Map<string, Uint8Array | string>(), { lo, hi, movers } = plan;
  const W = hi[0] - lo[0], H = hi[1] - lo[1], D = hi[2] - lo[2], all = movers.map(sweep);
  const far = (a: number): [number, number] => [Math.min(lo[a], ...all.map((s) => s.lo[a])), Math.max(hi[a], ...all.map((s) => s.hi[a]))];
  const [x0, x1] = far(0), [, y1] = far(1), [z0, z1] = far(2);

  // The person: as tall as people are, less beside something small, so that both are seen.
  const ph = Math.round(Math.min(1.6, Math.max(0.4, 0.8 * Math.max(W, H, D))) * 100) / 100, pw = Math.round(40 * ph) / 100;
  // The course, from left to right: the start, the line, the object, the flag. A long way is walked faster,
  // so that every course is over well before the last tick there is.
  let v = Math.round(20 * ph) / 10, line = 0, start = 0, goal = 0, Z = 0, way = 0;
  for (let i = 0; i < 40; i++) {
    const need = (v * (TICKS + 15)) / 60, near = Math.max(0.6 * ph, 0.35 * need);
    line = Math.min(lo[0] - near, x0 - 0.2 * ph);
    start = line - 0.8 * ph - pw;
    goal = Math.max(hi[0] + ph, x1 + 0.4 * ph, line + need);
    Z = Math.max(-z0, z1) + 1.5 * pw + 0.5 * v;
    way = goal - start + D + pw;
    if ((way / v) * 60 <= 720) break;
    v = up((way / 12) * 1.01, 0.1);
  }
  const by = Math.min(LATEST, up((way / v) * 90 + 300, 100));

  const out: string[] = ['# Walk right, round the object, to the flag.', 'world hz=60', 'use ./stage.ts', ''];
  const entity = (name: string, ...lines: string[]): void => void out.push(`entity ${name}`, ...lines.map((l) => `  ${l}`), '');
  /** The pos and box lines of a box in the object's axes (y up): the scene's y goes down. */
  const at = (a: ArrayLike<number>, b: ArrayLike<number>): string[] => [`pos ${n(a[0])} ${n(-b[1])} ${n(a[2])}`, `box ${n(b[0] - a[0])} ${n(b[1] - a[1])} ${n(b[2] - a[2])}`];

  files.set('player.glb', person(pw, ph));
  entity('player', ...at([start, 0, -pw / 2], [start + pw, ph, pw / 2]), 'vel', `ctrl ${n(v)} plane=xz`, 'rot 90 axis=y', 'sprite mesh=player.glb');
  const gw = Math.round(80 * ph) / 100, gh = Math.round(130 * ph) / 100, end = goal + gw + pw;
  files.set('goal.glb', flag(gw, gh));
  entity('goal', ...at([goal, 0, -gw / 2], [goal + gw, gh, gw / 2]), 'trigger player win', 'sprite mesh=goal.glb');

  const write = (name: string, pieces: Plan['pieces'], ...more: string[]): void => {
    const a = [0, 1, 2].map((k) => Math.min(...pieces.map((p) => p.lo[k]))), b = [0, 1, 2].map((k) => Math.max(...pieces.map((p) => p.hi[k])));
    files.set(`${name}.glb`, glb(pieces));
    entity(name, ...at(a, b), ...more, `sprite mesh=${name}.glb`);
  };
  const still = plan.pieces.filter((p) => p.mover === undefined);
  if (still.length) write('object_fixed', still);
  movers.forEach((m, i) => {
    const mine = plan.pieces.filter((p) => p.mover === i), k = 'xyz'.indexOf(m.axis);
    const mid = [0, 1, 2].map((a) => (Math.min(...mine.map((p) => p.lo[a])) + Math.max(...mine.map((p) => p.hi[a]))) / 2);
    const c = m.kind === 'slide' ? mid : m.pivot;
    // The scene is the object's mirror image in y: a turn about y keeps its way, one about x or z goes the other way
    // round, and up is down.
    const amount = (m.kind === 'spin' ? SPIN : m.amount) * m.sign * (m.kind === 'slide' ? (k === 1 ? -1 : 1) : k === 1 ? 1 : -1);
    write(`object_moving_${i + 1}`, mine, `parent hinge_${i + 1} ${n(mid[0] - c[0])} ${n(c[1] - mid[1])} ${n(mid[2] - c[2])}`);
    entity(`hinge_${i + 1}`, ...at(c.map((x) => x - PIN), c.map((x) => x + PIN)), ...(m.kind === 'slide' ? [] : [`rot 0 axis=${m.axis}`]), `moves ${m.kind === 'slide' ? m.axis : 'turn'}=${n(amount)}`);
  });
  // What stops the person: the whole object as one box. (The trigger is why the 3D view does not draw it.)
  entity('object_block', ...at(lo, hi), 'solid', 'trigger player bump');

  // The ground and a kerb round it.
  const L = start - 1.5 * pw, e = 0.12 * ph, kerb = (name: string, a: V3, b: V3): void => entity(name, ...at(a, b), 'solid', 'sprite color=#e9dcc0');
  kerb('kerb_left', [L - e, 0, -Z - e], [L, e, Z + e]);
  kerb('kerb_right', [end, 0, -Z - e], [end + e, e, Z + e]);
  kerb('kerb_back', [L, 0, -Z - e], [end, e, -Z]);
  kerb('kerb_front', [L, 0, Z], [end, e, Z + e]);
  const tw = Math.round(90 * ph) / 100, th = Math.round(200 * ph) / 100;
  entity('ground', ...at([L - 2 * tw, -0.2 * ph, -Z - 4 * tw], [end + 2 * tw, 0, Z + tw]), 'sprite color=#8dbb74');
  files.set('tree.glb', tree(tw, th));
  [0.1, 0.37, 0.68, 0.93].forEach((f, i) => { const x = L + f * (end - L), z = -Z - e - tw * (1 + 0.5 * (i % 2)); entity(`tree_${i + 1}`, ...at([x - tw / 2, 0, z - tw / 2], [x + tw / 2, th, z + tw / 2]), 'sprite mesh=tree.glb'); });

  // The view: between the person and the object, far enough off to hold both.
  const mid = (lo[0] + hi[0]) / 2, wide = Math.max(mid - start, goal + gw - mid) / 2 + Math.max(W / 2, pw), tall = Math.max(y1, gh), off = Math.max(tall * 1.3, wide * 1.65, ph * 2), z = Math.max(z1, 0) + off;
  entity('view', `pos ${n((start + pw / 2 + mid) / 2)} ${n(-0.42 * tall)} 0`, `eye 0 ${n(-0.42 * off)} ${n(z)}`, `stage line=${n(line)} ticks=${TICKS} mid=${n(mid)}`);
  entity('air', `sky #a9d8f0 light=1 fog=${Math.ceil(Math.max(60, 8 * z))}`);

  out.push(`expect reach player goal by ${by}`, '');
  files.set('scene.kiln', out.join('\n'));
  files.set('stage.ts', SCRIPT);
  return files;
}
