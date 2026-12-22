// `kiln check part.glb` (.gltf, .obj): what a 3D part is made of, read before a game takes it in.
// Its own checks (the shape: holes, edges shared by more than two faces, faces with no area,
// faces turned the wrong way, separate pieces, inside out) need nothing installed; the Khronos
// glTF-Validator (the file against the glTF spec) is one optional, pinned package:
// `npm ci --prefix tools/gltf-validator`. Every number is worked out in a fixed order from the
// file's own bytes, so the answer is the same on every machine.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Diag } from './scene.ts';

export interface MeshStats {
  triangles: number; vertices: number; shells: number; watertight: boolean;
  /** Signed: negative when the faces look inward. */
  volume: number; area: number; lo: number[]; hi: number[];
  holes: number; nonManifold: number; degenerate: number; flipped: number; inverted: number;
}

export interface MeshCheck {
  stats: MeshStats;
  /** Warnings (the shape, validator warnings) and errors (the file cannot be read or breaks the spec). */
  warnings: Diag[]; errors: Diag[];
  /** The validator's version, or nothing when it is not installed. */
  validator?: string;
  /** What the part takes in memory once drawn, worked out from the file's declarations (never measured). */
  memory: Memory;
  /** The rigid shape to give it: `box` when the solid fills its box, else its convex `hull`. */
  collider: Collider;
}

/** Bytes the drawn part takes: its vertex and index data as declared, and each texture decoded to RGBA. */
export interface Memory { geometry: number; textures: number; total: number }
export interface Collider { shape: 'box' | 'hull'; fill: number }

/**
 * The budget of one part (K380, K381): a browser game draws many parts, so one alone that needs
 * more is said before the game takes it in. The numbers are a warning line, not a limit.
 */
export const BUDGET = { triangles: 100_000, bytes: 8 * 1024 * 1024 };
/** A solid that fills this much of its box is close enough to a box to collide as one. */
export const BOX_FILL = 0.9;

type Fetch = (uri: string) => Promise<Uint8Array>;

// A URL, not a path: import() of a Windows path (C:\...) is refused.
const VALIDATOR = new URL('../tools/gltf-validator/node_modules/gltf-validator/module.mjs', import.meta.url);
export const validatorInstalled = (): boolean => existsSync(fileURLToPath(VALIDATOR));

/** Numbers as the lines show them: six significant digits, no exponent below 1e21. */
export const num = (v: number): string => String(Number(v.toPrecision(6)) + 0);

class Unreadable extends Error {}

/** The glTF JSON and the GLB's binary chunk (if it has one). */
function parse(bytes: Uint8Array): { json: any; bin?: Uint8Array } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 12 && dv.getUint32(0, true) === 0x46546c67) {
    if (dv.getUint32(4, true) !== 2) throw new Unreadable(`GLB version ${dv.getUint32(4, true)}, not 2`);
    const length = Math.min(dv.getUint32(8, true), bytes.length);
    let at = 12, json: any, bin: Uint8Array | undefined;
    while (at + 8 <= length) {
      const size = dv.getUint32(at, true), type = dv.getUint32(at + 4, true);
      if (at + 8 + size > length) throw new Unreadable(`GLB chunk at byte ${at} runs past the end of the file`);
      const body = bytes.subarray(at + 8, at + 8 + size);
      if (type === 0x4e4f534a && json === undefined) json = JSON.parse(new TextDecoder().decode(body));
      else if (type === 0x004e4942 && bin === undefined) bin = body;
      at += 8 + size;
    }
    if (json === undefined) throw new Unreadable('GLB has no JSON chunk');
    return { json, bin };
  }
  try { return { json: JSON.parse(new TextDecoder().decode(bytes)) }; } catch (e) { throw new Unreadable(`not GLB and not glTF JSON: ${(e as Error).message}`); }
}

const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** A column-major 4x4 from a node's matrix or its translation, rotation and scale. */
function local(node: any): number[] {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.map(Number);
  const [tx, ty, tz] = node.translation ?? [0, 0, 0], [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const mul = (a: number[], b: number[]): number[] => {
  const o = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const det3 = (m: number[]): number => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

/** The triangles the file's scene draws, as world positions (9 numbers each), in the file's order. */
async function triangles(json: any, bin: Uint8Array | undefined, fetchFile: Fetch, notes: string[]): Promise<Float64Array> {
  const buffers: (Uint8Array | undefined)[] = [];
  const buffer = async (i: number): Promise<Uint8Array> => {
    if (buffers[i]) return buffers[i]!;
    const b = json.buffers?.[i];
    if (!b) throw new Unreadable(`buffer ${i} does not exist`);
    let data: Uint8Array;
    if (b.uri === undefined) {
      if (!bin) throw new Unreadable(`buffer ${i} has no uri and the file has no binary chunk`);
      data = bin;
    } else if (/^data:/.test(b.uri)) data = new Uint8Array(Buffer.from(b.uri.slice(b.uri.indexOf(',') + 1), 'base64'));
    else data = await fetchFile(decodeURIComponent(b.uri));
    return (buffers[i] = data);
  };
  const accessor = async (i: number): Promise<{ data: Float64Array; count: number; size: number }> => {
    const a = json.accessors?.[i];
    if (!a) throw new Unreadable(`accessor ${i} does not exist`);
    if (a.sparse) throw new Unreadable(`accessor ${i} is sparse`);
    const size = COMPONENTS[a.type], bytes = SIZE[a.componentType], count = a.count;
    if (!size || !bytes || !(count >= 0)) throw new Unreadable(`accessor ${i} has type ${a.type} ${a.componentType}`);
    const data = new Float64Array(count * size);
    if (a.bufferView === undefined) return { data, count, size };
    const v = json.bufferViews?.[a.bufferView];
    if (!v) throw new Unreadable(`accessor ${i} names bufferView ${a.bufferView}, which does not exist`);
    if (v.extensions?.EXT_meshopt_compression) throw new Unreadable(`accessor ${i} is compressed (EXT_meshopt_compression)`);
    const buf = await buffer(v.buffer), stride = v.byteStride || size * bytes, start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const end = start + (count ? (count - 1) * stride + size * bytes : 0);
    if (end > (v.byteOffset ?? 0) + v.byteLength || end > buf.length) throw new Unreadable(`accessor ${i} reads past the end of its buffer`);
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const at = (o: number): number => {
      switch (a.componentType) {
        case 5126: return dv.getFloat32(o, true);
        case 5125: return dv.getUint32(o, true);
        case 5123: return a.normalized ? dv.getUint16(o, true) / 65535 : dv.getUint16(o, true);
        case 5122: return a.normalized ? Math.max(dv.getInt16(o, true) / 32767, -1) : dv.getInt16(o, true);
        case 5121: return a.normalized ? dv.getUint8(o) / 255 : dv.getUint8(o);
        default: return a.normalized ? Math.max(dv.getInt8(o) / 127, -1) : dv.getInt8(o);
      }
    };
    for (let k = 0; k < count; k++) for (let c = 0; c < size; c++) data[k * size + c] = at(start + k * stride + c * bytes);
    return { data, count, size };
  };

  const nodes: any[] = json.nodes ?? [];
  const child = new Set<number>();
  for (const n of nodes) for (const c of n.children ?? []) child.add(c);
  const roots: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !child.has(i));
  const out: number[] = [];
  const visit = async (index: number, parent: number[], depth: number): Promise<void> => {
    const node = nodes[index];
    if (!node || depth > 64) return;
    const world = mul(parent, local(node));
    if (node.mesh !== undefined) {
      // A skinned mesh is drawn where its joints put it, not its node: here, in its bind pose.
      const m = node.skin === undefined ? world : local({}), flip = det3(m) < 0;
      const mesh = json.meshes?.[node.mesh];
      if (!mesh) throw new Unreadable(`node ${index} names mesh ${node.mesh}, which does not exist`);
      for (const [p, prim] of (mesh.primitives ?? []).entries()) {
        const mode = prim.mode ?? 4;
        if (mode < 4 || prim.attributes?.POSITION === undefined) continue;
        if (prim.extensions?.KHR_draco_mesh_compression) { notes.push(`mesh ${node.mesh} primitive ${p} is Draco-compressed: its shape is not checked`); continue; }
        let pos, list;
        try {
          pos = await accessor(prim.attributes.POSITION);
          list = prim.indices === undefined ? Float64Array.from({ length: pos.count }, (_, i) => i) : (await accessor(prim.indices)).data;
        } catch (e) {
          if (!(e instanceof Unreadable)) throw e;
          notes.push(`mesh ${node.mesh} primitive ${p}: ${e.message}, so its shape is not checked`);
          continue;
        }
        const corner = (i: number): void => {
          if (!(i >= 0 && i < pos.count)) throw new Unreadable(`mesh ${node.mesh} primitive ${p} has index ${i}, past its ${pos.count} vertices`);
          const x = pos.data[i * pos.size], y = pos.data[i * pos.size + 1], z = pos.data[i * pos.size + 2];
          out.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        };
        // A mirroring transform turns faces inside out: two corners are swapped for it.
        const tri = (a: number, b: number, c: number): void => { corner(a); if (flip) { corner(c); corner(b); } else { corner(b); corner(c); } };
        if (mode === 4) for (let i = 0; i + 2 < list.length; i += 3) tri(list[i], list[i + 1], list[i + 2]);
        else if (mode === 5) for (let i = 0; i + 2 < list.length; i++) tri(list[i], list[i + 1 + (i % 2)], list[i + 2 - (i % 2)]);
        else for (let i = 1; i + 1 < list.length; i++) tri(list[0], list[i], list[i + 1]);
      }
    }
    for (const c of node.children ?? []) await visit(c, world, depth + 1);
  };
  for (const r of roots) await visit(r, local({}), 0);
  return Float64Array.from(out);
}

/** A PNG's or JPEG's width and height from its header, or nothing for another kind. */
export function imageSize(b: Uint8Array): [number, number] | undefined {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length >= 24 && dv.getUint32(0) === 0x89504e47 && dv.getUint32(12) === 0x49484452) return [dv.getUint32(16), dv.getUint32(20)];
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    for (let at = 2; at + 9 <= b.length;) {
      if (b[at] !== 0xff) return undefined;
      const marker = b[at + 1];
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
      const len = dv.getUint16(at + 2);
      // The start-of-frame markers (C0 to CF, without C4 C8 CC) carry the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return [dv.getUint16(at + 7), dv.getUint16(at + 5)];
      at += 2 + len;
    }
  }
  return undefined;
}

/**
 * The memory a part takes once drawn, from what its file declares: every accessor its meshes use
 * (count × components × component size, each counted once), and every image its materials use,
 * decoded to 4 bytes a pixel (an image whose size the header does not give counts its own bytes).
 */
async function memory(json: any, bin: Uint8Array | undefined, fetchFile: Fetch, notes: string[]): Promise<Memory> {
  const used = new Set<number>();
  for (const mesh of json.meshes ?? []) for (const prim of mesh.primitives ?? []) {
    for (const a of Object.values(prim.attributes ?? {})) used.add(a as number);
    if (prim.indices !== undefined) used.add(prim.indices);
  }
  let geometry = 0;
  for (const i of [...used].sort((a, b) => a - b)) {
    const a = json.accessors?.[i];
    if (a) geometry += (a.count ?? 0) * (COMPONENTS[a.type] ?? 0) * (SIZE[a.componentType] ?? 0);
  }
  const images = new Set<number>();
  for (const t of json.textures ?? []) {
    const src = t.source ?? t.extensions?.KHR_texture_basisu?.source ?? t.extensions?.EXT_texture_webp?.source;
    if (src !== undefined) images.add(src);
  }
  let textures = 0;
  for (const i of [...images].sort((a, b) => a - b)) {
    const im = json.images?.[i];
    if (!im) continue;
    let data: Uint8Array | undefined;
    try {
      if (im.bufferView !== undefined) {
        const v = json.bufferViews?.[im.bufferView], b = v && (json.buffers?.[v.buffer]?.uri === undefined ? bin : undefined);
        if (b) data = b.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
      } else if (typeof im.uri === 'string') {
        data = /^data:/.test(im.uri) ? new Uint8Array(Buffer.from(im.uri.slice(im.uri.indexOf(',') + 1), 'base64')) : await fetchFile(decodeURIComponent(im.uri));
      }
    } catch { /* not there: said below */ }
    if (!data) { notes.push(`image ${i} cannot be read, so its memory is not counted`); continue; }
    const size = imageSize(data);
    textures += size ? size[0] * size[1] * 4 : data.length;
  }
  return { geometry, textures, total: geometry + textures };
}

/** The rigid shape for a part: a box when it is one closed piece that fills its box, else its convex hull. */
export function collider(s: MeshStats): Collider {
  const box = (s.hi[0] - s.lo[0]) * (s.hi[1] - s.lo[1]) * (s.hi[2] - s.lo[2]);
  const fill = s.watertight && s.shells === 1 && box > 0 ? Math.abs(s.volume) / box : 0;
  return { shape: fill >= BOX_FILL ? 'box' : 'hull', fill };
}

/** Whole-number keys of a fixed width to the ids given them (-1: none yet), by open addressing. */
class Table {
  keys: Int32Array; id: Int32Array; mask: number; width: number;
  constructor(most: number, width: number) {
    let cap = 16;
    this.width = width;
    while (cap < most * 2) cap *= 2;
    this.keys = new Int32Array(cap * width); this.id = new Int32Array(cap).fill(-1); this.mask = cap - 1;
  }
  /** The slot of the key at from[at..at+width): its own, or the empty one it would take. */
  slot(from: Int32Array, at: number): number {
    const w = this.width;
    let h = 0;
    for (let k = 0; k < w; k++) h = Math.imul(h ^ from[at + k], 0x9e3779b1) ^ (h >>> 15);
    for (let s = h & this.mask; ; s = (s + 1) & this.mask) {
      if (this.id[s] < 0) { for (let k = 0; k < w; k++) this.keys[s * w + k] = from[at + k]; return s; }
      let same = true;
      for (let k = 0; k < w && same; k++) same = this.keys[s * w + k] === from[at + k];
      if (same) return s;
    }
  }
}

/** The shape of a list of triangles: what makes it a closed solid, and what does not. */
export function shape(t: Float64Array, file: string): { stats: MeshStats; warnings: Diag[] } {
  const n = t.length / 9, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i++) { const a = i % 3; if (t[i] < lo[a]) lo[a] = t[i]; if (t[i] > hi[a]) hi[a] = t[i]; }
  if (!n) for (let a = 0; a < 3; a++) lo[a] = hi[a] = 0;
  const diag2 = (hi[0] - lo[0]) ** 2 + (hi[1] - lo[1]) ** 2 + (hi[2] - lo[2]) ** 2;
  // Corners at the same place are one vertex, whatever else (normals, uv) the file keeps apart.
  // "The same place" is within a millionth of the part's size: a seam made with cos(2π) is closed.
  const grid = Math.sqrt(diag2) * 1e-6 || 1;
  const vert = new Int32Array(n * 3), cells = new Int32Array(n * 9);
  for (let i = 0; i < n * 9; i++) cells[i] = Math.round((t[i] - lo[i % 3]) / grid);
  const places = new Table(n * 3, 3), where: number[] = [];
  for (let c = 0; c < n * 3; c++) {
    const slot = places.slot(cells, c * 3);
    if (places.id[slot] < 0) { places.id[slot] = where.length; where.push(c); }
    vert[c] = places.id[slot];
  }
  const at = (v: number): string => { const c = where[v]; return `(${num(t[c * 3])}, ${num(t[c * 3 + 1])}, ${num(t[c * 3 + 2])})`; };
  const V = where.length, parent = new Int32Array(V).map((_, i) => i);
  const root = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  // Edges by their two vertices, in the order the faces first use them: how many faces use each,
  // and how many of those go from the lower vertex to the higher.
  const edges = new Table(n * 3, 2), pair = new Int32Array(2), lower = new Int32Array(n * 3), uses = new Int32Array(n * 3), up = new Int32Array(n * 3);
  let E = 0, area = 0, degenerate = 0, firstFlat = -1;
  const good = new Uint8Array(n);
  for (let f = 0; f < n; f++) {
    const a = vert[f * 3], b = vert[f * 3 + 1], c = vert[f * 3 + 2], o = f * 9;
    const ux = t[o + 3] - t[o], uy = t[o + 4] - t[o + 1], uz = t[o + 5] - t[o + 2], vx = t[o + 6] - t[o], vy = t[o + 7] - t[o + 1], vz = t[o + 8] - t[o + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, c2 = cx * cx + cy * cy + cz * cz;
    if (a === b || b === c || a === c || c2 <= diag2 * diag2 * 1e-24) { degenerate++; if (firstFlat < 0) firstFlat = a; continue; }
    good[f] = 1;
    area += Math.sqrt(c2) / 2;
    parent[root(b)] = root(a); parent[root(c)] = root(a);
    for (let k = 0; k < 3; k++) {
      const p = vert[f * 3 + k], q = vert[f * 3 + (k + 1) % 3];
      pair[0] = p < q ? p : q; pair[1] = p < q ? q : p;
      const slot = edges.slot(pair, 0);
      if (edges.id[slot] < 0) { edges.id[slot] = E; lower[E++] = pair[0]; }
      const e = edges.id[slot];
      uses[e]++;
      if (p < q) up[e]++;
    }
  }
  let holes = 0, nonManifold = 0, flipped = 0, firstHole = -1, firstNon = -1, firstFlip = -1;
  const open = new Set<number>();
  for (let e = 0; e < E; e++) {
    const a = lower[e];
    if (uses[e] === 1) { holes++; if (firstHole < 0) firstHole = a; open.add(root(a)); }
    else if (uses[e] > 2) { nonManifold++; if (firstNon < 0) firstNon = a; open.add(root(a)); }
    else if (up[e] !== 1) { flipped++; if (firstFlip < 0) firstFlip = a; open.add(root(a)); }
  }
  // Each piece's volume, from the faces' signed tetrahedra to the origin, in the file's order.
  const shells = new Map<number, number>();
  let volume = 0;
  for (let f = 0; f < n; f++) {
    if (!good[f]) continue;
    const o = f * 9, s = root(vert[f * 3]);
    const v6 = t[o] * (t[o + 4] * t[o + 8] - t[o + 5] * t[o + 7]) - t[o + 1] * (t[o + 3] * t[o + 8] - t[o + 5] * t[o + 6]) + t[o + 2] * (t[o + 3] * t[o + 7] - t[o + 4] * t[o + 6]);
    shells.set(s, (shells.get(s) ?? 0) + v6 / 6);
    volume += v6 / 6;
  }
  let inverted = 0, firstIn = -1;
  for (const [s, v] of shells) if (!open.has(s) && v < 0) { inverted++; if (firstIn < 0) firstIn = s; }
  const warnings: Diag[] = [];
  const w = (code: string, msg: string, hint: string): void => { warnings.push({ code, file, line: 0, msg, hint }); };
  if (holes) w('K371', `${holes} edge${holes > 1 ? 's' : ''} with a face on one side only: the mesh has a hole, so it is not watertight; the first at ${at(firstHole)}`, 'close it with faces that share those edges, or weld the vertices along the seam');
  if (nonManifold) w('K372', `${nonManifold} edge${nonManifold > 1 ? 's' : ''} shared by more than two faces (non-manifold); the first at ${at(firstNon)}`, 'split the pieces that meet there, or remove the extra faces');
  if (degenerate) w('K373', `${degenerate} face${degenerate > 1 ? 's' : ''} with no area (two corners at one place, or all three in a line); the first at ${at(firstFlat)}`, 'remove them, or merge the corners');
  if (flipped) w('K374', `${flipped} edge${flipped > 1 ? 's' : ''} where two faces wind the same way: a face is turned against its neighbours; the first at ${at(firstFlip)}`, 'turn the face around (swap two of its corners) so neighbours wind alike');
  if (shells.size > 1) w('K375', `${shells.size} separate pieces (shells) in one mesh`, 'one part is one piece: join them, or make each its own part');
  if (inverted) w('K376', `${inverted} closed piece${inverted > 1 ? 's are' : ' is'} inside out: ${inverted > 1 ? 'their' : 'its'} faces look inward (negative volume); the first at ${at(firstIn)}`, 'turn every face of it around');
  return {
    stats: { triangles: n, vertices: V, shells: shells.size, watertight: n > 0 && !holes && !nonManifold && !flipped, volume, area, lo, hi, holes, nonManifold, degenerate, flipped, inverted },
    warnings,
  };
}

/** The validator's report: errors and warnings as K377 and K378 (infos and hints are left out). */
async function validate(bytes: Uint8Array, file: string, fetchFile: Fetch): Promise<{ version: string; errors: Diag[]; warnings: Diag[] } | undefined> {
  if (!validatorInstalled()) return undefined;
  const v = await import(VALIDATOR.href);
  const report = await v.validateBytes(bytes, {
    uri: file, writeTimestamp: false, maxIssues: 0,
    externalResourceFunction: (uri: string) => fetchFile(decodeURIComponent(uri)).catch(() => { throw new Error(`cannot read ${uri}`); }),
  });
  const errors: Diag[] = [], warnings: Diag[] = [];
  // One line per issue code, in the order the validator first gives each: the first place, and how many more.
  const seen = new Map<string, { d: Diag; more: number }>();
  for (const m of report.issues?.messages ?? []) {
    if (m.severity !== 0 && m.severity !== 1) continue;
    const had = seen.get(m.code);
    if (had) { had.more++; continue; }
    const d: Diag = { code: m.severity === 0 ? 'K377' : 'K378', file, line: 0, msg: `glTF-Validator ${m.code}${m.pointer ? ` at ${m.pointer}` : ''}${m.offset !== undefined ? ` byte ${m.offset}` : ''}: ${m.message}` };
    seen.set(m.code, { d, more: 0 });
    (m.severity === 0 ? errors : warnings).push(d);
  }
  for (const { d, more } of seen.values()) if (more) d.msg += ` (and ${more} more like it)`;
  return { version: String(report.validatorVersion ?? v.version()), errors, warnings };
}

/**
 * An OBJ's triangles as written (its own units), read as the player reads it (parseObj, web/mesh.ts):
 * a face it would leave out without a word is a fault here, with its line.
 */
export function readObj(text: string): { triangles: Float64Array; faults: { line: number; msg: string }[] } {
  const v: number[][] = [], out: number[] = [], faults: { line: number; msg: string }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const t = raw.trim().split(/\s+/), bad = (msg: string): void => void faults.push({ line: i + 1, msg: `line ${i + 1}: ${msg}` });
    if (t[0] === 'v') {
      const p = [+t[1], +t[2], +t[3]];
      v.push(p);
      if (!p.every(Number.isFinite)) bad('a vertex (v) needs three numbers');
    } else if (t[0] === 'f') {
      const idx = t.slice(1).map((x) => { const n = parseInt(x, 10); return n < 0 ? v.length + n : n - 1; });
      const lost = idx.findIndex((n) => !v[n]);
      if (lost >= 0) return bad(`a face (f) names vertex ${t[lost + 1]}, and ${v.length} are above it, so it is not drawn whole`);
      if (idx.length < 3) return bad('a face (f) needs three corners or more');
      for (let k = 1; k + 1 < idx.length; k++) {
        const tri = [v[idx[0]], v[idx[k]], v[idx[k + 1]]];
        if (tri.every((p) => p.every(Number.isFinite))) for (const p of tri) out.push(...p);
      }
    }
  });
  if (!out.length && !faults.length) faults.push({ line: 0, msg: `it has no faces (f), so nothing is drawn` });
  return { triangles: Float64Array.from(out), faults };
}

/** `check part.obj`: its shape as a GLB's, and what the player would leave out (K382). */
function checkObj(bytes: Uint8Array, file: string): MeshCheck {
  const { triangles: t, faults } = readObj(new TextDecoder().decode(bytes)), s = shape(t, file);
  // Drawn as separate triangles: three corners of a place and a normal, 4 bytes a number.
  const geometry = s.stats.triangles * 72, memory = { geometry, textures: 0, total: geometry };
  const errors: Diag[] = faults.slice(0, 1).map((f) => ({ code: 'K382', file: f.line ? `${file}:${f.line}` : file, line: f.line, msg: f.msg.replace(/^line \d+: /, '') + (faults.length > 1 ? ` (and ${faults.length - 1} more lines)` : ''), hint: 'the player leaves out, without a word, what it cannot read: mend the line, or export the model again' }));
  return { stats: s.stats, warnings: [...s.warnings, ...over(s.stats, memory, file)], errors, memory, collider: collider(s.stats) };
}

/** What is over the budget of one part (K380, K381). */
function over(s: MeshStats, mem: Memory, file: string): Diag[] {
  const out: Diag[] = [];
  if (s.triangles > BUDGET.triangles) out.push({ code: 'K380', file, line: 0, msg: `${s.triangles} triangles, over the budget of ${BUDGET.triangles} for one part`, hint: 'make it with fewer faces (a lower segment count), or split it into parts' });
  if (mem.total > BUDGET.bytes) out.push({ code: 'K381', file, line: 0, msg: `${mb(mem.total)} MB in memory once drawn (geometry ${mb(mem.geometry)}, textures ${mb(mem.textures)}), over the budget of ${mb(BUDGET.bytes)} MB for one part`, hint: 'smaller textures (half the side is a quarter of the bytes), or fewer vertices' });
  return out;
}

/** Everything `check` says of one GLB, glTF or OBJ file. */
export async function checkMesh(bytes: Uint8Array, file: string, fetchFile: Fetch): Promise<MeshCheck> {
  if (/\.obj$/i.test(file)) return checkObj(bytes, file);
  const warnings: Diag[] = [], errors: Diag[] = [], notes: string[] = [];
  const v = await validate(bytes, file, fetchFile);
  if (v) { errors.push(...v.errors); warnings.push(...v.warnings); }
  else warnings.push({ code: 'K379', file, line: 0, msg: 'glTF-Validator is not installed, so the file is not checked against the glTF spec', hint: 'npm ci --prefix tools/gltf-validator' });
  let t = new Float64Array(0), mem: Memory = { geometry: 0, textures: 0, total: 0 };
  try {
    const { json, bin } = parse(bytes);
    t = await triangles(json, bin, fetchFile, notes);
    mem = await memory(json, bin, fetchFile, notes);
  } catch (e) {
    if (!(e instanceof Unreadable) && !(e instanceof SyntaxError) && !(e instanceof RangeError)) throw e;
    // The validator says why in its own words when it is installed; without it, this is the error.
    if (!v || !v.errors.length) errors.push({ code: 'K377', file, line: 0, msg: `cannot be read: ${(e as Error).message}` });
    notes.push('its shape is not checked');
  }
  for (const note of notes) warnings.push({ code: 'K379', file, line: 0, msg: note });
  const s = shape(t, file);
  warnings.push(...s.warnings);
  warnings.push(...over(s.stats, mem, file));
  return { stats: s.stats, warnings, errors, validator: v?.version, memory: mem, collider: collider(s.stats) };
}

const mb = (n: number): string => num(n / (1024 * 1024));

/** The `budget` line: triangles and bytes against the budget of one part (K380, K381). */
export const budgetLine = (s: MeshStats, m: Memory): string =>
  `budget triangles=${s.triangles}/${BUDGET.triangles} bytes=${m.total}/${BUDGET.bytes} geometry=${m.geometry} textures=${m.textures}`;

/** The `collider` line: the rigid shape a scene gives this part (`rigid box` or `rigid hull`), and how much of its box it fills. */
export const colliderLine = (c: Collider): string => `collider ${c.shape} fill=${num(c.fill)}`;

/** The `mesh` line: what was measured, in the units of the file. */
export const statsLine = (s: MeshStats): string =>
  `mesh triangles=${s.triangles} vertices=${s.vertices} shells=${s.shells} watertight=${s.watertight ? 'yes' : 'no'} volume=${num(s.volume)} area=${num(s.area)} box=${[0, 1, 2].map((a) => num(s.hi[a] - s.lo[a])).join('x')} min=${s.lo.map(num).join(',')} degenerate=${s.degenerate}`;
