// Rigid bodies, through a backend. The engine does not solve rigid-body physics itself:
// an existing engine does, behind the small interface below, and this file keeps the
// scene's entities and the backend's bodies in step.
//
// This is the one place in the simulation where floats appear. A backend computes in
// floats (deterministically: the same build gives the same bits on every machine), and
// its results are rounded to fixed-point here before the rest of the engine sees them.
// This file is the part every build carries: what a backend is, how one is loaded, and the
// calls the rest of the engine makes. The work itself is in rigid.ts, which is loaded with
// the first backend, so a game without rigid bodies does not carry it.
import { KilnFail, parseScene } from './scene.ts';
import type { World } from './world.ts';

/** A body as a backend sees it. Lengths in world units, `at` is the centre, `spin` in radians/second. */
export interface BodyDesc {
  kind: 'dynamic' | 'kinematic' | 'fixed';
  shape: string;
  /** Half the size on x, y, z. A ball uses the first as its radius; capsule, cylinder and cone stand along y. */
  half: number[];
  at: number[];
  /** Orientation as a quaternion x, y, z, w. */
  rot: number[];
  vel: number[];
  spin: number[];
  density: number;
  bounce: number;
  friction: number;
  /** Share of its speed, and of its spin, a dynamic body loses each second. */
  damp?: number;
  spinDamp?: number;
  /** Full continuous collision detection for a fast dynamic body. */
  ccd?: boolean;
  /** A walker (a kinematic body with `body`): its contacts are found afresh every step, not kept while it hardly moves. */
  walker?: boolean;
  /** A body of a 2D scene: it turns about z only (src/flat.ts). */
  flat?: boolean;
  /**
   * Instead of `shape`: the body is these pieces together, each the hull of its points
   * (x, y, z from the centre, one after another). A polygon through the depth of its box.
   */
  hull?: number[][];
  /** Instead of `shape`, for a fixed body only: these triangles (corners x, y, z from the centre; three corner numbers each). */
  mesh?: { pts: number[]; tris: Uint32Array };
}

/** A tie between two bodies. Anchors and frames are in each body's own space. */
export interface JointDesc {
  kind: string;
  a: number;
  /** The other body's key, or null for a fixed point in the world. */
  b: number | null;
  anchorA: number[];
  anchorB: number[];
  /** Turns that take the x axis of each body to the joint's axis (fixed: that keep the two as they are). */
  frameA: number[];
  frameB: number[];
  length: number;
  stiff: number;
  damp: number;
}

/**
 * Which bodies a body meets (the component `pass`): it is in `group`, and meets a body in group g where bit g % 32 of `low`
 * (g < 32) or `high` is set and the other, asked the same way, meets it. One never given any is in group 0 and meets all.
 */
export interface Lets { group: number; low: number; high: number }

/** The cells of a tile map (0: empty, else which ground), `wide` to a row, with a border of empty ones, how big one is, and where the map is. */
export interface TileGrid { cells: Uint8Array; wide: number; size: number; depth: number; flat: boolean; at: number[] }
export interface TilePiece { key: number; a: number; b: number; n: number; h: number; ground: number; friction: number; bounce: number }

/** One simulated world inside a backend. Bodies are named by integer keys the caller chooses. */
export interface BackendWorld {
  addBody(key: number, body: BodyDesc): void;
  /** Also removes the joints that hold it. */
  removeBody(key: number): void;
  addJoint(key: number, joint: JointDesc): void;
  removeJoint(key: number): void;
  /** Limits (none when min >= max) and a motor (none when power is 0) of a hinge or slider; hinges in radians. */
  driveJoint(key: number, min: number, max: number, motor: number, power: number): void;
  /** A kinematic body stays where the last `moveKinematic` sent it, turned as it was. */
  hold(key: number): void;
  /** Where a kinematic body's centre should be after the next step, and how it should stand turned (`rot`, a quaternion). `put`: it is set down there, not moved there (it carries no speed into the step). */
  moveKinematic(key: number, at: number[], put?: boolean, rot?: number[]): void;
  /**
   * How far an unturned box (half sizes, centre `at`) can go along the unit vector `dir`, up
   * to `max`, before it touches a dynamic body, and which body; null when nothing is in the way.
   * A box that already overlaps a body is stopped only if it is moving further in.
   * `as`: the box is of a body with this filter, and goes through what that body does.
   */
  cast(half: number[], at: number[], dir: number[], max: number, as?: Lets): { dist: number; key: number } | null;
  /** How many groups of bodies `filter` can tell apart. */
  groups: number;
  /** From now on this body (one that is there, else nothing happens) meets only what its filter and the other's both let meet. What touched it is woken. */
  filter(key: number, as: Lets): void;
  /** Change a dynamic body's motion by an impulse through its centre of mass. */
  /** `at`: the world point it acts on; left out, the centre of mass (no turning). */
  push(key: number, impulse: number[], at?: number[]): void;
  /**
   * Put a dynamic body somewhere, turn it, or change its speed or spin, at once; null leaves
   * that part exactly as it is. `cast` has to see the body in its new place straight away.
   */
  place(key: number, at: number[] | null, rot: number[] | null, vel: number[] | null, spin: number[] | null): void;
  mass(key: number): number;
  step(): void;
  /**
   * What pressed on a kinematic body in the last step: for each dynamic body that touched it,
   * the impulse that body gave it (the body itself lost as much), lowest key first. The list
   * and its entries may be the backend's own, written over by the next call: read them before then.
   */
  touching(key: number): { key: number; j: number[] }[];
  /** How much thinner than asked, in units, `cast` casts its box all round, if it does. */
  near?: number;
  /** What the solid bodies that `key` touches gave it in the last step, summed: read before the next call. */
  braced?(key: number): number[];
  /** The impulse everything that touched a dynamic body in the last step gave it, summed (pushes along the normals, not friction), written into `out`, and (not Rapier) how deep it is in the deepest of them. */
  contacts(key: number, out: number[]): void;
  /** Centre (3), orientation (4), velocity (3), spin (3) of a body, written into `out`. */
  read(key: number, out: Float64Array): void;
  /** True while the backend leaves a body out of its steps (asleep): until something wakes it, nothing about it changes. */
  asleep(key: number): boolean;
  /**
   * A 2D backend: bodies on the x/y plane, turning about z only (src/flat.ts then has nothing to put back).
   * After each step `planarBlock` holds every dynamic body's state, 8 float32 values at `slot(key) * 8`:
   * x, y, cos, sin of its turn, vx, vy, spin, awake (1; 0 asleep). The block is the backend's: read it before the next call.
   */
  planar?: boolean;
  planarBlock?(): Float32Array;
  /**
   * A 3D backend that keeps every dynamic body's state in one block, written after each step: 16 int32 values at
   * `slot(key) * 16` in fixed-point, rounded as src/rigid.ts rounds a read: centre x, y, z, quaternion x, y, z, w,
   * velocity x, y, z, spin x, y, z in degrees a second, then awake (1; 0 asleep). Read it before the next call.
   */
  spaceFixed?(): Int32Array;
  slot?(key: number): number;
  /**
   * The world has a `surface`: from now on the friction between two bodies is the root of the product of theirs. Box2D and Box3D
   * always take it so and have none of this; Rapier takes the mean (src/rigid.ts `sync`). Called again, it does nothing.
   */
  mix?(): void;
  /**
   * Its contacts with a hull are not to be built on (Rapier: worked out step by step, they come out askew, and on a long thin hull
   * wrong, so that a crate at rest sank through a wall): a tile map is given it as boxes alone (src/rigid.ts `lay`).
   */
  boxes?: true;
  /**
   * It makes the bodies of a tile map in a 3D scene from the cells themselves, so that nothing catches where one ends and the next begins
   * (src/rigid.ts `lay`): a fixed body for each of `pieces`, `n` by `h` cells from the cell (`a`, `b`) on, of those of one `ground`.
   */
  tiles?(grid: TileGrid, pieces: TilePiece[]): void;
  /** Of such a body, for tests: 12 numbers for each triangle, its three corners from the map's place and at each of its sides 0 where the next lies flat, over 0 where it bends away, under 0 where it bends in. */
  triangles?(key: number): Float32Array;
  /** Hash of the exact state of every dynamic body: equal hash, identical state. */
  hash(): number;
  /** The whole state, restorable exactly, and its size in bytes. */
  save(): { bytes: number; state: unknown };
  free(): void;
}
export interface Backend {
  name: string;
  /** How many worlds it holds at once: one more would be none, and a scene on it plain wrong (Box2D) or a crash (Box3D). */
  most?: number;
  /** `substeps`: how many steps it makes of one `step` (4 unless said), with contacts and joints as stiff as they allow. */
  create(gravity: number[], dt: number, substeps?: number): BackendWorld;
  /** A new world in a state that `save` returned. */
  restore(state: unknown): BackendWorld;
}

export const BACKENDS = ['rapier', 'box2d', 'box3d'];
const loaded = new Map<string, Backend>();
/*play*/
/** Told of each world a backend makes and of each that is freed: how a command frees what it leaves (src/owned.ts). */
export const watch: { made?: (w: BackendWorld) => void; freed?: (w: BackendWorld) => void } = {};
/*/play*/
let rigid: typeof import('./rigid.ts') | undefined;

/**
 * The backend a scene runs on, or '' for none: the one its world line names, else box2d for a 2D scene with
 * rigid bodies and box3d for a 3D one (src/scene.ts `parseScene`, which sets the world's `physics` the same way).
 */
export function physicsOf(sceneText: string): string {
  const named = /^world\b.*\sphysics=([\w-]+)/m.exec(sceneText)?.[1];
  if (named || !/^\s+rigid(\s|$)/m.test(sceneText)) return named ?? '';
  // A scene that does not parse here (a component or field its scripts define or redefine, not loaded yet) is judged by
  // what the parser read all the same, which skips those lines: a guess, since a script that redefines vel or rigid
  // changes what the scene is. `build` asks with the scripts loaded (src/backendof.ts), guesses only when they will not
  // load, and says so; it writes its answer into the built scene as physics=, so a built page reads it on the first line
  // above and does not choose. The short guess below is what a built game carries for anything else.
  /*play*/try { return parseScene(sceneText).world.physics; } catch (e) { if (e instanceof KilnFail && e.scene) return e.scene.world.physics; }/*/play*/
  try { return parseScene(sceneText).world.physics; } catch { return /^\s+eye(\s|$)/m.test(sceneText) ? 'box3d' : 'box2d'; }
}

/** A model's corners (fitted to the unit cube as the 3D view fits it, y down) and its triangles, three corner numbers each. */
export interface Shape { pts: Float32Array; tris: Uint32Array }
/**
 * Load a backend so that scenes can use it. Backends are optional packages in
 * backends/NAME with their own pinned dependency; the core never imports one unasked.
 * With the scene's text, also the models its rigid bodies take their shape from, read
 * beside `file` (`read` is given each name as the scene writes it; by default, from disk).
 */
export async function loadBackend(name: string, file = 'scene', text?: string, read?: (path: string) => Promise<Uint8Array>): Promise<void> {
  if (!name || !BACKENDS.includes(name)) return;
  if (!loaded.has(name)) try {
    rigid ??= await import('./rigid.ts');
    // Same extension as this module: .ts from source, .js in a built folder.
    const ext = import.meta.url.slice(import.meta.url.lastIndexOf('.'));
    loaded.set(name, rigid.counted((await import(new URL(`../backends/${name}/index${ext}`, import.meta.url).href)).default as Backend));
  } catch (e) {
    throw new KilnFail([{
      code: 'K130', file, line: 0, msg: `physics backend '${name}' could not be loaded: ${(e as Error).message.split('\n')[0]}`,
      hint: name === 'box2d' ? 'it needs nothing installed: is backends/box2d/kbox2d.wasm there?' : /*play*/(name === 'rapier' ? 'take physics=rapier out of the world line: Box3D and Box2D come with Kiln. To have Rapier, ' : '') + /*/play*/`install it once: npm ci --prefix backends/${name}`,
    }]);
  }
  // And the models its rigid bodies take their shape from (rigid.ts: only a game with rigid bodies carries that).
  await rigid!.models(file, text, read);
}

/**
 * A tile map as the backend has it: what it was made from (rows, solid, size, depth, plane, x, y, z, its surface), how many cells a row
 * takes, and its bodies, each two numbers (src/rigid.ts `outline`). A new one is made when the map changes, none is written to: a saved link holds the same.
 */
export interface Laid { of: unknown[]; wide: number; ids: Int32Array; what: Float64Array; cells?: Uint8Array }
/** What ties a world to its backend world: which entity is which kind of body, and which tile maps are in. */
export interface Link {
  world: BackendWorld; kinds: Map<number, string>; maps: Map<number, Laid>;
  /** Joints in the backend, by the entity that has the component. */
  joints: Map<number, Tie>;
  /** What the last step read from the backend for each rigid body, so that the next tick need not ask again. Not saved. */
  seen: Map<number, Float64Array>;
  /** Rigid bodies that were asleep when the last step read them: `seen` still holds what they are. Not saved. */
  still: Set<number>;
  /** Rigid bodies put in this tick, that no step has moved yet: empty between ticks. */
  fresh: Set<number>;
  /**
   * The keys of `kinds` and of `joints` in their order, so that a tick walks them without an
   * iterator or an entry for each; undefined after either changes, and made again when asked. Not saved.
   */
  order?: number[];
  tied?: number[];
  /** The kinematic bodies of `order` (src/rigid.ts `movingOf`), and the `order` they were taken from. Not saved. */
  moving?: number[];
  movingFor?: number[];
  /** Where each mover was sent last tick. The backend's own place is that too, but for one it let fall asleep, which it moves only once it is sent far enough: so it is saved. */
  placed: Map<number, Float32Array>;
  /** Whether the bodies are kept on the x/y plane (src/flat.ts): decided at the first tick, and again after a restore. Not saved. */
  flat?: boolean;
  /** `seen` in fixed-point, as it was written into the components. Not saved. */
  fixed: Map<number, Int32Array>;
  /** What said which entity is which kind of body when they were last looked over (src/rigid.ts `rescan`). Not saved. */
  scanned?: number[];
  /** The `writes` of the joints' table when the backend's joints were last made to say what it says (src/rigid.ts `sync`). Not saved. */
  jointed?: number;
  /** Whether some joint says when it breaks, as of `jointed`. Not saved. */
  breaks?: boolean;
  /** A 2D backend's bodies as src/rigid.ts mirrors them (`Plane` there). Not saved. */
  plane?: import('./rigid.ts').Plane;
  /** A 3D block backend's bodies as src/rigid.ts mirrors them. Not saved. */
  space?: unknown;
  /** Each kinematic body's corner and size when it was last sent, in fixed-point: unchanged, it is held where it is. Not saved. */
  held: Map<number, Int32Array>;
  /** Which bodies go through which, once something in the world has `pass` (src/rigid.ts `passSync`). */
  pass?: Passes;
  /** The `surface` each solid was made with, of those that had one (src/rigid.ts `skin`; a tile map's is in `Laid.of`). */
  skins?: Map<number, string>;
}
/**
 * The names and #tags some `pass` lists (`refs`), and the groups the backend's bodies are in by them: what of a body is listed,
 * NAME, #TAG or NAME#TAG (`groups`; group 0 is '', nothing). Both only grow, so that a body's group stays
 * what it is, until the backend has no number left: then they are made again of what is there. `of`: the filter of each body that was given one, and of each tile map. All of it is saved but `stamp`.
 */
export interface Passes { refs: Set<string>; groups: string[]; of: Map<number, Lets>; stamp: unknown[] }
/** What a joint in the backend was made from: a change of `made` needs a new joint, of `drive` does not. */
export interface Tie {
  made: unknown[]; drive: unknown[]; to: number | null;
  /** What the backend was given, and that it has to be given it again: a body it held was made anew for its `surface`. */
  desc?: JointDesc; lost?: true;
}
export interface SavedLink { bytes: number; state: unknown; kinds: Map<number, string>; maps: Map<number, Laid>; joints: Map<number, Tie>; placed?: Map<number, Float32Array>; pass?: Passes; skins?: Map<number, string> }
/*pass*/const copyOf = (p: Passes | undefined): Passes | undefined => p && { refs: new Set(p.refs), groups: p.groups.slice(), of: new Map(p.of), stamp: [] };/*/pass*/

/*body*/const placesOf = (m?: Map<number, Float32Array>): Map<number, Float32Array> => new Map([...(m ?? [])].map(([k, v]) => [k, v.slice()]));/*/body*/

function backendOf(w: World): Backend {
  const backend = loaded.get(w.physics);
  if (!backend) throw new KilnFail([{ code: 'K130', file: 'scene', line: 0, msg: `physics backend '${w.physics}' is not loaded`, hint: `install it once: npm ci --prefix backends/${w.physics}` }]);
  return backend;
}

/** Called by `step` before the movers move: bring the backend's bodies in line with the entities. */
export function physicsSync(w: World): void {
  const backend = w.link ? null : backendOf(w);
  rigid!.sync(w, backend);
}
export const physicsSweep = (w: World, cur: number[], size: number[], a: number, want: number, pace: number, id: number, clear: (id: number, cur: number[], size: number[], a: number, want: number) => number/*body*/, on = -1/*/body*/): { go: number; id: number } | null =>
  rigid!.sweep(w, cur, size, a, want, pace, id, clear/*body*/, on/*/body*/);
/*body*/export const physicsRise = (w: World, cur: number[], size: number[], a: number, want: number, id: number, clear: (id: number, cur: number[], size: number[], a: number, want: number) => number): number => rigid!.rise(w, cur, size, a, want, id, clear);/*/body*/
export const physicsStep = (w: World, nudge: (id: number, a: number, want: number) => number): void => rigid!.advance(w, nudge);

/** The backend's exact state as 8 hex digits, or '' when the world has no physics running. */
export const physicsHash = (w: World): string => {
  const link = w.link as Link | undefined;
  return link ? (link.world.hash() >>> 0).toString(16).padStart(8, '0') : '';
};
/** The physics state of a world, for putting back later; null before physics has started. */
export function saveLink(w: World): SavedLink | null {
  const link = w.link as Link | undefined;
  if (!link) return null;
  return { ...link.world.save(), kinds: new Map(link.kinds), maps: new Map(link.maps), joints: new Map(link.joints)/*body*/, placed: placesOf(link.placed)/*/body*//*pass*/, pass: copyOf(link.pass)/*/pass*//*surface*/, skins: link.skins && new Map(link.skins)/*/surface*/ };
}
/** Give a world the physics state that was saved from another copy of it (null: not started). */
export function restoreLink(w: World, saved: SavedLink | null): void {
  w.link = saved ? { world: backendOf(w).restore(saved.state), kinds: new Map(saved.kinds), maps: new Map(saved.maps), joints: new Map(saved.joints), seen: new Map(), fixed: new Map(), still: new Set(), fresh: new Set(), placed: new Map(/*body*/placesOf(saved.placed)/*/body*/), held: new Map(), order: undefined, tied: undefined/*pass*/, pass: copyOf(saved.pass)/*/pass*//*surface*/, skins: saved.skins && new Map(saved.skins)/*/surface*/ } : undefined;
}
/** Release a world's backend memory. A backend lives outside the garbage collector. */
export function freeLink(w: World): void {
  (w.link as Link | undefined)?.world.free();
  w.link = undefined;
}
