// Property tests, second round (2026-12-08): faults from the inventory of 2026-12-05 that
// tests/props.test.ts left out (docs/PROPS-2026-12-05.ko.md, "남은 성질"), each from the one scene
// that showed it to a rule over many seeded ones. PROPS_N=10 runs ten times as many seeds.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ONE } from '../src/fx.ts';
import { freeLink, loadBackend } from '../src/physics.ts';
import '../src/nav.ts';
import '../src/round.ts';
import { parseScene, serialize } from '../src/scene.ts';
import { applySets, parseSets } from '../src/set.ts';
import { hash, parseInput, probe, step } from '../src/sim.ts';
import type { World } from '../src/world.ts';
import { Rng, gen, inputText, text as genText, world as genWorld } from './propgen.ts';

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
    const go = 100 + r.int(61), back = go + 10 + r.int(21), j = back + r.pick([0, 0, 2, 6]);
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

/**
 * U1 (9d78d66, 2026-11-26): a trigger that removes what it touches does so in the step of the
 * contact, and `reach`·`never` measured boxes after it, so `reach hero guard` failed at a gap of 0
 * and `never hero #guard` passed for a hero a guard had just removed. Over sizes, places, speeds,
 * step rates and which side the trigger takes away: `reach` passes at the same tick as with a trigger
 * that removes nothing, and `never` fails exactly when `reach` passes, by name or by tag.
 */
test('property (U1): reach and never see a contact whether or not the trigger removed a side', async () => {
  const { command } = await import('../src/commands.ts');
  const failed: string[] = [];
  for (let seed = 1; seed <= 60 * SCALE && failed.length < 3; seed++) {
    const r = new Rng(seed), hz = r.pick([30, 60, 144]), by = 20 + r.int(100);
    const hw = r.step(0.25, 2, 0.25), hh = r.step(0.25, 2, 0.25), gx = r.step(-6, 6, 0.25), gy = r.step(-6, 6, 0.25), gw = r.step(0.25, 2, 0.25), gh = r.step(0.25, 2, 0.25);
    // Aimed at the guard (give or take), to arrive about some tick near `by`: some reach it in time, some late, some pass by.
    const k = Math.max(1, r.int(by + 40)) / hz, aim = (d: number): number => Math.round((d + r.step(-1.5, 1.5, 0.25)) / k * 8) / 8;
    const hero = ['pos 0 0', `vel ${aim(gx + gw / 2 - hw / 2)} ${aim(gy + gh / 2 - hh / 2)}`, `box ${hw} ${hh}`];
    const target = r.pick(['hero', '#runner']);
    const scene = (action: string): string => `world hz=${hz}\n` + ent('hero', [...hero, 'tag runner'])
      + ent('guard', [`pos ${gx} ${gy}`, `box ${gw} ${gh}`, 'tag guard', `trigger ${target} caught ${action}`])
      + `expect reach hero guard by ${by}\nexpect reach #guard #runner by ${by}\nexpect never hero #guard\nexpect never #runner guard\n`;
    // Verdict, line and tick. Not the near: note (src/nearmiss.ts): how deep a touch went cannot be measured once a side is gone.
    const verdicts = (text: string): string[] => text.split('\n').filter((l) => /(reach|never) /.test(l)).map((l) => l.replace(/; near: .*$/, ''));
    const base = verdicts((await command('test', { scene: scene('none') })).text);
    if (base.length !== 4) { failed.push(`seed ${seed}: four verdicts expected\n${base.join('\n')}`); continue; }
    const reached = base[0]!.startsWith('pass');
    for (const action of ['despawn:hero', 'despawn-other', 'despawn-self', 'despawn:#runner', 'despawn-self+despawn-other']) {
      const got = verdicts((await command('test', { scene: scene(action) })).text);
      if (got.join('\n') !== base.join('\n')) { failed.push(`seed ${seed}, ${action}: (reached with none: ${reached})\n${got.join('\n')}\n--- with none\n${base.join('\n')}\n${scene(action)}`); break; }
    }
  }
  if (failed.length) assert.fail(failed.join('\n\n'));
});

const FLOOR = ent('floor', ['pos -20 0 -10', 'box 40 1 20', 'solid']);
/** How far into each other two entities' boxes are along x, from `a`'s right side to `b`'s left (negative: inside). */
const gapX = (w: World, a: string, b: string): number => {
  const p = w.get(w.ids.get(a)!, 'pos')!, s = w.get(w.ids.get(a)!, 'box')!, q = w.get(w.ids.get(b)!, 'pos')!;
  return num(q.x) - (num(p.x) + num(s.w));
};

/**
 * U2, U3 (01d87ab, 2026-11-2x): a mover went through rigid bodies and pushed them with unlimited
 * force, and a ball rolled into a wall sank into it (the walker followed and wedged it). Over the
 * walker's speed, the body's shape, size, weight and place, and where the wall is: the walker never
 * ends a tick inside the body, the body never inside the wall, and the body is never sent faster
 * than the walker walks (it may be pushed along, never thrown).
 */
test('property (U2, U3): a walker that pushes a rigid body to a wall never goes into it, nor it into the wall', { skip }, () => {
  forSeeds(30, (seed) => {
    const r = new Rng(seed), sp = r.pick([2, 4, 6, 8]), s = r.step(0.5, 1.4, 0.1), ball = r.chance(0.5), den = r.pick([0.2, 1, 4, 64, 256]);
    const bx = r.step(1.5, 4, 0.25), wall = bx + s + r.step(0.5, 4, 0.25), z = Math.round((0.4 - s / 2 + r.step(-0.3, 0.3, 0.1)) * 100) / 100;
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n' + FLOOR
      + ent('wall', [`pos ${wall} -3 -3`, 'box 1 3 6', 'solid'])
      + ent('walker', ['pos 0 -1 0', 'box 0.8 1 0.8', 'vel', 'body', `ctrl ${sp} 9 xz`])
      + ent('crate', [`pos ${bx} ${-s} ${z}`, `box ${s} ${s} ${s}`, `rigid ${ball ? 'ball ' : ''}density=${den}`]);
    const w = parseScene(scene).world, hold = new Map([[0, [['right', true]] as [string, boolean][]]]);
    let out: string | null = null;
    for (let t = 0; t < 240 && !out; t++) {
      step(w, hold);
      const v = w.get(w.ids.get('crate')!, 'vel')!, speed = Math.hypot(num(v.x), num(v.y), num(v.z));
      if (gapX(w, 'walker', 'crate') < -0.01) out = `tick ${w.tick}: the walker is ${-gapX(w, 'walker', 'crate')} inside the body`;
      else if (gapX(w, 'crate', 'wall') < -0.02) out = `tick ${w.tick}: the body is ${-gapX(w, 'crate', 'wall')} inside the wall`;
      else if (speed > sp + 1) out = `tick ${w.tick}: the body goes ${speed.toFixed(2)} units/s (the walker walks at ${sp})`;
    }
    freeLink(w);
    return out && `${out}\n${scene}`;
  });
});

/**
 * U4 (653801a): a rigid body that ran into the character stopped dead, and the character stood.
 * Over the ball's speed, weight and start, the hero's size, and a wall behind the hero or not: once
 * the ball has met the hero, the hero has given way (unless the wall holds it), never toward the ball
 * and never into the wall, and the ball never ends a tick inside the hero.
 */
test('property (U4): a rigid ball that runs into the character moves it, by weight, never through a wall', { skip }, () => {
  forSeeds(30, (seed) => {
    const r = new Rng(seed), speed = r.pick([3, 4, 6, 8]), den = r.pick([1, 2, 5, 10]), start = -r.step(2, 5, 0.5), hw = r.step(0.6, 1.2, 0.2);
    const walled = r.chance(0.4), wallX = hw + (walled ? 0 : r.step(0.5, 3, 0.5));
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n' + FLOOR
      + ent('hero', ['pos 0 -2 0', `box ${hw} 2 1`, 'vel 0 0 0', 'body'])
      + ent('wall', [`pos ${wallX} -3 -2`, 'box 1 3 4', 'solid'])
      + ent('ball', [`pos ${start} -1 0`, 'box 1 1 1', `vel ${speed} 0 0`, `rigid ball ${den}`]);
    const w = parseScene(scene).world;
    let out: string | null = null, met = false;
    for (let t = 0; t < 240 && !out; t++) {
      step(w);
      const hx = num(w.get(w.ids.get('hero')!, 'pos')!.x), g = gapX(w, 'ball', 'hero');
      met ||= g < 0.01;
      if (g < -0.02) out = `tick ${w.tick}: the ball is ${-g} inside the hero`;
      else if (hx < 0) out = `tick ${w.tick}: the hero went toward the ball, to x=${hx}`;
      else if (gapX(w, 'hero', 'wall') < 0) out = `tick ${w.tick}: the hero is ${-gapX(w, 'hero', 'wall')} inside the wall`;
    }
    const hx = num(w.get(w.ids.get('hero')!, 'pos')!.x);
    if (!out && met && !walled && hx <= 0) out = `the ball met the hero and the hero did not give way`;
    if (!out && walled && hx !== 0) out = `the hero with its back to the wall moved to x=${hx}`;
    freeLink(w);
    return out && `${out}\n${scene}`;
  });
});

/**
 * U5 (1f486cc): what a script wrote to a rigid body's pos or vel was overwritten from the backend on
 * the next tick. Over the tick, the place and the speed written: the body is where it was put (less
 * a tick of fall) and, once it has come to rest, goes at the speed it was given (less a tick of friction) after that
 * tick; a script that writes back what it read changes nothing, to the hash.
 */
test('property (U5): a script that writes a rigid body\'s place or speed moves it there, one that writes back changes nothing', { skip }, () => {
  forSeeds(30, (seed) => {
    const r = new Rng(seed), ball = r.chance(0.5), at = 5 + r.int(60), px = r.step(-8, 8, 0.25), py = -r.step(2, 8, 0.5), vx = r.step(-6, 6, 0.5), vz = r.step(-6, 6, 0.5);
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n' + FLOOR
      + ent('crate', [`pos ${r.step(-4, 4, 0.5)} -1 0`, 'box 1 1 1', `rigid ${ball ? 'ball' : ''}`])
      + ent('other', [`pos ${r.step(-4, 4, 0.5)} -6 3`, 'box 1 1 1', 'rigid']);
    const put = (x: World): void => {
      const id = x.ids.get('crate')!;
      if (x.tick === at) Object.assign(x.get(id, 'pos')!, { x: Math.round(px * ONE), y: Math.round(py * ONE) });
      if (x.tick === at + 120) Object.assign(x.get(id, 'vel')!, { x: Math.round(vx * ONE), z: Math.round(vz * ONE) });
    };
    const w = parseScene(scene).world;
    w.pre.push(put);
    let out: string | null = null;
    for (let t = 0; t <= at + 121 && !out; t++) {
      step(w);
      const p = w.get(w.ids.get('crate')!, 'pos')!, v = w.get(w.ids.get('crate')!, 'vel')!;
      if (w.tick === at + 1 && (Math.abs(num(p.x) - px) > 0.001 || Math.abs(num(p.y) - py) > 0.02)) out = `put at ${px}, ${py} on tick ${at}, found at ${num(p.x)}, ${num(p.y)}`;
      if (w.tick === at + 121 && (Math.abs(num(v.x) - vx) > 0.6 || Math.abs(num(v.z) - vz) > 0.6)) out = `given speed ${vx}, ${vz} on tick ${at + 120}, found ${num(v.x)}, ${num(v.z)}`;
    }
    freeLink(w);
    if (out) return `${out}\n${scene}`;
    // Writing back what is there, each tick, every rigid body, changes nothing.
    const plain = parseScene(scene).world, echo = parseScene(scene).world;
    echo.pre.push((x) => { for (const id of x.query('rigid')) for (const c of ['pos', 'vel', 'quat']) if (x.has(id, c)) Object.assign(x.get(id, c)!, { ...x.get(id, c)! }); });
    for (let t = 0; t < 90; t++) { step(plain); step(echo); }
    const same = hash(plain) === hash(echo);
    freeLink(plain); freeLink(echo);
    return same ? null : `writing back what was read changed the run\n${scene}`;
  });
});

/**
 * U8, U9 (9170cb8, audit 2026-12-01 #5, #6): a walker that navigated under gravity planned over a gap
 * with no floor and walked off, and one under a shelf "reached" the hero standing on it overhead.
 * Over floors cut by gaps (with a bridge round the far end or not), a shelf the hero may stand on,
 * sizes, speeds and reach: the walker never falls off the floor, and it never says it has reached
 * the hero while their boxes are further apart than its reach (above or below counting).
 */
test('property (U8, U9): a walker that navigates under gravity does not walk off the floor or reach through a shelf', () => {
  forSeeds(40, (seed) => {
    const r = new Rng(seed), near = r.step(3, 6, 1), gap = r.step(1, 3, 0.5), far = r.step(3, 6, 1), deep = r.step(6, 12, 1);
    const bridge = r.chance(0.6), shelf = r.chance(0.5), high = r.step(1.5, 4, 0.5), sp = r.pick([2, 3, 4]), reach = r.pick([0.5, 1, 1.5]);
    const hx = near + gap + r.step(0.5, far - 1.5, 0.5), hz = r.step(0.5, deep - 1.5, 0.5);
    const scene = 'world hz=60 gravity=0,30\n'
      + ent('near', ['pos 0 0 0', `box ${near} 1 ${deep}`, 'solid']) + ent('far', [`pos ${near + gap} 0 0`, `box ${far} 1 ${deep}`, 'solid'])
      + (bridge ? ent('bridge', [`pos ${near} 0 ${deep}`, `box ${gap} 1 2`, 'solid']) + ent('ell', [`pos 0 0 ${deep}`, `box ${near + gap + far} 1 2`, 'solid']) : '')
      + (shelf ? ent('shelf', [`pos ${hx - 1} ${-high} ${hz - 1}`, 'box 2.8 0.5 2.8', 'solid']) : '')
      + ent('hero', [`pos ${hx} ${shelf ? -high - 1 : -1} ${hz}`, 'box 0.8 1 0.8', 'vel', 'body'])
      + ent('wolf', [`pos ${r.step(0.5, near - 1.5, 0.5)} -0.8 ${r.step(0.5, deep - 1.5, 0.5)}`, 'box 0.8 0.8 0.8', 'vel', 'body', `nav hero ${sp} ${reach} plane=xz event=bitten`]);
    const id = (w: World, n: string): number => w.ids.get(n)!;
    let seen = 0;
    return run(scene, '', 900, (w) => {
      const p = w.get(id(w, 'wolf'), 'pos')!, q = w.get(id(w, 'hero'), 'pos')!;
      if (num(p.y) > -0.79) return `tick ${w.tick}: the wolf fell to y=${num(p.y)}`;
      for (; seen < w.events.length; seen++) {
        if (w.events[seen]!.name !== 'bitten') continue;
        // The middles across the floor; above or below, the gap between the boxes.
        const du = num(q.x) - num(p.x), dz = num(q.z) - num(p.z), dy = Math.max(0, num(p.y) - (num(q.y) + 1), num(q.y) - (num(p.y) + 0.8));
        if (Math.hypot(du, dy, dz) > reach + 0.01) return `tick ${w.tick}: bitten from ${Math.hypot(du, dy, dz).toFixed(3)} away (reach ${reach})`;
      }
      return null;
    });
  });
});

/**
 * U7 (9170cb8, audit 2026-12-01 #4): a walker stopped short by something that can move (a heavy
 * rigid crate) stood against it for ever. Over the crate's size and place on the straight way, and
 * the walker's speed: the walker gets round it and reaches the hero in good time.
 */
test('property (U7): a walker stopped by a heavy crate goes round it and reaches its target', { skip }, () => {
  forSeeds(40, (seed) => {
    const r = new Rng(seed), s = r.step(1, 2.5, 0.5), cx = r.step(3, 5, 0.5), cz = 4 - r.step(0.5, s - 0.5, 0.25), sp = r.pick([2, 3, 4]);
    const scene = 'world hz=60 gravity=0,30 physics=rapier\n' + ent('floor', ['pos 0 0 0', 'box 12 1 9', 'solid'])
      + ent('crate', [`pos ${cx} ${-s} ${cz}`, `box ${s} ${s} ${s}`, 'rigid density=256'])
      + ent('hero', ['pos 10 -1 3.6', 'box 0.8 1 0.8', 'vel', 'body'])
      + ent('wolf', ['pos 1 -0.8 3.6', 'box 0.8 0.8 0.8', 'vel', 'body', `nav hero ${sp} 1 plane=xz event=bitten`]);
    const w = parseScene(scene).world, by = Math.ceil((12 / sp + 6) * 60);
    let bit = false;
    for (let t = 0; t < by && !bit; t++) { step(w); bit = w.events.some((e) => e.name === 'bitten'); }
    freeLink(w);
    return bit ? null : `the wolf did not reach the hero by tick ${by}\n${scene}`;
  });
});

/**
 * U15 (3401279, weak): `set` changed a component in place without raising world.version, so the
 * solid and trigger indexes, which look again only at what a step can move, could keep a wall or a
 * coin where it was. Over random rooms and a few `set` lines that move or resize anything, with the
 * cache check on: no cache is found stale, and the world plays on exactly as one read afresh from its
 * text right after each set (which has no caches to keep).
 */
test('property (U15): what set changes is seen at once, as by a world read afresh from its text', () => {
  forSeeds(60, (seed) => {
    const g = gen(seed, { trigger: true, push: true }), r = new Rng(seed * 7 + 1), s = g.input.length ? parseInput(inputText(g)) : undefined;
    const names = g.ents.map((e) => e.name).filter((n) => !['floor', 'left', 'right', 'top'].includes(n) || r.chance(0.2));
    if (!names.length) return null;
    // Three set lines at ticks of the run: a new place, or a new size.
    const sets = [0, 1, 2].map(() => {
      const t = r.int(g.ticks), who = r.pick(names);
      return { t, line: r.chance(0.7) ? `${t} ${who} pos ${r.step(0, 20, 0.5)} ${r.step(0, 14, 0.5)}` : `${t} ${who} box ${r.step(0.5, 4, 0.5)} ${r.step(0.5, 3, 0.5)}` };
    }).sort((a, b) => a.t - b.t);
    /** Play to the end with the sets; `afresh`: read the world back from its text after each. */
    const play = (afresh: boolean): string => {
      let w = genWorld(g);
      for (let t = 0; t < g.ticks; t++) {
        for (const x of sets) if (x.t === t && !applySets(w, parseSets(x.line).sets).length && afresh) w = parseScene(serialize(w)).world;
        step(w, s);
      }
      return serialize(w);
    };
    let kept: string;
    probe.check = true;
    try { kept = play(false); } catch (e) { return `${(e as Error).message}\n${sets.map((x) => x.line).join('\n')}\n${genText(g)}`; } finally { probe.check = false; }
    return kept === play(true) ? null : `the world that kept its caches parts from one read afresh after each set\n${sets.map((x) => x.line).join('\n')}\n${genText(g)}--- input\n${inputText(g)}`;
  });
});

type V3 = [number, number, number];
/** A convex solid for the separating-axis test: its corners, the normals of its faces, and the ways its edges go. */
interface Hull { pts: V3[]; normals: V3[]; edges: V3[] }
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** `v` turned by the unit quaternion q = (x, y, z, w). */
function turn3([x, y, z, w]: number[], v: V3): V3 {
  const t = cross([x, y, z], v).map((c) => 2 * c) as V3, u = cross([x, y, z], t);
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]];
}
/** A box with its corner at `at`, of `size`, turned by `q` about its middle. */
function box3(at: V3, size: V3, q: number[]): Hull {
  const mid = at.map((a, i) => a + size[i] / 2) as V3, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => turn3(q, a as V3));
  const pts: V3[] = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) {
    pts.push([0, 1, 2].map((c) => mid[c] + (i * size[0] / 2) * axes[0][c] + (j * size[1] / 2) * axes[1][c] + (k * size[2] / 2) * axes[2][c]) as V3);
  }
  return { pts, normals: axes, edges: axes };
}
/** A polygon in x, y (counter-clockwise or not) standing from z0 to z1. */
function prism(poly: Pt[], z0: number, z1: number): Hull {
  const pts: V3[] = poly.flatMap(([x, y]) => [[x, y, z0], [x, y, z1]] as V3[]), edges: V3[] = [[0, 0, 1]], normals: V3[] = [[0, 0, 1]];
  poly.forEach(([x0, y0], i) => { const [x1, y1] = poly[(i + 1) % poly.length]; edges.push([x1 - x0, y1 - y0, 0]); normals.push([y1 - y0, x0 - x1, 0]); });
  return { pts, normals, edges };
}
/** How deep two convex solids overlap (their least overlap along every separating axis; 0 or less: apart). */
function depth3(a: Hull, b: Hull): number {
  let least = Infinity;
  const along = (n: V3): void => {
    const len = Math.hypot(...n);
    if (len < 1e-9) return;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of a.pts) { const d = dot(p, n) / len; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const p of b.pts) { const d = dot(p, n) / len; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    least = Math.min(least, Math.min(a1, b1) - Math.max(a0, b0));
  };
  for (const n of [...a.normals, ...b.normals]) along(n);
  for (const e of a.edges) for (const f of b.edges) along(cross(e, f));
  return least;
}
/** A circle about (cx, cy) of radius r as a polygon of n sides inside it (out = false) or around it. */
const circle = (cx: number, cy: number, r: number, n: number, out: boolean): Pt[] =>
  Array.from({ length: n }, (_, i) => { const a = (2 * Math.PI * i) / n, k = out ? r / Math.cos(Math.PI / n) : r; return [cx + k * Math.cos(a), cy + k * Math.sin(a)] as Pt; });

/**
 * U14 in 3D (be9efcf, 2026-12-04): a mover turned by `quat` met balls, polygons and turned solids as
 * the box that holds it. Over its size and its turn about any axis, its speed along x or y, and what
 * is in its way (a ball standing along z, a wedge, a block turned by a quat) and where that stands
 * across its way, in z too: the mover never ends a tick inside it, and where it stops short of its
 * whole run it stops touching it (moved on 0.004, it would be in it).
 */
test('property (U14, 3D): a mover turned by a quat stops touching a ball, a wedge or a turned block, not before', () => {
  forSeeds(60, (seed) => {
    const r = new Rng(seed), size: V3 = [r.step(0.5, 1.5, 0.25), r.step(0.5, 1.5, 0.25), r.step(0.5, 1.5, 0.25)];
    const unit = (v: number[]): number[] => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
    const quat = (): number[] => {
      const ax = unit([r.int(5) - 2, r.int(5) - 2, r.int(5) - 2 || 1]), a = (r.pick([20, 35, 45, 60, 80, 120, 150]) * Math.PI) / 180;
      return [...ax.map((x) => +(x * Math.sin(a / 2)).toFixed(7)), +Math.cos(a / 2).toFixed(7)];
    };
    const q = quat(), bq = quat(), alongY = r.chance(0.3), sp = r.pick([1, 2, 3, 5]), kind = r.pick(['ball', 'wedge', 'block']);
    const s = r.step(1, 2.5, 0.5), sd = r.step(1, 3, 0.5), off = r.step(-1, 1, 0.25), offZ = r.step(-1.5, 1.5, 0.25);
    // The mover's middle at (2, 2, 2); what is in its way 4 further on, `off` across its way, `offZ` along z.
    const mid: V3 = [2, 2, 2], go = alongY ? 1 : 0, across = 1 - go;
    const t: V3 = [0, 0, 0];
    t[go] = mid[go] + 4 - s / 2; t[across] = mid[across] + off - s / 2; t[2] = mid[2] + offZ - sd / 2;
    const wedge: Pt[] = [[s, 0], [s, s], [0, s]];
    const fx = (x: number): string => x.toFixed(4).replace(/\.?0+$/, '');
    const target = ent('it', [`pos ${t.map(fx).join(' ')}`, `box ${s} ${s} ${sd}`, 'solid',
      ...(kind === 'ball' ? ['round'] : kind === 'wedge' ? [`poly ${wedge.flat().join(',')}`] : [`quat ${bq.join(' ')}`, 'poly turned'])]);
    const at: V3 = [mid[0] - size[0] / 2, mid[1] - size[1] / 2, mid[2] - size[2] / 2];
    const scene = 'world hz=60\n' + ent('mover', [`pos ${at.map(fx).join(' ')}`, `box ${size.join(' ')}`, `vel ${go === 0 ? sp : 0} ${go === 1 ? sp : 0} 0`, `quat ${q.join(' ')}`, 'poly turned']) + target;
    const ticks = Math.ceil((7 / sp) * 60), full = (sp * ticks) / 60;
    const them = (out: boolean): Hull => kind === 'ball' ? prism(circle(t[0] + s / 2, t[1] + s / 2, s / 2, 64, out), t[2], t[2] + sd)
      : kind === 'wedge' ? prism(wedge.map(([x, y]) => [t[0] + x, t[1] + y] as Pt), t[2], t[2] + sd) : box3(t, [s, s, sd], bq);
    const inner = them(false), outer = them(true);
    const nq = unit(q);
    return run(scene, '', ticks, (w) => {
      const p = w.get(w.ids.get('mover')!, 'pos')!, here: V3 = [num(p.x), num(p.y), num(p.z)], d = depth3(box3(here, size, nq), inner);
      if (d > 0.002) return `tick ${w.tick}: the mover is ${d.toFixed(4)} inside the ${kind}`;
      if (w.tick < ticks) return null;
      const moved = here[go] - at[go];
      if (moved >= full - 0.01) return null;
      const on: V3 = [...here]; on[go] += 0.004;
      return depth3(box3(on, size, nq), outer) > 0 ? null : `the mover stopped ${moved.toFixed(4)} along, short of the ${kind} (0.004 further it would not touch it)`;
    });
  });
});
