// Post effects for the WebGPU renderer (`sky bloom=`, `sky ao=`): the part `post`, which a build
// ships only to a game that names one. With it the frame is drawn in a few more passes of the
// render graph (`web/graph.ts`): the main pass writes linear light, not yet tone mapped, into
// `hdr`, and `tone` tone maps it into the frame. Between the two:
//
// - Glow (`bloom`): `bright` keeps of the light what is brighter than 1, at half size;
//   `down2`..`down4` halve that three times; `up3`..`up1` bring it back, each adding the level it
//   reaches (a blur that grows with each level, after the dual filter of Marius Bjørge,
//   SIGGRAPH 2015); `tone` adds the glow to the light.
// - Ambient occlusion (`ao`): `ao` reads the main pass's depth and darkens, at half size, where
//   nearby surfaces close a point in (after the Alchemy obscurance of McGuire et al., HPG 2011,
//   with its samples on a spiral as in their Scalable Ambient Obscurance, HPG 2012); `blur`
//   smooths that without blurring across edges in depth; `tone` multiplies the light by it.
//   It darkens only the ambient part of the light: with it the main pass writes, beside the light,
//   the share of it that is ambient (by luminance, after fog; for the plain material the constant
//   term of its light) into a second, one-channel target, and `tone` takes the occluded part of
//   that share away. Light from the sun and the lamps, and what a surface gives off, stay.
// - Temporal upscaling (`taa`): the main pass draws at a share of the frame's pixels (the sky's
//   `taa`, times the graphics step's own share), its samples moved a different part of a texel
//   each frame (a Halton sequence of 8); `taa` rebuilds the whole frame in a texture the part
//   keeps from frame to frame: it takes the frame before from where the nearest surface round
//   each pixel was (the main pass writes, beside the light, how far each surface moved on screen,
//   from its instance's matrix of the frame before and the camera's; where nothing was drawn, the
//   camera's motion from depth; a model's own animation is not followed), keeps it inside the spread of this frame's samples round the pixel (so what moved
//   leaves little trail) and blends in this frame's samples by how near they fall (after Karis,
//   "High Quality Temporal Supersampling", SIGGRAPH 2014, in light squashed by 1 / (1 + brightest
//   channel) so a lone bright sample does not flicker). Glow and `tone` then read that frame.
// - Depth of field (`dof`, the part dof, marked): `dof` blurs the light (after `taa`) by how far each point
//   is from the focus (`sky dof dofrange dofblur`), into `focus`, which the glow and `tone` read instead.
// - Colour grading (`sky bright contrast sat vignette`, the part grade, marked): `tone` grades the colour it
//   writes, after tone mapping and the gamma. Either part turns this one on by itself.
//
// The main shader is the renderer's own (`MAIN` in web/gpu.ts) with its two last lines changed,
// so the two cannot drift: metallic-roughness materials leave the tone mapping to `tone`, and
// the plain material, which is not tone mapped, writes its color in linear light with alpha 0,
// which tells `tone` to leave it as it is. So without an effect a plain scene looks as it does
// without this part.
//
// WebGPU's types are not declared here, so its objects are `any`.
import type { Kind, Pass } from './graph.ts';

const HDR = 'rgba16float', AO = 'r8unorm', MOTION = 'rg16float';
const LEVELS = 4;

// What the shader text below does, said here: a build ships that text as written.
//   `fn bright(`: the share of the light above 1, by its brightest channel, from four texels at once (the sampler blends them).
//   `fn down(`: four samples half a texel off the middle on the diagonals: sixteen texels of the level above.
//   `fn up(`: the level below, blended from four samples a texel off, added to this level.
//   `fn tone(`: the light less its ambient share `m` as far as it is occluded, plus the glow; alpha 1 (metallic-roughness)
//     is tone mapped, alpha 0 (the plain material and the sky) only cut at 1. Without glow `b` is black, without occlusion `o` white.
const POST = (neutral: string) => `
@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var b: texture_2d<f32>;
@group(0) @binding(2) var s: sampler;
@group(0) @binding(3) var<uniform> glow: vec4f;
@group(0) @binding(4) var o: texture_2d<f32>;
@group(0) @binding(5) var m: texture_2d<f32>;
/*grade*/@group(0) @binding(6) var<uniform> g: vec4f;
fn grade(c: vec3f, uv: vec2f) -> vec3f {
  let b = (c * g.x - 0.5) * g.y + 0.5;
  let d = uv - 0.5;
  return clamp(mix(vec3f(dot(b, vec3f(0.2126, 0.7152, 0.0722))), b, g.z) * (1.0 - g.w * dot(d, d) * 2.0), vec3f(0.0), vec3f(1.0));
}/*/grade*/
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var r: Out;
  r.clip = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  r.uv = vec2f(p.x, 1.0 - p.y);
  return r;
}
${neutral}
fn four(t: texture_2d<f32>, uv: vec2f, d: f32) -> vec3f {
  let k = d / vec2f(textureDimensions(t));
  return (textureSample(t, s, uv + vec2f(-k.x, -k.y)).rgb + textureSample(t, s, uv + vec2f(k.x, -k.y)).rgb
    + textureSample(t, s, uv + vec2f(-k.x, k.y)).rgb + textureSample(t, s, uv + k).rgb) * 0.25;
}
@fragment fn bright(f: Out) -> @location(0) vec4f {
  let c = four(a, f.uv, 0.5);
  let peak = max(c.r, max(c.g, c.b));
  return vec4f(c * max(peak - 1.0, 0.0) / max(peak, 0.0001), 1.0);
}
@fragment fn down(f: Out) -> @location(0) vec4f { return vec4f(four(a, f.uv, 0.5), 1.0); }
@fragment fn up(f: Out) -> @location(0) vec4f { return vec4f(four(a, f.uv, 1.0) + textureSample(b, s, f.uv).rgb, 1.0); }
@fragment fn tone(f: Out) -> @location(0) vec4f {
  let h = textureSample(a, s, f.uv);
  let c = h.rgb * (1.0 - textureSample(m, s, f.uv).r * (1.0 - textureSample(o, s, f.uv).r)) + textureSample(b, s, f.uv).rgb * glow.x / ${LEVELS}.0;
  var x = pow(mix(min(c, vec3f(1.0)), neutral(c), h.a), vec3f(1.0 / 2.2));
  /*grade*/x = grade(x, f.uv);/*/grade*/
  return vec4f(x, 1.0);
}`;

// The occlusion's own shaders: they read the main pass's depth, which is multisampled (its first sample).
//   `fn at(`: the point a pixel of depth shows, in the camera's space (z: distance ahead), from the
//     projection of web/mesh.ts `perspective01` (near 0.1, far 200); `p.y` is 1/tan(fov/2).
//   `fn ao(`: the normal from the nearer of each pair of neighbours (so an edge does not bend it), then
//     12 points on a spiral, turned one of 16 ways by where the pixel is in a 4x4 tile (so `blur` evens them out), over a disc of RADIUS world units: each
//     closes the point in by how far it is above its surface, less the further it is (Alchemy).
//   `fn blur(`: the 4x4 half-size texels round this one, each weighed by how near its depth is.
const RADIUS = 0.8;
const OCCLUSION = `
@group(0) @binding(0) var d: texture_depth_multisampled_2d;
@group(0) @binding(1) var<uniform> p: vec4f;
@group(0) @binding(2) var t: texture_2d<f32>;
fn z(q: vec2i) -> f32 { return 20.0 / (200.0 - textureLoad(d, clamp(q, vec2i(0), vec2i(textureDimensions(d)) - 1), 0) * 199.9); }
fn at(q: vec2i) -> vec3f {
  let size = vec2f(textureDimensions(d));
  let n = (vec2f(q) + 0.5) / size * 2.0 - 1.0;
  let k = z(q);
  return vec3f(n.x * size.x / size.y, -n.y, p.y) * k / p.y;
}
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn ao(@builtin(position) f: vec4f) -> @location(0) vec4f {
  let q = vec2i(f.xy) * 2;
  if (textureLoad(d, q, 0) >= 1.0) { return vec4f(1.0); }
  let c = at(q);
  let r = at(q + vec2i(1, 0)) - c; let l = c - at(q - vec2i(1, 0));
  let u = at(q + vec2i(0, 1)) - c; let w = c - at(q - vec2i(0, 1));
  var n = normalize(cross(select(l, r, abs(r.z) < abs(l.z)), select(w, u, abs(u.z) < abs(w.z))));
  if (dot(n, c) > 0.0) { n = -n; }
  let reach = min(${RADIUS} * p.y * 0.5 * f32(textureDimensions(d).y) / c.z, 96.0);
  let h = vec2u(f.xy) & vec2u(3u);
  let turn = f32(h.x * 4u + h.y) * 0.3927;
  var sum = 0.0;
  for (var i = 0; i < 12; i++) {
    let k = (f32(i) + 0.5) / 12.0;
    let angle = f32(i) * 2.3999 + turn;
    let v = at(q + vec2i(vec2f(cos(angle), sin(angle)) * k * reach)) - c;
    let vv = dot(v, v);
    sum += max(dot(v, n) - 0.002 * c.z, 0.0) / (vv + 0.01) * max(1.0 - vv / ${RADIUS * RADIUS}, 0.0);
  }
  return vec4f(clamp(1.0 - p.x * sum / 4.0, 0.0, 1.0));
}
@fragment fn blur(@builtin(position) f: vec4f) -> @location(0) vec4f {
  let h = vec2i(f.xy);
  let c = z(h * 2);
  var sum = 0.0; var weight = 0.0;
  for (var y = -2; y < 2; y++) { for (var x = -2; x < 2; x++) {
    let e = clamp(h + vec2i(x, y), vec2i(0), vec2i(textureDimensions(t)) - 1);
    let k = 1.0 / (0.001 + abs(z(e * 2) - c) / c);
    sum += textureLoad(t, e, 0).r * k; weight += k;
  } }
  return vec4f(sum / weight);
}`;

// Temporal upscaling's shader. `a`: this frame's light, at the share drawn; `d`: its depth; `h`: the frame before, whole.
//   `u.back`: from this frame's clip space (unmoved) to the frame before's, for where nothing was drawn; `v`: how far the surface moved (uv). `u.jitter.xy`: where this frame's
//   samples lie in their texels (texels, y down); `z`: frames since the history was last thrown away.
//   `fn taa(`: this pixel's place among the samples; the 3x3 samples round it, each weighed by how near it
//     falls in output pixels, their spread (mean and deviation) and the nearest depth among them; from
//     that sample's move (from that depth where nothing was drawn), where the pixel was; the frame before from there, kept in the spread, blended with this
//     frame by how near its nearest sample fell, at least a tenth (an even average of the frames since a reset until then).
const TEMPORAL = `
@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var d: texture_depth_multisampled_2d;
@group(0) @binding(2) var h: texture_2d<f32>;
@group(0) @binding(3) var s: sampler;
struct Taa { back: mat4x4f, jitter: vec4f };
@group(0) @binding(4) var<uniform> u: Taa;
@group(0) @binding(5) var v: texture_2d<f32>;
fn squash(c: vec4f) -> vec4f { return vec4f(c.rgb / (1.0 + max(c.r, max(c.g, c.b))), c.a); }
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
@fragment fn taa(@builtin(position) f: vec4f) -> @location(0) vec4f {
  let out = vec2f(textureDimensions(h));
  let size = vec2f(textureDimensions(a));
  let uv = f.xy / out;
  let p = uv * size - 0.5 - u.jitter.xy;
  let base = vec2i(round(p));
  var sum = vec4f(0.0); var weight = 0.0; var m1 = vec4f(0.0); var m2 = vec4f(0.0); var near = 1.0; var at = base; var most = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let q = clamp(base + vec2i(x, y), vec2i(0), vec2i(size) - 1);
    let c = squash(textureLoad(a, q, 0));
    let e = (vec2f(q) - p) * out / size;
    let w = exp(-2.0 * dot(e, e));
    sum += c * w; weight += w; m1 += c; m2 += c * c; most = max(most, w);
    let z = textureLoad(d, q, 0);
    if (z < near) { near = z; at = q; }
  } }
  var c = sum / max(weight, 0.0001);
  let sp = (vec2f(at) + 0.5 + u.jitter.xy) / size;
  let b = u.back * vec4f(sp.x * 2.0 - 1.0, 1.0 - sp.y * 2.0, near, 1.0);
  var was = vec2f(b.x / b.w, -b.y / b.w) * 0.5 + 0.5 + uv - sp;
  if (near < 1.0) { was = uv - textureLoad(v, at, 0).xy; }
  if (u.jitter.z > 0.5 && all(was == clamp(was, vec2f(0.0), vec2f(1.0)))) {
    let mean = m1 / 9.0;
    let spread = sqrt(max(m2 / 9.0 - mean * mean, vec4f(0.0))) * 1.25;
    let past = clamp(squash(textureSampleLevel(h, s, was, 0.0)), mean - spread, mean + spread);
    c = mix(past, c, most * max(1.0 / (u.jitter.z + 1.0), 0.1));
  }
  return vec4f(c.rgb / max(1.0 - max(c.r, max(c.g, c.b)), 0.001), c.a);
}`;

/*dof*/
// Depth of field's shader (`sky dof`, the part dof). `a`: the light (after `taa`, if any); `d`: the main pass's depth;
// `u`: focus distance, range, most blur (pixels).
//   `fn near(`: a point's distance ahead (as `z(` above) and its blur: none within `range` of the focus, growing to the most
//     at twice that (`coc`, below).
//   `fn dof(`: 24 samples over a disc of the most blur, evenly by area (r = sqrt(k)); each counts where its own blur
//     reaches this pixel, and one further off than this pixel only as far as this pixel's blur reaches too (so a sharp
//     thing in front keeps its edge and does not take on the blur behind it).
const FOCUS = `
@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var d: texture_depth_multisampled_2d;
@group(0) @binding(2) var s: sampler;
@group(0) @binding(3) var<uniform> u: vec4f;
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
fn near(uv: vec2f) -> vec2f {
  let size = vec2i(textureDimensions(d));
  let z = 20.0 / (200.0 - textureLoad(d, clamp(vec2i(uv * vec2f(size)), vec2i(0), size - 1), 0) * 199.9);
  return vec2f(u.z * clamp(abs(z - u.x) / u.y - 1.0, 0.0, 1.0), z);
}
@fragment fn dof(@builtin(position) f: vec4f) -> @location(0) vec4f {
  let out = vec2f(textureDimensions(a));
  let uv = f.xy / out;
  let c = near(uv);
  var sum = textureSampleLevel(a, s, uv, 0.0); var weight = 1.0;
  for (var i = 0; i < 24; i++) {
    let k = sqrt((f32(i) + 0.5) / 24.0) * u.z;
    let angle = f32(i) * 2.3999;
    let q = uv + vec2f(cos(angle), sin(angle)) * k / out;
    let e = near(q);
    let w = clamp(select(e.x, min(e.x, c.x), e.y > c.y) - k + 1.0, 0.0, 1.0);
    sum += textureSampleLevel(a, s, q, 0.0) * w; weight += w;
  }
  return sum / weight;
}`;

/** How far out of focus a point at distance `z` ahead is, in pixels of blur (its circle of confusion), as `near(` in the
 * shader: none within `range` of `focus`, then growing evenly to `blur` at twice `range` and that beyond. For tests. */
export const coc = (z: number, focus: number, range: number, blur: number): number => blur * Math.min(Math.max(Math.abs(z - focus) / range - 1, 0), 1);
/*/dof*/

/** a * b, 4x4 matrices by columns. */
const mul = (a: ArrayLike<number>, b: ArrayLike<number>): number[] => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i & 3)] * b[(i & ~3) + k], 0));

/** The inverse of a 4x4 matrix, by Gauss-Jordan elimination with the largest pivot. */
export function invert(m: ArrayLike<number>): number[] {
  // Rows of [m | I], m read by columns.
  const r = [0, 1, 2, 3].map((i) => [0, 1, 2, 3].map((j) => m[j * 4 + i]).concat([0, 1, 2, 3].map((j) => +(i === j))));
  for (let c = 0; c < 4; c++) {
    const p = r.slice(c).reduce((best, row, k) => (Math.abs(row[c]) > Math.abs(r[best][c]) ? c + k : best), c);
    [r[c], r[p]] = [r[p], r[c]];
    const k = r[c][c] || 1e-30;
    r[c] = r[c].map((x) => x / k);
    for (let i = 0; i < 4; i++) if (i !== c) { const f = r[i][c]; r[i] = r[i].map((x, j) => x - f * r[c][j]); }
  }
  return Array.from({ length: 16 }, (_, i) => r[i & 3][4 + (i >> 2)]);
}

/** The n-th point (from 1) of the Halton sequence in base `b`, in [0, 1). */
export const halton = (n: number, b: number): number => {
  let x = 0;
  for (let f = 1 / b; n; f /= b, n = Math.floor(n / b)) x += f * (n % b);
  return x;
};
const PHASES = 8;

/*grade*/
/** What `grade(` in `tone` does to a tone-mapped colour `c` (0..1, after the gamma) at `uv` (0..1 across the frame), for the
 * sky's `g` = [bright, contrast, sat, vignette]: times bright; away from mid grey by contrast; from its luminance (Rec. 709)
 * by sat; darker towards the corners by vignette (by the square of the distance from the middle: a corner times 1 - vignette,
 * the middle of a side 1 - vignette / 2); then cut to 0..1. The shader's own maths, for tests. */
export const grade = (c: number[], uv: number[], g: number[]): number[] => {
  const b = c.map((x) => (x * g[0] - 0.5) * g[1] + 0.5);
  const l = b[0] * 0.2126 + b[1] * 0.7152 + b[2] * 0.0722, d = uv.map((x) => x - 0.5);
  return b.map((x) => Math.min(Math.max((l + (x - l) * g[2]) * (1 - g[3] * (d[0] * d[0] + d[1] * d[1]) * 2), 0), 1));
};
/*/grade*/

/**
 * The main shader as `post` draws with it: linear light out, tone mapping left to the pass `tone`.
 * `ao`: also the share of the light that is ambient, at location 1, for `tone` to occlude.
 * `motion`: also how far the surface moved on screen since the frame before (uv, y down), at the
 * next location, for `taa`: from each instance's matrix of the frame before (locations 8 to 11, a
 * third vertex buffer) and the camera's (`frame.was`, after the lamps).
 */
export function linearMain(main: string, ao = false, motion = false): string {
  const swap = (from: string | RegExp, to: string): void => {
    if (typeof from === 'string' ? !main.includes(from) : !from.test(main)) throw new Error(`post: the main shader no longer has ${from}`);
    main = main.replace(from, to);
  };
  // The metallic-roughness end first: its last line is the same as the plain material's.
  // With `ao` or `motion` each end returns the light `out` (of `l`, the light after fog), with `ao`
  // its ambient share, by luminance, and with `motion` the surface's move.
  const lit = (light: string, out: string, alpha: number, ambient: string): string =>
    `let l = ${light};\n  return Lit(vec4f(${out}, ${alpha}.0)${ao ? `, vec4f(dot(${ambient} * (1.0 - fog), Y) / max(dot(l, Y), 0.0001))` : ''}${motion ? ', vec4f((f.now.xy / f.now.w - f.was.xy / f.was.w) * vec2f(0.5, -0.5), 0.0, 1.0)' : ''});`;
  const both = ao || motion;
  // (A built game's shaders have no indentation: src/squeeze.ts, `/*shader*/`.)
  swap(/let c = pow\(neutral\(linear\), vec3f\(1\.0 \/ 2\.2\)\);\n\s*return vec4f\(mix\(c, haze, fog\), 1\.0\);/, both
    ? lit('mix(linear, pow(haze, vec3f(2.2)), fog)', 'l', 1, 'ambient * frame.sky.a')
    : 'return vec4f(mix(linear, pow(haze, vec3f(2.2)), fog), 1.0);');
  // The plain material's light is not linear: its share (of its constant term) is taken before the gamma.
  swap('return vec4f(mix(c, haze, fog), 1.0);', both
    ? lit('mix(c, haze, fog)', 'pow(l, vec3f(2.2))', 0, 'f.color * 0.52 * frame.sky.a')
    : 'return vec4f(pow(mix(c, haze, fog), vec3f(2.2)), 0.0);');
  // The plain material's constant term, said above.
  if (ao) swap('vec3f(0.52 + 0.44 * sun', 'vec3f(0.52 + 0.44 * sun');
  if (both) {
    swap('front: bool) -> @location(0) vec4f {', 'front: bool) -> Lit {');
    main += `\nstruct Lit { @location(0) light: vec4f${ao ? ', @location(1) ambient: vec4f' : ''}${motion ? `, @location(${+ao + 1}) motion: vec4f` : ''} };\nconst Y = vec3f(0.2126, 0.7152, 0.0722);\n`;
  }
  // Temporal upscaling moves the samples by a part of a texel (frame.count.zw, in clip space; 0 without it).
  // With `motion` the vertex also gives where it is now and was, in clip space, before that move.
  swap('o.clip = frame.vp * world;', `o.clip = frame.vp * world;${motion ? '\n  o.now = o.clip;\n  o.was = frame.was * (mat4x4f(v.p0, v.p1, v.p2, v.p3) * vec4f(v.pos, 1.0));' : ''}\n  o.clip = vec4f(o.clip.xy + frame.count.zw * o.clip.w, o.clip.zw);`);
  if (motion) {
    swap(/lamps: array<Lamp, \d+>/, '$&, was: mat4x4f');
    swap('@location(7) uv: vec2f,', '@location(7) uv: vec2f, @location(8) p0: vec4f, @location(9) p1: vec4f, @location(10) p2: vec4f, @location(11) p3: vec4f,');
    swap('@location(4) uv: vec2f,', '@location(4) uv: vec2f, @location(5) now: vec4f, @location(6) was: vec4f,');
  }
  return main;
}

/**
 * The frame's passes with post effects: the renderer's own, the main pass resolving into `hdr`,
 * the chain of each effect asked for (`glow`, `ao`, `taa`) and `tone`; with `ao` the main pass also
 * resolves the ambient share into `share`, with `taa` how far each pixel's surface moved into `motion`. `tone` reads `u1`, `o2` and `share` either way: without
 * that effect the texture has no kind and nothing writes it, and `run` binds a stand-in. `taa` writes `t`, which has no kind either: the part keeps it from frame to frame.
 */
export function postPasses(passes: Pass[], glow = true, ao = false, taa = false/*dof*/, dof = false/*/dof*/): Pass[] {
  const out = passes.map((p) => ({ ...p, writes: p.writes.flatMap((t) => (t !== 'frame' ? [t] : ['hdr', ...(ao ? ['ambient', 'share'] : []), ...(taa ? ['moved', 'motion'] : [])])) }));
  let light = taa ? 't' : 'hdr';
  if (taa) out.push({ name: 'taa', reads: ['hdr', 'depth', 'motion'], writes: ['t'] });
  // Depth of field blurs the light (after `taa`) into `focus`, which the glow and `tone` then read.
  /*dof*/if (dof) out.push({ name: 'dof', reads: [light, 'depth'], writes: [(light = 'focus')] });/*/dof*/
  if (glow) {
    out.push({ name: 'bright', reads: [light], writes: ['d1'] });
    for (let k = 2; k <= LEVELS; k++) out.push({ name: `down${k}`, reads: [`d${k - 1}`], writes: [`d${k}`] });
    for (let k = LEVELS - 1; k >= 1; k--) out.push({ name: `up${k}`, reads: [k === LEVELS - 1 ? `d${LEVELS}` : `u${k + 1}`, `d${k}`], writes: [`u${k}`] });
  }
  if (ao) out.push({ name: 'ao', reads: ['depth'], writes: ['o1'] }, { name: 'blur', reads: ['o1', 'depth'], writes: ['o2'] });
  out.push({ name: 'tone', reads: [light, 'u1', 'o2', 'share'], writes: ['frame'] });
  return out;
}

/**
 * The textures' kinds with post effects, from the renderer's own for a w x h frame. `share`: the
 * share of the frame's pixels (each way) the main pass draws, below 1 only with temporal upscaling;
 * the occlusion is at half of that (the ambient share, multisampled as the main pass and resolved,
 * at all of it; with `taa` the motion too), the glow at half of the whole frame and less.
 */
export function postKinds(kinds: Map<string, Kind>, w: number, h: number, glow = true, ao = false, share = 1, taa = false/*dof*/, dof = false/*/dof*/): Map<string, Kind> {
  const out = new Map(kinds);
  const sw = Math.max(1, Math.round(w * share)), sh = Math.max(1, Math.round(h * share));
  out.set('color', { ...out.get('color')!, w: sw, h: sh, format: HDR });
  out.set('depth', { ...out.get('depth')!, w: sw, h: sh });
  out.set('hdr', { w: sw, h: sh, format: HDR, samples: 1 });
  const half = (k: number, format: string, x = w, y = h): Kind => ({ w: Math.max(1, x >> k), h: Math.max(1, y >> k), format, samples: 1 });
  if (glow) for (let k = 1; k <= LEVELS; k++) {
    out.set(`d${k}`, half(k, HDR));
    if (k < LEVELS) out.set(`u${k}`, half(k, HDR));
  }
  if (ao) {
    out.set('o1', half(1, AO, sw, sh)); out.set('o2', half(1, AO, sw, sh));
    out.set('ambient', { ...out.get('color')!, format: AO }); out.set('share', half(0, AO, sw, sh));
  }
  if (taa) { out.set('moved', { ...out.get('color')!, format: MOTION }); out.set('motion', half(0, MOTION, sw, sh)); }
  /*dof*/if (dof) out.set('focus', half(0, HDR));/*/dof*/
  return out;
}

/**
 * What the renderer asks of the part. `desc`: its main pipeline's description, whose layout the
 * linear-light pipeline shares, so the frame's and the materials' bind groups serve both.
 * `code`: its main shader. `format`: the frame's. `frame`: its frame's numbers as they go to the
 * GPU, where the part reads the camera's matrix.
 */
export function makePost(device: any, desc: any, code: string, format: string, frame: Float32Array) {
  const shaders = device.createShaderModule({ code: POST(code.match(/fn neutral[^]*?\n}/)![0]) });
  const occlusion = device.createShaderModule({ code: OCCLUSION });
  const temporal = device.createShaderModule({ code: TEMPORAL });
  const pipe = (from: any, entryPoint: string, target: string): any => device.createRenderPipeline({
    layout: 'auto', vertex: { module: from, entryPoint: 'vs' }, fragment: { module: from, entryPoint, targets: [{ format: target }] },
  });
  const pipes: Record<string, any> = {
    bright: pipe(shaders, 'bright', HDR), down: pipe(shaders, 'down', HDR), up: pipe(shaders, 'up', HDR), tone: pipe(shaders, 'tone', format),
    ao: pipe(occlusion, 'ao', AO), blur: pipe(occlusion, 'blur', AO), taa: pipe(temporal, 'taa', HDR),
  };
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const usage = (globalThis as any).GPUBufferUsage.UNIFORM | (globalThis as any).GPUBufferUsage.COPY_DST;
  const TEX = (globalThis as any).GPUTextureUsage;
  const glowBuffer = device.createBuffer({ size: 16, usage }), aoBuffer = device.createBuffer({ size: 16, usage }), taaBuffer = device.createBuffer({ size: 80, usage });
  // Depth of field (`sky dof dofrange dofblur`, the part dof), from sky[16..18].
  /*dof*/pipes.dof = pipe(device.createShaderModule({ code: FOCUS }), 'dof', HDR);
  const dofBuffer = device.createBuffer({ size: 16, usage });
  let focus = false;/*/dof*/
  // Stand-ins for an effect that is off: no glow (black), no occlusion (white).
  const pixel = (v: number): any => {
    const texture = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TEX.TEXTURE_BINDING | TEX.COPY_DST });
    device.queue.writeTexture({ texture }, new Uint8Array([v, v, v, 255]), {}, [1, 1]);
    return texture;
  };
  const stand = new Map([['u1', pixel(0)], ['o2', pixel(255)], ['share', pixel(0)]]);
  // The main pipeline, with or without the ambient share (k & 1) and the motion (k & 2) as more targets, made when first drawn with.
  // With the motion it reads one more vertex buffer: each instance's matrix of the frame before.
  // Another part may change the renderer's main pipeline after this one is made (clustered lighting,
  // web/cluster.ts, puts its shader in `desc.code`): then the pipelines are made again, from that.
  let mains: any[] = [], from = desc.vertex.module;
  const more = (k: number): string[] => [...(k & 1 ? [AO] : []), ...(k & 2 ? [MOTION] : [])];
  const main = (k: number): any => (from === desc.vertex.module ? mains : (from = desc.vertex.module, mains = []))[k] ??= ((module: any) => device.createRenderPipeline({
    ...desc,
    vertex: { ...desc.vertex, module, buffers: [...desc.vertex.buffers, ...(k & 2 ? [{ arrayStride: 64, stepMode: 'instance', attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: 8 + i, offset: i * 16, format: 'float32x4' })) }] : [])] },
    fragment: { module, entryPoint: 'fs', targets: [HDR, ...more(k)].map((f) => ({ format: f })) },
  }))(device.createShaderModule({ code: linearMain(desc.code ?? code, !!(k & 1), k > 1) }));
  // Each instance's matrix of the frame before (`priors`, on the GPU `priorBuffer`), from what each box
  // (by itself: a renderer keeps a box's object while the thing is there) was put as, at the build of
  // the instances before (`built` counts them). `stir`: some box moved in this build; `stirred`: in the last,
  // so the next frame builds again, for the motion to come back to nothing.
  const boxes = new WeakMap<object, { n: number; was: Float32Array; now: Float32Array }>();
  let priors = new Float32Array(256 * 16), priorBuffer: any, built = 0, stir = false, stirred = true;
  let glow = false, ao = false, taa = 0, all = new Map<string, Pass>();
  // Colour grading (`sky bright contrast sat vignette`, the part grade), from sky[11..14]: in `tone`, on even when no other effect is.
  /*grade*/let graded = false;
  const gradeBuffer = device.createBuffer({ size: 16, usage });/*/grade*/
  // Temporal upscaling: the share drawn (each way), the size drawn at, the two frames it keeps
  // (`t` is the one written last), frames since they were last thrown away, the camera before.
  // `calm`: frames since the camera or a box last moved.
  let share = 1, drawn = [1, 1], kept: any[] = [], frames = 0, before: number[] = [], calm = 0;
  const mine = new Map<string, any>();
  // Where the samples go in the frame `frames` is about to count: into the last sky the renderer
  // was given, whose numbers from the seventh on go to the GPU as frame.count.zw.
  let held: number[] = [];
  const move = (): void => {
    const n = (frames % PHASES) + 1;
    held[6] = taa ? (1 - 2 * halton(n, 2)) / drawn[0] : 0;
    held[7] = taa ? (2 * halton(n, 3) - 1) / drawn[1] : 0;
  };
  const self = {
    /** The effects the sky asks for (sky[4] glow, sky[5] occlusion, sky[6] temporal upscaling); none: undefined, and the renderer draws as it does without the part. sky[6] and sky[7] are then where the samples move this frame. */
    on(sky: number[]): typeof self | undefined {
      glow = sky[4] > 0;
      ao = sky[5] > 0;
      taa = sky[6] > 0 ? Math.min(Math.max(sky[6], 0.25), 1) : 0;
      held = sky;
      /*grade*/graded = [1, 1, 1, 0].some((d, i) => (sky[11 + i] ?? d) !== d);/*/grade*/
      /*dof*/focus = sky[16] > 0;/*/dof*/
      all = new Map(postPasses([], true, true, !!taa/*dof*/, focus/*/dof*/).map((p) => [p.name, p]));
      move();
      return glow || ao || taa/*grade*/ || graded/*/grade*//*dof*/ || focus/*/dof*/ ? self : undefined;
    },
    /** The share of the page's pixels the canvas takes for a graphics step's `scale`: with temporal upscaling all of them, the main pass drawing the share. */
    scale(scale: number): number {
      share = taa ? scale * taa : 1;
      return taa ? 1 : scale;
    },
    /** Which effects the textures were planned for. */
    get key(): string { return `${glow}${ao}${taa}${share}`/*dof*/ + focus/*/dof*/; },
    /** The main pass keeps its depth only for the occlusion and the upscaling to read. */
    get keep(): string { return ao || taa/*dof*/ || focus/*/dof*/ ? 'store' : 'discard'; },
    passes: (passes: Pass[]): Pass[] => postPasses(passes, glow, ao, !!taa/*dof*/, focus/*/dof*/),
    kinds(kinds: Map<string, Kind>, w: number, h: number): Map<string, Kind> {
      const out = postKinds(kinds, w, h, glow, ao, share, !!taa/*dof*/, focus/*/dof*/);
      drawn = [out.get('hdr')!.w, out.get('hdr')!.h];
      kept.forEach((t) => t.destroy());
      kept = taa ? [0, 1].map(() => device.createTexture({ size: [w, h], format: HDR, usage: TEX.RENDER_ATTACHMENT | TEX.TEXTURE_BINDING })) : [];
      frames = 0;
      stirred = true;
      move();
      return out;
    },
    /** For a picture: the frames to draw so that it is the same however many were drawn before (the history is thrown away). */
    still(): number {
      frames = 0;
      move();
      return taa ? PHASES : 1;
    },
    /** With temporal upscaling: the instance at `at` of `m` (the `i`-th) is of box `b`; its matrix of the frame before goes to the `i`-th prior. */
    put(b: object, m: Float32Array, at: number, i: number): void {
      if (!taa) return;
      if (priors.length < i * 16 + 16) { const old = priors; priors = new Float32Array(old.length * 2); priors.set(old); }
      let k = boxes.get(b);
      if (!k) boxes.set(b, (k = { n: built, was: m.slice(at, at + 16), now: m.slice(at, at + 16) }));
      if (k.n !== built) {
        // Seen at the build before: what it was then is what it was. Not seen then: it was where it is.
        const seen = k.n === built - 1;
        [k.was, k.now] = [k.now, k.was];
        k.n = built;
        for (let j = 0; j < 16; j++) k.now[j] = m[at + j];
        if (!seen) k.was.set(k.now);
      }
      priors.set(k.was, i * 16);
      for (let j = 0; j < 16 && !stir; j++) stir = k.was[j] !== k.now[j];
    },
    /** The `n` instances are built: their priors go to the GPU. */
    flush(n: number): void {
      if (!taa) return;
      if (!priorBuffer || priorBuffer.size < priors.byteLength) {
        priorBuffer?.destroy();
        priorBuffer = device.createBuffer({ size: priors.byteLength, usage: (globalThis as any).GPUBufferUsage.VERTEX | (globalThis as any).GPUBufferUsage.COPY_DST });
      }
      device.queue.writeBuffer(priorBuffer, 0, priors, 0, n * 16);
      built++;
      stirred = stir;
      stir = false;
    },
    /** Temporal upscaling is on: the instances are numbered as the CPU built them (the priors follow them), so GPU culling (web/cull.ts) waits. */
    get taa(): boolean { return !!taa; },
    /** Some box moved at the last build of the instances (or they were never built for this): build them again. */
    get stirred(): boolean { return !!taa && stirred; },
    /** Into the main pass: the priors. */
    bind(pass: any): void { if (taa) pass.setVertexBuffer(desc.vertex.buffers.length, priorBuffer); },
    /** The picture still settles: fewer frames than a round of sample places since the camera and the boxes stopped. */
    more: (): boolean => !!taa && calm < PHASES,
    get main(): any { return main(+ao + 2 * +!!taa); },
    /** For another pipeline drawn in the main pass from the main shader (the game's own shaders, web/shader3.ts): what makes that shader's light linear, and the targets and vertex buffers it then has. */
    /*shaders*/get basis(): { key: string; linear: (code: string) => string; formats: string[]; buffers: any[] } {
      const k = +ao + 2 * +!!taa;
      return { key: `post${k}`, linear: (c) => linearMain(c, !!(k & 1), k > 1), formats: [HDR, ...more(k)], buffers: [...desc.vertex.buffers, ...(k & 2 ? [{ arrayStride: 64, stepMode: 'instance', attributes: [0, 1, 2, 3].map((i) => ({ shaderLocation: 8 + i, offset: i * 16, format: 'float32x4' })) }] : [])] };
    },/*/shaders*/
    /** The formats of the main pass's targets after the light (the ambient share, the motion): a pipeline drawn in it (the backdrop) has them too. */
    get extra(): string[] { return more(+ao + 2 * +!!taa); },
    /** The main pass's color targets: the light, cleared to the sky in linear light with alpha 0 (not tone mapped), with `ao` the ambient share, with `taa` the motion. */
    targets: (tex: Map<string, any>, sky: number[]): any[] => [['color', 'hdr', [sky[0] ** 2.2, sky[1] ** 2.2, sky[2] ** 2.2, 0]], ...(ao ? [['ambient', 'share', [0, 0, 0, 0]]] : []), ...(taa ? [['moved', 'motion', [0, 0, 0, 0]]] : [])]
      .map(([from, to, clearValue]) => ({ view: tex.get(from).createView(), resolveTarget: tex.get(to).createView(), clearValue, loadOp: 'clear', storeOp: 'discard' })),
    /** Runs the pass `name` if it is one of this part's; `into` is the frame's target, `sky` the frame's sky, `fovDeg` its field of view. */
    run(name: string, encoder: any, tex: Map<string, any>, into: any, timestampWrites: any, sky: number[], fovDeg: number): boolean {
      const p = all.get(name);
      if (!p) return false;
      const kind = name.replace(/\d/, ''), pipeline = pipes[kind];
      const view = (t: string): any => (tex.get(t) ?? mine.get(t) ?? stand.get(t)).createView();
      // Each binding's resource, by its number; the glow's passes read one or two levels, then the sampler.
      let bound: any[] = p.reads.map(view);
      if (kind === 'taa') {
        kept.reverse();
        mine.set('t', kept[0]);
        const vp = Array.from(frame.subarray(0, 16)), x = (-held[6] * drawn[0]) / 2, y = (held[7] * drawn[1]) / 2;
        device.queue.writeBuffer(taaBuffer, 0, new Float32Array([...(frames ? mul(before, invert(vp)) : vp), x, y, frames, 0]));
        bound = [view('hdr'), view('depth'), kept[1].createView(), sampler, { buffer: taaBuffer }, view('motion')];
        calm = !stirred && vp.every((v, i) => v === before[i]) ? calm + 1 : 0;
        before = vp;
        frames++;
        move();
      }/*dof*/ else if (kind === 'dof') {
        device.queue.writeBuffer(dofBuffer, 0, new Float32Array([sky[16], Math.max(sky[17], 0.01), sky[18], 0]));
        bound = [bound[0], view('depth'), sampler, { buffer: dofBuffer }];
      }/*/dof*/ else if (kind === 'ao') {
        device.queue.writeBuffer(aoBuffer, 0, new Float32Array([sky[5], 1 / Math.tan((fovDeg * Math.PI) / 360), 0, 0]));
        bound = [view('depth'), { buffer: aoBuffer }];
      } else if (kind === 'blur') bound = [view('depth'), , view('o1')];
      else {
        bound[2] = sampler;
        if (kind === 'tone') {
          device.queue.writeBuffer(glowBuffer, 0, new Float32Array([sky[4], 0, 0, 0]));
          bound = [bound[0], bound[1], sampler, { buffer: glowBuffer }, view('o2'), view('share')];
          /*grade*/device.queue.writeBuffer(gradeBuffer, 0, new Float32Array([1, 1, 1, 0].map((d, i) => sky[11 + i] ?? d)));
          bound[6] = { buffer: gradeBuffer };/*/grade*/
        }
      }
      const out = p.writes[0];
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: (out === 'frame' ? into : tex.get(out) ?? mine.get(out)).createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
        timestampWrites,
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: bound.flatMap((resource, binding) => (resource ? [{ binding, resource }] : [])) }));
      pass.draw(3);
      pass.end();
      return true;
    },
  };
  return self;
}

export type Post = ReturnType<typeof makePost>;
