// Property tests, second round (2026-12-08): faults from the inventory of 2026-12-05 that
// tests/props.test.ts left out (docs/PROPS-2026-12-05.ko.md, "남은 성질"), each from the one scene
// that showed it to a rule over many seeded ones. PROPS_N=10 runs ten times as many seeds.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { loadBackend } from '../src/physics.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { parseInput, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { Rng } from './propgen.ts';

const SCALE = Number(process.env.PROPS_N ?? 1);
const num = (v: unknown): number => ((v as number) ?? 0) / ONE;
const ent = (name: string, lines: string[]): string => [`entity ${name}`, ...lines.map((l) => `  ${l}`), ''].join('\n');
const skip = existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? false : 'the rapier backend is not installed (npm ci --prefix backends/rapier)';
before(async () => { if (!skip) await loadBackend('rapier'); });

function forSeeds(n: number, prop: (seed: number) => string | null): void {
  const failed: string[] = [];
  for (let seed = 1; seed <= n * SCALE && failed.length < 3; seed++) { const out = prop(seed); if (out) failed.push(`seed ${seed}: ${out}`); }
  if (failed.length) assert.fail(failed.join('\n\n'));
}
/** Run a scene with an input script; `each` sees the world after every tick and may name a failure. */
function run(scene: string, input: string, ticks: number, each: (w: World) => string | null): string | null {
  const w = parseScene(scene).world, s = input ? parseInput(input) : undefined;
  for (let t = 0; t < ticks; t++) { step(w, s); const e = each(w); if (e) return `${e}\n${scene}--- input\n${input}`; }
  return null;
}
/** How far two boxes overlap along each axis (fixed point, 0 when apart or touching); the least of them. */
function overlap(w: World, a: number, b: number, axes: ('x' | 'y' | 'z')[]): number {
  const p = w.get(a, 'pos')!, q = w.get(b, 'pos')!, x = w.get(a, 'box')!, y = w.get(b, 'box')!, size = { x: 'w', y: 'h', z: 'd' } as const;
  let least = Infinity;
  for (const k of axes) {
    const d = Math.min((p[k] as number) + (x[size[k]] as number), (q[k] as number) + (y[size[k]] as number)) - Math.max(p[k] as number, q[k] as number);
    if (d <= 0) return 0;
    least = Math.min(least, d);
  }
  return least;
}

/**
 * B7 (audit 2026-12-01 #3, fixed 2312b31): a hero that pressed forward and jumped at a rigid crate
 * standing against a wall threw it at about 19 units a second, because the kinematic body was moved
 * along a straight line that cut the crate's corner. Over crate sizes, weights, how far the hero
 * starts, its speed and jump, and when it jumps: the crate is never thrown faster than the hero walks
 * (it may be pushed along, never launched).
 */
test('property (B7): a hero that walks and jumps at a rigid crate against a wall never launches it', { skip }, () => {
  forSeeds(40, (seed) => {
    const r = new Rng(seed), s = r.step(0.6, 1.4, 0.2), den = r.pick([0.3, 0.6, 1, 2]), sp = r.pick([3, 5, 7]), jump = r.pick([8, 11, 14]);
    const x = r.step(-0.4, 0.4, 0.1), start = r.step(-2, 0, 0.5), crateZ = -8 + r.step(0, 1, 0.25);
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n'
      + ent('hero', [`pos 0 -1.6 ${start}`, 'box 0.8 1.6 0.8', 'vel', 'body', `ctrl ${sp} ${jump} xz`])
      + ent('floor', ['pos -3 0 -8', 'box 6 1 10', 'solid']) + ent('wall', ['pos -3 -3 -9', 'box 6 4 1', 'solid'])
      + ent('crate', [`pos ${x} ${-s} ${crateZ}`, `box ${s} ${s} ${s}`, `rigid density=${den}`]);
    // Walk it to the wall, let go, then forward and jump in the same tick (as the audit did), or a few ticks apart.
    const go = r.int(100, 160), back = go + r.int(10, 30), j = back + r.pick([0, 0, 2, 6]);
    const input = `0 up down\n${go} up up\n${back} up down\n${j} a down\n${j + 5} a up\n`;
    const crate = (w: World): number => w.ids.get('crate')!;
    return run(scene, input, j + 60, (w) => {
      const v = w.get(crate(w), 'vel');
      if (!v) return null;
      const speed = Math.hypot(num(v.x), num(v.y), num(v.z));
      return speed > sp + 1 ? `tick ${w.tick}: the crate goes ${speed.toFixed(2)} units/s (the hero walks at ${sp})` : null;
    });
  });
});

/**
 * U10, U13 (ab22b16, 56117ee; 2026-12-02/03): a moving wall that met a standing body first lifted it
 * on top, then went through it; one that pushed it against a wall went on through both, and a lift
 * went on into the roof with its rider. Over sizes, speeds, gaps and step rates, sideways and up: no
 * one ends a tick inside the mover or the still wall, and the mover does not go into the still wall.
 */
test('property (U10, U13): a moving solid that pins a body against a wall stops, it never goes through either', () => {
  forSeeds(150, (seed) => {
    const r = new Rng(seed), hz = r.pick([60, 30, 50, 144]), up = r.chance(0.5), sp = r.pick([1, 2, 4, 8, 15]);
    const bw = r.step(0.5, 1.5, 0.25), bh = r.step(0.5, 1.5, 0.25), gap = r.step(0, 3, 0.25), mw = r.step(0.5, 2, 0.5);
    const pace = r.chance(0.5);
    // Along x: the mover comes from the left; the body stands on a floor; the wall stands to the right.
    // Along y (up): the lift rises from below with the body on it, under a roof.
    const scene = up
      ? `world hz=${hz} gravity=0,30\n`
        + ent('lift', ['pos 0 10', `box 4 ${mw}`, 'solid', ...(pace ? ['vel', `pace y 0 10 ${sp}`] : [`vel 0 -${sp}`])])
        + ent('hero', [`pos 1 ${10 - bh}`, `box ${bw} ${bh}`, 'vel', 'body'])
        + ent('roof', [`pos -2 ${10 - bh - gap - 1}`, 'box 8 1', 'solid'])
      : `world hz=${hz} gravity=0,30\n`
        + ent('floor', ['pos -10 10', 'box 30 1', 'solid'])
        + ent('mover', [`pos 0 ${10 - 2}`, `box ${mw} 2`, 'solid', ...(pace ? ['vel', `pace x 0 12 ${sp}`] : [`vel ${sp} 0`])])
        + ent('hero', [`pos ${mw + 0.5} ${10 - bh}`, `box ${bw} ${bh}`, 'vel', 'body'])
        + ent('wall', [`pos ${mw + 0.5 + bw + gap} 4`, 'box 1 6', 'solid']);
    const [m, wall] = up ? ['lift', 'roof'] : ['mover', 'wall'];
    return run(scene, '', hz * 4, (w) => {
      const id = (n: string): number => w.ids.get(n)!;
      for (const [a, b] of [['hero', m], ['hero', wall], [m, wall]]) {
        const d = overlap(w, id(a), id(b), ['x', 'y']);
        if (d > 0) return `tick ${w.tick}: ${a} inside ${b} by ${num(d)}`;
      }
      return null;
    });
  });
});

/** Whether the point (px, py) lies inside the outline of `id` (its box, its polygon, or the circle in its box) by more than `by`, in units. */
function inside(w: World, id: number, px: number, py: number, by: number): boolean {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, x = num(p.x), y = num(p.y), bw = num(b.w), bh = num(b.h);
  if (w.get(id, 'round')) {
    const r = Math.min(bw, bh) / 2;
    return Math.hypot(px - x - bw / 2, py - y - bh / 2) < r - by;
  }
  const poly = w.get(id, 'poly');
  if (!poly) return px > x + by && px < x + bw - by && py > y + by && py < y + bh - by;
  const pts = String(poly.pts).split(',').map(Number), n = pts.length / 2, lx = px - x, ly = py - y;
  let odd = false, near = Infinity;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [ax, ay, bx, by2] = [pts[2 * i], pts[2 * i + 1], pts[2 * j], pts[2 * j + 1]];
    if ((ay > ly) !== (by2 > ly) && lx < ((bx - ax) * (ly - ay)) / (by2 - ay) + ax) odd = !odd;
    // How far the point is from this edge.
    const ex = bx - ax, ey = by2 - ay, t = Math.max(0, Math.min(1, ((lx - ax) * ex + (ly - ay) * ey) / (ex * ex + ey * ey)));
    near = Math.min(near, Math.hypot(lx - ax - t * ex, ly - ay - t * ey));
  }
  return odd && near > by;
}

/**
 * U12 (9040ffc, 2026-12-03): only a plain box that moved pushed what stood beside it; a wedge or a
 * ball that came at a body on the floor went through it. Over outlines (box, wedges with the slope
 * or the upright side toward the body, ball), sizes, speeds, how far the body stands and step rates:
 * the body never ends a tick inside the mover's outline, and never ends up behind it.
 */
test('property (U12): a moving wedge or ball pushes a body on the floor, it never goes through it', () => {
  forSeeds(150, (seed) => {
    const r = new Rng(seed), hz = r.pick([60, 30, 50, 144]), sp = r.pick([1, 2, 4, 8, 15]), pace = r.chance(0.5);
    const shape = r.pick(['box', 'toe', 'upright', 'ball']), bw = r.step(0.5, 1.5, 0.25), bh = r.step(0.5, 1.5, 0.25);
    const mw = r.step(1, 3, 0.5), mh = shape === 'ball' ? mw : r.step(1, 3, 0.5), d = r.step(0, 2, 0.25);
    // Points in the mover's box: `toe`, the slope faces the body and meets the floor at its right
    // corner; `upright`, the slope rises toward the body and ends in a side upright on its right.
    const outline = { box: [], ball: ['round'], toe: [`poly 0,0,${mw},${mh},0,${mh}`], upright: [`poly 0,${mh},${mw},0,${mw},${mh}`] }[shape]!;
    const scene = `world hz=${hz} gravity=0,30\n`
      + ent('floor', ['pos -10 10', 'box 100 1', 'solid'])
      + ent('mover', [`pos 0 ${10 - mh}`, `box ${mw} ${mh}`, 'solid', ...outline, ...(pace ? ['vel', `pace x 0 12 ${sp}`] : [`vel ${sp} 0`])])
      + ent('hero', [`pos ${mw + d} ${10 - bh}`, `box ${bw} ${bh}`, 'vel', 'body']);
    return run(scene, '', hz * 4, (w) => {
      const m = w.ids.get('mover')!, h = w.ids.get('hero')!, p = w.get(h, 'pos')!, x = num(p.x), y = num(p.y);
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
        const px = x + (bw * i) / 4, py = y + (bh * j) / 4;
        if (inside(w, m, px, py, 0.01)) return `tick ${w.tick}: the hero's point ${px.toFixed(3)},${py.toFixed(3)} is inside the ${shape} at ${num(w.get(m, 'pos')!.x).toFixed(3)}`;
      }
      const mx = num(w.get(m, 'pos')!.x);
      return x + bw / 2 < mx + mw / 2 ? `tick ${w.tick}: the hero (x ${x.toFixed(3)}) is behind the ${shape} (x ${mx.toFixed(3)})` : null;
    });
  });
});

type Pt = [number, number];
/** The corners (units, going round) of a box at x, y, w by h turned by `deg` about its middle, as round.ts `turnedBox` turns it. */
function turnedCorners(x: number, y: number, w: number, h: number, deg: number): Pt[] {
  const s = Math.sin((deg * Math.PI) / 180), c = Math.cos((deg * Math.PI) / 180), cx = x + w / 2, cy = y + h / 2;
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([i, j]) => [cx + (i * w / 2) * c - (j * h / 2) * s, cy + (i * w / 2) * s + (j * h / 2) * c]);
}
function toSegment([px, py]: Pt, [ax, ay]: Pt, [bx, by]: Pt): number {
  const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(px - ax - t * ex, py - ay - t * ey);
}
/** How deep two convex polygons overlap (their least overlap along the sides' normals; 0 or less: apart). */
function depth(a: Pt[], b: Pt[]): number {
  let least = Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length], len = Math.hypot(x1 - x0, y1 - y0), nx = (y0 - y1) / len, ny = (x1 - x0) / len;
    const span = (p: Pt[]): [number, number] => { const d = p.map(([x, y]) => x * nx + y * ny); return [Math.min(...d), Math.max(...d)]; };
    const [a0, a1] = span(a), [b0, b1] = span(b);
    least = Math.min(least, Math.min(a1, b1) - Math.max(a0, b0));
  }
  return least;
}
/** The gap between two convex polygons that do not overlap. */
function gap(a: Pt[], b: Pt[]): number {
  let least = Infinity;
  for (const [p, q] of [[a, b], [b, a]]) for (const pt of p) for (let i = 0; i < q.length; i++) least = Math.min(least, toSegment(pt, q[i], q[(i + 1) % q.length]));
  return least;
}

/**
 * U14 (bc2cf5c, be9efcf; 2026-12-03/04): a mover that stands turned met a ball, a polygon or another
 * turned solid as the box that holds it, and so stopped up to 0.77 before it. Over its size and turn,
 * its speed and what is in its way (a ball, a wedge, a turned solid) and where across its way that
 * stands: the mover never ends a tick inside it, and where it stops it stops touching it (within 0.002).
 */
test('property (U14): a mover that stands turned stops touching a ball, a wedge or a turned solid, not before', () => {
  forSeeds(200, (seed) => {
    const r = new Rng(seed), mw = r.step(0.5, 2, 0.25), mh = r.step(0.5, 2, 0.25), deg = r.pick([15, 30, 45, 60, 75, 110, 135, -20, -45, 37.5]);
    const sp = r.pick([1, 2, 3, 5]), kind = r.pick(['ball', 'wedge', 'block']), size = r.step(1, 3, 0.5), dy = r.step(-1.5, 1.5, 0.25), bdeg = r.pick([20, 45, -30, 60]);
    // The mover's middle at y 5; what is in its way at x 6, its middle `dy` off that.
    const tx = 6, ty = 5 + dy - size / 2;
    const wedge: Pt[] = [[size, 0], [size, size], [0, size]];
    const target = kind === 'ball' ? ent('it', [`pos ${tx} ${ty}`, `box ${size} ${size}`, 'solid', 'round'])
      : kind === 'wedge' ? ent('it', [`pos ${tx} ${ty}`, `box ${size} ${size}`, 'solid', `poly ${wedge.flat().join(',')}`])
      : ent('it', [`pos ${tx} ${ty}`, `box ${size} ${size}`, 'solid', `rot ${bdeg}`, 'poly turned']);
    const scene = 'world hz=60\n' + ent('mover', [`pos 0 ${5 - mh / 2}`, `box ${mw} ${mh}`, `vel ${sp} 0`, `rot ${deg}`, 'poly turned']) + target;
    const ticks = 600, full = (sp * ticks) / 60;
    let last = 0;
    // How deep the mover is in it (above 0) or how far from it (below 0).
    const into = (w: World): number => {
      const p = w.get(w.ids.get('mover')!, 'pos')!, m = turnedCorners(num(p.x), num(p.y), mw, mh, deg);
      if (kind === 'ball') {
        // The ball's middle against the turned box: inside it (on the inner side of every side), or how far from it.
        const cx = tx + size / 2, cy = ty + size / 2, side = m.map((a, i) => { const b = m[(i + 1) % 4]; return (b[0] - a[0]) * (cy - a[1]) - (b[1] - a[1]) * (cx - a[0]); });
        const d = side.every((x) => x >= 0) || side.every((x) => x <= 0) ? -Infinity : Math.min(...m.map((a, i) => toSegment([cx, cy], a, m[(i + 1) % 4])));
        return size / 2 - d;
      }
      const b = kind === 'wedge' ? wedge.map(([x, y]) => [tx + x, ty + y] as Pt) : turnedCorners(tx, ty, size, size, bdeg);
      const d = depth(m, b);
      return d > 0 ? d : -gap(m, b);
    };
    return run(scene, '', ticks, (w) => {
      const d = into(w);
      last = d;
      if (d > 0.002) return `tick ${w.tick}: the mover is ${d.toFixed(4)} inside the ${kind}`;
      if (w.tick < ticks) return null;
      const moved = num(w.get(w.ids.get('mover')!, 'pos')!.x);
      return moved < full - 0.01 && last < -0.002 ? `the mover stopped at x ${moved.toFixed(4)}, ${(-last).toFixed(4)} before the ${kind}` : null;
    });
  });
});

/**
 * U6 (cd52cfe, 2026-12-02): a body standing on a slope that moved sideways was pushed off it, and
 * `body.ride` was empty while it stood on a slope. Over the slope's way and steepness (up to 1 in
 * 2), its size, its run and speed, the body's size and where on the deck it is put down, and step rates:
 * once down, the body stays on the deck where it landed, its foot on the slope, riding the ramp.
 */
test('property (U6): a body on a slope that paces sideways rides it where it stood', () => {
  forSeeds(150, (seed) => {
    const r = new Rng(seed), hz = r.pick([60, 30, 50, 144]), rw = r.step(3, 6, 1), rh = r.step(0.5, rw / 2, 0.5), rising = r.chance(0.5);
    const sp = r.pick([1, 2, 4, 6]), len = r.step(2, 6, 1), bw = r.step(0.5, 1, 0.25), bh = r.step(0.5, 1.5, 0.25), at = r.step(0.5, rw - bw - 0.5, 0.25);
    // `rising`: the deck climbs to the right (its top at the right end); otherwise to the left.
    const pts = rising ? `0,${rh},${rw},0,${rw},${rh}` : `0,0,${rw},${rh},0,${rh}`;
    const scene = `world hz=${hz} gravity=0,30\n`
      + ent('floor', ['pos -10 10', 'box 40 1', 'solid'])
      + ent('ramp', [`pos 2 ${10 - rh}`, `box ${rw} ${rh}`, `poly ${pts}`, 'solid', 'vel', `pace x 2 ${2 + len} ${sp}`])
      // Put down just over the deck where its foot will be (dropped from higher, the ramp could go from under it first).
      + ent('hero', [`pos ${2 + at} ${10 - (rising ? at + bw : rw - at) * (rh / rw) - bh - 0.01}`, `box ${bw} ${bh}`, 'vel', 'body']);
    let landed = -1, place = 0;
    return run(scene, '', hz * 6, (w) => {
      const h = w.ids.get('hero')!, p = w.get(h, 'pos')!, b = w.get(h, 'body')!, rx = num(w.get(w.ids.get('ramp')!, 'pos')!.x), x = num(p.x), y = num(p.y);
      if (landed < 0) {
        if (!b.grounded) return w.tick > hz ? 'it never came down' : null;
        landed = w.tick; place = x - rx;
      }
      if (!b.grounded) return `tick ${w.tick}: it left the deck`;
      if (b.ride !== 'ramp') return `tick ${w.tick}: it rides '${b.ride}'`;
      if (Math.abs(x - rx - place) > 0.002) return `tick ${w.tick}: its place on the deck went from ${place.toFixed(4)} to ${(x - rx).toFixed(4)}`;
      // The deck's top under the body's foot: its right corner on a deck that climbs right, its left on one that climbs left.
      const foot = rising ? Math.min(x + bw - rx, rw) : Math.max(x - rx, 0), deck = 10 - (rising ? foot : rw - foot) * (rh / rw);
      return Math.abs(y + bh - deck) > 0.002 ? `tick ${w.tick}: its foot at ${(y + bh).toFixed(4)}, the deck at ${deck.toFixed(4)}` : null;
    });
  });
});
