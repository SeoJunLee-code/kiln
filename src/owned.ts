// The physics worlds a command makes and does not free, freed when it ends. A backend's world lives outside the garbage
// collector, and Box2D and Box3D hold 128 at once: `kiln test DIR` left one behind for every scene, so from the 129th on the
// games of a folder were judged by a world that was not there, and failed (2026-12-22).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { BackendWorld } from './physics.ts';
import { watch } from './physics.ts';
import { run } from './run.ts';

/** By the job that made them, not by when: two commands may run in turns, and neither may free the other's. */
const jobs = new AsyncLocalStorage<Set<BackendWorld>>();
watch.made = (w) => { jobs.getStore()?.add(w); };
watch.freed = (w) => { jobs.getStore()?.delete(w); };

/** Runs `job`, then frees each physics world it made and left. What it gives back must not be stepped any more. */
export async function owning<T>(job: () => Promise<T>): Promise<T> {
  const left = new Set<BackendWorld>();
  try { return await jobs.run(left, job); } finally { for (const w of left) w.free(); }
}

/** `run`, for one who only reads what came of it: its world's physics is freed, also when it throws. */
export const played: typeof run = (text, opts) => {
  const left = new Set<BackendWorld>();
  try { return jobs.run(left, () => run(text, opts)); } finally { for (const w of left) w.free(); }
};
