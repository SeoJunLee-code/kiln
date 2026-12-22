// Minimal WebGL2 renderer: lit boxes with a perspective camera and one shadow-casting
// sun. No dependencies. The simulation's y axis points down; it is flipped here so that
// "up" looks up.

import { boxMatrix, cube, fit, frameOf, parseObj, planes, seen, SHADOW_SIZE } from './mesh.ts';
import type { Box3, Renderer3, Stats } from './mesh.ts';

export { parseObj } from './mesh.ts';
export type { Box3, Renderer3 } from './mesh.ts';

// What the shader text below does, said here: a build ships that text as written, comments and all.
//   `a_color`, `a_m`: each box's color and transform (unit cube -> world, y up, turned: `boxMatrix`) and color, one set an instance.
//   `vec3 n = m * (a_normal / vec3(dot(`: Meshes live in a unit cube that is stretched to the box, so normals are divided by
//     the squared stretch before being turned: the inverse transpose, without inverting.
//   `flat`: the color is the box's own, not blended across a triangle.
const VS = /*shader*/ `#version 300 es
in vec3 a_pos;
in vec3 a_normal;
in vec3 a_color;
in mat4 a_m;
uniform mat4 u_vp;
uniform mat4 u_light;
out vec3 v_normal;
out vec3 v_world;
out vec4 v_shadow;
flat out vec3 v_color;
void main() {
  mat3 m = mat3(a_m);
  v_world = (a_m * vec4(a_pos, 1.0)).xyz;
  v_normal = m * (a_normal / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));
  v_shadow = u_light * vec4(v_world, 1.0);
  v_color = a_color;
  gl_Position = u_vp * vec4(v_world, 1.0);
}`;

// What the shader text below does, said here: a build ships that text as written, comments and all.
//   `vec3 s = v_shadow.xyz / v_shadow.w * 0.5 + 0.5;`: Shadow lookup with a slope-scaled bias and a 2x2 soft edge.
const FS = /*shader*/ `#version 300 es
precision mediump float;
precision mediump sampler2DShadow;
in vec3 v_normal;
in vec3 v_world;
in vec4 v_shadow;
flat in vec3 v_color;
uniform vec4 u_eye;
uniform vec3 u_sun;
uniform vec4 u_sky;
uniform sampler2DShadow u_map;
out vec4 o;
void main() {
  vec3 n = normalize(v_normal);
  float facing = dot(n, u_sun);
  vec3 s = v_shadow.xyz / v_shadow.w * 0.5 + 0.5;
  float bias = mix(0.004, 0.0012, clamp(facing, 0.0, 1.0));
  float lit = 0.0;
  float texel = 1.0 / ${SHADOW_SIZE}.0;
  for (int x = 0; x < 2; x++) for (int y = 0; y < 2; y++) {
    lit += texture(u_map, vec3(s.xy + (vec2(x, y) - 0.5) * texel, s.z - bias));
  }
  lit *= 0.25;
  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0 || s.z > 1.0) lit = 1.0;
  float sun = max(facing, 0.0) * lit;
  float fill = max(dot(n, normalize(vec3(-0.5, 0.2, -0.6))), 0.0);
  vec3 c = v_color * (0.30 + 0.66 * sun + 0.12 * fill) * u_sky.a;
  float fog = clamp(distance(v_world, u_eye.xyz) / u_eye.w, 0.0, 0.6);
  o = vec4(mix(c, u_sky.rgb, fog), 1.0);
}`;

const FS_DEPTH = /*shader*/ `#version 300 es
precision mediump float;
void main() {}`;

/** Returns null when WebGL2 is not available; the caller then keeps the 2D view. */
export function makeRenderer3(canvas: HTMLCanvasElement): Renderer3 | null {
  const gl = canvas.getContext('webgl2', { antialias: true });
  if (!gl) return null;
  const program = (vs: string, fs: string): WebGLProgram => {
    const prog = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as [number, string][]) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(prog, s);
    }
    // Both programs share one vertex layout; the matrix takes locations 3 to 6.
    ['a_pos', 'a_normal', 'a_color', 'a_m'].forEach((name, i) => gl.bindAttribLocation(prog, i, name));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`link: ${gl.getProgramInfoLog(prog)}`);
    return prog;
  };
  const main = program(VS, FS), depth = program(VS, FS_DEPTH);

  interface Mesh { vao: WebGLVertexArrayObject | null; count: number }
  const upload = (data: Float32Array): Mesh => {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    // A box's color and transform, one each an instance (where in the buffer: see `pass`).
    for (let k = 2; k < 7; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribDivisor(k, 1); }
    return { vao, count: data.length / 6 };
  };
  const box = upload(cube());
  const meshes = new Map<string, Mesh>();

  // Depth-only target the sun renders into.
  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  const at = (prog: WebGLProgram, name: string): WebGLUniformLocation | null => gl.getUniformLocation(prog, name);
  // A frame's boxes in view, and those the sun's box holds (out of view a box can still throw a
  // shadow into it); what is in neither is not drawn. Both lists are used again every frame.
  const shown: Box3[] = [], cast: Box3[] = [];
  // Each box's color and transform, twenty numbers, go into one buffer: those the sun's box holds,
  // then those in view. A run is boxes in a row that ask for the same mesh, drawn in one call
  // (its mesh, its first box in the buffer, how many); the runs from `split` on are the view's.
  // They stand as they are in the buffer while the boxes do and what the camera and the sun take
  // in does (`fresh`; the two matrices they were made for are in `made`): then nothing is sent.
  const instances = gl.createBuffer(), runs: [Mesh, number, number][] = [], made = new Float32Array(32);
  let data = new Float32Array(256 * 20), n = 0, split = 0, fresh = false;
  /*play*/const stats: Stats = { drawn: 0, shadow: 0, culled: 0, bytes: 0, cpu: 0, gpu: -1 };
  let all: boolean | undefined;/*/play*/
  const list = (boxes: Box3[]): void => {
    const from = runs.length;
    for (const b of boxes) {
      const m = (b.mesh && meshes.get(b.mesh)) || box, last = runs[runs.length - 1];
      if (runs.length > from && last[0] === m) last[2]++; else runs.push([m, n, 1]);
      data.set(b.color, n * 20);
      boxMatrix(data, n++ * 20 + 4, b);
    }
  };
  // The backdrop of a scene with `art` (src/art.ts `behind`): one triangle over the whole picture, as far as can be.
  /*far*/let farProgram: WebGLProgram, farAt: WebGLUniformLocation | null, held = 0;
  const backdrop = (f: import('../src/art.ts').Far): void => {
    if (!farProgram) {
      farProgram = program(`#version 300 es
uniform vec4 u_in;
out vec2 v_at;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1); v_at = u_in.xy + vec2(p.x + 1.0, 1.0 - p.y) / 2.0 * u_in.zw; gl_Position = vec4(p, 1.0, 1.0); }`, `#version 300 es
precision mediump float;
in highp vec2 v_at;
uniform sampler2D u_far;
out vec4 color;
void main() { color = texture(u_far, v_at); }`);
      farAt = at(farProgram, 'u_in');
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.useProgram(farProgram);
      gl.uniform1i(at(farProgram, 'u_far'), 1);
    }
    gl.useProgram(farProgram);
    gl.activeTexture(gl.TEXTURE1);
    if (held !== f.n) { held = f.n; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.c); }
    gl.uniform4fv(farAt, f.at);
    gl.bindVertexArray(null);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
  };/*/far*/
  // Boxes are drawn in the order they come, as one call per box would draw them.
  const pass = (from: number, to: number): void => {
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    for (let i = from; i < to; i++) {
      const [m, first, count] = runs[i];
      gl.bindVertexArray(m.vao);
      for (let k = 0; k < 5; k++) gl.vertexAttribPointer(2 + k, k ? 4 : 3, gl.FLOAT, false, 80, first * 80 + k * 16);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, m.count, count);
    }
  };

  return {
    name: 'webgl2',
    /*play*/stats,/*/play*/
    addMesh(name, obj) {
      const mesh = parseObj(obj);
      if (mesh.length) meshes.set(name, upload(mesh));
      fresh = false;
    },
    draw(boxes, eye, target, fovDeg, _, sky, same) {
      /*play*/const began = performance.now();
      stats.bytes = 0;/*/play*/
      const [w, h] = fit(canvas), [e, sun, lightVp, vp] = frameOf(eye, target, fovDeg, w / h);
      if (!same || !fresh || /*play*/all !== stats.all || /*/play*/vp.some((x, i) => x !== made[i]) || lightVp.some((x, i) => x !== made[16 + i])) {
        fresh = true;
        made.set(vp);
        made.set(lightVp, 16);
        /*play*/all = stats.all;
        stats.culled = stats.drawn = stats.shadow = 0;/*/play*/
        const view = planes(vp), lit = planes(lightVp);
        shown.length = cast.length = 0;
        for (const b of boxes) {
          const v = /*play*/stats.all || /*/play*/seen(view, b), s = /*play*/stats.all || /*/play*/seen(lit, b);
          if (v) shown.push(b);
          if (s) cast.push(b);
          /*play*/if (v) stats.drawn++; else if (s) stats.shadow++; else stats.culled++;/*/play*/
        }
        const total = shown.length + cast.length;
        if (total * 20 > data.length) data = new Float32Array(Math.max(total, data.length / 20 * 2) * 20);
        runs.length = n = 0;
        list(cast);
        split = runs.length;
        list(shown);
        gl.bindBuffer(gl.ARRAY_BUFFER, instances);
        if (n) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, n * 20);
        /*play*/stats.bytes = n * 80;/*/play*/
      }
      gl.enable(gl.DEPTH_TEST);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(depth);
      gl.uniformMatrix4fv(at(depth, 'u_vp'), false, lightVp);
      pass(0, split);

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.clearColor(sky[0], sky[1], sky[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(main);
      gl.uniformMatrix4fv(at(main, 'u_vp'), false, vp);
      gl.uniformMatrix4fv(at(main, 'u_light'), false, lightVp);
      gl.uniform4fv(at(main, 'u_eye'), e);
      gl.uniform3fv(at(main, 'u_sun'), sun);
      gl.uniform4fv(at(main, 'u_sky'), sky, 0, 4);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, map);
      gl.uniform1i(at(main, 'u_map'), 0);
      pass(split, runs.length);
      /*far*/if (this.far) backdrop(this.far);/*/far*/
      /*play*/stats.cpu = performance.now() - began;/*/play*/
    },
  };
}
