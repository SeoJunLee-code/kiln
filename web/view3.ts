// The 3D view of the player: what a scene with an `eye` is drawn from, and the renderer,
// model reader and mesh files that takes. It is a part of its own so that a 2D game
// carries none of it.
import type { Model } from './gltf.ts';
import type { Box3, Lamp, Renderer3 } from './mesh.ts';
import { ONE } from '../src/fx.ts';
import { paintOf } from '../src/scene.ts';
import { round, tileRows } from '../src/sim.ts';
import type { Vals, World } from '../src/world.ts';

export interface View3 {
  name: string;
  draw(world: World, eyeId: number): void;
  /** The action an arrow key stands for while the view is turned: up goes away from the camera. */
  key(action: string): string;
  read: Renderer3['read'];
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
  const gpu = only !== 'webgl2' ? await part(import('./gpu.ts')) : null;
  if (gpu) made = await gpu.makeRendererGpu(canvas3, query.has('offscreen')).catch(() => null);
  const gl = !made && only !== 'webgpu' ? await part(import('./gl.ts')) : null;
  if (gl) made = gl.makeRenderer3(canvas3);
  if (!made) return null;
  const renderer = made;

  // Mesh files asked for so far. Each is fetched once and handed to the renderer when it
  // arrives; until then (or if it fails) the entity is drawn as its box.
  const meshAsked = new Set<string>();
  const isModel = (path: string): boolean => /\.(gltf|glb)$/i.test(path);
  const bytesOf = async (url: URL): Promise<Uint8Array> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  // glTF models are drawn only by a renderer with addModel; elsewhere the box shows.
  const loadModel = async (path: string): Promise<void> => {
    try {
      const at = new URL(path, game), reader = await part(import('./gltf.ts'));
      if (!reader) return;
      const model: Model = await reader.loadGltf(await bytesOf(at), (uri) => bytesOf(new URL(uri, at)));
      for (const w of model.warnings) console.warn(`${path}: ${w}`);
      await renderer.addModel?.(path, model);
    } catch (e) {
      // Reported, so a check sees it; the entity is drawn as its box.
      console.error(`mesh ${path}: ${(e as Error).message}`);
    }
  };
  const wantMesh = (path: string): string => {
    if (!meshAsked.has(path)) {
      meshAsked.add(path);
      if (isModel(path)) loading.push(loadModel(path));
      else loading.push(fetch(new URL(path, game)).then((r) => (r.ok ? r.text() : '')).then((t) => { if (t) renderer.addMesh(path, t); }).catch(() => {}));
    }
    return path;
  };

  // CSS color name -> rgb 0..1, resolved by the browser and cached.
  const rgbCache = new Map<string, number[]>();
  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (css: string): number[] => {
    let c = rgbCache.get(css);
    if (!c) {
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = '#d7dbe2';
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);
      const d = probe.getImageData(0, 0, 1, 1).data;
      rgbCache.set(css, (c = [d[0] / 255, d[1] / 255, d[2] / 255]));
    }
    return c;
  };

  // How far a pointer drag has swung the view, in degrees. It belongs to the person looking, not
  // to the game: no picture of a tick has it, and the keys it turns are recorded as the actions they became.
  // Only a drag over the view counts (a canvas has a width, a touch button has none).
  let swung = 0, quarter = 0;
  addEventListener('pointermove', (ev) => { if (ev.buttons && (ev.target as HTMLCanvasElement).width) swung -= ev.movementX / 3; });
  const DIRS = ['up', 'left', 'down', 'right'];
  const key = (action: string): string => { const i = DIRS.indexOf(action); return i < 0 ? action : DIRS[(i + quarter) & 3]; };

  // A map's boxes, kept for as long as its `tiles` and `pos` say what they said when the boxes
  // were made (most of a level is tiles, and they seldom change). Kept by the `tiles` component
  // itself, so a map put in another's place starts anew. For drawing only: no state is in it.
  const tiled = new WeakMap<Vals, { t: Vals; p: Vals; b: Box3[] }>();
  const same = (a: Vals, b: Vals): boolean => { for (const f in a) if (a[f] !== b[f]) return false; return true; };

  const draw = (world: World, eyeId: number): void => {
    let boxes: Box3[] = [];
    const u = (n: number): number => n / ONE;
    for (const m of world.query('tiles', 'pos')) {
      const t: Vals = world.get(m, 'tiles')!, p: Vals = world.get(m, 'pos')!, size = u(t.size);
      let k = tiled.get(t);
      if (!k || !same(t, k.t) || !same(p, k.p)) {
        const b: Box3[] = [];
        tiled.set(t, (k = { t: { ...t }, p: { ...p }, b }));
        tileRows(t).forEach((row, r) => {
          for (let c = 0; c < row.length; c++) {
            if (row[c] === '.') continue;
            const flat = t.plane === 'xz', wall = t.solid.includes(row[c]);
            b.push({
              p: [u(p.x) + c * size, u(p.y) + (flat ? 0 : r * size), u(p.z) + (flat ? r * size : 0)],
              s: flat ? [size, u(t.depth), size] : [size, size, u(t.depth)],
              wall,
              // A painted color shows in 3D too; a painted image is for the 2D view only.
              color: rgb(paintOf(t.paint).get(row[c])?.[0] || (wall ? '#59616e' : '#7a8494')),
            });
          }
        });
      }
      boxes = boxes.concat(k.b);
    }
    for (const id of world.query('pos', 'box')) {
      const p: Vals = world.get(id, 'pos')!, b: Vals = world.get(id, 'box')!, sp: Vals | undefined = world.get(id, 'sprite'), color = sp?.color ?? 'white';
      const qt: Vals | undefined = world.get(id, 'quat'), r: Vals | undefined = world.get(id, 'rot');
      let q: number[] | undefined;
      if (qt) q = [u(qt.x), u(qt.y), u(qt.z), u(qt.w)];
      else if (r) {
        const half = (u(r.angle) * Math.PI) / 360, s = Math.sin(half);
        q = [r.axis === 'x' ? s : 0, r.axis === 'y' ? s : 0, r.axis === 'z' ? s : 0, Math.cos(half)];
      }
      boxes.push({
        clip: world.get(id, 'clip'), tick: world.tick, hz: world.hz,
        q, wall: world.has(id, 'solid'),
        p: [u(p.x), u(p.y), u(p.z)], s: [u(b.w), u(b.h), u(b.d)],
        // A model keeps its own colors unless the sprite names one, which then tints it.
        color: color === 'white' && sp?.mesh && isModel(sp.mesh) && renderer.addModel ? [1, 1, 1] : rgb(color === 'white' ? (world.has(id, 'solid') ? '#59616e' : '#d7dbe2') : color),
        // Without a mesh of its own, something round or a poly is drawn as its outline (the part `round` makes the mesh).
        mesh: sp?.mesh ? wantMesh(sp.mesh) : round.mesh?.(world, id, meshAsked, renderer),
      });
    }
    // The middle of an entity: of its box, or its pos when it has none.
    const mid = (id: number): number[] => {
      const p: Vals = world.get(id, 'pos')!, b: Vals | undefined = world.get(id, 'box');
      return [u(p.x) + u(b?.w ?? 0) / 2, u(p.y) + u(b?.h ?? 0) / 2, u(p.z) + u(b?.d ?? 0) / 2];
    };
    const e: Vals = world.get(eyeId, 'eye')!, target = mid(eyeId);
    const lamps: Lamp[] = world.query('light', 'pos').map((id) => {
      const l: Vals = world.get(id, 'light')!;
      return { p: mid(id), color: rgb(l.color).map((c) => c * u(l.power)), range: u(l.range) };
    });
    const [skyId] = world.query('sky'), sky: Vals | undefined = skyId === undefined ? undefined : world.get(skyId, 'sky')!;
    // The offset, swung about the upright axis by `turn` and, with `drag`, by the pointer.
    // (A script may have added the eye without the newer fields.) What was dragged while `drag`
    // was off is forgotten, so that turning it on later does not jump.
    const deg = (u(e.turn) || 0) + (e.drag ? swung : (swung = 0)), a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    quarter = Math.round(deg / 90);
    const off = [u(e.x) * cos + u(e.z) * sin, u(e.y), u(e.z) * cos - u(e.x) * sin];
    // wall: the camera stops a tenth short of the first solid box between the entity and where it
    // would be (boxes as they stand unturned; one the entity's middle is inside does not count).
    // It keeps at least half its height: against a wall there is no room behind the entity, only above it.
    let near = 1;
    if (e.wall) for (const b of boxes) if (b.wall) {
      let lo = 0, hi = near;
      off.forEach((d, i) => {
        // (0 / 0, a face in line with the middle on an axis the offset does not move along: 0.)
        const x = (b.p[i] - target[i]) / d || 0, y = (b.p[i] + b.s[i] - target[i]) / d || 0;
        lo = Math.max(lo, Math.min(x, y));
        hi = Math.min(hi, Math.max(x, y));
      });
      if (lo > 0 && lo < hi) near = lo * 0.9;
    }
    renderer.draw(boxes, [...off.map((v, i) => target[i] + v * (i === 1 ? Math.max(near, 0.5) : near)), u(sky?.fog ?? 60 * ONE)], target, e.fov, lamps, sky ? [...rgb(sky.color), u(sky.light)] : [0.078, 0.086, 0.102, 1]);
  };

  return { name: renderer.name, draw, key, read: renderer.read?.bind(renderer) };
}
