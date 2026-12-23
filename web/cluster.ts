// Clustered lighting (`sky lamps`), a part: shipped only to a game whose sky asks for it, and
// loaded by the 3D view when one does. Without it the WebGPU renderer lights each pixel with the
// 32 lamps nearest what the camera looks at, all of them, from the frame's uniform buffer. With it
// the view is cut into cells (16 across, 9 up, 24 slices of distance from the eye, nearer ones
// thinner), each lamp is put in every cell its reach can touch, and a pixel adds only the lamps of
// its own cell: so a scene can have hundreds of lamps and a pixel still pays for a few.
//
// The cells are filled on the CPU each frame (`bin`, made without a GPU so that a test can hold it)
// and read by the main shader from storage buffers (`clustered`). The way is the one of three.js's
// ClusteredLighting and of id Tech's clustered forward shading; the code is this engine's.
import { MAX_LAMPS } from './mesh.ts';
import type { Lamp } from './mesh.ts';

/** Cells across, up, and in distance from the eye. */
export const GRID = [16, 9, 24];
/** The first slice ends this far from the eye; nearer pixels are in it too. */
export const NEAR = 1;
/** The most lamps a frame lights with (`sky lamps`, at most this). */
export const MOST = 1024;

/** The cell's slice for a distance `w` from the eye, with `scale` = slices / ln(far / NEAR). The shader's `cellOf` is the same. */
const slice = (w: number, scale: number): number => Math.log(Math.max(w, 1e-6) / NEAR) * scale;
const clamp = (x: number, top: number): number => Math.min(Math.max(Math.floor(x), 0), top);

/**
 * The frame's lamps in cells. `lamps` in the world's coordinates (y down); `vp` the camera's
 * matrix (column-major, the GPU's coordinates, y up), whose fourth row gives the distance from the
 * eye; `far` where the slices end (the fog's reach); `cap` the most lamps (the ones nearest
 * `target` count). Returns the lamps as the shader reads them (position, range, color and where its
 * shadow is, 8 floats each; 12 with a spot's cone, the part `spot`, as web/gpu.ts packs the frame's),
 * each cell's first entry and count in `picks`, the scale of the slices, and `picks`.
 * A cell holds a lamp when the box around the lamp's ball, seen from the camera, overlaps the
 * cell; a little more round each edge, so that a pixel the GPU puts in the next cell over is still lit.
 */
export function bin(lamps: Lamp[], vp: ArrayLike<number>, far: number, cap: number, target: number[]) {
  const off = (l: Lamp): number => Math.hypot(l.p[0] - target[0], l.p[1] - target[1], l.p[2] - target[2]);
  const used = lamps.length > cap ? [...lamps].sort((a, b) => off(a) - off(b)).slice(0, cap) : lamps;
  const [X, Y, Z] = GRID, scale = Z / Math.log(Math.max(far, NEAR * 2) / NEAR);
  const lights = new Float32Array(Math.max(used.length, 1) * 8/*spot*/ * 1.5/*/spot*/), cells = new Uint32Array(X * Y * Z * 2);
  const spans: number[][] = [];
  used.forEach((l, n) => {
    const p = [l.p[0], -l.p[1], l.p[2]], r = l.range;
    lights.set([...p, r, ...l.color, /*shade*/l.k ||/*/shade*/ 0/*spot*/, ...(l.a ?? [0, 0, 0, -1])/*/spot*/], n * 8/*spot*/ * 1.5/*/spot*/);
    const w = (q: number[]): number => vp[3] * q[0] + vp[7] * q[1] + vp[11] * q[2] + vp[15];
    const near = w(p) - r, farthest = w(p) + r;
    if (farthest <= 0) return;
    // Across and up: the corners of the box around the ball, seen from the camera; all of the view if one is behind the eye.
    let x0 = 0, x1 = X - 1, y0 = 0, y1 = Y - 1;
    if (near > 1e-4) {
      let lx = Infinity, hx = -Infinity, ly = Infinity, hy = -Infinity;
      for (let c = 0; c < 8; c++) {
        const q = [p[0] + (c & 1 ? r : -r), p[1] + (c & 2 ? r : -r), p[2] + (c & 4 ? r : -r)], d = w(q);
        const x = (vp[0] * q[0] + vp[4] * q[1] + vp[8] * q[2] + vp[12]) / d, y = (vp[1] * q[0] + vp[5] * q[1] + vp[9] * q[2] + vp[13]) / d;
        lx = Math.min(lx, x); hx = Math.max(hx, x); ly = Math.min(ly, y); hy = Math.max(hy, y);
      }
      if (hx < -1 || lx > 1 || hy < -1 || ly > 1) return;
      x0 = clamp((lx * 0.5 + 0.5) * X - 0.01, X - 1); x1 = clamp((hx * 0.5 + 0.5) * X + 0.01, X - 1);
      y0 = clamp((ly * 0.5 + 0.5) * Y - 0.01, Y - 1); y1 = clamp((hy * 0.5 + 0.5) * Y + 0.01, Y - 1);
    }
    const z0 = clamp(slice(near, scale) - 0.01, Z - 1), z1 = clamp(slice(farthest, scale) + 0.01, Z - 1);
    spans.push([n, x0, x1, y0, y1, z0, z1]);
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[((z * Y + y) * X + x) * 2 + 1]++;
  });
  let total = 0;
  for (let c = 0; c < X * Y * Z; c++) { cells[c * 2] = total; total += cells[c * 2 + 1]; cells[c * 2 + 1] = 0; }
  const picks = new Uint32Array(Math.max(total, 1));
  for (const [n, x0, x1, y0, y1, z0, z1] of spans) {
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = ((z * Y + y) * X + x) * 2;
      picks[cells[c] + cells[c + 1]++] = n;
    }
  }
  return { lights, cells, picks, scale, count: used.length };
}

/** The renderer's main shader made to read the lamps of the pixel's cell; it says so if it no longer has what it changes. */
export function clustered(main: string): string {
  const loop = 'for (var i = 0u; i < u32(frame.count.x); i++) {';
  if (main.split(loop).length !== 3 || main.split('frame.lamps[i]').length !== 5) throw new Error('cluster: the main shader no longer has its two loops over frame.lamps');
  const [X, Y, Z] = GRID;
  return `${main.replaceAll(loop, 'let cell = cells[cellOf(f.world)];\n    for (var j = 0u; j < cell.y; j++) { let i = picks[cell.x + j];').replaceAll('frame.lamps[i]', 'lights[i]')}
@group(2) @binding(0) var<storage> lights: array<Lamp>;
@group(2) @binding(1) var<storage> cells: array<vec2u>;
@group(2) @binding(2) var<storage> picks: array<u32>;
@group(2) @binding(3) var<uniform> grid: vec4f;
fn cellOf(p: vec3f) -> u32 {
  let c = frame.vp * vec4f(p, 1.0);
  let t = vec2u(clamp((c.xy / c.w * 0.5 + 0.5) * vec2f(${X}.0, ${Y}.0), vec2f(0.0), vec2f(${X - 1}.0, ${Y - 1}.0)));
  let z = u32(clamp(log(max(c.w, 1e-6) / ${NEAR}.0) * grid.x, 0.0, ${Z - 1}.0));
  return (z * ${Y}u + t.y) * ${X}u + t.x;
}
`;
}

/**
 * The part in the renderer. `desc`: the main pipeline's description, which it changes to the
 * clustered shader and a layout with the cells' group (2) after `groups`; `main` the main shader.
 * The post part (web/post.ts) makes its main pipelines from `desc.code`, the clustered shader.
 * Returns what the main pass calls before it draws: with the camera matrix `vp`, the eye `e` (the
 * fog's reach in e[3]), what the camera looks at, the lamps and the sky (sky[9] the most lamps,
 * `sky lamps`; 0 for as many as without the part), it fills the cells and binds them.
 */
export function makeClusters(device: any, desc: any, main: string, groups: any[]) {
  const code = clustered(main), module = device.createShaderModule({ code });
  const kind = (k: object): object => ({ buffer: k });
  const layout = device.createBindGroupLayout({ entries: [kind({ type: 'read-only-storage' }), kind({ type: 'read-only-storage' }), kind({ type: 'read-only-storage' }), kind({})].map((k, binding) => ({ binding, visibility: 2, ...k })) });
  desc.layout = device.createPipelineLayout({ bindGroupLayouts: [...groups, layout] });
  desc.vertex = { ...desc.vertex, module };
  desc.fragment = { ...desc.fragment, module };
  desc.code = code;
  desc.cells = layout;
  const USAGE = (globalThis as any).GPUBufferUsage;
  const make = (size: number, usage = USAGE.STORAGE): any => device.createBuffer({ size, usage: usage | USAGE.COPY_DST });
  // The buffers grow (to a power of two) when a frame needs more; the bind group is made again then.
  const buffers = [make(32), make(GRID[0] * GRID[1] * GRID[2] * 8), make(4), make(16, USAGE.UNIFORM)];
  let bound: any;
  const draw = (pass: any, vp: ArrayLike<number>, e: number[], target: number[], lamps: Lamp[], sky: number[]): void => {
    const b = bin(lamps, vp, e[3], Math.min(sky[9] || MAX_LAMPS, MOST), target);
    [b.lights, b.cells, b.picks, new Float32Array([b.scale, 0, 0, 0])].forEach((data, i) => {
      if (buffers[i].size < data.byteLength) {
        buffers[i].destroy();
        buffers[i] = make(2 ** Math.ceil(Math.log2(data.byteLength)));
        bound = undefined;
      }
      device.queue.writeBuffer(buffers[i], 0, data);
    });
    bound ??= device.createBindGroup({ layout, entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer } })) });
    pass.setBindGroup(2, bound);
  };
  return draw;
}
