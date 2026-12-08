// GPU culling (`sky cull`), a part: shipped only to a game whose sky asks for it, and loaded by
// the 3D view when one does. Without it the WebGPU renderer tests every box against the view and
// the sun's box on the CPU and sends the instances of those it keeps, again each time the camera
// moves. With it every box's instance is sent once, when the boxes change, and a compute shader
// picks, each frame, the ones the camera sees (for the picture) and the ones the sun's maps take
// (for the shadow), writing each list where the mesh's draw reads it and the number of instances
// into the arguments of an indirect draw. Moving the camera then costs the CPU nothing per box.
//
// The lists keep the order of the boxes, as the CPU's do: two boxes at the same depth are drawn in
// the same order whichever way they were picked, so the picture is the same to the pixel. That is
// why it is three steps and not one atomic counter: count each run of up to 256 instances (a
// chunk, never across two meshes), add up each mesh's chunks in order, then place each instance
// at its mesh's start + its chunk's start + the ones before it in the chunk.
//
// The instance at the start of a mesh's list is reached by binding the list at that offset, so the
// optional feature `indirect-first-instance` is not needed. A part of the renderer that numbers
// instances itself (temporal upscaling's matrices of the frame before) cannot follow the lists:
// while it is on the renderer culls on the CPU.
//
// A frame in which a box changed still has the CPU put every box's instance in the array (a fixed
// box's is kept, so that is a copy), but only the run of it that differs from what was sent goes
// to the GPU, and the tables only when the meshes' runs changed: a walker among thousands of tiles
// sends its own instance.
//
// A model's levels of detail (`sky lod`, src/lod.ts) are meshes of their own, each with the band of
// distances it is drawn at (its `band`, as a share of the box's size, see web/gpu.ts): every box
// is in each level's list, and the shader leaves it out of those whose band it is not in, by the
// same sum as the CPU.

/** Instances per chunk: one workgroup each. */
export const CHUNK = 256;
/** Floats in an instance (web/gpu.ts): a 4x4 transform and a color. */
const FLOATS = 20;
/** Frustums: the view, then the sun's (one, or up to four cascades). */
const FRUSTUMS = 5;

/** What the part reads of one of the renderer's meshes: vertices, where its instances start, its boxes (those in view, then those only the shadow takes), and for a level of detail its band. */
export interface Run { count: number; first: number; seen: { clip?: unknown }[]; dark: { clip?: unknown }[]; band?: number[] }

/**
 * The tables the shader works from, for meshes `order` whose instances run from each `first`.
 * `table`: four numbers per chunk (first instance, end, mesh, the mesh's first instance), then
 * per mesh its first chunk, how many, and its band's two ends as floats (0 0 without); `keep`: a bit per instance that is always drawn (a model
 * in a pose may reach out of its box); `args`: per mesh the indirect draws of the picture and of
 * the shadow, the counts left for the shader.
 */
export function tables(order: Run[]): { table: Uint32Array; keep: Uint32Array; args: Uint32Array; chunks: number; total: number } {
  const spans: number[] = [], heads: number[] = [];
  let total = 0;
  order.forEach((mesh, k) => {
    const boxes = [...mesh.seen, ...mesh.dark];
    heads.push(spans.length / 4, Math.ceil(boxes.length / CHUNK), ...new Uint32Array(new Float32Array(mesh.band ?? [0, 0]).buffer));
    for (let at = 0; at < boxes.length; at += CHUNK) spans.push(mesh.first + at, mesh.first + Math.min(at + CHUNK, boxes.length), k, mesh.first);
    total = Math.max(total, mesh.first + boxes.length);
  });
  const keep = new Uint32Array(Math.ceil(total / 32) || 1), args = new Uint32Array(order.length * 8 || 8);
  order.forEach((mesh, k) => {
    [...mesh.seen, ...mesh.dark].forEach((b, i) => { if (b.clip) keep[(mesh.first + i) >> 5] |= 1 << ((mesh.first + i) & 31); });
    args[k * 8] = args[k * 8 + 4] = mesh.count;
  });
  return { table: new Uint32Array([...spans, ...heads]), keep, args, chunks: spans.length / 4, total };
}

// The three steps. Planes are in the simulation's axes (y down, see `planes` in web/mesh.ts), the
// instances in the GPU's (y up); a box is the cube its matrix turns, tested by the box around that.
export const SIFT = /*shader*/ `
struct View { planes: array<vec4f, ${FRUSTUMS * 6}>, n: vec4u, eye: vec4f };
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var<storage> inst: array<f32>;
@group(0) @binding(2) var<storage> table: array<vec4u>;
@group(0) @binding(3) var<storage> keep: array<u32>;
@group(0) @binding(4) var<storage, read_write> sums: array<vec2u>;
@group(0) @binding(5) var<storage, read_write> args: array<u32>;
@group(0) @binding(6) var<storage, read_write> lit: array<f32>;
@group(0) @binding(7) var<storage, read_write> dark: array<f32>;
var<workgroup> part: array<vec2u, ${CHUNK}>;

struct Box { mid: vec3f, half: vec3f, r: f32 };

fn inside(o: Box, k: u32) -> bool {
  for (var j = 0u; j < 6u; j++) {
    let p = view.planes[k * 6u + j] * vec4f(1.0, -1.0, 1.0, 1.0);
    if (dot(p.xyz, o.mid) + p.w + dot(abs(p.xyz), o.half) < 0.0) { return false; }
  }
  return true;
}

fn flags(c: vec4u, l: u32) -> vec2u {
  let i = c.x + l;
  if (i >= c.y) { return vec2u(0u); }
  let b = i * ${FLOATS}u;
  let x = vec3f(inst[b], inst[b + 1u], inst[b + 2u]);
  let y = vec3f(inst[b + 4u], inst[b + 5u], inst[b + 6u]);
  let z = vec3f(inst[b + 8u], inst[b + 9u], inst[b + 10u]);
  let o = Box(vec3f(inst[b + 12u], inst[b + 13u], inst[b + 14u]) + (x + y + z) * 0.5, (abs(x) + abs(y) + abs(z)) * 0.5, dot(x, x) + dot(y, y) + dot(z, z));
  let band = bitcast<vec2f>(table[view.n.z + c.z].zw);
  let d = o.mid - view.eye.xyz;
  let t = dot(d, d) * view.eye.w;
  if (band.y > 0.0 && (t < o.r * band.x || t >= o.r * band.y)) { return vec2u(0u); }
  let v = ((keep[i >> 5u] >> (i & 31u)) & 1u) != 0u || inside(o, 0u);
  var s = v;
  for (var k = 1u; k < view.n.x && !s; k++) { s = inside(o, k); }
  return vec2u(u32(v), u32(s));
}

@compute @workgroup_size(${CHUNK}) fn count(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  part[l] = flags(table[w.x], l);
  workgroupBarrier();
  for (var d = ${CHUNK / 2}u; d > 0u; d >>= 1u) {
    if (l < d) { part[l] += part[l + d]; }
    workgroupBarrier();
  }
  if (l == 0u) { sums[w.x] = part[0]; }
}

@compute @workgroup_size(64) fn scan(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= view.n.y) { return; }
  let m = table[view.n.z + g.x];
  var t = vec2u(0u);
  for (var c = m.x; c < m.x + m.y; c++) {
    let s = sums[c];
    sums[c] = t;
    t += s;
  }
  args[g.x * 8u + 1u] = t.x;
  args[g.x * 8u + 5u] = t.y;
}

@compute @workgroup_size(${CHUNK}) fn place(@builtin(workgroup_id) w: vec3u, @builtin(local_invocation_index) l: u32) {
  let c = table[w.x];
  let f = flags(c, l);
  part[l] = f;
  workgroupBarrier();
  for (var d = 1u; d < ${CHUNK}u; d <<= 1u) {
    var t = vec2u(0u);
    if (l >= d) { t = part[l - d]; }
    workgroupBarrier();
    part[l] += t;
    workgroupBarrier();
  }
  let at = (c.w + sums[w.x] + part[l] - f) * ${FLOATS}u;
  let i = (c.x + l) * ${FLOATS}u;
  for (var j = 0u; j < ${FLOATS}u; j++) {
    if (f.x == 1u) { lit[at.x + j] = inst[i + j]; }
    if (f.y == 1u) { dark[at.y + j] = inst[i + j]; }
  }
}
`;

/** The two arrays are the same. */
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * The part in the renderer. `fill`: the instances were built again (every box as if in view, in
 * the meshes' `order`), the first `floats` numbers of `data`, for `instances`, a buffer the shader may
 * read, at the renderer's `build`-th build of them: the part sends what changed. `run`: before the frame's
 * passes, pick with the planes of each frustum (the view's first, then the sun's), the GPU's clock
 * started by the compute pass when `clock` is given, and the levels of detail by `eye`: where the
 * camera is (the GPU's axes) and what a squared distance is multiplied by (web/gpu.ts). `draw`: in a pass, a mesh's instances of the
 * picture (`shaded`) or of the shadow, its vertex buffer already bound.
 */
export function makeCull(device: any) {
  const USAGE = (globalThis as any).GPUBufferUsage;
  const module = device.createShaderModule({ code: SIFT });
  const kind = (type: string): object => ({ buffer: { type } });
  const layout = device.createBindGroupLayout({
    entries: [kind('uniform'), kind('read-only-storage'), kind('read-only-storage'), kind('read-only-storage'), kind('storage'), kind('storage'), kind('storage'), kind('storage')]
      .map((k, binding) => ({ binding, visibility: 4, ...k })),
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const [count, scan, put] = ['count', 'scan', 'place'].map((entryPoint) => device.createComputePipeline({ layout: pipelineLayout, compute: { module, entryPoint } }));
  const view = new Float32Array(FRUSTUMS * 24 + 8), n = new Uint32Array(view.buffer, FRUSTUMS * 96, 4);
  const S = USAGE.STORAGE | USAGE.COPY_DST;
  // table, keep, sums, args, the picture's list, the shadow's: they grow (to a power of two) when the boxes need more.
  const uses = [S, S, S, S | USAGE.INDIRECT, S | USAGE.VERTEX, S | USAGE.VERTEX];
  const buffers = [device.createBuffer({ size: view.byteLength, usage: USAGE.UNIFORM | USAGE.COPY_DST }), ...uses.map((usage) => device.createBuffer({ size: 16, usage }))];
  // Each mesh's place in the order of the last fill; what was sent of the instances and the tables.
  let bound: any, input: any, chunks = 0, place = new Map<Run, number>(), sent = new Float32Array(0), was: Uint32Array[] = [], built = -1;
  const room = (i: number, bytes: number): void => {
    if (buffers[i].size >= bytes) return;
    buffers[i].destroy();
    buffers[i] = device.createBuffer({ size: 2 ** Math.ceil(Math.log2(bytes)), usage: uses[i - 1] });
    bound = undefined;
  };
  return {
    fill(order: Run[], instances: any, data: Float32Array, floats: number, build: number): void {
      // A new buffer, or one the renderer wrote itself in between (a build this part did not see): all of it goes.
      if (input !== instances || sent.length < floats || build !== built + 1) { input = instances; bound = undefined; sent = new Float32Array(data.length).fill(NaN); }
      built = build;
      let lo = 0, hi = floats;
      while (lo < hi && data[lo] === sent[lo]) lo++;
      while (hi > lo && data[hi - 1] === sent[hi - 1]) hi--;
      if (hi > lo) {
        device.queue.writeBuffer(instances, lo * 4, data, lo, hi - lo);
        sent.set(data.subarray(lo, hi), lo);
      }
      const t = tables(order), now = [t.table, t.keep, new Uint32Array(t.chunks * 2 || 2), t.args];
      if (!now.every((a, i) => same(a, was[i] ?? []))) now.forEach((a, i) => {
        room(i + 1, a.byteLength);
        device.queue.writeBuffer(buffers[i + 1], 0, a);
      });
      was = now;
      room(5, t.total * FLOATS * 4 || 16);
      room(6, t.total * FLOATS * 4 || 16);
      chunks = t.chunks;
      place = new Map(order.map((mesh, k) => [mesh, k]));
      n[1] = order.length;
      n[2] = t.chunks;
    },
    run(encoder: any, frusta: number[][], eye: number[], clock?: any): void {
      frusta.slice(0, FRUSTUMS).forEach((p, k) => view.set(p, k * 24));
      view.set(eye, FRUSTUMS * 24 + 4);
      n[0] = Math.min(frusta.length, FRUSTUMS);
      device.queue.writeBuffer(buffers[0], 0, view);
      bound ??= device.createBindGroup({ layout, entries: [buffers[0], input, ...buffers.slice(1)].map((buffer, binding) => ({ binding, resource: { buffer } })) });
      const pass = encoder.beginComputePass(clock ? { timestampWrites: { querySet: clock, beginningOfPassWriteIndex: 0 } } : {});
      pass.setBindGroup(0, bound);
      pass.setPipeline(count);
      if (chunks) pass.dispatchWorkgroups(chunks);
      pass.setPipeline(scan);
      pass.dispatchWorkgroups(Math.ceil(n[1] / 64) || 1);
      pass.setPipeline(put);
      if (chunks) pass.dispatchWorkgroups(chunks);
      pass.end();
    },
    draw(pass: any, mesh: Run, shaded: boolean): void {
      pass.setVertexBuffer(1, buffers[shaded ? 5 : 6], mesh.first * FLOATS * 4);
      pass.drawIndirect(buffers[4], place.get(mesh)! * 32 + (shaded ? 0 : 16));
    },
  };
}
