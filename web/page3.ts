// The 3D view of a game of one file: solids lit by a sun with soft shadows, a sky that is brighter above than below, and a little light from
// where the eye is, so that a room with a ceiling is still read. WebGL 2, metres, y up, light added in linear light.
import type { Eye, Meshes, Solid } from '../src/page/kit.ts';
import { rgba } from '../src/page/color.ts';

const VS = /*shader*/ `#version 300 es
layout(location=0) in vec3 a_p; layout(location=1) in vec3 a_n; layout(location=2) in vec4 a_c; layout(location=3) in mat4 a_m;
uniform mat4 u_vp, u_sunvp; out vec3 v_n, v_w; out vec4 v_s; flat out vec4 v_c;
void main() { vec4 w = a_m * vec4(a_p, 1.0); mat3 m = mat3(a_m); v_w = w.xyz; v_n = m * (a_n / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]))); v_c = a_c; v_s = u_sunvp * w; gl_Position = u_vp * w; }`;
const FS = /*shader*/ `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 v_n, v_w; in vec4 v_s; flat in vec4 v_c; uniform vec3 u_eye, u_sun, u_sky; uniform float u_far; uniform sampler2DShadow u_map; out vec4 o;
void main() {
  vec3 n = normalize(v_n), e = u_eye - v_w; float d = length(e), size = float(textureSize(u_map, 0).x); e /= d; float face = dot(n, u_sun), lit = 0.0;
  vec3 s = v_s.xyz * 0.5 + 0.5; s.z -= mix(0.0035, 0.0008, clamp(face, 0.0, 1.0));
  if (face > 0.0) for (int i = 0; i < 4; i++) lit += texture(u_map, vec3(s.xy + vec2(i & 1, i >> 1) * 1.6 / size - 0.8 / size, s.z)) / 4.0;
  if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) lit = 1.0;
  vec3 c = pow(v_c.rgb, vec3(2.2)), sky = pow(u_sky, vec3(2.2));
  float around = 0.44 + 0.14 * n.y + 0.08 * n.x * n.x, near = 0.42 * max(dot(n, e), 0.0) / (1.0 + 0.045 * d * d);
  vec3 h = normalize(u_sun + e); float shine = pow(max(dot(n, h), 0.0), 60.0) * 0.10 * lit * step(0.0, face);
  vec3 l = c * (around + near + 0.74 * max(face, 0.0) * lit) + shine;
  l = mix(l, sky, clamp((d / u_far - 0.35) * 0.9, 0.0, 0.75));
  o = vec4(pow(l, vec3(1.0 / 2.2)), 1.0);
}`;
const DARK = /*shader*/ `#version 300 es
precision mediump float; void main() {}`;

/** Behind everything: the sky's colour where the ground ends, deeper above and below, and the corners of the view a little darker. */
const FAR = /*shader*/ `#version 300 es
out vec2 v; void main() { v = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); gl_Position = vec4(v, 0.0, 1.0); }`;
const AIR = /*shader*/ `#version 300 es
precision highp float; in vec2 v; uniform vec3 u_sky; uniform vec4 u_look; out vec4 o;
void main() { float y = (u_look.x + v.y * u_look.y) / sqrt(1.0 + v.x * v.x * u_look.w + v.y * v.y * u_look.z), k = 1.12 - (y > 0.0 ? 0.62 * smoothstep(0.0, 0.9, y) : 0.5 * smoothstep(0.0, 0.8, -y));
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); o = vec4(u_sky * k * (1.0 - 0.16 * dot(v, v) * 0.5) + (n - 0.5) / 255.0, 1.0); }`;

type V = number[];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V): V => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const times = (a: V, b: V): V => { const o: V = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o.push(a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]); return o; };
const looking = (e: V, t: V): V => { const f = unit(sub(t, e)); let r = [-f[2], 0, f[0]]; r = Math.hypot(...r) < 1e-9 ? [1, 0, 0] : unit(r); const u = cross(r, f); return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1]; };

/** Triangles, six numbers a corner, of a turned outline in the box from -1/2 to 1/2: smooth round it, and along it where it bends by less than 50 degrees. */
export function turnedMesh(profile: number[][], sides = 40): Float32Array {
  const out: number[] = [], r = Math.max(...profile.map((p) => p[0])) || 1, lo = Math.min(...profile.map((p) => p[1])), hi = Math.max(...profile.map((p) => p[1]));
  const n = profile.slice(1).map(([x, y], i) => { const dx = (x - profile[i][0]) / r / 2, dy = (y - profile[i][1]) / (hi - lo || 1), l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; });
  const mix = (a: V, b: V | undefined): V => { if (!b || a[0] * b[0] + a[1] * b[1] < 0.64) return a; const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y); return [x / l, y / l]; };
  const at = (i: number, a: number, m: V): V => { const c = Math.cos(a), s = Math.sin(a), q = profile[i][0] / r / 2; return [q * c, (profile[i][1] - lo) / (hi - lo || 1) - 0.5, q * s, m[0] * c, m[1], m[0] * s]; };
  for (let i = 0; i + 1 < profile.length; i++) for (let k = 0; k < sides; k++) {
    const a = (2 * Math.PI * k) / sides, b = (2 * Math.PI * (k + 1)) / sides, m0 = mix(n[i], n[i - 1]), m1 = mix(n[i], n[i + 1]), p = at(i, a, m0), q = at(i, b, m0), s = at(i + 1, b, m1), t = at(i + 1, a, m1);
    out.push(...p, ...t, ...s, ...p, ...s, ...q);
  }
  return new Float32Array(out);
}
function cube(): Float32Array {
  const out: number[] = [];
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) { const b = (a + 1) % 3, c = (a + 2) % 3; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const p = [0, 0, 0], n = [0, 0, 0]; p[a] = s / 2; p[b] = (s * u) / 2; p[c] = v / 2; n[a] = s; out.push(...p, ...n); } }
  return new Float32Array(out);
}

export function solidsOn(canvas: HTMLCanvasElement): (solids: Solid[], eye: Eye | undefined, meshes: Meshes, width?: number, height?: number) => void {
  let gl: WebGL2RenderingContext | null = null, main: WebGLProgram, dark: WebGLProgram, air: WebGLProgram, none: WebGLVertexArrayObject, buffer: WebGLBuffer, frame: WebGLFramebuffer;
  const have = new Map<string, { vao: WebGLVertexArrayObject; n: number }>(); let SIZE = 2048;
  const program = (fs: string, vs = VS): WebGLProgram => { const g = gl!, p = g.createProgram()!; for (const [t, s] of [[g.VERTEX_SHADER, vs], [g.FRAGMENT_SHADER, fs]] as [number, string][]) { const h = g.createShader(t)!; g.shaderSource(h, s); g.compileShader(h); g.attachShader(p, h); } g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(`shader: ${g.getProgramInfoLog(p)} ${g.getAttachedShaders(p)!.map((h) => g.getShaderInfoLog(h)).join(' ')}`); return p; };
  const upload = (name: string, data: Float32Array): void => {
    // Corners go round against the clock as seen from outside, so that the far side of a thing is not drawn.
    for (let i = 0; i < data.length; i += 18) { const a = [...data.slice(i, i + 3)], b = [...data.slice(i + 6, i + 9)], c = [...data.slice(i + 12, i + 15)], n = [0, 1, 2].map((j) => data[i + 3 + j] + data[i + 9 + j] + data[i + 15 + j]); if (dot(cross(sub(b, a), sub(c, a)), n) < 0) { const t = data.slice(i + 6, i + 12); data.copyWithin(i + 6, i + 12, i + 18); data.set(t, i + 12); } }
    const g = gl!, vao = g.createVertexArray()!; g.bindVertexArray(vao); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW); for (const i of [0, 1]) { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, 3, g.FLOAT, false, 24, i * 12); } for (let i = 2; i < 7; i++) { g.enableVertexAttribArray(i); g.vertexAttribDivisor(i, 1); } have.set(name, { vao, n: data.length / 6 });
  };
  const start = (): void => {
    const g = gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true }); if (!g) throw new Error('this browser has no WebGL 2');
    // Drawn without a GPU, a coarser shadow buys a third of the frame.
    const info = g.getExtension('WEBGL_debug_renderer_info'); if (info && /swiftshader|llvmpipe|basic render/i.test(String(g.getParameter(info.UNMASKED_RENDERER_WEBGL)))) SIZE = 1024;
    main = program(FS); dark = program(DARK); air = program(AIR, FAR); none = g.createVertexArray()!; buffer = g.createBuffer()!; upload('', cube());
    const map = g.createTexture(); g.bindTexture(g.TEXTURE_2D, map); g.texStorage2D(g.TEXTURE_2D, 1, g.DEPTH_COMPONENT24, SIZE, SIZE);
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_COMPARE_MODE, g.COMPARE_REF_TO_TEXTURE], [g.TEXTURE_COMPARE_FUNC, g.LEQUAL]]) g.texParameteri(g.TEXTURE_2D, k, v);
    frame = g.createFramebuffer()!; g.bindFramebuffer(g.FRAMEBUFFER, frame); g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, map, 0); g.drawBuffers([g.NONE]); g.readBuffer(g.NONE);
  };
  return (solids, eye, meshes, width = canvas.width, height = canvas.height) => {
    canvas.style.visibility = eye ? 'visible' : 'hidden'; if (!eye) return;
    if (!gl) start();
    const g = gl!; if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    for (const [name, profile] of meshes) if (!have.has(name)) upload(name, turnedMesh(profile));
    // Same shapes side by side, one call each, the near ones first: what they hide need not be lit.
    const off = new Map(solids.map((s) => [s, Math.hypot(...[0, 1, 2].map((i) => Math.max(0, Math.abs(s.p[i] - eye.at[i]) - (s.rot ? 0 : s.size[i] / 2))))])), list = solids.slice().sort((a, b) => ((a.mesh ?? '') < (b.mesh ?? '') ? -1 : (a.mesh ?? '') > (b.mesh ?? '') ? 1 : off.get(a)! - off.get(b)!)), data = new Float32Array(list.length * 20), runs: [string, number, number][] = [];
    list.forEach((s, i) => {
      const [x, y, z, w] = s.rot ?? [0, 0, 0, 1], [a, b, c] = s.size, o = i * 20, k = rgba(s.color); for (let j = 0; j < 3; j++) data[o + j] = k[j] / 255;
      data.set([(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, ...s.p, 1], o + 4);
      const last = runs.at(-1), name = s.mesh ?? ''; if (last?.[0] === name) last[2]++; else runs.push([name, i, 1]);
    });
    g.bindBuffer(g.ARRAY_BUFFER, buffer); g.bufferData(g.ARRAY_BUFFER, data, g.DYNAMIC_DRAW);
    // The sun's box holds what the eye looks at, a third of the way to the farthest thing in front of it.
    const f = unit(sub(eye.look, eye.at)); let far = 4; for (const s of solids) far = Math.max(far, dot(sub(s.p, eye.at), f) + Math.hypot(...s.size) / 2);
    const reach = Math.min(far, 60) * 0.55, mid = eye.at.map((v, i) => v + f[i] * reach), way = unit([0.42, 0.85, 0.36]), sun = looking(mid.map((v, i) => v + way[i] * 60), mid), wide = reach * 1.15 + 2, box = [1 / wide, 0, 0, 0, 0, 1 / wide, 0, 0, 0, 0, -2 / 130, 0, 0, 0, -1, 1], sunvp = times(box, sun);
    const t = 1 / Math.tan((eye.fov * Math.PI) / 360), end = far * 1.5 + 20, vp = times([(t * height) / width, 0, 0, 0, 0, t, 0, 0, 0, 0, -(end + 0.05) / (end - 0.05), -1, 0, 0, (-0.1 * end) / (end - 0.05), 0], looking(eye.at, eye.look));
    const at = (p: WebGLProgram, n: string): WebGLUniformLocation | null => g.getUniformLocation(p, n), draw = (): void => { for (const [name, from, n] of runs) { const m = have.get(name)!; g.bindVertexArray(m.vao); g.bindBuffer(g.ARRAY_BUFFER, buffer); g.vertexAttribPointer(2, 4, g.FLOAT, false, 80, from * 80); for (let c = 0; c < 4; c++) g.vertexAttribPointer(3 + c, 4, g.FLOAT, false, 80, from * 80 + 16 + c * 16); g.drawArraysInstanced(g.TRIANGLES, 0, m.n, n); } };
    g.enable(g.DEPTH_TEST); g.enable(g.CULL_FACE);
    g.bindFramebuffer(g.FRAMEBUFFER, frame); g.viewport(0, 0, SIZE, SIZE); g.clear(g.DEPTH_BUFFER_BIT); g.useProgram(dark); g.uniformMatrix4fv(at(dark, 'u_vp'), false, sunvp); g.uniformMatrix4fv(at(dark, 'u_sunvp'), false, sunvp); draw();
    const sky = rgba(eye.sky).slice(0, 3).map((v) => v / 255);
    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, width, height); g.clearColor(sky[0], sky[1], sky[2], 1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    const up = Math.sqrt(Math.max(0, 1 - f[1] * f[1])); g.depthMask(false); g.disable(g.DEPTH_TEST); g.useProgram(air); g.bindVertexArray(none); g.uniform3fv(at(air, 'u_sky'), sky); g.uniform4f(at(air, 'u_look'), f[1], up / t, 1 / t / t, (width / height / t) ** 2); g.drawArrays(g.TRIANGLES, 0, 3); g.enable(g.DEPTH_TEST); g.depthMask(true); g.useProgram(main);
    g.uniformMatrix4fv(at(main, 'u_vp'), false, vp); g.uniformMatrix4fv(at(main, 'u_sunvp'), false, sunvp); g.uniform3fv(at(main, 'u_eye'), eye.at); g.uniform3fv(at(main, 'u_sun'), way); g.uniform3fv(at(main, 'u_sky'), sky); g.uniform1f(at(main, 'u_far'), Math.max(far, 25)); draw();
  };
}
