// Shaders a game writes (`shader FILE.gdshader`): the part `shaders`. A file is a subset of Godot 4's shading language.
// This module reads it, checks every name and type, counts what a pixel can cost at most, and writes it out as WGSL (the
// WebGPU renderer) and as GLSL ES 3.00 (the WebGL2 renderer, and web/shader2.ts for 2D). `kiln check` and the page run the
// same code, so a text that passes the check is the text that is drawn. Only drawing reads any of it: no tick, no hash.
//
// Every text ends: there is no `while` and no recursion, and a `for` counts to a constant. So the most a pixel costs is
// known before anything runs (`cost`), and a text over MOST is refused, on the page as in the check.
//
// Where the two languages differ, both get the same formula from here: mod, smoothstep, round, pow of what is below 0,
// the way dFdy points, a variable without a value (0), textures (level 0 only, so a read may stand in any branch).
import { defineComponent } from './world.ts';

const f = (name: string, type: 'fx' | 'str', def?: number | string) => ({ name, type, def });
defineComponent('shader', 'draws the entity by a shader the game writes, FILE.gdshader (Godot 4 shading language, a subset). set: its uniforms, NAME:VALUE;NAME:X,Y;NAME:#color;NAME:FILE.png. amount: its `uniform float amount`, for tweens. grow: units of room round the box to draw in. On an entity with no box: the whole view, or the sky',
  [f('file', 'str'), f('set', 'str', ''), f('amount', 'fx', 65536), f('grow', 'fx', 0)], 'shader');

export type Kind = 'canvas_item' | 'spatial' | 'sky';
export type Stage = 'vertex' | 'fragment';
export interface Fault { line: number; msg: string; hint?: string; warn?: boolean }
/** One `uniform`: its value takes four numbers (`def`: when `set` does not name it), a texture's is a file. */
export interface Uniform { name: string; type: string; def: number[]; color: boolean; range?: number[]; tex?: { repeat: boolean; nearest: boolean; black: boolean } }
export interface Shader {
  file: string; kind: Kind; faults: Fault[];
  uniforms: Uniform[];
  /** What it reads and writes of what the engine gives (UV, COLOR, TIME ...), in any stage. */
  reads: Set<string>; writes: Set<string>;
  /** `render_mode`s. */
  modes: Set<string>;
  /** It has a vertex() of its own. */
  vertex: boolean;
  /** It has a `discard`. */
  cuts: boolean;
  varyings: { name: string; type: string }[];
  /** The most operations a pixel (and, `vcost`, a corner) can take. */
  cost: number; vcost: number;
  /** Its declarations and functions: `Fvertex()`, `Ffragment()` (a sky's too), which read and write `B...` (what the engine gives) and `K...` (uniforms). GLSL is one text a stage. */
  wgsl: string; glsl: Record<Stage, string>;
}

/** The most operations a pixel of one shader may take. */
export const MOST = 40000;

const SAMPLER = 'sampler2D';
const W: Record<string, string> = { void: '', float: 'f32', int: 'i32', bool: 'bool', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f', ivec2: 'vec2i', ivec3: 'vec3i', ivec4: 'vec4i', mat2: 'mat2x2f', mat3: 'mat3x3f', mat4: 'mat4x4f' };
const size = (t: string): number => (/^i?vec|^mat/.test(t) ? +t.at(-1)! : 1);
const base = (t: string): string => (/^vec|^float|^mat/.test(t) ? 'float' : /^i/.test(t) ? 'int' : t);
const vec = (b: string, n: number): string => (n === 1 ? b : `${b === 'int' ? 'i' : ''}vec${n}`);
const isMat = (t: string): boolean => t.startsWith('mat');
const zero = (t: string): string => (t === 'bool' ? 'false' : t === 'int' ? '0' : t === 'float' ? '0.0' : isMat(t) ? `${t}(0.0)` : `${t}(${base(t) === 'int' ? '0' : '0.0'})`);

/** What the engine gives a stage: its type, and whether the shader may write it. */
type Given = Record<string, [type: string, writes?: boolean]>;
const BOTH: Given = { TIME: ['float'], PI: ['float'], TAU: ['float'], E: ['float'] };
const GIVEN: Record<string, Given> = {
  'canvas_item vertex': { VERTEX: ['vec2', true], UV: ['vec2', true], COLOR: ['vec4', true], SIZE: ['vec2'] },
  'canvas_item fragment': { VERTEX: ['vec2'], UV: ['vec2'], COLOR: ['vec4', true], TEXTURE: [SAMPLER], TEXTURE_PIXEL_SIZE: ['vec2'], SCREEN_TEXTURE: [SAMPLER], SCREEN_UV: ['vec2'], SCREEN_PIXEL_SIZE: ['vec2'], FRAGCOORD: ['vec4'], SIZE: ['vec2'] },
  'spatial vertex': { VERTEX: ['vec3', true], NORMAL: ['vec3', true], UV: ['vec2', true], COLOR: ['vec4', true], MODEL_MATRIX: ['mat4'], SIZE: ['vec3'] },
  'spatial fragment': { VERTEX: ['vec3'], NORMAL: ['vec3', true], VIEW: ['vec3'], UV: ['vec2'], COLOR: ['vec4'], ALBEDO: ['vec3', true], ALPHA: ['float', true], ALPHA_SCISSOR_THRESHOLD: ['float', true], EMISSION: ['vec3', true], ROUGHNESS: ['float', true], METALLIC: ['float', true], SPECULAR: ['float', true], FRONT_FACING: ['bool'], FRAGCOORD: ['vec4'], SCREEN_UV: ['vec2'], CAMERA_POSITION_WORLD: ['vec3'], SIZE: ['vec3'] },
  'sky fragment': { EYEDIR: ['vec3'], COLOR: ['vec3', true], SKY_COORDS: ['vec2'], SCREEN_UV: ['vec2'], FRAGCOORD: ['vec4'], LIGHT0_DIRECTION: ['vec3'], LIGHT0_ENERGY: ['float'], LIGHT0_COLOR: ['vec3'], LIGHT0_ENABLED: ['bool'], AT_CUBEMAP_PASS: ['bool'] },
};
const NUMBER: Record<string, number> = { PI: Math.PI, TAU: Math.PI * 2, E: Math.E };
const ENTRY: Record<Kind, Record<string, Stage>> = { canvas_item: { vertex: 'vertex', fragment: 'fragment' }, spatial: { vertex: 'vertex', fragment: 'fragment' }, sky: { sky: 'fragment' } };
/** Modes that change the picture here, and those that say what is so anyway. */
const MODES: Record<Kind, string[]> = { canvas_item: ['blend_add', 'blend_mix', 'unshaded'], spatial: ['unshaded', 'blend_add', 'blend_mix', 'cull_disabled', 'depth_draw_opaque', 'shadows_disabled', 'depth_prepass_alpha'], sky: [] };

/** What other dialects call a thing, and what it is here. */
const KNOWN: Record<string, string> = {
  iTime: 'TIME', time: 'TIME', iResolution: '1.0 / SCREEN_PIXEL_SIZE', fragColor: 'COLOR', gl_FragColor: 'COLOR', fragCoord: 'FRAGCOORD.xy', gl_FragCoord: 'FRAGCOORD', texture2D: 'texture', tex2D: 'texture', lerp: 'mix', frac: 'fract', saturate: 'clamp(x, 0.0, 1.0)', atan2: 'atan(y, x)', fmod: 'mod', ddx: 'dFdx', ddy: 'dFdy', rand: 'random', uv: 'UV', color: 'COLOR',
  CAMERA_MATRIX: 'CAMERA_POSITION_WORLD', NODE_POSITION_WORLD: '(MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz in vertex(), handed on by a varying', DEPTH_TEXTURE: 'nothing: there is no depth to read here',
};

/** A value: its type, its text in WGSL and in GLSL, what it is when it is constant, and whether it is a whole number written as one (which may stand for a float). */
interface Val { t: string; w: string; g: string; c?: number[]; lit?: boolean; own?: string }
interface Func { name: string; ret: string; params: { t: string; name: string }[]; line: number; reads: Map<string, number>; writes: Map<string, number>; calls: Set<string>; cost: number; w: string; g: string; slopes: boolean; cuts: boolean; done: boolean; head: number }
interface Name { t: string; kind: 'local' | 'param' | 'varying' | 'uniform' | 'const' | 'count'; c?: number[]; n?: number; uni?: Uniform }
interface Tok { k: 'id' | 'num' | 'op' | 'end'; s: string; line: number }
class Stop extends Error {}

const BY1 = 'sin cos tan asin acos atan sinh cosh tanh exp log exp2 log2 sqrt inversesqrt floor ceil trunc fract radians degrees'.split(' ');
const FOLD: Record<string, (x: number, y: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, exp: Math.exp, log: Math.log, exp2: (x) => 2 ** x, log2: Math.log2, sqrt: Math.sqrt, inversesqrt: (x) => 1 / Math.sqrt(x), floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
  fract: (x) => x - Math.floor(x), abs: Math.abs, sign: Math.sign, radians: (x) => (x * Math.PI) / 180, degrees: (x) => (x * 180) / Math.PI, round: (x) => Math.floor(x + 0.5), min: Math.min, max: Math.max, pow: (x, y) => Math.abs(x) ** y, mod: (x, y) => x - y * Math.floor(x / y),
};
const NAMES = [...BY1, ...'abs sign round min max clamp mix step smoothstep mod pow length distance dot cross normalize reflect refract dFdx dFdy fwidth texture textureLod textureSize transpose determinant random noise'.split(' ')];

/** What a type of helper is, in each language: `T` the type, written for every type that is asked for. */
const HELP: Record<string, [w: string, g: string]> = {
  mod: ['fn Hmod_T(x: T, y: T) -> T { return x - y * floor(x / y); }', 'T Hmod_T(T x, T y) { return x - y * floor(x / y); }'],
  smooth: ['fn Hsmooth_T(a: T, b: T, x: T) -> T { let t = clamp((x - a) / (b - a), T(0.0), T(1.0)); return t * t * (3.0 - 2.0 * t); }', 'T Hsmooth_T(T a, T b, T x) { T t = clamp((x - a) / (b - a), T(0.0), T(1.0)); return t * t * (3.0 - 2.0 * t); }'],
};
// Whole numbers mixed by multiplying (after PCG and murmur's last steps), so the same on every GPU. A float goes in by its bits, 0 for -0.
const HASH: [string, string] = [
  `fn Hbits(x: f32) -> u32 { return select(bitcast<u32>(x), 0u, x == 0.0); }
fn Hhash(a: u32, b: u32, c: u32) -> f32 { var h = (a * 1597334677u) ^ (b * 3812015801u) ^ (c * 2798796415u); h = (h ^ (h >> 16u)) * 2146121005u; h = (h ^ (h >> 15u)) * 2221713035u; h = h ^ (h >> 16u); return f32(h >> 8u) / 16777216.0; }
fn Hcell(p: vec3f) -> f32 { let i = vec3i(p); return Hhash(bitcast<u32>(i.x), bitcast<u32>(i.y), bitcast<u32>(i.z)); }
fn Hrandom_float(p: f32) -> f32 { return Hhash(Hbits(p), 0u, 0u); }
fn Hrandom_vec2(p: vec2f) -> f32 { return Hhash(Hbits(p.x), Hbits(p.y), 0u); }
fn Hrandom_vec3(p: vec3f) -> f32 { return Hhash(Hbits(p.x), Hbits(p.y), Hbits(p.z)); }
fn Hflat(i: vec3f, u: vec2f) -> f32 { return mix(mix(Hcell(i), Hcell(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(Hcell(i + vec3f(0.0, 1.0, 0.0)), Hcell(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y); }
fn Hnoise_vec2(p: vec2f) -> f32 { let i = floor(p); let f = p - i; return Hflat(vec3f(i, 0.0), f * f * (3.0 - 2.0 * f)); }
fn Hnoise_vec3(p: vec3f) -> f32 { let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f); return mix(Hflat(i, u.xy), Hflat(i + vec3f(0.0, 0.0, 1.0), u.xy), u.z); }`,
  `uint Hbits(float x) { return x == 0.0 ? 0u : floatBitsToUint(x); }
float Hhash(uint a, uint b, uint c) { uint h = (a * 1597334677u) ^ (b * 3812015801u) ^ (c * 2798796415u); h = (h ^ (h >> 16u)) * 2146121005u; h = (h ^ (h >> 15u)) * 2221713035u; h = h ^ (h >> 16u); return float(h >> 8u) / 16777216.0; }
float Hcell(vec3 p) { ivec3 i = ivec3(p); return Hhash(uint(i.x), uint(i.y), uint(i.z)); }
float Hrandom_float(float p) { return Hhash(Hbits(p), 0u, 0u); }
float Hrandom_vec2(vec2 p) { return Hhash(Hbits(p.x), Hbits(p.y), 0u); }
float Hrandom_vec3(vec3 p) { return Hhash(Hbits(p.x), Hbits(p.y), Hbits(p.z)); }
float Hflat(vec3 i, vec2 u) { return mix(mix(Hcell(i), Hcell(i + vec3(1.0, 0.0, 0.0)), u.x), mix(Hcell(i + vec3(0.0, 1.0, 0.0)), Hcell(i + vec3(1.0, 1.0, 0.0)), u.x), u.y); }
float Hnoise_vec2(vec2 p) { vec2 i = floor(p); vec2 f = p - i; return Hflat(vec3(i, 0.0), f * f * (3.0 - 2.0 * f)); }
float Hnoise_vec3(vec3 p) { vec3 i = floor(p); vec3 f = p - i; vec3 u = f * f * (3.0 - 2.0 * f); return mix(Hflat(i, u.xy), Hflat(i + vec3(0.0, 0.0, 1.0), u.xy), u.z); }`,
];

/** The word nearest to `word`, by letters that differ. */
function near(word: string, from: Iterable<string>): string | undefined {
  let best: string | undefined, least = Math.max(1, Math.floor(word.length / 3)) + 0.5;
  for (const c of from) {
    const a = word.toLowerCase(), b = c.toLowerCase();
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + +(a[i - 1] !== b[j - 1])); row = next; }
    if (row[b.length] < least) { least = row[b.length]; best = c; }
  }
  return best;
}

/** A number as both languages read it. */
const num = (x: number): string => { const v = Math.abs(x) < 1.2e-38 ? 0 : Math.fround(x), s = v ? [6, 7, 8, 9].map((n) => String(+v.toPrecision(n))).find((q) => Math.fround(+q) === v)! : '0'; return /[.e]/.test(s) ? s : `${s}.0`; };
const many = (t: string, c: number[]): string => (t === 'bool' ? String(!!c[0]) : t === 'int' ? String(c[0]) : t === 'float' ? num(c[0]) : base(t) === 'int' ? c.join(', ') : c.map(num).join(', '));
const written = (t: string, c: number[]): Val => {
  const s = many(t, c), minus = size(t) === 1 && c[0] < 0;
  return { t, c, w: size(t) > 1 ? `${W[t]}(${s})` : minus ? `(${s})` : s, g: size(t) > 1 ? `${t}(${s})` : minus ? `(${s})` : s };
};

/** Words of the text. Comments go; what is no word of the language is a fault. */
function words(text: string, fault: (line: number, msg: string, hint?: string) => void): Tok[] {
  const out: Tok[] = [], re = /\/\/[^\n]*|\/\*[^]*?\*\/|[A-Za-z_]\w*|0[xX][\da-fA-F]+u?|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[fu]?|\+\+|--|[-+*/%=!<>]=|&&|\|\||<<|>>|[-+*/%=<>!?:;,.(){}[\]&|^~]|#[^\n]*|\n|[^\S\n]+|[^]/g;
  let line = 1;
  for (const [s] of text.matchAll(re)) {
    if (/^[A-Za-z_]/.test(s)) out.push({ k: 'id', s, line });
    else if (/^\.?\d/.test(s)) out.push({ k: 'num', s, line });
    else if (s[0] === '#') fault(line, `'${s.trim().split(/\s/)[0]}' is not read here: there is no preprocessor`, /^#define\s+\w+\s+[-\d.]/.test(s) ? `write: const float ${s.split(/\s+/)[1]} = ${s.trim().split(/\s+/).slice(2).join(' ')};` : 'write a const, a uniform or a function');
    else if (/^\/[/*]/.test(s) || /^\s/.test(s)) { /* nothing */ } else if (/^[-+*/%=<>!?:;,.(){}[\]&|^~]/.test(s)) out.push({ k: 'op', s, line });
    else fault(line, `'${s}' is no part of the language`);
    for (const c of s) if (c === '\n') line++;
  }
  out.push({ k: 'end', s: 'the end of the file', line });
  return out;
}

/** Reads a shader. What is wrong with it is in `faults` (`warn`: it still draws); one with a fault that is not a warning must not be drawn. */
export function compile(text: string, file = 'shader'): Shader {
  const faults: Fault[] = [];
  const fault = (line: number, msg: string, hint?: string, warn?: boolean): void => { if (!faults.some((x) => x.line === line && !x.warn === !warn)) faults.push({ line, msg, ...(hint ? { hint } : {}), ...(warn ? { warn } : {}) }); };
  const toks = words(text, fault);
  let i = 0, kind: Kind = 'canvas_item';
  const sh: Shader = { file, kind, faults, uniforms: [], reads: new Set(), writes: new Set(), modes: new Set(), vertex: false, cuts: false, varyings: [], cost: 0, vcost: 0, wgsl: '', glsl: { vertex: '', fragment: '' } };
  const funcs = new Map<string, Func>(), global = new Map<string, Name>(), helps = new Set<string>();
  const top: [w: string, g: string][] = [];
  let scopes: Map<string, Name>[] = [], fn: Func | undefined, loops = 0, times = 1;

  // --- reading ---
  const now = (): Tok => toks[Math.min(i, toks.length - 1)];
  const is = (s: string): boolean => now().s === s && now().k !== 'end';
  const stop = (msg: string, hint?: string, line = now().line): never => { fault(line, msg, hint); throw new Stop(); };
  const eat = (s: string): boolean => is(s) && !!++i;
  // A line that lacks its end is at the word before.
  const need = (s: string, after = ''): void => {
    if (eat(s)) return;
    // A line without its ; is read as if it had it.
    if (s === ';') return fault(toks[Math.max(0, i - 1)].line, `';' is missing${after ? ` ${after}` : ''} before '${now().s}'`);
    stop(`'${s}' is missing${after ? ` ${after}` : ''} before '${now().s}'`, undefined, s === ')' ? toks[Math.max(0, i - 1)].line : undefined);
  };
  const word = (what: string): string => (now().k === 'id' ? toks[i++].s : stop(`${what} is missing before '${now().s}'`));
  const isType = (s = now().s): boolean => s in W || s === SAMPLER;
  const precision = (): void => { while (is('lowp') || is('mediump') || is('highp')) i++; };
  const type = (what: string): string => {
    precision();
    const s = now().s;
    if (isType(s)) { i++; return s; }
    return stop(/^(uint|uvec\d|bvec\d|sampler\w+|isampler\w+|usampler\w+|struct)$/.test(s) ? `there is no ${s} here` : `${what} needs a type before '${s}'`, /^uint|^uvec/.test(s) ? 'use int; for a hash use random(p) or noise(p)' : /^s|^i|^u/.test(s) ? 'only sampler2D' : `types: ${Object.keys(W).join(' ')}`);
  };
  const cost = (n: number): void => { if (fn) fn.cost += n * times; };
  /** That the function being read reads or writes `s`, and on which line first. */
  const note = (how: 'reads' | 'writes', s: string): void => { if (fn && !fn[how].has(s)) fn[how].set(s, toks[Math.max(0, i - 1)].line); };
  const find = (s: string): Name | undefined => { for (let k = scopes.length; k--;) { const x = scopes[k].get(s); if (x) return x; } return global.get(s); };
  const safe = (s: string): string => s.replace(/_{2,}/g, '_0_');

  // --- expressions ---
  /** `v` as a `t`: a whole number written as one may stand for a float, one number for a whole vector where the function takes both. */
  const as = (v: Val, t: string, what: string, spread = false): Val => {
    if (v.t === t) return v;
    if (v.lit && base(t) === 'float' && !isMat(t)) { v = written('float', v.c!); if (t === 'float') return v; }
    if (spread && size(t) > 1 && !isMat(t) && v.t === base(t)) return { t, w: `${W[t]}(${v.w})`, g: `${t}(${v.g})`, ...(v.c ? { c: Array(size(t)).fill(v.c[0]) } : {}) };
    return stop(`${what} is ${v.t}, and ${t} is wanted`, v.t === 'int' && t === 'float' ? 'write float(...)' : v.t === 'float' && t === 'int' ? 'write int(...)' : size(v.t) > size(t) && !isMat(v.t) ? `take a part of it: .${'xyzw'.slice(0, size(t))}` : v.t === 'float' && size(t) > 1 ? `write ${t}(...)` : undefined);
  };
  const constant = (v: Val, what: string): Val => { if (v.c?.some((x) => !Number.isFinite(x) || Math.abs(x) > 3.4e38)) stop(`${what} is no number (${v.c.join(', ')})`, 'it is worked out from constants: change them'); return v; };
  const given = (s: string): [string, boolean | undefined] | undefined => {
    for (const st of ['fragment', 'vertex']) { const x = GIVEN[`${kind} ${st}`]?.[s]; if (x) return [x[0], (['fragment', 'vertex'].some((q) => GIVEN[`${kind} ${q}`]?.[s]?.[1]))]; }
    return BOTH[s] ? [BOTH[s][0], false] : undefined;
  };
  const unknown = (s: string, call: boolean, line: number): never => {
    const other = (Object.keys(ENTRY) as Kind[]).find((k) => k !== kind && ['vertex', 'fragment'].some((st) => GIVEN[`${k} ${st}`]?.[s]));
    const all = call ? [...NAMES, ...funcs.keys()] : [...scopes.flatMap((m) => [...m.keys()]), ...global.keys(), ...Object.keys(BOTH), ...Object.keys(GIVEN[`${kind} vertex`] ?? {}), ...Object.keys(GIVEN[`${kind} fragment`] ?? {})];
    const like = near(s, all);
    return stop(`${call ? `there is no function '${s}'` : `'${s}' is not known here`}`, other && !call ? `${s} belongs to shader_type ${other}` : like ? `did you mean '${like}'?` : KNOWN[s] ? `here it is ${KNOWN[s]}` : call ? `functions: ${NAMES.join(' ')}` : 'declare it first: uniform, varying, const or a local', line);
  };
  /** A texture named as an argument: how each language names it, and whose it is. */
  const texture = (): { w: string; g: string; own: boolean } => {
    const t = now(), s = word('a texture'), n = find(s), u = n?.uni;
    if (u?.tex) return { w: safe(`T${s}`), g: safe(`T${s}`), own: true };
    if (n?.kind === 'uniform' && n.t === SAMPLER) { note('reads', 'SCREEN_TEXTURE'); return { w: 'SCREEN', g: 'SCREEN', own: false }; }
    const b = given(s);
    if (!n && b?.[0] === SAMPLER) { note('reads', s); return { w: s === 'TEXTURE' ? 'IMAGE' : 'SCREEN', g: s === 'TEXTURE' ? 'IMAGE' : 'SCREEN', own: false }; }
    return n || b ? stop(`'${s}' is ${n?.t ?? b![0]}, not a texture`, 'uniform sampler2D NAME; and set=NAME:FILE.png', t.line) : unknown(s, false, t.line);
  };

  const call = (name: string, line: number): Val => {
    // User functions come first: many games bring a noise() or random() of their own.
    const own = funcs.get(name);
    if (/^texture(Lod|Size)?$/.test(name) && !own) {
      const tex = texture();
      if (name === 'textureSize') { need(','); expr(); need(')'); if (!tex.own) stop('textureSize is for a uniform sampler2D', '1.0 / TEXTURE_PIXEL_SIZE is the size of the entity\'s own picture', line); return { t: 'ivec2', w: `vec2i(textureDimensions(${tex.w}))`, g: `textureSize(${tex.g}, 0)` }; }
      need(',', `(${name} takes a texture and a place)`);
      const at = as(expr(), 'vec2', `the place ${name} reads`);
      if (eat(',')) { expr(); if (name === 'texture') fault(line, 'texture() takes no bias here: it reads the picture as it is', 'leave the third value out', true); }
      need(')', `after ${name}(`);
      cost(10);
      return { t: 'vec4', w: tex.own ? `textureSampleLevel(${tex.w}, S${tex.w}, ${at.w}, 0.0)` : `${tex.w}(${at.w})`, g: tex.own ? `textureLod(${tex.g}, ${at.g}, 0.0)` : `${tex.g}(${at.g})` };
    }
    const args: Val[] = [];
    if (!is(')')) do args.push(expr()); while (eat(','));
    need(')', `after ${name}(`);
    const count = (...n: number[]): void => { if (!n.includes(args.length)) stop(`${name}() takes ${n.join(' or ')} value${n.at(-1) === 1 ? '' : 's'}, and gets ${args.length}`, undefined, line); };
    const made = (t: string, w: string, g = w): Val => ({ t, w, g });
    const list = (k: 'w' | 'g', from = args): string => from.map((a) => a[k]).join(', ');
    // A constructor.
    if (name in W) {
      if (name === 'void') stop('void makes nothing', undefined, line);
      const n = size(name), b = base(name), at = args.map((a) => a.c), c = at.every(Boolean) ? at.flat() as number[] : undefined;
      if (isMat(name)) {
        if (args.length === 1 && isMat(args[0].t)) {
          const from = size(args[0].t);
          if (from < n) stop(`${name}(${args[0].t}) has not enough in it`, undefined, line);
          return made(name, from === n ? args[0].w : `${W[name]}(${Array.from({ length: n }, (_, k) => `(${args[0].w})[${k}].${'xyz'.slice(0, n)}`).join(', ')})`, `${name}(${args[0].g})`);
        }
        if (args.length === 1 && (args[0].t === 'float' || args[0].lit)) { const v = as(args[0], 'float', 'its diagonal'); return made(name, `${W[name]}(${Array.from({ length: n * n }, (_, k) => (k % (n + 1) ? '0.0' : v.w)).join(', ')})`, `${name}(${v.g})`); }
        const all = args.map((a) => as(a, args.length === n ? `vec${n}` : 'float', `a value of ${name}`));
        if (args.length !== n && args.length !== n * n) stop(`${name}() takes ${n} vec${n} or ${n * n} floats, and gets ${args.length}`, undefined, line);
        return made(name, `${W[name]}(${list('w', all)})`, `${name}(${list('g', all)})`);
      }
      if (args.some((a) => isMat(a.t) || a.t === SAMPLER)) stop(`${name}() cannot be made of a matrix`, 'take a column: m[0]', line);
      const parts = args.reduce((s, a) => s + size(a.t), 0);
      if (n === 1) {
        count(1);
        const a = args[0];
        if (size(a.t) > 1) stop(`${name}(${a.t}) loses all but one`, 'write .x', line);
        const v = b === 'float' ? a.c?.[0] : b === 'int' ? a.c && Math.trunc(a.c[0]) : a.c && +!!a.c[0];
        return v !== undefined ? written(name, [v]) : made(name, `${W[name]}(${a.w})`, `${name}(${a.g})`);
      }
      const each = args.map((a) => (a.lit && b === 'float' ? written('float', a.c!) : a));
      if (args.length === 1 && size(args[0].t) === 1) return { ...made(name, `${W[name]}(${base(each[0].t) === b ? each[0].w : `${W[b]}(${each[0].w})`})`, `${name}(${each[0].g})`), ...(c ? { c: Array(n).fill(c[0]) } : {}) };
      if (args.length === 1 && parts > n) return made(name, `${W[name]}((${each[0].w}).${'xyzw'.slice(0, n)})`, `${name}(${each[0].g})`);
      if (parts !== n) stop(`${name}() takes ${n} numbers, and gets ${parts}`, undefined, line);
      return { ...made(name, `${W[name]}(${each.map((a) => (base(a.t) === b ? a.w : `${W[vec(b, size(a.t))]}(${a.w})`)).join(', ')})`, `${name}(${list('g', each)})`), ...(c ? { c } : {}) };
    }
    if (own) {
      if (!own.done) stop(own === fn ? `${name}() calls itself` : `${name}() is used before it is written`, own === fn ? 'nothing here may call itself: use a for with a constant count' : `move ${name}() above ${fn?.name ?? 'here'}()`, line);
      count(own.params.length);
      own.params.forEach((p, k) => { args[k] = as(args[k], p.t, `'${p.name}' of ${name}()`); });
      fn?.calls.add(name);
      cost(own.cost + 1);
      return made(own.ret, `${safe(`F${name}`)}(${list('w')})`, `${safe(`F${name}`)}(${list('g')})`);
    }
    // The engine's own. `T`: the widest of what it is given.
    const wide = args.map((a) => (a.lit ? 'float' : a.t)).reduce((a, b) => (size(b) > size(a) ? b : a), 'float');
    const floats = (from = 0): void => { for (let k = from; k < args.length; k++) args[k] = as(args[k], wide, `value ${k + 1} of ${name}()`, true); };
    const fold = (v: Val): Val => { const F = FOLD[name]; return F && args.every((a) => a.c) ? constant(written(v.t, args[0].c!.map((x, k) => F(x, args[1]?.c![k] ?? 0))), `${name}(${args.map((a) => a.c).join('; ')})`) : v; };
    const help = (h: string, t: string): string => { helps.add(`${h} ${t}`); return `H${h}_${t}`; };
    const bad = (): never => stop(`${name}() does not take ${args.map((a) => a.t).join(', ')}`, undefined, line);
    if (args.some((a) => a.t === 'bool' || a.t === SAMPLER || (isMat(a.t) && !/^(transpose|determinant)$/.test(name)))) bad();
    cost(name === 'random' ? 12 : name === 'noise' ? 60 : /^(floor|abs|min|max|fract|dot|mix|clamp|step|sign|ceil)$/.test(name) ? 1 : 4);
    if (name === 'atan' && args.length === 2) { floats(); return made(wide, `atan2(${list('w')})`, `atan(${list('g')})`); }
    if (BY1.includes(name)) { count(1); floats(); return fold(made(wide, `${name === 'inversesqrt' ? 'inverseSqrt' : name}(${args[0].w})`, `${name}(${args[0].g})`)); }
    switch (name) {
      case 'abs': case 'sign': count(1); if (base(args[0].t) !== 'int' || args[0].lit) floats(); return fold(made(args[0].t, `${name}(${args[0].w})`, `${name}(${args[0].g})`));
      case 'round': count(1); floats(); return fold(made(wide, `floor(${args[0].w} + 0.5)`, `floor(${args[0].g} + 0.5)`));
      case 'min': case 'max': case 'clamp': {
        count(name === 'clamp' ? 3 : 2);
        if (args.every((a) => a.t === 'int')) return args.every((a) => a.c) && name !== 'clamp' ? written('int', [FOLD[name](args[0].c![0], args[1].c![0])]) : made('int', `${name}(${list('w')})`, `${name}(${list('g')})`);
        floats();
        // Limits the wrong way round are an error to one language and nothing to the other: both take the lower of the two last.
        return name === 'clamp' ? made(wide, `min(max(${args[0].w}, ${args[1].w}), ${args[2].w})`, `min(max(${args[0].g}, ${args[1].g}), ${args[2].g})`) : fold(made(wide, `${name}(${list('w')})`, `${name}(${list('g')})`));
      }
      case 'mix': count(3); floats(); return made(wide, `mix(${list('w')})`, `mix(${list('g')})`);
      case 'step': count(2); floats(); return made(wide, `step(${list('w')})`, `step(${list('g')})`);
      case 'smoothstep': { count(3); floats(); const h = help('smooth', wide); return made(wide, `${h}(${list('w')})`, `${h}(${list('g')})`); }
      case 'mod': { count(2); floats(); if (args[1].c?.includes(0)) stop('mod by 0', undefined, line); const h = help('mod', wide); return fold(made(wide, `${h}(${list('w')})`, `${h}(${list('g')})`)); }
      case 'pow': count(2); floats(); return fold(made(wide, `pow(abs(${args[0].w}), ${args[1].w})`, `pow(abs(${args[0].g}), ${args[1].g})`));
      case 'length': count(1); floats(); return made('float', `length(${args[0].w})`, `length(${args[0].g})`);
      case 'normalize': count(1); if (size(wide) < 2) bad(); return made(wide, `normalize(${args[0].w})`, `normalize(${args[0].g})`);
      case 'distance': count(2); floats(); return made('float', `distance(${list('w')})`, `distance(${list('g')})`);
      case 'dot': count(2); if (size(wide) < 2 || args[0].t !== args[1].t) bad(); return made('float', `dot(${list('w')})`, `dot(${list('g')})`);
      case 'cross': count(2); if (args.some((a) => a.t !== 'vec3')) bad(); return made('vec3', `cross(${list('w')})`, `cross(${list('g')})`);
      case 'reflect': count(2); if (size(wide) < 2 || args[0].t !== args[1].t) bad(); return made(wide, `reflect(${list('w')})`, `reflect(${list('g')})`);
      case 'refract': { count(3); const r = as(args[2], 'float', 'the ratio of refract()'); if (size(wide) < 2 || args[0].t !== args[1].t) bad(); return made(wide, `refract(${args[0].w}, ${args[1].w}, ${r.w})`, `refract(${args[0].g}, ${args[1].g}, ${r.g})`); }
      case 'dFdx': case 'dFdy': case 'fwidth': count(1); floats(); if (fn) fn.slopes = true;
        // Down is down in both: a GLSL picture has its first row at the bottom.
        return made(wide, `${name === 'dFdx' ? 'dpdx' : name === 'dFdy' ? 'dpdy' : name}(${args[0].w})`, name === 'dFdy' ? `(-dFdy(${args[0].g}))` : `${name}(${args[0].g})`);
      case 'transpose': count(1); if (!isMat(args[0].t)) bad(); return made(args[0].t, `transpose(${args[0].w})`, `transpose(${args[0].g})`);
      case 'determinant': count(1); if (!isMat(args[0].t)) bad(); return made('float', `determinant(${args[0].w})`, `determinant(${args[0].g})`);
      case 'random': case 'noise': {
        count(1); floats();
        if (size(wide) > 3 || (name === 'noise' && size(wide) < 2)) stop(`${name}() takes ${name === 'noise' ? 'a vec2 or a vec3' : 'a float, a vec2 or a vec3'}, not ${args[0].t}`, undefined, line);
        helps.add('hash');
        return made('float', `H${name}_${wide}(${args[0].w})`, `H${name}_${wide}(${args[0].g})`);
      }
    }
    return unknown(name, true, line);
  };

  /** `.xyz`, `[i]` after a value. */
  const parts = (v: Val): Val => {
    for (;;) {
      if (eat('.')) {
        const line = now().line, s = word('a part'), n = size(v.t), set = ['xyzw', 'rgba', 'stpq'].find((q) => [...s].every((c) => q.includes(c)));
        if (v.t === SAMPLER || base(v.t) === 'bool' || isMat(v.t) || n < 2) stop(`${v.t} has no .${s}`, isMat(v.t) ? 'a column is m[0]' : undefined, line);
        const at = set && [...s].map((c) => set.indexOf(c));
        if (!at || s.length > 4 || at.some((k) => k >= n)) stop(`${v.t} has no .${s}`, `its parts are ${'xyzw'.slice(0, n)} or ${'rgba'.slice(0, n)}`, line);
        const q = (at as number[]).map((k) => 'xyzw'[k]).join('');
        v = { t: vec(base(v.t), s.length), w: `${v.w}.${q}`, g: `${v.g}.${q}`, ...(v.c ? { c: (at as number[]).map((k) => v.c![k]) } : {}) };
      } else if (is('[')) {
        const line = toks[i++].line, k = expr();
        need(']');
        if (k.t !== 'int') stop(`what is in [ ] is ${k.t}, and int is wanted`, k.t === 'float' ? 'write int(...)' : undefined, line);
        if (size(v.t) < 2) stop(`${v.t} has no [ ]`, undefined, line);
        if (k.c && (k.c[0] < 0 || k.c[0] >= size(v.t))) stop(`[${k.c[0]}] is outside ${v.t}`, undefined, line);
        // A place worked out while it runs is kept inside, in both languages.
        const inside = (s: string): string => (k.c ? s : `clamp(${s}, 0, ${size(v.t) - 1})`);
        v = { t: isMat(v.t) ? `vec${size(v.t)}` : base(v.t), w: `${v.w}[${inside(k.w)}]`, g: `${v.g}[${inside(k.g)}]` };
      } else return v;
    }
  };

  const atom = (): Val => {
    const t = now();
    if (eat('(')) { const v = expr(); need(')'); return parts({ ...v, w: `(${v.w})`, g: `(${v.g})` }); }
    if (t.k === 'num') {
      i++;
      if (/u$/.test(t.s) || /^0[xX]/.test(t.s)) stop(`'${t.s}': there are no unsigned numbers here`, 'use int', t.line);
      const x = parseFloat(t.s), whole = !/[.eEf]/.test(t.s);
      if (whole && x > 2147483647) stop(`${t.s} is too large for int`, `write ${t.s}.0`, t.line);
      return constant(whole ? { ...written('int', [x]), lit: true } : written('float', [x]), t.s);
    }
    if (t.s === 'true' || t.s === 'false') { i++; return written('bool', [+(t.s === 'true')]); }
    if (t.k !== 'id') return stop(`a value is missing before '${t.s}'`);
    i++;
    const s = t.s, n = find(s);
    if (is('(')) { i++; return parts(call(s, t.line)); }
    if (n) {
      if (n.n !== undefined) { // a const array
        if (eat('.')) { if (word('length') !== 'length') stop(`'${s}' is an array: ${s}[i] or ${s}.length()`, undefined, t.line); need('('); need(')'); return written('int', [n.n]); }
        need('[', `(${s} is an array)`);
        const k = expr();
        need(']');
        if (k.t !== 'int') stop(`what is in [ ] is ${k.t}, and int is wanted`, undefined, t.line);
        if (k.c && (k.c[0] < 0 || k.c[0] >= n.n)) stop(`${s}[${k.c[0]}] is outside its ${n.n}`, undefined, t.line);
        cost(1);
        return parts({ t: n.t, w: `${safe(`C${s}`)}[${k.c ? k.w : `clamp(${k.w}, 0, ${n.n - 1})`}]`, g: `${safe(`C${s}`)}[${k.c ? k.g : `clamp(${k.g}, 0, ${n.n - 1})`}]` });
      }
      if (n.kind === 'const') return parts(written(n.t, n.c!));
      if (n.t === SAMPLER) stop(`'${s}' is a texture: read it with texture(${s}, UV)`, undefined, t.line);
      const at = safe(`${n.kind === 'uniform' ? 'K' : n.kind === 'varying' ? 'V' : 'L'}${s}`);
      if (n.kind === 'varying') note('reads', `varying ${s}`);
      return parts({ t: n.t, w: at, g: at, own: s });
    }
    const b = given(s);
    if (!b) return funcs.has(s) || NAMES.includes(s) || s in W ? stop(`'${s}' needs ( )`, undefined, t.line) : unknown(s, false, t.line);
    if (b[0] === SAMPLER) stop(`${s} is a texture: read it with texture(${s}, UV)`, undefined, t.line);
    if (s in NUMBER) return written('float', [NUMBER[s]]);
    note('reads', s);
    return parts({ t: b[0], w: `B${s}`, g: `B${s}`, own: s });
  };

  const unary = (): Val => {
    const t = now();
    if (eat('-')) { const v = unary(); if (v.t === 'bool') stop('- before a bool', undefined, t.line); return v.c ? { ...written(v.t, v.c.map((x) => -x || 0)), ...(v.lit ? { lit: true } : {}) } : { t: v.t, w: `(-${v.w})`, g: `(-${v.g})` }; }
    if (eat('+')) return unary();
    if (eat('!')) { const v = unary(); if (v.t !== 'bool') stop(`! before ${v.t}, and bool is wanted`, undefined, t.line); return { t: 'bool', w: `(!${v.w})`, g: `(!${v.g})` }; }
    if (is('++') || is('--') || is('~') || is('&')) stop(`'${t.s}' cannot stand here`, t.s.length > 1 ? 'write x += 1 on a line of its own' : undefined);
    return atom();
  };

  /** What `a op b` is. */
  const joined = (op: string, a: Val, b: Val, line: number): Val => {
    const no = (hint?: string): never => stop(`${a.t} ${op} ${b.t} does not go`, hint, line);
    if (a.t === 'void' || b.t === 'void' || a.t === SAMPLER || b.t === SAMPLER) no();
    if (op === '&&' || op === '||') { if (a.t !== 'bool' || b.t !== 'bool') no('both sides are to be bool'); return { t: 'bool', w: `(${a.w} ${op} ${b.w})`, g: `(${a.g} ${op} ${b.g})` }; }
    // A whole number written as one takes the kind of the other side.
    if (a.lit && base(b.t) === 'float') a = written('float', a.c!);
    if (b.lit && base(a.t) === 'float') b = written('float', b.c!);
    cost(isMat(a.t) || isMat(b.t) ? 8 : 1);
    const two = (t: string): Val => ({ t, w: `(${a.w} ${op} ${b.w})`, g: `(${a.g} ${op} ${b.g})` });
    if (/^[<>]=?$/.test(op)) { if (size(a.t) > 1 || a.t !== b.t || a.t === 'bool') no(size(a.t) > 1 ? 'compare one part of each: a.x < b.x' : base(a.t) !== base(b.t) ? 'both int or both float: float(i)' : undefined); return two('bool'); }
    if (op === '==' || op === '!=') {
      if (a.t !== b.t || isMat(a.t)) no(base(a.t) !== base(b.t) ? 'both int or both float: float(i)' : undefined);
      return size(a.t) > 1 ? { t: 'bool', w: `${op === '==' ? 'all' : 'any'}(${a.w} ${op} ${b.w})`, g: `(${a.g} ${op} ${b.g})` } : two('bool');
    }
    if (!/^[-+*/%]$/.test(op)) no('there are no bit operations here');
    if (a.t === 'bool' || b.t === 'bool') no();
    if (base(a.t) !== base(b.t)) no(`write float(...) around the ${base(a.t) === 'int' ? 'left' : 'right'} side`);
    if (op === '%' && base(a.t) !== 'int') no('% is for int: use mod(a, b)');
    if (op === '/' || op === '%') { if (b.c?.includes(0)) stop('divides by 0', undefined, line); if (op === '/' && a.lit && b.lit && a.c![0] % b.c![0]) stop(`${a.c![0]} / ${b.c![0]} is ${Math.trunc(a.c![0] / b.c![0])} in whole numbers`, `write ${a.c![0]}.0 / ${b.c![0]}.0`, line); }
    let t = a.t;
    if (isMat(a.t) || isMat(b.t)) {
      if (op === '*' && isMat(a.t) && isMat(b.t) && a.t === b.t) t = a.t;
      else if (op === '*' && size(a.t) === size(b.t) && a.t !== b.t) t = isMat(a.t) ? b.t : a.t;
      else if (op === '*' && (a.t === 'float' || b.t === 'float')) t = isMat(a.t) ? a.t : b.t;
      else if (/[-+]/.test(op) && a.t === b.t) t = a.t;
      else no();
      return two(t);
    }
    if (size(a.t) !== size(b.t)) { if (size(a.t) > 1 && size(b.t) > 1) no(`the same size on both sides: ${size(a.t) > size(b.t) ? `the left's .${'xyzw'.slice(0, size(b.t))}` : `the right's .${'xyzw'.slice(0, size(a.t))}`}`); t = size(a.t) > size(b.t) ? a.t : b.t; }
    if (a.c && b.c) {
      const n = size(t), F = (x: number, y: number): number => (op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '%' ? x % y : base(t) === 'int' ? Math.trunc(x / y) : x / y);
      return constant(written(t, Array.from({ length: n }, (_, k) => F(a.c![a.c!.length > 1 ? k : 0], b.c![b.c!.length > 1 ? k : 0]))), 'this');
    }
    return two(t);
  };
  const LEVEL = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
  const binary = (n: number): Val => {
    if (n === LEVEL.length) return unary();
    let a = binary(n + 1);
    while (now().k === 'op' && LEVEL[n].includes(now().s)) { const { s, line } = toks[i++], lit = a.lit; const b = binary(n + 1), v = joined(s, a, b, line); a = lit && b.lit && v.c ? { ...v, lit: true } : v; }
    if (n === 4 && /^(<<|>>|&|\||\^)$/.test(now().s)) stop(`there is no '${now().s}' here`, 'for a hash use random(p) or noise(p)');
    return a;
  };
  function expr(): Val {
    const c = binary(0), t = now();
    if (!eat('?')) return c;
    if (c.t !== 'bool') stop(`what is before ? is ${c.t}, and bool is wanted`, undefined, t.line);
    let a = expr();
    need(':', '(of ? :)');
    let b = expr();
    if (a.lit && b.t === 'float') a = as(a, 'float', ''); else if (b.lit && a.t === 'float') b = as(b, 'float', '');
    if (a.t !== b.t || isMat(a.t)) stop(`? : gives ${a.t} or ${b.t}`, isMat(a.t) ? 'write an if' : 'both sides are to be the same type', t.line);
    cost(1);
    return { t: a.t, w: `select(${b.w}, ${a.w}, ${c.w})`, g: `(${c.g} ? ${a.g} : ${b.g})` };
  }

  // --- statements: each gives its text in both languages ---
  type Out = [w: string, g: string];
  const declare = (name: string, n: Name, line: number): void => {
    const m = scopes.at(-1)!;
    if (m.has(name)) stop(`'${name}' is declared twice here`, undefined, line);
    if (given(name) || name in W) stop(`'${name}' is the engine's name`, 'call it something else', line);
    m.set(name, n);
  };
  const locals = (): Out => {
    const t = type('a variable'), out: Out = ['', ''];
    if (t === 'void' || t === SAMPLER) stop(`a variable cannot be ${t}`);
    if (is('[')) stop('an array is a const outside the functions here', `const ${t} NAME[4] = { ... };`);
    do {
      const line = now().line, name = word('a name');
      if (is('[')) stop('an array is a const outside the functions here', `const ${t} ${name}[4] = { ... };`);
      const v = eat('=') ? as(expr(), t, `what '${name}' is given`) : undefined;
      declare(name, { t, kind: 'local' }, line);
      const at = safe(`L${name}`);
      out[0] += `var ${at}: ${W[t]}${v ? ` = ${v.w}` : ''}; `;
      out[1] += `${t} ${at} = ${v ? v.g : zero(t)}; `;
    } while (eat(','));
    return out;
  };
  /** A place that can be written: `x`, `x.rgb`, `m[0]`, `COLOR.a`. */
  const change = (): Out => {
    const t = now(), before = i, pre = eat('++') ? '+' : eat('--') ? '-' : '', s = word('a name'), n = find(s), b = n ? undefined : given(s);
    if (is('(') && !pre) { i = before; const v = expr(); if (!is(';') && !is(',') && !is(')')) stop(`what ${s}() gives cannot be written to`); if (!funcs.has(s)) fault(t.line, `what ${s}() gives is not used`, undefined, true); return [v.t === 'void' || !funcs.has(s) ? (funcs.has(s) ? `${v.w}; ` : '') : `_ = ${v.w}; `, funcs.has(s) ? `${v.g}; ` : '']; }
    if (!n && !b) unknown(s, false, t.line);
    if (n?.kind === 'uniform' || n?.kind === 'const') stop(`'${s}' is a ${n.kind}: it cannot be written`, n.kind === 'uniform' ? 'copy it to a local first' : undefined, t.line);
    if (n?.kind === 'count') stop(`'${s}' is what the for counts: it cannot be written in it`, 'a loop runs a fixed number of times here', t.line);
    if (b && !b[1]) stop(`${s} cannot be written`, s === 'TEXTURE' || s === 'TIME' ? undefined : `written in ${kind}: ${[...new Set(['vertex', 'fragment'].flatMap((st) => Object.entries(GIVEN[`${kind} ${st}`] ?? {}).filter(([, g]) => g[1]).map(([k]) => k)))].join(' ')}`, t.line);
    const root = safe(`${n ? (n.kind === 'varying' ? 'V' : 'L') : 'B'}${s}`);
    if (n?.kind === 'varying') note('writes', `varying ${s}`);
    if (b) note('writes', s);
    // The parts, but the last swizzle by itself: WGSL writes one component at a time.
    let v: Val = { t: n?.t ?? b![0], w: root, g: root }, swizzle = '';
    while (is('.') || is('[')) {
      const from = i;
      if (is('.') && (toks[i + 1]?.s.length ?? 0) > 1) {
        const whole = v;
        v = parts(v);
        swizzle = v.w.slice(whole.w.length + 1);
        if (/[.[]/.test(swizzle) || new Set(swizzle).size !== swizzle.length) stop(`.${toks[from + 1].s} cannot be written`, undefined, toks[from].line);
        v = { t: v.t, w: whole.w, g: whole.g };
        break;
      }
      // One part, or one place.
      const end = is('.') ? i + 2 : (() => { let d = 0, k = i; do { if (toks[k].s === '[') d++; else if (toks[k].s === ']') d--; k++; } while (d && toks[k].k !== 'end'); return k; })();
      toks.splice(end, 0, { k: 'end', s: ';', line: toks[end - 1].line });
      try { v = parts(v); } finally { toks.splice(end, 1); }
      i = end;
    }
    const whole = (k: 'w' | 'g'): string => (swizzle ? `${v[k]}.${swizzle}` : v[k]);
    const line = now().line;
    let to: Val;
    if (pre || eat('++') || is('--')) { if (!pre && is('--')) i++; const op = pre || toks[i - 1].s[0]; if (v.t !== 'float' && v.t !== 'int') stop(`${toks[i - 1].s} on ${v.t}`, undefined, line); to = joined(op, { t: v.t, w: whole('w'), g: whole('g') }, { ...written('int', [1]), lit: true }, line); } else {
      const op = now().s;
      if (!/^[-+*/%]?=$/.test(op)) stop(`'=' is missing before '${op}'`);
      i++;
      const e = expr();
      if (op === '=') to = as(e, v.t, `what ${s}${swizzle && `.${swizzle}`} is given`);
      else {
        if (b) note('reads', s);
        to = joined(op[0], { t: v.t, w: whole('w'), g: whole('g') }, e.lit && base(v.t) === 'float' ? written('float', e.c!) : e, line);
        if (to.t !== v.t) stop(`${v.t} ${op} ${e.t} gives ${to.t}`, undefined, line);
      }
    }
    cost(1);
    if (!swizzle) return [`${v.w} = ${to.w}; `, `${v.g} = ${to.g}; `];
    return [`{ let Q = ${to.w}; ${[...swizzle].map((c, k) => `${v.w}.${c} = Q.${'xyzw'[k]};`).join(' ')} } `, `${v.g}.${swizzle} = ${to.g}; `];
  };
  const inner = (): Out => { scopes.push(new Map()); try { return is('{') ? block() : statement(); } finally { scopes.pop(); } };
  let ends = false; // whether the last statement read always returns
  const statement = (): Out => {
    const t = now();
    ends = false;
    if (eat(';')) return ['', ''];
    if (is('{')) { scopes.push(new Map()); const b = block(); scopes.pop(); return [`{ ${b[0]}} `, `{ ${b[1]}} `]; }
    if (eat('if')) {
      need('(', 'after if');
      const c = expr();
      if (c.t !== 'bool') stop(`if ( ) holds ${c.t}, and bool is wanted`, c.t === 'float' ? 'write x > 0.0' : c.t === 'int' ? 'write x != 0' : undefined, t.line);
      need(')', 'after if (');
      cost(1);
      const a = inner(), one = ends;
      let out: Out = [`if (${c.w}) { ${a[0]}} `, `if (${c.g}) { ${a[1]}} `], both = false;
      if (eat('else')) { const b = inner(); both = one && ends; out = [`${out[0]}else { ${b[0]}} `, `${out[1]}else { ${b[1]}} `]; }
      ends = both;
      return out;
    }
    if (eat('for')) {
      const why = 'for (int i = 0; i < 8; i++) with a constant count: every shader is to end, so none can stop the GPU';
      need('(', 'after for');
      scopes.push(new Map());
      const ty = type('for'), line = now().line, name = word('a name');
      if (ty !== 'int' && ty !== 'float') stop(`for counts in int or float, not ${ty}`, why, line);
      need('=');
      const from = as(expr(), ty, 'where it starts');
      need(';');
      if (!from.c) stop('where a for starts is to be constant', why, line);
      declare(name, { t: ty, kind: 'count' }, line);
      if (word(name) !== name) stop(`a for is to test '${name}'`, why, line);
      const op = now().s;
      i++;
      if (!/^([<>]=?|!=)$/.test(op)) stop(`a for is to test '${name} <' something`, why, line);
      const u = find(now().s), most = toks[i + 1]?.s === ';' && u?.uni?.type === 'int' && op !== '!=' ? u.uni.range?.[+(op[0] === '<')] : undefined, to = as(expr(), ty, 'where it ends');
      need(';');
      const end = to.c?.[0] ?? most;
      if (end === undefined) stop(u?.uni ? `how often this runs is up to the uniform '${u.uni.name}'` : 'where a for ends is to be constant', u?.uni ? `give it a most: uniform int ${u.uni.name} : hint_range(1, 8) = 4;` : why, line);
      if (word(name) !== name) stop(`a for is to step '${name}'`, why, line);
      const by = now().s;
      i++;
      const step = by === '++' ? 1 : by === '--' ? -1 : by === '+=' || by === '-=' ? as(expr(), ty, 'its step') : undefined;
      const add = typeof step === 'number' ? step : step?.c && (by === '-=' ? -step.c[0] : step.c[0]);
      if (!add) stop('the step of a for is to be constant', why, line);
      need(')', 'after for (');
      let n = 0;
      const on = (x: number): boolean => (op === '<' ? x < end! : op === '<=' ? x <= end! : op === '>' ? x > end! : op === '>=' ? x >= end! : x !== end!);
      for (let x = from.c![0]; on(x) && n <= 4096; x = Math.fround(x + add!)) n++;
      if (n > 4096) stop('this for runs over 4096 times, or never ends', why, line);
      const was = times;
      times *= n;
      loops++;
      let body: Out;
      try { body = inner(); } finally { times = was; loops--; scopes.pop(); }
      ends = false;
      const at = safe(`L${name}`), s = `${at} += ${ty === 'int' ? add : num(add!)}`;
      return [`for (var ${at}: ${W[ty]} = ${from.w}; ${at} ${op} ${to.w}; ${s}) { ${body[0]}} `, `for (${ty} ${at} = ${from.g}; ${at} ${op} ${to.g}; ${s}) { ${body[1]}} `];
    }
    if (is('while') || is('do')) stop(`there is no ${t.s} here`, 'for (int i = 0; i < 64; i++) { if (...) break; ... }: every shader is to end, so none can stop the GPU');
    if (is('switch')) stop('there is no switch here', 'write if ... else if ...');
    if (eat('break') || eat('continue')) { if (!loops) stop(`${t.s} outside a for`, undefined, t.line); need(';'); return [`${t.s}; `, `${t.s}; `]; }
    if (eat('discard')) { fn!.cuts = true; need(';'); return ['BCUT = true; ', 'BCUT = true; ']; }
    if (eat('return')) {
      if (fn!.ret === 'void') { need(';', '(this function is void)'); ends = true; return ['return; ', 'return; ']; }
      const v = as(expr(), fn!.ret, `what ${fn!.name}() returns`);
      need(';');
      ends = true;
      return [`return ${v.w}; `, `return ${v.g}; `];
    }
    eat('const');
    const out = isType() && toks[i + 1]?.s !== '(' || is('lowp') || is('mediump') || is('highp') || /^(uint|uvec\d|struct)$/.test(now().s) ? locals() : (() => { const o = change(); while (eat(',')) { const m = change(); o[0] += m[0]; o[1] += m[1]; } return o; })();
    need(';');
    return out;
  };
  function block(): Out {
    need('{');
    const out: Out = ['', ''];
    let last = false;
    while (!is('}')) {
      if (now().k === 'end') stop(`'}' is missing at the end of the file`);
      // One fault does not hide the next: reading goes on after the statement it is in.
      const from = i, depth = scopes.length, was = times, l = loops;
      try { const s = statement(); out[0] += s[0]; out[1] += s[1]; last ||= ends; } catch (e) {
        if (!(e instanceof Stop)) throw e;
        scopes.length = depth; times = was; loops = l;
        if (i === from) i++;
        let d = 0;
        for (let k = from; k < i; k++) d += toks[k].s === '{' ? 1 : toks[k].s === '}' ? -1 : 0;
        while (now().k !== 'end' && !(d <= 0 && is('}'))) { const q = toks[i++].s; d += q === '{' ? 1 : q === '}' ? -1 : 0; if (d <= 0 && (q === ';' || q === '}') && !is('else')) break; }
        last = true;
        // What was to be declared there is not said to be missing again.
        const at = toks.slice(from, i).findIndex((x, k, a) => x.s in W && a[k + 1]?.k === 'id');
        if (at >= 0) scopes.at(-1)!.set(toks[from + at + 1].s, { t: toks[from + at].s, kind: 'local' });
      }
    }
    i++;
    ends = last;
    return out;
  }

  // --- the top of the file ---
  const settle = (t: string, name: string, line: number): void => {
    if (global.has(name) || funcs.has(name)) stop(`'${name}' is declared twice`, undefined, line);
    if (given(name) || name in W) stop(`'${name}' is the engine's name`, `call it something else, or use ${name} as it is`, line);
    if (t === 'void') stop(`'${name}' cannot be void`, undefined, line);
  };
  const uniform = (): void => {
    const t = type('a uniform'), line = now().line, name = word('a name');
    settle(t, name, line);
    if (isMat(t) || t === 'bool' && is('[')) stop(`a uniform cannot be ${t} here`, 'hand its columns as vec, and put them together', line);
    if (is('[')) stop('a uniform cannot be an array here', 'write a const array, or a texture', line);
    const u: Uniform = { name, type: t, def: [0, 0, 0, 0], color: false };
    let screen = false;
    if (t === SAMPLER) u.tex = { repeat: true, nearest: false, black: false };
    if (eat(':')) do {
      const at = now().line, h = word('a hint');
      if (h === 'source_color' || h === 'hint_color' || h === 'hint_albedo') u.color = true;
      else if (h === 'hint_range') { need('('); const r = [expr()]; while (eat(',')) r.push(expr()); need(')'); if (r.length < 2 || r.some((x) => !x.c)) stop('hint_range(LOW, HIGH) takes constants', undefined, at); u.range = r.map((x) => x.c![0]); } else if (h === 'hint_screen_texture' || h === 'hint_screen') screen = true;
      else if (/^repeat_/.test(h) && u.tex) u.tex.repeat = h !== 'repeat_disable';
      else if (/^filter_/.test(h) && u.tex) u.tex.nearest = h.startsWith('filter_nearest');
      else if (/^hint_default_/.test(h) && u.tex) u.tex.black = /black|transparent/.test(h);
      else if (/^hint_(depth|normal_roughness)_texture$/.test(h)) stop(`there is no ${h.slice(5)} to read here`, undefined, at);
      else if (h === 'instance_index' || h === 'hint_enum') { need('('); while (!eat(')')) i++; } else stop(`there is no hint '${h}' here`, near(h, ['source_color', 'hint_range', 'hint_screen_texture', 'repeat_enable', 'repeat_disable', 'filter_nearest', 'filter_linear', 'hint_default_white', 'hint_default_black']) ?? 'source_color hint_range hint_screen_texture repeat_enable repeat_disable filter_nearest filter_linear', at);
    } while (eat(','));
    if (eat('=')) { const v = as(expr(), t, `what '${name}' is given`); if (!v.c) stop(`what '${name}' is given is to be constant`, undefined, line); u.def = [...v.c!, 0, 0, 0].slice(0, 4); }
    need(';');
    if (screen) { if (kind !== 'canvas_item') stop(`a ${kind} shader cannot read the screen here`, 'a canvas_item shader on an entity with no box reads and changes the whole view', line); global.set(name, { t: SAMPLER, kind: 'uniform' }); return; }
    global.set(name, { t, kind: 'uniform', uni: u });
    sh.uniforms.push(u);
  };
  const konst = (): void => {
    const t = type('a const');
    let n: number | undefined;
    const count = (): void => { if (!eat('[')) return; if (eat(']')) { n = -1; return; } const v = expr(); if (v.t !== 'int' || !v.c) stop('the length of an array is to be a constant int'); n = v.c![0]; need(']'); };
    count();
    do {
      const line = now().line, name = word('a name');
      settle(t, name, line);
      count();
      need('=', `(a const is given its value)`);
      if (n === undefined) {
        const v = as(expr(), t, `what '${name}' is given`);
        if (!v.c) stop(`what '${name}' is given is to be constant`, isMat(t) ? 'make the matrix in the function' : 'numbers, other consts, and functions such as sqrt of them', line);
        global.set(name, { t, kind: 'const', c: v.c });
        continue;
      }
      const curly = eat('{');
      if (!curly) { type('an array'); need('['); if (!eat(']')) { expr(); need(']'); } need('('); }
      const all: Val[] = [];
      do { if (is('}') || is(')')) break; const v = as(expr(), t, `value ${all.length + 1} of '${name}'`); if (!v.c) stop(`what is in '${name}' is to be constant`, undefined, line); all.push(v); } while (eat(','));
      need(curly ? '}' : ')');
      if (n >= 0 && all.length !== n) stop(`'${name}' has ${n} places and ${all.length} values`, undefined, line);
      if (!all.length || all.length > 256) stop(`'${name}' is to have 1 to 256 values`, undefined, line);
      global.set(name, { t, kind: 'const', n: all.length });
      const at = safe(`C${name}`), v = all.map((x) => written(t, x.c!));
      top.push([`var<private> ${at}: array<${W[t]}, ${all.length}> = array<${W[t]}, ${all.length}>(${v.map((x) => x.w).join(', ')});`, `const ${t} ${at}[${all.length}] = ${t}[${all.length}](${v.map((x) => x.g).join(', ')});`]);
    } while (eat(','));
    need(';');
  };
  const func = (): void => {
    const ret = type('a function'), line = now().line, name = word('a name'), entry = ENTRY[kind][name];
    if (is(';') || is('=') || is('[')) stop(`'${name}' is declared outside the functions`, `write const, uniform or varying before ${ret}, or put it in a function`, line);
    settle('int', name, line);
    if (name in W) stop(`'${name}' is a type`, undefined, line);
    if (name === 'light') stop('there is no light() here', 'the engine lights the surface: write ALBEDO and EMISSION, or render_mode unshaded', line);
    if (name === 'mainImage' || name === 'main') stop(`'${name}' is not what is run`, `write void ${Object.keys(ENTRY[kind]).at(-1)}() { COLOR = ...; }`, line);
    if (/^(start|process|fog)$/.test(name) || (/^(vertex|fragment|sky)$/.test(name) && !entry)) stop(`a ${kind} shader has no ${name}()`, `it has ${Object.keys(ENTRY[kind]).join('() and ')}()`, line);
    need('(');
    const F: Func = { name, ret, params: [], line, reads: new Map(), writes: new Map(), calls: new Set(), cost: 0, w: '', g: '', slopes: false, cuts: false, done: false, head: i };
    fn = F;
    scopes = [new Map()];
    try {
      if (is('void')) i++;
      if (!is(')')) do {
        if (is('out') || is('inout')) stop(`there is no ${now().s} here`, 'return the value: two floats as a vec2');
        eat('in'); eat('const');
        const t = type('a parameter'), at = now().line, p = word('a name');
        if (t === SAMPLER) stop('a texture cannot be handed to a function here', 'read the uniform itself in the function', at);
        if (t === 'void') stop('a parameter cannot be void', undefined, at);
        declare(p, { t, kind: 'param' }, at);
        F.params.push({ t, name: p });
      } while (eat(','));
      need(')');
      if (entry && (F.params.length || ret !== 'void')) stop(`it is void ${name}()`, undefined, line);
      funcs.set(name, F);
      ends = false;
      times = 1;
      const b = block();
      if (ret !== 'void' && !ends) fault(line, `${name}() does not return on every way through it`, `end it with return ${ret === 'float' ? '0.0' : `${ret}(...)`};`);
      const at = safe(`F${name}`);
      F.w = `fn ${at}(${F.params.map((p) => `${safe(`P${p.name}`)}: ${W[p.t]}`).join(', ')})${ret === 'void' ? '' : ` -> ${W[ret]}`} { ${F.params.map((p) => `var ${safe(`L${p.name}`)} = ${safe(`P${p.name}`)}; `).join('')}${b[0]}}`;
      F.g = `${ret} ${at}(${F.params.map((p) => `${p.t} ${safe(`L${p.name}`)}`).join(', ')}) { ${b[1]}}`;
    } finally { F.done = true; fn = undefined; scopes = []; times = 1; loops = 0; }
  };

  /** Where reading goes on after a fault outside the functions: the next statement. */
  const past = (from: number): void => {
    if (i === from) i++;
    let d = 0;
    for (let k = from; k < i; k++) d += toks[k].s === '{' ? 1 : toks[k].s === '}' ? -1 : 0;
    while (now().k !== 'end') { const s = toks[i++].s; d += s === '{' ? 1 : s === '}' ? -1 : 0; if (d <= 0 && (s === ';' || s === '}')) break; }
  };
  try {
    if (!eat('shader_type')) stop('the first line is to be shader_type', 'shader_type canvas_item; (2D, the whole view), spatial; (3D) or sky;', now().line);
    const at = now().line, k = word('canvas_item, spatial or sky');
    if (!Object.hasOwn(ENTRY, k)) stop(`there is no shader_type ${k} here`, near(k, Object.keys(ENTRY)) ?? 'canvas_item, spatial or sky', at);
    kind = sh.kind = k as Kind;
    need(';');
  } catch (e) { if (!(e instanceof Stop)) throw e; return sh; }
  while (now().k !== 'end') {
    const from = i;
    try {
      if (eat('render_mode')) {
        do {
          const at = now().line, m = word('a render mode');
          if (!MODES[kind].includes(m)) fault(at, `render_mode ${m} does nothing here`, MODES[kind].length ? `in ${kind}: ${MODES[kind].join(' ')}` : undefined, true);
          sh.modes.add(m);
        } while (eat(','));
        need(';');
      } else if (eat('uniform')) uniform();
      else if (is('instance') || is('global')) stop(`there is no ${now().s} uniform here`, 'every entity has its own values already: a plain uniform, and set= on its shader');
      else if (eat('group_uniforms')) { while (!eat(';') && now().k !== 'end') i++; } else if (eat('varying')) {
        if (is('flat') || is('smooth')) i++;
        const t = type('a varying'), line = now().line, name = word('a name');
        settle(t, name, line);
        if (base(t) !== 'float' || isMat(t)) stop(`a varying is a float or a vec here, not ${t}`, t === 'int' ? 'use a float' : undefined, line);
        if (kind === 'sky') stop('a sky has no varying', undefined, line);
        need(';');
        global.set(name, { t, kind: 'varying' });
        sh.varyings.push({ name, type: t });
      } else if (eat('const')) konst();
      else if (eat(';')) { /* nothing */ } else if (is('struct')) stop('there is no struct here', 'use vec2, vec3, vec4, or more functions');
      else if (is('#') || now().k !== 'id') stop(`'${now().s}' cannot stand here`, 'uniform, varying, const or a function');
      else func();
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
      past(from);
      // What was to be declared there is not said to be missing in each line that uses it.
      const line = toks.slice(from, i), n = line.findIndex((x, k) => isType(x.s) && line[k + 1]?.k === 'id');
      if (n >= 0 && line[n + 2]?.s !== '(' && !global.has(line[n + 1].s)) global.set(line[n + 1].s, line[n].s === SAMPLER ? { t: SAMPLER, kind: 'uniform' } : { t: line[n].s, kind: 'varying' });
      else if (n >= 0 && line[n + 2]?.s === '(' && !funcs.has(line[n + 1].s) && !(line[n + 1].s in W)) funcs.set(line[n + 1].s, { name: line[n + 1].s, ret: line[n].s, params: [], line: line[n].line, reads: new Map(), writes: new Map(), calls: new Set(), cost: 0, w: '', g: '', slopes: false, cuts: false, done: true, head: 0 });
    }
  }

  // --- what each stage reaches ---
  const main = kind === 'sky' ? 'sky' : 'fragment', reach = (name: string, into = new Set<Func>()): Set<Func> => { const F = funcs.get(name); if (F && !into.has(F)) { F.calls.forEach((c) => reach(c, into)); into.add(F); } return into; };
  if (!funcs.has(main) && !funcs.has('vertex')) fault(1, `there is no ${main}()`, `write void ${main}() { ... }`);
  const used: Record<Stage, Set<Func>> = { vertex: reach('vertex'), fragment: reach(main) };
  if (kind === 'sky') used.vertex.clear();
  for (const stage of ['vertex', 'fragment'] as Stage[]) for (const F of used[stage]) {
    const has = GIVEN[`${kind} ${stage}`];
    for (const [s, w, at] of [...[...F.reads].map(([s, at]) => [s, 0, at] as const), ...[...F.writes].map(([s, at]) => [s, 1, at] as const)]) {
      if (s.startsWith('varying ')) { if (w && stage === 'fragment') fault(at, `${F.name}() writes the varying '${s.slice(8)}' in the fragment stage`, 'write it in vertex(), read it in fragment()'); continue; }
      if (!has[s] && !BOTH[s]) fault(at, `${s} is not there in ${stage}()${F.name === stage ? '' : `, which calls ${F.name}()`}`, `${stage}() has ${Object.keys(has).join(' ')} TIME`);
      else if (w && !has[s]?.[1]) fault(at, `${s} cannot be written in ${stage}()`, `${stage}() writes ${Object.keys(has).filter((k) => has[k][1]).join(' ')}`);
      (w ? sh.writes : sh.reads).add(s);
    }
    if (stage === 'vertex' && F.slopes) fault(F.line, `${F.name}() uses dFdx, dFdy or fwidth, which vertex() has not`, 'work it out in fragment()');
    if (stage === 'vertex' && F.cuts) fault(F.line, `${F.name}() has a discard, which vertex() has not`, 'discard in fragment()');
    if (F.cuts) sh.cuts = true;
  }
  sh.vertex = funcs.has('vertex') && kind !== 'sky';
  for (const v of sh.varyings) if (![...used.vertex].some((F) => F.writes.has(`varying ${v.name}`)) && !faults.length) fault(1, `the varying '${v.name}' is never given a value`, `write it in vertex(): ${v.name} = ...;`, true);
  sh.vcost = Math.round(funcs.get('vertex')?.cost ?? 0);
  sh.cost = Math.round(funcs.get(main)?.cost ?? 0);
  for (const [name, n, what] of [[main, sh.cost, 'pixel'], ['vertex', sh.vcost, 'corner']] as const) if (n > MOST) fault(funcs.get(name)!.line, `${name}() can take ${n} steps a ${what}, over ${MOST}`, 'fewer rounds in its loops, above all in one inside another; a noise() is 60, a texture() 10');
  text.split('\n').forEach((l, k) => { if (/fract\s*\(\s*(abs\s*\(\s*)?sin\s*\(/.test(l.replace(/\/\/.*/, ''))) fault(k + 1, 'fract(sin(...)) gives other numbers on another GPU', 'random(p) (float, vec2 or vec3 in, 0..1 out) is the same everywhere', true); });
  faults.sort((a, b) => a.line - b.line);

  // --- the texts ---
  const all = [...funcs.values()].filter((F) => used.vertex.has(F) || used.fragment.has(F));
  const lib = (k: 0 | 1): string[] => [...(helps.has('hash') ? [HASH[k]] : []), ...[...helps].filter((h) => h !== 'hash').map((h) => { const [name, t] = h.split(' '); return HELP[name][k].replaceAll('_T', `_${t}`).replace(/\bT\b/g, k ? t : W[t]); })];
  const vars = (stages: Stage[]): [string, string][] => {
    const m = new Map<string, string>([['TIME', 'float']]);
    for (const st of stages) for (const [k, [t]] of Object.entries(GIVEN[`${kind} ${st}`] ?? {})) if (t !== SAMPLER) m.set(k, t);
    return [...m];
  };
  sh.wgsl = [`var<private> BCUT: bool;`, ...vars(['vertex', 'fragment']).map(([k, t]) => `var<private> B${k}: ${W[t]};`), ...sh.varyings.map((v) => `var<private> ${safe(`V${v.name}`)}: ${W[v.type]};`), ...top.map((x) => x[0]), ...lib(0), ...all.map((F) => F.w)].join('\n');
  for (const st of ['vertex', 'fragment'] as Stage[]) sh.glsl[st] = [`bool BCUT;`, ...vars([st]).map(([k, t]) => `${t} B${k};`), ...top.map((x) => x[1]), ...lib(1), ...all.filter((F) => used[st].has(F)).map((F) => F.g)].join('\n');
  return sh;
}

/** The varyings and uniforms by the names the texts use. */
export const named = (prefix: 'V' | 'K' | 'T', name: string): string => `${prefix}${name}`.replace(/_{2,}/g, '_0_');
/** A uniform's value out of its four numbers `at` (`k[3]`), in the language asked for. */
export function unpacked(u: Uniform, at: string, wgsl: boolean): string {
  const n = size(u.type), q = `${at}.${'xyzw'.slice(0, n)}`, b = base(u.type);
  if (b === 'bool') return `(${at}.x > 0.5)`;
  if (b === 'float') return q;
  return wgsl ? `${W[u.type]}(round(${q}))` : `${u.type}(floor(${q} + 0.5))`;
}
export const wgslType = (t: string): string => W[t];

const BLUE = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** `#f80`, `#ff8800`, `#ff8800cc` as 0..1. */
const hex = (s: string): number[] | undefined => { const m = BLUE.exec(s)?.[1]; if (!m) return; const h = m.length < 5 ? [...m].map((c) => c + c) : m.match(/../g)!; return h.map((x) => parseInt(x, 16) / 255); };

export interface Values { numbers: Map<string, number[]>; files: Map<string, string> }
/** `set=NAME:VALUE;...` for a shader: each uniform's numbers, each texture's file. What is wrong goes to `say`. */
export function values(sh: Shader, set: string, amount: number, say: (msg: string, hint?: string) => void = () => {}): Values {
  const numbers = new Map<string, number[]>(), files = new Map<string, string>();
  for (const u of sh.uniforms) if (!u.tex) numbers.set(u.name, u.name === 'amount' ? [amount, 0, 0, 0] : u.def);
  for (const part of set.split(';')) {
    if (!part) continue;
    const k = part.indexOf(':'), name = part.slice(0, k), v = part.slice(k + 1), u = sh.uniforms.find((x) => x.name === name);
    if (k < 1) { say(`set has '${part}', which is no NAME:VALUE`, 'e.g. set=speed:2;tint:#ff8800'); continue; }
    if (!u) { say(`set names '${name}', and ${sh.file} has no such uniform`, sh.uniforms.length ? `it has: ${sh.uniforms.map((x) => x.name).join(' ')}` : `declare it: uniform float ${name} = 1.0;`); continue; }
    if (name === 'amount') { say("set gives 'amount', which the shader's own field gives", `write amount=${v} beside set=`); continue; }
    if (u.tex) { files.set(name, v); continue; }
    const c = hex(v) ?? v.split(',').map((x) => (x === 'true' ? 1 : x === 'false' || x === '' ? 0 : Number(x))), n = size(u.type);
    if (c.some(Number.isNaN)) { say(`set gives '${name}' the value '${v}', which is no number`, u.color ? 'a colour is #rrggbb' : undefined); continue; }
    if (c.length !== n && !(c.length === 3 && n === 4) && !(c.length === 4 && n === 3 && v[0] === '#')) { say(`set gives '${name}' ${c.length} number${c.length > 1 ? 's' : ''}, and it is ${u.type}`, `e.g. ${name}:${n > 1 ? Array(n).fill('1').join(',') : '1'}`); continue; }
    const out = [...c, ...(c.length === 3 && n === 4 ? [1] : []), 0, 0, 0].slice(0, 4);
    // A loop may count to it: it is held in what the check counted with.
    numbers.set(name, u.range && u.type === 'int' ? out.map((x) => Math.min(Math.max(x, u.range![0]), u.range![1])) : out);
  }
  return { numbers, files };
}
