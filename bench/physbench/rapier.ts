// Rapier 2D harness for bench/physbench. Spec: SCENES.md. Same CLI as box2d_bench:
//   node bench/physbench/rapier.ts --scene NAME [--base B] [--envs N] [--steps S] [--warm W] [--json] [--det]
// --det uses @dimforge/rapier2d-deterministic-compat instead of @dimforge/rapier2d-compat (both 0.21.0).
// The -compat packages embed the wasm and load in plain Node; the non-compat ones expect a bundler
// (ESM wasm import), and run the same wasm.
//
// Port choices (differences from Box2D v3.2 are listed per scene below):
//  - dt = 1/60, gravity (0,-10). Box2D sub-steps 4 -> world.numSolverIterations = 4 (Rapier's
//    TGS-soft solver integrates once per solver iteration, the closest analogue of a sub-step);
//    numInternalPgsIterations left at its default (1). Rapier contact softness/erp defaults kept.
//  - friction combine Min (== Box2D sqrt(fA fB) for every pair in these scenes: equal values or one 0),
//    restitution combine Max (== Box2D max). Default friction 0.6, density 1, restitution 0.
//  - sleep: Box2D sleep-off scenes -> every body setCanSleep(false). Sleep-on scenes use Rapier's own
//    sleep thresholds (different from Box2D's 0.05 m/s / 0.5 s).
//  - CCD off (Box2D continuous only protects fast bodies against statics; nothing here is that fast
//    except the smash ram at 40 m/s vs 0.4 m boxes, which are dynamic, so Box2D would not use CCD either).
//  - Hash: FNV-1a 64 over float64 translation.x, translation.y, rotation angle of every rigid body
//    in creation order (static included).

import { parseArgs, Fnv64, pyramidPositions, run } from './common.ts';

const a = parseArgs(process.argv.slice(2));
const det = a.rest.includes('--det');
const pkg = det ? '@dimforge/rapier2d-deterministic-compat' : '@dimforge/rapier2d-compat';
const R: any = (await import(pkg)).default;
await R.init();

const FRICTION = 0.6;

function newWorld(gravityY = -10) {
  const w = new R.World({ x: 0, y: gravityY });
  w.timestep = 1 / 60;
  w.numSolverIterations = 4;
  return w;
}

function col(desc: any, friction = FRICTION, density = 1, restitution = 0) {
  return desc
    .setFriction(friction)
    .setDensity(density)
    .setRestitution(restitution)
    .setFrictionCombineRule(R.CoefficientCombineRule.Min)
    .setRestitutionCombineRule(R.CoefficientCombineRule.Max);
}

interface Built { world: any; bodies: any[]; notes: string }

function pyramidScene(base: number): Built {
  const world = newWorld();
  const bodies: any[] = [];
  const g = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(0, -1));
  world.createCollider(col(R.ColliderDesc.cuboid(100, 1)), g);
  bodies.push(g);
  for (const [x, y] of pyramidPositions(base)) {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y).setCanSleep(false));
    world.createCollider(col(R.ColliderDesc.cuboid(0.5, 0.5)), b);
    bodies.push(b);
  }
  return { world, bodies, notes: 'faithful: same geometry/material; solver differs (TGS-soft 4 iters vs Box2D soft-step 4 substeps)' };
}

function manyPyramids(): Built {
  const world = newWorld();
  const bodies: any[] = [];
  const base = 10, extent = 0.5, rows = 20, cols = 20;
  const ground = world.createRigidBody(R.RigidBodyDesc.fixed());
  bodies.push(ground);
  const dY = 2 * extent * (base + 1), W = 2 * extent * cols * (base + 1);
  let gy = 0;
  for (let i = 0; i < rows; i++) {
    world.createCollider(col(R.ColliderDesc.segment({ x: -0.5 * W, y: gy }, { x: 0.5 * W, y: gy })), ground);
    gy += dY;
  }
  const baseWidth = 2 * extent * base;
  let baseY = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const cx = -0.5 * W + j * (baseWidth + 2 * extent) + 2 * extent;
      for (let k = 0; k < base; k++) {
        const y = (2 * k + 1) * extent + baseY;
        for (let m = k; m < base; m++) {
          const x = (k + 1) * extent + 2 * (m - k) * extent + cx - 0.5;
          const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y).setCanSleep(false));
          world.createCollider(col(R.ColliderDesc.cuboid(extent, extent)), b);
          bodies.push(b);
        }
      }
    }
    baseY += dY;
  }
  return { world, bodies, notes: 'faithful geometry; Box2D segments -> Rapier segment colliders' };
}

function jointGrid(): Built {
  const world = newWorld();
  const N = 100;
  const bodies: any[] = [];
  // Box2D filter category 2, mask ~2 -> Rapier membership bit 1, filter all bits except bit 1.
  const groups = (0x0002 << 16) | 0xfffd;
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) {
      const isStatic = k >= N / 2 - 3 && k <= N / 2 + 3 && i === 0;
      const d = (isStatic ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic().setCanSleep(false)).setTranslation(k, -i);
      const b = world.createRigidBody(d);
      world.createCollider(col(R.ColliderDesc.ball(0.4)).setCollisionGroups(groups), b);
      const index = bodies.length;
      if (i > 0) {
        world.createImpulseJoint(R.JointData.revolute({ x: 0, y: -0.5 }, { x: 0, y: 0.5 }), bodies[index - 1], b, true);
      }
      if (k > 0) {
        world.createImpulseJoint(R.JointData.revolute({ x: 0.5, y: 0 }, { x: -0.5, y: 0 }), bodies[index - N], b, true);
      }
      bodies.push(b);
    }
  }
  return { world, bodies, notes: 'faithful topology; Rapier revolute is a hard (PGS/TGS) joint vs Box2D soft joint (60 Hz, ratio 2)' };
}

function smash(): Built {
  const world = newWorld(0);
  const bodies: any[] = [];
  const ram = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-20, 0).setLinvel(40, 0));
  world.createCollider(col(R.ColliderDesc.cuboid(4, 4), FRICTION, 8), ram);
  bodies.push(ram);
  const d = 0.4, columns = 120, rows = 80;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(i * d + 30, (j - rows / 2) * d).setSleeping(true));
      world.createCollider(col(R.ColliderDesc.cuboid(0.5 * d, 0.5 * d)), b);
      bodies.push(b);
    }
  }
  return { world, bodies, notes: 'faithful geometry; targets start asleep as in Box2D; Rapier sleep thresholds differ' };
}

function spinner(): Built {
  const world = newWorld();
  const bodies: any[] = [];
  const ground = world.createRigidBody(R.RigidBodyDesc.fixed());
  bodies.push(ground);
  const P = 360;
  const verts = new Float32Array(2 * P);
  const qc = Math.cos(-2 * Math.PI / P), qs = Math.sin(-2 * Math.PI / P);
  let px = 40, py = 0;
  for (let i = 0; i < P; i++) {
    verts[2 * i] = px; verts[2 * i + 1] = py + 32;
    const nx = qc * px - qs * py, ny = qs * px + qc * py;
    px = nx; py = ny;
  }
  const idx = new Uint32Array(2 * P);
  for (let i = 0; i < P; i++) { idx[2 * i] = i; idx[2 * i + 1] = (i + 1) % P; }
  world.createCollider(col(R.ColliderDesc.polyline(verts, idx), 0.1), ground);

  const sp = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 12).setCanSleep(false));
  world.createCollider(col(R.ColliderDesc.roundCuboid(0.4, 20, 0.2), 0), sp);
  bodies.push(sp);
  const j = world.createImpulseJoint(R.JointData.revolute({ x: 0, y: 12 }, { x: 0, y: 0 }), ground, sp, true);
  j.configureMotorVelocity(5, 1e6);

  const count = 2 * 3038;
  let x = -23, y = 2;
  for (let i = 0; i < count; i++) {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y));
    const r = i % 3;
    // Box2D capsule (-0.25,0)-(0.25,0) r 0.25 lies along x; Rapier capsules lie along y -> rotate 90°.
    const shape = r === 0 ? R.ColliderDesc.capsule(0.25, 0.25).setRotation(Math.PI / 2)
      : r === 1 ? R.ColliderDesc.ball(0.35) : R.ColliderDesc.cuboid(0.35, 0.35);
    world.createCollider(col(shape, 0.1, 0.25, 0.1), b);
    bodies.push(b);
    x += 0.5;
    if (x >= 23) { x = -23; y += 0.5; }
  }
  return { world, bodies, notes: 'Box2D one-sided chain loop -> two-sided closed polyline; motor maxTorque FLT_MAX -> velocity motor damping 1e6, no force cap' };
}

function tumbler(): Built {
  const world = newWorld();
  const bodies: any[] = [];
  const ground = world.createRigidBody(R.RigidBodyDesc.fixed());
  bodies.push(ground);
  const drum = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 10));
  for (const [hx, hy, ox, oy] of [[0.5, 10, 10, 0], [0.5, 10, -10, 0], [10, 0.5, 0, 10], [10, 0.5, 0, -10]]) {
    world.createCollider(col(R.ColliderDesc.cuboid(hx, hy).setTranslation(ox, oy), FRICTION, 50), drum);
  }
  bodies.push(drum);
  const j = world.createImpulseJoint(R.JointData.revolute({ x: 0, y: 10 }, { x: 0, y: 0 }), ground, drum, true);
  j.configureMotorVelocity((Math.PI / 180) * 25, 1e6);
  const n = 45;
  let y = -0.2 * n + 10;
  for (let i = 0; i < n; i++) {
    let x = -0.2 * n;
    for (let k = 0; k < n; k++) {
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y));
      world.createCollider(col(R.ColliderDesc.cuboid(0.125, 0.125)), b);
      bodies.push(b);
      x += 0.4;
    }
    y += 0.4;
  }
  return { world, bodies, notes: 'faithful geometry; motor maxTorque 1e8 -> velocity motor damping 1e6, no force cap' };
}

function build(scene: string, base: number): Built {
  switch (scene) {
    case 'large_pyramid': return pyramidScene(base);
    case 'small': return pyramidScene(base);
    case 'many_pyramids': return manyPyramids();
    case 'joint_grid': return jointGrid();
    case 'smash': return smash();
    case 'spinner': return spinner();
    case 'tumbler': return tumbler();
    default:
      process.stderr.write(`rapier: scene ${scene} not ported\n`);
      process.exit(3);
  }
}

const envs: Built[] = [];
for (let e = 0; e < a.envs; e++) envs.push(build(a.scene, a.base));

run(det ? 'rapier-det' : 'rapier', a, {
  step() { for (const e of envs) e.world.step(); },
  bodies() { return envs.reduce((n, e) => n + e.bodies.length, 0); },
  hash() {
    const h = new Fnv64();
    for (const e of envs) for (const b of e.bodies) {
      const t = b.translation();
      h.f64(t.x); h.f64(t.y); h.f64(b.rotation());
    }
    return h.hex();
  },
  notes: envs[0].notes,
}, { version: '0.21.0', package: pkg, numSolverIterations: envs[0].world.numSolverIterations, numInternalPgsIterations: envs[0].world.numInternalPgsIterations });
