// What a GLB holds, measured from its triangles for the 3D comparison (CONTRACT.ko.md): its size in
// metres, and its pieces by colour. Nothing the file says about itself (names, extras, a report
// beside it) is read. A piece is a set of triangles of one colour in one node that share corners.
import { inflateSync } from 'node:zlib'

/** The colours a spec may name. A surface is the one it is nearest to in CIELAB (or a shade below). */
export const PALETTE: Record<string, string> = {
  black: '#000000', white: '#ffffff', gray: '#808080', red: '#ff0000', orange: '#ff8000', yellow: '#ffe000',
  green: '#00a000', blue: '#0050ff', purple: '#8000c0', pink: '#ff80c0', brown: '#8b4513',
}
/** Shades of a name that are nearer to another name's first colour, but that anyone calls by this one. */
export const SHADES: [string, string][] = [['black', '#333333'], ['gray', '#505050'], ['red', '#c03028'], ['red', '#8b0000'], ['blue', '#000080'], ['brown', '#5c4033'], ['pink', '#ffc0cb']]
/** Pieces smaller than this share of the whole surface are not counted (slivers a boolean leaves). */
export const SLIVER = 0.0005

export interface Piece { color: string, lo: number[], hi: number[], area: number }
export interface Measured { lo: number[], hi: number[], size: number[], pieces: Piece[], area: number, triangles: number }
/** The file cannot be measured (it is not wrong as such): compressed, or a texture this does not read. */
export class Unmeasured extends Error {}

type Rgb = number[]
const toLinear = (c: number): number => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
const lab = ([r, g, b]: Rgb): number[] => {
  const f = (t: number): number => t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}
const LABS = [...Object.entries(PALETTE), ...SHADES].map(([name, hex]) => [name, lab([1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255)))] as const)
/** The palette name nearest to a linear RGB colour. */
export function colorName(linear: Rgb): string {
  const p = lab(linear.map((c) => Math.min(1, Math.max(0, c))))
  let best = '', near = Infinity
  for (const [name, q] of LABS) {
    const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2
    if (d < near) { near = d; best = name }
  }
  return best
}

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const mul = (a: number[], b: number[]): number[] => Array.from({ length: 16 }, (_, i) => {
  const c = i >> 2, r = i & 3
  return a[r] * b[c * 4] + a[r + 4] * b[c * 4 + 1] + a[r + 8] * b[c * 4 + 2] + a[r + 12] * b[c * 4 + 3]
})
function local(n: any): number[] {
  if (n.matrix) return n.matrix
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [sx, sy, sz] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0]
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1,
  ]
}

/** The mean colour of a PNG (linear RGB), 8 bits a channel and not interlaced. */
function meanPng(b: Uint8Array): Rgb {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 33 || dv.getUint32(0) !== 0x89504e47) throw new Unmeasured('a texture that is not a PNG')
  const w = dv.getUint32(16), h = dv.getUint32(20), type = b[25], ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type]
  if (b[24] !== 8 || b[28] || !ch) throw new Unmeasured('a PNG texture of a kind this does not read (8 bits, not interlaced)')
  const data: Uint8Array[] = []
  let plte: Uint8Array | undefined
  for (let at = 8; at + 12 <= b.length; at += 12 + dv.getUint32(at)) {
    const kind = dv.getUint32(at + 4), body = b.subarray(at + 8, at + 8 + dv.getUint32(at))
    if (kind === 0x49444154) data.push(body)
    if (kind === 0x504c5445) plte = body
  }
  const raw = inflateSync(Buffer.concat(data)), row = w * ch, sum = [0, 0, 0]
  const prev = new Uint8Array(row), cur = new Uint8Array(row)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)]
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? cur[i - ch] : 0, u = prev[i], c = i >= ch ? prev[i - ch] : 0, p = a + u - c
      const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c)
      cur[i] = raw[y * (row + 1) + 1 + i] + (f === 1 ? a : f === 2 ? u : f === 3 ? (a + u) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? u : c) : 0)
    }
    for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
      const v = type === 3 ? plte![cur[x] * 3 + k] : cur[x * ch + (ch >= 3 ? k : 0)]
      sum[k] += toLinear(v / 255)
    }
    prev.set(cur)
  }
  return sum.map((s) => s / (w * h))
}

/** Measure a GLB. Throws Unmeasured for what it cannot read, Error for a file that is not a GLB. */
export function measure(bytes: Uint8Array): Measured {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || dv.getUint32(0, true) !== 0x46546c67 || dv.getUint32(4, true) !== 2) throw new Error('not a GLB (glTF 2.0)')
  let json: any, bin = new Uint8Array(0)
  for (let at = 12; at + 8 <= bytes.length;) {
    const n = dv.getUint32(at, true), kind = dv.getUint32(at + 4, true), body = bytes.subarray(at + 8, at + 8 + n)
    if (kind === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body))
    else if (kind === 0x004e4942) bin = body
    at += 8 + n
  }
  if (!json) throw new Error('a GLB with no JSON')
  for (const e of json.extensionsRequired ?? []) if (/draco|meshopt|texture_webp|basisu/i.test(e)) throw new Unmeasured(`needs ${e}`)
  const accessor = (i: number): { data: Float64Array, count: number, size: number } => {
    const a = json.accessors[i], size = SIZE[a.type], unit = BYTES[a.componentType], data = new Float64Array(a.count * size)
    if (a.sparse) throw new Unmeasured('a sparse accessor')
    if (a.bufferView === undefined) return { data, count: a.count, size }
    const v = json.bufferViews[a.bufferView]
    if (json.buffers[v.buffer].uri !== undefined) throw new Unmeasured('a buffer outside the file')
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), stride = v.byteStride || size * unit, d = new DataView(bin.buffer, bin.byteOffset, bin.byteLength), n = a.normalized
    for (let k = 0; k < a.count; k++) for (let c = 0; c < size; c++) {
      const o = start + k * stride + c * unit
      data[k * size + c] = a.componentType === 5126 ? d.getFloat32(o, true) : a.componentType === 5125 ? d.getUint32(o, true)
        : a.componentType === 5123 ? d.getUint16(o, true) / (n ? 65535 : 1) : a.componentType === 5122 ? d.getInt16(o, true) / (n ? 32767 : 1)
          : a.componentType === 5121 ? d.getUint8(o) / (n ? 255 : 1) : d.getInt8(o) / (n ? 127 : 1)
    }
    return { data, count: a.count, size }
  }
  const textures = new Map<number, Rgb>()
  const texture = (i: number): Rgb => {
    let mean = textures.get(i)
    if (!mean) {
      const img = json.images[json.textures[i].source]
      if (img?.bufferView === undefined) throw new Unmeasured('a texture outside the file')
      const v = json.bufferViews[img.bufferView]
      textures.set(i, mean = meanPng(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)))
    }
    return mean
  }

  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], pieces: Piece[] = []
  let area = 0, triangles = 0
  const visit = (index: number, parent: number[], depth: number): void => {
    const node = json.nodes[index]
    if (depth > 64) throw new Unmeasured('nodes nested past 64')
    const m = mul(parent, local(node))
    if (node.mesh !== undefined) {
      if (node.skin !== undefined) throw new Unmeasured('a skinned mesh')
      const tris: { p: number[][], color: string, area: number }[] = []
      for (const prim of json.meshes[node.mesh].primitives) {
        const mode = prim.mode ?? 4
        if (mode < 4 || prim.attributes.POSITION === undefined) continue
        const mat = prim.material === undefined ? {} : json.materials[prim.material], pbr = mat.pbrMetallicRoughness ?? {}
        let base: Rgb = (pbr.baseColorFactor ?? [1, 1, 1]).slice(0, 3)
        if (pbr.baseColorTexture) { const t = texture(pbr.baseColorTexture.index); base = base.map((c, k) => c * t[k]) }
        const pos = accessor(prim.attributes.POSITION), tint = prim.attributes.COLOR_0 === undefined ? undefined : accessor(prim.attributes.COLOR_0)
        const list = prim.indices === undefined ? Float64Array.from({ length: pos.count }, (_, i) => i) : accessor(prim.indices).data
        const at = (i: number): number[] => { const [x, y, z] = pos.data.subarray(i * 3, i * 3 + 3); return [0, 1, 2].map((r) => m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12]) }
        const tri = (a: number, b: number, c: number): void => {
          const p = [at(a), at(b), at(c)], u = p[1].map((v, k) => v - p[0][k]), v = p[2].map((q, k) => q - p[0][k])
          const size = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
          const color = colorName(tint ? base.map((q, k) => q * (tint.data[a * tint.size + k] + tint.data[b * tint.size + k] + tint.data[c * tint.size + k]) / 3) : base)
          if (p.flat().some((q) => !Number.isFinite(q))) throw new Error('a corner that is not a number')
          tris.push({ p, color, area: size })
        }
        if (mode === 4) for (let i = 0; i + 2 < list.length; i += 3) tri(list[i], list[i + 1], list[i + 2])
        else if (mode === 5) for (let i = 0; i + 2 < list.length; i++) tri(list[i], list[i + 1], list[i + 2])
        else for (let i = 1; i + 1 < list.length; i++) tri(list[0], list[i], list[i + 1])
      }
      // Corners at one place (within a millionth of the node's size) and of one colour are one corner.
      const all = tris.flatMap((t) => t.p), span = Math.max(...[0, 1, 2].map((k) => all.reduce((a, p) => Math.max(a, p[k]), -Infinity) - all.reduce((a, p) => Math.min(a, p[k]), Infinity)), 0)
      const grid = span * 1e-6 || 1, ids = new Map<string, number>(), up: number[] = []
      const root = (x: number): number => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x] } return x }
      const first = tris.map((t) => {
        const c = t.p.map((p) => {
          const key = `${t.color} ${p.map((q) => Math.round(q / grid)).join(' ')}`
          let id = ids.get(key)
          if (id === undefined) { ids.set(key, id = up.length); up.push(id) }
          return id
        })
        up[root(c[1])] = root(c[0]); up[root(c[2])] = root(c[0])
        return c[0]
      })
      const made = new Map<number, Piece>()
      tris.forEach((t, i) => {
        const r = root(first[i])
        let q = made.get(r)
        if (!q) { made.set(r, q = { color: t.color, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0 }); pieces.push(q) }
        q.area += t.area
        for (const p of t.p) for (let k = 0; k < 3; k++) { q.lo[k] = Math.min(q.lo[k], p[k]); q.hi[k] = Math.max(q.hi[k], p[k]) }
        area += t.area
        triangles++
      })
    }
    for (const c of node.children ?? []) visit(c, m, depth + 1)
  }
  const child = new Set((json.nodes ?? []).flatMap((n: any) => n.children ?? []))
  for (const r of json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_: any, i: number) => i).filter((i: number) => !child.has(i))) visit(r, IDENTITY, 0)
  const kept = pieces.filter((p) => p.area > area * SLIVER)
  if (!kept.length) throw new Error('a GLB with no triangles')
  for (const p of kept) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.lo[k]); hi[k] = Math.max(hi[k], p.hi[k]) }
  return { lo, hi, size: hi.map((h, k) => h - lo[k]), pieces: kept, area, triangles }
}

/** How far apart the two loosest groups of pieces are, as a share of the largest side: 0 when all touch (by their boxes). */
export function gap(m: Measured): number {
  const n = m.pieces.length, joined = new Set([0])
  let worst = 0
  while (joined.size < n) {
    let near = Infinity, who = -1
    for (const a of joined) for (let b = 0; b < n; b++) {
      if (joined.has(b)) continue
      const p = m.pieces[a], q = m.pieces[b], d = Math.hypot(...[0, 1, 2].map((k) => Math.max(0, p.lo[k] - q.hi[k], q.lo[k] - p.hi[k])))
      if (d < near) { near = d; who = b }
    }
    worst = Math.max(worst, near); joined.add(who)
  }
  return worst / Math.max(...m.size)
}

export type Axis = 'x' | 'y' | 'z' | 'min' | 'max'
/** One thing a spec says, that the GLB (size, count, has, part, place) or the scene (move) must show. */
export type Fact =
  | { k: 'size', axis: Axis, m: number }
  | { k: 'count', color: string, n: number }
  | { k: 'has', color: string }
  | { k: 'part', color: string, axis: Axis, m: number }
  | { k: 'place', color: string, word: string, of?: string, axis?: 'x' | 'y' | 'z' }
  | { k: 'move', how: 'turn' | 'slide' | 'spin', axis: 'x' | 'y' | 'z', colors: string[], amount?: number, n?: number }

export const TOLERANCE = 0.05
export const within = (got: number, want: number): boolean => Math.abs(got - want) <= want * TOLERANCE + 1e-6
const along = (size: number[], axis: Axis): number => axis === 'min' ? Math.min(...size) : axis === 'max' ? Math.max(...size) : size['xyz'.indexOf(axis)]
const n3 = (v: number): string => String(Number(v.toPrecision(4)))

type Box = { lo: number[], hi: number[] }
const around = (of: Piece[]): Box => ({ lo: [0, 1, 2].map((k) => Math.min(...of.map((p) => p.lo[k]))), hi: [0, 1, 2].map((k) => Math.max(...of.map((p) => p.hi[k]))) })
/** Where parts stand, by the middles of their boxes; `slack` is 5% of the object's longest side (CONTRACT.ko.md has each word). */
export function stands(word: string, pieces: Box[], ref: Box | undefined, axis: 'x' | 'y' | 'z' | undefined, slack: number): boolean {
  const mids = pieces.map((p) => p.lo.map((v, k) => (v + p.hi[k]) / 2)), low = (k: number) => (c: number[]): boolean => c[k] <= ref!.lo[k] + slack, high = (k: number) => (c: number[]): boolean => c[k] >= ref!.hi[k] - slack
  switch (word) {
    case 'above': return mids.every(high(1))
    case 'below': return mids.every(low(1))
    case 'left': return mids.every(low(0))
    case 'right': return mids.every(high(0))
    case 'front': return mids.every(high(2))
    case 'back': return mids.every(low(2))
    case 'sides': return mids.every((c) => low(0)(c) || high(0)(c)) && mids.filter(low(0)).length * 2 === mids.length
    case 'inside': return pieces.every((p) => p.lo.every((v, k) => v >= ref!.lo[k] - slack && p.hi[k] <= ref!.hi[k] + slack))
    case 'corners': {
      const at = mids.map((c) => [0, 2].map((k) => (c[k] - (ref!.lo[k] + ref!.hi[k]) / 2) / (ref!.hi[k] - ref!.lo[k])))
      return at.every((c) => c.every((v) => Math.abs(v) >= 0.25)) && new Set(at.map((c) => c.map(Math.sign).join())).size === 4
    }
    case 'row': {
      const a = 'xyz'.indexOf(axis!), line = [...mids].sort((p, q) => p[a] - q[a]), gaps = line.slice(1).map((c, i) => c[a] - line[i][a]), mean = gaps.reduce((s, g) => s + g, 0) / gaps.length
      return mean > 1e-6 && gaps.every((g) => Math.abs(g - mean) <= mean * 0.25) && [0, 1, 2].every((k) => k === a || Math.max(...mids.map((c) => c[k])) - Math.min(...mids.map((c) => c[k])) <= slack * 2)
    }
    case 'ring': {
      const [a, b] = [0, 1, 2].filter((k) => k !== 'xyz'.indexOf(axis!)), n = mids.length, mid = [a, b].map((k) => mids.reduce((s, c) => s + c[k], 0) / n)
      const r = mids.map((c) => Math.hypot(c[a] - mid[0], c[b] - mid[1])), mean = r.reduce((s, v) => s + v, 0) / n
      const turn = mids.map((c) => Math.atan2(c[b] - mid[1], c[a] - mid[0]) * 180 / Math.PI).sort((p, q) => p - q)
      return mean > 1e-6 && r.every((v) => Math.abs(v - mean) <= mean * 0.15) && turn.every((v, i) => Math.abs((i ? v - turn[i - 1] : v - turn[n - 1] + 360) - 360 / n) <= 15)
    }
  }
  throw new Error(`no such place '${word}'`)
}

/** What of the facts the measured GLB does not show, in words; empty when all hold. Moves are the scene's (play.ts). */
export function wrong(m: Measured, facts: Fact[]): string[] {
  const out: string[] = []
  for (const f of facts) {
    if (f.k === 'move') continue
    if (f.k === 'size') {
      const got = along(m.size, f.axis)
      if (!within(got, f.m)) out.push(`size ${f.axis} ${n3(got)}, not ${f.m}`)
      continue
    }
    const of = m.pieces.filter((p) => p.color === f.color)
    if (f.k === 'count') { if (of.length !== f.n) out.push(`${of.length} ${f.color} pieces, not ${f.n}`); continue }
    if (!of.length) { out.push(`no ${f.color} part`); continue }
    if (f.k === 'has') continue
    // Several counted parts are measured one by one; a single part whole, whatever it is made of.
    const boxes: Box[] = facts.some((g) => g.k === 'count' && g.color === f.color) ? of : [around(of)]
    if (f.k === 'part') {
      const off = boxes.map((b) => along(b.hi.map((h, k) => h - b.lo[k]), f.axis)).find((got) => !within(got, f.m))
      if (off !== undefined) out.push(`a ${f.color} part is ${n3(off)} (${f.axis}), not ${f.m}`)
    } else {
      const ref = f.of === undefined ? undefined : m.pieces.filter((p) => p.color === f.of)
      if (ref && !ref.length) out.push(`no ${f.of} part for ${f.color} to be ${f.word}`)
      else if (!stands(f.word, boxes, ref && around(ref), f.axis, Math.max(...m.size) * 0.05)) out.push(`${f.color} is not ${f.word} ${f.of ?? f.axis}`)
    }
  }
  return out
}
