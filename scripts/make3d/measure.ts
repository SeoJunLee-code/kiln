// Measure a GLB the way the contract says (bench/compare3d/CONTRACT.ko.md, "object.glb를 재는 법"):
// only its triangles, never a name in the file. It imports nothing that makes one (layout.ts, glb.ts),
// so what the maker meant cannot leak into what is measured. Where the contract leaves room, this
// takes the stricter reading; each such place is marked STRICT.
import { decodePng } from '../../src/png.ts';
import { COLORS, DIMS, type Axis, type Spec } from './spec.ts';

export type V3 = [number, number, number];
export interface Box { lo: V3; hi: V3 }
export type Want =
  | { k: 'size'; axis: Axis; m: number }
  | { k: 'has'; color: string }
  | { k: 'count'; color: string; n: number }
  | { k: 'part'; color: string; axis: Axis | 'min' | 'max'; m: number }
  | { k: 'place'; color: string; word: string; of?: string; axis?: Axis }
  | { k: 'move'; how: string; axis: Axis; colors: string[]; amount?: number; n?: number };
/** One piece: triangles of one colour, in one node, joined where their corners are at the same place. */
export interface Piece extends Box { color: string; area: number; node: number; triangles: Float64Array }
export interface Measured extends Box {
  size: V3;
  /** The longest side; every allowance is a share of it. */
  long: number;
  /** The pieces that count: 0.05% of the whole surface or more. */
  pieces: Piece[];
  /** The ones too small to count. */
  crumbs: Piece[];
  /** Pieces per colour when corners closer than 1e-4 of the longest side are one corner too. */
  loose: Record<string, number>;
}
export interface Verdict { want: Want; ok: boolean; got: string }

const AXES: Axis[] = ['x', 'y', 'z'];
const SMALL = 0.0005, OFF = 0.05, EPS = 1e-6;
const num = (v: number): string => String(Number(v.toPrecision(4)) + 0);

// ---- what a spec asks of the object ----

/** What the spec asks, in the order and form of practice.json's `want`. */
export function wantOf(spec: Spec): Want[] {
  const out: Want[] = [];
  for (const [k, axis] of DIMS) if (spec.size[k] !== undefined) out.push({ k: 'size', axis, m: spec.size[k] });
  const colorOf = new Map(spec.parts.map((p) => [p.role, p.color]));
  for (const p of spec.parts) {
    const color = p.color;
    out.push(p.count > 1 ? { k: 'count', color, n: p.count } : { k: 'has', color });
    for (const [k, axis] of [...DIMS, ['thick', 'min'], ['long', 'max']] as const) if (p.size?.[k] !== undefined) out.push({ k: 'part', color, axis, m: p.size[k] });
    for (const q of p.place ?? []) {
      const axis = q.along ?? q.about;
      out.push(axis ? { k: 'place', color, word: q.word, axis } : { k: 'place', color, word: q.word, of: colorOf.get(q.of!)! });
    }
    if (p.move) {
      const { kind, axis, amount, together } = p.move;
      const w: Want = { k: 'move', how: kind, axis, colors: [color, ...attached(spec, p.role)] };
      if (amount !== undefined) w.amount = amount;
      if (!together) w.n = p.count;
      out.push(w);
    }
  }
  return out;
}

/** The colours of the parts joined to `role` by `with`, whichever of the two says so. */
function attached(spec: Spec, role: string): string[] {
  const group = new Set([role]);
  for (let n = 0; n !== group.size;) {
    n = group.size;
    for (const p of spec.parts) if (p.with !== undefined && (group.has(p.role) || group.has(p.with))) group.add(p.role).add(p.with);
  }
  return spec.parts.filter((p) => p.role !== role && group.has(p.role)).map((p) => p.color);
}

// ---- colour ----

/** Linear RGB (what a glTF factor and COLOR_0 hold) to CIELAB, D65. */
function lab([r, g, b]: number[]): V3 {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389 / 27 + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const linear = (byte: number): number => (byte / 255 <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4);
/** '#rrggbb' as linear RGB. */
export const hexLinear = (hex: string): V3 => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16))) as V3;
// The shades the contract gives a name to are colours to be near as well: with the 11 names alone no usual
// CIELAB distance reads all seven as it says (#c03028 is nearer to brown than to red, for one).
const SHADES: Record<string, string> = { '#333333': 'black', '#505050': 'gray', '#c03028': 'red', '#8b0000': 'red', '#000080': 'blue', '#5c4033': 'brown', '#ffc0cb': 'pink' };
const NAMED = [...Object.entries(COLORS).map(([name, hex]) => [hex, name]), ...Object.entries(SHADES)].map(([hex, name]) => ({ name, lab: lab(hexLinear(hex)) }));

/** The name of the listed colour nearest to a linear RGB colour, by distance in CIELAB. */
export function colorName(rgb: number[]): string {
  const at = lab(rgb.map((v) => Math.min(1, Math.max(0, v))));
  let best = '', d = Infinity;
  for (const c of NAMED) { const e = Math.hypot(at[0] - c.lab[0], at[1] - c.lab[1], at[2] - c.lab[2]); if (e < d) { d = e; best = c.name; } }
  return best;
}

// ---- the GLB ----

type J = any;
/** Why a GLB cannot be measured; not measured is not passed. */
export class Unmeasured extends Error {}
const no = (why: string): never => { throw new Unmeasured(`못 잰다: ${why}`); };

/** Every triangle of the GLB's scene, in metres, with its linear colour and the node it is in. */
function triangles(glb: Uint8Array): { pos: number[]; local: number[]; rgb: number[]; node: number[] } {
  const v = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (glb.length < 20 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(4, true) !== 2) no('GLB 2가 아니다');
  const end = Math.min(v.getUint32(8, true), glb.length);
  let json: J, bin: Uint8Array | undefined;
  for (let o = 12; o + 8 <= end;) {
    const len = v.getUint32(o, true), type = v.getUint32(o + 4, true);
    if (o + 8 + len > glb.length) no('잘린 파일이다');
    const data = glb.subarray(o + 8, o + 8 + len);
    if (type === 0x4e4f534a) json ??= JSON.parse(new TextDecoder().decode(data)); else if (type === 0x004e4942) bin ??= data;
    o += 8 + len;
  }
  if (!json) no('JSON이 없다');
  for (const e of [...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])]) if (/draco|meshopt|gpu_instancing/i.test(e)) no(`${e} 확장을 쓴다`);

  const buffers = (json.buffers ?? []).map((b: J, i: number): Uint8Array => {
    if (b.uri === undefined) return i === 0 && bin ? bin : no('버퍼가 파일에 없다');
    const m = /^data:[^,]*;base64,(.*)$/s.exec(b.uri);
    return m ? new Uint8Array(Buffer.from(m[1], 'base64')) : no(`버퍼가 파일 밖에 있다(${b.uri})`);
  });
  const viewBytes = (i: number): Uint8Array => {
    const w = json.bufferViews?.[i] ?? no(`bufferView ${i}가 없다`);
    const from = w.byteOffset ?? 0;
    return (buffers[w.buffer] ?? no('버퍼가 없다')).subarray(from, from + w.byteLength);
  };
  const READ: Record<number, [size: number, max: number, get: (d: DataView, o: number) => number]> = {
    5120: [1, 127, (d, o) => d.getInt8(o)], 5121: [1, 255, (d, o) => d.getUint8(o)],
    5122: [2, 32767, (d, o) => d.getInt16(o, true)], 5123: [2, 65535, (d, o) => d.getUint16(o, true)],
    5125: [4, 4294967295, (d, o) => d.getUint32(o, true)], 5126: [4, 1, (d, o) => d.getFloat32(o, true)],
  };
  /** An accessor as rows of numbers. */
  const accessor = (i: number): { n: number; width: number; at: Float64Array } => {
    const a = json.accessors?.[i] ?? no(`accessor ${i}가 없다`);
    if (a.sparse) no('sparse accessor');
    const width = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type] ?? no(`${a.type} accessor`);
    const [bytes, max, get] = READ[a.componentType] ?? no(`componentType ${a.componentType}`);
    const at = new Float64Array(a.count * width);
    if (a.bufferView === undefined) return { n: a.count, width, at };
    const raw = viewBytes(a.bufferView), d = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const stride = json.bufferViews[a.bufferView].byteStride ?? bytes * width;
    if (a.count && (a.byteOffset ?? 0) + stride * (a.count - 1) + bytes * width > raw.length) no('accessor가 버퍼를 넘는다');
    for (let r = 0; r < a.count; r++) for (let c = 0; c < width; c++) {
      const n = get(d, (a.byteOffset ?? 0) + r * stride + c * bytes);
      at[r * width + c] = a.normalized ? Math.max(n / max, -1) : n;
    }
    return { n: a.count, width, at };
  };

  const means = new Map<number, V3>();
  /** The mean of a texture, in linear light. */
  const mean = (t: number): V3 => {
    const had = means.get(t);
    if (had) return had;
    const tex = json.textures?.[t] ?? no(`텍스처 ${t}가 없다`), img = json.images?.[tex.source] ?? no('텍스처에 그림이 없다(PNG가 아니다)');
    const data = img.bufferView !== undefined ? viewBytes(img.bufferView) : /^data:[^,]*;base64,/.test(img.uri ?? '') ? new Uint8Array(Buffer.from(img.uri.slice(img.uri.indexOf(',') + 1), 'base64')) : no(`텍스처가 파일 밖에 있다(${img.uri})`);
    if (data[0] !== 0x89 || data[1] !== 0x50 || data[2] !== 0x4e || data[3] !== 0x47) no('PNG가 아닌 텍스처');
    const p = decodePng(data), sum: V3 = [0, 0, 0];
    for (let i = 0; i < p.rgba.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += linear(p.rgba[i + c]);
    const out = sum.map((s) => s / (p.width * p.height)) as V3;
    means.set(t, out);
    return out;
  };

  const out = { pos: [] as number[], local: [] as number[], rgb: [] as number[], node: [] as number[] };
  const visit = (id: number, parent: number[], depth: number): void => {
    const node = json.nodes?.[id] ?? no(`노드 ${id}가 없다`);
    if (depth > 200) no('노드가 돌고 돈다');
    if (node.skin !== undefined) no('스킨');
    const m = mul(parent, node.matrix ?? trs(node.translation ?? [0, 0, 0], node.rotation ?? [0, 0, 0, 1], node.scale ?? [1, 1, 1]));
    for (const prim of node.mesh === undefined ? [] : json.meshes?.[node.mesh]?.primitives ?? no(`mesh ${node.mesh}가 없다`)) {
      const mode = prim.mode ?? 4;
      if (mode < 4) continue; // points and lines are not triangles
      if (prim.attributes?.POSITION === undefined) continue;
      const pos = accessor(prim.attributes.POSITION);
      const idx = prim.indices === undefined ? Array.from({ length: pos.n }, (_, i) => i) : accessor(prim.indices).at;
      const mat = prim.material === undefined ? {} : json.materials?.[prim.material] ?? no(`재질 ${prim.material}이 없다`);
      const pbr = mat.pbrMetallicRoughness ?? {}, factor = pbr.baseColorFactor ?? [1, 1, 1, 1];
      const tex = pbr.baseColorTexture ? mean(pbr.baseColorTexture.index) : [1, 1, 1];
      const tint = prim.attributes.COLOR_0 === undefined ? undefined : accessor(prim.attributes.COLOR_0);
      const put = (a: number, b: number, c: number): void => {
        const three = [idx[a], idx[b], idx[c]];
        if (three.some((i) => i >= pos.n)) no('인덱스가 꼭짓점 수를 넘는다');
        for (const i of three) {
          const [x, y, z] = pos.at.subarray(i * 3, i * 3 + 3);
          out.local.push(x, y, z);
          for (let r = 0; r < 3; r++) out.pos.push(m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
        }
        for (let ch = 0; ch < 3; ch++) out.rgb.push(factor[ch] * tex[ch] * (tint ? three.reduce((s, i) => s + tint.at[i * tint.width + ch], 0) / 3 : 1));
        out.node.push(id);
      };
      if (mode === 4) for (let i = 0; i + 2 < idx.length; i += 3) put(i, i + 1, i + 2);
      else if (mode === 5) for (let i = 0; i + 2 < idx.length; i++) put(i, i + 1 + (i & 1), i + 2 - (i & 1));
      else for (let i = 1; i + 1 < idx.length; i++) put(0, i, i + 1);
    }
    for (const c of node.children ?? []) visit(c, m, depth + 1);
  };
  const child = new Set((json.nodes ?? []).flatMap((n: J) => n.children ?? []));
  const roots: number[] = json.scenes?.length ? json.scenes[json.scene ?? 0]?.nodes ?? [] : (json.nodes ?? []).map((_: J, i: number) => i).filter((i: number) => !child.has(i));
  for (const r of roots) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (!out.node.length) no('삼각형이 없다');
  if (!out.pos.every(Number.isFinite)) no('유한하지 않은 자리가 있다');
  return out;
}

/** Column-major 4x4, as glTF has it. */
function mul(a: number[], b: number[]): number[] {
  const o = new Array<number>(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function trs(t: number[], [x, y, z, w]: number[], s: number[]): number[] {
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}

const empty = (): Box => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
const grow = (b: Box, lo: ArrayLike<number>, hi: ArrayLike<number>): void => { for (let a = 0; a < 3; a++) { b.lo[a] = Math.min(b.lo[a], lo[a]); b.hi[a] = Math.max(b.hi[a], hi[a]); } };
const union = (list: Box[]): Box => { const b = empty(); for (const p of list) grow(b, p.lo, p.hi); return b; };

/** Which group each triangle is in: triangles with a corner at the same `key` are in one. */
function groups(n: number, key: (corner: number) => string): number[] {
  const up = Array.from({ length: n }, (_, i) => i), seen = new Map<string, number>();
  const top = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let c = 0; c < n * 3; c++) {
    const k = key(c), t = top((c / 3) | 0), was = seen.get(k);
    if (was === undefined) seen.set(k, t); else up[t] = top(was);
  }
  return up.map((_, i) => top(i));
}

/** Read a GLB's triangles into its size and its pieces. Throws `Unmeasured` for what the contract does not measure. */
export function measure(glb: Uint8Array): Measured {
  const t = triangles(glb), n = t.node.length;
  const names = new Map<string, string>();
  const color = t.node.map((_, i) => {
    const rgb = t.rgb.slice(i * 3, i * 3 + 3), k = rgb.join();
    if (!names.has(k)) names.set(k, colorName(rgb));
    return names.get(k)!;
  });
  const box = empty();
  for (let c = 0; c < n * 3; c++) { const p = t.pos.slice(c * 3, c * 3 + 3); grow(box, p, p); }
  const size = box.hi.map((h, a) => h - box.lo[a]) as V3, long = Math.max(...size);
  const area = (i: number): number => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.pos.slice(i * 9, i * 9 + 9);
    const u = [bx - ax, by - ay, bz - az], v = [cx - ax, cy - ay, cz - az];
    return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  };
  const of = (c: number): string => { const i = (c / 3) | 0; return `${t.node[i]} ${color[i]} `; };
  const split = (group: number[]): Piece[] => {
    const list = new Map<number, number[]>();
    group.forEach((g, i) => { const l = list.get(g); if (l) l.push(i); else list.set(g, [i]); });
    return [...list.values()].map((ids) => {
      const b = empty(), tri = new Float64Array(ids.length * 9);
      let sum = 0;
      ids.forEach((i, j) => {
        for (let c = 0; c < 3; c++) { const p = t.pos.slice(i * 9 + c * 3, i * 9 + c * 3 + 3); grow(b, p, p); tri.set(p, j * 9 + c * 3); }
        sum += area(i);
      });
      return { ...b, color: color[ids[0]], area: sum, node: t.node[ids[0]], triangles: tri };
    });
  };
  // `+ 0` makes -0 and 0 one place.
  const pieces = split(groups(n, (c) => of(c) + (t.local[c * 3] + 0) + ' ' + (t.local[c * 3 + 1] + 0) + ' ' + (t.local[c * 3 + 2] + 0)));
  const step = long * 1e-4;
  const loosePieces = split(groups(n, (c) => of(c) + [0, 1, 2].map((a) => Math.round((t.pos[c * 3 + a] - box.lo[a]) / step)).join(' ')));
  const total = pieces.reduce((s, p) => s + p.area, 0), counts = (p: Piece): boolean => p.area >= SMALL * total;
  const loose: Record<string, number> = {};
  for (const p of loosePieces) if (counts(p)) loose[p.color] = (loose[p.color] ?? 0) + 1;
  return { ...box, size, long, pieces: pieces.filter(counts), crumbs: pieces.filter((p) => !counts(p)), loose };
}

// ---- the verdict ----

const mid = (b: Box): V3 => b.lo.map((l, a) => (l + b.hi[a]) / 2) as V3;
const near = (got: number, want: number): boolean => Math.abs(got - want) <= OFF * want + EPS;

/** Every want about the object against what was measured. A `move` cannot be seen in a GLB and is left out. */
export function judge(m: Measured, want: Want[]): Verdict[] {
  const some = (color: string): Piece[] => m.pieces.filter((p) => p.color === color);
  const many = new Map(want.flatMap((w) => (w.k === 'count' ? [[w.color, w.n] as const] : [])));
  const out: Verdict[] = [];
  for (const w of want) {
    if (w.k === 'move') continue;
    const say = (ok: boolean, got: string): void => { out.push({ want: w, ok, got }); };
    if (w.k === 'size') { const got = m.size[AXES.indexOf(w.axis)]; say(near(got, w.m), num(got)); continue; }
    const mine = some(w.color);
    if (w.k === 'has') { say(mine.length > 0, `${mine.length}조각`); continue; }
    if (w.k === 'count') {
      // STRICT: pieces that all but touch could be read as one, so both ways of joining corners must give the count.
      const joined = m.loose[w.color] ?? 0;
      say(mine.length === w.n && joined === w.n, `${mine.length}조각${joined === mine.length ? '' : `(거의 닿은 꼭짓점을 붙이면 ${joined})`}`);
      continue;
    }
    if (!mine.length) { say(false, `${w.color} 조각이 없다`); continue; }
    const whole = !many.has(w.color); // one part, however many pieces it is made of
    if (w.k === 'part') {
      const got = (whole ? [union(mine)] : mine).map((b) => {
        const s = b.hi.map((h, a) => h - b.lo[a]);
        return w.axis === 'min' ? Math.min(...s) : w.axis === 'max' ? Math.max(...s) : s[AXES.indexOf(w.axis)];
      });
      say(got.every((g) => near(g, w.m)), got.map(num).join(' '));
      continue;
    }
    const why = placed(w, mine, whole, m);
    say(!why, why ?? '맞음');
  }
  return out;
}

/** Why the pieces are not where the word says, or undefined. */
function placed(w: Want & { k: 'place' }, mine: Piece[], whole: boolean, m: Measured): string | undefined {
  const slack = OFF * m.long + EPS;
  const cs = mine.map(mid);
  if (w.word === 'row' || w.word === 'ring') {
    // One part is in a row, or a ring, of one.
    if (whole) return undefined;
    const a = AXES.indexOf(w.axis!), others = [0, 1, 2].filter((i) => i !== a);
    if (w.word === 'row') {
      const at = cs.map((c) => c[a]).sort((x, y) => x - y), gap = at.slice(1).map((v, i) => v - at[i]);
      const mean = gap.reduce((s, g) => s + g, 0) / gap.length;
      // STRICT: "10% on the other axes" is the whole spread, not the distance from the middle.
      const off = Math.max(...others.map((o) => Math.max(...cs.map((c) => c[o])) - Math.min(...cs.map((c) => c[o]))));
      if (off > 0.1 * m.long + EPS) return `다른 축으로 ${num(off)} 벗어난다`;
      // STRICT: two pieces are always evenly spaced, so the line must at least run along the axis.
      if (gap.some((g) => Math.abs(g - mean) > 0.25 * mean + EPS) || mean * gap.length <= off + EPS) return `간격 ${gap.map(num).join(' ')}`;
      return undefined;
    }
    const [u, v] = others, n = cs.length;
    const cu = cs.reduce((s, c) => s + c[u], 0) / n, cv = cs.reduce((s, c) => s + c[v], 0) / n;
    const far = cs.map((c) => Math.hypot(c[u] - cu, c[v] - cv)), mean = far.reduce((s, d) => s + d, 0) / n;
    if (mean < 0.01 * m.long || far.some((d) => Math.abs(d - mean) > 0.15 * mean + EPS)) return `축까지 거리 ${far.map(num).join(' ')}`;
    const deg = cs.map((c) => (Math.atan2(c[v] - cv, c[u] - cu) * 180) / Math.PI).sort((x, y) => x - y), step = 360 / n;
    const gaps = deg.map((d, i) => (i + 1 < n ? deg[i + 1] - d : deg[0] + 360 - d));
    // STRICT: 15 degrees holds from one piece to the next, and for each piece against the even ring that fits best.
    const drift = deg.map((d, i) => d - i * step), fit = drift.reduce((s, d) => s + d, 0) / n;
    if (gaps.some((g) => Math.abs(g - step) > 15 + EPS) || drift.some((d) => Math.abs(d - fit) > 15 + EPS)) return `사이 각도 ${gaps.map(num).join(' ')}`;
    return undefined;
  }

  const refs = m.pieces.filter((p) => p.color === w.of);
  if (!refs.length) return `기준 ${w.of} 조각이 없다`;
  const ref = union(refs), rc = mid(ref);
  if (w.word === 'corners') {
    const far = (c: V3, a: number): boolean => Math.abs(c[a] - rc[a]) > (ref.hi[a] - ref.lo[a]) / 4;
    const stray = cs.filter((c) => !far(c, 0) || !far(c, 2));
    if (stray.length) return `귀퉁이가 아닌 것 ${stray.length}개`;
    const quarters = new Set(cs.map((c) => `${c[0] > rc[0]} ${c[2] > rc[2]}`));
    return quarters.size === 4 ? undefined : `네 귀퉁이 중 ${quarters.size}곳`;
  }
  // STRICT: a part of one is asked about as a whole and piece by piece.
  const boxes: Box[] = whole && mine.length > 1 ? [union(mine), ...mine] : mine;
  if (w.word === 'inside') {
    const out = Math.max(...boxes.flatMap((b) => [0, 1, 2].flatMap((a) => [ref.lo[a] - b.lo[a], b.hi[a] - ref.hi[a]])));
    return out <= slack ? undefined : `${num(out)} 튀어나온다`;
  }
  if (w.word === 'sides') {
    const left = cs.filter((c) => c[0] < rc[0] && c[0] <= ref.lo[0] + slack).length, right = cs.filter((c) => c[0] > rc[0] && c[0] >= ref.hi[0] - slack).length;
    return left + right === cs.length && Math.abs(left - right) <= cs.length % 2 ? undefined : `왼쪽 ${left}개, 오른쪽 ${right}개, 모두 ${cs.length}개`;
  }
  const side = ({ left: [0, -1], right: [0, 1], below: [1, -1], above: [1, 1], back: [2, -1], front: [2, 1] } as Record<string, [number, number]>)[w.word];
  if (!side) return `모르는 낱말 ${w.word}`;
  const [a, sign] = side;
  const short = Math.max(...boxes.map((b) => (sign > 0 ? ref.hi[a] - mid(b)[a] : mid(b)[a] - ref.lo[a])));
  return short <= slack ? undefined : `${num(short)} 모자란다`;
}

// ---- gaps ----

/**
 * The widest gap that must be bridged for every piece to hang together, as a share of the longest side.
 * STRICT: crumbs are pieces here, and the gap is between surfaces, so a piece buried in another without
 * reaching its surface is apart from it.
 */
export function gaps(m: Measured): number {
  const all = [...m.pieces, ...m.crumbs].map((p) => ({ p, boxes: trianglesBoxes(p.triangles) }));
  const reach = all.map(() => Infinity), left = new Set(all.keys());
  let at = 0, widest = 0;
  left.delete(0);
  while (left.size) {
    let next = -1;
    for (const i of left) {
      reach[i] = apart(all[at], all[i], reach[i]);
      if (next < 0 || reach[i] < reach[next]) next = i;
    }
    widest = Math.max(widest, reach[next]);
    left.delete(next);
    at = next;
  }
  return widest / m.long;
}

interface Shell { p: Piece; boxes: Float64Array }
function trianglesBoxes(t: Float64Array): Float64Array {
  const out = new Float64Array((t.length / 9) * 6);
  for (let i = 0, o = 0; i < t.length; i += 9, o += 6) for (let a = 0; a < 3; a++) {
    out[o + a] = Math.min(t[i + a], t[i + 3 + a], t[i + 6 + a]);
    out[o + 3 + a] = Math.max(t[i + a], t[i + 3 + a], t[i + 6 + a]);
  }
  return out;
}
const boxGap = (al: ArrayLike<number>, ah: ArrayLike<number>, bl: ArrayLike<number>, bh: ArrayLike<number>, i = 0, j = 0, k = 0, l = 0): number => {
  let s = 0;
  for (let a = 0; a < 3; a++) { const d = Math.max(al[i + a] - bh[l + a], bl[k + a] - ah[j + a], 0); s += d * d; }
  return Math.sqrt(s);
};
/** The distance between two pieces' surfaces, or `best` when that is less. */
function apart(a: Shell, b: Shell, best: number): number {
  if (boxGap(a.p.lo, a.p.hi, b.p.lo, b.p.hi) >= best) return best;
  // Only triangles that could beat `best`, nearest to the other piece first.
  const order = (s: Shell, o: Box): number[] => Array.from({ length: s.boxes.length / 6 }, (_, i) => [boxGap(s.boxes, s.boxes, o.lo, o.hi, i * 6, i * 6 + 3), i]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
  const bs = order(b, a.p);
  for (const i of order(a, b.p)) {
    if (boxGap(a.boxes, a.boxes, b.p.lo, b.p.hi, i * 6, i * 6 + 3) >= best) break;
    for (const j of bs) {
      if (boxGap(a.boxes, a.boxes, b.boxes, b.boxes, i * 6, i * 6 + 3, j * 6, j * 6 + 3) >= best) continue;
      best = Math.min(best, triangleGap(a.p.triangles.subarray(i * 9, i * 9 + 9), b.p.triangles.subarray(j * 9, j * 9 + 9)));
      if (best === 0) return 0;
    }
  }
  return best;
}

type P = ArrayLike<number>;
const sub = (a: P, b: P): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P, b: P): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (v: number): number => Math.min(1, Math.max(0, v));

/** The distance between two triangles: 0 when they cross, else from a corner to a face or from an edge to an edge. */
function triangleGap(s: Float64Array, t: Float64Array): number {
  const A = [0, 3, 6].map((i) => s.subarray(i, i + 3)), B = [0, 3, 6].map((i) => t.subarray(i, i + 3));
  let best = Infinity;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) best = Math.min(best, segmentGap(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]));
  for (const [X, Y] of [[A, B], [B, A]]) {
    const n = cross(sub(Y[1], Y[0]), sub(Y[2], Y[0])), nn = dot(n, n);
    if (nn < 1e-30) continue; // a triangle with no area is its edges
    const over = (p: P): boolean => [0, 1, 2].every((e) => dot(cross(sub(Y[(e + 1) % 3], Y[e]), sub(p, Y[e])), n) >= 0);
    const h = X.map((p) => dot(sub(p, Y[0]), n));
    for (let i = 0; i < 3; i++) {
      if (over(X[i])) best = Math.min(best, Math.abs(h[i]) / Math.sqrt(nn));
      const j = (i + 1) % 3;
      if (h[i] * h[j] < 0) {
        const k = h[i] / (h[i] - h[j]), d = sub(X[j], X[i]);
        if (over([X[i][0] + k * d[0], X[i][1] + k * d[1], X[i][2] + k * d[2]])) return 0;
      }
    }
  }
  return best;
}
function segmentGap(p: P, p2: P, q: P, q2: P): number {
  const d = sub(p2, p), e = sub(q2, q), r = sub(p, q), a = dot(d, d), b = dot(d, e), c = dot(d, r), f = dot(e, r), g = dot(e, e);
  let s = 0, t = 0;
  if (a > 0 && g > 0) {
    const den = a * g - b * b;
    s = den > 1e-14 * a * g ? clamp((b * f - c * g) / den) : 0;
    t = (b * s + f) / g;
    if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
  } else if (a > 0) s = clamp(-c / a);
  else if (g > 0) t = clamp(f / g);
  return Math.hypot(r[0] + s * d[0] - t * e[0], r[1] + s * d[1] - t * e[1], r[2] + s * d[2] - t * e[2]);
}
