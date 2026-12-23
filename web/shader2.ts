// Shaders in the 2D view, a part (`shaders`). The player draws on a 2D canvas, which has no shaders, so what has one goes
// by way of a WebGL2 canvas that is on no page: the entity is drawn as it always is, but on a sheet (`plain`), the sheet is
// the shader's TEXTURE, and what the GPU makes of it is drawn on the view in the entity's place and turn. So a shader
// works on anything the engine draws (a picture, a frame of a sheet, a box with a letter, a round thing), and one that
// changes nothing gives the very pixels that were there. All of a frame go on one sheet, sent once. A shader that reads the
// screen, or is for the whole view, gets the view as drawn so far.
import { named, unpacked } from '../src/shader.ts';
import type { Shader, Stage } from '../src/shader.ts';
import type { World } from '../src/world.ts';
import { drop, say, timeOf, useOf, wholes } from './shaderfiles.ts';
import type { Use } from './shaderfiles.ts';

/** The largest side of a thing on the sheet, and the most work a frame's shaders may be: operations a pixel times pixels. Above it they are drawn smaller. */
const SIDE = 2048;
export const WORK = 2e10;
/** Rows and columns of the net a shader with a vertex() bends. */
const NET = 24;

/** A stage's text with its uniforms: declared, and read out of `k_p` by `given()`, in GLSL. */
export function staged(sh: Shader, stage: Stage): string {
  const nums = sh.uniforms.filter((u) => !u.tex);
  return /*shader*/ `uniform vec4 k_p[${Math.max(nums.length, 1)}];
${nums.map((u) => `${u.type} ${named('K', u.name)};`).join('\n')}
${sh.uniforms.filter((u) => u.tex).map((u) => `uniform sampler2D ${named('T', u.name)};`).join('\n')}
${sh.glsl[stage]}
void given() { BCUT = false; ${nums.map((u, i) => `${named('K', u.name)} = ${unpacked(u, `k_p[${i}]`, false)};`).join(' ')} }`;
}
const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
/** A shader's varyings, out of the vertex stage or into the fragment stage. */
export const passed = (sh: Shader, how: 'in' | 'out'): string => sh.varyings.map((v) => `${how} ${v.type} ${named('V', v.name)};`).join('\n');

// `k_cell`: the shader's place on the sheet (pixels, y down). `k_box`: where the entity's box begins in it, and the pixels of
// a unit. `k_size`: the box in units, then the view in the page's pixels. `k_at`: the box's middle on the view (0..1), and its turn
// (cos, sin). `k_px`: one pixel of the picture in UV, then the view's pixels of a unit, and 1 for a screen whose first row is at the bottom. `k_to`: the sheet's size, then 1 for the whole view.
const COMMON = `uniform vec4 k_cell, k_box, k_size, k_at, k_px;\nuniform vec3 k_to;\nuniform float k_time;`;
export const vertexText = (sh: Shader): string => /*shader*/ `${HEAD}${COMMON}
layout(location = 0) in vec2 a;
out vec2 k_uv, k_pos;
out vec4 k_col;
${passed(sh, 'out')}
${staged(sh, 'vertex')}
void main() {
  given();
  BTIME = k_time;
  ${sh.vertex ? 'BSIZE = k_size.xy; BUV = (a * k_cell.zw - k_box.xy) / (k_size.xy * k_box.zw); BVERTEX = (BUV - 0.5) * k_size.xy; BCOLOR = vec4(1.0);\n  Fvertex();\n  k_uv = BUV; k_pos = BVERTEX; k_col = BCOLOR;' : 'k_uv = (a * k_cell.zw - k_box.xy) / (k_size.xy * k_box.zw); k_pos = (k_uv - 0.5) * k_size.xy; k_col = vec4(1.0);'}
  vec2 p = (k_cell.xy + k_box.xy + (k_pos + k_size.xy * 0.5) * k_box.zw) / k_to.xy;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}`;
export const fragmentText = (sh: Shader): string => /*shader*/ `${HEAD}${COMMON}
in vec2 k_uv, k_pos;
in vec4 k_col;
uniform sampler2D k_image, k_screen;
out vec4 k_o;
${passed(sh, 'in')}
vec4 whole(vec4 c) { return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 SCREEN(vec2 uv) { return whole(textureLod(k_screen, k_px.w > 0.0 ? vec2(uv.x, 1.0 - uv.y) : uv, 0.0)); }
vec4 IMAGE(vec2 uv) {
  if (k_to.z > 0.0) return SCREEN(uv);
  vec2 p = uv * k_size.xy * k_box.zw + k_box.xy;
  if (any(lessThan(p, vec2(0.0))) || any(greaterThan(p, k_cell.zw))) return vec4(0.0);
  return whole(textureLod(k_image, (k_cell.xy + p) / k_to.xy, 0.0));
}
${staged(sh, 'fragment')}
void main() {
  given();
  BTIME = k_time; BUV = k_uv; BVERTEX = k_pos; BSIZE = k_size.xy; BTEXTURE_PIXEL_SIZE = k_px.xy; BSCREEN_PIXEL_SIZE = 1.0 / k_size.zw;
  BSCREEN_UV = k_at.xy + vec2(k_pos.x * k_at.z - k_pos.y * k_at.w, k_pos.x * k_at.w + k_pos.y * k_at.z) * k_px.z / k_size.zw;
  BFRAGCOORD = vec4(BSCREEN_UV * k_size.zw, 0.0, 1.0);
  BCOLOR = k_col * IMAGE(BUV);
  ${sh.glsl.fragment.includes('void Ffragment(') ? 'Ffragment();' : ''}
  if (BCUT) discard;
  float al = clamp(BCOLOR.a, 0.0, 1.0);
  k_o = vec4(clamp(BCOLOR.rgb, 0.0, 1.0) * al, al);
}`;

/** A linked program, or why there is none. */
export function link(gl: WebGL2RenderingContext, vs: string, fs: string, names: string[] = []): WebGLProgram | string {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as [number, string][]) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(prog, s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return `the GPU's compiler: ${gl.getShaderInfoLog(s) || 'context lost'}`;
  }
  names.forEach((n, i) => gl.bindAttribLocation(prog, i, n));
  gl.linkProgram(prog);
  return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : `the GPU's linker: ${gl.getProgramInfoLog(prog) || 'context lost'}`;
}

/** What one drawing of a canvas_item shader is given, as `vertexText` says. */
export interface Place { cell: number[]; box: number[]; size: number[]; at: number[]; px: number[]; to: number[]; time: number }
/** Draws canvas_item shaders with a WebGL2 context: the player's own sheet, or the 3D view's canvas (web/shader3.ts). */
export function painter(gl: WebGL2RenderingContext) {
  interface Made { prog: WebGLProgram; at: Map<string, WebGLUniformLocation | null> }
  const progs = new Map<Shader, Made | null>(), images = new Map<HTMLCanvasElement, WebGLTexture>(), samplers = new Map<string, WebGLSampler>();
  const net = (n: number): [WebGLVertexArrayObject, number] => {
    const out: number[] = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) out.push((x + i) / n, (y + j) / n);
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return [vao, out.length / 2];
  };
  const flat = net(1);
  let bent: typeof flat | undefined;
  /** A texture that takes a canvas whole (`sent`), its light times its alpha so that edges blend cleanly. */
  const sheet = (): WebGLTexture => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return t;
  };
  const sent = (t: WebGLTexture, c: HTMLCanvasElement, mixed: boolean): void => {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, mixed);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c);
  };
  const stand = [255, 0].map((v) => { const t = sheet(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([v, v, v, 255])); return t; });
  /** A shader's own textures, on the units from `unit` on. */
  const textures = (u: Use, unit: number, at: (name: string) => WebGLUniformLocation | null): void => {
    u.sh.uniforms.filter((x) => x.tex).forEach((x, i) => {
      const c = u.pictures[i], how = `${x.tex!.repeat} ${x.tex!.nearest}`;
      let s = samplers.get(how);
      if (!s) {
        samplers.set(how, (s = gl.createSampler()!));
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.samplerParameteri(s, k, x.tex!.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.samplerParameteri(s, k, x.tex!.nearest ? gl.NEAREST : gl.LINEAR);
      }
      gl.activeTexture(gl.TEXTURE0 + unit + i);
      let t = c ? images.get(c) : stand[+x.tex!.black];
      if (!t) { images.set(c!, (t = sheet())); sent(t, c!, false); }
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.bindSampler(unit + i, s);
      gl.uniform1i(at(named('T', x.name)), unit + i);
    });
  };
  const free = (u: Use, unit: number): void => u.pictures.forEach((_, i) => gl.bindSampler(unit + i, null));
  return {
    sheet, sent, textures, free,
    /** Draws; false when the GPU would not have the shader (which is then said and given up). `image`: TEXTURE, `screen`: the view so far. */
    paint(u: Use, p: Place, image: WebGLTexture | null, screen: WebGLTexture | null): boolean {
      let made = progs.get(u.sh);
      if (made === undefined) {
        const prog = link(gl, vertexText(u.sh), fragmentText(u.sh));
        progs.set(u.sh, (made = typeof prog === 'string' ? null : { prog, at: new Map() }));
        if (!made) drop(u.sh, prog as string);
      }
      if (!made) return false;
      const m = made, at = (name: string): WebGLUniformLocation | null => { let l = m.at.get(name); if (l === undefined) m.at.set(name, (l = gl.getUniformLocation(m.prog, name))); return l; };
      gl.useProgram(m.prog);
      gl.uniform4fv(at('k_cell'), p.cell);
      gl.uniform4fv(at('k_box'), p.box);
      gl.uniform4fv(at('k_size'), p.size);
      gl.uniform4fv(at('k_at'), p.at);
      gl.uniform4fv(at('k_px'), p.px);
      gl.uniform3fv(at('k_to'), p.to);
      gl.uniform1f(at('k_time'), p.time);
      gl.uniform4fv(at('k_p'), u.p);
      for (const [k, t] of [image, screen].entries()) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t ?? stand[1]); gl.bindSampler(k, null); }
      gl.uniform1i(at('k_image'), 0);
      gl.uniform1i(at('k_screen'), 1);
      textures(u, 2, at);
      const [vao, n] = u.sh.vertex ? (bent ??= net(NET)) : flat;
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, n);
      free(u, 2);
      return true;
    },
  };
}
/** The whole view as a place: `w` x `h` pixels of `cw` x `ch` of the page's, drawn into the corner of a sheet of `to`. */
export const everywhere = (w: number, h: number, cw: number, ch: number, to: number[], time: number): Place => {
  const u = Math.min(cw, ch) / 12, k = w / cw;
  return { cell: [0, 0, w, h], box: [0, 0, u * k, (u * h) / ch], size: [cw / u, ch / u, cw, ch], at: [0.5, 0.5, 1, 0], px: [1 / cw, 1 / ch, u, 0], to: [...to, 1], time };
};
/** What share of their pixels, each way, shaders of so much work are drawn at. */
export const share = (work: number): number => Math.min(1, Math.max(0.125, Math.sqrt(WORK / Math.max(work, 1))));

export interface Hooks {
  world: World; g: CanvasRenderingContext2D; dpr: number; cw: number; ch: number;
  /** It draws only what is pinned over a 3D view. */
  hud: boolean;
  /** For a frame between two ticks (see `draw` in web/player.ts). */
  along: number;
  rect: (id: number) => number[];
  /** Another canvas for the player to draw on. */
  on: (g: CanvasRenderingContext2D) => void;
  /** Draws what of the world is still to come under the pinned things (tiles, particles). */
  under: () => void;
  /** The size of the picture an entity shows, in its own pixels, if it shows one. */
  image: (id: number) => number[] | undefined;
}

let none = false;
export function makeShader2() {
  const out = document.createElement('canvas');
  let plain = document.createElement('canvas'), s = plain.getContext('2d')!;
  let gl: WebGL2RenderingContext | null = null, brush: ReturnType<typeof painter> | null = null, asked = false, sheet: WebGLTexture | null = null, view: WebGLTexture | null = null;
  /** The GPU, asked for when a shader is first to be drawn: a game without one never does. */
  const ready = (): boolean => {
    if (!asked) {
      asked = true;
      gl = out.getContext('webgl2', { antialias: false, premultipliedAlpha: true });
      if (gl) brush = painter(gl); else { none = true; say('shaders need WebGL2, which this browser has not: the game is drawn without them'); }
    }
    return !!gl;
  };
  // A GPU that gives up on a shader takes the context with it: what is drawn from then on is plain.
  out.addEventListener('webglcontextlost', () => { gl = brush = null; say('the GPU was lost while it drew shaders: the game is drawn without them'); });
  interface Cell { id: number; use: Use; k: number; x: number; y: number; w: number; h: number; ox: number; oy: number; r: number[]; turned: boolean }
  let page = new Map<number, Cell>(), mode: '' | 'plain' | 'pass' | 'paint' = '', h: Hooks;

  /** Room on the sheet for what shaders draw: it only grows. */
  const room = (w: number, hh: number): void => {
    const [a, b] = [Math.max(out.width, w), Math.max(out.height, hh)];
    if (out.width !== a || out.height !== b) { out.width = plain.width = a; out.height = plain.height = b; }
  };
  /** Where an entity goes on the sheet: its box and what it grows by, on whole pixels of the view, so that nothing is blurred. */
  const cellOf = (id: number, use: Use, scale: number): Cell => {
    const r = h.rect(id), [x, y, w, hh, u, deg] = r, grow = use.grow * u, k = h.dpr * Math.min(scale, (SIDE - 4) / Math.max(w + 2 * grow, hh + 2 * grow, 1) / h.dpr), turned = deg % 360 !== 0;
    const ox = turned ? 0 : Math.floor((x - grow) * k), oy = turned ? 0 : Math.floor((y - grow) * k);
    return { id, use, k, x: 0, y: 0, ox, oy, r, turned, w: turned ? Math.ceil((w + 2 * grow) * k) : Math.ceil((x + w + grow) * k) - ox, h: turned ? Math.ceil((hh + 2 * grow) * k) : Math.ceil((y + hh + grow) * k) - oy };
  };
  /** Whether an entity shows a picture of another site, which the GPU may not be handed: it is drawn plain, and that is said once. */
  const told = new Set<string>(), far = (id: number, u: Use): boolean => {
    const im = (h.world.get(id, 'sprite')?.image as string) ?? '';
    if (!/^https?:/i.test(im) || new URL(im).origin === location.origin) return false;
    if (!told.has(im)) { told.add(im); say(`shader ${u.sh.file}: not on '${h.world.names[id]}', whose picture is on another site (${im}): put the file beside the scene`); }
    return true;
  };
  /** Hands a canvas to the GPU. One that holds a picture of another site may not be read: then the shaders that wanted it are given up. */
  const sent = (t: WebGLTexture, c: HTMLCanvasElement, by: Use[]): boolean => {
    try { brush!.sent(t, c, true); return true; } catch {
      for (const u of by) drop(u.sh, 'what it is on has a picture of another site, which that site does not lend to the GPU: put the file beside the scene');
      if (c === plain) { plain = document.createElement('canvas'); s = plain.getContext('2d')!; plain.width = out.width; plain.height = out.height; }
      return false;
    }
  };
  const whole = (): void => {
    for (const use of wholes(h.world)) {
      if (!gl || !brush) return;
      const W = h.g.canvas.width, H = h.g.canvas.height, k = share(use.sh.cost * W * H), w = Math.ceil(W * k), hh = Math.ceil(H * k);
      room(w, hh);
      if (!sent((view ??= brush.sheet()), h.g.canvas, [use])) continue;
      gl.viewport(0, 0, out.width, out.height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!brush.paint(use, everywhere(w, hh, h.cw, h.ch, [out.width, out.height], timeOf(h.world, h.along)), null, view)) continue;
      h.g.save();
      h.g.setTransform(1, 0, 0, 1, 0, 0);
      h.g.globalAlpha = 1;
      if (use.sh.modes.has('blend_add')) h.g.globalCompositeOperation = 'lighter';
      h.g.drawImage(out, 0, 0, w, hh, 0, 0, W, H);
      h.g.restore();
    }
  };

  const self = {
    /** That the world's own part of the view is drawn already, shaders for the whole of it too. */
    done: false,
    /** Whether the game's shaders are drawn at all: not in a browser without WebGL2. */
    works: (): boolean => !none,
    /**
     * The entities to draw, in the order `list` has, with those that have a shader first drawn plain on the sheet (the
     * player's drawing goes there meanwhile: `on`) and then put in their place by `drawn`.
     */
    *order(list: number[][], hooks: Hooks): Generator<number[]> {
      h = hooks;
      self.done = false;
      mode = '';
      page = new Map();
      const uses = new Map<number, Use>(), all = h.hud ? [] : wholes(h.world);
      for (const [, id] of list) { const u = useOf(h.world, id); if (u?.sh.kind === 'canvas_item' && !far(id, u)) uses.set(id, u); }
      if ((!uses.size && !all.length) || !ready()) return yield* list;
      let work = 0;
      for (const [id, u] of uses) { const [, , w, hh] = h.rect(id); work += u.sh.cost * Math.min(w * hh, 4 * h.cw * h.ch) * h.dpr ** 2; }
      const scale = share(work), alone = (u: Use): boolean => u.sh.reads.has('SCREEN_TEXTURE');
      for (let i = 0; i < list.length; i++) {
        const [far, id] = list[i], use = uses.get(id);
        // Pinned things are the screen's own: the whole view's shaders come before them.
        if (far >= 3 && !self.done && all.length) { self.done = true; h.under(); whole(); }
        if (!use || !gl || !brush) { mode = ''; yield list[i]; continue; }
        if (!page.has(id)) {
          // The player draws what is under this one first (its tiles come with the first thing that is over them).
          if (alone(use)) { mode = 'pass'; yield list[i]; }
          page = new Map();
          let x = 0, y = 0, row = 0, wide = 0;
          for (let j = i; j < list.length && (j === i || !alone(use)); j++) {
            const n = list[j][1], u = uses.get(n);
            if (!u || (j > i && alone(u))) continue;
            const c = cellOf(n, u, scale);
            if (c.w < 1 || c.h < 1) continue;
            if (x + c.w > SIDE) { x = 0; y += row + 1; row = 0; }
            if (y + c.h > SIDE) break;
            c.x = x; c.y = y;
            x += c.w + 1; row = Math.max(row, c.h); wide = Math.max(wide, x);
            page.set(n, c);
          }
          room(wide, y + row);
          s.setTransform(1, 0, 0, 1, 0, 0);
          s.clearRect(0, 0, plain.width, plain.height);
          for (const c of page.values()) {
            const [bx, by, bw, bh, u, deg] = c.r, grow = c.use.grow * u;
            s.save();
            s.beginPath();
            s.rect(c.x, c.y, c.w, c.h);
            s.clip();
            s.translate(c.x, c.y);
            // Its turn is taken back: a shader's UV goes with the box, and the turn comes when it is put in place.
            if (c.turned) { s.scale(c.k, c.k); s.translate(grow + bw / 2, grow + bh / 2); s.rotate((-deg * Math.PI) / 180); s.translate(-bx - bw / 2, -by - bh / 2); } else { s.translate(-c.ox, -c.oy); s.scale(c.k, c.k); }
            h.on(s);
            mode = 'plain';
            yield [-1, c.id];
            h.on(h.g);
            s.restore();
          }
          if (!gl || !brush) { mode = ''; yield list[i]; continue; }
          if (!sent((sheet ??= brush.sheet()), plain, [...page.values()].map((c) => c.use)) || (alone(use) && !sent((view ??= brush.sheet()), h.g.canvas, [use]))) page.clear();
          gl.viewport(0, 0, out.width, out.height);
          gl.disable(gl.SCISSOR_TEST);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.enable(gl.SCISSOR_TEST);
          const time = timeOf(h.world, h.along);
          for (const c of page.values()) {
            const [bx, by, bw, bh, u, deg] = c.r, grow = c.use.grow * u, a = (deg * Math.PI) / 180, own = h.image(c.id) ?? [(bw / u) * 32, (bh / u) * 32];
            gl.scissor(c.x, out.height - c.y - c.h, c.w, c.h);
            const place: Place = {
              cell: [c.x, c.y, c.w, c.h], box: [c.turned ? grow * c.k : bx * c.k - c.ox, c.turned ? grow * c.k : by * c.k - c.oy, u * c.k, u * c.k], size: [bw / u, bh / u, h.cw, h.ch],
              at: [(bx + bw / 2) / h.cw, (by + bh / 2) / h.ch, Math.cos(a), Math.sin(a)], px: [1 / own[0], 1 / own[1], u, 0], to: [out.width, out.height, 0], time,
            };
            if (!brush.paint(c.use, place, sheet, view)) page.delete(c.id);
          }
        }
        mode = 'paint';
        yield list[i];
      }
      mode = '';
      if (!self.done && all.length) { self.done = true; h.under(); whole(); }
    },
    /** Whether the player leaves this entity to the shader: it is put in its place here, or its turn has not come. */
    drawn(id: number): boolean {
      if (mode === 'pass') return true;
      const c = mode === 'paint' && page.get(id);
      if (!c) return false;
      const g = h.g, [x, y, w, hh, u, deg] = c.r, grow = c.use.grow * u;
      g.save();
      g.globalAlpha = 1;
      if (c.use.sh.modes.has('blend_add')) g.globalCompositeOperation = 'lighter';
      if (c.turned) { g.translate(x + w / 2, y + hh / 2); g.rotate((deg * Math.PI) / 180); g.drawImage(out, c.x, c.y, c.w, c.h, -w / 2 - grow, -hh / 2 - grow, c.w / c.k, c.h / c.k); } else {
        g.setTransform(h.dpr / c.k, 0, 0, h.dpr / c.k, 0, 0);
        g.drawImage(out, c.x, c.y, c.w, c.h, c.ox, c.oy, c.w, c.h);
      }
      g.restore();
      return true;
    },
  };
  return self;
}
