// Words and pictures in a 3D scene, drawn (the part `sign`): src/sign.ts says where each stands, this makes its texture and
// draws it as two triangles after everything solid, the farthest first, in either renderer. Both take the same pixels (every
// level of a texture is made here, by a 2D canvas) and the same corners, and mix them the same way, so the picture is one.
//
// They write depth, so that fog, focus and temporal upscaling take them for what they are; they cast no shadow. The colours
// are premultiplied: what is drawn is texture * `mul` + `add` * its alpha, less light and the haze of its distance.
import { ONE } from '../src/fx.ts';
import { corners, LETTER, light, LINE, signs, wideOf } from '../src/sign.ts';
import type { Cam, Sign, Stand } from '../src/sign.ts';
/*ui*/import { face } from '../src/ui.ts';/*/ui*/
/*net*/import { hides } from '../src/view2.ts';/*/net*/
import type { World } from '../src/world.ts';
import type { Lamp } from './mesh.ts';

/** A texture: its levels, largest first, each half the one before; a renderer keeps what it made of them in `gpu`. */
export interface Pic { levels: HTMLCanvasElement[]; used: number; free?: () => void; gpu?: any }
/** What to draw: runs of six corners in one buffer (FLOATS numbers a corner), each with its texture. */
export interface Quads { data: Float32Array; pics: Pic[] }
/** A corner: x y z (y up), u v, what the texture is multiplied by (r g b a), what is added in its shape (r g b). */
export const FLOATS = 12;

// Pixels a letter's height takes in its texture, and the widest a texture gets.
const PX = 96, WIDEST = 2048;

/** The levels under a canvas, down to one pixel. */
function levels(top: HTMLCanvasElement): HTMLCanvasElement[] {
  const out = [top];
  for (let c = top; c.width > 1 || c.height > 1;) {
    const n = document.createElement('canvas'), g = n.getContext('2d')!;
    n.width = Math.max(1, c.width >> 1);
    n.height = Math.max(1, c.height >> 1);
    g.imageSmoothingQuality = 'medium';
    g.drawImage(c, 0, 0, n.width, n.height);
    out.push(c = n);
  }
  return out;
}

/** What there is to draw of a world, from one frame to the next. `rgb`: a CSS colour's numbers; `image`: a file's picture, null until it is there. */
export function makeSigns(rgb: (css: string) => number[], image: (path: string) => HTMLImageElement | null) {
  const pics = new Map<unknown, Pic>(), pen = document.createElement('canvas').getContext('2d')!;
  let frame = 0, was: unknown[] = [], n = 0;
  const kept = (key: unknown, make: () => HTMLCanvasElement): Pic => {
    let p = pics.get(key);
    if (!p) pics.set(key, (p = { levels: levels(make()), used: 0 }));
    p.used = frame;
    return p;
  };
  const font = (id: number, w: World, px: number): string => `600 ${px}px ${/*ui*/face(w, id) + /*/ui*/''}ui-monospace, Consolas, monospace`;
  const words = (s: Sign, w: World): Pic => {
    const f = font(s.id, w, 1), key = [s.lines!.join('\n'), s.ink, s.rim, f].join('\n');
    return kept(key, () => {
      const across = s.w / s.em, px = Math.min(PX, WIDEST / (across + 0.4)), c = document.createElement('canvas'), g = c.getContext('2d')!;
      // A border of a fifth of a letter holds the rim (`grown` makes room for it in the scene).
      c.width = Math.ceil((across + 0.4) * px);
      c.height = Math.ceil((s.lines!.length * LINE + 0.4) * px);
      g.font = font(s.id, w, px);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = px * 0.2;
      g.strokeStyle = light(rgb(s.ink)) > 0.35 ? '#14161a' : '#f4f6fa';
      g.fillStyle = s.ink;
      for (const draw of s.rim ? ['strokeText', 'fillText'] as const : ['fillText'] as const) s.lines!.forEach((t, i) => g[draw](t, c.width / 2, (0.2 + (i + 0.5) * LINE) * px));
      return c;
    });
  };
  const picture = (path: string): Pic => {
    const im = image(path)!;
    return kept(im, () => {
      const c = document.createElement('canvas'), big = Math.max(im.naturalWidth, im.naturalHeight);
      // One drawn in lines (SVG) has no pixels of its own: it is made large enough to stand near.
      const k = Math.min(/\.svg([?#]|$)/i.test(path) ? 1024 / big : 1, WIDEST / big);
      c.width = Math.max(1, Math.round(im.naturalWidth * k));
      c.height = Math.max(1, Math.round(im.naturalHeight * k));
      c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
      return c;
    });
  };
  /**
   * This frame's, and a number that is another when anything of them is. `eye` and the rest are as web/view3.ts gives them to
   * the renderer: the camera (its last number is how far the fog is), the sky, the lamps the renderer lights with. `me`: in a network game, whose page it is.
   */
  const make = (w: World, cam: Cam, stand: (id: number) => Stand, eye: number[], sky: number[], lamps: Lamp[], me?: number): [Quads, number] => {
    frame++;
    const all = signs(w, cam, stand, (t, id) => { pen.font = font(id, w, 100); return t ? pen.measureText(t).width / 100 : 0; }, rgb, (f) => !!image(f))/*net*/.filter((s) => !s.lines || !hides(w, s.id, me))/*/net*/;
    const far = (s: Sign): number => Math.hypot(s.c[0] - eye[0], s.c[1] - eye[1], s.c[2] - eye[2]), out: Quads = { data: new Float32Array(all.length * 6 * FLOATS), pics: [] };
    all.sort((a, b) => far(b) - far(a) || a.id - b.id);
    let at = 0;
    for (const s of all) {
      const pic = s.image ? picture(s.image) : words(s, w), haze = Math.min(far(s) / eye[3], 0.6);
      let lit = [1, 1, 1], alpha = 1;
      if (s.image) {
        // A picture has the day's light, and what the lamps add at its middle (as far as they reach).
        lit = lit.map((_, i) => Math.min(1, sky[3] + lamps.reduce((sum, l) => sum + l.color[i] * Math.max(0, 1 - ((l.p[0] - s.c[0]) ** 2 + (l.p[1] - s.c[1]) ** 2 + (l.p[2] - s.c[2]) ** 2) / l.range ** 2) ** 2, 0)));
        /*alpha*/alpha = ((w.get(s.id, 'sprite')!.alpha as number) ?? 100) / 100;/*/alpha*/
      } else { s.w += 0.4 * s.em; s.h += 0.4 * s.em; }
      const [l, t, r, b] = s.part, p = corners(s), uv = [[l, t], [r, t], [r, b], [l, b]];
      for (const k of [0, 1, 2, 0, 2, 3]) { out.data.set([p[k][0], -p[k][1], p[k][2], ...uv[k], ...lit.map((v) => v * (1 - haze)), alpha, sky[0] * haze, sky[1] * haze, sky[2] * haze], at); at += FLOATS; }
      out.pics.push(pic);
    }
    for (const [key, p] of pics) if (p.used !== frame && pics.size > 64) { p.free?.(); pics.delete(key); }
    const now = [...out.pics, ...out.data];
    if (now.length !== was.length || now.some((v, i) => v !== was[i])) { was = now; n++; }
    return [out, n];
  };
  return { make };
}

/** They are drawn by WebGL2: into the frame's picture, once it holds everything solid. `vp`: the camera's matrix. */
export function signsGl(gl: WebGL2RenderingContext): (q: Quads, vp: Float32Array) => void {
  const prog = gl.createProgram()!, vao = gl.createVertexArray(), buffer = gl.createBuffer();
  for (const [type, src] of [[gl.VERTEX_SHADER, /*shader*/ `#version 300 es
in vec3 a_pos;
in vec2 a_uv;
in vec4 a_mul;
in vec3 a_add;
uniform mat4 u_vp;
out vec2 v_uv;
out vec4 v_mul;
out vec3 v_add;
void main() {
  v_uv = a_uv;
  v_mul = a_mul;
  v_add = a_add;
  gl_Position = u_vp * vec4(a_pos, 1.0);
}`], [gl.FRAGMENT_SHADER, /*shader*/ `#version 300 es
precision highp float;
in vec2 v_uv;
in vec4 v_mul;
in vec3 v_add;
uniform sampler2D u_tex;
out vec4 o;
void main() {
  vec4 t = texture(u_tex, v_uv) * v_mul.a;
  if (t.a < 0.02) discard;
  o = vec4(t.rgb * v_mul.rgb + v_add * t.a, t.a);
}`]] as [number, string][]) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  }
  ['a_pos', 'a_uv', 'a_mul', 'a_add'].forEach((name, i) => gl.bindAttribLocation(prog, i, name));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`sign: ${gl.getProgramInfoLog(prog)}`);
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  [[3, 0], [2, 3], [4, 5], [3, 9]].forEach(([size, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, FLOATS * 4, at * 4); });
  const finer = gl.getExtension('EXT_texture_filter_anisotropic');
  const texture = (p: Pic): WebGLTexture => p.gpu ??= (() => {
    const t = gl.createTexture()!, T = gl.TEXTURE_2D;
    gl.bindTexture(T, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    p.levels.forEach((c, i) => gl.texImage2D(T, i, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (finer) gl.texParameterf(T, finer.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    p.free = () => gl.deleteTexture(t);
    return t;
  })();
  return ({ data, pics }, vp) => {
    if (!pics.length) return;
    gl.useProgram(prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'u_vp'), false, vp);
    gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    pics.forEach((p, i) => { gl.bindTexture(gl.TEXTURE_2D, texture(p)); gl.drawArrays(gl.TRIANGLES, i * 6, 6); });
    gl.disable(gl.BLEND);
  };
}

/**
 * They are drawn by WebGPU, into the main pass, the frame's bind group set. `frame`: that group's layout; `desc`: the main
 * pipeline's description, for its depth and samples. With post effects (`hdr`, as web/sky.ts) the target is linear light,
 * whose alpha says it is to be tone mapped: these are not, as plain boxes are not; its other targets stay as they are.
 */
export function signsGpu(device: any, desc: any, frame: any, format: string): (q: Quads, pass: any, hdr?: { extra: string[] }) => void {
  const USAGE = (globalThis as any).GPUBufferUsage, TEX = (globalThis as any).GPUTextureUsage, made: Record<string, any> = {};
  const module = device.createShaderModule({ code: /*shader*/ `
struct Frame { vp: mat4x4f, light: array<mat4x4f, 4>, eye: vec4f, sun: vec4f, sky: vec4f, count: vec4f };
@group(0) @binding(0) var<uniform> frame: Frame;
@group(1) @binding(0) var pic: texture_2d<f32>;
@group(1) @binding(1) var smooth_: sampler;
override hdr = false;
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) mul: vec4f, @location(2) add: vec3f };
@vertex fn vs(@location(0) pos: vec3f, @location(1) uv: vec2f, @location(2) mul: vec4f, @location(3) add: vec3f) -> Out {
  var o: Out;
  o.clip = frame.vp * vec4f(pos, 1.0);
  o.clip += vec4f(frame.count.zw * o.clip.w, 0.0, 0.0);
  o.uv = uv;
  o.mul = mul;
  o.add = add;
  return o;
}
@fragment fn fs(f: Out) -> @location(0) vec4f {
  let t = textureSample(pic, smooth_, f.uv) * f.mul.a;
  if (t.a < 0.02) { discard; }
  let c = t.rgb * f.mul.rgb + f.add * t.a;
  if (hdr) { return vec4f(pow(c / t.a, vec3f(2.2)) * t.a, t.a); }
  return vec4f(c, t.a);
}` });
  const group = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 2, texture: {} }, { binding: 1, visibility: 2, sampler: {} }] });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [frame, group] });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
  const texture = (p: Pic): any => p.gpu ??= (() => {
    const t = device.createTexture({ size: [p.levels[0].width, p.levels[0].height], format: 'rgba8unorm', mipLevelCount: p.levels.length, usage: TEX.TEXTURE_BINDING | TEX.COPY_DST | TEX.RENDER_ATTACHMENT });
    p.levels.forEach((source, mipLevel) => device.queue.copyExternalImageToTexture({ source }, { texture: t, mipLevel, premultipliedAlpha: true }, [source.width, source.height]));
    p.free = () => t.destroy();
    return device.createBindGroup({ layout: group, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: sampler }] });
  })();
  let buffer: any;
  return ({ data, pics }, pass, hdr) => {
    if (!pics.length) return;
    if (!buffer || buffer.size < data.byteLength) { buffer?.destroy(); buffer = device.createBuffer({ size: data.byteLength * 2, usage: USAGE.VERTEX | USAGE.COPY_DST }); }
    device.queue.writeBuffer(buffer, 0, data);
    const target = hdr ? 'rgba16float' : format, more = hdr?.extra ?? [];
    pass.setPipeline(made[target + more] ??= device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: FLOATS * 4, attributes: [[3, 0], [2, 3], [4, 5], [3, 9]].map(([n, at], shaderLocation) => ({ shaderLocation, offset: at * 4, format: `float32x${n}` })) }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: target, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: hdr ? 'one-minus-src-alpha' : 'one' } } }, ...more.map((f) => ({ format: f, writeMask: 0 }))], constants: { hdr: +!!hdr } },
      depthStencil: { format: desc.depthStencil.format, depthWriteEnabled: true, depthCompare: 'less' },
      multisample: desc.multisample,
    }));
    pass.setVertexBuffer(0, buffer);
    pics.forEach((p, i) => { pass.setBindGroup(1, texture(p)); pass.draw(6, 1, i * 6); });
  };
}
