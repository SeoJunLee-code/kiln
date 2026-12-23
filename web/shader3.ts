// Shaders in the 3D view, a part (`shaders`, in a game with the part `3d`): a thing's own material and corners
// (shader_type spatial), the sky (sky) and the whole view (canvas_item on an entity with no box). It changes neither
// renderer's shaders on disk: it puts the game's fragment() and vertex() into the main shader each has (web/gpu.ts MAIN,
// web/gl.ts VS and FS), at the lines named below, so that light, shadow and fog are the renderer's own; it says so when a
// line it needs is gone. The two get the same formulas from one place, and tests/shader.test.ts holds their pictures
// together. A pipeline is made while the game goes on, and until it is there (or for good, when the GPU refuses it) the
// thing is drawn plain.
import { named, unpacked, wgslType } from '../src/shader.ts';
import type { Shader } from '../src/shader.ts';
import type { Box3 } from './mesh.ts';
import { drop, wait } from './shaderfiles.ts';
import type { Use } from './shaderfiles.ts';
import { everywhere, link, painter, passed, staged } from './shader2.ts';

/** What the 3D view gives for a frame: TIME, the shaders of the whole view, the sky's, and the view's size in the page's pixels. */
export interface Now { time: number; wholes: Use[]; sky?: Use; cw: number; ch: number }
/** It is seen through: drawn after the rest, farthest first, and hides nothing behind it. */
export const clear = (sh: Shader): boolean => sh.modes.has('blend_add') || (sh.writes.has('ALPHA') && !sh.writes.has('ALPHA_SCISSOR_THRESHOLD'));
/** The rows and columns a box's side has when a vertex() bends it. */
const NET = 32;
/** The unit cube with NET x NET squares a side: position and normal, as web/mesh.ts `cube`. */
export function fine(cube: Float32Array): Float32Array {
  const out: number[] = [];
  for (let s = 0; s < 6; s++) {
    // Each side's first corner and the two ways along it, from its first triangle (0,0) (1,0) (1,1).
    const at = (i: number): number[] => [...cube.subarray((s * 6 + i) * 6, (s * 6 + i) * 6 + 3)], o = at(0), p = at(1), q = at(2), n = cube.subarray(s * 36 + 3, s * 36 + 6);
    for (let y = 0; y < NET; y++) for (let x = 0; x < NET; x++) for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) out.push(...o.map((c, k) => c + ((p[k] - c) * (x + i) + (q[k] - p[k]) * (y + j)) / NET), ...n);
  }
  return new Float32Array(out);
}
/** Things seen through after the rest, farthest from the eye first. */
export const sorted = (boxes: Box3[], eye: number[]): Box3[] => {
  const far = (b: Box3): number => b.p.reduce((s, c, i) => s + (c + b.s[i] / 2 - eye[i]) ** 2, 0), last = boxes.filter((b) => b.fx && clear(b.fx.sh));
  return last.length ? [...boxes.filter((b) => !b.fx || !clear(b.fx.sh)), ...last.sort((a, b) => far(b) - far(a))] : boxes;
};

// --- the same in both languages: `V` a vec3, `F` a float, and so on ---
const both = (text: string, wgsl: boolean): string => wgsl
  ? text.replace(/\bfn (\w+)\(([^)]*)\) (\w+) \{/g, (_, n, a, r) => `fn ${n}(${a.replace(/(\w+) (\w+)/g, (_x: string, t: string, v: string) => `${v}: ${wgslType(t)}`)}) -> ${wgslType(r)} {`).replace(/\blet (\w+) (\w+) =/g, (_, t, v) => `let ${v}: ${wgslType(t)} =`).replace(/\b(vec[234])\(/g, '$1f(').replace(/\bpick\(/g, 'select(')
  : text.replace(/\bfn (\w+)\(([^)]*)\) (\w+) \{/g, '$3 $1($2) {').replace(/\blet (\w+) (\w+) =/g, '$1 $2 =').replace(/\bpick\(/g, 'k_pick(');
// `k_uv`: a box's sides (and a mesh without its own UV, by the way it faces) 0..1 each, y down, as seen from outside; the
//   point and the way in the unit cube, whose y points down.
// `k_shine`: what a surface sends of the sun and of the sky around, for ROUGHNESS, METALLIC and SPECULAR (GGX, as `shine`
//   in web/gpu.ts; the sky pale above and dark below). In the numbers colours are shown in, as the plain material's light.
const SHARED = /*shader*/ `
fn k_uv(vec3 p, vec3 n) vec2 {
  let vec3 a = abs(n);
  if (a.y > max(a.x, a.z)) { return vec2(p.x, pick(1.0 - p.z, p.z, n.y < 0.0)); }
  if (a.x > a.z) { return vec2(pick(p.z, 1.0 - p.z, n.x > 0.0), p.y); }
  return vec2(pick(1.0 - p.x, p.x, n.z > 0.0), p.y);
}
fn k_shine(vec3 n, vec3 v, vec3 l, vec3 c, float rough, float metal, float spec, float lit) vec3 {
  let float r = clamp(rough, 0.045, 1.0);
  let vec3 f0 = mix(vec3(0.08 * spec), c, metal);
  let vec3 h = normalize(v + l);
  let float nl = max(dot(n, l), 0.0);
  let float nv = max(dot(n, v), 0.001);
  let float nh = max(dot(n, h), 0.0);
  let float a2 = r * r * r * r;
  let float s = nh * nh * (a2 - 1.0) + 1.0;
  let float g = (r + 1.0) * (r + 1.0) / 8.0;
  let vec3 fr = f0 + (1.0 - f0) * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  let vec3 sun = fr * (a2 / (s * s) / (4.0 * (nl * (1.0 - g) + g) * (nv * (1.0 - g) + g))) * nl * lit;
  let vec3 way = reflect(-v, n);
  let vec3 sky = mix(vec3(0.12, 0.11, 0.10), vec3(0.55, 0.62, 0.75), smoothstep(-0.15 - r, 0.25 + r, way.y));
  return sun + sky * (f0 + (max(vec3(1.0 - r), f0) - f0) * pow(1.0 - nv, 5.0)) * (1.0 - r);
}`;
const PICK = 'float k_pick(float a, float b, bool c) { return c ? b : a; }';
/** Whether a shader says how its surface shines. */
const shines = (sh: Shader): boolean => ['ROUGHNESS', 'METALLIC', 'SPECULAR'].some((k) => sh.writes.has(k));
/** Lines of `text` changed, each said when it is not there. */
const swaps = (text: string, list: [string | RegExp, string][]): string => list.reduce((s, [a, b]) => {
  if (typeof a === 'string' ? !s.includes(a) : !a.test(s)) throw new Error(`shader3: the renderer's shader no longer has ${a}`);
  return s.replace(a, () => b);
}, text);

/**
 * The start of a vertex stage: BVERTEX (from the box's middle, in units, y up), BNORMAL, BUV, BCOLOR and MODEL_MATRIX set,
 * vertex() run, and `k_p0`, `k_n0` made of what it left (in the unit cube). A vertex() that moves corners and says nothing
 * of NORMAL has it worked out: from where it puts two points beside this one.
 */
function bend(sh: Shader, wgsl: boolean, m: string[], pos: string, nor: string, own: string, color: string): string {
  const L = (t: string, n: string, v: string): string => (wgsl ? `var ${n}: ${wgslType(t)} = ${v};` : `${t} ${n} = ${v};`), V3 = wgsl ? 'vec3f' : 'vec3', V4 = wgsl ? 'vec4f' : 'vec4', M4 = wgsl ? 'mat4x4f' : 'mat4';
  const uv = (p: string): string => { const box = `k_uv(${p}, ${nor})`; return own ? (wgsl ? `select(${box}, ${own}, k_p[0].y > 0.5)` : box) : box; };
  const run = sh.vertex ? 'Fvertex();' : '', probe = sh.vertex && sh.writes.has('VERTEX') && !vertexWrites(sh, 'NORMAL');
  return /*shader*/ `
  ${L('vec3', 'k_s', `max(${V3}(length(${m[0]}.xyz), length(${m[1]}.xyz), length(${m[2]}.xyz)), ${V3}(0.000001)) * ${V3}(1.0, -1.0, 1.0)`)}
  BSIZE = abs(k_s);
  BMODEL_MATRIX = ${M4}(${V4}(${m[0]}.xyz / k_s.x, 0.0), ${V4}(${m[1]}.xyz / k_s.y, 0.0), ${V4}(${m[2]}.xyz / k_s.z, 0.0), ${V4}(${m[3]}.xyz + (${m[0]}.xyz + ${m[1]}.xyz + ${m[2]}.xyz) * 0.5, 1.0));
  ${L('vec3', 'k_v', `(${pos} - 0.5) * k_s`)}
  ${L('vec3', 'k_w', `normalize(${nor} / k_s)`)}
  ${probe ? /*shader*/ `${L('vec3', 'k_t', `normalize(cross(k_w, ${wgsl ? `select(${V3}(1.0, 0.0, 0.0), ${V3}(0.0, 1.0, 0.0), abs(k_w.y) < 0.9)` : `(abs(k_w.y) < 0.9 ? ${V3}(0.0, 1.0, 0.0) : ${V3}(1.0, 0.0, 0.0))`}))`)}
  ${L('vec3', 'k_b', 'cross(k_w, k_t)')}
  ${L('float', 'k_e', 'length(k_s) * 0.002')}
  BNORMAL = k_w; BCOLOR = ${color}; BVERTEX = k_v + k_t * k_e; BUV = ${uv('(BVERTEX / k_s + 0.5)')}; ${run}
  ${L('vec3', 'k_1', 'BVERTEX')}
  BNORMAL = k_w; BCOLOR = ${color}; BVERTEX = k_v + k_b * k_e; BUV = ${uv('(BVERTEX / k_s + 0.5)')}; ${run}
  ${L('vec3', 'k_2', 'BVERTEX')}` : ''}
  BNORMAL = k_w; BCOLOR = ${color}; BVERTEX = k_v; BUV = ${uv(pos)}; ${run}
  ${probe ? 'BNORMAL = normalize(cross(k_1 - BVERTEX, k_2 - BVERTEX));' : ''}
  ${L('vec3', 'k_p0', 'BVERTEX / k_s + 0.5')}
  ${L('vec3', 'k_n0', 'BNORMAL * k_s')}`;
}
/** Whether vertex() itself gives NORMAL (fragment() may too, which says nothing of the corners). */
const vertexWrites = (sh: Shader, k: string): boolean => new RegExp(`\\bB${k}(\\.\\w+)? = `).test(sh.glsl.vertex);

/** The plain material's light with the game's surface: `light` what falls on it. */
const lightOf = (sh: Shader, light: string, v3: string, sunny: string, lit: string): string => sh.modes.has('unshaded') ? 'BALBEDO + BEMISSION'
  : shines(sh) ? `BALBEDO * (1.0 - 0.7 * BMETALLIC) * ${light} + k_shine(n, BVIEW, ${sunny}, BALBEDO, BROUGHNESS, BMETALLIC, BSPECULAR, ${lit}) + BEMISSION` : `BALBEDO * ${light} + BEMISSION`;
/** What fragment() starts from, in both languages. */
const begin = (sh: Shader, v3: string, at: { uv: string; col: string; world: string; eye: string; size: string; front: string; frag: string; view: string }): string => /*shader*/ `
  given();
  BUV = ${at.uv}; BCOLOR = ${at.col}; BVERTEX = ${at.world}; BVIEW = normalize(${at.eye} - ${at.world}); BSIZE = ${at.size}; BFRONT_FACING = ${at.front};
  BCAMERA_POSITION_WORLD = ${at.eye}; BSCREEN_UV = ${at.view}; BFRAGCOORD = ${at.frag};
  BALPHA_SCISSOR_THRESHOLD = ${sh.modes.has('depth_prepass_alpha') ? '0.5' : '0.0'}; BEMISSION = ${v3}(0.0); BROUGHNESS = 1.0; BMETALLIC = 0.0; BSPECULAR = 0.5;`;
const cut = `if (BCUT || BALPHA < BALPHA_SCISSOR_THRESHOLD) { discard; }`;

// --- WGSL ---
const nums = (sh: Shader): Shader['uniforms'] => sh.uniforms.filter((u) => !u.tex);
/** Uniforms in WGSL, in the bind group `group`: two vec4 of the frame (time, a mesh with its own UV, the picture's size; the page's size), then the shader's; then its textures, each with its sampler. */
const declared = (sh: Shader, group: number): string => /*shader*/ `
@group(${group}) @binding(0) var<uniform> k_p: array<vec4f, ${nums(sh).length + 2}>;
${sh.uniforms.filter((u) => u.tex).map((u, i) => `@group(${group}) @binding(${1 + i * 2}) var ${named('T', u.name)}: texture_2d<f32>;\n@group(${group}) @binding(${2 + i * 2}) var S${named('T', u.name)}: sampler;`).join('\n')}
${nums(sh).map((u) => `var<private> ${named('K', u.name)}: ${wgslType(u.type)};`).join('\n')}
${sh.wgsl}
fn given() { BCUT = false; BTIME = k_p[0].x; ${nums(sh).map((u, i) => `${named('K', u.name)} = ${unpacked(u, `k_p[${i + 2}]`, true)};`).join(' ')} }
${both(SHARED, true)}
`;
// A slope is taken inside a branch in some games' shaders: GLSL lets it, and here it is let too.
const LOOSE = 'diagnostic(off, derivative_uniformity);\n';
const MATRIX = ['v.m0', 'v.m1', 'v.m2', 'v.m3'];

/** The renderer's main shader with the game's surface in it. */
export function surface(main: string, sh: Shader): string {
  const vary = sh.varyings.map((v, i) => `@location(${11 + i}) ${named('V', v.name)}: ${wgslType(v.type)},`).join(' ');
  return LOOSE + swaps(main, [
    ['struct Varying {', /*shader*/ `struct Varying {\n  @location(7) k_size: vec3f, @location(10) k_col: vec4f, ${vary}`],
    ['@vertex fn vs(', `${declared(sh, 3)}@vertex fn vs(`],
    ['let world = mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(v.pos, 1.0);', /*shader*/ `given();${bend(sh, true, MATRIX, 'v.pos', 'v.normal', 'v.uv', 'vec4f(v.color.rgb, 1.0)')}\n  let world = mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(k_p0, 1.0);`],
    ['* (v.normal / stretch)', '* (k_n0 / stretch)'],
    ['o.uv = v.uv;', `o.uv = BUV; o.k_size = BSIZE; o.k_col = BCOLOR; ${sh.varyings.map((v) => `o.${named('V', v.name)} = ${named('V', v.name)};`).join(' ')}`],
    ['let n = normalize(f.normal);', /*shader*/ `${begin(sh, 'vec3f', { uv: 'f.uv', col: 'f.k_col', world: 'f.world', eye: 'frame.eye.xyz', size: 'f.k_size', front: 'front', view: 'f.clip.xy / k_p[0].zw', frag: 'vec4f(f.clip.xy / k_p[0].zw * k_p[1].xy, f.clip.zw)' })}
  BNORMAL = normalize(f.normal);
  BALBEDO = select(f.k_col.rgb, pow(base.rgb, vec3f(1.0 / 2.2)) * f.k_col.rgb, material.kind.x > 0.0);
  BALPHA = f.k_col.a * select(1.0, base.a, material.kind.x > 0.0);
  if (material.kind.x > 0.0) { BROUGHNESS = material.surface.y * packed.g; BMETALLIC = material.surface.x * packed.b; }
  ${sh.varyings.map((v) => `${named('V', v.name)} = f.${named('V', v.name)};`).join(' ')}
  ${/\bfn Ffragment\(/.test(sh.wgsl) ? 'Ffragment();' : ''}
  ${cut}
  let n = normalize(BNORMAL);`],
    // The lamps' light goes with what falls on it.
    [/let c = f\.color \* ([^;]*);/, `let k_l = LIGHT;\n    let c = ${lightOf(sh, 'k_l', 'vec3f', 'frame.sun.xyz', 'lit * frame.sky.a')};`.replace('LIGHT', () => /let c = f\.color \* ([^;]*);/.exec(main)?.[1] ?? '')],
    ['let albedo = base.rgb * pow(f.color, vec3f(2.2));', 'let albedo = pow(max(BALBEDO, vec3f(0.0)), vec3f(2.2));'],
    ['clamp(material.surface.x * packed.b, 0.0, 1.0)', 'clamp(BMETALLIC, 0.0, 1.0)'],
    ['clamp(material.surface.y * packed.g, 0.045, 1.0)', 'clamp(BROUGHNESS, 0.045, 1.0)'],
    ['ambient * frame.sky.a + glow;', `ambient * frame.sky.a + glow + pow(max(BEMISSION, vec3f(0.0)), vec3f(2.2));${sh.modes.has('unshaded') ? ' linear = albedo + pow(max(BEMISSION, vec3f(0.0)), vec3f(2.2));' : ''}`],
  ]);
}
/** The same, for a surface that is seen through: what fs gives has ALPHA in it, for the blending. */
export function through(code: string): string {
  const lit = code.includes('front: bool) -> Lit {');
  return swaps(code, [[/@fragment fn fs\(f: Varying, @builtin\(front_facing\) front: bool\) -> (@location\(0\) vec4f|Lit) \{/, `@fragment fn fs(f: Varying, @builtin(front_facing) front: bool) -> ${lit ? 'Lit' : '@location(0) vec4f'} { var c = k_fs(f, front); ${lit ? 'c.light.a' : 'c.a'} = clamp(BALPHA, 0.0, 1.0); return c; }\nfn k_fs(f: Varying, front: bool) -> ${lit ? 'Lit' : 'vec4f'} {`]]);
}
/** The renderer's shadow shader with the game's vertex() in it. */
export const bent = (depth: string, sh: Shader): string => swaps(depth, [
  ['@vertex', `${declared(sh, 3)}@vertex`],
  [/return (frame\.light\[0\]) \* \(mat4x4f\(v\.m0, v\.m1, v\.m2, v\.m3\) \* vec4f\(v\.pos, 1\.0\)\);/, /*shader*/ `given();${bend(sh, true, MATRIX, 'v.pos', 'v.normal', 'v.uv', 'vec4f(v.color.rgb, 1.0)')}\n  return frame.light[0] * (mat4x4f(v.m0, v.m1, v.m2, v.m3) * vec4f(k_p0, 1.0));`],
]);

const SKY_IN = (wgsl: boolean): string => { const v = wgsl ? 'vec2f' : 'vec2', a = wgsl ? 'atan2' : 'atan'; return `BEYEDIR = d; BSKY_COORDS = ${v}(${a}(d.x, -d.z) / 6.2831853 + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265); BLIGHT0_DIRECTION = SUN; BLIGHT0_ENERGY = DAY; BLIGHT0_COLOR = ${wgsl ? 'vec3f' : 'vec3'}(1.0); BLIGHT0_ENABLED = true; BAT_CUBEMAP_PASS = false;`; };
/** The sky's shader: a triangle over the view at the far end, each pixel's way as web/sky.ts finds it. */
export const skyText = (sh: Shader): string => /*shader*/ `${LOOSE}
struct Frame { vp: mat4x4f, light: array<mat4x4f, 4>, eye: vec4f, sun: vec4f, sky: vec4f };
@group(0) @binding(0) var<uniform> frame: Frame;
override hdr = false;
${declared(sh, 3)}
struct Out { @builtin(position) clip: vec4f, @location(0) at: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0; return Out(vec4f(p, 1.0, 1.0), p); }
fn row(i: u32) -> vec3f { return vec3f(frame.vp[0][i], frame.vp[1][i], frame.vp[2][i]); }
@fragment fn fs(f: Out) -> @location(0) vec4f {
  var d = normalize(cross(row(0u) - f.at.x * row(3u), row(1u) - f.at.y * row(3u)));
  if (dot(d, row(3u)) < 0.0) { d = -d; }
  given();
  ${SKY_IN(true).replace('SUN', 'frame.sun.xyz').replace('DAY', 'frame.sky.a')}
  BSCREEN_UV = f.at * vec2f(0.5, -0.5) + 0.5; BFRAGCOORD = vec4f(BSCREEN_UV * k_p[1].xy, 1.0, 1.0); BCOLOR = frame.sky.rgb;
  Fsky();
  if (hdr) { return vec4f(pow(max(BCOLOR, vec3f(0.0)), vec3f(2.2)), 0.0); }
  return vec4f(clamp(BCOLOR, vec3f(0.0), vec3f(1.0)), 1.0);
}`;

const WIDE = 24;
/** A canvas_item shader over the whole view. `k_p[0].zw`: the picture's size; `k_p[1]`: the page's, then SIZE. */
export const wholeText = (sh: Shader): string => /*shader*/ `${LOOSE}
${declared(sh, 3)}
@group(0) @binding(0) var k_screen: texture_2d<f32>;
@group(0) @binding(1) var k_smooth: sampler;
fn SCREEN(uv: vec2f) -> vec4f { return vec4f(textureSampleLevel(k_screen, k_smooth, uv, 0.0).rgb, 1.0); }
fn IMAGE(uv: vec2f) -> vec4f { return SCREEN(uv); }
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) pos: vec2f, @location(2) col: vec4f, ${sh.varyings.map((v, i) => `@location(${3 + i}) ${named('V', v.name)}: ${wgslType(v.type)},`).join(' ')} };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let c = i % 6u; let n = i / 6u; let w = ${sh.vertex ? WIDE : 1}u;
  let a = (vec2f(f32(n % w), f32(n / w)) + vec2f(f32(c == 1u || c >= 4u), f32(c == 2u || c == 3u || c == 5u))) / f32(w);
  given();
  BSIZE = k_p[1].zw; BUV = a; BVERTEX = (a - 0.5) * BSIZE; BCOLOR = vec4f(1.0);
  ${sh.vertex ? 'Fvertex();' : ''}
  var o: Out;
  let p = BVERTEX / BSIZE + 0.5;
  o.clip = vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  o.uv = BUV; o.pos = BVERTEX; o.col = BCOLOR; ${sh.varyings.map((v) => `o.${named('V', v.name)} = ${named('V', v.name)};`).join(' ')}
  return o;
}
@fragment fn fs(f: Out) -> @location(0) vec4f {
  given();
  BSIZE = k_p[1].zw; BUV = f.uv; BVERTEX = f.pos; BSCREEN_PIXEL_SIZE = 1.0 / k_p[1].xy; BTEXTURE_PIXEL_SIZE = BSCREEN_PIXEL_SIZE;
  BSCREEN_UV = f.pos / BSIZE + 0.5; BFRAGCOORD = vec4f(BSCREEN_UV * k_p[1].xy, 0.0, 1.0);
  ${sh.varyings.map((v) => `${named('V', v.name)} = f.${named('V', v.name)};`).join(' ')}
  BCOLOR = f.col * SCREEN(BUV);
  ${/\bfn Ffragment\(/.test(sh.wgsl) ? 'Ffragment();' : ''}
  if (BCUT) { discard; }
  let al = clamp(BCOLOR.a, 0.0, 1.0);
  return vec4f(clamp(BCOLOR.rgb, vec3f(0.0), vec3f(1.0)) * al, al);
}`;

/** What of the renderer a pipeline is made from: its main shader as it now is, and what post effects make of it (`basis` in web/post.ts). */
export interface Basis { key: string; code: string; desc: any; linear?: (code: string) => string; formats: string[]; buffers: any[] }
interface MeshOf { buffer: any; count: number; material: any; frame: number; seen: Box3[]; dark: Box3[]; first: number; band?: number[]; tint?: any; fx?: Skin }
/** One shader on one mesh of the renderer's, with what it is given. */
interface Skin { use: Use; clear: boolean; own: boolean; box?: Box3 }

/** The part in the WebGPU renderer. `frame`: the frame's bind group layout; `material`: a material's; `depth` the shadow shader and `shadow` its pipeline's description, `buffer` the frame's numbers. `box`: a mesh of the fine cube. */
export function makeShadersGpu(device: any, format: string, frame: any, material: any, depth: string, shadow: any, buffer: any, plain: any, net: () => MeshOf[]) {
  const USAGE = (globalThis as any).GPUBufferUsage, TEX = (globalThis as any).GPUTextureUsage;
  const smooth = device.createSampler({ magFilter: 'linear', minFilter: 'linear' }), none = device.createBindGroupLayout({ entries: [] }), empty = device.createBindGroup({ layout: none, entries: [] });
  const alone = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 3, buffer: {} }] }), aloneBind = device.createBindGroup({ layout: alone, entries: [{ binding: 0, resource: { buffer } }] });
  const picture = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 2, texture: {} }, { binding: 1, visibility: 2, sampler: {} }] });
  const layouts = new WeakMap<Shader, any>(), layoutOf = (sh: Shader): any => {
    let l = layouts.get(sh);
    if (!l) layouts.set(sh, (l = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 3, buffer: {} }, ...sh.uniforms.filter((u) => u.tex).flatMap((_, i) => [{ binding: 1 + i * 2, visibility: 3, texture: {} }, { binding: 2 + i * 2, visibility: 3, sampler: {} }])] })));
    return l;
  };
  // Pipelines by shader and by what else they are made of; null while one is on its way.
  const pipes = new WeakMap<Shader, Map<string, any>>(), asked = new Set<Promise<void>>();
  const pipeline = (sh: Shader, key: string, make: () => [code: string, desc: (module: any) => any]): any => {
    let of = pipes.get(sh);
    if (!of) pipes.set(sh, (of = new Map()));
    if (!of.has(key)) {
      of.set(key, null);
      const work = async (): Promise<void> => {
        const [code, desc] = make();
        // What the compiler says of the text comes with the module; an error scope keeps it off the console.
        device.pushErrorScope('validation');
        const module = device.createShaderModule({ code }), said = device.popErrorScope(), info = await module.getCompilationInfo?.();
        await said;
        const wrong = info?.messages?.find((m: any) => m.type === 'error');
        if (wrong) throw new Error(`the GPU's compiler: ${wrong.message}`);
        of!.set(key, await device.createRenderPipelineAsync(desc(module)));
      };
      const p = work().catch((e) => drop(sh, (e as Error).message)).then(() => { asked.delete(p); });
      asked.add(p);
      wait(p);
    }
    return of.get(key);
  };
  const samplers = new Map<string, any>(), images = new WeakMap<HTMLCanvasElement, any>();
  const pixel = (v: number): any => { const t = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: TEX.TEXTURE_BINDING | TEX.COPY_DST }); device.queue.writeTexture({ texture: t }, new Uint8Array([v, v, v, 255]), {}, [1, 1]); return t; };
  const stand = [pixel(255), pixel(0)];
  /** A use's numbers on the GPU, and its bind group. */
  const held = new WeakMap<object, { data: Float32Array; buffer: any; bind: any }>();
  const give = (by: object, use: Use, now: Now, w: number, h: number, own = false): any => {
    let g = held.get(by);
    if (!g) {
      const data = new Float32Array(use.p.length + 8), b = device.createBuffer({ size: data.byteLength, usage: USAGE.UNIFORM | USAGE.COPY_DST });
      data.set(use.p, 8);
      const views = use.sh.uniforms.filter((u) => u.tex).flatMap((u, i) => {
        const c = use.pictures[i], how = `${u.tex!.repeat} ${u.tex!.nearest}`;
        let t = c ? images.get(c) : stand[+u.tex!.black], s = samplers.get(how);
        if (!t) { images.set(c!, (t = device.createTexture({ size: [c!.width, c!.height], format: 'rgba8unorm', usage: TEX.TEXTURE_BINDING | TEX.COPY_DST | TEX.RENDER_ATTACHMENT }))); device.queue.copyExternalImageToTexture({ source: c }, { texture: t }, [c!.width, c!.height]); }
        if (!s) { const m = u.tex!.repeat ? 'repeat' : 'clamp-to-edge', f = u.tex!.nearest ? 'nearest' : 'linear'; samplers.set(how, (s = device.createSampler({ addressModeU: m, addressModeV: m, magFilter: f, minFilter: f }))); }
        return [t.createView(), s];
      });
      held.set(by, (g = { data, buffer: b, bind: device.createBindGroup({ layout: layoutOf(use.sh), entries: [{ binding: 0, resource: { buffer: b } }, ...views.map((resource, i) => ({ binding: 1 + i, resource }))] }) }));
    }
    const u = Math.min(now.cw, now.ch) / 12;
    g.data.set([now.time, +own, w, h, now.cw, now.ch, now.cw / u, now.ch / u]);
    device.queue.writeBuffer(g.buffer, 0, g.data);
    return g.bind;
  };
  // The renderer's meshes with a shader on: one for each mesh and use, and for a thing seen through one of its own.
  const skins = new WeakMap<object, WeakMap<object, MeshOf[]>>();
  let targets: any[] = [];
  const self = {
    now: { time: 0, wholes: [], cw: 1, ch: 1 } as Now,
    /** Waits for the pipelines on their way; false when there are none. */
    settled: async (): Promise<boolean> => { const n = asked.size; await Promise.all(asked); return n > 0; },
    /** The meshes a box with a shader is drawn as, in place of `list`. `cube`: the renderer's plain box. */
    skin(b: Box3, list: MeshOf[], cube: MeshOf[]): MeshOf[] {
      const use = b.fx;
      if (!use) return list;
      const from = list === cube && use.sh.vertex ? net() : list, by = clear(use.sh) ? b : use;
      let of = skins.get(by), mine = of?.get(from);
      if (!of) skins.set(by, (of = new WeakMap()));
      if (!mine || mine[0]?.fx?.use !== use) of.set(from, (mine = from.map((m) => ({ ...m, frame: 0, seen: [], dark: [], first: 0, fx: { use, clear: clear(use.sh), own: m.material !== plain, box: b } }))));
      return mine;
    },
    /** What is seen through goes after the rest, farthest first. */
    sort(order: MeshOf[], eye: number[]): void {
      if (!order.some((m) => m.fx?.clear)) return;
      const far = (m: MeshOf): number => m.fx!.box!.p.reduce((s, c, i) => s + (c + m.fx!.box!.s[i] / 2 - eye[i]) ** 2, 0), last = order.filter((m) => m.fx?.clear).sort((a, b) => far(b) - far(a));
      order.splice(0, order.length, ...order.filter((m) => !m.fx?.clear), ...last);
    },
    /**
     * Before a mesh with a shader is drawn: sets its pipeline and what it reads. 0: nothing set, it is drawn plain; 1: set;
     * -1: it is not to be drawn (what is seen through throws no shadow). `basic`: the sun's one shadow map, where a vertex()
     * bends the shadow too (in cascades and a lamp's map it throws none: the unbent thing's would lie on it in patches).
     */
    begin(pass: any, mesh: MeshOf, shaded: boolean, basic: boolean, basis: () => Basis, cells: boolean, w: number, h: number): number {
      const { use, clear: glass, own } = mesh.fx!, sh = use.sh;
      if (!shaded) {
        if (glass || sh.modes.has('shadows_disabled') || (sh.vertex && !basic)) return -1;
        const p = sh.vertex && pipeline(sh, 'shadow', () => [bent(depth, sh), (module) => ({ ...shadow, layout: device.createPipelineLayout({ bindGroupLayouts: [alone, none, none, layoutOf(sh)] }), vertex: { ...shadow.vertex, module } })]);
        if (!p) return 0;
        pass.setPipeline(p);
        pass.setBindGroup(0, aloneBind);
        pass.setBindGroup(1, empty);
        pass.setBindGroup(2, empty);
      } else {
        const b = basis(), p = pipeline(sh, `main ${b.key} ${cells}`, () => {
          const code = surface(b.code, sh), linear = b.linear ? b.linear(code) : code;
          return [glass ? through(linear) : linear, (module) => ({
            ...b.desc, layout: device.createPipelineLayout({ bindGroupLayouts: [frame, material, cells ? b.desc.cells : none, layoutOf(sh)] }),
            vertex: { ...b.desc.vertex, module, buffers: b.buffers },
            fragment: { module, entryPoint: 'fs', targets: b.formats.map((f, i) => ({ format: f, ...(glass ? (i ? { writeMask: 0 } : { blend: { color: { srcFactor: 'src-alpha', dstFactor: sh.modes.has('blend_add') ? 'one' : 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }) : {}) })) },
            ...(glass ? { depthStencil: { ...b.desc.depthStencil, depthWriteEnabled: false } } : {}),
          })];
        });
        if (!p) return 0;
        pass.setPipeline(p);
        if (!cells) pass.setBindGroup(2, empty);
      }
      pass.setBindGroup(3, give(mesh, use, self.now, w, h, own));
      return 1;
    },
    /** The sky's shader over what nothing has been drawn on; false when there is none (yet). */
    sky(pass: any, basis: Basis, w: number, h: number): boolean {
      const use = self.now.sky, hdr = !!basis.linear;
      if (!use) return false;
      const p = pipeline(use.sh, `sky ${basis.key}`, () => [skyText(use.sh), (module) => ({
        layout: device.createPipelineLayout({ bindGroupLayouts: [frame, none, none, layoutOf(use.sh)] }), vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', constants: { hdr: +hdr }, targets: basis.formats.map((f, i) => ({ format: f, ...(i ? { writeMask: 0 } : {}) })) },
        depthStencil: { format: basis.desc.depthStencil.format, depthWriteEnabled: false, depthCompare: 'less-equal' }, multisample: basis.desc.multisample,
      })]);
      if (!p) return false;
      pass.setPipeline(p);
      pass.setBindGroup(1, empty);
      pass.setBindGroup(2, empty);
      pass.setBindGroup(3, give(use, use, self.now, w, h));
      pass.draw(3);
      return true;
    },
    /** Where the frame is drawn when shaders of the whole view come after it: a texture of its own, else `into` itself. */
    into(into: any, w: number, h: number): any {
      const list = self.now.wholes.filter((u) => pipeline(u.sh, 'whole', () => [wholeText(u.sh), (module) => ({
        layout: device.createPipelineLayout({ bindGroupLayouts: [picture, none, none, layoutOf(u.sh)] }), vertex: { module, entryPoint: 'vs' },
        // What the shader leaves see-through shows the picture as it was.
        fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: u.sh.modes.has('blend_add') ? 'one' : 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      })]));
      ready = list;
      if (!list.length) return into;
      if (targets[0]?.width !== w || targets[0]?.height !== h) { targets.forEach((t) => t.destroy()); targets = []; }
      for (let i = targets.length; i < Math.min(list.length, 2); i++) targets.push(device.createTexture({ size: [w, h], format, usage: TEX.RENDER_ATTACHMENT | TEX.TEXTURE_BINDING | TEX.COPY_SRC | TEX.COPY_DST }));
      return targets[0];
    },
    /** The shaders of the whole view, one after another, the last into `into`. */
    whole(encoder: any, into: any, w: number, h: number): void {
      ready.forEach((u, i) => {
        const from = targets[i % 2], to = i === ready.length - 1 ? into : targets[(i + 1) % 2];
        const pass = encoder.beginRenderPass({ colorAttachments: [{ view: to.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
        pass.setPipeline(pipes.get(u.sh)!.get('whole'));
        pass.setBindGroup(0, device.createBindGroup({ layout: picture, entries: [{ binding: 0, resource: from.createView() }, { binding: 1, resource: smooth }] }));
        pass.setBindGroup(1, empty);
        pass.setBindGroup(2, empty);
        pass.setBindGroup(3, give(u, u, self.now, w, h));
        pass.draw(u.sh.vertex ? WIDE * WIDE * 6 : 6);
        pass.end();
      });
    },
  };
  let ready: Use[] = [];
  return self;
}
export type ShadersGpu = ReturnType<typeof makeShadersGpu>;

// --- GLSL: the WebGL2 renderer ---
const AM = ['a_m[0]', 'a_m[1]', 'a_m[2]', 'a_m[3]'];
const GL_VARY = (sh: Shader, how: 'in' | 'out'): string => `${how} vec2 k_uv0; ${how} vec4 k_col; flat ${how} vec3 k_size; uniform float k_time; uniform vec4 k_view;\n${passed(sh, how)}\n${PICK}`;
export const surfaceVs = (vs: string, sh: Shader): string => swaps(vs, [
  ['#version 300 es\n', '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n'],
  ['void main() {', /*shader*/ `${GL_VARY(sh, 'out')}\n${staged(sh, 'vertex')}\n${both(SHARED, false)}\nvoid main() {\n  given(); BTIME = k_time;${bend(sh, false, AM, 'a_pos', 'a_normal', '', 'vec4(a_color, 1.0)')}
  k_uv0 = BUV; k_col = BCOLOR; k_size = BSIZE;`],
  ['vec4(a_pos, 1.0)', 'vec4(k_p0, 1.0)'],
  ['(a_normal / vec3(dot(', '(k_n0 / vec3(dot('],
]);
export const surfaceFs = (fs: string, sh: Shader): string => swaps(fs, [
  ['precision mediump float;', 'precision highp float;\nprecision highp int;\nprecision highp sampler2D;'],
  [/void main\(\) \{/, `${GL_VARY(sh, 'in')}\n${staged(sh, 'fragment')}\n${both(SHARED, false)}\nvoid main() {`],
  ['vec3 n = normalize(v_normal);', /*shader*/ `${begin(sh, 'vec3', { uv: 'k_uv0', col: 'k_col', world: 'v_world', eye: 'u_eye.xyz', size: 'k_size', front: 'gl_FrontFacing', view: 'vec2(gl_FragCoord.x, k_view.y - gl_FragCoord.y) / k_view.xy', frag: 'vec4(vec2(gl_FragCoord.x, k_view.y - gl_FragCoord.y) / k_view.xy * k_view.zw, gl_FragCoord.zw)' })}
  BTIME = k_time; BNORMAL = normalize(v_normal); BALBEDO = k_col.rgb; BALPHA = k_col.a;
  ${/void Ffragment\(/.test(sh.glsl.fragment) ? 'Ffragment();' : ''}
  ${cut}
  vec3 n = normalize(BNORMAL);`],
  [/vec3 c = v_color \* ([^;]*);/, `vec3 k_l = vec3(1.0) * LIGHT;\n  vec3 c = ${lightOf(sh, 'k_l', 'vec3', 'u_sun', 'lit * u_sky.a')};`.replace('LIGHT', () => /vec3 c = v_color \* ([^;]*);/.exec(fs)?.[1] ?? '')],
  ['o = vec4(mix(c, u_sky.rgb, fog), 1.0);', `o = vec4(mix(c, u_sky.rgb, fog), ${clear(sh) ? 'clamp(BALPHA, 0.0, 1.0)' : '1.0'});`],
]);
const SKY_VS = '#version 300 es\nout vec2 at;\nvoid main() { at = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0; gl_Position = vec4(at, 1.0, 1.0); }';
export const skyFs = (sh: Shader): string => /*shader*/ `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
in vec2 at; uniform mat4 u_vp; uniform vec4 u_sky; uniform vec3 u_sun; uniform float k_time; uniform vec4 k_view; out vec4 o;
${staged(sh, 'fragment')}
vec3 row(int i) { return vec3(u_vp[0][i], u_vp[1][i], u_vp[2][i]); }
void main() {
  vec3 d = normalize(cross(row(0) - at.x * row(3), row(1) - at.y * row(3)));
  if (dot(d, row(3)) < 0.0) d = -d;
  given(); BTIME = k_time;
  ${SKY_IN(false).replace('SUN', 'u_sun').replace('DAY', 'u_sky.a')}
  BSCREEN_UV = at * vec2(0.5, -0.5) + 0.5; BFRAGCOORD = vec4(BSCREEN_UV * k_view.zw, 1.0, 1.0); BCOLOR = u_sky.rgb;
  Fsky();
  o = vec4(clamp(BCOLOR, 0.0, 1.0), 1.0);
}`;

/** The part in the WebGL2 renderer. `vs`, `fs`, `dark`: its shaders. `common`: sets what its own programs are given (matrices, sun, sky) on the one in use. */
export function makeShadersGl(gl: WebGL2RenderingContext, vs: string, fs: string, dark: string, common: (at: (name: string) => WebGLUniformLocation | null, light: boolean) => void) {
  const NAMES = ['a_pos', 'a_normal', 'a_color', 'a_m', '', '', '', 'a_paved'], progs = new Map<string, Map<Shader, { prog: WebGLProgram; at: (name: string) => WebGLUniformLocation | null } | null>>();
  const program = (sh: Shader, kind: string, v: () => string, f: () => string): { prog: WebGLProgram; at: (name: string) => WebGLUniformLocation | null } | null => {
    let of = progs.get(kind);
    if (!of) progs.set(kind, (of = new Map()));
    let made = of.get(sh);
    if (made === undefined) {
      let prog: WebGLProgram | string;
      try { prog = link(gl, v(), f(), kind === 'sky' ? [] : NAMES); } catch (e) { prog = (e as Error).message; }
      const known = new Map<string, WebGLUniformLocation | null>();
      of.set(sh, (made = typeof prog === 'string' ? null : { prog, at: (n) => { let l = known.get(n); if (l === undefined) known.set(n, (l = gl.getUniformLocation(prog as WebGLProgram, n))); return l; } }));
      if (!made) drop(sh, prog as string);
    }
    return made;
  };
  const brush = painter(gl);
  let copy: WebGLTexture | null = null;
  const give = (use: Use, at: (name: string) => WebGLUniformLocation | null): void => {
    gl.uniform1f(at('k_time'), self.now.time);
    gl.uniform4f(at('k_view'), gl.canvas.width, gl.canvas.height, self.now.cw, self.now.ch);
    gl.uniform4fv(at('k_p'), use.p);
    brush.textures(use, 1, at);
    gl.activeTexture(gl.TEXTURE0);
  };
  const self = {
    now: { time: 0, wholes: [], cw: 1, ch: 1 } as Now,
    sorted,
    /** Before boxes with a shader are drawn: its program and what it reads. 0: none, they are drawn plain; -1: they are not to be drawn. */
    begin(use: Use, light: boolean): number {
      const sh = use.sh;
      if (light && (clear(sh) || sh.modes.has('shadows_disabled'))) return -1;
      if (light && !sh.vertex) return 0;
      const m = program(sh, light ? 'shadow' : 'main', () => surfaceVs(vs, sh), () => (light ? dark : surfaceFs(fs, sh)));
      if (!m) return 0;
      gl.useProgram(m.prog);
      common(m.at, light);
      give(use, m.at);
      if (clear(sh) && !light) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, sh.modes.has('blend_add') ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false); }
      return 1;
    },
    end(use: Use): void { brush.free(use, 1); gl.disable(gl.BLEND); gl.depthMask(true); },
    glass: (use?: Use): boolean => !!use && clear(use.sh),
    /** The sky's shader where nothing has been drawn. */
    sky(): void {
      const use = self.now.sky, m = use && program(use.sh, 'sky', () => SKY_VS, () => skyFs(use.sh));
      if (!m) return;
      gl.useProgram(m.prog);
      common(m.at, false);
      give(use!, m.at);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(false);
      gl.bindVertexArray(null);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      gl.depthFunc(gl.LESS);
      brush.free(use!, 1);
    },
    /** The shaders of the whole view: the picture is copied out of the canvas and drawn over it. */
    whole(): void {
      const { wholes, cw, ch, time } = self.now, w = gl.canvas.width, h = gl.canvas.height;
      for (const use of wholes) {
        copy ??= brush.sheet();
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, copy);
        gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, w, h, 0);
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, use.sh.modes.has('blend_add') ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
        // The copy has its first row at the bottom: `k_px.w` turns it.
        const p = everywhere(w, h, cw, ch, [w, h], time);
        p.px[3] = 1;
        brush.paint(use, p, null, copy);
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
      }
    },
  };
  return self;
}
export type ShadersGl = ReturnType<typeof makeShadersGl>;
