// The environment map as the backdrop (`sky env`): the part `env`, which a build ships only to a
// game whose sky names a map. Where nothing was drawn, the main pass then shows the map, as
// sharp as its first row, instead of the sky color. It is a triangle over the whole screen at
// the far plane, drawn after everything else, so only pixels still at the cleared depth take it.
//
// The direction a pixel looks in comes from the rows of the view-projection matrix, without
// inverting it: a direction d lands on screen at (x, y) where row0.d = x row3.d and row1.d = y
// row3.d, so d is along the cross product of those two planes' normals, on the side in front.
//
// WebGPU's types are not declared here, so its objects are `any`.

/** The backdrop's shader, using the main shader's own environment lookup (`fn env` in web/gpu.ts). */
export const backdrop = (main: string): string => `
struct Frame { vp: mat4x4f };
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(3) var envMap: texture_2d<f32>;
@group(0) @binding(4) var envSampler: sampler;
const PI = 3.14159265;
override hdr = false;
struct Out { @builtin(position) clip: vec4f, @location(0) at: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: Out;
  o.clip = vec4f(p, 1.0, 1.0);
  o.at = p;
  return o;
}
${main.match(/fn env\([^]*?\n}/)![0]}
fn row(i: u32) -> vec3f { return vec3f(frame.vp[0][i], frame.vp[1][i], frame.vp[2][i]); }
@fragment fn fs(f: Out) -> @location(0) vec4f {
  var d = normalize(cross(row(0u) - f.at.x * row(3u), row(1u) - f.at.y * row(3u)));
  if (dot(d, row(3u)) < 0.0) { d = -d; }
  let c = env(d, 0.0);
  if (hdr) { return vec4f(c, 0.0); }
  return vec4f(pow(min(c, vec3f(1.0)), vec3f(1.0 / 2.2)), 1.0);
}`;

/**
 * Draws the backdrop into a main pass, the frame's bind group set, whose target is the frame's
 * `format`, or linear light with `hdr` (post effects): then the light goes as it is, with alpha 0
 * as the sky's, which the tone pass does not tone map; when the main pass also writes the ambient
 * share or the motion (`hdr.extra`, their formats), the backdrop leaves those targets as cleared. `frame`: the frame's bind group layout,
 * so the main pass's bind group serves the backdrop too; `desc`: the main pipeline's description,
 * for its multisampling and depth format. Each target's pipeline is made when first drawn into.
 */
export function makeBackdrop(device: any, desc: any, frame: any, main: string, format: string) {
  const module = device.createShaderModule({ code: backdrop(main) }), made: Record<string, any> = {};
  const layout = device.createPipelineLayout({ bindGroupLayouts: [frame] });
  return (pass: any, hdr?: { extra: string[] }): void => {
    const target = hdr ? 'rgba16float' : format, more = hdr?.extra ?? [];
    pass.setPipeline(made[target + more] ??= device.createRenderPipeline({
      layout,
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: target }, ...more.map((f) => ({ format: f, writeMask: 0 }))], constants: { hdr: +!!hdr } },
      depthStencil: { format: desc.depthStencil.format, depthWriteEnabled: false, depthCompare: 'less-equal' },
      multisample: desc.multisample,
    }));
    pass.draw(3);
  };
}
