// The ruler of bench/compare3d/CONTRACT.ko.md: what a spec asks for (`wantOf`), and whether a GLB
// (`measureObject`: item 4 and the touching of item 3) and a folder with its scene (`measureScene`:
// item 5) have it. Written from the contract's words alone; it knows nothing of how a maker works.
// Where the words can be read two ways it takes the stricter one, marked STRICT below.
// scripts/check3d.ts runs it over folders and suites; a maker may import it to check itself.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodePng } from '../../src/png.ts';

export type Axis = 'x' | 'y' | 'z';
export interface Place { word: string; of?: string; along?: Axis; about?: Axis }
export interface Move { kind: 'turn' | 'slide' | 'spin'; axis: Axis; amount?: number; together?: boolean }
export interface Part { role: string; count: number; color: string; size?: Record<string, number>; place?: Place[]; move?: Move; with?: string }
export interface Spec { name: string; size: Record<string, number>; parts: Part[] }
export interface Want {
  k: 'size' | 'has' | 'count' | 'part' | 'place' | 'move';
  axis?: string; m?: number; color?: string; n?: number; word?: string; of?: string; how?: string; colors?: string[]; amount?: number;
}
/** One thing measured. `item` is the contract's item it belongs to; `why` says what is wrong when `ok` is false. */
export interface Check { item: 1 | 3 | 4 | 5; name: string; ok: boolean; why: string[] }
/** `notes` fail nothing: what the contract does not ask but its author would want to see. */
export interface Report { ok: boolean; checks: Check[]; notes: string[] }

const AXES: Axis[] = ['x', 'y', 'z'];
const DIMS: Record<string, string> = { width: 'x', height: 'y', depth: 'z', thick: 'min', long: 'max' };
const REFS = ['above', 'below', 'left', 'right', 'front', 'back', 'sides', 'inside', 'corners'];
const n3 = (v: number): string => String(Number(v.toFixed(3)));
const near = (got: number, want: number): boolean => Math.abs(got - want) <= 0.05 * Math.abs(want) + 1e-9;

// ---------------------------------------------------------------- the spec

/** The roles that go with `part` when it moves: joined by `with` either way and onward, but not through a part that moves by itself. */
function carried(spec: Spec, part: Part): Part[] {
  const seen = new Set([part.role]), todo = [part];
  while (todo.length) {
    const p = todo.pop()!;
    for (const q of spec.parts) if (!seen.has(q.role) && !q.move && (q.with === p.role || p.with === q.role)) { seen.add(q.role); todo.push(q); }
  }
  return spec.parts.filter((p) => p !== part && seen.has(p.role));
}

/** What the spec asks for, as the list `want` of practice.json. */
export function wantOf(spec: Spec): Want[] {
  const out: Want[] = [], colorOf = (role?: string): string | undefined => spec.parts.find((p) => p.role === role)?.color;
  for (const [k, m] of Object.entries(spec.size ?? {})) out.push({ k: 'size', axis: DIMS[k], m });
  for (const p of spec.parts) {
    const color = p.color;
    out.push(p.count > 1 ? { k: 'count', color, n: p.count } : { k: 'has', color });
    for (const [k, m] of Object.entries(p.size ?? {})) out.push({ k: 'part', color, axis: DIMS[k], m });
    for (const w of p.place ?? []) out.push(w.of !== undefined ? { k: 'place', color, word: w.word, of: colorOf(w.of)! } : { k: 'place', color, word: w.word, axis: w.along ?? w.about });
    if (p.move) {
      const { kind, axis, amount, together } = p.move;
      out.push({ k: 'move', how: kind, axis, colors: [color, ...carried(spec, p).map((q) => q.color)], ...(amount !== undefined && { amount }), ...(!together && { n: p.count }) });
    }
  }
  return out;
}

/** The fields of a spec that break the contract, each `path reason`; none for a good spec. */
export function specFaults(s: any): string[] {
  const out: string[] = [], bad = (at: string, why: string): void => void out.push(`${at} ${why}`);
  const obj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const keys = (o: Record<string, unknown>, at: string, allow: string[]): void => { for (const k of Object.keys(o)) if (!allow.includes(k)) bad(at + k, 'unknown field'); };
  const pos = (v: unknown, at: string): boolean => (typeof v === 'number' && Number.isFinite(v) && v > 0) || (bad(at, 'not a number above 0'), false);
  const axis = (v: unknown, at: string): void => { if (!AXES.includes(v as Axis)) bad(at, 'not x, y or z'); };
  if (!obj(s)) return ['spec not an object'];
  keys(s, '', ['name', 'size', 'parts']);
  if (typeof s.name !== 'string' || !s.name) bad('name', 'no name');
  const whole: Record<string, number> = {};
  if (!obj(s.size)) bad('size', 'no size');
  else { keys(s.size, 'size.', ['width', 'height', 'depth']); for (const k of ['width', 'height', 'depth']) if (k in s.size && pos(s.size[k], `size.${k}`)) whole[k] = s.size[k]; }
  if (!Array.isArray(s.parts) || !s.parts.length) return bad('parts', 'no parts'), out;
  const roles = s.parts.map((p: any) => p?.role), colors = s.parts.map((p: any) => p?.color);
  const least = Math.min(...Object.values(whole)), all3 = Object.keys(whole).length === 3;
  s.parts.forEach((p: any, i: number) => {
    const at = `parts[${i}]`;
    if (!obj(p)) return bad(at, 'not an object');
    keys(p, `${at}.`, ['role', 'count', 'color', 'size', 'place', 'move', 'with']);
    if (typeof p.role !== 'string' || !p.role) bad(`${at}.role`, 'no role');
    else if (roles.indexOf(p.role) !== i) bad(`${at}.role`, 'said twice');
    if (!Number.isInteger(p.count) || p.count < 1) bad(`${at}.count`, 'not a whole number from 1');
    if (!Object.hasOwn(COLORS, p.color)) bad(`${at}.color`, 'not one of the 11 colors');
    else if (colors.indexOf(p.color) !== i) bad(`${at}.color`, 'another part has this color');
    const size: Record<string, number> = {};
    if (p.size !== undefined) {
      if (!obj(p.size)) bad(`${at}.size`, 'not an object');
      else {
        keys(p.size, `${at}.size.`, Object.keys(DIMS));
        for (const k of Object.keys(DIMS)) if (k in p.size && pos(p.size[k], `${at}.size.${k}`)) size[k] = p.size[k];
        for (const k of ['width', 'height', 'depth']) if (size[k] > whole[k]) bad(`${at}.size.${k}`, 'larger than the whole');
        if (size.thick > least) bad(`${at}.size.thick`, 'thicker than the whole');
        if (all3 && size.long > Math.max(...Object.values(whole))) bad(`${at}.size.long`, 'longer than the whole');
        for (const k of ['width', 'height', 'depth', 'long']) if (size.thick > size[k]) bad(`${at}.size.thick`, `more than its ${k}`);
        for (const k of ['width', 'height', 'depth']) if (size[k] > size.long) bad(`${at}.size.long`, `less than its ${k}`);
      }
    }
    if (p.place !== undefined) {
      if (!Array.isArray(p.place)) bad(`${at}.place`, 'not a list');
      else p.place.forEach((w: any, j: number) => {
        const a = `${at}.place[${j}]`;
        if (!obj(w)) return bad(a, 'not an object');
        if (REFS.includes(w.word)) {
          keys(w, `${a}.`, ['word', 'of']);
          if (!roles.includes(w.of) || w.of === p.role) bad(`${a}.of`, 'no such other part');
        } else if (w.word === 'row') {
          keys(w, `${a}.`, ['word', 'along']); axis(w.along, `${a}.along`);
          const dim = Object.keys(DIMS).find((k) => DIMS[k] === w.along)!, one = size[dim] ?? size.thick;
          if (one * p.count > whole[dim]) bad(`${at}.count`, 'in a row they are longer than the whole');
        } else if (w.word === 'ring') { keys(w, `${a}.`, ['word', 'about']); axis(w.about, `${a}.about`); } else bad(`${a}.word`, 'unknown word');
      });
    }
    if (p.move !== undefined) {
      const a = `${at}.move`;
      if (!obj(p.move)) bad(a, 'not an object');
      else {
        keys(p.move, `${a}.`, ['kind', 'axis', 'together', ...(p.move.kind === 'spin' ? [] : ['amount'])]);
        if (!['turn', 'slide', 'spin'].includes(p.move.kind)) bad(`${a}.kind`, 'unknown word');
        axis(p.move.axis, `${a}.axis`);
        if (p.move.kind !== 'spin') pos(p.move.amount, `${a}.amount`);
        if ('together' in p.move && typeof p.move.together !== 'boolean') bad(`${a}.together`, 'not true or false');
      }
    }
    if (p.with !== undefined && (!roles.includes(p.with) || p.with === p.role)) bad(`${at}.with`, 'no such other part');
  });
  return out;
}

// ---------------------------------------------------------------- colors

const COLORS: Record<string, string> = { black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', orange: '#ff8000', yellow: '#ffe000', green: '#00a000', blue: '#0050ff', purple: '#8000c0', pink: '#ff80c0', brown: '#8b4513' };
// The contract also says how these seven are read. Nearest in CIELAB to the eleven alone reads four of
// them otherwise (#8b0000 as brown, #000080 as purple ...), so they are anchors of their own.
const SHADES: Record<string, string> = { '#333333': 'black', '#505050': 'gray', '#c03028': 'red', '#8b0000': 'red', '#000080': 'blue', '#5c4033': 'brown', '#ffc0cb': 'pink' };
type V3 = [number, number, number];
const decode = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encode = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** CIELAB (D65) of a linear color. */
function lab([r, g, b]: number[]): V3 {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const unhex = (h: string): number[] => [1, 3, 5].map((i) => decode(parseInt(h.slice(i, i + 2), 16) / 255));
const NAMED = Object.entries(COLORS).map(([name, h]): [string, V3] => [name, lab(unhex(h))]);
const ANCHORS = [...NAMED, ...Object.entries(SHADES).map(([h, name]): [string, V3] => [name, lab(unhex(h))])];
/** The name a linear color is read as, and whether both readings of the contract agree (or it is all but one of the listed colors). */
export function colorName(c: number[]): { name: string; sure: boolean; hex: string } {
  const l = lab(c), best = (from: [string, V3][]): [string, number] => from.map(([n, a]): [string, number] => [n, Math.hypot(a[0] - l[0], a[1] - l[1], a[2] - l[2])]).reduce((a, b) => (b[1] < a[1] ? b : a));
  const [name, off] = best(ANCHORS), hex = `#${c.map((v) => Math.round(encode(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('')}`;
  return { name, sure: off < 5 || best(NAMED)[0] === name, hex };
}

// ---------------------------------------------------------------- the GLB

/** Same-colored triangles of one node, joined where corners share a place. */
export interface Piece { color: string; hex: string; lo: V3; hi: V3; area: number; tris: number[][] }
export interface Model { lo: V3; hi: V3; area: number; pieces: Piece[]; /** colors whose pieces come out as another number when corners all but touching are joined */ loose: string[]; unsure: string[] }

const mul4 = (a: number[], b: number[]): number[] => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
function local(n: any): number[] {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
    2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, t[0], t[1], t[2], 1];
}

/** Reads a GLB into colored pieces, in metres as glTF has them (y up). Throws on what the contract says is not measured. */
export function readModel(bytes: Uint8Array): Model {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), no = (m: string): never => { throw new Error(m); };
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) no('not a GLB (version 2)');
  if (buf.readUInt32LE(8) > buf.length) no('the GLB is cut short');
  let g: any, bin: Buffer | undefined;
  for (let at = 12; at + 8 <= buf.readUInt32LE(8);) {
    const len = buf.readUInt32LE(at), type = buf.readUInt32LE(at + 4), body = buf.subarray(at + 8, at + 8 + len);
    if (type === 0x4e4f534a) g ??= JSON.parse(body.toString('utf8')); else if (type === 0x004e4942) bin ??= body;
    at += 8 + len;
  }
  if (!g) no('the GLB has no JSON');
  for (const e of [...(g.extensionsUsed ?? []), ...(g.extensionsRequired ?? [])]) if (/draco|meshopt/i.test(e)) no(`not measured: compressed (${e})`);
  if (g.skins?.length) no('not measured: a skin');
  const buffers = (g.buffers ?? []).map((b: any, i: number) => {
    if (b.uri === undefined) return i === 0 && bin ? bin : no('a buffer without bytes');
    const m = /^data:[^,]*;base64,/.exec(b.uri);
    return m ? Buffer.from(b.uri.slice(m[0].length), 'base64') : no('not measured: a buffer outside the file');
  });
  const view = (i: number): Buffer => { const v = g.bufferViews[i], o = v.byteOffset ?? 0; return buffers[v.buffer].subarray(o, o + v.byteLength); };
  const accessor = (i: number): { n: number; data: number[] } => {
    const a = g.accessors[i], n = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[a.type] ?? no(`accessor ${a.type}`);
    if (a.sparse) no('not measured: a sparse accessor');
    const size = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[a.componentType] ?? no('accessor type'), data = new Array<number>(a.count * n).fill(0);
    if (a.bufferView === undefined) return { n, data };
    const b = view(a.bufferView), stride = g.bufferViews[a.bufferView].byteStride ?? n * size;
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
      const o = (a.byteOffset ?? 0) + k * stride + c * size;
      let v = a.componentType === 5126 ? b.readFloatLE(o) : a.componentType === 5125 ? b.readUInt32LE(o) : a.componentType === 5123 ? b.readUInt16LE(o) : a.componentType === 5122 ? b.readInt16LE(o) : a.componentType === 5121 ? b.readUInt8(o) : b.readInt8(o);
      if (a.normalized) v = Math.max(-1, v / ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType]);
      data[k * n + c] = v;
    }
    return { n, data };
  };
  // A texture's average, in light (what the eye adds up) and in the file's own numbers. STRICT: both must be read as one name.
  const averages = new Map<number, number[][]>();
  const average = (i: number): number[][] => {
    let r = averages.get(i);
    if (!r) {
      const im = g.images?.[g.textures[i].source] ?? no('a texture without an image'), data = /^data:[^,]*;base64,/.exec(im.uri ?? '');
      if (im.uri !== undefined && !data) no('not measured: a texture outside the file');
      const file = data ? Buffer.from(im.uri.slice(data[0].length), 'base64') : view(im.bufferView);
      if (file.length < 8 || file.readUInt32BE(0) !== 0x89504e47) no('not measured: a texture that is not PNG');
      const { rgba } = decodePng(file), light = [0, 0, 0], raw = [0, 0, 0], n = rgba.length / 4;
      for (let p = 0; p < rgba.length; p += 4) for (let c = 0; c < 3; c++) { light[c] += decode(rgba[p + c] / 255) / n; raw[c] += rgba[p + c] / 255 / n; }
      averages.set(i, r = [light, raw.map(decode)]);
    }
    return r;
  };

  const model: Model = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0, pieces: [], loose: [], unsure: [] };
  const unsure = new Map<string, number>(), nodes: { tris: number[][]; keys: string[][]; colors: string[]; hexes: string[] }[] = [];
  const names = new Map<string, ReturnType<typeof colorName>>();
  const walk = (i: number, up: number[], deep: number): void => {
    if (deep > 200) no('nodes in a ring');
    const n = g.nodes[i], m = mul4(up, local(n)), mesh = n.mesh === undefined ? undefined : g.meshes[n.mesh];
    if ((n.weights ?? mesh?.weights ?? []).some((w: number) => w)) no('not measured: morph targets in use');
    const own = { tris: [] as number[][], keys: [] as string[][], colors: [] as string[], hexes: [] as string[] };
    for (const p of mesh?.primitives ?? []) {
      const mode = p.mode ?? 4;
      if (mode < 4 || p.attributes?.POSITION === undefined) continue;
      const at = accessor(p.attributes.POSITION).data, col = p.attributes.COLOR_0 === undefined ? undefined : accessor(p.attributes.COLOR_0);
      const idx = p.indices === undefined ? Array.from({ length: at.length / 3 }, (_, k) => k) : accessor(p.indices).data;
      const pbr = p.material === undefined ? undefined : g.materials[p.material].pbrMetallicRoughness, f = pbr?.baseColorFactor ?? [1, 1, 1, 1];
      const texs = pbr?.baseColorTexture ? average(pbr.baseColorTexture.index) : [[1, 1, 1]];
      const corners: number[][] = [];
      if (mode === 4) for (let k = 0; k + 2 < idx.length; k += 3) corners.push([idx[k], idx[k + 1], idx[k + 2]]);
      else for (let k = 0; k + 2 < idx.length; k++) corners.push(mode === 5 ? [idx[k], idx[k + 1 + (k % 2)], idx[k + 2 - (k % 2)]] : [idx[0], idx[k + 1], idx[k + 2]]);
      for (const t of corners) {
        if (t.some((v) => v * 3 + 2 >= at.length)) no('an index past the vertices');
        const tri: number[] = [];
        for (const v of t) { const [x, y, z] = at.slice(v * 3, v * 3 + 3); for (let a = 0; a < 3; a++) tri.push(m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a]); }
        if (!tri.every(Number.isFinite)) no('a corner that is not a number');
        const base = [0, 1, 2].map((c) => f[c] * (col ? t.reduce((s, v) => s + col.data[v * col.n + c], 0) / 3 : 1)), key = `${base.join()}/${pbr?.baseColorTexture?.index}`;
        let c = names.get(key);
        if (!c) {
          const all = texs.map((x) => colorName(base.map((v, a) => v * x[a])));
          names.set(key, c = { ...all[0], sure: all.every((x) => x.sure && x.name === all[0].name) });
        }
        const area = areaOf(tri);
        model.area += area;
        if (!c.sure) unsure.set(c.hex, (unsure.get(c.hex) ?? 0) + area);
        for (let k = 0; k < 9; k++) { model.lo[k % 3] = Math.min(model.lo[k % 3], tri[k]); model.hi[k % 3] = Math.max(model.hi[k % 3], tri[k]); }
        own.tris.push(tri); own.keys.push(t.map((v) => `${at[v * 3] + 0},${at[v * 3 + 1] + 0},${at[v * 3 + 2] + 0}`)); own.colors.push(c.name); own.hexes.push(c.hex);
      }
    }
    if (own.tris.length) nodes.push(own);
    for (const k of n.children ?? []) walk(k, m, deep + 1);
  };
  const kids = new Set((g.nodes ?? []).flatMap((n: any) => n.children ?? [])), scene = g.scenes?.[g.scene ?? 0];
  for (const r of scene ? scene.nodes ?? [] : (g.nodes ?? []).map((_: unknown, i: number) => i).filter((i: number) => !kids.has(i))) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 0);
  if (!nodes.length || !model.area) no('no triangles');
  // Pieces: by the very same corner places, and again with corners a hair apart joined. STRICT: the two must count the same.
  const grid = 1e-5 * longest(model), counts = [new Map<string, number>(), new Map<string, number>()];
  for (const [pass, tally] of counts.entries()) for (const o of nodes) {
    const root = o.tris.map((_, i) => i), top = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, first = new Map<string, number>();
    o.tris.forEach((t, i) => {
      for (let v = 0; v < 3; v++) {
        const key = `${o.colors[i]} ${pass ? [0, 1, 2].map((a) => Math.round(t[v * 3 + a] / grid)).join() : o.keys[i][v]}`, j = first.get(key);
        if (j === undefined) first.set(key, i); else root[top(i)] = top(j);
      }
    });
    const by = new Map<number, Piece>();
    o.tris.forEach((t, i) => {
      let p = by.get(top(i));
      if (!p) by.set(top(i), p = { color: o.colors[i], hex: o.hexes[i], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0, tris: [] });
      for (let k = 0; k < 9; k++) { p.lo[k % 3] = Math.min(p.lo[k % 3], t[k]); p.hi[k % 3] = Math.max(p.hi[k % 3], t[k]); }
      p.area += areaOf(t); p.tris.push(t);
    });
    for (const p of by.values()) { if (p.area >= SMALL * model.area) tally.set(p.color, (tally.get(p.color) ?? 0) + 1); if (!pass) model.pieces.push(p); }
  }
  model.loose = [...counts[0]].filter(([c, n]) => counts[1].get(c) !== n).map(([c, n]) => `${c}: ${n}, or ${counts[1].get(c) ?? 0} with corners ${n3(grid * 1000)} mm apart joined`);
  model.unsure = [...unsure].filter(([, a]) => a >= SMALL * model.area).map(([h]) => h);
  return model;
}
/** Pieces under this share of the whole surface are not counted. */
const SMALL = 0.0005;
const longest = (m: { lo: V3; hi: V3 }): number => Math.max(...AXES.map((_, a) => m.hi[a] - m.lo[a]));
const areaOf = (t: number[]): number => {
  const u = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], v = [t[6] - t[0], t[7] - t[1], t[8] - t[2]];
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
};

// ---------------------------------------------------------------- touching

const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: number[], b: number[]): number[] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
function edges(p: number[], q: number[], r: number[], s: number[]): number {
  const u = minus(q, p), v = minus(s, r), w = minus(p, r), a = dot(u, u), e = dot(v, v), f = dot(v, w), c = dot(u, w), b = dot(u, v), d = a * e - b * b;
  let i = 0, j = 0;
  if (a <= 1e-18) j = e <= 1e-18 ? 0 : clamp(f / e);
  else if (e <= 1e-18) i = clamp(-c / a);
  else {
    i = d > 1e-18 ? clamp((b * f - c * e) / d) : 0;
    j = (b * i + f) / e;
    if (j < 0) { j = 0; i = clamp(-c / a); } else if (j > 1) { j = 1; i = clamp((b - c) / a); }
  }
  return Math.hypot(...[0, 1, 2].map((k) => w[k] + u[k] * i - v[k] * j));
}
/** Distance from a point to the inside of a triangle along its normal; Infinity when it is not over it (the edges answer then). */
function over(p: number[], a: number[], b: number[], c: number[]): number {
  const n = cross(minus(b, a), minus(c, a)), l = Math.hypot(...n);
  if (l < 1e-18) return Infinity;
  for (const [s, t] of [[a, b], [b, c], [c, a]]) if (dot(cross(minus(t, s), minus(p, s)), n) < 0) return Infinity;
  return Math.abs(dot(minus(p, a), n)) / l;
}
/** Whether the segment p-q goes through the triangle. */
function through(p: number[], q: number[], a: number[], b: number[], c: number[]): boolean {
  const n = cross(minus(b, a), minus(c, a)), dp = dot(minus(p, a), n), dq = dot(minus(q, a), n);
  if (dp * dq > 0 || dp === dq) return false;
  const k = dp / (dp - dq), at = [0, 1, 2].map((i) => p[i] + (q[i] - p[i]) * k);
  return over(at, a, b, c) < Infinity;
}
function closer(s: number[], t: number[], gap: number): boolean {
  const A = [s.slice(0, 3), s.slice(3, 6), s.slice(6, 9)], B = [t.slice(0, 3), t.slice(3, 6), t.slice(6, 9)];
  for (let i = 0; i < 3; i++) {
    if (over(A[i], B[0], B[1], B[2]) <= gap || over(B[i], A[0], A[1], A[2]) <= gap) return true;
    if (through(A[i], A[(i + 1) % 3], B[0], B[1], B[2]) || through(B[i], B[(i + 1) % 3], A[0], A[1], A[2])) return true;
    for (let j = 0; j < 3; j++) if (edges(A[i], A[(i + 1) % 3], B[j], B[(j + 1) % 3]) <= gap) return true;
  }
  return false;
}
function apart(alo: number[], ahi: number[], blo: number[], bhi: number[]): number {
  let s = 0;
  for (let k = 0; k < 3; k++) { const d = Math.max(alo[k] - bhi[k], blo[k] - ahi[k]); if (d > 0) s += d * d; }
  return Math.sqrt(s);
}
const span = (t: number[]): [number[], number[]] => [[0, 1, 2].map((k) => Math.min(t[k], t[k + 3], t[k + 6])), [0, 1, 2].map((k) => Math.max(t[k], t[k + 3], t[k + 6]))];
/** Whether the surfaces of two pieces come within `gap` somewhere. STRICT: a piece floating inside a closed one does not touch it. */
function touch(a: Piece, b: Piece, gap: number): boolean {
  if (apart(a.lo, a.hi, b.lo, b.hi) > gap) return false;
  const cut = (p: Piece, q: Piece): { t: number[]; lo: number[]; hi: number[] }[] => p.tris.map((t) => { const [lo, hi] = span(t); return { t, lo, hi }; }).filter((x) => apart(x.lo, x.hi, q.lo, q.hi) <= gap);
  const A = cut(a, b), B = cut(b, a);
  for (const x of A) for (const y of B) if (apart(x.lo, x.hi, y.lo, y.hi) <= gap && closer(x.t, y.t, gap)) return true;
  return false;
}
/** The pieces in groups that touch (the largest group first). */
function groups(m: Model, pieces = m.pieces): Piece[][] {
  const gap = 0.02 * longest(m), left = new Set(pieces), out: Piece[][] = [];
  while (left.size) {
    const first = left.values().next().value!, group = [first];
    left.delete(first);
    for (const p of group) for (const q of [...left]) if (touch(p, q, gap)) { left.delete(q); group.push(q); }
    out.push(group);
  }
  return out.sort((a, b) => b.length - a.length);
}

// ---------------------------------------------------------------- item 4

const boxOf = (ps: Piece[]): { lo: V3; hi: V3 } => ({ lo: [0, 1, 2].map((a) => Math.min(...ps.map((p) => p.lo[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...ps.map((p) => p.hi[a]))) as V3 });
const show = (v: number[]): string => v.map(n3).join(',');

/** Whether the centers stand in an even line along axis `a`; what is wrong, or ''. */
function line(cs: number[][], a: number, long: number): string {
  if (cs.length < 2) return '';
  const at = cs.map((c) => c[a]).sort((x, y) => x - y), gaps = at.slice(1).map((v, i) => v - at[i]), mean = (at[at.length - 1] - at[0]) / gaps.length;
  if (mean < 0.001 * long) return 'all at one place along the axis';
  if (gaps.some((g) => Math.abs(g - mean) > 0.25 * mean + 1e-9)) return `gaps ${show(gaps)} are more than 25% off their mean ${n3(mean)}`;
  // STRICT: 10% is the whole spread, not the way from the middle.
  for (let b = 0; b < 3; b++) if (b !== a) { const s = Math.max(...cs.map((c) => c[b])) - Math.min(...cs.map((c) => c[b])); if (s > 0.1 * long + 1e-9) return `${n3(s)} apart along ${AXES[b]} (up to ${n3(0.1 * long)})`; }
  return '';
}
function around(cs: number[][], a: number, long: number): string {
  if (cs.length < 2) return '';
  const [u, v] = [(a + 1) % 3, (a + 2) % 3], n = cs.length, mid = [u, v].map((k) => cs.reduce((s, c) => s + c[k], 0) / n);
  const r = cs.map((c) => Math.hypot(c[u] - mid[0], c[v] - mid[1])), mean = r.reduce((s, x) => s + x, 0) / n;
  if (mean < 0.001 * long) return 'all at one place';
  if (r.some((x) => Math.abs(x - mean) > 0.15 * mean + 1e-9)) return `distances ${show(r)} are more than 15% off their mean ${n3(mean)}`;
  const at = cs.map((c) => (Math.atan2(c[v] - mid[1], c[u] - mid[0]) * 180) / Math.PI).sort((x, y) => x - y), step = 360 / n;
  // STRICT: each gap, and each from its place in the best even ring.
  const gaps = at.map((x, i) => (i + 1 < n ? at[i + 1] - x : at[0] + 360 - x)), off = at.map((x, i) => x - i * step);
  if (gaps.some((g) => Math.abs(g - step) > 15 + 1e-6) || Math.max(...off) - Math.min(...off) > 30 + 1e-6) return `angles between them ${show(gaps)}, not ${n3(step)}`;
  return '';
}

function placed(w: Want, m: Model, mine: Piece[], count: number, all: Want[]): string[] {
  const long = longest(m), tol = 0.05 * long, boxes = count > 1 ? mine : [boxOf(mine)], cs = boxes.map((b) => [0, 1, 2].map((a) => (b.lo[a] + b.hi[a]) / 2));
  const why: string[] = [], a = AXES.indexOf(w.axis as Axis);
  if (w.word === 'row') {
    const first = line(cs, a, long);
    if (!first) return [];
    // `sides` puts them in two halves: then no one line can hold them, unless it runs along x; each half has its own.
    const sides = all.find((x) => x.k === 'place' && x.color === w.color && x.word === 'sides');
    if (!sides || w.axis === 'x') return [first];
    const mid = cs.reduce((s, c) => s + c[0], 0) / cs.length, halves = [cs.filter((c) => c[0] < mid), cs.filter((c) => c[0] >= mid)];
    return halves.map((h) => line(h, a, long)).filter(Boolean);
  }
  if (w.word === 'ring') return [around(cs, a, long)].filter(Boolean);
  const other = m.pieces.filter((p) => p.color === w.of && p.area >= SMALL * m.area);
  if (!other.length) return [`nothing is ${w.of}`];
  const r = boxOf(other), at = (c: number[]): string => `middle ${show(c)}, ${w.of} from ${show(r.lo)} to ${show(r.hi)}`;
  const beyond: Record<string, (c: number[]) => boolean> = {
    above: (c) => c[1] > r.hi[1] - tol, below: (c) => c[1] < r.lo[1] + tol, left: (c) => c[0] < r.lo[0] + tol, right: (c) => c[0] > r.hi[0] - tol, back: (c) => c[2] < r.lo[2] + tol, front: (c) => c[2] > r.hi[2] - tol,
  };
  if (beyond[w.word!]) { for (const c of cs) if (!beyond[w.word!](c)) why.push(at(c)); } else if (w.word === 'sides') {
    // Each belongs to the side it is on, so that one near a thin part is not counted on both.
    const mid = (r.lo[0] + r.hi[0]) / 2, l = cs.filter((c) => c[0] < mid && beyond.left(c)).length, rr = cs.filter((c) => c[0] >= mid && beyond.right(c)).length;
    for (const c of cs) if (!(c[0] < mid ? beyond.left(c) : beyond.right(c))) why.push(at(c));
    if (!why.length && Math.abs(l - rr) > cs.length % 2) why.push(`${l} left and ${rr} right`);
  } else if (w.word === 'inside') {
    for (const b of boxes) if ([0, 1, 2].some((k) => b.lo[k] < r.lo[k] - tol || b.hi[k] > r.hi[k] + tol)) why.push(`from ${show(b.lo)} to ${show(b.hi)}, ${w.of} from ${show(r.lo)} to ${show(r.hi)}`);
  } else if (w.word === 'corners') {
    // STRICT: a quarter is a quarter, without the 5%.
    const met = new Set<string>();
    for (const c of cs) {
      const d = [0, 2].map((k) => (c[k] - (r.lo[k] + r.hi[k]) / 2) / Math.max(1e-9, r.hi[k] - r.lo[k]));
      if (d.some((v) => Math.abs(v) <= 0.25)) why.push(at(c)); else met.add(d.map(Math.sign).join());
    }
    if (!why.length && met.size < 4) why.push(`only ${met.size} of the four corners`);
  } else why.push(`unknown word ${w.word}`);
  return why;
}

const label = (w: Want): string => (w.k === 'size' ? `size ${w.axis} ${w.m}` : w.k === 'has' ? `has ${w.color}` : w.k === 'count' ? `count ${w.color} ${w.n}` : w.k === 'part' ? `part ${w.color} ${w.axis} ${w.m}`
  : w.k === 'place' ? `place ${w.color} ${w.word} ${w.of ?? w.axis}` : `move ${w.colors!.join('+')} ${w.how} ${w.axis}${w.amount === undefined ? '' : ` ${w.amount}`}`);
const report = (checks: Check[], notes: string[] = []): Report => ({ ok: checks.every((c) => c.ok), checks, notes });

/** Item 4 (size, count, color, place) and the touching of item 3, of an `object.glb`. */
export function measureObject(glb: Uint8Array, spec: Spec): Report {
  const checks: Check[] = [], add = (item: Check['item'], name: string, why: string[]): void => void checks.push({ item, name, ok: !why.length, why });
  let m: Model;
  try { m = readModel(glb); } catch (e) { return add(1, 'object.glb reads', [(e as Error).message]), report(checks); }
  add(1, 'object.glb reads', []);
  const want = wantOf(spec), of = (color?: string): Piece[] => m.pieces.filter((p) => p.color === color && p.area >= SMALL * m.area);
  const used = new Set(spec.parts.map((p) => p.color));
  add(4, 'colors read one way', [...m.unsure.map((h) => `${h} is read as one color or another: take one of the eleven as written`), ...m.loose.filter((l) => used.has(l.split(':')[0]) && spec.parts.find((p) => p.color === l.split(':')[0])!.count > 1)]);
  for (const w of want) {
    if (w.k === 'move') continue;
    if (w.k === 'size') { const a = AXES.indexOf(w.axis as Axis), got = m.hi[a] - m.lo[a]; add(4, label(w), near(got, w.m!) ? [] : [`it is ${n3(got)}`]); continue; }
    const mine = of(w.color), count = spec.parts.find((p) => p.color === w.color)!.count;
    if (!mine.length) { add(4, label(w), [`nothing is ${w.color}`]); continue; }
    if (w.k === 'has') add(4, label(w), []);
    else if (w.k === 'count') add(4, label(w), mine.length === w.n ? [] : [`${mine.length} pieces`]);
    else if (w.k === 'part') {
      const why: string[] = [];
      for (const b of count > 1 ? mine : [boxOf(mine)]) {
        const d = [0, 1, 2].map((a) => b.hi[a] - b.lo[a]), got = w.axis === 'min' ? Math.min(...d) : w.axis === 'max' ? Math.max(...d) : d[AXES.indexOf(w.axis as Axis)];
        if (!near(got, w.m!)) why.push(`one is ${n3(got)} (box ${show(d)})`);
      }
      add(4, label(w), why);
    } else add(4, label(w), placed(w, m, mine, count, want));
  }
  // STRICT: a piece too small to count holds nothing together, and is not to float either.
  const g = [groups(m), groups(m, m.pieces.filter((p) => p.area >= SMALL * m.area))].sort((a, b) => b.length - a.length)[0];
  add(3, 'the pieces touch', g.slice(1).map((ps) => { const b = boxOf(ps); return `${ps.map((p) => p.color).slice(0, 4).join('+')} from ${show(b.lo)} to ${show(b.hi)} is more than ${n3(0.02 * longest(m))} from the rest`; }));
  return report(checks);
}

// ---------------------------------------------------------------- item 5

type Q = [number, number, number, number];
interface Pose { q: Q; c: V3 }
const tally = (ps: Piece[], area: number): Record<string, number> => { const out: Record<string, number> = {}; for (const p of ps) if (p.area >= SMALL * area) out[p.color] = (out[p.color] ?? 0) + 1; return out; };
const same = (a: Record<string, number>, b: Record<string, number>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k] ?? 0} in the scene, ${b[k] ?? 0} in object.glb`);
const spinBy = (q: Q, v: number[]): number[] => { const u = q.slice(0, 3), t = cross(u, v).map((x) => 2 * x), s = cross(u, t); return [0, 1, 2].map((k) => v[k] + q[3] * t[k] + s[k]); };

/** All of item 5, of a folder with `object.glb` and `scene.kiln`. Runs the folder's scripts and `solve` (up to a minute). */
export async function measureScene(folder: string, spec: Spec): Promise<Report> {
  const checks: Check[] = [], notes: string[] = [], add = (name: string, why: string[]): boolean => (checks.push({ item: 5, name, ok: !why.length, why }), !why.length);
  const file = join(folder, 'scene.kiln');
  if (!existsSync(file)) return add('scene.kiln loads', ['there is no scene.kiln']), report(checks);
  const [{ run, read }, { loadMods }, { turnOf }, { ONE }, { lastTick }, { command }] = await Promise.all([import('../../src/run.ts'), import('../../src/load.ts'), import('../../src/kin.ts'), import('../../src/fx.ts'), import('../../src/expect.ts'), import('../../src/commands.ts')]);
  const text = readFileSync(file, 'utf8');
  let first: ReturnType<typeof read>;
  try { await loadMods(text, file); first = read(text, file); } catch (e) { return add('scene.kiln loads', [(e as Error).message.split('\n')[0]]), report(checks); }
  add('scene.kiln loads', []);
  const w = first.world, val = (v: unknown): number => (v as number) / ONE;
  const boxAt = (id: number): { lo: V3; hi: V3 } | undefined => {
    const p = w.get(id, 'pos'), b = w.get(id, 'box');
    return p && b ? { lo: [val(p.x), val(p.y), val(p.z)], hi: [val(p.x) + val(b.w), val(p.y) + val(b.h), val(p.z) + val(b.d)] } : undefined;
  };
  const poseOf = (world: typeof w, id: number): Pose | undefined => {
    const p = world.get(id, 'pos'), b = world.get(id, 'box'), q = [0, 0, 0, ONE];
    if (!p) return undefined;
    if (!turnOf(world, id, q)) q.splice(0, 4, 0, 0, 0, ONE);
    const l = Math.hypot(...q) || 1;
    return { q: q.map((v) => v / l) as Q, c: [val(p.x) + val(b?.w ?? 0) / 2, val(p.y) + val(b?.h ?? 0) / 2, val(p.z) + val(b?.d ?? 0) / 2] };
  };

  // Names.
  const player = w.ids.get('player'), goal = w.ids.get('goal'), missing: string[] = [];
  if (player === undefined) missing.push('no entity named player'); else for (const c of ['pos', 'box', 'ctrl']) if (!w.has(player, c)) missing.push(`player has no ${c}`);
  if (goal === undefined) missing.push('no entity named goal'); else for (const c of ['pos', 'box']) if (!w.has(goal, c)) missing.push(`goal has no ${c}`);
  if (!w.query('eye').length) missing.push('no eye: the scene is not drawn in 3D');
  const objects = [...w.ids].filter(([n]) => n.startsWith('object')), drawn = objects.filter(([, id]) => w.get(id, 'sprite')?.mesh);
  if (!drawn.length) missing.push('no object… entity with sprite mesh=');
  for (const [n, id] of objects) {
    if (w.has(id, 'sprite') && !w.get(id, 'sprite')!.mesh) missing.push(`${n} has a sprite without mesh=`);
    if (!w.has(id, 'sprite') && w.has(id, 'solid') && !w.has(id, 'trigger') && w.has(id, 'box')) notes.push(`${n} has no sprite, but the 3D view draws a solid without one as a gray box over the object (one that has a trigger as well is not drawn)`);
  }
  const named = add('player, goal, object…', missing);

  // The object, put together.
  const parts: { name: string; id: number; model: Model; at: { lo: V3; hi: V3 } }[] = [], sizes: string[] = [], turned: string[] = [];
  for (const [name, id] of drawn) {
    const mesh = String(w.get(id, 'sprite')!.mesh), path = join(folder, mesh), at = boxAt(id), q = poseOf(w, id)?.q;
    if (!/\.glb$/i.test(mesh) || /^[\\/]|\.\.|:/.test(mesh)) { sizes.push(`${name}: mesh=${mesh} is not a GLB in the folder`); continue; }
    if (!at) { sizes.push(`${name} has no pos and box`); continue; }
    let model: Model;
    try { model = readModel(readFileSync(path)); } catch (e) { sizes.push(`${name}: ${mesh}: ${(e as Error).message}`); continue; }
    const box = [0, 1, 2].map((a) => at.hi[a] - at.lo[a]), glb = [0, 1, 2].map((a) => model.hi[a] - model.lo[a]);
    if (box.some((v, a) => !near(v, glb[a]))) sizes.push(`${name}: box ${show(box)}, ${mesh} is ${show(glb)}`);
    if (q && 2 * Math.acos(Math.min(1, Math.abs(q[3]))) > 0.02) turned.push(`${name} is turned when the scene begins`);
    parts.push({ name, id, model, at });
  }
  add('boxes are the size of their GLB', sizes);
  add('nothing turned when the scene begins', turned);
  let whole: Model | undefined;
  try { whole = readModel(readFileSync(join(folder, 'object.glb'))); } catch { /* said below */ }
  // The scene has y down, so the assembled box is measured there; sizes and counts are the same either way up.
  const all = parts.length ? { lo: [0, 1, 2].map((a) => Math.min(...parts.map((p) => p.at.lo[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...parts.map((p) => p.at.hi[a]))) as V3 } : undefined;
  if (!whole) add('together they are object.glb', ['object.glb cannot be read']);
  else if (all) {
    const area = parts.reduce((s, p) => s + p.model.area, 0), a = [0, 1, 2].map((k) => all.hi[k] - all.lo[k]), b = [0, 1, 2].map((k) => whole!.hi[k] - whole!.lo[k]);
    const why = a.every((v, k) => near(v, b[k])) ? [] : [`together ${show(a)}, object.glb ${show(b)}`];
    add('together they are object.glb', [...why, ...same(tally(parts.flatMap((p) => p.model.pieces), area), tally(whole.pieces, whole.area)),
      // STRICT: a piece counts by the surface of all of them, and also by that of its own file.
      ...same(parts.map((p) => tally(p.model.pieces, p.model.area)).reduce((a, b) => { for (const k in b) a[k] = (a[k] ?? 0) + b[k]; return a; }, {} as Record<string, number>), tally(whole.pieces, whole.area)).map((l) => `${l}, each GLB by its own surface`)]);
    // Not asked by the contract: whether each color is where object.glb has it.
    for (const color of new Set(whole.pieces.map((p) => p.color))) {
      const there = parts.flatMap((p) => p.model.pieces.filter((x) => x.color === color).map((x) => ({ p, x }))), here = boxOf(whole.pieces.filter((p) => p.color === color));
      if (!there.length) continue;
      const lo = [0, 1, 2].map((k) => Math.min(...there.map(({ p, x }) => (k === 1 ? all.hi[1] - (p.at.hi[1] - (x.lo[1] - p.model.lo[1])) : p.at.lo[k] + x.lo[k] - p.model.lo[k] - all.lo[k]))));
      const off = Math.max(...[0, 1, 2].map((k) => Math.abs(lo[k] - (here.lo[k] - whole!.lo[k]))));
      if (off > 0.05 * longest(whole)) notes.push(`${color} is ${n3(off)} m from where object.glb has it`);
    }
  }

  // Where they stand. STRICT: the whole player left of the object, the whole goal right of its middle.
  if (named && all) {
    const p = boxAt(player!)!, g = boxAt(goal!)!, mid = (all.lo[0] + all.hi[0]) / 2;
    add('player begins left of the object', p.hi[0] <= all.lo[0] + 1e-6 ? [] : [`player ends at x ${n3(p.hi[0])}, the object begins at ${n3(all.lo[0])}`]);
    add('goal is right of its middle', g.lo[0] >= mid - 1e-6 ? [] : [`goal begins at x ${n3(g.lo[0])}, the middle is ${n3(mid)}`]);
  }

  // The expect line.
  const lines = first.expects.map((e) => e.text.trim().split(/\s+/)).filter((t) => t[0] === 'reach' && t[1] === 'player' && t[2] === 'goal' && t[3] === 'by');
  const by = lines.length ? Math.min(...lines.map((t) => +t[4])) : NaN, last = lastTick(first.checks);
  const asked = add('expect reach player goal by N, N up to 1800', !lines.length ? ['no such line'] : by > 1800 ? [`N is ${by}`] : []);
  if (!named || !all || !asked) return report(checks, notes);

  const trace = async (input: string, ticks: number, free: boolean): Promise<{ x: number[]; met: boolean }> => {
    const x: number[] = [];
    const r = run(text, { input: `${input}\nexpect reach player goal by ${ticks}\n`, ticks, file, mods: await loadMods(text, file), each: (world) => {
      if (free) for (const [n, id] of world.ids) if (n.startsWith('object')) world.drop(id, 'solid');
      const p = world.ids.get('player');
      if (p !== undefined && world.has(p, 'pos')) x.push(val(world.get(p, 'pos')!.x));
    } });
    return { x, met: r.ok };
  };
  try {
    // Walking right, with the object there and without it.
    const wide = boxAt(player!)!.hi[0] - boxAt(player!)!.lo[0], held = await trace('0 right down', 1800, false), free = await trace('0 right down', 1800, true);
    const n = Math.min(held.x.length, free.x.length), need = Math.max(0.05, 0.1 * (all.hi[0] - all.lo[0])), why: string[] = [];
    let most = 0, met = -1;
    for (let t = 0; t < n; t++) { const d = Math.abs(free.x[t] - held.x[t]); if (met < 0 && d > 1e-3) met = t; most = Math.max(most, d); }
    if (most < need) why.push(`with the object solid or not, holding right walks the same way (${n3(most)} m apart at most, to x ${n3(held.x[n - 1])})`);
    // STRICT: what stops the player is at the object, not a wall before it.
    else if (held.x[met] + wide < all.lo[0] - Math.max(0.05, 0.05 * longest(all))) why.push(`stopped at x ${n3(held.x[met] + wide)}, before the object at ${n3(all.lo[0])}`);
    add('holding right runs into the object', why);
    add('no key: the goal is not reached', (await trace('', 1800, false)).met ? ['player reaches goal with no key held'] : []);
  } catch (e) { return add('the scene runs', [(e as Error).message.split('\n')[0]]), report(checks, notes); }

  // Solve, then run what it found to the last expect.
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-measure-')), out = join(tmp, 'scene.input');
  let input: string | undefined;
  try {
    const began = performance.now(), r = await command('solve', { file, out }), s = (performance.now() - began) / 1000;
    if (add('solve finds a way within 60 s', r.code !== 0 ? [r.text.trim().split('\n').at(-1)!] : s > 60 ? [`it took ${s.toFixed(0)} s`] : [])) input = readFileSync(out, 'utf8');
  } catch (e) { add('solve finds a way within 60 s', [(e as Error).message.split('\n')[0]]); } finally { rmSync(tmp, { recursive: true, force: true }); }

  const moving = parts.filter((p) => p.name.startsWith('object_moving')), wants = wantOf(spec).filter((x) => x.k === 'move');
  for (const [name] of objects) if (name.startsWith('object_moving') && !moving.some((m) => m.name === name)) add(`${name} is a moving part`, ['it draws no GLB']);
  if (!wants.length) return add('nothing moves', moving.length ? [`${moving.length} object_moving… for an object without moving parts`] : []), report(checks, notes);
  const mine = new Map(wants.map((x) => [x, moving.filter((p) => p.model.pieces.some((q) => q.color === x.colors![0]))]));
  for (const x of wants) {
    const part = spec.parts.find((p) => p.color === x.colors![0])!, ents = mine.get(x)!, why: string[] = [];
    if (part.move!.together ? !ents.length : ents.length !== x.n) why.push(`${ents.length} object_moving… with ${x.colors![0]}, not ${part.move!.together ? '1 or more' : x.n}`);
    for (const e of ents) {
      const has = tally(e.model.pieces, e.model.area), lacks = x.colors!.filter((c) => !has[c]);
      if (lacks.length) why.push(`${e.name} has no ${lacks.join(', ')}`);
      if (!part.move!.together && part.count > 1 && has[part.color] > 1) why.push(`${e.name} has ${has[part.color]} ${part.color} pieces: one part, one entity`);
      // STRICT: a moving part takes along only what the spec says goes with it.
      const alien = Object.keys(has).filter((c) => !x.colors!.includes(c) && spec.parts.some((p) => p.color === c));
      if (alien.length) why.push(`${e.name} takes ${alien.join(', ')} along, which the spec does not say`);
    }
    const left = parts.filter((p) => !ents.includes(p) && p.model.pieces.some((q) => q.color === part.color && q.area >= SMALL * p.model.area));
    if (left.length) why.push(`${left.map((p) => p.name).join(', ')} has ${part.color} that does not move`);
    add(`${label(x)}: entities`, why);
  }
  for (const m of moving) if (![...mine.values()].some((e) => e.includes(m))) add(`${m.name} is a moving part`, ['it has the color of no part that moves']);
  if (input === undefined) return add('moves as the spec says', ['no input from solve to run']), report(checks, notes);
  const seen = new Map<string, Pose[]>(moving.map((m) => [m.name, []]));
  try {
    run(text, { input, ticks: last, file, mods: await loadMods(text, file), each: (world) => { for (const [name, at] of seen) { const id = world.ids.get(name), p = id === undefined ? undefined : poseOf(world, id); if (p) at.push(p); } } });
  } catch (e) { return add('moves as the spec says', [(e as Error).message.split('\n')[0]]), report(checks, notes); }
  for (const x of wants) {
    const why: string[] = [], a = AXES.indexOf(x.axis as Axis), ents = mine.get(x)!;
    for (const e of ents) {
      const ps = seen.get(e.name)!, q0 = ps[0].q, inv: Q = [-q0[0], -q0[1], -q0[2], q0[3]];
      // Turned about the axis, kept count of from tick to tick so that a second turn is not lost; what is not about the axis; and the way of the middle.
      let was = 0, total = 0, most = 0, off = 0, any = 0, way = 0, side = 0;
      for (const { q, c } of ps) {
        const v = cross(q, inv), r = [0, 1, 2].map((k) => q[3] * inv[k] + inv[3] * q[k] + v[k]), s = q[3] * inv[3] - dot(q, inv);
        const now = (2 * Math.atan2(r[a], s) * 180) / Math.PI;
        let d = now - was;
        while (d > 180) d -= 360;
        while (d < -180) d += 360;
        was = now; total += d; most = Math.max(most, Math.abs(total));
        off = Math.max(off, (2 * Math.asin(Math.min(1, Math.hypot(...r.filter((_, k) => k !== a)))) * 180) / Math.PI);
        any = Math.max(any, (2 * Math.asin(Math.min(1, Math.hypot(...r))) * 180) / Math.PI);
        const go = minus(c, ps[0].c);
        way = Math.max(way, Math.hypot(...go)); side = Math.max(side, Math.hypot(...go.filter((_, k) => k !== a)));
      }
      if (x.how === 'slide') {
        if (!near(way, x.amount!)) why.push(`${e.name} goes ${n3(way)} m, not ${x.amount}`);
        if (side > 0.05 * x.amount! + 1e-4) why.push(`${e.name} goes ${n3(side)} m off the ${x.axis} axis`);
        if (any > 1) why.push(`${e.name} turns ${n3(any)} degrees as it slides`);
      } else {
        if (x.how === 'turn' ? !near(most, x.amount!) : most <= 360) why.push(`${e.name} turns ${n3(most)} degrees about ${x.axis}, not ${x.how === 'turn' ? x.amount : 'over 360'}`);
        if (off > Math.max(1, x.how === 'turn' ? 0.05 * x.amount! : 0)) why.push(`${e.name} turns ${n3(off)} degrees off the ${x.axis} axis`);
      }
    }
    // STRICT: several entities that move `together` keep their places in one another's axes.
    if (x.n === undefined) for (const e of ents.slice(1)) {
      const A = seen.get(ents[0].name)!, B = seen.get(e.name)!, d0 = minus(B[0].c, A[0].c), q0 = A[0].q;
      let slip = 0;
      for (let t = 0; t < Math.min(A.length, B.length); t++) {
        const back = spinBy([-q0[0], -q0[1], -q0[2], q0[3]], d0);
        slip = Math.max(slip, Math.hypot(...minus(minus(B[t].c, A[t].c), spinBy(A[t].q, back))));
      }
      if (slip > 0.05 * longest(all)) why.push(`${e.name} comes ${n3(slip)} m from its place beside ${ents[0].name}: they do not move as one`);
    }
    add(label(x), why);
  }
  return report(checks, notes);
}
