// Geometry and matrices shared by the renderers. Floats only: none of this reaches the simulation.

// Unit cube, 6 faces x 2 triangles, each vertex as position + normal.
export function cube(): Float32Array {
  const faces: [number[], number[], number[]][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]],
  ];
  const out: number[] = [];
  for (const [n, u, v] of faces) {
    const base = n.map((x) => (x > 0 ? 1 : 0));
    const corner = (a: number, b: number): number[] => base.map((x, i) => x + u[i] * a + v[i] * b);
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) out.push(...corner(a, b), ...n);
  }
  return new Float32Array(out);
}

/**
 * OBJ text -> triangles (position + flat normal), scaled so the mesh's bounding box is
 * the unit cube. OBJ has y up and the simulation has y down, so y is mirrored here and
 * the winding swapped back, which keeps normals pointing outward.
 */
export function parseObj(text: string): Float32Array {
  const v: number[][] = [], tris: number[][][] = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') v.push([+t[1], +t[2], +t[3]]);
    else if (t[0] === 'f') {
      const idx = t.slice(1).map((x) => { const i = parseInt(x, 10); return i < 0 ? v.length + i : i - 1; });
      for (let i = 1; i + 1 < idx.length; i++) tris.push([v[idx[0]], v[idx[i]], v[idx[i + 1]]]);
    }
  }
  const lo = [0, 1, 2].map((a) => Math.min(...v.map((p) => p[a]))), hi = [0, 1, 2].map((a) => Math.max(...v.map((p) => p[a])));
  const unit = (p: number[]): number[] => {
    const u = p.map((x, a) => (hi[a] > lo[a] ? (x - lo[a]) / (hi[a] - lo[a]) : 0.5));
    return [u[0], 1 - u[1], u[2]];
  };
  const out: number[] = [];
  for (const tri of tris) {
    if (tri.some((p) => !p || p.some(Number.isNaN))) continue;
    const [a, c, b] = tri.map(unit);
    const n = norm(cross(sub(b, a), sub(c, a)));
    out.push(...a, ...n, ...b, ...n, ...c, ...n);
  }
  return new Float32Array(out);
}

export const sub = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: number[]): number[] => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Matrices are column-major arrays of 16.
export function lookAt(eye: number[], target: number[]): number[] {
  const f = norm(sub(target, eye));
  // Looking straight down would make the usual up vector useless.
  const r = norm(cross(f, Math.abs(f[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0])), u = cross(r, f);
  return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1];
}
// Two families of projection: WebGL's clip space has depth -1..1, WebGPU's has 0..1.
export function perspective(fovDeg: number, aspect: number, near: number, far: number): number[] {
  const t = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
export function perspective01(fovDeg: number, aspect: number, near: number, far: number): number[] {
  const t = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (far * near) / (near - far), 0];
}
export function ortho(half: number, near: number, far: number): number[] {
  return [1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1];
}
export function ortho01(half: number, near: number, far: number): number[] {
  return [1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, -1 / (far - near), 0, 0, 0, -near / (far - near), 1];
}
export function mul(a: number[], b: number[]): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let row = 0; row < 4; row++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + row] * b[c * 4 + k];
    out[c * 4 + row] = s;
  }
  return out;
}

/** A thing to draw: where its box is, how big, what color, and optionally the name of a mesh to draw inside it. */
export interface Box3 {
  p: number[]; s: number[]; color: number[]; mesh?: string;
  /** It blocks movers: a camera that keeps clear of walls (`eye wall=1`) stays in front of it. */
  wall?: boolean;
  /** Orientation as a quaternion (x, y, z, w) in the simulation's axes, turning the box about its centre. */
  q?: number[];
  /** A moving model's `clip` component, and when it is being looked at: an animation's time comes from the tick alone, so a replay draws the same frames. */
  clip?: import('../src/world.ts').Comp;
  tick?: number;
  hz?: number;
  /** A chain of its model reaching for a point (`ik`, see gltf.ts `Aim`). */
  aim?: import('./gltf.ts').Aim;
  /** It never changes (a tile): a renderer may keep what it worked out for it in `m`. */
  fixed?: boolean;
  m?: Float32Array;
  /** The part `paved` (`art` in a 3D scene): above 0 it stands still and is drawn as laid with slabs, one a unit from its corner. Another number has other slabs warmer. */
  paved?: number;
  /** A shader of the game's own (`shader`, the part `shaders`), and what it is given. */
  fx?: import('./shaderfiles.ts').Use;
}

/**
 * The six planes around what a view-projection matrix shows, four numbers each, for `seen`.
 * They are in the simulation's axes (y down). A matrix whose depth runs 0..1 gets the near
 * plane of one running -1..1, which lies a little nearer: nothing more is ever left out.
 */
export function planes(m: Float32Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let s = -1; s < 2; s += 2) out.push(m[3] + s * m[i], -m[7] - s * m[4 + i], m[11] + s * m[8 + i], m[15] + s * m[12 + i]);
  return out;
}

/**
 * Whether any of a box can be inside the planes: false only when all of it is outside one of
 * them, so leaving it out changes no pixel. A turned box is taken as the ball around it; a
 * model in a pose may reach out of its box and always counts.
 */
export function seen(pl: number[], b: Box3): boolean {
  if (b.clip) return true;
  // One a vertex() bends may reach out of its box too.
  /*shaders*/if (b.fx?.sh.vertex) return true;/*/shaders*/
  const x = b.s[0] / 2, y = b.s[1] / 2, z = b.s[2] / 2, r = b.q ? Math.hypot(x, y, z) : 0;
  for (let i = 0; i < 24; i += 4) {
    if (pl[i] * (b.p[0] + x) + pl[i + 1] * (b.p[1] + y) + pl[i + 2] * (b.p[2] + z) + pl[i + 3] + Math.abs(pl[i]) * (r || x) + Math.abs(pl[i + 1]) * (r || y) + Math.abs(pl[i + 2]) * (r || z) < 0) return false;
  }
  return true;
}

/**
 * What the last frame took, kept by a renderer that `play` runs (a built game has none): boxes
 * drawn in view, drawn into the shadow map only, and left out; instance bytes sent; the
 * renderer's time on the page's thread and, once `time` is set and the GPU can say, the GPU's
 * time for the frame's passes (-1 until then), both in milliseconds. `all`: leave nothing out.
 * `frames`: how many pictures the 3D view has had the renderer draw (one it kept is not counted).
 * `step`: the step of STEPS frames are drawn at. `fake`: a clock for tests, each frame drawn
 * reads this many milliseconds instead of the GPU's own.
 */
export interface Stats { drawn: number; shadow: number; culled: number; bytes: number; cpu: number; gpu: number; time?: boolean; all?: boolean; frames?: number; step?: number; fake?: number }

/**
 * A point light, in the simulation's axes; the color already carries its power. `a`: a spot's cone
 * (`light cone=`, the part `spot`; aimOf). `cast`: it throws shadows (`light shadow=1`, the part
 * `shade`), past `r` from its middle (its own box's half diagonal); `k`: where web/shade.ts put
 * them this frame (0 none, n + 1 six faces from layer n, -(n + 1) one).
 */
export interface Lamp { p: number[]; color: number[]; range: number; a?: number[]; cast?: number; r?: number; k?: number }
export const MAX_LAMPS = 32;
/*spot*/
/**
 * A spot's cone as the shader reads it (web/gpu.ts `reach`): its way, down (+y) as the turn `q`
 * (x, y, z, w) turns it, in the GPU's axes (y up), times k, then the cosine of half of `cone`
 * (degrees across) times k, where k = 1 / (cos of the inner half - cos of the half), the inner
 * cone being (1 - soft) of it. So dot(way from the lamp, a.xyz) - a.w is 0 on the cone's edge
 * and 1 where the soft edge ends. Not a spot (cone 0): 0, 0, 0, -1, which lights all round.
 */
export function aimOf(q: number[], cone: number, soft: number): number[] {
  const l = Math.hypot(...q) || 1, [x, y, z, w] = q.map((c) => c / l);
  return aimAt([2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], cone, soft);
}
/** The same for a spot shining along `d`, a unit way in the simulation's axes (y down): a model's own spot (the part `gltfx`). */
export function aimAt(d: number[], cone: number, soft: number): number[] {
  if (!(cone > 0)) return [0, 0, 0, -1];
  const h = (Math.min(cone, 179) * Math.PI) / 360, c = Math.cos(h), k = 1 / Math.max(Math.cos(h * (1 - Math.min(Math.max(soft, 0), 1))) - c, 1e-4);
  return [d[0] * k, -d[1] * k, d[2] * k, c * k];
}
/*/spot*/

/**
 * The 4x4 that takes the unit cube to a box: scaled to its size, turned about its centre,
 * moved to its place, and then the simulation's downward y turned to point up.
 */
export function boxMatrix(out: Float32Array, at: number, b: Box3): void {
  const [sx, sy, sz] = b.s;
  out.fill(0, at, at + 16);
  out[at + 15] = 1;
  if (!b.q) {
    out[at] = sx; out[at + 5] = -sy; out[at + 10] = sz;
    out[at + 12] = b.p[0]; out[at + 13] = -b.p[1]; out[at + 14] = b.p[2];
    return;
  }
  const l = Math.hypot(b.q[0], b.q[1], b.q[2], b.q[3]) || 1, x = b.q[0] / l, y = b.q[1] / l, z = b.q[2] / l, w = b.q[3] / l;
  C[0] = (1 - 2 * (y * y + z * z)) * sx; C[1] = 2 * (x * y + z * w) * sx; C[2] = 2 * (x * z - y * w) * sx;
  C[3] = 2 * (x * y - z * w) * sy; C[4] = (1 - 2 * (x * x + z * z)) * sy; C[5] = 2 * (y * z + x * w) * sy;
  C[6] = 2 * (x * z + y * w) * sz; C[7] = 2 * (y * z - x * w) * sz; C[8] = (1 - 2 * (x * x + y * y)) * sz;
  for (let i = 0; i < 3; i++) {
    out[at + i * 4] = C[i * 3]; out[at + i * 4 + 1] = -C[i * 3 + 1]; out[at + i * 4 + 2] = C[i * 3 + 2];
    // The cube's centre (0.5, 0.5, 0.5) has to land on the box's centre.
    out[at + 12 + i] = (b.p[i] + b.s[i] / 2 - (C[i] + C[3 + i] + C[6 + i]) / 2) * (i === 1 ? -1 : 1);
  }
}
// The three columns of a turned box, used again for every box.
const C: number[] = [];
export interface Renderer3 {
  /** Which backend draws: 'webgl2' or 'webgpu'. */
  name: string;
  /** `eye`: where the camera is, then the distance the fade to the sky reaches (`sky fog`). `lamps` are drawn by WebGPU only. `sky`: its color, then how bright the day is (1 as a rule); sky[8]: the sun's shadow maps (`sky cascades`), sky[9]: the most lamps (`sky lamps`), sky[10]: the pixels a level of detail may be off by (`sky lod`), all WebGPU only. `same`: the boxes are, one for one, as they were at the draw before. */
  draw(boxes: Box3[], eye: number[], target: number[], fovDeg: number, lamps: Lamp[], sky: number[], same?: boolean): void;
  /** Register OBJ text under a name, or triangles as `parseObj` gives them; boxes that ask for it are drawn as that mesh, fitted to their box. */
  addMesh(name: string, obj: string | Float32Array): void;
  /** The family of compressed textures the GPU samples (`sky vram`, src/vram.ts): 'bc', 'etc2', or '' for none. */
  vram?: string;
  /** Register a glTF model under a name, like addMesh. Resolves when its textures are ready. A part with a band is a level of detail (`sky lod`, web/gltf.ts `addLevels`): a box takes the level whose error comes to fewer pixels than a frame's sky[10]. Only WebGPU has it. */
  addModel?(name: string, model: import('./gltf.ts').Model): Promise<void>;
  /** Light all around from an environment map (`sky env`, a PNG made by scripts/envmap.ts), for metallic-roughness materials, and (`show`, unless `sky backdrop=0`) behind everything. Only WebGPU has it. */
  environment?(png: Uint8Array, show?: boolean): Promise<void>;
  /** Post effects (`sky bloom`, `sky ao`, `sky taa`, the part web/post.ts): from then on, a frame whose sky[4] is above 0 glows where its light is above 1, one whose sky[5] is darkens where surfaces close in, and one whose sky[6] is draws that share of the pixels and rebuilds the rest over frames. Only WebGPU has them. */
  bloom?(part: typeof import('./post.ts')): void;
  /** Cascaded sun shadows (`sky cascades`, the part web/cascade.ts): from then on, a frame whose sky[8] is 2 to 4 draws the sun's shadow in that many maps. Only WebGPU has them. */
  cascades?(part: typeof import('./cascade.ts')): void;
  /** Clustered lighting (`sky lamps`, the part web/cluster.ts): from then on the lamps are put in cells of the view and a pixel adds those of its cell; a frame whose sky[9] is above 0 lights with that many (at most 1024), nearest what the camera looks at, otherwise with as many as before. Only WebGPU has it. */
  clusters?(part: typeof import('./cluster.ts')): void;
  /** Lamps' shadows (`light shadow=1`, the part web/shade.ts): from then on the lamps that ask cast shadows, at most CASTERS, nearest what the camera looks at. Only WebGPU has them. */
  shade?(part: typeof import('./shade.ts')): void;
  /** Words and pictures in the scene (the part web/sign.ts): what the next frame draws of them, after everything solid. */
  signs?(part: typeof import('./sign.ts'), quads: import('./sign.ts').Quads): void;
  /** GPU culling (`sky cull`, the part web/cull.ts): from then on every box's instance is sent when the boxes change, and a compute pass picks those the camera and the sun's maps take each frame, drawn by indirect draws. Not while temporal upscaling is on. Only WebGPU has it. */
  cull?(part: typeof import('./cull.ts')): void;
  /** Shaders the game writes (`shader`, the part web/shader3.ts): from then on boxes with `fx` are drawn by theirs, and `now`, on what comes back, says the frame's time, sky and whole-view shaders. */
  shaders?(part: typeof import('./shader3.ts')): { now: import('./shader3.ts').Now };
  /** True while a picture that stands would still change if drawn again (temporal upscaling settling after the camera stops). */
  more?(): boolean | undefined;
  /** The last frame's pixels (RGBA, top row first), for a renderer whose canvas cannot simply be read. `live`: drawn as the next frame, not as a picture that settles (see makeRendererGpu). */
  read?(live?: boolean): Promise<{ width: number; height: number; rgba: Uint8ClampedArray } | null>;
  stats?: Stats;
}

export const SUN = [0.45, 0.8, 0.4];
export const SHADOW_SIZE = 2048;

/**
 * The graphics settings a WebGPU frame is drawn at (N10), best first: the share of the canvas's
 * device pixels drawn (the page scales the picture up to fill the canvas) and the sun's shadow map size.
 */
export const STEPS = [[1, SHADOW_SIZE], [1, 1024], [0.75, 1024], [0.75, 512], [0.5, 512]];
/**
 * Which step is drawn follows what the GPU's clock says the frame's passes took, by this rule
 * and nothing else (not the CPU's time, not the frame rate):
 * - readings are taken WINDOW at a time, and the SETTLE after a change are dropped (they can be of frames drawn before it);
 * - the middle reading of a window over BUDGET ms: one step down, and the step left is held for RETRY windows;
 * - under BUDGET / 2: one step up, to a step not held.
 * `fixed`: the step never changes (the pictures checks take, and `?quality=N`).
 */
export const TUNE = { BUDGET: 8, WINDOW: 30, SETTLE: 5, RETRY: 8 };
export interface Quality { step: number; fixed: boolean; seen: number[]; skip: number; windows: number; held: number[] }
export const quality = (step = 0, fixed = false): Quality => ({ step, fixed, seen: [], skip: 0, windows: 0, held: STEPS.map(() => 0) });
/** One reading in milliseconds; true when the step changes with it. */
export function tune(q: Quality, ms: number): boolean {
  if (q.fixed || q.skip-- > 0) return false;
  q.seen.push(ms);
  if (q.seen.length < TUNE.WINDOW) return false;
  const mid = q.seen.sort((a, b) => a - b)[TUNE.WINDOW >> 1], was = q.step;
  q.seen.length = 0;
  q.windows++;
  if (mid > TUNE.BUDGET && was < STEPS.length - 1) q.held[q.step++] = q.windows + TUNE.RETRY;
  else if (mid < TUNE.BUDGET / 2 && was > 0 && q.windows >= q.held[was - 1]) q.step--;
  if (q.step === was) return false;
  q.skip = TUNE.SETTLE;
  return true;
}

/**
 * A frame's camera, worked out in one place so that both renderers draw the same picture.
 * With y flipped so that "up" looks up: the eye (then its fog distance), the way to the sun,
 * the sun's matrix and the view's. The sun's box is centred on what the camera looks at, wide
 * enough for the area around it. `zero`: clip depth runs 0..1 (WebGPU), not -1..1.
 */
export function frameOf(eye: number[], target: number[], fovDeg: number, aspect: number, zero?: boolean): [number[], number[], Float32Array, Float32Array] {
  const t = [target[0], -target[1], target[2]], e = [eye[0], -eye[1], eye[2], eye[3]], sun = norm(SUN);
  const reach = Math.max(14, Math.hypot(...sub(e, t)) * 1.6);
  return [e, sun, mul((zero ? ortho01 : ortho)(reach, 0.1, reach * 4), lookAt([t[0] + sun[0] * reach * 2, t[1] + sun[1] * reach * 2, t[2] + sun[2] * reach * 2], t)), mul((zero ? perspective01 : perspective)(fovDeg, aspect, 0.1, 200), lookAt(e, t))];
}

/**
 * Match a canvas to the size the page shows it at, in device pixels (never none), and return that size.
 * `scale`: that share of them (a step of STEPS).
 */
export function fit(canvas: HTMLCanvasElement, scale = 1): number[] {
  const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((n) => Math.max(1, Math.round(n * (window.devicePixelRatio || 1) * scale)));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return [w, h];
}
