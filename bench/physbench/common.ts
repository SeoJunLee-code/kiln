// Shared CLI, timing and hashing for the JS harnesses (rapier.ts, box2d-wasm.ts). Spec: SCENES.md §1.

export interface Args {
  scene: string;
  base: number;
  envs: number;
  steps: number;
  warm: number;
  json: boolean;
  rest: string[];
}

// Box2D v3.2 benchmark/main.c:158-167 step counts (total, including the untimed first step).
export const BOX2D_STEPS: Record<string, number> = {
  compounds: 500, joint_grid: 500, junkyard: 800, large_pyramid: 500, many_pyramids: 200,
  rain: 1000, smash: 300, spinner: 500, tumbler: 750, washer: 500, sleep: 300, small: 500,
};

export function parseArgs(argv: string[]): Args {
  const a: Args = { scene: 'large_pyramid', base: -1, envs: 1, steps: -1, warm: 1, json: false, rest: [] };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--scene') { a.scene = v; i++; }
    else if (k === '--base') { a.base = Number(v); i++; }
    else if (k === '--envs') { a.envs = Number(v); i++; }
    else if (k === '--steps') { a.steps = Number(v); i++; }
    else if (k === '--warm') { a.warm = Number(v); i++; }
    else if (k === '--json') a.json = true;
    else a.rest.push(k);
  }
  if (a.scene === 'small' && a.base < 0) a.base = 10;
  if (a.scene === 'large_pyramid' && a.base < 0) a.base = 100;
  if (a.steps < 0) a.steps = BOX2D_STEPS[a.scene] ?? 500;
  if (a.warm >= a.steps) a.warm = a.steps - 1;
  return a;
}

/** FNV-1a 64-bit over raw little-endian bytes. */
export class Fnv64 {
  h = 0xcbf29ce484222325n;
  private buf = new DataView(new ArrayBuffer(8));
  private bytes(n: number) {
    let h = this.h;
    for (let i = 0; i < n; i++) {
      h ^= BigInt(this.buf.getUint8(i));
      h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    this.h = h;
  }
  f32(x: number) { this.buf.setFloat32(0, x, true); this.bytes(4); }
  f64(x: number) { this.buf.setFloat64(0, x, true); this.bytes(8); }
  hex() { return this.h.toString(16).padStart(16, '0'); }
}

/** Pyramid recipe of CreateLargePyramid (shared/benchmarks.c:139-157), returns box centers in creation order. */
export function pyramidPositions(base: number): [number, number][] {
  const out: [number, number][] = [];
  const f = Math.fround;
  const a = 0.5, shift = a;
  for (let i = 0; i < base; i++) {
    const y = f((2 * i + 1) * shift);
    for (let j = i; j < base; j++) {
      // float32 arithmetic order as in C: (i+1)*shift + 2*(j-i)*shift - a*base
      const x = f(f(f((i + 1) * shift) + f(f(2 * (j - i)) * shift)) - f(a * base));
      out.push([x, y]);
    }
  }
  return out;
}

export interface Engine {
  /** Advance every env by one step. */
  step(): void;
  bodies(): number;
  hash(): string;
  notes?: string;
  dispose?(): void;
}

export function run(engineName: string, a: Args, eng: Engine, extra: Record<string, unknown> = {}) {
  const timed = a.steps - a.warm;
  const stepMs: number[] = [];
  let total = 0;
  for (let s = 0; s < a.steps; s++) {
    const t0 = performance.now();
    eng.step();
    const dt = performance.now() - t0;
    if (s >= a.warm) { stepMs.push(dt); total += dt; }
  }
  const out = {
    engine: engineName, scene: a.scene, base: a.base, envs: a.envs, steps: a.steps, warm: a.warm,
    bodies: eng.bodies(), totalMs: total, msPerStep: timed > 0 ? total / timed : 0,
    envStepsPerSec: total > 0 ? (a.envs * timed) / (total / 1000) : 0, hash: eng.hash(),
    notes: eng.notes ?? '', ...extra, stepMs: stepMs.map((x) => Math.round(x * 1e4) / 1e4),
  };
  eng.dispose?.();
  process.stdout.write(JSON.stringify(out) + '\n');
}
