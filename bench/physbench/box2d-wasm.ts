// Box2D v3 WASM harness (npm box2d3-wasm 7.0.1, Emscripten build of Birch-san/box2d `wasm-main` =
// upstream erincatto/box2d main 1b7aa84, i.e. v3.3 development, slightly newer than the v3.2.0 tag
// used natively). Spec: SCENES.md. Same CLI as box2d_bench:
//   node bench/physbench/box2d-wasm.ts --scene NAME [--base B] [--envs N] [--steps S] [--warm W] [--json] [--compat] [--threads K]
// Default build is `deluxe` (wasm SIMD128 + pthreads). With no --threads (or 1) we use workerCount 1 and
// no task system, so it runs single-threaded. --threads K (K > 1, deluxe only) creates every world with
// b2CreateThreadedWorld(def, TaskSystem(K)) and workerCount K: the build's enkiTS pool solves each step
// over K threads. --compat uses the no-SIMD/no-threads build.
// Scenes are written with the C API exactly as shared/benchmarks.c does; hash = FNV-1a 64 over float32
// x, y, c, s per body in creation order (same as the native harness).

import { parseArgs, Fnv64, pyramidPositions, run } from './common.ts';

const a = parseArgs(process.argv.slice(2));
const compat = a.rest.includes('--compat');
const variant = compat ? 'compat' : 'deluxe';
const factory: any = (await import(`box2d3-wasm/${variant}`)).default;
const B: any = await factory();
const threadsArg = a.rest.indexOf('--threads');
const threads = threadsArg >= 0 ? Number(a.rest[threadsArg + 1]) : 1;
if (threads > 1 && compat) { process.stderr.write('box2d-wasm: --threads needs the deluxe build\n'); process.exit(2); }
const tasks: any = threads > 1 ? new B.TaskSystem(threads) : null;
const DYN = B.b2BodyType.b2_dynamicBody;
const STATIC = B.b2BodyType.b2_staticBody;

function newWorld(sleep: boolean) {
  const def = B.b2DefaultWorldDef();
  def.enableContinuous = true;
  def.workerCount = threads;
  const w = tasks ? B.b2CreateThreadedWorld(def, tasks) : B.b2CreateWorld(def);
  def.delete();
  if (!sleep) B.b2World_EnableSleeping(w, false);
  return w;
}

interface Built { world: any; bodies: any[]; notes: string }

function body(world: any, type: any, x: number, y: number, opts: { awake?: boolean; vx?: number } = {}) {
  const bd = B.b2DefaultBodyDef();
  bd.type = type;
  bd.position.Set(x, y);
  if (opts.awake === false) bd.isAwake = false;
  if (opts.vx !== undefined) bd.linearVelocity.Set(opts.vx, 0);
  const id = B.b2CreateBody(world, bd);
  bd.delete();
  return id;
}

function poly(bodyId: any, p: any, density = 1) {
  const sd = B.b2DefaultShapeDef();
  sd.density = density;
  B.b2CreatePolygonShape(bodyId, sd, p);
  sd.delete();
}

function pyramid(base: number): Built {
  const world = newWorld(false);
  const bodies: any[] = [];
  const g = body(world, STATIC, 0, -1);
  const gb = B.b2MakeBox(100, 1); poly(g, gb); gb.delete();
  bodies.push(g);
  const box = B.b2MakeSquare(0.5);
  for (const [x, y] of pyramidPositions(base)) {
    const id = body(world, DYN, x, y);
    poly(id, box);
    bodies.push(id);
  }
  box.delete();
  return { world, bodies, notes: '' };
}

function manyPyramids(): Built {
  const world = newWorld(false);
  const bodies: any[] = [];
  const base = 10, extent = 0.5, rows = 20, cols = 20;
  const ground = body(world, STATIC, 0, 0);
  bodies.push(ground);
  const dY = 2 * extent * (base + 1), W = 2 * extent * cols * (base + 1);
  const sd = B.b2DefaultShapeDef();
  let gy = 0;
  for (let i = 0; i < rows; i++) {
    const seg = new B.b2Segment();
    seg.point1.Set(-0.5 * W, gy); seg.point2.Set(0.5 * W, gy);
    B.b2CreateSegmentShape(ground, sd, seg);
    seg.delete();
    gy += dY;
  }
  sd.delete();
  const box = B.b2MakeSquare(extent);
  const baseWidth = 2 * extent * base;
  const f = Math.fround;
  let baseY = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const cx = f(f(-0.5 * W) + f(j * (baseWidth + 2 * extent))) + 2 * extent;
      for (let k = 0; k < base; k++) {
        const y = f((2 * k + 1) * extent + baseY);
        for (let m = k; m < base; m++) {
          const x = f(f(f((k + 1) * extent + 2 * (m - k) * extent) + cx) - 0.5);
          const id = body(world, DYN, x, y);
          poly(id, box);
          bodies.push(id);
        }
      }
    }
    baseY += dY;
  }
  box.delete();
  return { world, bodies, notes: '' };
}

function jointGrid(): Built {
  const world = newWorld(false);
  const N = 100;
  const bodies: any[] = [];
  const sd = B.b2DefaultShapeDef();
  sd.density = 1;
  sd.filter.categoryBits = 2;
  sd.filter.setMaskBits64((~2n & 0xffffffffffffffffn).toString());
  const circle = new B.b2Circle();
  circle.center.Set(0, 0); circle.radius = 0.4;
  const jd = B.b2DefaultRevoluteJointDef();
  jd.base.drawScale = 0.4;
  for (let k = 0; k < N; k++) {
    for (let i = 0; i < N; i++) {
      const isStatic = k >= N / 2 - 3 && k <= N / 2 + 3 && i === 0;
      const id = body(world, isStatic ? STATIC : DYN, k, -i);
      B.b2CreateCircleShape(id, sd, circle);
      const index = bodies.length;
      if (i > 0) {
        jd.base.bodyIdA = bodies[index - 1]; jd.base.bodyIdB = id;
        jd.base.localFrameA.p.Set(0, -0.5); jd.base.localFrameB.p.Set(0, 0.5);
        B.b2CreateRevoluteJoint(world, jd);
      }
      if (k > 0) {
        jd.base.bodyIdA = bodies[index - N]; jd.base.bodyIdB = id;
        jd.base.localFrameA.p.Set(0.5, 0); jd.base.localFrameB.p.Set(-0.5, 0);
        B.b2CreateRevoluteJoint(world, jd);
      }
      bodies.push(id);
    }
  }
  sd.delete(); circle.delete(); jd.delete();
  return { world, bodies, notes: '' };
}

function smash(): Built {
  const world = newWorld(true);
  B.b2World_SetGravityXY(world, 0, 0);
  const bodies: any[] = [];
  const ram = body(world, DYN, -20, 0, { vx: 40 });
  const rb = B.b2MakeBox(4, 4); poly(ram, rb, 8); rb.delete();
  bodies.push(ram);
  const d = 0.4, columns = 120, rows = 80;
  const box = B.b2MakeSquare(0.5 * d);
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      // float32 as in C: i * d + 30.0f, (j - rows / 2.0f) * d with d = 0.4f
      const fd = Math.fround(d);
      const id = body(world, DYN, Math.fround(Math.fround(i * fd) + 30), Math.fround((j - rows / 2) * fd), { awake: false });
      poly(id, box);
      bodies.push(id);
    }
  }
  box.delete();
  return { world, bodies, notes: '' };
}

function tumbler(): Built {
  const world = newWorld(true);
  const bodies: any[] = [];
  const ground = body(world, STATIC, 0, 0);
  bodies.push(ground);
  const drum = body(world, DYN, 0, 10);
  const rot = new B.b2Rot(); rot.c = 1; rot.s = 0;
  for (const [hx, hy, ox, oy] of [[0.5, 10, 10, 0], [0.5, 10, -10, 0], [10, 0.5, 0, 10], [10, 0.5, 0, -10]]) {
    const off = new B.b2Vec2(ox, oy);
    const p = B.b2MakeOffsetBox(hx, hy, off, rot);
    poly(drum, p, 50);
    p.delete(); off.delete();
  }
  rot.delete();
  bodies.push(drum);
  const jd = B.b2DefaultRevoluteJointDef();
  jd.base.bodyIdA = ground; jd.base.bodyIdB = drum;
  jd.base.localFrameA.p.Set(0, 10); jd.base.localFrameB.p.Set(0, 0);
  jd.motorSpeed = Math.fround(Math.fround(Math.PI / 180) * 25);
  jd.maxMotorTorque = 1e8;
  jd.enableMotor = true;
  B.b2CreateRevoluteJoint(world, jd);
  jd.delete();
  const n = 45;
  const box = B.b2MakeBox(0.125, 0.125);
  let y = Math.fround(-0.2 * n + 10);
  for (let i = 0; i < n; i++) {
    let x = Math.fround(-0.2 * n);
    for (let k = 0; k < n; k++) {
      const id = body(world, DYN, x, y);
      poly(id, box);
      bodies.push(id);
      x = Math.fround(x + Math.fround(0.4));
    }
    y = Math.fround(y + Math.fround(0.4));
  }
  box.delete();
  return { world, bodies, notes: '' };
}

// spinner (shared/benchmarks.c:413-512): closed chain loop of 360 points (friction 0.1), a rounded-box
// spinner on a motor revolute joint, 6076 capsules/circles/squares. Points are rotated with Box2D's own
// b2MakeRot/b2RotateVector (exported), so they are the C float32 values.
function spinner(): Built {
  const world = newWorld(true);
  const bodies: any[] = [];
  const ground = body(world, STATIC, 0, 0);
  bodies.push(ground);
  const PC = 360;
  const q = B.b2MakeRot(Math.fround(Math.fround(-2 * Math.fround(Math.PI)) / PC));
  let p = new B.b2Vec2(40, 0);
  const points: { x: number; y: number }[] = [];
  for (let i = 0; i < PC; i++) {
    points.push({ x: p.x, y: Math.fround(p.y + 32) });
    const np = B.b2RotateVector(q, p);
    p.delete(); p = np;
  }
  p.delete(); q.delete();
  const mat = B.b2DefaultSurfaceMaterial();
  mat.friction = 0.1;
  const cd = B.b2DefaultChainDef();
  cd.SetPoints(points);
  cd.isLoop = true;
  cd.SetMaterials([mat]);
  B.b2CreateChain(ground, cd);
  cd.delete(); mat.delete();

  const bd = B.b2DefaultBodyDef();
  bd.type = DYN; bd.position.Set(0, 12); bd.enableSleep = false;
  const sp = B.b2CreateBody(world, bd);
  bd.delete();
  const rb = B.b2MakeRoundedBox(0.4, 20, 0.2);
  const sd0 = B.b2DefaultShapeDef(); sd0.material.friction = 0;
  B.b2CreatePolygonShape(sp, sd0, rb);
  sd0.delete(); rb.delete();
  bodies.push(sp);
  const jd = B.b2DefaultRevoluteJointDef();
  jd.base.bodyIdA = ground; jd.base.bodyIdB = sp;
  jd.base.localFrameA.p.Set(0, 12); // b2Body_GetLocalPoint(ground at origin, (0, 12))
  jd.enableMotor = true; jd.motorSpeed = 5; jd.maxMotorTorque = 3.4028234663852886e38; // FLT_MAX
  B.b2CreateRevoluteJoint(world, jd);
  jd.delete();

  const cap = new B.b2Capsule(); cap.center1.Set(-0.25, 0); cap.center2.Set(0.25, 0); cap.radius = 0.25;
  const circ = new B.b2Circle(); circ.center.Set(0, 0); circ.radius = 0.35;
  const sq = B.b2MakeSquare(0.35);
  const sd = B.b2DefaultShapeDef();
  sd.material.friction = 0.1; sd.material.restitution = 0.1; sd.density = 0.25;
  const f = Math.fround;
  let x = -23, y = 2;
  for (let i = 0; i < 2 * 3038; i++) {
    const id = body(world, DYN, x, y);
    const r = i % 3;
    if (r === 0) B.b2CreateCapsuleShape(id, sd, cap);
    else if (r === 1) B.b2CreateCircleShape(id, sd, circ);
    else B.b2CreatePolygonShape(id, sd, sq);
    bodies.push(id);
    x = f(x + 0.5);
    if (x >= 23) { x = -23; y = f(y + 0.5); }
  }
  cap.delete(); circ.delete(); sq.delete(); sd.delete();
  return { world, bodies, notes: '' };
}

function build(scene: string, base: number): Built {
  switch (scene) {
    case 'large_pyramid': case 'small': return pyramid(base);
    case 'many_pyramids': return manyPyramids();
    case 'joint_grid': return jointGrid();
    case 'smash': return smash();
    case 'tumbler': return tumbler();
    case 'spinner': return spinner();
    default:
      process.stderr.write(`box2d-wasm: scene ${scene} not ported\n`);
      process.exit(3);
  }
}

// The wasm build keeps Box2D's default B2_MAX_WORLDS = 128; creating world 129 traps with
// "RuntimeError: memory access out of bounds" inside b2CreateBody, so refuse up front.
if (a.envs > 128) {
  process.stderr.write(`box2d-wasm: --envs ${a.envs} exceeds B2_MAX_WORLDS 128 of the npm build\n`);
  process.exit(4);
}
const envs: Built[] = [];
for (let e = 0; e < a.envs; e++) envs.push(build(a.scene, a.base));
const dt = Math.fround(1 / 60);

run('box2d-wasm', a, {
  step() { for (const e of envs) B.b2World_Step(e.world, dt, 4); },
  bodies() { return envs.reduce((n, e) => n + e.bodies.length, 0); },
  hash() {
    const h = new Fnv64();
    for (const e of envs) for (const id of e.bodies) {
      const p = B.b2Body_GetPosition(id); const q = B.b2Body_GetRotation(id);
      h.f32(p.x); h.f32(p.y); h.f32(q.c); h.f32(q.s);
      p.delete(); q.delete();
    }
    return h.hex();
  },
  // A getter: run() reads notes after hash(), i.e. after the last step. Box2D's own task counters of the first
  // world show whether the K-thread run handed work to the pool (enqueueCount > 0) or ran it all inline.
  get notes() {
    const c = B.b2World_GetCounters(envs[0].world);
    const s = `box2d3-wasm 7.0.1 ${variant}; Box2D main 1b7aa84 (v3.3-dev); threads ${threads}; tasks ${c.taskCount} enqueued ${c.enqueueCount}`;
    c.delete();
    return s;
  },
  dispose() { for (const e of envs) B.b2DestroyWorld(e.world); },
}, { version: '7.0.1', variant, threads });
process.exit(0);
