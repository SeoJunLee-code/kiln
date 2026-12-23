// Things that move by physics in a game of one file: plain objects the game reads and writes, kept in step with one of Kiln's physics
// backends (src/physics.ts). 2D lengths are pixels (50 to a metre inside), 3D ones metres with y up; angles are radians.
import type { Backend, BackendWorld, BodyDesc } from '../physics.ts';
import { atan2, cos, PI, sin } from './exact.ts';

export interface Body {
  x: number; y: number; z?: number; vx: number; vy: number; vz: number;
  /** 2D: its turn. 3D: `rot`, a quaternion [x, y, z, w]. */
  angle: number; rot: number[]; spin: number | number[];
  r?: number; w?: number; h?: number; d?: number; points?: number[][]; line?: number[][]; thick?: number; profile?: number[][];
  still?: boolean; bounce?: number; friction?: number; density?: number; color?: string;
  /** 3D: how far its own up is still up: 1 as it was set, 0 lying, -1 on its head. */
  up: number;
  /** What it touched in the last step. */
  hits: Body[];
  remove(): void;
  [own: string]: unknown;
}
const S = 50;
type Was = { key: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; angle: number; rot: string; spin: string };

const flatPart = (pts: number[][], dz = 0.5): number[] => pts.flatMap(([x, y]) => [x / S, y / S, -dz, x / S, y / S, dz]);
/** The pieces of a line of walls, each a box as thick as said, as corners from the middle. */
const wall = (line: number[][], thick: number): number[][][] => line.slice(1).map(([bx, by], i) => {
  const [ax, ay] = line[i], dx = bx - ax, dy = by - ay, l = Math.sqrt(dx * dx + dy * dy) || 1, ex = (dx / l) * (thick / 2), ey = (dy / l) * (thick / 2);
  return [[ax - ex - ey, ay - ey + ex], [bx + ex - ey, by + ey + ex], [bx + ex + ey, by + ey - ex], [ax - ex + ey, ay - ey - ex]];
});

/** A convex shape in the plane where it is now: corners, or a circle. For what touches what. */
function outline(b: Body): { c?: [number, number, number]; p: number[][][] } {
  if (b.r !== undefined) return { c: [b.x, b.y, b.r], p: [] };
  const c = cos(b.angle), s = sin(b.angle), at = ([x, y]: number[]): number[] => [b.x + x * c - y * s, b.y + x * s + y * c];
  const own = b.line ? wall(b.line, b.thick ?? 8) : [b.points ?? [[-b.w! / 2, -b.h! / 2], [b.w! / 2, -b.h! / 2], [b.w! / 2, b.h! / 2], [-b.w! / 2, b.h! / 2]]];
  return { p: own.map((q) => q.map(at)) };
}
/** How far apart two convex shapes are; 0 or less, how deep they are in each other. A shape may be one point. */
function apart(a: number[][], b: number[][]): number {
  let gap = -Infinity;
  for (const p of [a, b]) for (let i = 0; p.length > 1 && i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length], l = Math.sqrt((x2 - x1) ** 2 + (y2 - y1) ** 2) || 1, nx = (y2 - y1) / l, ny = (x1 - x2) / l, on = (q: number[][]): number[] => q.map(([x, y]) => x * nx + y * ny), A = on(a), B = on(b);
    gap = Math.max(gap, Math.min(...B) - Math.max(...A), Math.min(...A) - Math.max(...B));
  }
  if (gap <= 0 && gap > -Infinity) return gap;
  let least = Infinity;
  for (const [p, q] of [[a, b], [b, a]]) for (const [x, y] of p) for (let i = 0; i < q.length; i++) {
    const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % q.length], dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.sqrt((x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2));
  }
  return least;
}
/** How far apart two bodies of a flat world are, in pixels; below 0 they overlap. */
export function gap(a: Body, b: Body): number {
  const A = outline(a), B = outline(b); let least = Infinity;
  for (const p of A.c ? [[[A.c[0], A.c[1]]]] : A.p) for (const q of B.c ? [[[B.c[0], B.c[1]]]] : B.p) least = Math.min(least, apart(p, q) - (A.c?.[2] ?? 0) - (B.c?.[2] ?? 0));
  return least;
}
const turned = (q: number[], v: number[]): number[] => {
  const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx];
};
/** Points on the skin of a round thing whose outline is given as [radius, height] from the bottom up. */
export const lathed = (profile: number[][], sides: number): number[][] => profile.flatMap(([r, y]) => (r < 1e-6 ? [[0, y, 0]] : Array.from({ length: sides }, (_, i) => { const a = (2 * PI * i) / sides; return [r * cos(a), y, r * sin(a)]; })));

export class Bodies {
  /** One list for as long as the game is open: the game holds it as `bodies`. */
  readonly list: Body[] = [];
  gravity: number[];
  private world?: BackendWorld;
  private was = new Map<Body, Was>();
  private byKey = new Map<number, Body>();
  private next = 1;
  private readonly backend: Backend | undefined;
  readonly solid: boolean;
  constructor(backend: Backend | undefined, solid: boolean) { this.backend = backend; this.solid = solid; this.gravity = solid ? [0, -9.8, 0] : [0, 0, 0]; }

  add(o: Partial<Body>): Body {
    const b = o as Body, need = this.solid ? 'x, y, z and r (a ball), w h d (a box), r h (a cylinder) or profile' : 'x, y and r (a circle), w h (a box), points or line';
    for (const k of this.solid ? ['x', 'y', 'z'] : b.line ? [] : ['x', 'y']) if (typeof b[k] !== 'number' || !Number.isFinite(b[k])) throw new Error(`body: ${k} is ${String(b[k])} (it needs ${need})`);
    if (b.r === undefined && b.w === undefined && !b.points && !b.line && !b.profile) throw new Error(`body: it has no shape (it needs ${need})`);
    b.x ??= 0; b.y ??= 0; b.vx ??= 0; b.vy ??= 0; b.vz ??= 0; b.angle ??= 0; b.rot ??= [0, 0, 0, 1]; b.spin ??= this.solid ? [0, 0, 0] : 0; b.hits = []; b.up = turned(b.rot, [0, 1, 0])[1];
    b.remove = () => { const i = this.list.indexOf(b); if (i < 0) return; this.list.splice(i, 1); const w = this.was.get(b); if (w) { this.world?.removeBody(w.key); this.byKey.delete(w.key); this.was.delete(b); } };
    this.list.push(b);
    return b;
  }
  private desc(b: Body): BodyDesc {
    const flat = !this.solid, k = flat ? S : 1;
    const base = { kind: b.still ? 'kinematic' : 'dynamic', at: [b.x / k, b.y / k, b.z ?? 0], rot: this.rotOf(b), vel: b.still ? [0, 0, 0] : [b.vx / k, b.vy / k, b.vz], spin: b.still ? [0, 0, 0] : this.spinOf(b), density: b.density ?? 1, bounce: b.bounce ?? 0.2, friction: b.friction ?? 0.5, damp: (b.drag as number) ?? 0, spinDamp: (b.drag as number) ?? 0, ccd: !b.still, flat } as Omit<BodyDesc, 'shape' | 'half'>;
    if (flat) {
      if (b.r !== undefined) return { ...base, shape: 'ball', half: [b.r / S, b.r / S, b.r / S] };
      if (b.points) return { ...base, shape: 'box', half: [1, 1, 1], hull: [flatPart(b.points)] };
      if (b.line) return { ...base, shape: 'box', half: [1, 1, 1], hull: wall(b.line, b.thick ?? 8).map((p) => flatPart(p)) };
      return { ...base, shape: 'box', half: [b.w! / 2 / S, b.h! / 2 / S, 0.5] };
    }
    if (b.profile) return { ...base, shape: 'box', half: [1, 1, 1], hull: [lathed(b.profile, 10).flat()] };
    if (b.r !== undefined) return b.h === undefined ? { ...base, shape: 'ball', half: [b.r, b.r, b.r] } : { ...base, shape: 'cylinder', half: [b.r, b.h / 2, b.r] };
    return { ...base, shape: 'box', half: [b.w! / 2, (b.h ?? b.w!) / 2, (b.d ?? b.w!) / 2] };
  }
  private rotOf(b: Body): number[] { return this.solid ? b.rot : [0, 0, sin(b.angle / 2), cos(b.angle / 2)]; }
  private spinOf(b: Body): number[] { return this.solid ? (b.spin as number[]) : [0, 0, b.spin as number]; }
  private note(b: Body, key: number): void { this.was.set(b, { key, x: b.x, y: b.y, z: b.z ?? 0, vx: b.vx, vy: b.vy, vz: b.vz, angle: b.angle, rot: String(b.rot), spin: String(b.spin) }); }

  step(): void {
    if (!this.list.length) return;
    if (!this.backend) throw new Error('body: the physics is not loaded');
    const k = this.solid ? 1 : S, w = this.world ??= this.backend.create(this.gravity.map((g) => g / k), 1 / 60);
    for (const b of this.list) {
      const l = this.was.get(b);
      if (!l) { w.addBody(this.next, this.desc(b)); this.byKey.set(this.next, b); this.note(b, this.next++); continue; }
      for (const n of ['x', 'y', 'vx', 'vy', 'angle'] as const) if (!Number.isFinite(b[n])) throw new Error(`body: ${n} is ${String(b[n])}`);
      const moved = b.x !== l.x || b.y !== l.y || (b.z ?? 0) !== l.z, turnedBy = b.angle !== l.angle || String(b.rot) !== l.rot, at = [b.x / k, b.y / k, b.z ?? 0];
      if (b.still) { if (moved || turnedBy) w.moveKinematic(l.key, at, false, this.rotOf(b)); else w.hold(l.key); continue; }
      const pushed = b.vx !== l.vx || b.vy !== l.vy || b.vz !== l.vz, spun = String(b.spin) !== l.spin;
      if (moved || turnedBy || pushed || spun) w.place(l.key, moved || turnedBy ? at : null, turnedBy ? this.rotOf(b) : null, pushed ? [b.vx / k, b.vy / k, b.vz] : null, spun ? this.spinOf(b) : null);
    }
    w.step();
    const out = new Float64Array(13), sum = [0, 0, 0];
    for (const b of this.list) {
      b.hits = [];
      const key = this.was.get(b)!.key;
      if (!b.still) {
        w.read(key, out);
        b.x = out[0] * k; b.y = out[1] * k; b.vx = out[7] * k; b.vy = out[8] * k;
        if (this.solid) { b.z = out[2]; b.vz = out[9]; b.rot = [out[3], out[4], out[5], out[6]]; b.spin = [out[10], out[11], out[12]]; b.up = turned(b.rot, [0, 1, 0])[1]; } else {
          // Whole turns are kept: the nearest angle to the last one.
          const a = 2 * atan2(out[5], out[6]); b.angle = a + 2 * PI * Math.round((b.angle - a) / (2 * PI)); b.spin = out[12];
        }
      }
      this.note(b, key);
    }
    for (const b of this.list) if (b.still) for (const t of w.touching(this.was.get(b)!.key)) { const o = this.byKey.get(t.key); if (o) { b.hits.push(o); o.hits.push(b); } }
    const free = this.list.filter((b) => { if (b.still) return false; sum[0] = sum[1] = sum[2] = 0; w.contacts(this.was.get(b)!.key, sum); return sum.some(Boolean); });
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) if (this.near(free[i], free[j])) { free[i].hits.push(free[j]); free[j].hits.push(free[i]); }
  }
  /** Two free bodies that were both pushed in this step and stand as near as a step can have parted them. */
  private near(a: Body, b: Body): boolean {
    if (!this.solid) { const v = Math.sqrt((a.vx - b.vx) ** 2 + (a.vy - b.vy) ** 2) / 60; return gap(a, b) < 1 + v; }
    const size = (c: Body): number => c.r ?? (c.profile ? Math.max(...c.profile.map(([r]) => r)) : Math.min(c.w!, c.d ?? c.w!) / 2), v = Math.sqrt((a.vx - b.vx) ** 2 + (a.vy - b.vy) ** 2 + (a.vz - b.vz) ** 2) / 60;
    // The line each stands along, against the other's: near enough for what is long and thin, exact for balls.
    const ends = (c: Body): number[][] => { const l = c.profile ? Math.max(...c.profile.map(([, y]) => Math.abs(y))) : ((c.h as number) ?? 0) / 2, s = Math.max(0, l - size(c)), u = turned(c.rot, [0, s, 0]); return [-1, -0.5, 0, 0.5, 1].map((t) => [c.x + u[0] * t, c.y + u[1] * t, c.z! + u[2] * t]); };
    const lim = size(a) + size(b) + 0.02 + v;
    return ends(a).some((p) => ends(b).some((q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 < lim * lim));
  }
  free(): void { this.world?.free(); this.world = undefined; this.list.length = 0; this.was.clear(); this.byKey.clear(); }
}
