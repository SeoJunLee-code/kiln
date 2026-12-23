// Shaders a game writes (`shader FILE.gdshader`), the part `shaders`: what drawing needs of one once it has
// been read (the component is in src/world.ts). src/shadertext.ts reads one; a build reads each (src/build.ts) and ships what came of it, not the reader.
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


export const W: Record<string, string> = { void: '', float: 'f32', int: 'i32', bool: 'bool', vec2: 'vec2f', vec3: 'vec3f', vec4: 'vec4f', ivec2: 'vec2i', ivec3: 'vec3i', ivec4: 'vec4i', mat2: 'mat2x2f', mat3: 'mat3x3f', mat4: 'mat4x4f' };
export const size = (t: string): number => (/^i?vec|^mat/.test(t) ? +t.at(-1)! : 1);
export const base = (t: string): string => (/^vec|^float|^mat/.test(t) ? 'float' : /^i/.test(t) ? 'int' : t);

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
/** A shader as a build ships it, and back. */
export const packed = (sh: Shader): string => JSON.stringify({ ...sh, reads: [...sh.reads], writes: [...sh.writes], modes: [...sh.modes] });
export const unpack = (text: string): Shader => { const o = JSON.parse(text); return { ...o, reads: new Set(o.reads), writes: new Set(o.writes), modes: new Set(o.modes) }; };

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
    numbers.set(name, u.range && u.type === 'int' ? out.map((x, i) => (i < n ? Math.min(Math.max(x, u.range![0]), u.range![1]) : x)) : out);
  }
  return { numbers, files };
}
