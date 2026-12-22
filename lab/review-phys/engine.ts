// A Kiln checkout (this one, or a prototype's worktree) loaded from its folder, so that one harness measures both.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface Engine {
  root: string;
  parse(text: string): any;
  step(w: any): void;
  hash(w: any): string;
  loadBackend(name: string): Promise<void>;
  free(w: any): void;
}
export async function engine(root: string): Promise<Engine> {
  const at = (p: string): Promise<any> => import(pathToFileURL(join(resolve(root), p)).href);
  const [scene, sim, physics] = [await at('src/scene.ts'), await at('src/sim.ts'), await at('src/physics.ts')];
  await at('src/round.ts'); // `rot` of the spinner's walls
  return { root: resolve(root), parse: (t) => scene.parseScene(t).world, step: (w) => sim.step(w), hash: (w) => sim.hash(w), loadBackend: physics.loadBackend, free: physics.freeLink };
}

export const option = (name: string, def?: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? def : process.argv[i + 1];
};
export const flag = (name: string): boolean => process.argv.includes(`--${name}`);
/** Nearest rank, as bench/physbench/backend.ts takes it. */
export const pct = (xs: ArrayLike<number>, p: number): number => {
  const a = Array.from(xs).sort((x, y) => x - y);
  return a[Math.max(0, Math.ceil(p * a.length) - 1)];
};
export const median = (xs: ArrayLike<number>): number => pct(xs, 0.5);
export const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;

/** The end state as the game sees it: each rigid body's place, turn, speed and spin in fixed-point, in entity order. FNV-1a 64. */
export function bodiesHash(ws: any[]): string {
  let h = 0xcbf29ce484222325n;
  const add = (x: number): void => { for (let i = 0; i < 4; i++) { h ^= BigInt((x >>> (8 * i)) & 255); h = (h * 0x100000001b3n) & 0xffffffffffffffffn; } };
  for (const w of ws) for (const id of w.query('rigid')) {
    const p = w.get(id, 'pos'), q = w.get(id, 'quat'), v = w.get(id, 'vel');
    for (const x of [p.x, p.y, p.z, q?.x ?? 0, q?.y ?? 0, q?.z ?? 0, q?.w ?? 65536, v?.x ?? 0, v?.y ?? 0, v?.z ?? 0, q?.sx ?? 0, q?.sy ?? 0, q?.sz ?? 0]) add(x);
  }
  return h.toString(16).padStart(16, '0');
}
/** Which threads this process has now, and the most memory it held (MB). */
export const usage = (): { osThreads: number; peakMB: number } => {
  const s = existsSync('/proc/self/status') ? readFileSync('/proc/self/status', 'utf8') : '';
  return { osThreads: Number(/^Threads:\s+(\d+)/m.exec(s)?.[1] ?? 0), peakMB: r4(process.resourceUsage().maxRSS / 1024) };
};
