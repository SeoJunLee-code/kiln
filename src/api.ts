import { ONE, div, fmtFx, fx, mul/*sines*/, sinCos/*/sines*/, tickShare } from './fx.ts';
import type { Mods } from './run.ts';
import { defineComponent } from './world.ts';
import type { Field, System } from './world.ts';
import { range } from './scene.ts';

/** What a script's default export receives. */
export interface Kiln {
  component(name: string, doc: string, fields?: Field[]): void;
  /** stage 'pre' runs before physics each tick, 'post' after triggers */
  system(fn: System, stage?: 'pre' | 'post'): void;
  ONE: number;
  fx: typeof fx;
  mul: typeof mul;
  div: typeof div;
  fmtFx: typeof fmtFx;
  tickShare: typeof tickShare;
  /** [sin, cos] of an angle in fixed-point degrees, as fixed-point: the same integers on every machine, as Math.sin's are not. */
  sinCos: typeof sinCos;
}

/** Build the script API; registered systems are collected into `mods`. No Node APIs, so it also runs in a browser. */
export const makeApi = (mods: Mods): Kiln => ({
  component: defineComponent,
  system: (fn, stage = 'pre') => void mods[stage].push(fn),
  ONE, fx, mul, div, fmtFx, tickShare/*sines*/, sinCos/*/sines*/,
} as Kiln);

// The script API's version: a script may say `export const api = N`. Without it a script gets
// the current API; an older one gets what API_STEPS make of the current one (see KILN in scene.ts).

/** The script API this engine hands a script without an adapter. */
export const API = 1;
/** A step from script API `from` to `from + 1`: given the API of `from + 1`, it gives what a script written for `from` expects. */
export interface ApiStep<K> { from: number; what: string; down: (next: K) => K }

/**
 * The API a script written for `version` gets, from the current one. `undefined` means the
 * script did not say, and gets the current API. A string is why it cannot be given one.
 */
export function apiFor<K>(current: K, version: unknown, steps: ApiStep<K>[] = [], now = API): K | string {
  if (version === undefined) return current;
  const v = version as number, far = range('api', v, steps[0]?.from ?? now, now);
  if (far) return far;
  let k = current;
  for (let i = steps.length; i--;) if (steps[i].from >= v) k = steps[i].down(k);
  return k;
}

/** How to give a script written for an older API what it expects; oldest first, as SCENE_STEPS. */
export const API_STEPS: ApiStep<Kiln>[] = [];

/**
 * Run a script module's default export with the API its `export const api = N` asks for.
 * Returns why it could not, or undefined. Whether there is a default export is the caller's to ask.
 */
export function useScript(mod: { default?: unknown; api?: unknown }, mods: Mods): string | undefined {
  const k = apiFor(makeApi(mods), mod.api, API_STEPS);
  if (typeof k === 'string') return k;
  (mod.default as (k: Kiln) => void)(k);
}
