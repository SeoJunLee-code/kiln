import { turnedRead, turnsBox } from './build.ts';
import type { Diag, Scene } from './scene.ts';
import { registry } from './world.ts';
import type { Axis, Edition } from './world.ts';

/** Smallest first. Each edition contains the ones before it (docs/EDITIONS.md). */
export const EDITIONS: Edition[] = ['lite', 'standard'];
/** What a game is measured on. Its edition is the highest of these. */
export const AXES: Axis[] = ['drawing', 'physics', 'world', 'network'];
export const isEdition = (s: string): s is Edition => (EDITIONS as string[]).includes(s);
const rank = (e: Edition): number => EDITIONS.indexOf(e);

/** One use of something Lite does not have: what it is, the axis and edition it belongs to, and where it was written. */
export interface Need { axis: Axis; edition: Edition; what: string; line: number }

/**
 * Everything in the scene that asks for more than Lite, in line order. The edition of a
 * game is never declared; it is worked out from this list.
 *
 * A component names its axis and edition where it is defined. The rest are features of a
 * value or of a combination, so they are listed here:
 *   - a physics backend (megabytes a Lite game must not carry),
 *   - more than one player (network sessions),
 *   - a glTF model (drawn only by the WebGPU renderer),
 *   - a box that `quat`, or `rot` in a scene drawn in 3D, turns and that something meets as turned (solid, a trigger, or
 *     what a trigger looks for: build.ts `turnedRead`, read from the scene and its scripts). Such a game carries part
 *     `turnbox` (src/turnbox.ts), measured on arena3d at 156,305 bytes, 19,105 over the Lite 3D budget. A box turned for
 *     show only needs part `turned` (+572 bytes there) and is Lite (2026-12-17). `quat` still carries
 *     ['drawing', 'standard'] in world.ts (the shipped definitions are unchanged); it is read here, not from the registry.
 *   - `sky bloom`, `sky ao`, `sky taa` (glow, occlusion and temporal upscaling are pass chains of the WebGPU renderer only),
 *     `sky cascades` (the WebGPU renderer's sun shadow in several maps), `sky lamps` (its clustered lighting),
 *     `sky cull` (its culling on the GPU), `sky lod` (models' levels of detail), `sky vram` (their compressed images),
 *     `sky bright contrast sat vignette` (grading in its pass `tone`), `sky fogheight` (its height fog), `sky dof` (its pass of depth of field).
 */
export function needs(scene: Scene, text: string, scripts: [file: string, text: string][] = []): Need[] {
  const w = scene.world, out: Need[] = [];
  const add = (axis: Axis, edition: Edition, what: string, key: string): void => void out.push({ axis, edition, what, line: scene.at.get(key) ?? 0 });
  // A backend the world line names; one a 2D scene's rigid bodies bring by themselves (box2d) is said by its 'rigid'.
  if (w.physics && scene.at.has('physics')) add('physics', 'standard', `physics=${w.physics}`, 'physics');
  if (w.players > 1) add('network', 'standard', `players=${w.players}`, 'players');
  for (const def of registry.values()) {
    if (def.needs && def.name !== 'quat') for (const id of w.query(def.name)) add(def.needs[0], def.needs[1], `'${def.name}'`, `${id} ${def.name}`);
  }
  for (const id of w.query('sprite')) {
    if (/\.(gltf|glb)$/i.test(w.get(id, 'sprite')!.mesh as string)) add('drawing', 'standard', 'a glTF mesh', `${id} sprite`);
  }
  const met = metAt(text, scripts);
  for (const c of w.query('eye').length ? ['rot', 'quat'] : ['quat']) for (const id of w.query(c)) {
    if (met(scene.at.get(`${id} ${c}`) ?? 0)) add('drawing', 'standard', `'${c}' on a box met turned (solid, a trigger, its target, round or poly: part turnbox, ~19 KB over the Lite 3D budget)`, `${id} ${c}`);
  }
  for (const id of w.query('sky')) for (const f of ['bloom', 'ao', 'taa', 'cascades', 'lamps', 'cull', 'lod', 'vram', 'vignette', 'fogheight', 'dof', 'bright', 'contrast', 'sat']) {
    const v = w.get(id, 'sky')![f];
    if (/^(bright|contrast|sat)$/.test(f) ? v !== 65536 : v) add('drawing', 'standard', `sky ${f}`, `${id} sky`);
  }
  return out.sort((a, b) => a.line - b.line || (a.what < b.what ? -1 : a.what > b.what ? 1 : 0));
}

/**
 * Whether the line `at` of a scene (its text) is in a block that is a box turned and met as turned: as build.ts reads it
 * for turnbox, or a turned box that is `round` or a `poly` (met by its turned outline through round.ts, which brings
 * turnbox too: diamond3d's crate).
 */
function metAt(text: string, scripts: [file: string, text: string][]): (at: number) => boolean {
  const r = turnedRead([['scene.kiln', text], ...scripts]), ends: [end: number, met: boolean][] = [];
  let line = 0;
  for (const b of r.blocks) ends.push([line += b.split('\n').length - (b.endsWith('\n') ? 1 : 0), r.met(b) || (turnsBox(b) && /^\s+(round|poly)(\s|$)/m.test(b))]);
  return (at) => ends.find(([end]) => at <= end)?.[1] ?? false;
}

/** The edition each axis needs. */
export function axes(list: Need[]): Record<Axis, Edition> {
  const out = Object.fromEntries(AXES.map((a) => [a, 'lite'])) as Record<Axis, Edition>;
  for (const n of list) if (rank(n.edition) > rank(out[n.axis])) out[n.axis] = n.edition;
  return out;
}

/** The smallest edition that has everything in `list`: the highest of its axes. */
export const lowest = (list: Need[]): Edition => EDITIONS[Math.max(0, ...list.map((n) => rank(n.edition)))];

/** Uses above `ceiling`, as errors. */
export function over(list: Need[], ceiling: Edition, file: string): Diag[] {
  return list.filter((n) => rank(n.edition) > rank(ceiling)).map((n) => ({
    code: 'K140', file, line: n.line, msg: `${n.what} needs ${n.axis} ${n.edition}; the ceiling is ${ceiling}`,
  }));
}

/**
 * Why the scene is not Lite: one line per axis that is above it, naming each kind of use
 * that sets the axis once, with its first line and how many more there are.
 */
export function why(list: Need[]): string[] {
  const at = axes(list), out: string[] = [];
  for (const axis of AXES) {
    if (at[axis] === 'lite') continue;
    const kinds = new Map<string, { line: number; more: number }>();
    for (const n of list) {
      if (n.axis !== axis || n.edition !== at[axis]) continue;
      const k = kinds.get(n.what);
      if (k) k.more++;
      else kinds.set(n.what, { line: n.line, more: 0 });
    }
    out.push(`${axis} ${at[axis]}: ${[...kinds].map(([what, k]) => `${what} (line ${k.line}${k.more ? `, +${k.more} more` : ''})`).join(', ')}`);
  }
  return out;
}
