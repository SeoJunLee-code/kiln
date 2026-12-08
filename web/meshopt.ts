// Buffer views stored compressed (EXT_meshopt_compression, and KHR_meshopt_compression, its successor),
// decoded from the bitstreams and filters of the two specifications (Appendix A and B). No dependencies.
// gltf.ts loads this only for a model that has them (the part `meshopt`); the rest is a few hundred lines
// a game without such a model does not carry.
//   ATTRIBUTES  vertex codec: header 0xa0 (version 0), and 0xa1 (version 1) for KHR only
//   TRIANGLES   index codec: header 0xe1
//   INDICES     index sequence codec: header 0xd1
//   filters     NONE, OCTAHEDRAL, QUATERNION, EXPONENTIAL, and COLOR for KHR only
// A header, version, mode or filter not in this list, or a stream that does not end where its length
// says, is an error: nothing is decoded on a guess.

const fail = (what: string): never => { throw new Error(`meshopt: ${what}`); };
const hex = (b: number | undefined): string => `0x${(b ?? 0).toString(16).padStart(2, '0')}`;

// Bit lengths of a group's 2-bit header: version 0, and version 1 under control mode 0 and 1.
const BITS = [[0, 2, 4, 8], [0, 1, 2, 4], [1, 2, 4, 8]];

/**
 * Mode ATTRIBUTES: `count` elements of `stride` bytes (a multiple of 4, at most 256), stored as byte
 * deltas in blocks of up to 256 elements, each byte position on its own, in groups of 16. Version 1
 * (`v1`, KHR only) adds a control mode per byte position and a delta mode per 4 bytes (channel).
 */
export function decodeVertices(src: Uint8Array, count: number, stride: number, v1 = false): Uint8Array {
  if (!(stride >= 4 && stride <= 256 && stride % 4 === 0)) fail(`vertex stride ${stride} is not a multiple of 4 up to 256`);
  const version = src[0] & 15;
  if ((src[0] & 0xf0) !== 0xa0 || version > (v1 ? 1 : 0)) fail(`vertex data header ${hex(src[0])} is not ${v1 ? '0xa0 or 0xa1' : '0xa0'}`);
  // The tail: the element before the first, then (version 1) the channels' delta modes; padded in front to 32 (24) bytes.
  const tail = stride + (version ? stride / 4 : 0), pad = Math.max(tail, version ? 24 : 32);
  if (src.length < 1 + pad) fail('vertex data is cut short');
  const base = src.length - tail, last = src.slice(base, base + stride), out = new Uint8Array(count * stride);
  const most = Math.min((8192 / stride) & ~15, 256), rows = new Uint8Array(most * 4);
  let at = 1;
  // One byte position's deltas for `groups` groups of 16, into `row`.
  const bytes = (row: Uint8Array, groups: number, bits: number[]): void => {
    const head = at;
    at += (groups + 3) >> 2;
    for (let g = 0; g < groups; g++) {
      const b = bits[(src[head + (g >> 2)] >> ((g & 3) * 2)) & 3], o = g * 16;
      if (b === 0) row.fill(0, o, o + 16);
      else if (b === 8) { row.set(src.subarray(at, at + 16), o); at += 16; }
      else {
        // Packed deltas (1 bit: lowest first; 2 and 4 bits: highest first), then a byte for each that is all ones.
        const top = (1 << b) - 1;
        let extra = at + b * 2;
        for (let i = 0; i < 16; i++) {
          const byte = src[at + ((i * b) >> 3)];
          const e = b === 1 ? (byte >> (i & 7)) & 1 : (byte >> (8 - b - ((i * b) & 7))) & top;
          row[o + i] = e === top ? src[extra++] : e;
        }
        at = extra;
      }
    }
  };
  for (let first = 0; first < count; first += most) {
    const n = Math.min(count - first, most), groups = (n + 15) >> 4, control = at;
    if (version) at += stride / 4;
    for (let k = 0; k < stride; k += 4) {
      for (let j = 0; j < 4; j++) {
        const row = rows.subarray(j * most, j * most + groups * 16), mode = version ? (src[control + (k >> 2)] >> (j * 2)) & 3 : 0;
        if (mode === 3) { row.set(src.subarray(at, at + n)); at += n; } // the deltas as they are
        else if (mode === 2) row.fill(0); // all zero
        else bytes(row, groups, BITS[version ? 1 + mode : 0]);
      }
      // Deltas to values: zigzag byte deltas (0), zigzag 16-bit deltas (1), 32-bit XOR stored rotated left by r (2).
      const channel = version ? src[base + stride + (k >> 2)] : 0, kind = channel & 15, r = channel >> 4;
      if (kind > 2 || (kind < 2 && r)) fail(`vertex channel mode ${hex(channel)} is not one the specification has`);
      const step = kind === 0 ? 1 : kind === 1 ? 2 : 4;
      for (let h = 0; h < 4; h += step) {
        let p = 0;
        for (let s = 0; s < step; s++) p |= last[k + h + s] << (8 * s);
        for (let i = 0, o = first * stride + k + h; i < n; i++, o += stride) {
          let v = 0;
          for (let s = 0; s < step; s++) v |= rows[(h + s) * most + i] << (8 * s);
          if (kind === 2) p = ((r ? (v >>> r) | (v << (32 - r)) : v) ^ p) >>> 0;
          else p = (p + ((v >>> 1) ^ -(v & 1))) & (kind ? 0xffff : 0xff);
          for (let s = 0; s < step; s++) out[o + s] = p >>> (8 * s);
        }
      }
    }
    last.set(out.subarray((first + n - 1) * stride, (first + n) * stride));
  }
  if (src.length - at !== pad) fail(`vertex data has ${Math.abs(src.length - at - pad)} bytes ${src.length - at > pad ? 'left over' : 'too few'}`);
  return out;
}

// An index stream's numbers out as 16-bit (wrapping) or 32-bit little-endian integers.
const indexBytes = (values: Uint32Array, stride: number): Uint8Array => {
  if (stride !== 2 && stride !== 4) fail(`index stride ${stride} is not 2 or 4`);
  const out = new Uint8Array(values.length * stride);
  values.forEach((v, i) => { for (let s = 0; s < stride; s++) out[i * stride + s] = v >>> (8 * s); });
  return out;
};

// Unsigned LEB128 (varint-7) from `src` at `at.i`, at most 5 bytes, wrapping at 32 bits.
const varint = (src: Uint8Array, at: { i: number }): number => {
  let v = 0;
  for (let s = 0; s < 35; s += 7) {
    const b = src[at.i++] ?? 0;
    v |= (b & 127) << s;
    if (!(b & 128)) break;
  }
  return v >>> 0;
};

/**
 * Mode TRIANGLES: a triangle list, one code byte per triangle naming a recent edge and a recent,
 * next or nearby vertex (or three vertices), with what does not fit in it after the codes, and a
 * 16-byte table at the end.
 */
export function decodeTriangles(src: Uint8Array, count: number, stride: number): Uint8Array {
  if (count % 3) fail(`triangle index count ${count} is not a multiple of 3`);
  if (src[0] !== 0xe1) fail(`triangle data header ${hex(src[0])} is not 0xe1`);
  const tris = count / 3, aux = src.length - 16;
  if (aux < 1 + tris) fail('triangle data is cut short');
  const out = new Uint32Array(count), edges = new Uint32Array(32), verts = new Uint32Array(16);
  let next = 0, last = 0, eo = 0, vo = 0;
  const at = { i: 1 + tris };
  const edge = (a: number, b: number): void => { edges[eo * 2] = a; edges[eo * 2 + 1] = b; eo = (eo + 1) & 15; };
  const vert = (v: number): void => { verts[vo] = v; vo = (vo + 1) & 15; };
  const recent = (i: number): number => verts[(vo - 1 - i) & 15];
  const index = (): number => { const v = varint(src, at); return (last = (last + ((v >>> 1) ^ -(v & 1))) >>> 0); };
  for (let t = 0; t < tris; t++) {
    const code = src[1 + t], x = code >> 4, y = code & 15;
    let a: number, b: number, c: number;
    if (x < 15) {
      // A recent edge (X back) and a third vertex: the next new one, a recent one, last-1 or last+1, or written out.
      const e = (eo - 1 - x) & 15;
      a = edges[e * 2]; b = edges[e * 2 + 1];
      if (y === 0) vert(c = next++);
      else if (y < 13) c = recent(y);
      else vert(c = y === 15 ? index() : (last = (last + (y === 13 ? -1 : 1)) >>> 0));
      edge(c, b); edge(a, c);
    } else {
      // Three vertices: the first new (or written out), the other two each new, recent, or written out.
      // 0xf0-0xfd take the two from the table at the end; 0xfe and 0xff from the next data byte (0 starts `next` over).
      const zw = y < 14 ? src[aux + y] : src[at.i++], z = zw >> 4, w = zw & 15, own = y >= 14;
      if (own && zw === 0) next = 0;
      a = y === 15 ? index() : next++;
      b = z === 0 ? next++ : own && z === 15 ? index() : recent(z - 1);
      c = w === 0 ? next++ : own && w === 15 ? index() : recent(w - 1);
      edge(b, a); edge(c, b); edge(a, c);
      vert(a);
      if (z === 0 || (own && z === 15)) vert(b);
      if (w === 0 || (own && w === 15)) vert(c);
    }
    out[t * 3] = a; out[t * 3 + 1] = b; out[t * 3 + 2] = c;
  }
  if (at.i !== aux) fail(`triangle data has ${Math.abs(aux - at.i)} bytes ${at.i < aux ? 'left over' : 'too few'}`);
  return indexBytes(out, stride);
}

/** Mode INDICES: any index sequence, each a zigzag delta from one of two running values (its lowest bit says which). */
export function decodeIndices(src: Uint8Array, count: number, stride: number): Uint8Array {
  if (src[0] !== 0xd1) fail(`index data header ${hex(src[0])} is not 0xd1`);
  const end = src.length - 4, out = new Uint32Array(count), last = [0, 0], at = { i: 1 };
  if (end < 1) fail('index data is cut short');
  for (let i = 0; i < count; i++) {
    const v = varint(src, at), k = v & 1;
    out[i] = last[k] = (last[k] + ((v >>> 2) ^ -((v >>> 1) & 1))) >>> 0;
  }
  if (at.i !== end) fail(`index data has ${Math.abs(end - at.i)} bytes ${at.i < end ? 'left over' : 'too few'}`);
  return indexBytes(out, stride);
}

// Round half away from zero, as the filters ask.
const round = (x: number): number => (x < 0 ? -Math.floor(-x + 0.5) : Math.floor(x + 0.5));

/** A filter undone in place on decoded elements (Appendix B). `khr`: COLOR is allowed. */
export function unfilter(data: Uint8Array, count: number, stride: number, filter: string, khr = false): void {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const wide = stride === 8, get = (o: number): number => (wide ? view.getInt16(o, true) : view.getInt8(o));
  const put = (o: number, v: number): void => { if (wide) view.setInt16(o, v, true); else view.setInt8(o, v); };
  const size = (ok: boolean): void => { if (!ok) fail(`filter ${filter} does not take stride ${stride}`); };
  if (filter === 'NONE') return;
  if (filter === 'OCTAHEDRAL') {
    // Unit vectors: x, y in octahedral form, K-bit, and 1.0 in that K; out as normalized integers, the 4th as it was.
    size(stride === 4 || wide);
    const max = wide ? 32767 : 127, w = wide ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const o = i * stride, one = get(o + 2 * w);
      let x = get(o) / one, y = get(o + w) / one;
      const z = 1 - Math.abs(x) - Math.abs(y), t = Math.min(z, 0);
      x = x >= 0 ? x + t : x - t;
      y = y >= 0 ? y + t : y - t;
      const len = Math.sqrt(x * x + y * y + z * z);
      put(o, round((x / len) * max)); put(o + w, round((y / len) * max)); put(o + 2 * w, round((z / len) * max));
    }
  } else if (filter === 'QUATERNION') {
    // Unit quaternions: the three smaller components times sqrt(2), K-bit; the 4th is 1.0 in that K but for its two lowest bits, which name the largest.
    size(wide);
    for (let i = 0; i < count; i++) {
      const o = i * 8, last = view.getInt16(o + 6, true), one = last | 3, s = Math.SQRT1_2 / one;
      const q = [view.getInt16(o, true) * s, view.getInt16(o + 2, true) * s, view.getInt16(o + 4, true) * s];
      const w = Math.sqrt(Math.max(0, 1 - q[0] * q[0] - q[1] * q[1] - q[2] * q[2])), big = last & 3;
      for (let c = 0; c < 4; c++) view.setInt16(o + ((big + c) % 4) * 2, round((c ? q[c - 1] : w) * 32767), true);
    }
  } else if (filter === 'EXPONENTIAL') {
    // Floats as an 8-bit exponent over a 24-bit mantissa: 2^e * m, exactly.
    size(stride % 4 === 0);
    for (let o = 0; o < count * stride; o += 4) {
      const v = view.getInt32(o, true);
      view.setFloat32(o, 2 ** (v >> 24) * ((v << 8) >> 8), true);
    }
  } else if (filter === 'COLOR' && khr) {
    // YCoCg, K-bit; alpha in K-1 bits under a set bit K-1, which gives K. Out as unsigned normalized RGBA.
    size(stride === 4 || wide);
    const w = wide ? 2 : 1, max = wide ? 65535 : 255, uget = (o: number): number => (wide ? view.getUint16(o, true) : data[o]);
    const uput = (o: number, v: number): void => { if (wide) view.setUint16(o, v, true); else data[o] = v; };
    for (let i = 0; i < count; i++) {
      const o = i * stride, y = uget(o), co = get(o + w), cg = get(o + 2 * w), alpha = uget(o + 3 * w);
      const scale = (1 << (31 - Math.clz32(alpha) + 1)) - 1;
      let a = alpha & (scale >> 1);
      a = (a << 1) | (a & 1);
      const ss = max / scale;
      uput(o, round((y + co - cg) * ss)); uput(o + w, round((y + cg) * ss)); uput(o + 2 * w, round((y - co - cg) * ss)); uput(o + 3 * w, round(a * ss));
    }
  } else fail(`filter ${filter} is not one of NONE, OCTAHEDRAL, QUATERNION, EXPONENTIAL${khr ? ', COLOR' : ''}`);
}

/** One buffer view's data from its compressed bytes, as the extension object describes it (`khr`: KHR_meshopt_compression). */
export function decodeView(src: Uint8Array, count: number, stride: number, mode: string, filter = 'NONE', khr = false): Uint8Array {
  if (mode === 'ATTRIBUTES') {
    const out = decodeVertices(src, count, stride, khr);
    unfilter(out, count, stride, filter, khr);
    return out;
  }
  if (mode !== 'TRIANGLES' && mode !== 'INDICES') fail(`mode ${mode} is not ATTRIBUTES, TRIANGLES or INDICES`);
  if (filter !== 'NONE') fail(`mode ${mode} takes no filter (${filter})`);
  return mode === 'TRIANGLES' ? decodeTriangles(src, count, stride) : decodeIndices(src, count, stride);
}

/**
 * Every compressed buffer view of a model decoded: its bytes become a buffer of their own at the
 * end of `buffers`, and the view points at them (with the extension's stride for ATTRIBUTES).
 */
export function unpack(json: any, buffers: Uint8Array[]): void {
  (json.bufferViews ?? []).forEach((v: any, i: number) => {
    const khr = v.extensions?.KHR_meshopt_compression, e = khr ?? v.extensions?.EXT_meshopt_compression;
    if (!e) return;
    const from = e.byteOffset ?? 0, src = buffers[e.buffer]?.subarray(from, from + e.byteLength);
    if (!src || src.length !== e.byteLength) throw new Error(`buffer view ${i}: its compressed data is missing or cut short`);
    let data: Uint8Array;
    try { data = decodeView(src, e.count, e.byteStride, e.mode, e.filter ?? 'NONE', !!khr); } catch (err) { throw new Error(`buffer view ${i}: ${(err as Error).message}`); }
    buffers.push(data);
    json.bufferViews[i] = { ...v, buffer: buffers.length - 1, byteOffset: 0, byteLength: data.length, ...(e.mode === 'ATTRIBUTES' ? { byteStride: e.byteStride } : {}) };
  });
}
