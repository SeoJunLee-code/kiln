// The SCENES.md scenes as Kiln 2D scene texts (for bench/physbench/kiln.ts).
//
// Frame: Kiln's y grows DOWN and `pos` is a box's corner with the smallest x and y, so a Box2D
// shape centred at (x, y) with half-extents (hx, hy) becomes `pos x-hx -y-hy` + `box 2hx 2hy`.
// Gravity (0,-10) is `gravity=0,10`. Box2D's defaults (friction 0.6, density 1, restitution 0) are
// written out on every rigid body (Kiln's own default friction is 0.5). 60 Hz everywhere.
//
// What Kiln's scene language cannot say is listed per scene in `approx` (a port that runs but
// differs) or `missing` (not ported). Never an engine change.
import { readFileSync } from 'node:fs';

export interface Built { text: string; approx: string[]; notes: string[]; input?: string }
export interface Spec { steps: number; base?: number; physics: boolean; build: (base: number) => Built; missing?: string }

const n = (x: number): string => String(+x.toFixed(6));
/** A Box2D box (centre, half-extents) as Kiln `pos` + `box` lines. */
const at = (x: number, y: number, hx: number, hy: number): string => `  pos ${n(x - hx)} ${n(-y - hy)}\n  box ${n(2 * hx)} ${n(2 * hy)}`;

// Kiln's 2D plane keeps boxes as deep prisms (mass = w·h·depth 1·density, as Box2D's area·density),
// but a ball or capsule stays a 3D sphere / capsule (src/flat.ts `thick`). Density is scaled so the
// MASS matches Box2D's disc / stadium; the rotational inertia still differs (sphere 2/5·mr² vs disc 1/2·mr²).
const ballDensity = (rho: number, r: number): number => (rho * Math.PI * r * r) / ((4 / 3) * Math.PI * r ** 3);
const capsuleDensity = (rho: number, r: number, hh: number): number => (rho * (4 * r * hh + Math.PI * r * r)) / (Math.PI * r * r * 2 * hh + (4 / 3) * Math.PI * r ** 3);

const SLEEP_OFF = 'Box2D turns sleeping off for this scene (b2World_EnableSleeping false); Kiln has no setting for it (Rapier default canSleep=true). Measured as-is; in practice no body of a Kiln 2D scene ever slept in these runs (see AWAKE), so this matches.';
/** Measured 2026-12-17: a resting 55-box pyramid (|v| ~1e-5) never sleeps in 1200 ticks; src/flat.ts `fix` calls place() on ~49 of 55 bodies every tick, which keeps them awake. */
const AWAKE = 'Box2D sleep is on here; in Kiln no body ever slept in these runs (src/flat.ts `fix` re-places almost every 2D body every tick, which keeps it awake), so Kiln simulates every body every step.';
const SOLID_FRICTION = 'static ground is a Kiln `solid`, whose friction is fixed at 0.5 (src/rigid.ts:125); with Rapier\'s Average combine a box on the ground gets 0.55 (Box2D sqrt(0.6·0.6)=0.6). Body-body pairs: 0.6 as Box2D.';

function pyramid(baseCount: number): Built {
  const out = ['world hz=60 gravity=0,10 physics=rapier', `entity ground\n${at(0, -1, 100, 1)}\n  solid`];
  const h = 0.5, shift = h;
  let k = 0;
  for (let i = 0; i < baseCount; i++) {
    const y = (2 * i + 1) * shift;
    for (let j = i; j < baseCount; j++) {
      const x = (i + 1) * shift + 2 * (j - i) * shift - h * baseCount;
      out.push(`entity b${k++}\n${at(x, y, h, h)}\n  rigid box density=1 friction=0.6`);
    }
  }
  return { text: out.join('\n') + '\n', approx: [SLEEP_OFF, SOLID_FRICTION], notes: [`${k} boxes 1x1 + 1 static ground`] };
}

function manyPyramids(): Built {
  const base = 10, extent = 0.5, rows = 20, cols = 20;
  const dY = 2 * extent * (base + 1), width = 2 * extent * cols * (base + 1);
  const out = ['world hz=60 gravity=0,10 physics=rapier'];
  // Box2D: one static body, 20 two-sided segments (-110, 11i)-(110, 11i). Kiln: 20 solids 0.1 thick whose top face is the segment.
  for (let i = 0; i < rows; i++) out.push(`entity ground${i}\n  pos ${n(-width / 2)} ${n(-i * dY)}\n  box ${n(width)} 0.1\n  solid`);
  let k = 0;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const centerX = -0.5 * width + j * (2 * extent * base + 2 * extent) + 2 * extent, baseY = i * dY;
    for (let a = 0; a < base; a++) {
      const y = (2 * a + 1) * extent + baseY;
      for (let m = a; m < base; m++) {
        const x = (a + 1) * extent + 2 * (m - a) * extent + centerX - 0.5;
        out.push(`entity b${k++}\n${at(x, y, extent, extent)}\n  rigid box density=1 friction=0.6`);
      }
    }
  }
  return {
    text: out.join('\n') + '\n',
    approx: [SLEEP_OFF, SOLID_FRICTION, 'ground: 20 separate static solids 0.1 thick (top face on the segment) instead of one body with 20 segment shapes'],
    notes: [`${k} boxes + 20 static solids`],
  };
}

function smash(): Built {
  const out = ['world hz=60 gravity=0,0 physics=rapier', `entity ram\n${at(-20, 0, 4, 4)}\n  vel 40 0\n  rigid box density=8 friction=0.6`];
  const d = 0.4, cols = 120, rows = 80;
  let k = 0;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) out.push(`entity b${k++}\n${at(i * d + 30, (j - rows / 2) * d, d / 2, d / 2)}\n  rigid box density=1 friction=0.6`);
  return {
    text: out.join('\n') + '\n',
    approx: ['Box2D creates the 9600 target boxes asleep (isAwake=false); Kiln cannot create a body asleep, so they start awake', AWAKE],
    notes: [`1 ram + ${k} boxes 0.4`],
  };
}

function spinner(motorSign: number): Built {
  const out = ['world hz=60 gravity=0,10 physics=rapier'];
  // Closed chain loop of 360 points, radius 40 about (0, 32), as 360 thin static solids whose inner face lies on the chord.
  const P = 360, R = 40, cy = 32, t = 0.2;
  const pts: [number, number][] = [];
  let px = 40, py = 0;
  const c = Math.cos(-2 * Math.PI / P), s = Math.sin(-2 * Math.PI / P);
  for (let i = 0; i < P; i++) { pts.push([px, py + cy]); [px, py] = [c * px - s * py, s * px + c * py]; }
  for (let i = 0; i < P; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % P];
    const mx = (ax + bx) / 2, my = (ay + by) / 2, len = Math.hypot(bx - ax, by - ay);
    // Push the slab outwards by half its thickness so its inner face is the chord.
    const ox = mx, oy = my - cy, ol = Math.hypot(ox, oy), cxs = mx + (ox / ol) * t / 2, cys = my + (oy / ol) * t / 2;
    // Kiln rot: degrees, clockwise on screen (y down) = the Box2D angle with its sign flipped.
    const ang = -Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
    out.push(`entity wall${i}\n${at(cxs, cys, len / 2 + 0.01, t / 2)}\n  rot ${n(ang)}\n  solid`);
  }
  // Rounded box half (0.4, 20) radius 0.2: a plain box half (0.6, 20.2). Motor 5 rad/s = 286.4789 deg/s.
  out.push(`entity spinner\n${at(0, 12, 0.6, SPINNER_HALF)}\n  rigid box density=${n(MASS_SCALE)} friction=0\n  joint hinge world 0 0 axis=z motor=${n(motorSign * 5 * 180 / Math.PI)} power=32767.99`);
  const rho = 0.25 * MASS_SCALE;
  let x = -23, y = 2;
  for (let i = 0; i < 2 * 3038; i++) {
    const r = i % 3;
    if (r === 0) out.push(`entity b${i}\n${at(x, y, 0.25, 0.5)}\n  rot 90\n  rigid capsule density=${n(capsuleDensity(rho, 0.25, 0.25))} friction=0.1 bounce=0.1`);
    else if (r === 1) out.push(`entity b${i}\n${at(x, y, 0.35, 0.35)}\n  rigid ball density=${n(ballDensity(rho, 0.35))} friction=0.1 bounce=0.1`);
    else out.push(`entity b${i}\n${at(x, y, 0.35, 0.35)}\n  rigid box density=${rho} friction=0.1 bounce=0.1`);
    x += 0.5;
    if (x >= 23) { x = -23; y += 0.5; }
  }
  return {
    text: out.join('\n') + '\n',
    approx: [
      `motor torque: Box2D maxMotorTorque = FLT_MAX; Kiln joint power is fixed-point and must be < 32768 (Kiln에 없음: motor torque > 32767). Worked around in the scene language: every density x${MASS_SCALE} (motion under gravity and contacts does not depend on the mass scale), so power=32767.99 acts like ${Math.round(32767.99 / MASS_SCALE)} at Box2D masses. Unscaled, the bar turns at 0.56 rad/s after 2 s instead of 5 (measured).`,
      'chain loop (one static body, 360 one-sided segments, friction 0.1) -> 360 static solids 0.2 thick, rotated by `rot`, friction fixed 0.5 (Average with 0.1 = 0.3)',
      'spinner rounded box (half 0.4x20, radius 0.2) -> sharp box half (0.6, 19.9): at full length its tip reaches 0.2 past the one-sided chain, which Box2D\'s unlimited motor pushes through; against two-sided Kiln wall slabs it jams (measured: bar stalls), so it is shortened to clear the wall by 0.09 (at full length it stalled, measured)',
      'capsule = Kiln `rigid capsule` (stands along y) turned by rot 90; ball and capsule are 3D sphere/capsule in Kiln\'s 2D plane: density scaled to match Box2D mass, inertia differs',
      'spinner enableSleep=false: no per-body sleep setting in Kiln (the motor keeps it awake)', AWAKE,
    ],
    notes: ['1 spinner + 6076 debris (capsule/ball/box by i%3) + 360 static wall solids, 1 hinge joint with motor'],
  };
}

function tumbler(motorSign: number): Built {
  const out = ['world hz=60 gravity=0,10 physics=rapier'];
  // The drum: one body of four boxes in Box2D. Kiln has one shape per rigid entity and one joint per
  // entity, so: four boxes welded in a chain (left <- top <- right <- bottom), left hinged to the world.
  // Top and bottom are shortened to fit between the side walls with a 0.02 gap (no overlap: the
  // unjoined bottom/left pair would otherwise collide), their density scaled to keep the drum's mass.
  const rho = 50 * MASS_SCALE, g = 0.01, hx = 10 - 0.5 - g, dTop = n(rho * 10 / hx);
  out.push(`entity left\n${at(-10, 10, 0.5, 10)}\n  rigid box density=${rho} friction=0.6\n  joint hinge world 10 0 axis=z motor=${n(motorSign * 25)} power=32767.99`);
  out.push(`entity top\n${at(0, 20, hx, 0.5)}\n  rigid box density=${dTop} friction=0.6\n  joint fixed left`);
  out.push(`entity right\n${at(10, 10, 0.5, 10)}\n  rigid box density=${rho} friction=0.6\n  joint fixed top`);
  out.push(`entity bottom\n${at(0, 0, hx, 0.5)}\n  rigid box density=${dTop} friction=0.6\n  joint fixed right`);
  const grid = 45;
  let y = -0.2 * grid + 10, k = 0;
  for (let i = 0; i < grid; i++) {
    let x = -0.2 * grid;
    for (let j = 0; j < grid; j++) { out.push(`entity b${k++}\n${at(x, y, 0.125, 0.125)}\n  rigid box density=${n(MASS_SCALE)} friction=0.6`); x += 0.4; }
    y += 0.4;
  }
  return {
    text: out.join('\n') + '\n',
    approx: [
      'drum: Box2D one body with 4 box shapes; Kiln has one shape per rigid entity (Kiln에 없음: compound rigid body) -> 4 bodies, 3 fixed joints + 1 hinge (top/bottom shortened by the wall thickness + 0.02 gap, density scaled to keep mass 4000)',
      AWAKE,
      `motor torque: Box2D 1e8; Kiln joint power < 32768 (fixed-point; Kiln에 없음: motor torque > 32767). Every density x${MASS_SCALE} so power=32767.99 acts like ${Math.round(32767.99 / MASS_SCALE)} at Box2D masses (unscaled, the drum reached only 0.23 rad/s after 4 s instead of 0.436).`,
    ],
    notes: [`4 drum bodies + ${k} grains 0.25`],
  };
}

function jointGridTree(): Built {
  // NOT Box2D's joint_grid. Kiln allows one `joint` per entity, so each body gets one hinge: row 0
  // hangs sideways toward the 7 static anchors, every other body hangs from the one above it.
  const N = 100, r = 0.4, out = ['world hz=60 gravity=0,10 physics=rapier'];
  const name = (k: number, i: number): string => `c${k}_${i}`;
  let joints = 0;
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
    const fixed = i === 0 && k >= N / 2 - 3 && k <= N / 2 + 3;
    // Box2D position (k, -i): Kiln centre (k, i).
    if (fixed) { out.push(`entity ${name(k, i)}\n${at(k, -i, r, r)}\n  solid`); continue; }
    let j: string;
    if (i > 0) j = `joint hinge ${name(k, i - 1)} 0 -0.5 axis=z`;
    else if (k < N / 2 - 3) j = `joint hinge ${name(k + 1, 0)} 0.5 0 axis=z`;
    else j = `joint hinge ${name(k - 1, 0)} -0.5 0 axis=z`;
    joints++;
    out.push(`entity ${name(k, i)}\n${at(k, -i, r, r)}\n  rigid ball density=${n(ballDensity(1, r))} friction=0.6\n  ${j}`);
  }
  return {
    text: out.join('\n') + '\n',
    approx: [
      'VARIANT, not comparable to Box2D joint_grid: one hinge per body (a spanning tree, 9993 joints) instead of 19800 (Kiln allows one `joint` component per entity)',
      'circles collide with each other here (Box2D filters them: category 2 / mask ~2); Kiln has no collision filter',
      'static anchors are boxes 0.8 (a Kiln solid is a box to the backend)', SLEEP_OFF,
    ],
    notes: [`${N * N - 7} balls r 0.4 + 7 static, ${joints} hinge joints`],
  };
}

function game(): Built {
  const dir = new URL('../../examples/', import.meta.url);
  return {
    text: readFileSync(new URL('gauntlet.kiln', dir), 'utf8'), input: readFileSync(new URL('gauntlet.input', dir), 'utf8'),
    approx: [], notes: ['examples/gauntlet.kiln with examples/gauntlet.input (same input for every env): a tile map, a ctrl hero, three pacing guards with triggers, an exit trigger; Kiln fixed-point kernel only, no physics backend. The hero reaches the exit at about tick 240; later ticks run with no keys held.'],
  };
}

const MISSING_JOINT_GRID = 'Kiln에 없음: (1) one `joint` component per entity (src/scene.ts:335 duplicate component), Box2D joint_grid needs two revolute joints per body (19800 joints on 10000 bodies); (2) no collision filter (category/mask) to stop grid circles colliding. A one-joint-per-body variant runs as joint_grid_tree (not comparable).';
const MISSING_RAIN = 'Kiln에 없음: ragdoll revolute joints with a spring (5 Hz, damping 0.5) and joint friction (0.05): Kiln hinge has only limits and a velocity motor; spawning/destroying 25 ragdolls every 8 steps also needs a script. SCENES.md lists rain as native Box2D only.';

// Motor direction: Kiln's frame is Box2D's mirrored in y, so a counter-clockwise Box2D motor is a
// negative turn about +z in Rapier's frame; the sign that does this is checked by kiln.ts --scene spinner (see report).
export const MOTOR_SIGN = -1;
/** Density factor for the motor scenes (spinner, tumbler): Kiln's motor power tops out below 32768. */
export const MASS_SCALE = 0.01;
// Box2D's bar (half 0.4x20 + radius 0.2 at (0,12)) reaches 40.2 from the loop's centre: 0.2 past its one-sided chain,
// which Box2D lets an unlimited motor push through. Kiln's walls are two-sided slabs: the bar is shortened to clear them.
export const SPINNER_HALF = 19.9;

// ---- 3D scenes (docs/EXP-TICK3D-2026-12-19.ko.md): the four of bench/physbench/scenes3d.ts as Kiln 3D scene texts --------
/** bench/physics.ts scene(n): a walled floor, n crates and balls in four layers, four movers pacing under them (same LCG). */
function dummy3(count: number): Built {
  let seed = 4242;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const side = Math.ceil(Math.sqrt(count / 4)), width = side * 1.25 + 2;
  const out = ['world hz=60 gravity=0,30 physics=rapier',
    `entity floor\n  pos 0 0 0\n  box ${width} 1 ${width}\n  solid`,
    `entity west\n  pos -1 -8 0\n  box 1 8 ${width}\n  solid`, `entity east\n  pos ${width} -8 0\n  box 1 8 ${width}\n  solid`,
    `entity north\n  pos 0 -8 -1\n  box ${width} 8 1\n  solid`, `entity south\n  pos 0 -8 ${width}\n  box ${width} 8 1\n  solid`];
  for (let i = 0; i < 4; i++) {
    const z = ((i + 0.5) * width) / 4;
    out.push(`entity mover${i}\n  pos ${1 + i} -1 ${z.toFixed(2)}\n  box 0.8 1 0.8\n  vel\n  body\n  pace x 0.5 ${(width - 1.5).toFixed(2)} 3`);
  }
  for (let i = 0; i < count; i++) {
    const layer = Math.floor(i / (side * side)), cell = i % (side * side);
    const x = 1 + (cell % side) * 1.25 + rnd(20) / 100, z = 1 + Math.floor(cell / side) * 1.25 + rnd(20) / 100;
    out.push(`entity r${i}\n  pos ${x.toFixed(2)} ${(-2.5 - layer * 1.25).toFixed(2)} ${z.toFixed(2)}\n  box 0.8 0.8 0.8\n  rigid ${i % 3 === 0 ? 'ball' : 'box'}`);
  }
  return { text: out.join('\n') + '\n', approx: [], notes: [`bench/physics.ts scene(${count}): ${count} rigid + 5 solids + 4 movers`] };
}
/** A Box3D box (centre x, y, z, half h, Box3D's y up) as Kiln 3D `pos` + `box` lines (y down, pos = min corner). */
const at3 = (x: number, y: number, z: number, hx: number, hy: number, hz: number): string =>
  `  pos ${n(x - hx)} ${n(-y - hy)} ${n(z - hz)}\n  box ${n(2 * hx)} ${n(2 * hy)} ${n(2 * hz)}`;
const f32 = Math.fround;
/** Box3D shared/benchmarks.c CreateLargePyramid (scenes3d.ts largePyramid), base 100. */
function pyramid3(base: number): Built {
  const out = ['world hz=60 gravity=0,10 physics=rapier', `entity ground\n${at3(0, -1, 0, 400, 1, 400)}\n  solid`];
  const h = 0.5;
  let k = 0;
  for (let i = 0; i < base; i++) {
    const y = f32(f32(2 * i + 1) * h);
    for (let j = i; j < base; j++) {
      const x = f32(f32(f32(f32(i + 1) * h) + f32(f32(2 * (j - i)) * h)) - f32(h * base));
      out.push(`entity b${k++}\n${at3(x, y, 0, h, h, h)}\n  rigid box density=100 friction=0.6`);
    }
  }
  return { text: out.join('\n') + '\n', approx: [SLEEP_OFF, SOLID_FRICTION], notes: [`${k} boxes + 1 solid ground`] };
}
/** Box3D CreateManyPyramids (scenes3d.ts manyPyramids): 14 x 14 pyramids of base 10. */
function manyPyramids3(): Built {
  const baseCount = 10, extent = 0.5, rows = 14, cols = 14;
  const groundExtent = f32(f32(extent * cols) * f32(baseCount + 1));
  const out = ['world hz=60 gravity=0,10 physics=rapier', `entity ground\n${at3(0, -1, 0, groundExtent, 1, groundExtent)}\n  solid`];
  const baseWidth = f32(f32(2 * extent) * baseCount);
  let baseZ = f32(-groundExtent + f32(2 * extent)), k = 0;
  const deltaZ = f32(f32(2 * f32(groundExtent - f32(2 * extent))) / f32(rows - 1));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const centerX = f32(f32(-groundExtent + f32(c * f32(baseWidth + f32(2 * extent)))) + f32(2 * extent));
      for (let i = 0; i < baseCount; i++) {
        const y = f32(f32(2 * i + 1) * extent);
        for (let j = i; j < baseCount; j++) {
          const x = f32(f32(f32(f32(f32(i + 1) * extent) + f32(f32(2 * (j - i)) * extent)) + centerX) - 0.5);
          out.push(`entity b${k++}\n${at3(x, y, baseZ, extent, extent, extent)}\n  rigid box density=100 friction=0.6`);
        }
      }
    }
    baseZ = f32(baseZ + deltaZ);
  }
  return { text: out.join('\n') + '\n', approx: [SLEEP_OFF, SOLID_FRICTION], notes: [`${k} boxes + 1 solid ground`] };
}

/** TTVG S2's racing level (proof/ttvg/s2-min): a real 3D game with one rigid car, driven by its recorded input. */
function s2race(): Built {
  const dir = new URL('../../proof/ttvg/s2-min/game/', import.meta.url);
  return {
    text: readFileSync(new URL('race.kiln', dir), 'utf8'), input: readFileSync(new URL('race.input', dir), 'utf8'),
    approx: [], notes: ['proof/ttvg/s2-min/game/race.kiln with race.input: a car (rigid, drive) on a track of solids, the camera following it'],
  };
}

export const SCENES: Record<string, Spec> = {
  s2race: { steps: 600, physics: true, build: s2race },
  dummy1000: { steps: 300, physics: true, build: () => dummy3(1000) },
  dummy2000: { steps: 300, physics: true, build: () => dummy3(2000) },
  large_pyramid3: { steps: 200, physics: true, build: () => pyramid3(100) },
  many_pyramids3: { steps: 100, physics: true, build: manyPyramids3 },
  large_pyramid: { steps: 500, base: 100, physics: true, build: (b) => pyramid(b) },
  small: { steps: 500, base: 10, physics: true, build: () => pyramid(10) },
  many_pyramids: { steps: 200, physics: true, build: manyPyramids },
  smash: { steps: 300, physics: true, build: smash },
  spinner: { steps: 500, physics: true, build: () => spinner(MOTOR_SIGN) },
  tumbler: { steps: 750, physics: true, build: () => tumbler(MOTOR_SIGN) },
  joint_grid_tree: { steps: 500, physics: true, build: jointGridTree },
  joint_grid: { steps: 500, physics: true, build: () => { throw new Error('missing'); }, missing: MISSING_JOINT_GRID },
  rain: { steps: 1000, physics: true, build: () => { throw new Error('missing'); }, missing: MISSING_RAIN },
  game: { steps: 500, physics: false, build: game },
};
