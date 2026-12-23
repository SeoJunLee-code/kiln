// The 3D view of the player: what a scene with an `eye` is drawn from, and the renderer,
// model reader and mesh files that takes. It is a part of its own so that a 2D game
// carries none of it.
import type { Light, Model } from './gltf.ts';
import type { Box3, Lamp, Renderer3, Stats } from './mesh.ts';
/*spot*/import { aimAt, aimOf } from './mesh.ts';/*/spot*/
/*sign*/import { lookAt } from './mesh.ts';/*/sign*/
import { ONE } from '../src/fx.ts';
import { paintOf } from '../src/scene.ts';
/*sign*/import { camOf, held, pictured, seenAt } from '../src/sign.ts';
import type { Cam } from '../src/sign.ts';/*/sign*/
import { ask, find, round, tileRows } from '../src/sim.ts';
import type { Vals, World } from '../src/world.ts';
/*shaders*/import { arrived, say, timeOf, useOf, wholes } from './shaderfiles.ts';
import type { Use } from './shaderfiles.ts';
import { WORK } from './shader2.ts';/*/shaders*/

export interface View3 {
  name: string;
  /**
   * Draw the world from its eye. `along` is for a frame between two ticks: how much of the time
   * from the tick before to the world's tick has gone by (0..1), and things are drawn that far
   * along the way. Left out, the picture is of the tick as it is (what `look` takes).
   * `keep` (the player's frame loop): the picture on the page stands, and nothing is drawn, when
   * it would be drawn from just what it was drawn from last time.
   */
  draw(world: World, eyeId: number, along?: number, keep?: boolean, dots?: Box3[]): void;
  /** The action an arrow key stands for while the view is turned: up goes away from the camera. */
  key(action: string): string;
  /**
   * A stick held to a side (`x` -1..1; `y` turns nothing yet) for `ms` milliseconds swings the
   * view as a pointer drag does, where the eye has `drag`: half a turn a second at its full throw.
   */
  stick(x: number, y: number, ms: number): void;
  /** The part `arm`: the input line of the way the arrow keys `held` walk, by the view as it stands (see `walk` below). */
  walk?(held: (key: string) => boolean): string;
  read: Renderer3['read'];
  /** The part `paved`: which entities move (src/art.ts `movers`), put here by the player. */
  still?: { moves?: (w: World, id: number) => boolean };
  /** The part `sign`: a file's picture, null until it is there (the player's own cache), and in a network game whose page this is (src/view2.ts `hides`), put here by the player. */
  pics?: { of?: (path: string) => HTMLImageElement | null; me?: number };
  /** The part `sign`: where on the last frame the middle of an entity is (src/sign.ts `seenAt`). */
  spot?(id: number): number[];
  /** Under `play`: files of the game saved again (their addresses): models made from them are read again. What could not be read. */
  renew?(files: Set<string>): Promise<string[]>;
  /** Under `play`: what the renderer's last frame took. */
  stats?: Stats;
  /** Under `play`: the things whose boxes (unturned) are under a point of the view (CSS pixels from its top left), nearest first, as drawn last. */
  pick?(x: number, y: number): number[];
  /** Under `play`: the point (x, z) where the ray from the eye through a point of the view meets the level y = Y, if ahead of the eye. */
  ground?(x: number, y: number, at: number): number[] | undefined;
}


/**
 * Resolves to null when the browser has neither renderer. Files a frame asks for are added
 * to `loading` while they are on their way; `part` imports a module and reports one the
 * build does not have.
 */
export async function makeView3(canvas3: HTMLCanvasElement, game: URL, loading: Promise<unknown>[], part: <T>(module: Promise<T>) => Promise<T | null>): Promise<View3 | null> {
  const query = new URLSearchParams(location.search), only = query.get('renderer');
  let made: Renderer3 | null = null;
  // ?offscreen: WebGPU frames are made for pictures only and never shown (see look).
  // ?quality: the step of the graphics settings to stay at, or `auto` (see makeRendererGpu).
  const gpu = only !== 'webgl2' ? await part(import('./gpu.ts')) : null;
  if (gpu) made = await gpu.makeRendererGpu(canvas3, query.has('offscreen'), query.get('quality')).catch(() => null);
  const gl = !made && only !== 'webgpu' ? await part(import('./gl.ts')) : null;
  if (gl) made = gl.makeRenderer3(canvas3);
  if (!made) return null;
  const renderer = made;
  // The camera's arm (web/arm.ts): only a build with the part `arm` keeps this line.
  /*arm*/const arm = await part(import('./arm.ts'));/*/arm*/
  /*sign*/// Words and pictures that stand in the scene (web/sign.ts).
  const sign = await part(import('./sign.ts')), pics: View3['pics'] = {};
  let signs: ReturnType<typeof import('./sign.ts').makeSigns> | undefined, view: Cam, wide = 0, middle: (id: number) => number[];
  // A picture on another site is asked for by leave of that site: without it no renderer may take it, and its box is drawn.
  const lent = new Map<string, HTMLImageElement>(), picture = (path: string): HTMLImageElement | null => {
    if (!/^https?:/.test(path)) return pics!.of?.(path) ?? null;
    let im = lent.get(path);
    if (!im) {
      const made = im = new Image();
      loading.push(new Promise<void>((done) => { made.onload = () => done(); made.onerror = () => { console.error(`image ${path}: its site does not let a 3D scene use it; put the file beside the scene`); done(); }; }));
      made.crossOrigin = 'anonymous';
      made.src = path;
      lent.set(path, made);
    }
    return im.complete && im.naturalWidth > 0 ? im : null;
  };/*/sign*/

  // Mesh files asked for so far. Each is fetched once and handed to the renderer when it
  // arrives; until then (or if it fails) the entity is drawn as its box. One that arrives
  // changes the picture: what the last was drawn from (`drawn`, see `draw`) is forgotten.
  const meshAsked = new Set<string>();
  // The parts the sky has asked for (`use`), by the renderer's method that takes each.
  const asked = new Set<string>();
  const use = (on: unknown, k: 'bloom' | 'cascades' | 'clusters' | 'cull' | 'shade', get: () => Promise<any>): void => {
    if (on && renderer[k] && !asked.has(k)) {
      asked.add(k);
      loading.push(part(get()).then((m) => { if (m) renderer[k]!(m); drawn = []; }));
    }
  };
  /*shaders*/// Shaders the game writes (web/shader3.ts): `now` is what the renderer is told each frame. Each use has a number, for `by`.
  let own: { now: import('./shader3.ts').Now } | undefined, heavy = false;
  const nth = new WeakMap<object, number>();
  let uses = 0;
  const of = (u: Use): number => { let n = nth.get(u); if (!n) nth.set(u, (n = ++uses)); return n; };/*/shaders*/
  // What models load with, once the sky asks: 1 their levels of detail (`sky lod`), 2 their compressed images (`sky vram`).
  let drawn: unknown[] = [], extra = 0;
  /*gltfx*/// The lights models bring (KHR_lights_punctual, web/gltf.ts), by the model's path.
  const glows = new Map<string, Light[]>();/*/gltfx*/
  const isModel = (path: string): boolean => /\.(gltf|glb)$/i.test(path);
  const bytesOf = async (url: URL): Promise<Uint8Array> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  /*gltf*/// glTF models are drawn only by a renderer with addModel; elsewhere the box shows.
  /*play*/// What each model was read from beside its own file, and which reading of it is the last (`renew`).
  const beside = new Map<string, Set<string>>(), turn = new Map<string, number>();
  let failed: string[] = [];/*/play*/
  const loadModel = async (path: string): Promise<void> => {
    /*play*/const mine = (turn.get(path) ?? 0) + 1, from = new Set<string>();
    turn.set(path, mine);/*/play*/
    try {
      const at = new URL(path, game), reader = await part(import('./gltf.ts'));
      if (!reader) return;
      const model: Model = await reader.loadGltf(await bytesOf(at), (uri) => { const u = new URL(uri, at); /*play*/from.add(u.href);/*/play*/ return bytesOf(u); });
      // Its levels of detail, its `.lod` (src/lod.ts); its images in the GPU's block format, its `.bc` or `.etc2` (src/vram.ts; ?vram= picks one in play).
      if (extra & 1) await bytesOf(new URL(`${path}.lod`, game)).then((b) => reader.addLevels(model, b), () => {});
      /*vram*/const family = /*play*/query.get('vram') ?? /*/play*/renderer.vram;
      if (extra & 2 && family) await bytesOf(new URL(`${path}.${family}`, game)).then((b) => reader.addVram(model, b, family), () => {});/*/vram*/
      /*play*/if (turn.get(path) !== mine) return;
      beside.set(path, from);/*/play*/
      for (const w of model.warnings) console.warn(`${path}: ${w}`);
      /*gltfx*/if (model.lights?.length) glows.set(path, model.lights);/*play*/ else glows.delete(path);/*/play*//*/gltfx*/
      await renderer.addModel?.(path, model);
      drawn = [];
    } catch (e) {
      // Reported, so a check sees it; the entity is drawn as its box.
      console.error(`mesh ${path}: ${(e as Error).message}`);
      /*play*/failed.push(`mesh ${path}: ${(e as Error).message}`);/*/play*/
    }
  };/*/gltf*/
  const loadObj = (path: string): Promise<void> => fetch(new URL(path, game)).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) { renderer.addMesh(path, t); drawn = []; } }).catch(() => {});
  const wantMesh = (path: string): string => {
    if (!meshAsked.has(path)) {
      meshAsked.add(path);
      if (!isModel(path)) loading.push(loadObj(path));
      // A build without a model file has no reader of them: one it names all the same is said, and drawn as its box.
      else /*gltf*/if (loading.push(loadModel(path)) < 0) /*/gltf*/console.error(`mesh ${path}: not in this build`);
    }
    return path;
  };

  /*play*/
  let env = '';
  /** Files of the game saved again (`files`: their addresses): the models read from them, drawn as they were until they are here. What could not be read. */
  const renew = async (files: Set<string>): Promise<string[]> => {
    failed = [];
    const again: Promise<void>[] = [];
    for (const path of meshAsked) {
      if (path === env) { if (files.has(new URL(path, game).href)) { meshAsked.delete(path); drawn = []; } continue; }
      if (!/\.(obj|gltf|glb)$/i.test(path)) continue;
      if (files.has(new URL(path, game).href) || [...beside.get(path) ?? []].some((u) => files.has(u))) again.push(isModel(path) ? loadModel(path) : loadObj(path));
    }
    loading.push(...again);
    await Promise.all(again);
    return failed;
  };
  /*/play*/

  // CSS color name -> rgb 0..1, resolved by the browser and cached.
  // A colour that is not there at all (transparent, #rrggbb00) is NONE, by identity: what has it is not drawn, as in 2D.
  const rgbCache = new Map<string, number[]>(), NONE = [0, 0, 0];
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (css: string): number[] => {
    let c = rgbCache.get(css);
    if (!c) {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#d7dbe2';
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);
      const d = probe.getImageData(0, 0, 1, 1).data;
      rgbCache.set(css, (c = d[3] ? [d[0] / 255, d[1] / 255, d[2] / 255] : NONE));
    }
    return c;
  };

  // How far a pointer drag has swung the view, in degrees. It belongs to the person looking, not
  // to the game: no picture of a tick has it, and the keys it turns are recorded as the actions they became.
  // Only a drag over the view counts (a canvas has a width, a touch button has none).
  // With `drag=2` a press on the view locks the pointer to it (Escape lets go), and the pointer swings it with no button held.
  // `face`: the degrees the view stands turned at the tick, where the keys walk by it.
  let swung = 0, face = 0/*arm*/, lock = false/*/arm*/;
  addEventListener('pointermove', (ev) => { if ((ev.buttons/*arm*/ || document.pointerLockElement === canvas3/*/arm*/) && (ev.target as HTMLCanvasElement).width) swung -= ev.movementX / 3; });
  /*arm*/
  canvas3.addEventListener('pointerdown', () => void (lock && Promise.resolve(canvas3.requestPointerLock?.()).catch(() => {})));
  // The way the arrow keys held walk the ground, where the view stands off a quarter turn: `walk X Z`
  // (src/sim.ts), recorded as input and so replayed headless as it was played; else `walk 0 0`.
  const walk = (held: (k: string) => boolean): string => {
    const x = +held('right') - +held('left'), o = +held('down') - +held('up'), a = (face * Math.PI) / 180, l = Math.hypot(x, o), r = (n: number): string => (n / l).toFixed(2);
    return l && Math.abs(face / 90 - Math.round(face / 90)) > 0.01 ? `walk ${r(x * Math.cos(a) + o * Math.sin(a))} ${r(o * Math.cos(a) - x * Math.sin(a))}` : 'walk 0 0';
  };
  /*/arm*/
  // A stick swings it the same way, 180 degrees a second at its full throw; one at rest (within a fifth) does nothing.
  const stick = (x: number, _y: number, ms: number): void => { if (Math.abs(x) > 0.2) swung -= x * ms * 0.18; };
  const DIRS = ['up', 'left', 'down', 'right'];
  const key = (action: string): string => { const i = DIRS.indexOf(action); return i < 0 ? action : DIRS[(i + Math.round(face / 90)) & 3]; };

  // What a frame is drawn from, kept between frames. Tile boxes stand still: they are made once
  // and stay while nothing about a tile map changes (`laid`: what they were made from; `tiles`:
  // how many they are). The boxes of things come after them: each thing keeps its own, and a
  // frame writes into it only what is no longer so (`same`: nothing was, in any of them).
  const boxes: Box3[] = [];
  /*play*/
  // The camera and the things of the last frame drawn, for `pick`.
  let cam: [number[], number[], number] | undefined, seen: number[] = [];
  const unit = (a: number[]): number[] => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return a.map((c) => c / l); };
  /*/play*/
  let laid: unknown[] = [], tiles = 0, same = false;
  /*paved*/const still: View3['still'] = {};/*/paved*/
  // The things, asked as the simulation asks: the list and each one's components stand until
  // something gains or loses a component.
  const THINGS = ask('pos', 'box');
  THINGS.also = ['pos', 'box', 'quat', 'rot', 'sprite', 'solid', 'clip', 'poly', 'round', 'trigger'/*pose*/, 'ik'/*/pose*/];
  // For a frame between two ticks: the numbers a thing had at the tick before the last one seen
  // (`a`) and at that one (`b`), by entity id (-1: the eye's own; -2 - id: a thing that has a
  // `quat`, so that one which gains or loses it starts anew). `n`: which of the ticks seen
  // (`shot` counts them; `span`: how many ticks the last was on from the one before) they were
  // last written at. `x`: the thing's box. `f`: how far along the frame is. None of this is game
  // state: it is the view's.
  interface Was { n: number; a: number[]; b: number[]; x?: Box3 }
  const was = new Map<number, Was>();
  let shot = 0, span = 1, f = 1, seenTick = 0, seenWorld: World | undefined;
  const forget = (r: Was, id: number): void => { if (r.n !== shot) was.delete(id); };
  // Lists used again for every thing: its numbers now, how far each may go in a tick, where it
  // is drawn, its size.
  const NOW: number[] = [], FAR: (number | undefined)[] = [], OUT: number[] = [], S = [0, 0, 0], WHITE = [1, 1, 1], EYE = [90, , , , 0];
  /**
   * Into OUT: the first `n` of NOW, or with part of a tick still to go, that far along from
   * what `key` had the tick before. A number that went further than `far` of it in a tick did
   * not come that way (it was put there), and what is new came from nowhere: those are drawn as
   * they are. `turn`: which number is an angle in degrees, which goes the short way round and
   * evenly; of seven numbers the last four are a quaternion, which goes the short way too.
   */
  const ease = (key: number, n: number, far: (number | undefined)[], turn?: number): Was => {
    let r = was.get(key);
    if (!r) was.set(key, (r = { n: shot, a: NOW.slice(0, n), b: NOW.slice(0, n) }));
    if (r.n !== shot) { const a = r.a; r.a = r.b; r.b = a; r.n = shot; }
    const a = r.a, b = r.b;
    let cut = f === 1;
    for (let i = 0; i < n; i++) { b[i] = NOW[i]; if (Math.abs(b[i] - a[i]) > span * far[i]!) cut = true; }
    const flip = n > 5 && a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6] < 0 ? -1 : 1;
    for (let i = 0; i < n; i++) OUT[i] = cut ? b[i] : a[i] + (i === turn ? ((((b[i] - a[i]) % 360) + 540) % 360) - 180 : b[i] * (i > 2 ? flip : 1) - a[i]) * f;
    return r;
  };
  // A number goes into a kept list, and `same` is lost when it was not there already.
  const put = (to: number[], at: number, v: number): void => { if (to[at] !== v) { to[at] = v; same = false; } };
  // How near walls have pulled the camera (1: not at all), and when the last frame was drawn.
  let pull = 1, then = 0;

  const draw = (world: World, eyeId: number, along = 1, keep?: boolean, dots?: Box3[]): void => {
    const u = (n: number): number => n / ONE, [skyId] = world.query('sky'), sky: Vals | undefined = skyId === undefined ? undefined : world.get(skyId, 'sky')!;
    // Models load with those once the sky asks for them; one loaded before is loaded again.
    const want = (sky?.lod ? 1 : 0)/*vram*/ | (sky?.vram ? 2 : 0)/*/vram*/;
    if (want & ~extra) { extra |= want; /*gltf*/for (const p of meshAsked) if (isModel(p)) loading.push(loadModel(p));/*/gltf*/ }
    // A tick has gone by: what was this tick's is the tick before's, and what was not drawn then
    // is forgotten. In another world, or with time gone back, nothing is on its way from anywhere.
    const gone = world === seenWorld ? world.tick - seenTick : -1;
    if (gone < 0) was.clear();
    if (gone) {
      was.forEach(forget);
      shot++;
      span = Math.max(gone, 1);
      seenWorld = world;
      seenTick = world.tick;
    }
    // After several ticks at once the way from the last frame is taken as even steps, and the last of them is the one being crossed.
    f = along < 1 ? (span - 1 + along) / span : 1;
    same = true;

    // What is solid and stands still is drawn as laid with slabs, unless it has a model of its own; with `art` whatever stands still (src/art.ts `movers`).
    /*paved*/const art = world.query('art').length > 0;/*/paved*/
    const maps = world.query('tiles', 'pos');
    const from = maps.flatMap((m) => { const t: Vals = world.get(m, 'tiles')!, p: Vals = world.get(m, 'pos')!; return [m, t.rows, t.size, t.depth, t.plane, t.solid, t.paint, p.x, p.y, p.z]; });
    if (from.length !== laid.length || from.some((x, i) => x !== laid[i])) {
      laid = from;
      boxes.length = 0;
      same = false;
      for (const m of maps) {
        const t: Vals = world.get(m, 'tiles')!, p: Vals = world.get(m, 'pos')!, size = u(t.size);
        tileRows(t).forEach((row, r) => {
          for (let c = 0; c < row.length; c++) {
            if (row[c] === '.') continue;
            // A painted color shows in 3D too; a painted image is for the 2D view only.
            const flat = t.plane === 'xz', color = rgb(paintOf(t.paint).get(row[c])?.[0] || (t.solid.includes(row[c]) ? '#59616e' : '#7a8494'));
            if (color === NONE) continue;
            boxes.push({
              p: [u(p.x) + c * size, u(p.y) + (flat ? 0 : r * size), u(p.z) + (flat ? r * size : 0)],
              s: flat ? [size, u(t.depth), size] : [size, size, u(t.depth)],
              wall: t.solid.includes(row[c]),
              fixed: true,
              paved: 1 + (boxes.length % 999),
              color,
            });
          }
        });
      }
      tiles = boxes.length;
    }

    // Where a thing is drawn and how it is turned (see `ease`), into OUT: its place, then its
    // quaternion or, without one, the degrees of its `rot` and which axis that is about (a
    // change of axis is not a turn). Its size goes into S. Going further in a tick than its own
    // size and one unit more is a jump.
    const at = (id: number, p: Vals, b?: Vals, qt?: Vals, r?: Vals): Was => {
      S[0] = u(b?.w ?? 0); S[1] = u(b?.h ?? 0); S[2] = u(b?.d ?? 0);
      NOW[0] = u(p.x); NOW[1] = u(p.y); NOW[2] = u(p.z);
      for (let i = 0; i < 3; i++) FAR[i] = 1 + S[i];
      if (qt) { NOW[3] = u(qt.x); NOW[4] = u(qt.y); NOW[5] = u(qt.z); NOW[6] = u(qt.w); } else { NOW[3] = u(r?.angle ?? 0); NOW[4] = 'xyz'.indexOf(r?.axis); }
      FAR[4] = qt ? undefined : 0;
      return ease(qt ? -2 - id : id, qt ? 7 : 5, FAR, qt ? undefined : 3);
    };
    // The middle of an entity as it is drawn: of its box, or its pos when it has none.
    const mid = (id: number): number[] => { at(id, world.get(id, 'pos')!, world.get(id, 'box'), world.get(id, 'quat'), world.get(id, 'rot')); return [OUT[0] + S[0] / 2, OUT[1] + S[1] / 2, OUT[2] + S[2] / 2]; };
    // An eye inside its own box looks out of it: that box is not drawn, and the view goes level by `turn`, not from the offset to the
    // middle (which, straight above it, was the floor whichever way it was turned: versus3's maze, 2026-12-23).
    const e: Vals = world.get(eyeId, 'eye')!, body = world.get(eyeId, 'box'), first = body && [...'xyz'].every((k, i) => Math.abs(e[k] as number) * 2 < (body['whd'[i]] as number));
    const ids = find(world, THINGS), [P, B, Q, R, SP, SO, CL, PL, RD, TR/*pose*/, IK/*/pose*/] = THINGS.cols;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i], r = at(id, P[i]!, B[i], Q[i], R[i]), sp = SP[i], color = sp?.color ?? 'white', wall = !!SO[i], clip = CL[i];
      let x = r.x;
      if (!x) { x = r.x = { p: [], s: [], color: WHITE }; same = false; }
      // A trigger without a sprite is not seen: its box has no size.
      /*sign*/// Nor is one with a picture in its place, once that is there, nor what is the screen's own at its pos.
      const hid = (sp?.image && pictured(world, id) === 1 && picture(sp.image)) || held(world, id);/*/sign*/
      // A model keeps its own colors unless the sprite names one, which then tints it.
      const c = color === 'white' && sp?.mesh && isModel(sp.mesh) && renderer.addModel ? WHITE : rgb(color === 'white' ? (wall ? '#59616e' : '#d7dbe2') : color);
      /*shaders*/let fx = own && useOf(world, id) || undefined;
      if (fx && (fx.sh.kind !== 'spatial' || TR[i] && !sp)) fx = undefined;/*/shaders*/
      // Nor is one of no colour, or at alpha 0, unless a shader of its own draws it.
      const gone = first && id === eyeId || /*shaders*/!fx && /*/shaders*/(c === NONE/*alpha*/ || sp?.alpha === 0/*/alpha*/);
      for (let k = 0; k < 3; k++) { put(x.p, k, OUT[k]); put(x.s, k, /*sign*/hid || /*/sign*/gone || TR[i] && !sp ? 0 : S[k]); }
      if (Q[i] || R[i]) {
        const q = (x.q ??= []), half = (OUT[3] * Math.PI) / 360, sin = Math.sin(half);
        for (let k = 0; k < 4; k++) put(q, k, Q[i] ? OUT[3 + k] : k > 2 ? Math.cos(half) : k === NOW[4] ? sin : 0);
      } else if (x.q) { x.q = undefined; same = false; }
      // Without a mesh of its own, something round or a poly is drawn as its outline (the part `round` makes the mesh).
      const mesh = sp?.mesh ? wantMesh(sp.mesh) : PL[i] || RD[i] ? round.mesh?.(world, id, meshAsked, renderer) : undefined;
      if (x.color !== c || x.mesh !== mesh || x.wall !== wall || x.clip !== clip || (clip && x.tick !== world.tick)) same = false;
      const paved = !mesh && (/*paved*/art ? !TR[i] && !still!.moves?.(world, id) : /*/paved*/wall && !world.has(id, 'vel')) ? 1 + (id % 999) : 0;
      if (x.paved !== paved) { x.paved = paved; same = false; }
      /*shaders*/if (x.fx !== fx) { x.fx = fx; same = false; }/*/shaders*/
      x.color = c; x.mesh = mesh; x.wall = wall; x.clip = clip; x.tick = world.tick; x.hz = world.hz;
      boxes[tiles + i] = x;
      /*pose*/// A chain reaching for an entity (`ik`): that one's middle in the unit cube the model is
      // fitted to, the box's turn undone (v + w t + c x t, t = 2 c x v, with c the turn's axis reversed).
      const k = IK[i], to = k && clip ? world.ids.get(k.to as string) : undefined;
      if (to !== undefined && world.has(to, 'pos')) {
        const v = mid(to).map((m, a) => m - x!.p[a] - x!.s[a] / 2), [qx, qy, qz, qw] = x.q ?? [0, 0, 0, 1], l = Math.hypot(qx, qy, qz, qw) || 1;
        const c = [-qx / l, -qy / l, -qz / l], cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        const t = cross(c, v).map((n) => 2 * n), ct = cross(c, t), aim = (x.aim ??= [k.bone, k.len]) as number[];
        put(aim, 0, k.bone); put(aim, 1, k.len);
        for (let a = 0; a < 3; a++) put(aim, 2 + a, x.s[a] ? (v[a] + (qw / l) * t[a] + ct[a]) / x.s[a] + 0.5 : 0.5);
      } else if (x.aim) { x.aim = undefined; same = false; }/*/pose*/
    }
    if (boxes.length !== tiles + ids.length) { boxes.length = tiles + ids.length; same = false; }
    // What only the picture has (particles) goes last, and is new each frame.
    if (dots?.length) { boxes.push(...dots); same = false; }
    /*shaders*/if (world.query('shader').length && !asked.has('shaders')) {
      asked.add('shaders');
      loading.push(part(import('./shader3.ts')).then((m) => { if (m) own = renderer.shaders?.(m); drawn = []; }));
    }/*/shaders*/
    let target = mid(eyeId);
    // A spot (`light cone=`, the part `spot`) shines down as its rot or quat turns it (into OUT, by `mid`). One that casts
    // shadows (`light shadow=1`, the part `shade`) casts them from beyond its own box (S, by `mid`).
    const lamps: Lamp[] = [];
    /*light*/lamps.push(...world.query('light', 'pos').map((id) => {
      const l: Vals = world.get(id, 'light')!;
      return { p: mid(id), color: rgb(l.color).map((c) => c * u(l.power)), range: u(l.range)/*spot*/, a: aimOf(world.has(id, 'quat') ? OUT.slice(3, 7) : [0, 1, 2, 3].map((k) => (k > 2 ? Math.cos : k === NOW[4] ? Math.sin : () => 0)((OUT[3] * Math.PI) / 360)), u(l.cone), u(l.soft))/*/spot*//*shade*/, cast: l.shadow, r: Math.hypot(...S) / 2/*/shade*/ };
    }));/*/light*/
    // A model's own lights go where its box puts them, turned with it (v + w t + c x t, t = 2 c x v, c the turn's axis),
    // and reach as far as its largest side times their share. A spot's way (the part `spot`) is stretched with the box and turned the same.
    /*gltfx*/for (let i = tiles; i < tiles + ids.length; i++) for (const l of glows.get(boxes[i].mesh!) ?? []) {
      const b = boxes[i], v = l.p.map((c, a) => (c - 0.5) * b.s[a]), [qx, qy, qz, qw] = b.q ?? [0, 0, 0, 1], n = Math.hypot(qx, qy, qz, qw) || 1, c = [qx / n, qy / n, qz / n];
      const x = (a: number[], d: number[]): number[] => [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
      const turn = (d: number[]): number[] => { const t = x(c, d).map((k) => 2 * k), ct = x(c, t); return d.map((k, a) => k + (qw / n) * t[a] + ct[a]); };
      /*spot*/const w = l.d && turn(l.d.map((k, a) => k * b.s[a])), m = w ? Math.hypot(...w) || 1 : 1;/*/spot*/
      lamps.push({ p: turn(v).map((k, a) => b.p[a] + b.s[a] / 2 + k), color: l.color, range: l.range * Math.max(...b.s)/*spot*/, a: w ? aimAt(w.map((k) => k / m), l.cone!, l.soft!) : [0, 0, 0, -1]/*/spot*/ });
    }/*/gltfx*/
    /*env*/// The environment map is fetched once, like a mesh, and changes the picture when it arrives.
    if (sky?.env && renderer.environment && !meshAsked.has(sky.env as string)) {
      meshAsked.add(sky.env as string);
      /*play*/env = sky.env as string;/*/play*/
      loading.push(bytesOf(new URL(sky.env as string, game)).then((b) => renderer.environment!(b, sky.backdrop !== 0)).then(() => { drawn = []; }, (err) => console.error(`sky env ${sky.env}: ${err.message}`)));
    }/*/env*/
    // So is a part the sky asks for, the first time it does: post effects (glow, occlusion,
    // upscaling), the sun's cascades, clustered lamps, culling on the GPU.
    // Grading (the part grade): bright, contrast, sat, vignette, neutral where a sky added by a script lacks them.
    /*grade*/const grade = ['bright', 'contrast', 'sat', 'vignette'].map((k, i) => (sky?.[k] === undefined ? +(i < 3) : u(sky[k] as number)));/*/grade*/
    use(sky?.bloom || sky?.ao || sky?.taa/*grade*/ || grade.some((v, i) => v !== +(i < 3))/*/grade*//*dof*/ || sky?.dof/*/dof*/, 'bloom', () => import('./post.ts'));
    use((sky?.cascades as number) > 1, 'cascades', () => import('./cascade.ts'));
    use(sky?.lamps, 'clusters', () => import('./cluster.ts'));
    use(sky?.cull, 'cull', () => import('./cull.ts'));
    /*shade*/use(lamps.some((l) => l.cast), 'shade', () => import('./shade.ts'));/*/shade*/
    // The eye's turn and offset go from tick to tick as things do. More than a quarter turn in
    // a tick, or the eye on another entity, is a cut. (A script may have added the eye without the newer fields.)
    NOW[0] = u(e.turn) || 0; NOW[1] = u(e.x); NOW[2] = u(e.y); NOW[3] = u(e.z); NOW[4] = eyeId;
    ease(-1, 5, EYE);
    const [turn, ex, ey, ez] = OUT;
    // The offset, swung about the upright axis by `turn` and, with `drag`, by the pointer or a
    // stick. What was swung while `drag` was off is forgotten, so that turning it on later does
    // not jump. The keys go by where the view stands at the tick itself.
    const deg = turn + (e.drag ? swung : (swung = 0)), a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    // Only what the keys walk along the ground's axes (ctrl, drive) walks by the view. A car steers
    // itself, and a script reads the keys as pressed: turned, Left drove a car forward (S2 2026-12-10).
    face = !world.has(eyeId, 'car') && (world.comps.get('ctrl')?.size || world.comps.get('drive')?.size) ? (u(e.turn) || 0) + swung : 0;
    /*arm*/lock = e.drag === 2;/*/arm*/
    const off = [ex * cos + ez * sin, ey, ez * cos - ex * sin];
    // wall: the camera stops short of the first solid between the entity and where it would be,
    // keeping at least some of its height (the part `arm`, web/arm.ts, brought by a scene whose eye has it).
    let near = 1, hold = 0.5;
    /*arm*/if (e.wall && arm) [near, hold] = arm.clear(boxes, target, off, u(e.ease ?? 0));/*/arm*/
    // Between ticks the camera comes in at once, so that it is never behind a wall, and goes
    // back out over about a fifth of a second. A picture of a tick has it where the tick puts it.
    const now = performance.now();
    pull = along < 1 && near > pull ? pull + (near - pull) * Math.min(1, (now - then) / 200) : near;
    then = now;
    const eye = [...off.map((v, i) => target[i] + v * (i === 1 ? Math.max(pull, hold) : pull)), u(sky?.fog ?? 60 * ONE)], lit = sky ? [...rgb(sky.color), u(sky.light), u(sky.bloom), u(sky.ao), u(sky.taa), 0, sky.cascades as number, sky.lamps as number, sky.lod as number] : [0.42, 0.53, 0.68, 1];
    // What the parts grade, fog and dof read, each at its own place after the 11 above (sky[11..14], sky[15], sky[16..18]), so one part's numbers do not move with another's.
    /*grade*/if (sky) lit.splice(11, 4, ...grade);/*/grade*/
    /*fog*/if (sky) lit[15] = u(sky.fogheight);/*/fog*/
    /*dof*/if (sky) Object.assign(lit, { 16: u(sky.dof), 17: u((sky.dofrange as number) ?? 2 * ONE), 18: sky.dofblur ?? 6 });/*/dof*/
    if (first) target = [eye[0] - sin, eye[1], eye[2] - cos];
    // What else a picture is drawn from: the canvas's size, the camera, the sky and the lamps. With
    // `keep`, the boxes as they were (`same`) and all of this too, the one on the page is that picture
    // (unless the renderer is still settling it).
    /*play*/cam = [eye, target, e.fov]; seen = ids;/*/play*/
    const by = [canvas3.clientWidth, canvas3.clientHeight, devicePixelRatio, ...eye, ...target, e.fov, ...lit, ...lamps.flatMap((l) => [...l.p, ...l.color, l.range/*spot*/, ...l.a!/*/spot*//*shade*/, l.cast!/*/shade*/])];
    /*shaders*/if (own) {
      const w = canvas3.clientWidth, h = canvas3.clientHeight, px = w * h * devicePixelRatio ** 2, now = { time: timeOf(world, along), wholes: wholes(world), sky: wholes(world, true)[0], cw: w, ch: h };
      // What the frame's shaders may take at most: those of the view, and each thing's by about how much of the view it fills.
      let work = 0;
      const room = (u: Use, n: number): boolean => { work += u.sh.cost * n; if (work <= WORK) return true; if (!heavy) { heavy = true; say(`the shaders of this frame can take over ${WORK} steps: those past that are left out (${u.sh.file})`); } return false; };
      now.wholes = now.wholes.filter((u) => room(u, px));
      if (now.sky && !room(now.sky, px)) now.sky = undefined;
      for (const b of boxes) if (b.fx && !room(b.fx, px * Math.min(1, (Math.hypot(...b.s) / Math.max(0.1, Math.hypot(...b.p.map((v, i) => v + b.s[i] / 2 - eye[i])) * 2 * Math.tan((e.fov * Math.PI) / 360))) ** 2))) { b.fx = undefined; same = false; }
      own.now = now;
      const all = [...now.wholes, ...(now.sky ? [now.sky] : [])];
      by.push(arrived, ...all.map(of), [...all, ...boxes.flatMap((b) => b.fx ?? [])].some((u) => u.sh.reads.has('TIME')) ? now.time : 0);
    }/*/shaders*/
    /*sign*/view = camOf(eye, lookAt([eye[0], -eye[1], eye[2]], [target[0], -target[1], target[2]]));
    wide = e.fov;
    middle = mid;
    if (sign && renderer.signs) {
      const [quads, n] = (signs ??= sign.makeSigns(rgb, picture)).make(world, view, (id) => {
        const c = mid(id), a = (OUT[3] * Math.PI) / 360;
        return { c, s: [...S], q: world.has(id, 'quat') ? OUT.slice(3, 7) : world.has(id, 'rot') ? [0, 1, 2, 3].map((k) => (k > 2 ? Math.cos(a) : k === NOW[4] ? Math.sin(a) : 0)) : undefined };
      }, eye, lit, lamps, pics!.me);
      renderer.signs(sign, quads);
      by.push(n);
    }/*/sign*/
    if (keep && same && !renderer.more?.() && by.length === drawn.length && by.every((x, i) => x === drawn[i])) return;
    drawn = by;
    /*play*/if (renderer.stats) renderer.stats.frames = (renderer.stats.frames ?? 0) + 1;/*/play*/
    renderer.draw(boxes, eye, target, e.fov, lamps, lit, same);
  };

  /*play*/
  // The ray from the eye through a point of the view, against each thing's box as drawn (y up, as
  // web/mesh.ts `frameOf` and `lookAt` turn them): the boxes it goes through, nearest first.
  const ray = (px: number, py: number): number[][] | undefined => {
    if (!cam) return;
    const [eye, target, fov] = cam, w = canvas3.clientWidth, h = canvas3.clientHeight, t = Math.tan((fov * Math.PI) / 360);
    const e = [eye[0], -eye[1], eye[2]], f = unit([target[0] - e[0], -target[1] - e[1], target[2] - e[2]]);
    const r = unit(Math.abs(f[1]) > 0.99 ? [f[1], -f[0], 0] : [-f[2], 0, f[0]]);
    const up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const nx = ((2 * px) / w - 1) * t * (w / h), ny = (1 - (2 * py) / h) * t;
    return [e, [0, 1, 2].map((k) => f[k] + r[k] * nx + up[k] * ny)];
  };
  // The world's y grows down, the view's up: the level y = Y of the world is -Y in the view.
  const ground = (px: number, py: number, at: number): number[] | undefined => {
    const [e, d] = ray(px, py) ?? [], s = e && (-at - e[1]) / d[1];
    if (s && s > 0 && isFinite(s)) return [e[0] + d[0] * s, e[2] + d[2] * s];
  };
  const pick = (px: number, py: number): number[] => {
    const [e, d] = ray(px, py) ?? [];
    if (!e) return [];
    const hits: [number, number][] = [];
    seen.forEach((id, i) => {
      const b = boxes[tiles + i];
      if (!b) return;
      const lo = [b.p[0], -b.p[1] - b.s[1], b.p[2]], hi = [b.p[0] + b.s[0], -b.p[1], b.p[2] + b.s[2]];
      let near = 0, far = Infinity;
      for (let k = 0; k < 3; k++) {
        const a = (lo[k] - e[k]) / d[k], c = (hi[k] - e[k]) / d[k];
        near = Math.max(near, Math.min(a, c)); far = Math.min(far, Math.max(a, c));
      }
      if (near <= far) hits.push([near, id]);
    });
    return hits.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  };
  /*/play*/
  return { name: renderer.name, draw, key, stick, /*paved*/still, /*/paved*//*sign*/pics, spot: (id) => seenAt(view, wide, canvas3.clientHeight, middle(id)), /*/sign*//*arm*/walk, /*/arm*//*play*/stats: renderer.stats, pick, ground, renew, /*/play*/read: renderer.read?.bind(renderer) };
}
