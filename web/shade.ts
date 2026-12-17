// Lamps' shadows (`light shadow=1`), a part: shipped only to a game where some light asks for
// them, and loaded by the 3D view when one does. Before the picture the WebGPU renderer draws
// what each lamp that casts sees into layers of one depth map: the six faces of a cube round a
// lamp that shines all round, one layer for a spot no wider than WIDEST. The main shader
// (web/gpu.ts, `shadowed`) takes a pixel's layer by the way from the lamp to it, the face that
// way crosses, and compares there; the comparing sampler's filter gives a 2x2 soft edge.
// The way is the one of three.js's and Godot's omni and spot shadows; the code is this engine's.
import { lookAt, mul, perspective01 } from './mesh.ts';
import type { Lamp } from './mesh.ts';

/** The most lamps that cast in a frame, a layer's size in texels, and the layers there are room for (a cube's six for each). web/gpu.ts reads LAYERS matrices. */
export const CASTERS = 4, SIZE = 512, LAYERS = CASTERS * 6;
/** A spot wider than this, in degrees across, casts as a lamp that shines all round: one map would see too little of it. */
export const WIDEST = 120;
// The faces of a cube, in the GPU's axes (y up), in the order the shader numbers them: +x, -x, +y, -y, +z, -z.
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** The lamps that cast this frame: those that ask (`cast`), nearest `target` first and in the order given among equals, at most `cap`. Only the picture reads it. */
export function casters(lamps: Lamp[], target: number[], cap = CASTERS): Lamp[] {
  const off = (l: Lamp): number => Math.hypot(l.p[0] - target[0], l.p[1] - target[1], l.p[2] - target[2]);
  return lamps.filter((l) => l.cast).sort((a, b) => off(a) - off(b)).slice(0, cap);
}

/**
 * A lamp's matrices (the GPU's axes, depth 0..1), from just past its own box (`r`, so that the box
 * the lamp sits in does not hide it) out to its reach: for a spot no wider than WIDEST one, as wide
 * as its cone, along its way; otherwise the six faces of the cube round it, 90 degrees each.
 */
export function views(l: Lamp): Float32Array[] {
  const p = [l.p[0], -l.p[1], l.p[2]], near = Math.max((l.r ?? 0) * 1.01, 0.05), a = l.a ?? [0, 0, 0, -1], k = Math.hypot(a[0], a[1], a[2]);
  const wide = k ? (Math.acos(Math.min(a[3] / k, 1)) * 360) / Math.PI : 360;
  const look = (d: number[], fov: number): Float32Array => mul(perspective01(fov, 1, near, Math.max(l.range, near * 2)), lookAt(p, p.map((v, i) => v + d[i])));
  return wide <= WIDEST ? [look(a, wide)] : FACES.map((d) => look(d, 90));
}

/** The renderer's shadow shader (`depth`) made to draw with the matrix of the layer bound at group 0; it says so if it no longer has what it changes. */
export function lampDepth(depth: string): string {
  const frame = '@group(0) @binding(0) var<uniform> frame: Frame;';
  if (!depth.includes(frame) || !depth.includes('frame.light[0] *')) throw new Error('shade: the shadow shader no longer has frame.light[0]');
  return depth.replace(frame, `@group(0) @binding(0) var<uniform> views: array<mat4x4f, ${LAYERS}>;\n@group(0) @binding(1) var<uniform> layer: u32;`).replace('frame.light[0] *', 'views[layer] *');
}

/**
 * The part in the renderer. `desc`: its shadow pipeline's description, `depth` its shader. `map`
 * (the layers) and `buffer` (their matrices) are what the main shader reads. Each frame `frame`
 * picks the lamps that cast, puts in each one's `k` where its layers are (and 0 in the others'),
 * and returns the layers' matrices, `moved` while they are not those of the frame before; `run`
 * then draws each layer, with `draw` given the layer's number to leave out what it does not see.
 */
export function makeShade(device: any, desc: any, depth: string) {
  const pipeline = device.createRenderPipeline({
    ...desc, vertex: { ...desc.vertex, module: device.createShaderModule({ code: lampDepth(depth) }) },
    // Steep surfaces, seen edge on by a lamp, are pushed back further, so that they do not shadow themselves.
    depthStencil: { ...desc.depthStencil, depthBiasSlopeScale: 2 },
  });
  const USAGE = (globalThis as any).GPUBufferUsage, uniform = (size: number): any => device.createBuffer({ size, usage: USAGE.UNIFORM | USAGE.COPY_DST });
  const map = device.createTexture({ size: [SIZE, SIZE, LAYERS], format: 'depth32float', usage: (globalThis as any).GPUTextureUsage.RENDER_ATTACHMENT | (globalThis as any).GPUTextureUsage.TEXTURE_BINDING });
  const buffer = uniform(LAYERS * 64), data = new Float32Array(LAYERS * 16);
  const bound = Array.from({ length: LAYERS }, (_, n) => {
    const at = uniform(16);
    device.queue.writeBuffer(at, 0, new Uint32Array([n, 0, 0, 0]));
    return [map.createView({ dimension: '2d', baseArrayLayer: n, arrayLayerCount: 1 }), device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer } }, { binding: 1, resource: { buffer: at } }] })];
  });
  let used: Float32Array[] = [];
  const part = {
    map, buffer, moved: false,
    frame(lamps: Lamp[], target: number[]): Float32Array[] {
      const was = used;
      used = [];
      for (const l of lamps) l.k = 0;
      for (const l of casters(lamps, target)) {
        const m = views(l);
        l.k = (m.length > 1 ? 1 : -1) * (used.length + 1);
        used.push(...m);
      }
      part.moved = used.length !== was.length || used.some((m, n) => m.some((x, i) => x !== was[n][i]));
      used.forEach((m, n) => data.set(m, n * 16));
      device.queue.writeBuffer(buffer, 0, data);
      return used;
    },
    run(encoder: any, draw: (pass: any, n: number) => void): void {
      used.forEach((_, n) => {
        const pass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: bound[n][0], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bound[n][1]);
        draw(pass, n);
        pass.end();
      });
    },
  };
  return part;
}
