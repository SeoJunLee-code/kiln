// Cascaded sun shadows (`sky cascades`), a part: shipped only to a game whose sky asks for them,
// and loaded by the 3D view when one does. The WebGPU renderer draws each matrix into its own
// layer of the shadow map and picks the layer by a point's distance from the eye.
import { cross, dot, lookAt, mul, norm, ortho01, SUN, sub } from './mesh.ts';

/**
 * The sun's matrices for `n` cascades (`sky cascades`), with `e` and `t` as frameOf has them.
 * The view, out to the fog's reach `e[3]` (at most 200), is cut by distance from the eye into n
 * pieces, near ones short (half by ratio, half evenly); each matrix's box holds the ball around
 * its piece, whose centre goes to a whole texel of a `size` map so that a camera that moves or
 * turns does not make shadow edges crawl. Returns each piece's far end and the matrices, nearest first.
 */
export function cascades(e: number[], t: number[], fovDeg: number, aspect: number, n: number, size: number): [number[], Float32Array[]] {
  const sun = norm(SUN), f = norm(sub(t, e)), last = Math.min(e[3], 200), reach = Math.max(14, Math.hypot(...sub(e, t)) * 1.6);
  const c = Math.cos(Math.atan(Math.tan((fovDeg * Math.PI) / 360) * Math.hypot(1, aspect)));
  const r = norm(cross(sun, [0, 1, 0])), u = cross(r, sun);
  const far: number[] = [], out: Float32Array[] = [];
  for (let i = 1, a = 0; i <= n; i++) {
    const b = (last ** (i / n) + (last * i) / n) / 2;
    // The ball around the piece from a to b: its centre on the view's axis, equally far from the
    // piece's two outer corners, or the middle of its far ones where that lies nearer.
    const m = Math.min((a + b) / (2 * c), b * c), half = Math.sqrt(b * b + m * m - 2 * b * m * c);
    const texel = (2 * half) / size, mid = e.map((v, k) => v + f[k] * m);
    const dr = Math.round(dot(mid, r) / texel) * texel - dot(mid, r), du = Math.round(dot(mid, u) / texel) * texel - dot(mid, u);
    const p = [0, 1, 2].map((k) => mid[k] + r[k] * dr + u[k] * du);
    // Its depth: the ball, and above it as far as frameOf's box reaches above what the camera looks at, for what throws a shadow into it.
    out.push(mul(ortho01(half, 0.1, reach * 2 + half * 2), lookAt(p.map((v, k) => v + sun[k] * (reach * 2 + half)), p)));
    far.push(b);
    a = b;
  }
  return [far, out];
}

/** The renderer's shadow shader (`depth`) made to draw the sun's matrix of the layer bound at group 1; it says so if it no longer has the line it changes. */
export function layeredDepth(depth: string): string {
  if (!depth.includes('frame.light[0] *')) throw new Error('cascade: the shadow shader no longer has frame.light[0]');
  return depth.replace('frame.light[0] *', 'frame.light[layer] *').replace('@vertex', '@group(1) @binding(0) var<uniform> layer: u32;\n@vertex');
}

/**
 * The shadow pass with cascades. `desc`: the renderer's shadow pipeline's description, `depth`
 * its shader, `frame` the frame's buffer. The pass it returns draws `n` cascades, each into its
 * layer of `map` (the clock's write, if any, on the first), with `draw` drawing the instances.
 */
export function makeLayers(device: any, desc: any, depth: string, frame: any) {
  const pipeline = device.createRenderPipeline({ ...desc, vertex: { ...desc.vertex, module: device.createShaderModule({ code: layeredDepth(depth) }) } });
  const bind = (group: number, buffer: any): any => device.createBindGroup({ layout: pipeline.getBindGroupLayout(group), entries: [{ binding: 0, resource: { buffer } }] });
  const frameBind = bind(0, frame);
  const layers = [0, 1, 2, 3].map((n) => {
    const buffer = device.createBuffer({ size: 16, usage: (globalThis as any).GPUBufferUsage.UNIFORM | (globalThis as any).GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, new Uint32Array([n, 0, 0, 0]));
    return bind(1, buffer);
  });
  return (encoder: any, map: any, n: number, timestampWrites: any, draw: (pass: any) => void): void => {
    for (let i = 0; i < n; i++) {
      const pass = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: map.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 }), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
        timestampWrites: i ? undefined : timestampWrites,
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, frameBind);
      pass.setBindGroup(1, layers[i]);
      draw(pass);
      pass.end();
    }
  };
}
