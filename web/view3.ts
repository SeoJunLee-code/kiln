// The 3D view of the player: what a scene with an `eye` is drawn from, and the renderer,
// model reader and mesh files that takes. It is a part of its own so that a 2D game
// carries none of it.
import type { Model } from './gltf.ts';
import type { Box3, Lamp, Renderer3, Stats } from './mesh.ts';
import { ONE } from '../src/fx.ts';
import { paintOf } from '../src/scene.ts';
import { round, tileRows } from '../src/sim.ts';
import type { Vals, World } from '../src/world.ts';

export interface View3 {
  name: string;
  /**
   * Draw the world from its eye. `along` is for a frame between two ticks: how much of the time
   * from the tick before to the world's tick has gone by (0..1), and things are drawn that far
   * along the way. Left out, the picture is of the tick as it is (what `look` takes).
   */
  draw(world: World, eyeId: number, along?: number): void;
  /** The action an arrow key stands for while the view is turned: up goes away from the camera. */
  key(action: string): string;
  /**
   * A stick held to a side (`x` -1..1; `y` turns nothing yet) for `ms` milliseconds swings the
   * view as a pointer drag does, where the eye has `drag`: half a turn a second at its full throw.
   */
  stick(x: number, y: number, ms: number): void;
  read: Renderer3['read'];
  /** Under `play`: what the renderer's last frame took. */
  stats?: Stats;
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
  // A stick swings it the same way, 180 degrees a second at its full throw; one at rest (within a fifth) does nothing.
  const stick = (x: number, _y: number, ms: number): void => { if (Math.abs(x) > 0.2) swung -= x * ms * 0.18; };
  const DIRS = ['up', 'left', 'down', 'right'];
  const key = (action: string): string => { const i = DIRS.indexOf(action); return i < 0 ? action : DIRS[(i + quarter) & 3]; };

  // What a frame is drawn from, kept between frames. Tile boxes stand still: they are made once
  // and stay while nothing about a tile map changes (`laid`: what they were made from; `tiles`:
  // how many they are). The boxes of things come after them, new every frame.
  const boxes: Box3[] = [];
  let laid: unknown[] = [], tiles = 0;
  // For a frame between two ticks: the numbers a thing had at the tick before the last one seen
  // (`a`) and at that one (`b`), by entity id (-1: the eye's own). `n`: which of the ticks seen
  // (`shot` counts them; `span`: how many ticks the last was on from the one before) they were
  // last written at. `f`: how far along the frame is. None of this is game state: it is the view's.
  const was = new Map<number, { n: number; a: number[]; b: number[] }>();
  let shot = 0, span = 1, f = 1, seenTick = 0, seenWorld: World | undefined;
  /**
   * `now`, or with part of a tick still to go, that far along from what `key` had the tick
   * before. A number that went further than `far` of it in a tick did not come that way (it was
   * put there), and what is new came from nowhere: those are drawn as they are. Of seven
   * numbers the last four are a quaternion, which goes the short way round.
   */
  const ease = (key: number, now: number[], far: (number | undefined)[]): number[] => {
    let r = was.get(key);
    if (!r) was.set(key, (r = { n: shot, a: now, b: now }));
    if (r.n !== shot) { r.a = r.n === shot - 1 ? r.b : now; r.n = shot; }
    r.b = now;
    const a = r.a;
    if (f === 1 || now.some((x, i) => Math.abs(x - a[i]) > span * far[i]!)) return now;
    const flip = a[3] * now[3] + a[4] * now[4] + a[5] * now[5] + a[6] * now[6] < 0 ? -1 : 1;
    return now.map((x, i) => a[i] + (x * (i > 2 ? flip : 1) - a[i]) * f);
  };
  // How near walls have pulled the camera (1: not at all), and when the last frame was drawn.
  let pull = 1, then = 0;

  const draw = (world: World, eyeId: number, along = 1): void => {
    const u = (n: number): number => n / ONE;
    // A tick has gone by: what was this tick's is the tick before's, and what was not drawn then
    // is forgotten. In another world, or with time gone back, nothing is on its way from anywhere.
    const gone = world === seenWorld ? world.tick - seenTick : -1;
    if (gone < 0) was.clear();
    if (gone) {
      for (const [id, r] of was) if (r.n !== shot) was.delete(id);
      shot++;
      span = Math.max(gone, 1);
      seenWorld = world;
      seenTick = world.tick;
    }
    // After several ticks at once the way from the last frame is taken as even steps, and the last of them is the one being crossed.
    f = along < 1 ? (span - 1 + along) / span : 1;

    const maps = world.query('tiles', 'pos');
    const from = maps.flatMap((m) => { const t: Vals = world.get(m, 'tiles')!, p: Vals = world.get(m, 'pos')!; return [m, t.rows, t.size, t.depth, t.plane, t.solid, t.paint, p.x, p.y, p.z]; });
    if (from.length !== laid.length || from.some((x, i) => x !== laid[i])) {
      laid = from;
      boxes.length = 0;
      for (const m of maps) {
        const t: Vals = world.get(m, 'tiles')!, p: Vals = world.get(m, 'pos')!, size = u(t.size);
        tileRows(t).forEach((row, r) => {
          for (let c = 0; c < row.length; c++) {
            if (row[c] === '.') continue;
            const flat = t.plane === 'xz';
            boxes.push({
              p: [u(p.x) + c * size, u(p.y) + (flat ? 0 : r * size), u(p.z) + (flat ? r * size : 0)],
              s: flat ? [size, u(t.depth), size] : [size, size, u(t.depth)],
              wall: t.solid.includes(row[c]),
              fixed: true,
              // A painted color shows in 3D too; a painted image is for the 2D view only.
              color: rgb(paintOf(t.paint).get(row[c])?.[0] || (t.solid.includes(row[c]) ? '#59616e' : '#7a8494')),
            });
          }
        });
      }
      tiles = boxes.length;
    }
    boxes.length = tiles;

    // Where a thing is drawn and how it is turned (see `ease`): its place, its size, its turn.
    // Going further in a tick than its own size and one unit more is a jump.
    const at = (id: number): [number[], number[], number[] | undefined] => {
      const p: Vals = world.get(id, 'pos')!, b: Vals | undefined = world.get(id, 'box'), qt: Vals | undefined = world.get(id, 'quat'), r: Vals | undefined = world.get(id, 'rot');
      const s = [u(b?.w ?? 0), u(b?.h ?? 0), u(b?.d ?? 0)], half = (u(r?.angle ?? 0) * Math.PI) / 360, sin = Math.sin(half);
      const v = ease(id, [u(p.x), u(p.y), u(p.z), ...(qt ? [u(qt.x), u(qt.y), u(qt.z), u(qt.w)] : [r?.axis === 'x' ? sin : 0, r?.axis === 'y' ? sin : 0, r?.axis === 'z' ? sin : 0, Math.cos(half)])], s.map((x) => 1 + x));
      return [v.slice(0, 3), s, qt || r ? v.slice(3) : undefined];
    };
    for (const id of world.query('pos', 'box')) {
      const sp: Vals | undefined = world.get(id, 'sprite'), color = sp?.color ?? 'white', [p, s, q] = at(id);
      boxes.push({
        clip: world.get(id, 'clip'), tick: world.tick, hz: world.hz,
        q, wall: world.has(id, 'solid'), p, s,
        // A model keeps its own colors unless the sprite names one, which then tints it.
        color: color === 'white' && sp?.mesh && isModel(sp.mesh) && renderer.addModel ? [1, 1, 1] : rgb(color === 'white' ? (world.has(id, 'solid') ? '#59616e' : '#d7dbe2') : color),
        // Without a mesh of its own, something round or a poly is drawn as its outline (the part `round` makes the mesh).
        mesh: sp?.mesh ? wantMesh(sp.mesh) : round.mesh?.(world, id, meshAsked, renderer),
      });
    }
    // The middle of an entity as it is drawn: of its box, or its pos when it has none.
    const mid = (id: number): number[] => { const [p, s] = at(id); return p.map((x, i) => x + s[i] / 2); };
    const e: Vals = world.get(eyeId, 'eye')!, target = mid(eyeId);
    const lamps: Lamp[] = world.query('light', 'pos').map((id) => {
      const l: Vals = world.get(id, 'light')!;
      return { p: mid(id), color: rgb(l.color).map((c) => c * u(l.power)), range: u(l.range) };
    });
    const [skyId] = world.query('sky'), sky: Vals | undefined = skyId === undefined ? undefined : world.get(skyId, 'sky')!;
    // The eye's turn and offset go from tick to tick as things do. More than a quarter turn in
    // a tick, or the eye on another entity, is a cut. (A script may have added the eye without the newer fields.)
    const [turn, ex, ey, ez] = ease(-1, [u(e.turn) || 0, u(e.x), u(e.y), u(e.z), eyeId], [90, , , , 0]);
    // The offset, swung about the upright axis by `turn` and, with `drag`, by the pointer or a
    // stick. What was swung while `drag` was off is forgotten, so that turning it on later does
    // not jump. The keys go by where the view stands at the tick itself.
    const deg = turn + (e.drag ? swung : (swung = 0)), a = (deg * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    quarter = Math.round(((u(e.turn) || 0) + swung) / 90);
    const off = [ex * cos + ez * sin, ey, ez * cos - ex * sin];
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
    // Between ticks the camera comes in at once, so that it is never behind a wall, and goes
    // back out over about a fifth of a second. A picture of a tick has it where the tick puts it.
    const now = performance.now();
    pull = along < 1 && near > pull ? pull + (near - pull) * Math.min(1, (now - then) / 200) : near;
    then = now;
    renderer.draw(boxes, [...off.map((v, i) => target[i] + v * (i === 1 ? Math.max(pull, 0.5) : pull)), u(sky?.fog ?? 60 * ONE)], target, e.fov, lamps, sky ? [...rgb(sky.color), u(sky.light)] : [0.078, 0.086, 0.102, 1]);
  };

  return { name: renderer.name, draw, key, stick, /*play*/stats: renderer.stats, /*/play*/read: renderer.read?.bind(renderer) };
}
