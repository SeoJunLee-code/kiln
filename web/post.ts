// Post effects for the WebGPU renderer (`sky bloom=`): the part `post`, which a build ships only
// to a game that names it. With it the frame is drawn in a few more passes of the render graph
// (`web/graph.ts`): the main pass writes linear light, not yet tone mapped, into `hdr`; `bright`
// keeps of it what is brighter than 1, at half size; `down2`..`down4` halve that three times;
// `up3`..`up1` bring it back, each adding the level it reaches (a blur that grows with each
// level, after the dual filter of Marius Bjørge, SIGGRAPH 2015); and `tone` adds the glow to the
// light and tone maps the sum into the frame.
//
// The main shader is the renderer's own (`MAIN` in web/gpu.ts) with its two last lines changed,
// so the two cannot drift: metallic-roughness materials leave the tone mapping to `tone`, and
// the plain material, which is not tone mapped, writes its color in linear light with alpha 0,
// which tells `tone` to leave it as it is. So without glow a plain scene looks as it does
// without this part.
//
// WebGPU's types are not declared here, so its objects are `any`.
import type { Kind, Pass } from './graph.ts';

const HDR = 'rgba16float';
const LEVELS = 4;

// What the shader text below does, said here: a build ships that text as written.
//   `fn bright(`: the share of the light above 1, by its brightest channel, from four texels at once (the sampler blends them).
//   `fn down(`: four samples half a texel off the middle on the diagonals: sixteen texels of the level above.
//   `fn up(`: the level below, blended from four samples a texel off, added to this level.
//   `fn tone(`: alpha 1 (metallic-roughness) is tone mapped; alpha 0 (the plain material and the sky) only cut at 1.
const POST = (neutral: string) => `
@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var b: texture_2d<f32>;
@group(0) @binding(2) var s: sampler;
@group(0) @binding(3) var<uniform> glow: vec4f;
struct Out { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: Out;
  o.clip = vec4f(p * 2.0 - 1.0, 0.0, 1.0);
  o.uv = vec2f(p.x, 1.0 - p.y);
  return o;
}
${neutral}
fn four(t: texture_2d<f32>, uv: vec2f, d: f32) -> vec3f {
  let o = d / vec2f(textureDimensions(t));
  return (textureSample(t, s, uv + vec2f(-o.x, -o.y)).rgb + textureSample(t, s, uv + vec2f(o.x, -o.y)).rgb
    + textureSample(t, s, uv + vec2f(-o.x, o.y)).rgb + textureSample(t, s, uv + o).rgb) * 0.25;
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
  let c = h.rgb + textureSample(b, s, f.uv).rgb * glow.x / ${LEVELS}.0;
  return vec4f(pow(mix(min(c, vec3f(1.0)), neutral(c), h.a), vec3f(1.0 / 2.2)), 1.0);
}`;

/** The main shader as `post` draws with it: linear light out, tone mapping left to the pass `tone`. */
export function linearMain(main: string): string {
  const swap = (from: string, to: string): void => {
    if (!main.includes(from)) throw new Error(`post: the main shader no longer has ${from}`);
    main = main.replace(from, to);
  };
  // The metallic-roughness end first: its last line is the same as the plain material's.
  swap('let c = pow(neutral(linear), vec3f(1.0 / 2.2));\n  return vec4f(mix(c, frame.sky.rgb, fog), 1.0);', 'return vec4f(mix(linear, pow(frame.sky.rgb, vec3f(2.2)), fog), 1.0);');
  swap('return vec4f(mix(c, frame.sky.rgb, fog), 1.0);', 'return vec4f(pow(mix(c, frame.sky.rgb, fog), vec3f(2.2)), 0.0);');
  return main;
}

/** The frame's passes with post effects: the renderer's own, the main pass resolving into `hdr`, and the chain after it. */
export function postPasses(passes: Pass[]): Pass[] {
  const out = passes.map((p) => ({ ...p, writes: p.writes.map((t) => (t === 'frame' ? 'hdr' : t)) }));
  out.push({ name: 'bright', reads: ['hdr'], writes: ['d1'] });
  for (let k = 2; k <= LEVELS; k++) out.push({ name: `down${k}`, reads: [`d${k - 1}`], writes: [`d${k}`] });
  for (let k = LEVELS - 1; k >= 1; k--) out.push({ name: `up${k}`, reads: [k === LEVELS - 1 ? `d${LEVELS}` : `u${k + 1}`, `d${k}`], writes: [`u${k}`] });
  out.push({ name: 'tone', reads: ['hdr', 'u1'], writes: ['frame'] });
  return out;
}

/** The textures' kinds with post effects, from the renderer's own for a w x h frame. */
export function postKinds(kinds: Map<string, Kind>, w: number, h: number): Map<string, Kind> {
  const out = new Map(kinds);
  const color = out.get('color')!;
  out.set('color', { ...color, format: HDR });
  out.set('hdr', { w, h, format: HDR, samples: 1 });
  for (let k = 1; k <= LEVELS; k++) {
    const kind = { w: Math.max(1, w >> k), h: Math.max(1, h >> k), format: HDR, samples: 1 };
    out.set(`d${k}`, kind);
    if (k < LEVELS) out.set(`u${k}`, kind);
  }
  return out;
}

/**
 * What the renderer asks of the part. `desc`: its main pipeline's description, whose layout the
 * linear-light pipeline shares, so the frame's and the materials' bind groups serve both.
 * `code`: its main shader. `format`: the frame's.
 */
export function makePost(device: any, desc: any, code: string, format: string) {
  const module = device.createShaderModule({ code: linearMain(code) });
  const shaders = device.createShaderModule({ code: POST(code.match(/fn neutral[^]*?\n}/)![0]) });
  const pipe = (entryPoint: string, target: string): any => device.createRenderPipeline({
    layout: 'auto', vertex: { module: shaders, entryPoint: 'vs' }, fragment: { module: shaders, entryPoint, targets: [{ format: target }] },
  });
  const pipes: Record<string, any> = { bright: pipe('bright', HDR), down: pipe('down', HDR), up: pipe('up', HDR), tone: pipe('tone', format) };
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const glow = device.createBuffer({ size: 16, usage: (globalThis as any).GPUBufferUsage.UNIFORM | (globalThis as any).GPUBufferUsage.COPY_DST });
  const passes = new Map(postPasses([]).map((p) => [p.name, p]));
  return {
    passes: postPasses,
    kinds: postKinds,
    main: device.createRenderPipeline({
      ...desc,
      vertex: { ...desc.vertex, module },
      fragment: { module, entryPoint: 'fs', targets: [{ format: HDR }] },
    }),
    /** The sky as the main pass clears to: in linear light, alpha 0 (not tone mapped). */
    clear: (sky: number[]): number[] => [sky[0] ** 2.2, sky[1] ** 2.2, sky[2] ** 2.2, 0],
    /** Runs the pass `name` if it is one of this part's; `into` is the frame's target, `strength` the glow's. */
    run(name: string, encoder: any, tex: Map<string, any>, into: any, timestampWrites: any, strength: number): boolean {
      const p = passes.get(name);
      if (!p) return false;
      const kind = name.replace(/\d/, ''), pipeline = pipes[kind];
      if (kind === 'tone') device.queue.writeBuffer(glow, 0, new Float32Array([strength, 0, 0, 0]));
      const views = p.reads.map((t) => tex.get(t).createView());
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: (p.writes[0] === 'frame' ? into : tex.get(p.writes[0])).createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
        timestampWrites,
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          ...views.map((resource: any, i: number) => ({ binding: i, resource })),
          { binding: 2, resource: sampler },
          ...(kind === 'tone' ? [{ binding: 3, resource: { buffer: glow } }] : []),
        ],
      }));
      pass.draw(3);
      pass.end();
      return true;
    },
  };
}

export type Post = ReturnType<typeof makePost>;
