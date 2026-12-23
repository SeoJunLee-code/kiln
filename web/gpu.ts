// WebGPU renderer, the main one. It draws what the WebGL2 renderer draws (lit boxes and
// meshes, one shadow-casting sun) but is built for what comes next: every object is an
// instance with its own transform matrix, and each mesh is drawn in one call however
// many objects use it. A mesh has a material; boxes and OBJ meshes use the plain one,
// which shades as before, and glTF models bring metallic-roughness materials with textures.
//
// WebGPU's types are not declared here, so its objects are `any`; the engine has no
// dependency to take them from.
import { boxMatrix, cube, fit, frameOf, MAX_LAMPS, parseObj, planes, quality, seen, STEPS, sub, tune } from './mesh.ts';
import type { Box3, Lamp, Renderer3, Stats } from './mesh.ts';
import type { Model, Poses, Wrap } from './gltf.ts';
import { plan, same } from './graph.ts';
import type { Kind } from './graph.ts';
import type { Post } from './post.ts';
import type { cascades, makeLayers } from './cascade.ts';
import type { makeClusters } from './cluster.ts';
import type { makeCull } from './cull.ts';
import type { makeShade } from './shade.ts';
import type { ShadersGpu } from './shader3.ts';

const SAMPLES = 4;
// One instance: a 4x4 transform (object's unit cube -> world) and a color.
const INSTANCE_FLOATS = 20;
// The frame's passes as a render graph (`web/graph.ts`): the sun's depth into `shadow`, then
// the picture, multisampled into `color` and `depth` and resolved into the frame's target.
const PASSES = [
  { name: 'shadow', reads: [], writes: ['shadow'] },
  { name: 'main', reads: ['shadow'], writes: ['color', 'depth', 'frame'] },
];

const FRAME = /*shader*/ `
struct Lamp { at: vec4f, color: vec4f/*spot*/, aim: vec4f/*/spot*/ };
struct Frame { vp: mat4x4f, light: array<mat4x4f, 4>, eye: vec4f, sun: vec4f, sky: vec4f, count: vec4f, far: vec4f, lamps: array<Lamp, ${MAX_LAMPS}> };
@group(0) @binding(0) var<uniform> frame: Frame;
struct Vertex {
  @location(0) pos: vec3f, @location(1) normal: vec3f,
  @location(2) m0: vec4f, @location(3) m1: vec4f, @location(4) m2: vec4f, @location(5) m3: vec4f,
  @location(6) color: vec4f, @location(7) uv: vec2f,/*tint*/ @location(12) tint: vec4f,/*/tint*/
};`;

const DEPTH = /*shader*/ `${FRAME}
@vertex fn vs(v: Vertex) -> @builtin(position) vec4f {
  return frame.light[0] * (mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(v.pos, 1.0));
}`;

// What the shader text below does, said here: a build ships that text as written, comments and all.
//   `struct Material { color: vec4f, emissive: vec4f,`: kind.x is 0 for the plain material and 1 for a metallic-roughness one;
//     kind.y 1 for one drawn without light (KHR_materials_unlit, the part `gltfx`): its light is its albedo, then
//     tone mapped and fogged as every other surface is.
//     surface: metallic, roughness, alpha cutoff, normal scale. extra: occlusion strength, has a normal map.
//   `const SKY_LIGHT = vec3f(0.55, 0.62, 0.75);`: Light from all around, for metallic-roughness materials: a pale sky above, dark ground
//     below. It stands in for an environment map, which there is not yet.
//   `fn env(d: vec3f, k: f32) -> vec3f {`: Light from direction d in row k of the environment map (`sky env`, made by scripts/envmap.ts):
//     rows 0-4 as surfaces of roughness 0, 0.25 ... 1 see it, row 5 as a matte one does. RGBM, range 8.
//   `let ab = vec2f(-1.04, 1.04) * a + r.zw;`: Karis's fit of the split sum's second half: how much of the filtered light a
//     surface sends back, for its f0, roughness and angle, without a lookup texture.
//   `fn reach(lamp: Lamp, to: vec3f) -> vec3f {`: What a point light adds from direction l: its color, fading to nothing at its range;
//     a spot's (`spot`) to nothing at its cone's edge; less what its shadow (`shade`) hides.
//   `fn shadowed(lamp: Lamp, to: vec3f) -> f32 {`: How much of a lamp reaches the point `to` from it, by the layer of web/shade.ts that holds
//     it (k > 0: of six, the face the way from the lamp goes through; k < 0: one); the point is drawn a fiftieth nearer the lamp, against acne.
//   `fn paved(f: Varying) -> vec3f {`: The slabs of a box that has them, as in web/gl.ts.
//   `fn neutral(c: vec3f) -> vec3f {`: Khronos PBR Neutral tone mapping: light above 1 rolls off towards white instead of being
//     cut, so a bright highlight keeps its hue; below about 0.76 colors pass as they are, less a small toe.
//   `fn shine(m: vec3f, v: vec3f, l: vec3f, f0: vec3f`: Cook-Torrance: GGX distribution, Smith-Schlick visibility, Schlick Fresnel. What a
//     surface sends towards v of the light from l, for a light of strength 1/pi.
//   `let stretch = vec3f(dot(v.m0.xyz, v.m0.xyz), dot`: The transform may stretch each axis differently, so normals are divided by the
//     squared stretch before being turned: the inverse transpose, without inverting.
//   `let base = textureSample(colorMap, textureSample`: Texture lookups and screen-space slopes have to come before any branch.
//   `let s = f.shadow.xyz / f.shadow.w;`: Shadow lookup with a slope-scaled bias and a 2x2 soft edge.
//   `if (base.a < material.surface.z) { discard; }`: Metallic-roughness shading, computed in linear light and encoded at the end.
//   `let p2 = cross(dp2, m); let p1 = cross(m, dp1);`: A tangent frame from how position and uv change across the screen, so models need not carry tangents.
//   `var direct = shine(m, v, frame.sun.xyz, f0, diff`: The sun's strength is pi, so a white diffuse surface facing it comes out white.
const MAIN = /*shader*/ `${FRAME}
@group(0) @binding(1) var shadowMap: texture_depth_2d_array;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(0) @binding(3) var envMap: texture_2d<f32>;
@group(0) @binding(4) var envSampler: sampler;
struct Material { color: vec4f, emissive: vec4f, surface: vec4f, extra: vec4f, kind: vec4f };
@group(1) @binding(0) var<uniform> material: Material;
@group(1) @binding(1) var textureSampler: sampler;
@group(1) @binding(2) var colorMap: texture_2d<f32>;
@group(1) @binding(3) var surfaceMap: texture_2d<f32>;
@group(1) @binding(4) var normalMap: texture_2d<f32>;
@group(1) @binding(5) var occlusionMap: texture_2d<f32>;
@group(1) @binding(6) var emissiveMap: texture_2d<f32>;
struct Varying {
  @builtin(position) clip: vec4f,
  @location(0) normal: vec3f, @location(1) world: vec3f, @location(2) shadow: vec4f, @location(3) color: vec3f,
  @location(4) uv: vec2f,
  @location(8) q: vec3f, @location(9) @interpolate(flat) seed: f32,
};
const PI = 3.14159265;
const SKY_LIGHT = vec3f(0.55, 0.62, 0.75);
const GROUND_LIGHT = vec3f(0.12, 0.11, 0.10);
fn around(dir: vec3f, blur: f32) -> vec3f {
  return mix(GROUND_LIGHT, SKY_LIGHT, smoothstep(-0.15 - blur, 0.25 + blur, dir.y));
}
fn env(d: vec3f, k: f32) -> vec3f {
  let size = select(vec2f(128.0, 64.0) / exp2(k), vec2f(16.0, 8.0), k > 4.5);
  let top = select(128.0 - 128.0 / exp2(k), 124.0, k > 4.5);
  let uv = vec2f(atan2(d.x, -d.z) / (2.0 * PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI);
  let at = clamp(uv * size, vec2f(0.5), size - 0.5) + vec2f(0.0, top);
  let c = textureSampleLevel(envMap, envSampler, at / vec2f(128.0, 132.0), 0.0);
  return c.rgb * c.a * 8.0;
}
/*shade*/@group(0) @binding(5) var lampMap: texture_depth_2d_array;
@group(0) @binding(6) var<uniform> lampViews: array<mat4x4f, 24>;
fn shadowed(lamp: Lamp, to: vec3f) -> f32 {
  let k = lamp.color.w; let a = abs(to);
  if (k == 0.0) { return 1.0; }
  let n = i32(abs(k)) - 1 + select(0, select(select(4 + i32(to.z > 0.0), 2 + i32(to.y > 0.0), a.y > a.z), i32(to.x > 0.0), a.x > max(a.y, a.z)), k > 0.0);
  let s = lampViews[n] * vec4f(lamp.at.xyz - to * 0.98, 1.0);
  let uv = s.xy / s.w * vec2f(0.5, -0.5) + 0.5;
  if (s.w <= 0.0 || any(abs(uv - 0.5) > vec2f(0.5))) { return 1.0; }
  return textureSampleCompareLevel(lampMap, shadowSampler, uv, n, s.z / s.w);
}
/*/shade*//*light*/fn reach(lamp: Lamp, to: vec3f) -> vec3f {
  let near = clamp(1.0 - dot(to, to) / (lamp.at.w * lamp.at.w), 0.0, 1.0);
  return lamp.color.rgb * near * near/*spot*/ * clamp(dot(lamp.aim.xyz, -normalize(to)) - lamp.aim.w, 0.0, 1.0)/*/spot*//*shade*/ * shadowed(lamp, to)/*/shade*/;
}
/*/light*/fn neutral(c: vec3f) -> vec3f {
  let x = min(c.r, min(c.g, c.b));
  let col = c - select(0.04, x - 6.25 * x * x, x < 0.08);
  let peak = max(col.r, max(col.g, col.b));
  if (peak < 0.76) { return col; }
  let top = 1.0 - 0.0576 / (peak - 0.52);
  return mix(col * (top / peak), vec3f(top), 1.0 - 1.0 / (0.15 * (peak - top) + 1.0));
}
fn shine(m: vec3f, v: vec3f, l: vec3f, f0: vec3f, diffuse: vec3f, rough: f32) -> vec3f {
  let h = normalize(v + l);
  let nl = max(dot(m, l), 0.0); let nv = max(dot(m, v), 0.001); let nh = max(dot(m, h), 0.0); let vh = max(dot(v, h), 0.0);
  let a2 = pow(rough, 4.0);
  let spread = nh * nh * (a2 - 1.0) + 1.0;
  let d = a2 / (PI * spread * spread);
  let k = (rough + 1.0) * (rough + 1.0) / 8.0;
  let g = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
  let fresnel = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let specular = fresnel * (d * g / (4.0 * nl * nv + 0.0001));
  return ((1.0 - fresnel) * diffuse / PI + specular) * nl;
}
fn paved(f: Varying) -> vec3f {
  let i = floor(f.q.xy); let w = fwidth(f.q.xy) + 0.0001; let l = (abs(f.q.xy - i - 0.5) - 0.48) / w + 0.5;
  let t = fract(dot(vec3f(i, f.seed), vec3f(0.7549, 0.5698, 0.618)));
  let hue = max(max(f.color.r, f.color.g), f.color.b) - min(min(f.color.r, f.color.g), f.color.b);
  return f.q.z + min(f.seed, 1.0) * clamp(1.6 - 8.0 * hue, 0.0, 1.0) * clamp(1.5 - 2.0 * max(w.x, w.y), 0.0, 1.0) * ((t * 0.056 - 0.028) * vec3f(1.0, -0.2, -0.97) - 0.12 * clamp(max(l.x, l.y), 0.0, 1.0));
}
@vertex fn vs(v: Vertex) -> Varying {
  let world = mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(v.pos, 1.0);
  let stretch = vec3f(dot(v.m0.xyz, v.m0.xyz), dot(v.m1.xyz, v.m1.xyz), dot(v.m2.xyz, v.m2.xyz));
  var o: Varying;
  o.normal = mat3x3f(v.m0.xyz, v.m1.xyz, v.m2.xyz) * (v.normal / stretch);
  o.world = world.xyz;
  o.shadow = frame.light[0] * world;
  o.clip = frame.vp * world;
  o.color = v.color.rgb/*tint*/ * pow(v.tint.rgb, vec3f(1.0 / 2.2))/*/tint*/;
  o.uv = v.uv;
  let side = abs(v.normal); let p = v.pos * sqrt(stretch);
  o.q = vec3f(select(select(p.xy, p.zy, side.x > 0.5), p.xz, side.y > 0.5), 1.0 + (0.1 - 0.2 * v.pos.y) * (1.0 - side.y));
  o.seed = v.color.a;
  return o;
}
@fragment fn fs(f: Varying, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let base = textureSample(colorMap, textureSampler, f.uv) * material.color;
  let packed = textureSample(surfaceMap, textureSampler, f.uv);
  let bump = textureSample(normalMap, textureSampler, f.uv).xyz * 2.0 - 1.0;
  let occlusion = textureSample(occlusionMap, textureSampler, f.uv).r;
  let glow = textureSample(emissiveMap, textureSampler, f.uv).rgb * material.emissive.rgb;
  let dp1 = dpdx(f.world); let dp2 = dpdy(f.world); let duv1 = dpdx(f.uv); let duv2 = dpdy(f.uv);
  let n = normalize(f.normal);
  let facing = dot(n, frame.sun.xyz);
  var k = 0;
  for (; k < 3 && distance(f.world, frame.eye.xyz) > frame.far[k]; k++) {}
  var s = f.shadow.xyz / f.shadow.w;
  if (k > 0) { s = (frame.light[k] * vec4f(f.world, 1.0)).xyz; }
  let uv = s.xy * vec2f(0.5, -0.5) + 0.5;
  let bias = mix(0.004, 0.0012, clamp(facing, 0.0, 1.0));
  let texel = 1.0 / f32(textureDimensions(shadowMap).x);
  var lit = 0.0;
  for (var x = 0; x < 2; x++) { for (var y = 0; y < 2; y++) {
    lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv + (vec2f(f32(x), f32(y)) - 0.5) * texel, k, s.z - bias);
  } }
  lit *= 0.25;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || s.z > 1.0) { lit = 1.0; }
  var fog = distance(f.world, frame.eye.xyz) / frame.eye.w;
  fog = min(fog * fog, 0.6);
  var haze = frame.sky.rgb;
  /*fog*/if (frame.far.w > 0.0) {
    let d = f.world - frame.eye.xyz;
    let k = d.y / frame.far.w;
    fog = min(length(d) / frame.eye.w * exp(-frame.eye.y / frame.far.w) * select((1.0 - exp(-k)) / k, 1.0, abs(k) < 0.0001), 0.6);
    haze += vec3f(1.0, 0.9, 0.7) * frame.sky.a * 0.5 * pow(max(dot(normalize(d), frame.sun.xyz), 0.0), 8.0);
  }/*/fog*/
  if (material.kind.x == 0.0) {
    let sun = max(facing, 0.0) * lit;
    let fill = max(dot(n, normalize(vec3f(-0.5, 0.2, -0.6))), 0.0);
    /*light*/var lamps = vec3f(0.0);
    for (var i = 0u; i < u32(frame.count.x); i++) {
      let to = frame.lamps[i].at.xyz - f.world;
      lamps += reach(frame.lamps[i], to) * max(dot(n, normalize(to)), 0.0);
    }/*/light*/
    let c = f.color * paved(f) * (vec3f(0.52 + 0.44 * sun + 0.12 * fill - 0.07 * n.z * n.z) * frame.sky.a/*light*/ + lamps/*/light*/);
    return vec4f(mix(c, haze, fog), 1.0);
  }

  if (base.a < material.surface.z) { discard; }
  var m = n;
  if (!front) { m = -m; }
  if (material.extra.y > 0.0) {
    let p2 = cross(dp2, m); let p1 = cross(m, dp1);
    let t = p2 * duv1.x + p1 * duv2.x; let b = p2 * duv1.y + p1 * duv2.y;
    let scale = inverseSqrt(max(max(dot(t, t), dot(b, b)), 1e-12));
    m = normalize(mat3x3f(t * scale, b * scale, m) * (bump * vec3f(material.surface.w, material.surface.w, 1.0)));
  }
  let albedo = base.rgb * pow(f.color, vec3f(2.2));
  let metallic = clamp(material.surface.x * packed.b, 0.0, 1.0);
  let rough = clamp(material.surface.y * packed.g, 0.045, 1.0);
  let v = normalize(frame.eye.xyz - f.world);
  let nv = max(dot(m, v), 0.001);
  let f0 = mix(vec3f(0.04), albedo, metallic);
  let diffuse = albedo * (1.0 - metallic);
  var direct = shine(m, v, frame.sun.xyz, f0, diffuse, rough) * lit * PI * frame.sky.a;
  /*light*/for (var i = 0u; i < u32(frame.count.x); i++) {
    let to = frame.lamps[i].at.xyz - f.world;
    direct += shine(m, v, normalize(to), f0, diffuse, rough) * reach(frame.lamps[i], to) * PI;
  }/*/light*/
  let grazing = f0 + (max(vec3f(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  let shade = mix(1.0, occlusion, material.extra.x);
  var ambient = (diffuse * around(m, 0.6) * 0.45 + grazing * around(reflect(-v, m), rough)) * shade;
  if (frame.count.y > 0.0) {
    let lod = rough * 4.0; let k = floor(lod);
    let r = rough * vec4f(-1.0, -0.0275, -0.572, 0.022) + vec4f(1.0, 0.0425, 1.04, -0.04);
    let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
    let ab = vec2f(-1.04, 1.04) * a + r.zw;
    let seen = mix(env(reflect(-v, m), k), env(reflect(-v, m), min(k + 1.0, 4.0)), lod - k);
    ambient = (diffuse * env(m, 5.0) + seen * (f0 * ab.x + ab.y)) * shade;
  }
  var linear = direct + ambient * frame.sky.a + glow;/*gltfx*/
  if (material.kind.y > 0.0) { linear = albedo; }/*/gltfx*/
  let c = pow(neutral(linear), vec3f(1.0 / 2.2));
  return vec4f(mix(c, haze, fog), 1.0);
}`;

/*fog*/
/** How much height fog (`sky fogheight`, the part fog) hides a point `at` seen from `eye` (both [x, height, z]), as the
 * main shader works it out: the plain fog's distance over reach, times the mean density along the line of sight, where the
 * density at height y is e^(-y / h) (1 at height 0); at most 0.6, as the plain fog. The shader's own maths, for tests. */
export const heightFog = (eye: number[], at: number[], reach: number, h: number): number => {
  const d = at.map((v, i) => v - eye[i]), k = d[1] / h;
  return Math.min((Math.hypot(...d) / reach) * Math.exp(-eye[1] / h) * (Math.abs(k) < 0.0001 ? 1 : (1 - Math.exp(-k)) / k), 0.6);
};
/*/fog*/

/*gltf*/// Draws a texture's level into the next smaller one; run down the chain it makes the mipmaps.
const SHRINK = /*shader*/ `
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var blur: sampler;
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: Out;
  o.clip = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}
@fragment fn fs(f: Out) -> @location(0) vec4f { return textureSample(source, blur, f.uv); }`;/*/gltf*/

/**
 * Resolves to null when WebGPU is not available; the caller then falls back to WebGL2.
 * With `offscreen` nothing is shown: frames exist only for `read`. That is for taking
 * pictures on machines where presenting to a canvas is the part that does not work.
 * The settings frames are drawn at (STEPS) are chosen by the GPU's clock (`tune`) where the
 * browser has one, but stay at the best with `offscreen`: pictures that are checked are taken
 * that way. `asked` (?quality): a step to stay at, or `auto` to choose even offscreen.
 */
export async function makeRendererGpu(canvas: HTMLCanvasElement, offscreen = false, asked?: string | null): Promise<Renderer3 | null> {
  const gpu = (navigator as any).gpu;
  if (!gpu) return null;
  const adapter = await gpu.requestAdapter();
  if (!adapter) return null;
  // The GPU's clock, where there is one: for `tune` and for `stats`. The block formats it samples (`sky vram`): BC on desktops, ETC2 on phones.
  const device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query', /*vram*/'texture-compression-bc', 'texture-compression-etc2'/*/vram*/].filter((f) => adapter.features.has(f)) });
  const q = quality(Math.min(+asked! || 0, STEPS.length - 1), asked ? asked !== 'auto' : offscreen);
  // A canvas keeps the first kind of context it gives out, so this is asked for last.
  const context = offscreen ? null : canvas.getContext('webgpu') as any;
  if (!offscreen && !context) return null;
  const format = offscreen ? 'rgba8unorm' : gpu.getPreferredCanvasFormat();
  context?.configure({ device, format, alphaMode: 'opaque' });
  // Validation errors and a lost device would otherwise pass silently and leave a blank frame.
  device.addEventListener('uncapturederror', (e: any) => console.error(`webgpu: ${e.error.message}`));
  device.lost.then((info: any) => console.error(`webgpu: device lost (${info.reason}): ${info.message}`));
  const USAGE = (globalThis as any).GPUBufferUsage, TEX = (globalThis as any).GPUTextureUsage;

  // Vertices are position (3), normal (3), uv (2). `material` is a bind group. While a frame is
  // drawn (`frame` says which one last used the mesh): the boxes that use it, those in view
  // first (`seen`) and then those only the shadow map takes (`dark`), and where its first instance is.
  // `band`: a level of detail's (`sky lod`), the squared distances it is drawn at, as shares of the box's squared size (web/gltf.ts `addLevels`).
  interface Mesh { buffer: any; count: number; material: any; frame: number; seen: Box3[]; dark: Box3[]; first: number; band?: number[]; tint?: any; fx?: any }
  const upload = (data: Float32Array, material: any, band?: number[]): Mesh => {
    const buffer = device.createBuffer({ size: data.byteLength, usage: USAGE.VERTEX | USAGE.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    return { buffer, count: data.length / 8, material, frame: 0, seen: [], dark: [], first: 0, band };
  };
  /*tint*/// The vertex colours of a mesh without any (glTF's COLOR_0, `tint`): white, as many as the largest mesh has vertices.
  let white: any;
  const plain = (n: number): any => {
    if (!white || white.size < n * 8) {
      white = device.createBuffer({ size: 2 ** Math.ceil(Math.log2(n * 8 + 8)), usage: USAGE.VERTEX, mappedAtCreation: true });
      new Uint16Array(white.getMappedRange()).fill(65535);
      white.unmap();
    }
    return white;
  };/*/tint*/
  /** Position + normal triangles (the cube, OBJ meshes) with a zero uv added. */
  const withUv = (data: Float32Array): Float32Array => {
    const out = new Float32Array((data.length / 6) * 8);
    for (let i = 0; i < data.length / 6; i++) out.set(data.subarray(i * 6, i * 6 + 6), i * 8);
    return out;
  };
  // What a box draws as: a name is a list of meshes, one per material.
  const meshes = new Map<string, Mesh[]>();
  /*gltf*/// Models that can move: a pose has vertex buffers of its own (see Model.poses).
  const moving = new Map<string, Poses<Mesh[]>>();/*/gltf*/

  const buffers = [
    {
      arrayStride: 32,
      attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 7, offset: 24, format: 'float32x2' }],
    },
    {
      arrayStride: INSTANCE_FLOATS * 4, stepMode: 'instance',
      attributes: [0, 1, 2, 3, 4].map((i) => ({ shaderLocation: 2 + i, offset: i * 16, format: 'float32x4' })),
    },
    /*tint*/{ arrayStride: 8, attributes: [{ shaderLocation: 12, offset: 0, format: 'unorm16x4' }] },/*/tint*/
  ];
  const depthModule = device.createShaderModule({ code: DEPTH }), mainModule = device.createShaderModule({ code: MAIN });
  const shadowDesc = {
    layout: 'auto',
    vertex: { module: depthModule, entryPoint: 'vs', buffers },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  };
  const shadowPipeline = device.createRenderPipeline(shadowDesc);
  // The main pipeline's bind groups are laid out here, not by 'auto', so that the pipeline of
  // post effects (web/post.ts) can share them: the frame's, then a material's.
  const layout = (kinds: object[]): any => device.createBindGroupLayout({ entries: kinds.map((k, binding) => ({ binding, visibility: 3, ...k })) });
  const B = { buffer: {} }, T = { texture: {} }, S = { sampler: {} };
  // The frame's: its numbers, the sun's map and its sampler, the environment map and its, and (`shade`) the lamps' map and its matrices.
  const groups = [layout([B, { texture: { sampleType: 'depth', viewDimension: '2d-array' } }, { sampler: { type: 'comparison' } }, T, S/*shade*/, { texture: { sampleType: 'depth', viewDimension: '2d-array' } }, B/*/shade*/]), layout([B, S, T, T, T, T, T])];
  const mainDesc = {
    layout: device.createPipelineLayout({ bindGroupLayouts: groups }),
    vertex: { module: mainModule, entryPoint: 'vs', buffers },
    fragment: { module: mainModule, entryPoint: 'fs', targets: [{ format }] },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' },
    // The instance matrix mirrors y, which turns counter-clockwise triangles clockwise on screen.
    primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: 'cw' },
    multisample: { count: SAMPLES },
  };
  let mainPipeline = device.createRenderPipeline(mainDesc);

  // --- materials and textures ---
  const materialLayout = groups[1];
  /*gltf*/const shrinkModule = device.createShaderModule({ code: SHRINK });
  const shrinkers = new Map<string, any>();
  const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  /** Fill in every smaller level of a texture from the one above it. */
  const mipmaps = (texture: any, textureFormat: string, levels: number): void => {
    let pipeline = shrinkers.get(textureFormat);
    if (!pipeline) {
      pipeline = device.createRenderPipeline({
        layout: 'auto', vertex: { module: shrinkModule, entryPoint: 'vs' },
        fragment: { module: shrinkModule, entryPoint: 'fs', targets: [{ format: textureFormat }] },
      });
      shrinkers.set(textureFormat, pipeline);
    }
    const encoder = device.createCommandEncoder();
    for (let level = 1; level < levels; level++) {
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) }, { binding: 1, resource: smooth }],
      }));
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([encoder.finish()]);
  };/*/gltf*/
  /** A one-pixel texture, for a material that has no image in that slot. */
  const pixel = (rgba: number[]): any => {
    const texture = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TEX.TEXTURE_BINDING | TEX.COPY_DST });
    device.queue.writeTexture({ texture }, new Uint8Array(rgba), {}, [1, 1]);
    return texture.createView();
  };
  const WHITE = pixel([255, 255, 255, 255]), FLAT = pixel([128, 128, 255, 255]);
  const samplers = new Map<string, any>();
  const sampler = (wrapS: Wrap, wrapT: Wrap, linear: boolean): any => {
    const key = `${wrapS} ${wrapT} ${linear}`;
    let made = samplers.get(key);
    if (!made) {
      made = device.createSampler({ addressModeU: wrapS, addressModeV: wrapT, magFilter: linear ? 'linear' : 'nearest', minFilter: 'linear', mipmapFilter: 'linear' });
      samplers.set(key, made);
    }
    return made;
  };
  /** A material's bind group. `maps` are texture views in shader order: color, surface, normal, occlusion, emissive. */
  const makeMaterial = (values: number[], maps: any[], textureSampler: any): any => {
    const data = new Float32Array(20);
    data.set(values);
    const buffer = device.createBuffer({ size: data.byteLength, usage: USAGE.UNIFORM | USAGE.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    return device.createBindGroup({
      layout: materialLayout,
      entries: [{ binding: 0, resource: { buffer } }, { binding: 1, resource: textureSampler }, ...maps.map((view, i) => ({ binding: 2 + i, resource: view }))],
    });
  };
  const PLAIN = makeMaterial([1, 1, 1, 1], [WHITE, WHITE, FLAT, WHITE, WHITE], sampler('repeat', 'repeat', true));
  const box = [upload(withUv(cube()), PLAIN)];

  // A lamp is 8 numbers (web/cluster.ts `bin`), 12 with a spot's cone (the part `spot`, web/mesh.ts `aimOf`).
  // After the lamps, the camera's matrix of the frame before, which only post effects read (`frame.was`).
  // The sun's matrices are four, one for each cascade (`sky cascades`; without it only the first is used), and `far` says where each ends.
  const frame = new Float32Array(16 + 64 + 4 + 4 + 4 + 4 + 4 + MAX_LAMPS * 8/*spot*/ * 1.5/*/spot*/ + 16);
  const frameBuffer = device.createBuffer({ size: frame.byteLength, usage: USAGE.UNIFORM | USAGE.COPY_DST });
  const shadowBind = device.createBindGroup({ layout: shadowPipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: frameBuffer } }] });
  // How many cascades the frame draws (`sky cascades`, 1 without), once the part is loaded: `fits` works out
  // their matrices and `layered` draws the shadow pass, each into its layer of the map.
  let split = 1, fits: typeof cascades | undefined, layered: ReturnType<typeof makeLayers> | undefined;
  const compare = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
  // The plan's slots' textures, kept while a step or the canvas size leaves their kind as it was;
  // `tex`: each graph texture's. The main pass's bind group holds the shadow slot's texture, so
  // it is made again when that texture is.
  let pool: { kind: Kind; texture: any }[] = [], tex = new Map<string, any>(), passes: string[] = [];
  let plannedFor = '', mainBind: any, boundTo: any;
  // Post effects (web/post.ts, `sky bloom`, `sky ao`, `sky taa`): `made` once the part is loaded, `post` while the sky asks for one.
  // Clustered lighting (web/cluster.ts, `sky lamps`), once the part is loaded: the main pass's lamps go by cell.
  let made: Post | undefined, post: Post | undefined, lit: ReturnType<typeof makeClusters> | undefined;
  // The environment map (`sky env`): a black pixel until one is loaded, which the shader then ignores.
  let envView = pixel([0, 0, 0, 0]), hasEnv = 0;
  // The map as the backdrop (web/sky.ts, loaded with the map): draws into the main pass.
  let backdrop: ((pass: any, hdr?: Post) => void) | undefined;
  /*sign*/// Words and pictures in the scene (web/sign.ts): what draws them, last in the main pass, and what of them there is.
  let sign: ReturnType<typeof import('./sign.ts').signsGpu> | undefined, quads: import('./sign.ts').Quads;/*/sign*/
  const envSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  /*shade*/// Lamps' shadows (web/shade.ts, `light shadow=1`), once the part is loaded: its map and matrices; until then a stand-in the shader never reads.
  let shade: ReturnType<typeof makeShade> | undefined, lampMap = device.createTexture({ size: [1, 1], format: 'depth32float', usage: TEX.TEXTURE_BINDING }), lampViews = device.createBuffer({ size: 1536, usage: USAGE.UNIFORM });/*/shade*/
  const bindMain = (): void => {
    mainBind = device.createBindGroup({
      layout: groups[0],
      entries: [{ binding: 0, resource: { buffer: frameBuffer } }, { binding: 1, resource: boundTo.createView({ dimension: '2d-array' }) }, { binding: 2, resource: compare }, { binding: 3, resource: envView }, { binding: 4, resource: envSampler }/*shade*/, { binding: 5, resource: lampMap.createView({ dimension: '2d-array' }) }, { binding: 6, resource: { buffer: lampViews } }/*/shade*/],
    });
  };
  /*shaders*/// Shaders the game writes (web/shader3.ts), once the part is loaded; `basis`: what its pipelines are made from.
  let own: ShadersGpu | undefined, bends: Mesh[] | undefined;
  const basis = (): any => ({ key: '', code: (mainDesc as any).code ?? MAIN, desc: mainDesc, formats: [format], buffers, ...post?.basis });/*/shaders*/
  // The instances' buffer; GPU culling (web/cull.ts, `sky cull`, `sift` once the part is loaded) reads it in a compute pass.
  const room = (): any => device.createBuffer({ size: instances.byteLength, usage: USAGE.VERTEX | USAGE.COPY_DST | USAGE.STORAGE });
  let instances = new Float32Array(256 * INSTANCE_FLOATS), instanceBuffer = room(), sift: ReturnType<typeof makeCull> | undefined;
  // The meshes a frame draws, in the order its boxes first ask for them. The list and each
  // mesh's own lists are used again every frame.
  const order: Mesh[] = [];
  // `fresh`: the instances in the buffer are of the boxes as they are now (1; 2 built for GPU culling).
  let frameNo = 0, at = 0, fresh = 0, was = 0;
  /*play*/const stats: Stats = { drawn: 0, shadow: 0, culled: 0, bytes: 0, cpu: 0, gpu: -1 };
  let all: boolean | undefined;/*/play*/
  // The GPU's clock, made when it is first needed (`tune`, or `stats.time`): a query at each end
  // of the frame's passes and the buffer they are read back through, one reading at a time.
  let clock: any, reading = false;

  // Match the canvas and the multisampled targets to the size the page shows the canvas at (and
  // the share of it the step draws), and the shadow map to the step.
  // This has to happen before the canvas is asked for its texture, which takes the canvas's size.
  const sized = (): void => {
    const [scale, size] = STEPS[q.step];
    /*play*/stats.step = q.step;/*/play*/
    const [w, h] = fit(canvas, post?.scale(scale) ?? scale);
    const key = `${w}x${h}x${size}x${split}${post?.key}`;
    if (plannedFor === key) return;
    plannedFor = key;
    const kinds = new Map<string, Kind>([
      ['shadow', { w: size, h: size, format: 'depth32float', samples: 1, layers: split }],
      ['color', { w, h, format, samples: SAMPLES }],
      ['depth', { w, h, format: 'depth24plus', samples: SAMPLES }],
    ]);
    const p = plan(post?.passes(PASSES) ?? PASSES, ['frame'], post?.kinds(kinds, w, h) ?? kinds);
    const old = pool;
    pool = p.slots.map((kind) => {
      const i = old.findIndex((o) => same(o.kind, kind));
      return i >= 0 ? old.splice(i, 1)[0] : { kind, texture: device.createTexture({ size: [kind.w, kind.h, kind.layers ?? 1], format: kind.format, sampleCount: kind.samples, usage: TEX.RENDER_ATTACHMENT | TEX.TEXTURE_BINDING }) };
    });
    old.forEach((o) => o.texture.destroy());
    tex = new Map([...p.slot].map(([t, n]) => [t, pool[n].texture]));
    passes = p.order;
    if (boundTo !== tex.get('shadow')) {
      boundTo = tex.get('shadow');
      bindMain();
    }
  };

  // One box's instance goes into the buffer. What a fixed box comes to is worked out once and kept on it.
  const put = (b: Box3): void => {
    if (b.m) instances.set(b.m, at);
    else {
      boxMatrix(instances, at, b);
      instances[at + 16] = b.color[0]; instances[at + 17] = b.color[1]; instances[at + 18] = b.color[2]; instances[at + 19] = 1;
      instances[at + 19] = b.paved || 0;
      if (b.fixed) b.m = instances.slice(at, at + INSTANCE_FLOATS);
    }
    post?.put(b, instances, at, at / INSTANCE_FLOATS);
    at += INSTANCE_FLOATS;
  };

  /*shaders*/const skin = (b: Box3, list: Mesh[]): Mesh[] => (b.fx && own ? own.skin(b, list, box) as Mesh[] : list);/*/shaders*/
  // Draw one frame into `into`, a texture of the canvas's size and format.
  const render = (boxes: Box3[], eye: number[], target: number[], fovDeg: number, lamps: Lamp[], sky: number[], into: any): void => {
    /*play*/const began = performance.now();
    stats.bytes = 0;/*/play*/
    const w = canvas.width, h = canvas.height;
    /*shaders*/const end = into;
    into = own?.into(into, w, h) ?? into;/*/shaders*/
    const [e, sun, light, vp] = frameOf(eye, target, fovDeg, w / h, true);
    const [far, lights] = split > 1 ? fits!(e, [target[0], -target[1], target[2]], fovDeg, w / h, split, STEPS[q.step][1]) : [[], [light]];

    // Instances, grouped so that each mesh is one draw call. A box out of view is left out of
    // the picture, and one outside the sun's box as well out of the shadow map too (out of view
    // it can still throw a shadow into it). Meshes are drawn in the order the boxes ask for
    // them, whatever is left out, so the picture is the one all of them would give.
    // They stand as they are in the buffer while the boxes do and what the camera and the sun
    // take in does (the two matrices of the frame before are still in `frame`). With GPU culling
    // (not with temporal upscaling, which numbers the instances itself) every box is sent, and
    // the camera and the sun move without the CPU going through them.
    // A model's levels of detail (`sky lod`, sky[10] the pixels its surface may be off by): a box
    // takes the level whose band its squared distance times `lod` is in, a share of its squared size.
    const g = +(!!sift && !post?.taa/*play*/ && !stats.all/*/play*/), view = planes(vp), suns = lights.map(planes), lod = (Math.tan((fovDeg * Math.PI) / 360) * 2 * (sky[10] || 0) / h) ** 2;
    // What the lamps that cast shadows see (`shade`): a box in it is drawn into their maps, though neither the camera nor the sun takes it in.
    /*shade*/const cast = (shade?.frame(lamps, target) ?? []).map(planes);/*/shade*/
    if (fresh !== g + 1 || post?.stirred || /*play*/all !== stats.all || /*/play*/!g && (/*shade*/shade?.moved || /*/shade*/lod !== was || vp.some((x, i) => x !== frame[i]) || lights.some((m, n) => m.some((x, i) => x !== frame[16 + n * 16 + i])))) {
      fresh = g + 1;
      was = lod;
      /*play*/all = stats.all;
      stats.culled = stats.drawn = stats.shadow = 0;/*/play*/
      order.length = 0;
      frameNo++;
      let total = 0;
      for (const b of boxes) {
        const v = /*play*/stats.all || /*/play*/g || seen(view, b), s = v || suns.some((l) => seen(l, b))/*shade*/ || cast.some((l) => seen(l, b))/*/shade*/;
        const t = lod * b.s.reduce((n, x, i) => n + (b.p[i] + x / 2 - eye[i]) ** 2, 0), r = b.s[0] ** 2 + b.s[1] ** 2 + b.s[2] ** 2;
        for (const mesh of /*shaders*/skin(b, /*/shaders*//*gltf*/(b.clip && moving.get(b.mesh!)?.of(b.clip, b.tick!, b.hz!, b.aim)) || /*/gltf*/(b.mesh && meshes.get(b.mesh)) || box/*shaders*/)/*/shaders*/) {
          if (mesh.frame !== frameNo) { mesh.frame = frameNo; mesh.seen.length = mesh.dark.length = 0; order.push(mesh); }
          // On the GPU every level has every box, and the compute pass picks.
          if (mesh.band && !g && (t < r * mesh.band[0] || t >= r * mesh.band[1])) continue;
          if (s) { (v ? mesh.seen : mesh.dark).push(b); total++; }/*play*/ else stats.culled++;/*/play*/
        }
      }
      /*gltf*/for (const poses of moving.values()) poses.sweep();/*/gltf*/
      /*shaders*/own?.sort(order, eye);/*/shaders*/
      if (total * INSTANCE_FLOATS > instances.length) {
        instances = new Float32Array(Math.max(total, instances.length / INSTANCE_FLOATS * 2) * INSTANCE_FLOATS);
        instanceBuffer.destroy();
        instanceBuffer = room();
      }
      at = 0;
      for (const mesh of order) {
        mesh.first = at / INSTANCE_FLOATS;
        mesh.seen.forEach(put);
        mesh.dark.forEach(put);
        /*play*/stats.drawn += mesh.seen.length;
        stats.shadow += mesh.dark.length;/*/play*/
      }
      if (g) sift!.fill(order, instanceBuffer, instances, at, frameNo);
      else device.queue.writeBuffer(instanceBuffer, 0, instances, 0, at);
      post?.flush(at / INSTANCE_FLOATS);
      /*play*/stats.bytes = at * 4;/*/play*/
    }

    frame.copyWithin(frame.length - 16, 0, 16);
    frame.set(vp, 0);
    lights.forEach((m, n) => frame.set(m, 16 + n * 16));
    frame.set(e, 80);
    frame.set(sun, 84);
    frame.set(sky, 88);
    for (let n = 0; n < 4; n++) frame[96 + n] = n < split - 1 ? far[n] : 1e9;
    // Height fog (`sky fogheight`, the part fog): the height over which it thins by e, in far.w, which no cascade uses (0: plain fog).
    /*fog*/frame[99] = sky[15] || 0;/*/fog*/
    frame[93] = hasEnv;
    /*light*/// With more lights than there is room for, the ones nearest what the camera looks at count.
    const off = (l: Lamp): number => Math.hypot(...sub(l.p, target));
    const near = lamps.length > MAX_LAMPS ? [...lamps].sort((x, y) => off(x) - off(y)).slice(0, MAX_LAMPS) : lamps;
    frame[92] = near.length;
    near.forEach((l, i) => frame.set([l.p[0], -l.p[1], l.p[2], l.range, ...l.color, /*shade*/l.k ||/*/shade*/ 0/*spot*/, ...(l.a ?? [0, 0, 0, -1])/*/spot*/], 100 + i * 8/*spot*/ * 1.5/*/spot*/));/*/light*/
    device.queue.writeBuffer(frameBuffer, 0, frame);

    // The shadow map takes what is in view too: what of that lies outside the sun's box the GPU drops.
    // With GPU culling a mesh draws the instances the compute pass picked for it. A lamp's layer (`only`, its planes) takes the
    // meshes some box of which it sees, each with all its instances.
    /*shaders*/let behind = false;
    // The sky (its shader, or the map) comes before what is seen through.
    const back = (pass: any): void => { behind = true; if (!own?.sky(pass, basis(), w, h)) backdrop?.(pass, post); };/*/shaders*/
    const drawAll = (pass: any, shaded: boolean/*shade*/, only?: number[]/*/shade*/): void => {
      pass.setVertexBuffer(1, instanceBuffer);
      for (const mesh of order) {
        const n = mesh.seen.length + (shaded ? 0 : mesh.dark.length);
        if (!n/*shade*/ || only && !mesh.seen.some((b) => seen(only, b)) && !mesh.dark.some((b) => seen(only, b))/*/shade*/) continue;
        /*shaders*/if (shaded && !behind && mesh.fx?.clear) { back(pass); pass.setPipeline(post?.main ?? mainPipeline); if (lit) lit(pass, vp, e, target, lamps, sky); }
        const mine = mesh.fx ? own!.begin(pass, mesh, shaded, split < 2/*shade*/ && !only/*/shade*/, basis, !!lit, w, h) : 0;
        if (mine < 0) continue;/*/shaders*/
        if (shaded) pass.setBindGroup(1, mesh.material);
        pass.setVertexBuffer(0, mesh.buffer);
        /*tint*/pass.setVertexBuffer(2, mesh.tint ?? plain(mesh.count));/*/tint*/
        g/*shade*/ && !only/*/shade*/ ? sift!.draw(pass, mesh, shaded) : pass.draw(mesh.count, n, 0, mesh.first);
        /*shaders*/if (mine) { pass.setPipeline(shaded ? post?.main ?? mainPipeline : shadowPipeline); if (!shaded) pass.setBindGroup(0, shadowBind); }/*/shaders*/
      }
    };
    /*play*/if (stats.fake !== undefined) tune(q, stats.fake);/*/play*/
    if ((!q.fixed/*play*/ || stats.time/*/play*/) && !clock && device.features.has('timestamp-query')) clock = {
      set: device.createQuerySet({ type: 'timestamp', count: 2 }),
      held: device.createBuffer({ size: 16, usage: USAGE.QUERY_RESOLVE | USAGE.COPY_SRC }),
      read: device.createBuffer({ size: 16, usage: USAGE.COPY_DST | USAGE.MAP_READ }),
    };
    const encoder = device.createCommandEncoder();
    // Culling on the GPU is the frame's first pass, and the clock starts with it.
    if (g) sift!.run(encoder, [view, ...suns], [e[0], e[1], e[2], lod], clock?.set);
    // The lamps' shadows (`shade`) are drawn next, off the clock.
    /*shade*/shade?.run(encoder, (pass, n) => drawAll(pass, false, cast[n]));/*/shade*/
    passes.forEach((name, i) => {
      const shaded = name === 'main';
      // The clock reads from the start of the first pass to the end of the last (a pass between writes nothing: WebGPU refuses one that names neither end).
      const last = i === passes.length - 1, j = i || g, timestampWrites = clock && (!j || last) ? { querySet: clock.set, beginningOfPassWriteIndex: j ? undefined : 0, endOfPassWriteIndex: last ? 1 : undefined } : undefined;
      if (post?.run(name, encoder, tex, into, timestampWrites, sky, fovDeg)) return;
      if (!shaded && split > 1) return layered!(encoder, tex.get('shadow'), split, timestampWrites, (pass: any) => drawAll(pass, false));
      const pass = encoder.beginRenderPass({
        ...(shaded ? {
          colorAttachments: post?.targets(tex, sky) ?? [{ view: tex.get('color').createView(), resolveTarget: into.createView(), clearValue: [sky[0], sky[1], sky[2], 1], loadOp: 'clear', storeOp: 'discard' }],
          depthStencilAttachment: { view: tex.get('depth').createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: post?.keep ?? 'discard' },
        } : { colorAttachments: [], depthStencilAttachment: { view: tex.get('shadow').createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } }),
        timestampWrites,
      });
      pass.setPipeline(shaded ? post?.main ?? mainPipeline : shadowPipeline);
      pass.setBindGroup(0, shaded ? mainBind : shadowBind);
      if (shaded) post?.bind(pass), lit?.(pass, vp, e, target, lamps, sky);
      drawAll(pass, shaded);
      if (shaded/*shaders*/ && !behind && !own?.sky(pass, basis(), w, h)/*/shaders*/) backdrop?.(pass, post);
      /*sign*/if (shaded) sign?.(quads, pass, post);/*/sign*/
      pass.end();
    });
    /*shaders*/own?.whole(encoder, end, w, h);/*/shaders*/
    if (clock) {
      encoder.resolveQuerySet(clock.set, 0, 2, clock.held, 0);
      if (!reading) encoder.copyBufferToBuffer(clock.held, 0, clock.read, 0, 16);
    }
    device.queue.submit([encoder.finish()]);
    if (clock && !reading) {
      reading = true;
      clock.read.mapAsync((globalThis as any).GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(clock.read.getMappedRange());
        const ms = Number(t[1] - t[0]) / 1e6;
        /*play*/stats.gpu = ms;
        if (stats.fake === undefined) /*/play*/tune(q, ms);
        clock.read.unmap();
        reading = false;
      });
    }
    /*play*/stats.cpu = performance.now() - began;/*/play*/
  };

  let last: [Box3[], number[], number[], number, Lamp[], number[]] | undefined;
  return {
    name: 'webgpu',
    /*vram*/vram: device.features.has('texture-compression-bc') ? 'bc' : device.features.has('texture-compression-etc2') ? 'etc2' : '',/*/vram*/
    /*play*/stats,/*/play*/
    addMesh(name, obj) {
      const data = parseObj(obj);
      if (data.length) meshes.set(name, [upload(withUv(data), PLAIN)]);
      fresh = 0;
    },
    /*env*/async environment(png: Uint8Array, show = true) {
      const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const texture = device.createTexture({ size: [bitmap.width, bitmap.height], format: 'rgba8unorm', usage: TEX.TEXTURE_BINDING | TEX.COPY_DST | TEX.RENDER_ATTACHMENT });
      device.queue.copyExternalImageToTexture({ source: bitmap }, { texture }, [bitmap.width, bitmap.height]);
      envView = texture.createView();
      hasEnv = 1;
      if (show) backdrop = (await import('./sky.ts')).makeBackdrop(device, mainDesc, groups[0], MAIN, format);
      if (boundTo) bindMain();
    },/*/env*/
    /*sign*/signs(part, q) { sign ??= part.signsGpu(device, mainDesc, groups[0], format); quads = q; },/*/sign*/
    more: () => post?.more(),
    bloom(part) {
      made = part.makePost(device, mainDesc, MAIN, format, frame);
    },
    clusters(part) {
      lit = part.makeClusters(device, mainDesc, MAIN, groups);
      mainPipeline = device.createRenderPipeline(mainDesc);
    },
    /*shaders*/shaders(part) {
      own = part.makeShadersGpu(device, format, groups[0], materialLayout, DEPTH, shadowDesc, frameBuffer, PLAIN, () => (bends ??= [upload(withUv(part.fine(cube())), PLAIN)]));
      fresh = 0;
      return own;
    },/*/shaders*/
    cull(part) {
      sift = part.makeCull(device);
    },
    cascades(part) {
      fits = part.cascades;
      layered = part.makeLayers(device, shadowDesc, DEPTH, frameBuffer);
    },
    /*shade*/shade(part) {
      shade = part.makeShade(device, shadowDesc, DEPTH);
      lampMap = shade.map;
      lampViews = shade.buffer;
      if (boundTo) bindMain();
    },/*/shade*/
    /*gltf*/async addModel(name: string, model: Model) {
      // Each image becomes a texture per color space it is used in: color and glow are sRGB, the rest are plain numbers.
      const made = new Map<string, Promise<any>>();
      const view = (index: number, srgb: boolean, fallback: any): Promise<any> => {
        const image = model.images[model.textures[index]?.image];
        if (!image) return Promise.resolve(fallback);
        const key = `${model.textures[index].image} ${srgb}`;
        let texture = made.get(key);
        if (!texture) {
          made.set(key, (texture = (async () => {
            // Compressed (`sky vram`, src/vram.ts): its levels as they are, in the format of its family and color space.
            /*vram*/const p = image.packed;
            if (p) {
              const t = device.createTexture({ size: [p.w, p.h], format: (p.family === 'bc' ? `bc${p.alpha ? 3 : 1}-rgba-unorm` : `etc2-rgb${p.alpha ? 'a' : ''}8unorm`) + (srgb ? '-srgb' : ''), mipLevelCount: p.levels.length, usage: TEX.TEXTURE_BINDING | TEX.COPY_DST });
              p.levels.forEach((data, mipLevel) => {
                const [w, h] = [p.w, p.h].map((x) => Math.ceil(Math.max(1, x >> mipLevel) / 4));
                device.queue.writeTexture({ texture: t, mipLevel }, data, { bytesPerRow: w * (p.alpha ? 16 : 8) }, [w * 4, h * 4]);
              });
              return t.createView();
            }/*/vram*/
            const bitmap = await createImageBitmap(new Blob([image.bytes as BlobPart], { type: image.mime }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
            const textureFormat = srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', levels = Math.floor(Math.log2(Math.max(bitmap.width, bitmap.height))) + 1;
            const t = device.createTexture({ size: [bitmap.width, bitmap.height], format: textureFormat, mipLevelCount: levels, usage: TEX.TEXTURE_BINDING | TEX.COPY_DST | TEX.RENDER_ATTACHMENT });
            device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: t }, [bitmap.width, bitmap.height]);
            mipmaps(t, textureFormat, levels);
            return t.createView();
          })()));
        }
        return texture;
      };
      const materials = await Promise.all(model.materials.map(async (m) => {
        const first = model.textures[[m.colorTex, m.surfaceTex, m.normalTex, m.occlusionTex, m.emissiveTex].find((t) => t >= 0) ?? -1];
        return makeMaterial(
          [...m.color, ...m.emissive, 0, m.metallic, m.roughness, m.cutoff, m.normalScale, m.occlusionTex >= 0 ? m.occlusionStrength : 0, m.normalTex >= 0 ? 1 : 0, 0, 0, 1/*gltfx*/, +!!m.unlit/*/gltfx*/],
          await Promise.all([view(m.colorTex, true, WHITE), view(m.surfaceTex, false, WHITE), view(m.normalTex, false, FLAT), view(m.occlusionTex, false, WHITE), view(m.emissiveTex, true, WHITE)]),
          sampler(first?.wrapS ?? 'repeat', first?.wrapT ?? 'repeat', first?.smooth ?? true),
        );
      }));
      const parts = model.parts.filter((p) => p.data.length).map((p) => {
        const mesh = upload(p.data, materials[p.material], p.band);
        /*tint*/if (p.tint) device.queue.writeBuffer((mesh.tint = device.createBuffer({ size: p.tint.byteLength, usage: USAGE.VERTEX | USAGE.COPY_DST })), 0, p.tint);/*/tint*/
        return mesh;
      });
      if (!parts.length) return;
      meshes.set(name, parts);
      fresh = 0;
      /*play*/moving.delete(name);/*/play*/
      if (model.clips.length) moving.set(name, model.poses(
        () => parts.map((p) => ({ ...upload(new Float32Array(p.count * 8), p.material)/*tint*/, tint: p.tint/*/tint*/ })),
        (into, data) => into.forEach((mesh, i) => device.queue.writeBuffer(mesh.buffer, 0, data[i])),
      ));
    },/*/gltf*/
    draw(boxes, eye, target, fovDeg, lamps, sky, same) {
      last = [boxes, eye, target, fovDeg, lamps, sky];
      // Boxes that are no longer as they were need their instances made again, by whichever frame is drawn next.
      const n = fits ? Math.min(Math.max(sky[8] | 0, 1), 4) : 1;
      if (!same || n !== split) fresh = 0;
      split = n;
      post = made?.on(sky);
      sized();
      if (context) render(...last, context.getCurrentTexture());
    },
    // The canvas cannot be read back reliably: with software rendering on Linux it comes
    // back blank. So the last frame is drawn again into a texture and copied out of that.
    // `live`: drawn once, after the frames before, as the next frame on a screen would be (for
    // temporal upscaling, the history kept); otherwise as a picture, the same however it got there.
    async read(live = false) {
      if (!last) return null;
      const w = canvas.width, h = canvas.height, rowBytes = Math.ceil((w * 4) / 256) * 256;
      const texture = device.createTexture({ size: [w, h], format, usage: TEX.RENDER_ATTACHMENT | TEX.COPY_SRC });
      const buffer = device.createBuffer({ size: rowBytes * h, usage: USAGE.COPY_DST | USAGE.MAP_READ });
      for (let i = live ? 1 : post?.still() ?? 1; i--;) render(...last, texture);
      // A shader's pipeline may only now have been asked for: the picture waits for it.
      /*shaders*/while (await own?.settled()) for (let i = live ? 1 : post?.still() ?? 1; i--;) render(...last, texture);/*/shaders*/
      const encoder = device.createCommandEncoder();
      encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: rowBytes }, [w, h]);
      device.queue.submit([encoder.finish()]);
      await buffer.mapAsync((globalThis as any).GPUMapMode.READ);
      const padded = new Uint8Array(buffer.getMappedRange()), rgba = new Uint8ClampedArray(w * h * 4);
      const swap = String(format).startsWith('bgra');
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const from = y * rowBytes + x * 4, to = (y * w + x) * 4;
        rgba[to] = padded[from + (swap ? 2 : 0)];
        rgba[to + 1] = padded[from + 1];
        rgba[to + 2] = padded[from + (swap ? 0 : 2)];
        rgba[to + 3] = 255;
      }
      buffer.unmap();
      buffer.destroy();
      texture.destroy();
      return { width: w, height: h, rgba };
    },
  };
}
