// glTF 2.0 reader: .glb, or .gltf with its .bin and image files. No dependencies.
// It reads the node tree, triangle meshes, metallic-roughness materials and their textures,
// skins and animations, and says in `warnings` what it left out. Nothing here
// touches the GPU or the page, so it also runs under Node for `check` and the tests.
// Floats only: none of this reaches the simulation.
import { ONE } from '../src/fx.ts';
import type { Comp } from '../src/world.ts';

export interface Material {
  /** Base color factor, RGBA. */
  color: number[];
  metallic: number;
  roughness: number;
  emissive: number[];
  /** Indices into Model.textures, or -1. */
  colorTex: number;
  surfaceTex: number;
  normalTex: number;
  occlusionTex: number;
  emissiveTex: number;
  normalScale: number;
  occlusionStrength: number;
  /** Alpha below this is not drawn (alphaMode MASK); 0 draws everything. */
  cutoff: number;
  doubleSided: boolean;
  /** Drawn without light, as its base colour (KHR_materials_unlit, the part `gltfx`). */
  unlit?: boolean;
}
/** `packed`: the image compressed for the GPU (`sky vram`, `addVram`), each mip level in its family's block format. */
export interface Image { mime: string; bytes: Uint8Array; packed?: { family: string; alpha: boolean; w: number; h: number; levels: Uint8Array[] } }
export type Wrap = 'repeat' | 'clamp-to-edge' | 'mirror-repeat';
export interface Texture { image: number; wrapS: Wrap; wrapT: Wrap; smooth: boolean }
/**
 * Triangles of one material: per vertex position (3), normal (3), uv (2). `band`: a level of
 * detail's (`sky lod`, `addLevels`), the squared distances it is drawn at, as shares of the box's squared size.
 * `tint`: the vertex colours (COLOR_0), RGBA per vertex as 16-bit fractions, when any primitive of it has them.
 */
export interface Part { data: Float32Array; material: number; band?: number[]; tint?: Uint16Array }
/** One primitive of one node: its vertices as the file has them, and where they go. */
interface Piece {
  node: number;
  /** Index into Rig.skins, or -1. */
  skin: number;
  /** Which part it goes into, and at which vertex of it. */
  part: number;
  at: number;
  /** Per vertex: position, normal (empty: the face's own is used), uv, and for a skin 4 joints and 4 weights. */
  position: Float64Array;
  normal: Float64Array;
  uv: Float64Array;
  joints: Float64Array;
  weights: Float64Array;
  /** RGBA per vertex (COLOR_0), or empty. */
  color: Float64Array;
  /** POINTS, LINES, LINE_LOOP or LINE_STRIP (0 to 3) until `thicken` makes them solids; 4 for triangles. */
  mode: number;
  /** Morph targets: per target, what it adds to each vertex's position and normal (either may be empty). */
  targets: { position: Float64Array; normal: Float64Array }[];
  /** Three vertex numbers per triangle, in the order they are drawn. */
  corners: number[];
}
export interface Channel { node: number; path: 'translation' | 'rotation' | 'scale' | 'weights'; times: Float64Array; values: Float64Array; blend: string }
export interface Clip { name: string; duration: number; channels: Channel[] }
/** `w`: the weights of its mesh's morph targets. */
interface Node { parent: number; t: number[]; r: number[]; s: number[]; w?: number[]; matrix?: number[]; name?: string }
/** What it takes to pose a model that moves. */
export interface Rig {
  nodes: Node[];
  /** Node numbers with every parent before its children. */
  order: number[];
  skins: { joints: number[]; inverse: Float64Array }[];
  pieces: Piece[];
  /** The corner of the rest pose's box: posed frames are fitted to the same box, so they may reach outside it. */
  lo: number[];
}
/**
 * A light of the model's own (KHR_lights_punctual, the part `gltfx`): where its node puts it at rest, in the unit cube
 * the model is fitted to (y down, as `fill` writes vertices); its colour with its power as a lamp's (web/mesh.ts `Lamp`);
 * how far it reaches, as a share of the model's largest side. A spot's (the part `spot`): `d` the way it shines in that
 * cube (y down, not of length 1), `cone` and `soft` as `light cone= soft=` (web/mesh.ts `aimAt`).
 */
export interface Light { p: number[]; color: number[]; range: number; d?: number[]; cone?: number; soft?: number }
export interface Model {
  parts: Part[];
  materials: Material[];
  textures: Texture[];
  images: Image[];
  triangles: number;
  /** Size of the model before it was fitted to the unit cube, in its own units. */
  size: number[];
  warnings: string[];
  /** The animations, by name, for `poseModel`. */
  clips: Clip[];
  rig: Rig;
  /** Its lights (the part `gltfx`), for the 3D view to add to the lamps where the model's box is. */
  lights?: Light[];
  /**
   * The vertex buffers of the poses a renderer has on screen. It is a method so that the
   * renderers, which a game without models ships too, carry none of this.
   */
  poses<T>(make: () => T, write: (into: T, data: Float32Array[]) => void): Poses<T>;
}

export interface Poses<T> {
  /**
   * The buffers for a `clip` component seen at a tick, or nothing when the model has no such
   * animation. Whoever shows the same moment of the same animation gets the same ones. `aim`:
   * a chain reaching for a point (`ik`).
   */
  of(clip: Comp, tick: number, hz: number, aim?: Aim): T | undefined;
  /** End of a frame: buffers no one asked for in it are written over by later poses. */
  sweep(): void;
}

function posesOf<T>(model: Model, make: () => T, write: (into: T, data: Float32Array[]) => void): Poses<T> {
  const out = model.parts.map((p) => new Float32Array(p.data.length)), free: T[] = [];
  let before = new Map<string, T>(), now = new Map<string, T>();
  return {
    of(clip, tick, hz, aim) {
      // The time comes from the tick alone, so a replay draws the same frames.
      const speed = (clip.speed as number) / ONE, seconds = ((tick - (clip.from as number)) / hz) * speed;
      // With `fade` (src/pose.ts), the clip it left goes on under it until the new one has
      // come in: its weight falls from 1 at the new clip's `from` to 0 `fade` seconds later.
      const k = clip.fade && clip.was ? (tick - (clip.from as number)) / hz / ((clip.fade as number) / ONE) : 1;
      const left: Left | undefined = k < 1 ? [clip.was as string, ((tick - (clip.wf as number)) / hz) * speed, Math.min(1, 1 - k)] : undefined;
      // With `mix` (a 1D blend space), `w` of that clip plays over this one, from the same start.
      const mix: Left | undefined = clip.mix && clip.w ? [clip.mix as string, seconds, (clip.w as number) / ONE] : undefined;
      const key = [clip.name, seconds, clip.loop, left, mix, aim].join('\n');
      let got = now.get(key) ?? before.get(key);
      if (got === undefined) {
        if (!poseModel(model, clip.name as string, seconds, !!clip.loop, out, left, mix, aim)) return undefined;
        write((got = free.pop() ?? make()), out.filter((d) => d.length));
      }
      before.delete(key);
      now.set(key, got);
      return got;
    },
    sweep() {
      free.push(...before.values());
      before = now;
      now = new Map();
    },
  };
}

const GLB = 0x46546c67, CHUNK_JSON = 0x4e4f534a, CHUNK_BIN = 0x004e4942;
export const isGlb = (bytes: Uint8Array): boolean => bytes.length >= 12 && new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) === GLB;

/** The JSON and the binary chunk of a .glb file. */
export function splitGlb(bytes: Uint8Array): { json: any; bin?: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!isGlb(bytes)) throw new Error('not a .glb file (wrong magic)');
  if (view.getUint32(4, true) !== 2) throw new Error(`glb version ${view.getUint32(4, true)} is not supported (only 2)`);
  const end = Math.min(view.getUint32(8, true), bytes.byteLength);
  let json: any, bin: Uint8Array | undefined;
  for (let at = 12; at + 8 <= end;) {
    const length = view.getUint32(at, true), type = view.getUint32(at + 4, true);
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (chunk.length < length) throw new Error('glb is cut short');
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(chunk));
    else if (type === CHUNK_BIN && !bin) bin = chunk;
    at += 8 + length + ((4 - (length % 4)) % 4);
  }
  if (!json) throw new Error('glb has no JSON chunk');
  return { json, bin };
}

const dataUri = (uri: string): Image | null => {
  const m = /^data:([^;,]*)(;base64)?,/.exec(uri);
  if (!m) return null;
  const text = uri.slice(m[0].length), raw = m[2] ? atob(text) : decodeURIComponent(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return { mime: m[1], bytes };
};
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
/*gltfx*//** The extensions the part `gltfx` reads (src/build.ts `modelParts` brings it for a model that uses one). */
export const GLTFX = /^(EXT_texture_webp|KHR_mesh_quantization|KHR_materials_emissive_strength|KHR_materials_unlit|KHR_texture_transform|KHR_lights_punctual)$/;/*/gltfx*/

/**
 * Read a model from the bytes of a .glb or .gltf file. `fetchFile` is asked for each file
 * the model refers to by relative path (buffers and images); it rejects when one is missing.
 */
export async function loadGltf(bytes: Uint8Array, fetchFile: (uri: string) => Promise<Uint8Array>): Promise<Model> {
  let json: any, bin: Uint8Array | undefined;
  if (isGlb(bytes)) ({ json, bin } = splitGlb(bytes));
  else {
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch (e) { throw new Error(`not valid glTF JSON: ${(e as Error).message}`); }
  }
  if (!json || typeof json !== 'object' || !json.asset) throw new Error('not a glTF file (no asset entry)');
  if (!String(json.asset.version ?? '').startsWith('2')) throw new Error(`glTF version ${json.asset.version} is not supported (only 2.x)`);
  const need = async (uri: string, what: string): Promise<Uint8Array> => {
    try { return await fetchFile(decodeURIComponent(uri)); } catch { throw new Error(`${what} '${uri}' is missing`); }
  };
  const buffers = await Promise.all((json.buffers ?? []).map(async (b: any, i: number): Promise<Uint8Array> => {
    // A buffer that only stands in for compressed views (EXT_/KHR_meshopt_compression) is not fetched: it may have no data.
    /*meshopt*/if (b.extensions?.EXT_meshopt_compression?.fallback || b.extensions?.KHR_meshopt_compression?.fallback || (b.uri === undefined && !(i === 0 && bin) && /"(EXT|KHR)_meshopt_compression"/.test(JSON.stringify(json.extensionsUsed)))) return new Uint8Array(0);/*/meshopt*/
    if (b.uri === undefined) {
      if (i === 0 && bin) return bin;
      throw new Error(`buffer ${i} has no data`);
    }
    return dataUri(b.uri)?.bytes ?? need(b.uri, 'buffer');
  }));
  // Compressed views decoded into buffers of their own (web/meshopt.ts, fetched only for a model that has them).
  /*meshopt*/if ((json.bufferViews ?? []).some((v: any) => v.extensions?.EXT_meshopt_compression || v.extensions?.KHR_meshopt_compression)) (await import('./meshopt.ts')).unpack(json, buffers);/*/meshopt*/
  const images = await Promise.all((json.images ?? []).map(async (im: any, i: number): Promise<Image> => {
    if (im.bufferView !== undefined) {
      const v = json.bufferViews?.[im.bufferView], buf = buffers[v?.buffer];
      if (!v || !buf) throw new Error(`image ${i} points at a missing buffer view`);
      return { mime: im.mimeType ?? 'image/png', bytes: buf.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength) };
    }
    if (im.uri === undefined) throw new Error(`image ${i} has no data`);
    const inline = dataUri(im.uri);
    if (inline) return { mime: im.mimeType ?? inline.mime, bytes: inline.bytes };
    return { mime: im.mimeType ?? MIME[im.uri.slice(im.uri.lastIndexOf('.') + 1).toLowerCase()] ?? 'image/png', bytes: await need(im.uri, 'image') };
  }));
  return buildModel(json, buffers, images);
}

// --- matrices: column-major arrays of 16, as in mesh.ts ---
type Mat = number[];
const IDENTITY: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mulMat(a: Mat, b: Mat): Mat {
  const out = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    out[c * 4 + r] = s;
  }
  return out;
}
/** A node's own transform: its matrix, or translation * rotation * scale. */
function localMatrix(node: any): Mat {
  if (node.matrix) return node.matrix as Mat;
  const [x, y, z, w] = (node.rotation as number[] | undefined) ?? [0, 0, 0, 1];
  const [sx, sy, sz] = (node.scale as number[] | undefined) ?? [1, 1, 1];
  const [tx, ty, tz] = (node.translation as number[] | undefined) ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
/**
 * What normals are multiplied by under matrix m: the cofactors of its upper 3x3. That is
 * the inverse transpose times the determinant, so it stays right under uneven scale and
 * under mirroring, and needs no division.
 */
function normalMatrix(m: Mat): { n: number[]; det: number } {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const n = [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
  return { n, det: a * n[0] + b * n[1] + c * n[2] };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

/**
 * A model's levels of detail, its `.lod` file (written by src/lod.ts): each level's error and its
 * parts, made from the model's own parts (those with triangles, in order) by the corners each keeps.
 */
export function readLod(bytes: Uint8Array, model: Model): { error: number; parts: Float32Array[] }[] {
  const b = bytes.slice().buffer, h = new Uint32Array(b, 0, b.byteLength >> 2), k = h[2] + 1, full = model.parts.filter((p) => p.data.length);
  let o = 3 + h[1] * k;
  // (A file of another version of the model, with other parts, reads as none.)
  return h[0] === 0x444f4c4b && h[2] === full.length ? Array.from({ length: h[1] }, (_, i) => ({
    error: new Float32Array(b, (3 + i * k) * 4, 1)[0],
    parts: full.map((p, j) => {
      const out = new Float32Array(h[4 + i * k + j] * 8);
      for (let c = 0; c < out.length; c += 8) out.set(p.data.subarray(h[o] * 8, h[o++] * 8 + 8), c);
      return out;
    }),
  })) : [];
}

/**
 * Make a model's levels of detail, its `.lod` file, parts of it (`sky lod`): each with the full
 * parts' materials and a band, and the bands meet. A box whose squared distance, times what a
 * pixel of error comes to, is under the first level's error squared times its squared size takes
 * the full model; the last level is drawn from its own error on (web/gpu.ts, web/cull.ts).
 */
export function addLevels(model: Model, bytes: Uint8Array): void {
  const list = readLod(bytes, model), full = model.parts.filter((p) => p.data.length), ends = [0, ...list.map((l) => Math.fround(l.error ** 2)), 1e30];
  if (list.length) model.parts = [full.map((p) => p.data), ...list.map((l) => l.parts)].flatMap((ds, k) => ds.map((data, i) => ({ data, material: full[i].material, band: [ends[k], ends[k + 1]] })));
}

/*vram*//** A model's compressed images (`sky vram`), its `.bc` or `.etc2` file (written by src/vram.ts), put on its images; one left as it was stays. */
export function addVram(model: Model, bytes: Uint8Array, family: string): void {
  const b = bytes.slice().buffer, h = new Uint32Array(b, 0, b.byteLength >> 2);
  if (h[0] !== 0x5845544b || h[1] !== model.images.length) return;
  let at = 2, o = 0;
  const heads = model.images.map(() => { const kind = h[at], n = h[at + 3], head = [kind, h[at + 1], h[at + 2], ...h.subarray(at + 4, at + 4 + n)]; at += 4 + n; return head; });
  o = at * 4;
  model.images.forEach((image, i) => {
    const [kind, w, hh, ...sizes] = heads[i];
    if (kind) image.packed = { family, alpha: kind === 2, w, h: hh, levels: sizes.map((n) => { const level = new Uint8Array(b, o, n); o += Math.ceil(n / 4) * 4; return level; }) };
  });
}/*/vram*/

/** Build the model from parsed JSON and the buffers and images it refers to, already loaded. */
export function buildModel(json: any, buffers: Uint8Array[], images: Image[]): Model {
  const warnings: string[] = [];
  const warn = (w: string): void => { if (!warnings.includes(w)) warnings.push(w); };
  // Compressed views (EXT_/KHR_meshopt_compression) are read, by loadGltf before this; the extensions of GLTFX here.
  for (const e of json.extensionsRequired ?? []) /*meshopt*/if (!/^(EXT|KHR)_meshopt_compression$/.test(e))/*/meshopt*//*gltfx*/if (!GLTFX.test(e))/*/gltfx*/ warn(`requires extension ${e}, which is not supported: the model may be wrong or empty`);
  // Extensions that say something about the file and change nothing in the picture.
  for (const e of json.extensionsUsed ?? []) if (e !== 'GODOT_single_root' /*meshopt*/&& !/^(EXT|KHR)_meshopt_compression$/.test(e)/*/meshopt*//*gltfx*/ && !GLTFX.test(e)/*/gltfx*/ && !(json.extensionsRequired ?? []).includes(e)) warn(`uses extension ${e}, which is ignored`);
  // EXT_texture_webp: a texture's WebP image is taken before the one it has for readers without WebP.
  /*gltfx*/for (const t of json.textures ?? []) t.source = t.extensions?.EXT_texture_webp?.source ?? t.source;/*/gltfx*/

  /** An accessor's values as plain numbers, `size` per element. */
  const accessor = (index: number): { data: Float64Array; size: number; count: number } => {
    const a = json.accessors?.[index];
    if (!a) throw new Error(`accessor ${index} does not exist`);
    const size = COMPONENTS[a.type], bytes = BYTES[a.componentType];
    if (!size || !bytes) throw new Error(`accessor ${index} has an unknown type`);
    const data = new Float64Array(a.count * size);
    if (a.sparse) warn('sparse accessors are read without their sparse part');
    if (a.bufferView === undefined) return { data, size, count: a.count };
    const v = json.bufferViews?.[a.bufferView], buf = buffers[v?.buffer];
    if (!v || !buf) throw new Error(`accessor ${index} points at a missing buffer view`);
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride || bytes * size;
    if (start + (a.count - 1) * stride + bytes * size > buf.byteLength) throw new Error(`accessor ${index} reads past the end of its buffer`);
    const view = new DataView(buf.buffer, buf.byteOffset + start);
    const t = a.componentType;
    for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) {
      const at = i * stride + c * bytes;
      let x = t === 5126 ? view.getFloat32(at, true) : t === 5125 ? view.getUint32(at, true) : t === 5123 ? view.getUint16(at, true)
        : t === 5122 ? view.getInt16(at, true) : t === 5121 ? view.getUint8(at) : view.getInt8(at);
      if (a.normalized) x = t === 5121 ? x / 255 : t === 5123 ? x / 65535 : t === 5120 ? Math.max(x / 127, -1) : t === 5122 ? Math.max(x / 32767, -1) : x;
      data[i * size + c] = x;
    }
    return { data, size, count: a.count };
  };

  const texIndex = (info: any, what: string): number => {
    if (!info || info.index === undefined) return -1;
    if (info.texCoord) warn(`${what} uses a second set of texture coordinates, which is ignored`);
    const source = json.textures?.[info.index]?.source;
    if (source === undefined || !images[source]) { warn(`${what} has no image this reader can use`); return -1; }
    return info.index;
  };
  const materials: Material[] = (json.materials ?? []).map((m: any): Material => {
    const p = m.pbrMetallicRoughness ?? {};
    if (m.alphaMode === 'BLEND') warn('alphaMode BLEND is drawn opaque');
    return {
      color: p.baseColorFactor ?? [1, 1, 1, 1], metallic: p.metallicFactor ?? 1, roughness: p.roughnessFactor ?? 1,
      emissive: m.emissiveFactor ?? [0, 0, 0],
      colorTex: texIndex(p.baseColorTexture, 'a base color texture'), surfaceTex: texIndex(p.metallicRoughnessTexture, 'a metallic-roughness texture'),
      normalTex: texIndex(m.normalTexture, 'a normal texture'), occlusionTex: texIndex(m.occlusionTexture, 'an occlusion texture'),
      emissiveTex: texIndex(m.emissiveTexture, 'an emissive texture'),
      normalScale: m.normalTexture?.scale ?? 1, occlusionStrength: m.occlusionTexture?.strength ?? 1,
      cutoff: m.alphaMode === 'MASK' ? m.alphaCutoff ?? 0.5 : 0, doubleSided: !!m.doubleSided,
    };
  });
  // KHR_materials_emissive_strength multiplies the emissive colour; KHR_materials_unlit draws the base colour as it is.
  /*gltfx*/(json.materials ?? []).forEach((m: any, i: number) => {
    const x = m.extensions ?? {}, k = x.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    materials[i].emissive = materials[i].emissive.map((c) => c * k);
    materials[i].unlit = !!x.KHR_materials_unlit;
  });/*/gltfx*/
  // What a primitive without a material gets: the glTF default.
  const plain = materials.length;
  const wrap = (code: number | undefined): Wrap => (code === 33071 ? 'clamp-to-edge' : code === 33648 ? 'mirror-repeat' : 'repeat');
  const textures: Texture[] = (json.textures ?? []).map((t: any): Texture => {
    const s = json.samplers?.[t.sampler] ?? {};
    return { image: t.source ?? -1, wrapS: wrap(s.wrapS), wrapT: wrap(s.wrapT), smooth: s.magFilter !== 9728 };
  });

  const nodes: Node[] = (json.nodes ?? []).map((n: any): Node => ({
    parent: -1, t: n.translation ?? [0, 0, 0], r: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1], w: n.weights ?? json.meshes?.[n.mesh]?.weights, ...(n.matrix ? { matrix: n.matrix } : {}), name: n.name,
  }));
  const skins = (json.skins ?? []).map((k: any) => {
    const joints: number[] = k.joints ?? [];
    const inverse = k.inverseBindMatrices === undefined ? Float64Array.from(joints.flatMap(() => IDENTITY)) : accessor(k.inverseBindMatrices).data;
    return { joints, inverse };
  });

  // The scene the file names, or else every node that is nobody's child.
  const children = new Set<number>((json.nodes ?? []).flatMap((nd: any) => nd.children ?? []));
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_: any, i: number) => i).filter((i: number) => !children.has(i));
  const order: number[] = [], drawn: number[] = [];
  const seen = new Set<number>();
  const visit = (index: number, parent: number): void => {
    if (!nodes[index] || seen.has(index)) return;
    seen.add(index);
    nodes[index].parent = parent;
    order.push(index);
    drawn.push(index);
    for (const child of json.nodes[index].children ?? []) visit(child, index);
  };
  for (const r of roots) visit(r, -1);
  // A skin may name joints that hang outside the scene; they are posed too, but nothing there is drawn.
  const outside = (index: number): void => {
    if (!nodes[index] || seen.has(index)) return;
    const parent = (json.nodes ?? []).findIndex((n: any) => n.children?.includes(index));
    if (parent >= 0) outside(parent);
    if (seen.has(index)) return;
    seen.add(index);
    nodes[index].parent = parent;
    order.push(index);
  };
  for (const k of skins) for (const j of k.joints) outside(j);

  const rest = worldMatrices(nodes, order, null);
  const pieces: Piece[] = [];
  const count = new Map<number, number>();
  for (const index of drawn) {
    const node = json.nodes[index];
    for (const prim of json.meshes?.[node.mesh]?.primitives ?? []) {
      if (prim.attributes?.POSITION === undefined) continue;
      const mode = prim.mode ?? 4;
      const pos = accessor(prim.attributes.POSITION);
      const values = (name: string): Float64Array => (prim.attributes[name] === undefined ? new Float64Array(0) : accessor(prim.attributes[name]).data);
      const list = prim.indices === undefined ? Float64Array.from({ length: pos.count }, (_, i) => i) : accessor(prim.indices).data;
      // RGB or RGBA, floats or fractions (the accessor scales those): alpha 1 where there is none. Only a game with a
      // model that has them carries this (the part `tint`, src/build.ts).
      /*tint*/const rgb = prim.attributes.COLOR_0 === undefined ? null : accessor(prim.attributes.COLOR_0);
      const color = rgb ? Float64Array.from({ length: rgb.count * 4 }, (_, i) => (i % 4 < rgb.size ? rgb.data[(i >> 2) * rgb.size + (i % 4)] : 1)) : new Float64Array(0);/*/tint*/
      if (prim.attributes.JOINTS_1 !== undefined) warn('only the first four joints of a vertex are used');
      const joints = values('JOINTS_0'), weights = values('WEIGHTS_0');
      const skin = node.skin !== undefined && skins[node.skin] && joints.length && weights.length ? node.skin : -1;
      // Every mode of triangles becomes a list of them; points and lines wait for the model's size (`thicken`).
      const tris: number[] = [];
      // Points and lines: only a game with a model that has them carries this (the part `lines`).
      /*lines*/if (mode < 4) for (const i of list) { if (i < pos.count) tris.push(i); }
      else /*/lines*/if (mode === 4) for (let i = 0; i + 2 < list.length; i += 3) tris.push(list[i], list[i + 1], list[i + 2]);
      else if (mode === 5) for (let i = 0; i + 2 < list.length; i++) tris.push(list[i], list[i + 1 + (i % 2)], list[i + 2 - (i % 2)]);
      else for (let i = 1; i + 1 < list.length; i++) tris.push(list[0], list[i], list[i + 1]);
      // The mirrored y below turns triangles inside out, and so does a mirroring transform:
      // two corners are swapped once for each, here, so posing does not have to.
      const corners = mode < 4 ? tris : wind(tris, pos.count, skin < 0 && normalMatrix(rest[index]).det < 0);
      const targets = (prim.targets ?? []).map((t: any) => ({ position: t.POSITION === undefined ? new Float64Array(0) : accessor(t.POSITION).data, normal: t.NORMAL === undefined ? new Float64Array(0) : accessor(t.NORMAL).data }));
      pieces.push({ node: index, skin, part: prim.material ?? plain, at: 0, position: pos.data, normal: values('NORMAL'), uv: values('TEXCOORD_0'), joints, weights, /*tint*/color, /*/tint*/mode, targets, corners });
    }
  }
  // KHR_texture_transform: offset, rotation and scale are put into the vertices' uv (TEXCOORD_0), by the primitive's
  // material: its base colour texture's, or else the first of its other textures that has one. Every texture of a
  // material reads the same uv, so one whose transform is not that one is drawn with it all the same (a warning says so).
  /*gltfx*/for (const p of pieces) {
    const m = json.materials?.[p.part], k = m?.pbrMetallicRoughness;
    const all = [k?.baseColorTexture, k?.metallicRoughnessTexture, m?.normalTexture, m?.occlusionTexture, m?.emissiveTexture].filter((t) => t?.index !== undefined).map((t) => t.extensions?.KHR_texture_transform ?? {});
    const t = all.find((o) => o.offset || o.rotation || o.scale), key = (o: any): string => JSON.stringify([o.offset ?? [0, 0], o.rotation ?? 0, o.scale ?? [1, 1]]);
    if (!t) continue;
    if (all.some((o) => key(o) !== key(t))) warn('textures of one material have different KHR_texture_transform: the first is used for all');
    const [ox, oy] = t.offset ?? [0, 0], [sx, sy] = t.scale ?? [1, 1], c = Math.cos(t.rotation ?? 0), s = Math.sin(t.rotation ?? 0);
    for (let i = 0; i < p.uv.length; i += 2) {
      const u = p.uv[i], v = p.uv[i + 1];
      p.uv[i] = c * sx * u + s * sy * v + ox;
      p.uv[i + 1] = c * sy * v - s * sx * u + oy;
    }
  }/*/gltfx*/
  const rig: Rig = { nodes, order, skins, pieces, lo: [0, 0, 0] };

  // Fit to the unit cube, the way an OBJ mesh is: the entity's box then gives the size.
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const piece of pieces) {
    const [p] = place(rig, piece, rest);
    for (const c of piece.corners) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[c * 3 + a]); hi[a] = Math.max(hi[a], p[c * 3 + a]); }
  }
  const size = [0, 1, 2].map((a) => (hi[a] > lo[a] ? hi[a] - lo[a] : 0));
  // Points and lines are drawn as solids 1/150 of the model across (points twice that), in their node's units.
  /*lines*/for (const p of pieces) if (p.mode < 4) thicken(p, Math.max(...size, 1e-9) / 150 / (p.skin < 0 ? Math.cbrt(Math.abs(normalMatrix(rest[p.node]).det)) || 1 : 1), p.skin < 0 && normalMatrix(rest[p.node]).det < 0);/*/lines*/
  for (const p of pieces) {
    p.at = count.get(p.part) ?? 0;
    count.set(p.part, p.at + p.corners.length);
  }
  const used = [...count.keys()].sort((a, b) => a - b);
  for (const p of pieces) p.part = used.indexOf(p.part);
  // A flat axis sits in the middle.
  rig.lo = size.map((x, a) => (x ? lo[a] : lo[a] - 0.5));
  const parts: Part[] = used.map((material) => ({ data: new Float32Array(count.get(material)! * 8), material }));
  fill(rig, size, rest, parts.map((p) => p.data));
  /*tint*/for (const p of pieces) if (p.color.length) {
    const tint = (parts[p.part].tint ??= new Uint16Array(parts[p.part].data.length / 2).fill(65535));
    p.corners.forEach((c, k) => { for (let a = 0; a < 4; a++) tint[(p.at + k) * 4 + a] = Math.round(Math.min(1, Math.max(0, p.color[c * 4 + a])) * 65535); });
  }/*/tint*/
  const triangles = parts.reduce((n, p) => n + p.data.length / 24, 0);

  const clips: Clip[] = (json.animations ?? []).map((a: any, i: number): Clip => {
    const channels: Channel[] = [];
    for (const c of a.channels ?? []) {
      const path = c.target?.path, sampler = a.samplers?.[c.sampler];
      if (!sampler || !nodes[c.target?.node] || !['translation', 'rotation', 'scale', 'weights'].includes(path)) continue;
      if (nodes[c.target.node].matrix && path !== 'weights') { warn('a node with a matrix cannot be animated'); continue; }
      channels.push({ node: c.target.node, path, times: accessor(sampler.input).data, values: accessor(sampler.output).data, blend: sampler.interpolation ?? 'LINEAR' });
    }
    return { name: a.name || String(i), duration: Math.max(0, ...channels.map((c) => c.times[c.times.length - 1] ?? 0)), channels };
  });
  if (parts.some((p) => p.material === plain)) {
    materials.push({ color: [1, 1, 1, 1], metallic: 1, roughness: 1, emissive: [0, 0, 0], colorTex: -1, surfaceTex: -1, normalTex: -1, occlusionTex: -1, emissiveTex: -1, normalScale: 1, occlusionStrength: 1, cutoff: 0, doubleSided: false });
  }
  if (!triangles) warn('has no triangles to draw');
  const model: Model = { parts, materials, textures, images, triangles, size, warnings, clips, rig, poses: (make, write) => posesOf(model, make, write) };
  // KHR_lights_punctual: the lights of the scene's nodes, where the rest pose puts them. A light of intensity I (candela)
  // and range R becomes a lamp that agrees with I/d^2 at half its reach, d = R/2: power 64 I / (9 R^2); without a
  // range it reaches (8/3) sqrt(I), where that power is 1. A spot light shines down its node's -z, turned as the rest
  // pose turns it, across twice its outer angle, fading from its inner one (soft = 1 - inner / outer); without the part
  // `spot`, which such a model brings, it is a point light. A directional light (lux) is a lamp at its node of power I
  // that reaches twice across the model.
  /*gltfx*/const kinds = json.extensions?.KHR_lights_punctual?.lights ?? [], top = Math.max(...size) || 1;
  model.lights = drawn.flatMap((i) => {
    const l = kinds[json.nodes[i].extensions?.KHR_lights_punctual?.light], at = rest[i];
    if (!l) return [];
    const I = l.intensity ?? 1, sun = l.type === 'directional', r = sun ? 2 * top : l.range > 0 ? l.range : (8 / 3) * Math.sqrt(I), k = sun ? I : (64 * I) / (9 * r * r);
    if (sun) warn('a directional light is drawn as a lamp at its node that reaches twice across the model');
    /*spot*/const s = l.type === 'spot' && { outerConeAngle: Math.PI / 4, innerConeAngle: 0, ...l.spot };/*/spot*/
    return [{ p: [0, 1, 2].map((a) => { const u = size[a] ? (at[12 + a] - rig.lo[a]) / size[a] : at[12 + a] - rig.lo[a]; return a === 1 ? 1 - u : u; }), color: (l.color ?? [1, 1, 1]).map((c: number) => c * k), range: r / top/*spot*/,
      ...(s && { d: [0, 1, 2].map((a) => ((a === 1 ? 1 : -1) * at[8 + a]) / (size[a] || 1)), cone: (s.outerConeAngle * 360) / Math.PI, soft: 1 - s.innerConeAngle / s.outerConeAngle })/*/spot*/ }];
  });/*/gltfx*/
  return model;
}

/** Triangles as drawn: the mirrored y turns them inside out, and so does a mirroring transform, so two corners are swapped once for each. */
const wind = (tris: number[], n: number, mirrored: boolean): number[] => {
  const corners: number[] = [];
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    if (a < n && b < n && c < n) corners.push(a, mirrored ? b : c, mirrored ? c : b);
  }
  return corners;
};

/*lines*//**
 * Points and lines as small solids, `h` across in their node's units: a point an octahedron (2h),
 * a segment a three-sided tube. Their vertices are made from the file's, and take its uv, colour,
 * joints and morph targets; the normals are the faces' own.
 */
function thicken(p: Piece, h: number, mirrored: boolean): void {
  const list = p.corners, src: number[] = [], off: number[] = [], tris: number[] = [], mode = p.mode;
  const add = (i: number, o: number[]): number => (src.push(i), off.push(...o), src.length - 1);
  const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  if (!mode) for (const i of list) {
    const k = [0, 1, 2].flatMap((a) => [h, -h].map((s) => add(i, [0, 1, 2].map((b) => (a === b ? s : 0)))));
    // One face per octant, turned outward: the corners' order flips with each minus side.
    for (let f = 0; f < 8; f++) {
      const x = k[f & 1], y = k[2 + ((f >> 1) & 1)], z = k[4 + (f >> 2)];
      tris.push(...((f ^ (f >> 1) ^ (f >> 2)) & 1 ? [x, z, y] : [x, y, z]));
    }
  } else {
    const ends: number[] = [];
    for (let i = 0; i + 1 < list.length; i += mode === 1 ? 2 : 1) ends.push(list[i], list[i + 1]);
    if (mode === 2 && list.length > 2) ends.push(list[list.length - 1], list[0]);
    for (let e = 0; e < ends.length; e += 2) {
      const d = [0, 1, 2].map((a) => p.position[ends[e + 1] * 3 + a] - p.position[ends[e] * 3 + a]), l = Math.hypot(...d);
      if (!l) continue;
      const n = d.map((x) => x / l), side = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), sl = Math.hypot(...side);
      const u = side.map((x) => x / sl), v = cross(n, u);
      const ring = [[1, 0], [-0.5, 0.8660254037844386], [-0.5, -0.8660254037844386]].map(([c, s]) => [0, 1, 2].map((a) => (h / 2) * (c * u[a] + s * v[a])));
      const A = ring.map((r) => add(ends[e], r)), B = ring.map((r) => add(ends[e + 1], r));
      for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; tris.push(A[k], B[j], B[k], A[k], A[j], B[j]); }
    }
  }
  const pick = (a: Float64Array, k: number): Float64Array => (a?.length ? Float64Array.from({ length: src.length * k }, (_, i) => a[src[(i / k) | 0] * k + (i % k)]) : a);
  p.position = pick(p.position, 3).map((x, i) => x + off[i]);
  p.normal = new Float64Array(0);
  p.uv = pick(p.uv, 2); p.joints = pick(p.joints, 4); p.weights = pick(p.weights, 4); p.color = pick(p.color, 4);
  p.targets = p.targets.map((t) => ({ position: pick(t.position, 3), normal: new Float64Array(0) }));
  p.corners = wind(tris, src.length, mirrored);
  p.mode = 4;
}/*/lines*/

/** Where each node is in the model's own space, in a pose (or at rest). */
function worldMatrices(nodes: Node[], order: number[], pose: Map<number, Partial<Node>> | null): Mat[] {
  const out: Mat[] = nodes.map(() => IDENTITY);
  for (const i of order) {
    const n = nodes[i], p = pose?.get(i);
    // A node whose clip moves only its morph weights keeps its own transform, matrix or not.
    const local = localMatrix(p && (p.t || p.r || p.s) ? { translation: p.t ?? n.t, rotation: p.r ?? n.r, scale: p.s ?? n.s } : { matrix: n.matrix, translation: n.t, rotation: n.r, scale: n.s });
    out[i] = n.parent < 0 ? local : mulMat(out[n.parent], local);
  }
  return out;
}

/** A piece's vertices and normals where the nodes, or its joints, put them. */
function place(rig: Rig, piece: Piece, world: Mat[], pose?: Map<number, Partial<Node>> | null): [Float64Array, Float64Array] {
  const n = piece.position.length / 3;
  // Morph targets first, by their node's weights (a clip's, or else the file's), then the transforms.
  const w = pose?.get(piece.node)?.w ?? rig.nodes[piece.node].w ?? [];
  let from = piece.position, along = piece.normal;
  if (piece.targets.some((_, k) => w[k])) {
    from = from.slice();
    along = along.slice();
    piece.targets.forEach((t, k) => {
      if (!w[k]) return;
      for (let i = 0; i < t.position.length; i++) from[i] += w[k] * t.position[i];
      if (along.length) for (let i = 0; i < t.normal.length; i++) along[i] += w[k] * t.normal[i];
    });
  }
  const position = new Float64Array(n * 3), normal = new Float64Array(piece.normal.length ? n * 3 : 0);
  const skin = piece.skin < 0 ? null : rig.skins[piece.skin];
  // A skinned mesh is put in place by its joints alone; its own node does not count.
  const joint = skin?.joints.map((j, k) => mulMat(world[j] ?? IDENTITY, Array.from(skin.inverse.subarray(k * 16, k * 16 + 16))));
  const blended = new Array<number>(16);
  let m = world[piece.node], turn = normalMatrix(m);
  for (let v = 0; v < n; v++) {
    if (joint) {
      let total = 0;
      for (let k = 0; k < 4; k++) total += piece.weights[v * 4 + k];
      blended.fill(0);
      for (let k = 0; k < 4; k++) {
        const w = piece.weights[v * 4 + k] / (total || 1), j = joint[piece.joints[v * 4 + k]] ?? IDENTITY;
        if (w) for (let e = 0; e < 16; e++) blended[e] += w * j[e];
      }
      m = total ? blended : IDENTITY;
      if (normal.length) turn = normalMatrix(m);
    }
    const x = from[v * 3], y = from[v * 3 + 1], z = from[v * 3 + 2];
    for (let a = 0; a < 3; a++) position[v * 3 + a] = m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a];
    if (normal.length) {
      const nx = along[v * 3], ny = along[v * 3 + 1], nz = along[v * 3 + 2], sign = turn.det < 0 ? -1 : 1;
      for (let a = 0; a < 3; a++) normal[v * 3 + a] = sign * (turn.n[a] * nx + turn.n[3 + a] * ny + turn.n[6 + a] * nz);
    }
  }
  return [position, normal];
}

/**
 * Write the parts' vertices for one pose, fitted to the unit cube of the rest pose. glTF has
 * y up and the simulation has y down, so y is mirrored here.
 */
function fill(rig: Rig, size: number[], world: Mat[], out: Float32Array[], pose?: Map<number, Partial<Node>>): void {
  for (const piece of rig.pieces) {
    const [p, n] = place(rig, piece, world, pose), data = out[piece.part];
    for (let t = 0; t < piece.corners.length; t += 3) {
      let flat: number[] | null = null;
      if (!n.length) {
        const at = (k: number, a: number): number => p[piece.corners[t + k] * 3 + a];
        // The corners are already swapped for drawing, so the edges are taken the other way round.
        const e1 = [0, 1, 2].map((a) => at(2, a) - at(0, a)), e2 = [0, 1, 2].map((a) => at(1, a) - at(0, a));
        flat = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      }
      for (let k = 0; k < 3; k++) {
        const c = piece.corners[t + k], to = (piece.at + t + k) * 8;
        for (let a = 0; a < 3; a++) {
          const u = size[a] ? (p[c * 3 + a] - rig.lo[a]) / size[a] : p[c * 3 + a] - rig.lo[a];
          data[to + a] = a === 1 ? 1 - u : u;
        }
        // Normals go through the inverse of that stretch, and the same mirror.
        const nx = (flat ? flat[0] : n[c * 3]) * (size[0] || 1), ny = -(flat ? flat[1] : n[c * 3 + 1]) * (size[1] || 1), nz = (flat ? flat[2] : n[c * 3 + 2]) * (size[2] || 1);
        const l = Math.hypot(nx, ny, nz) || 1;
        data[to + 3] = nx / l; data[to + 4] = ny / l; data[to + 5] = nz / l;
        data[to + 6] = piece.uv.length ? piece.uv[c * 2] : 0; data[to + 7] = piece.uv.length ? piece.uv[c * 2 + 1] : 0;
      }
    }
  }
}

function slerp(a: number[], b: number[], t: number): number[] {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  dot *= sign;
  const angle = Math.acos(Math.min(1, dot)), s = Math.sin(angle);
  const ka = s > 1e-6 ? Math.sin((1 - t) * angle) / s : 1 - t, kb = (s > 1e-6 ? Math.sin(t * angle) / s : t) * sign;
  return a.map((x, i) => x * ka + b[i] * kb);
}

/** A channel's value at a time in seconds: held before its first key and after its last. */
function sample(c: Channel, time: number): number[] {
  const cubic = c.blend === 'CUBICSPLINE', turn = c.path === 'rotation';
  // Weights: as many per key as the mesh has morph targets.
  const width = turn ? 4 : c.path === 'weights' ? c.values.length / c.times.length / (cubic ? 3 : 1) : 3, step = cubic ? width * 3 : width;
  // A cubic key is three values: the tangent coming in, the value, the tangent going out.
  const key = (i: number, part = cubic ? 1 : 0): number[] => Array.from(c.values.subarray(i * step + part * width, i * step + part * width + width));
  const unit = (v: number[]): number[] => {
    if (!turn) return v;
    const l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  };
  const last = c.times.length - 1;
  if (last === 0 || time <= c.times[0]) return unit(key(0));
  if (time >= c.times[last]) return unit(key(last));
  let i = 0;
  while (c.times[i + 1] <= time) i++;
  const gap = c.times[i + 1] - c.times[i], t = (time - c.times[i]) / gap;
  if (c.blend === 'STEP') return unit(key(i));
  const p0 = key(i), p1 = key(i + 1);
  if (!cubic) return unit(turn ? slerp(p0, p1, t) : p0.map((x, a) => x + (p1[a] - x) * t));
  const m0 = key(i, 2), m1 = key(i + 1, 0), t2 = t * t, t3 = t2 * t;
  return unit(p0.map((x, a) => (2 * t3 - 3 * t2 + 1) * x + (t3 - 2 * t2 + t) * gap * m0[a] + (3 * t2 - 2 * t3) * p1[a] + (t3 - t2) * gap * m1[a]));
}

/** A clip being left: its name, how far into it (seconds, as for `poseModel`), and how much of the pose it still is (0 to 1). */
export type Left = [name: string, seconds: number, weight: number];

/** What each node a clip moves is `seconds` into it. Looping wraps; otherwise the last frame is held. Null when there is no such clip. */
function clipPose(model: Model, name: string, seconds: number, loop: boolean): Map<number, Partial<Node>> | null {
  const clip = model.clips.find((c) => c.name === name);
  if (!clip) return null;
  const time = loop && clip.duration > 0 ? ((seconds % clip.duration) + clip.duration) % clip.duration : Math.min(Math.max(seconds, 0), clip.duration);
  const pose = new Map<number, Partial<Node>>();
  for (const c of clip.channels) {
    let p = pose.get(c.node);
    if (!p) pose.set(c.node, (p = {}));
    p[c.path === 'translation' ? 't' : c.path === 'rotation' ? 'r' : c.path === 'weights' ? 'w' : 's'] = sample(c, time);
  }
  return pose;
}

/**
 * Two poses mixed, `w` of `b` and the rest of `a`, node by node: place and scale in a straight
 * line, the turn along the shortest arc. A node one of them does not move stands as it rests.
 */
function mixPoses(nodes: Node[], a: Map<number, Partial<Node>>, b: Map<number, Partial<Node>>, w: number): Map<number, Partial<Node>> {
  const out = new Map<number, Partial<Node>>(), lerp = (x: number[], y: number[]): number[] => x.map((v, i) => v + (y[i] - v) * w);
  for (const i of new Set([...a.keys(), ...b.keys()])) {
    const n = nodes[i], p = a.get(i) ?? {}, q = b.get(i) ?? {};
    const pw = p.w ?? n.w, qw = q.w ?? n.w;
    out.set(i, { t: lerp(p.t ?? n.t, q.t ?? n.t), r: slerp(p.r ?? n.r, q.r ?? n.r, w), s: lerp(p.s ?? n.s, q.s ?? n.s), ...(pw && qw ? { w: lerp(pw, qw) } : {}) });
  }
  return out;
}

/**
 * A chain reaching for a point (`ik`): the name of the node at its end, how many nodes above it
 * turn, and the point in the unit cube the model is fitted to (y down, as drawn).
 */
export type Aim = [bone: string, len: number, x: number, y: number, z: number];

/**
 * `pose` with the chain `aim` names turned so that its end comes as near the point as it can,
 * by cyclic coordinate descent: each node of the chain in turn, from the end up, turns the end
 * onto the line to the point, a fixed number of rounds. A chain the model lacks is left alone.
 */
function reach(model: Model, pose: Map<number, Partial<Node>>, aim: Aim): Map<number, Partial<Node>> {
  const { nodes, order, lo } = model.rig, end = nodes.findIndex((n) => n.name === aim[0]), chain: number[] = [];
  for (let j = nodes[end]?.parent ?? -1; j >= 0 && chain.length < aim[1]; j = nodes[j].parent) if (!nodes[j].matrix) chain.push(j);
  // From the unit cube back into the model's own units: the inverse of `fill`.
  const goal = [0, 1, 2].map((a) => lo[a] + (a === 1 ? 1 - aim[3] : aim[2 + a]) * (model.size[a] || 1));
  for (let round = 0; round < 16 && chain.length; round++) for (const j of chain) {
    const world = worldMatrices(nodes, order, pose), at = world[j], p = nodes[j].parent;
    // The end and the point as seen from the node, in its parent's axes, where its turn is.
    const into = (v: number[]): number[] => {
      if (p < 0) return v;
      const { n, det } = normalMatrix(world[p]);
      return [0, 1, 2].map((a) => (n[a * 3] * v[0] + n[a * 3 + 1] * v[1] + n[a * 3 + 2] * v[2]) / det);
    };
    const e = into([0, 1, 2].map((a) => world[end][12 + a] - at[12 + a])), g = into(goal.map((x, a) => x - at[12 + a]));
    const c = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    const w = Math.hypot(...e) * Math.hypot(...g) + e[0] * g[0] + e[1] * g[1] + e[2] * g[2], l = Math.hypot(...c, w);
    if (l < 1e-9 || Math.hypot(...c) < 1e-9 * l) continue;
    const [x, y, z, qw] = [...c, w].map((v) => v / l), r = pose.get(j)?.r ?? nodes[j].r;
    pose.set(j, { ...pose.get(j), r: [
      qw * r[0] + x * r[3] + y * r[2] - z * r[1], qw * r[1] - x * r[2] + y * r[3] + z * r[0],
      qw * r[2] + x * r[1] - y * r[0] + z * r[3], qw * r[3] - x * r[0] - y * r[1] - z * r[2],
    ] });
  }
  return pose;
}

/**
 * The parts' vertices `seconds` into an animation, written into `out` (one array per part,
 * sized like its data). Looping wraps; otherwise the last frame is held. With `mix`, that clip
 * is mixed over it by its weight (`clip mix= w=`); with `left`, the clip being left is mixed
 * in by its weight (`clip fade=`); with `aim`, a chain reaches for a point (`ik`). False when
 * the model has no animation of that name, and then `out` is left alone; a clip left or mixed
 * that the model lacks is not mixed in.
 */
export function poseModel(model: Model, name: string, seconds: number, loop: boolean, out: Float32Array[], left?: Left, mix?: Left, aim?: Aim): boolean {
  let pose = clipPose(model, name, seconds, loop);
  if (!pose) return false;
  for (const o of [mix, left]) {
    const other = o && o[2] > 0 ? clipPose(model, o[0], o[1], loop) : null;
    if (other) pose = mixPoses(model.rig.nodes, pose, other, Math.min(1, o![2]));
  }
  if (aim) pose = reach(model, pose, aim);
  fill(model.rig, model.size, worldMatrices(model.rig.nodes, model.rig.order, pose), out, pose);
  return true;
}
