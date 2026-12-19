// The four scenes of the 3D backend experiment (docs/EXP-PHYS3D-2026-12-19.ko.md §1), as one plain body list that
// every backend builds as is: Rapier 3D (rapier3d.ts), Box3D and Jolt (phys3d/*.c*, through the same C ABI).
//
//  dummy1000, dummy2000  bench/physics.ts's rigid scene at n = 1,000 and 2,000: a walled floor, n crates and balls
//                        in four layers, four kinematic movers pacing along x under them. Kiln units (y down,
//                        gravity 0,30,0, `pos` is the min corner and `box` the full size: centers are pos + half).
//  large_pyramid         Box3D shared/benchmarks.c CreateLargePyramid: base 100, 5,050 boxes, sleep off, 200 steps.
//  many_pyramids         Box3D CreateManyPyramids: 14 x 14 pyramids of base 10, 10,780 boxes, sleep off, 100 steps.
//
// Body positions use float32 arithmetic in the C order of benchmarks.c for the pyramids, and the same
// two-decimal rounding as physics.ts's scene text for the dummies, so every backend gets identical inputs.

export interface Body3 { kind: 0 | 1 | 2; shape: 0 | 1; half: [number, number, number]; at: [number, number, number]; density: number; friction: number }
export interface Mover { index: number; lo: number; hi: number; speed: number }
export interface Scene3 { id: string; gravity: [number, number, number]; sleep: boolean; steps: number; bodies: Body3[]; movers: Mover[] }

export const DT = 1 / 60;
const f = Math.fround;

/** bench/physics.ts scene(n), same LCG and layout. */
function dummy(n: number): Scene3 {
  const MOVERS = 4;
  let seed = 4242;
  const rnd = (m: number): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % m;
  const side = Math.ceil(Math.sqrt(n / 4)), width = side * 1.25 + 2;
  const r2 = (x: number) => Number(x.toFixed(2));
  const bodies: Body3[] = [];
  const movers: Mover[] = [];
  // A Kiln entity: pos (min corner) and box (full size) -> center and half extents.
  const put = (kind: 0 | 1 | 2, shape: 0 | 1, pos: number[], box: number[], friction = 0.5) => {
    const half: [number, number, number] = [box[0] / 2, box[1] / 2, box[2] / 2];
    bodies.push({ kind, shape, half, at: [pos[0] + half[0], pos[1] + half[1], pos[2] + half[2]], density: 1, friction });
    return bodies.length - 1;
  };
  put(0, 0, [0, 0, 0], [width, 1, width]);
  put(0, 0, [-1, -8, 0], [1, 8, width]); put(0, 0, [width, -8, 0], [1, 8, width]);
  put(0, 0, [0, -8, -1], [width, 8, 1]); put(0, 0, [0, -8, width], [width, 8, 1]);
  for (let i = 0; i < MOVERS; i++) {
    const z = r2(((i + 0.5) * width) / MOVERS);
    const index = put(1, 0, [1 + i, -1, z], [0.8, 1, 0.8]);
    // `pace x 0.5 HI 3`: the min corner goes between 0.5 and HI at 3 units a second; here the center does.
    movers.push({ index, lo: 0.5 + 0.4, hi: r2(width - 1.5) + 0.4, speed: 3 });
  }
  for (let i = 0; i < n; i++) {
    const layer = Math.floor(i / (side * side)), cell = i % (side * side);
    const x = 1 + (cell % side) * 1.25 + rnd(20) / 100, z = 1 + Math.floor(cell / side) * 1.25 + rnd(20) / 100;
    // A ball's radius is half the box's width, as Kiln's Rapier backend makes it (ColliderDesc.ball(hx)).
    put(2, i % 3 === 0 ? 1 : 0, [r2(x), r2(-2.5 - layer * 1.25), r2(z)], [0.8, 0.8, 0.8]);
  }
  return { id: `dummy${n}`, gravity: [0, 30, 0], sleep: true, steps: 300, bodies, movers };
}

/** Box3D CreateLargePyramid (shared/benchmarks.c), base 100. */
function largePyramid(base = 100): Scene3 {
  const bodies: Body3[] = [{ kind: 0, shape: 0, half: [400, 1, 400], at: [0, -1, 0], density: 1, friction: 0.6 }];
  const h = 0.5, shift = h;
  for (let i = 0; i < base; i++) {
    const y = f(f(2 * i + 1) * shift);
    for (let j = i; j < base; j++) {
      const x = f(f(f(f(i + 1) * shift) + f(f(2 * (j - i)) * shift)) - f(h * base));
      bodies.push({ kind: 2, shape: 0, half: [h, h, h], at: [x, y, 0], density: 100, friction: 0.6 });
    }
  }
  return { id: 'large_pyramid', gravity: [0, -10, 0], sleep: false, steps: 200, bodies, movers: [] };
}

/** Box3D CreateManyPyramids (shared/benchmarks.c): 14 x 14 small pyramids of base 10. */
function manyPyramids(): Scene3 {
  const baseCount = 10, extent = 0.5, rows = 14, cols = 14;
  const groundExtent = f(f(extent * cols) * f(baseCount + 1));
  const bodies: Body3[] = [{ kind: 0, shape: 0, half: [groundExtent, 1, groundExtent], at: [0, -1, 0], density: 1, friction: 0.6 }];
  const baseWidth = f(f(2 * extent) * baseCount);
  let baseZ = f(-groundExtent + f(2 * extent));
  const deltaZ = f(f(2 * f(groundExtent - f(2 * extent))) / f(rows - 1));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const centerX = f(f(-groundExtent + f(c * f(baseWidth + f(2 * extent)))) + f(2 * extent));
      for (let i = 0; i < baseCount; i++) {
        const y = f(f(2 * i + 1) * extent);
        for (let j = i; j < baseCount; j++) {
          const x = f(f(f(f(f(i + 1) * extent) + f(f(2 * (j - i)) * extent)) + centerX) - 0.5);
          bodies.push({ kind: 2, shape: 0, half: [extent, extent, extent], at: [x, y, baseZ], density: 100, friction: 0.6 });
        }
      }
    }
    baseZ = f(baseZ + deltaZ);
  }
  return { id: 'many_pyramids', gravity: [0, -10, 0], sleep: false, steps: 100, bodies, movers: [] };
}

export const SCENES3: Record<string, () => Scene3> = {
  dummy1000: () => dummy(1000),
  dummy2000: () => dummy(2000),
  large_pyramid: () => largePyramid(),
  many_pyramids: () => manyPyramids(),
};

/** Mover velocities for the step about to run (the harness's job, the same for every backend): a mover goes
 *  at +speed until its tracked center passes hi, then at -speed until it passes lo. Tracked in float64 here, never
 *  read back from a backend, so every backend gets the same velocity sequence. */
export class Pacer {
  x: number[]; v: number[]; s: Scene3;
  constructor(s: Scene3) {
    this.s = s;
    this.x = s.movers.map((m) => s.bodies[m.index].at[0]);
    this.v = s.movers.map((m) => m.speed);
  }
  next(set: (index: number, vx: number) => void) {
    this.s.movers.forEach((m, k) => {
      if (this.x[k] >= m.hi) this.v[k] = -m.speed;
      else if (this.x[k] <= m.lo) this.v[k] = m.speed;
      set(m.index, this.v[k]);
      this.x[k] += this.v[k] * DT;
    });
  }
}

/** The scene as a flat float64 file for the native reference drivers (phys3d/native_main.c reads it). */
export function encode(s: Scene3): Float64Array {
  const head = [1, ...s.gravity, s.sleep ? 1 : 0, s.steps, DT, s.bodies.length, s.movers.length];
  const out = new Float64Array(head.length + 10 * s.bodies.length + 4 * s.movers.length);
  out.set(head, 0);
  let o = head.length;
  for (const b of s.bodies) { out.set([b.kind, b.shape, ...b.half, ...b.at, b.density, b.friction], o); o += 10; }
  for (const m of s.movers) { out.set([m.index, m.lo, m.hi, m.speed], o); o += 4; }
  return out;
}
