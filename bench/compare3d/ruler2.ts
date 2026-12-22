// 둘째 자. CONTRACT.ko.md의 글만 보고 처음부터 새로 썼다. make3d의 measure.ts나 grade.ts와 코드를 나누지 않는다(같은 착각을 하지 않으려고).
// 약속이 여러 가지로 읽히는 곳은 읽는 방식을 여럿 두고, 모두 맞아야 통과다. 틀리면 어느 읽기에서 틀렸는지 적는다.
//
//   node bench/compare3d/ruler2.ts object.glb 묶음.json id [--alt]
//   node bench/compare3d/ruler2.ts --all 묶음.json [--only 앞글자] [--still] [--keep 폴더]
//     묶음의 명세마다 spec·alt·other를 make3d로 만들어 재고, bad는 E 줄을 본다. --still은 움직임(move, with)을 떼고 만든다.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type V3 = [number, number, number];
type Want = { k: string; axis?: string; m?: number; color?: string; n?: number; word?: string; of?: string };
type Spec = { name: string; size: Record<string, number>; parts: any[] };
export type Entry = { id: string; spec: Spec; want: Want[]; alt: Spec; other: string };
export type Bad = { id: string; spec: Spec; fields: string[] };
export type Bundle = { words: Entry[]; bad: Bad[] };

// ── GLB 읽기 ──────────────────────────────────────────────
type Tri = { p: [V3, V3, V3]; rgb: V3; node: number; area: number; color: string };

const mul = (a: number[], b: number[]) => { // 열 우선 4x4
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
};
const local = (n: any): number[] => {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0,
    2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0,
    2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, t[0], t[1], t[2], 1];
};
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function readGlb(buf: Buffer): Tri[] {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67 || buf.readUInt32LE(4) !== 2) throw new Error('GLB가 아니다');
  let doc: any = null, bin: Buffer | null = null;
  for (let at = 12; at + 8 <= buf.length;) {
    const len = buf.readUInt32LE(at), kind = buf.readUInt32LE(at + 4), body = buf.subarray(at + 8, at + 8 + len);
    if (kind === 0x4e4f534a) doc = JSON.parse(body.toString('utf8')); else if (kind === 0x004e4942 && !bin) bin = body;
    at += 8 + len;
  }
  if (!doc) throw new Error('JSON 조각이 없다');
  if ((doc.extensionsRequired ?? []).length) throw new Error('못 잼: 확장 ' + doc.extensionsRequired);
  if ((doc.skins ?? []).length) throw new Error('못 잼: 스킨');
  if ((doc.buffers ?? []).some((b: any) => b.uri)) throw new Error('못 잼: 밖 버퍼');
  const dv = new DataView(bin!.buffer, bin!.byteOffset, bin!.byteLength);
  const width: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (i: number): number[][] => {
    const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], w = width[a.type];
    if (a.sparse) throw new Error('못 잼: sparse');
    const sz = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as any)[a.componentType];
    const step = v.byteStride ?? sz * w, from = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out: number[][] = [];
    for (let e = 0; e < a.count; e++) {
      const row: number[] = [];
      for (let c = 0; c < w; c++) {
        const at = from + e * step + c * sz;
        let x: number;
        switch (a.componentType) {
          case 5120: x = dv.getInt8(at); if (a.normalized) x = Math.max(x / 127, -1); break;
          case 5121: x = dv.getUint8(at); if (a.normalized) x /= 255; break;
          case 5122: x = dv.getInt16(at, true); if (a.normalized) x = Math.max(x / 32767, -1); break;
          case 5123: x = dv.getUint16(at, true); if (a.normalized) x /= 65535; break;
          case 5125: x = dv.getUint32(at, true); break;
          default: x = dv.getFloat32(at, true);
        }
        if (!Number.isFinite(x)) throw new Error('수가 아닌 값');
        row.push(x);
      }
      out.push(row);
    }
    return out;
  };
  const tris: Tri[] = [];
  const visit = (ni: number, up: number[]) => {
    const n = doc.nodes[ni], m = mul(up, local(n));
    if (n.mesh !== undefined) for (const pr of doc.meshes[n.mesh].primitives) {
      const mode = pr.mode ?? 4;
      if (mode < 4) continue;
      const pos = read(pr.attributes.POSITION).map(([x, y, z]): V3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]);
      const vc = pr.attributes.COLOR_0 !== undefined ? read(pr.attributes.COLOR_0) : null;
      const pbr = (pr.material !== undefined ? doc.materials[pr.material] : {}).pbrMetallicRoughness ?? {};
      if (pbr.baseColorTexture) throw new Error('둘째 자는 텍스처를 재지 않는다');
      const f = pbr.baseColorFactor ?? [1, 1, 1, 1];
      const ix = pr.indices !== undefined ? read(pr.indices).map(r => r[0]) : pos.map((_, i) => i);
      const push = (a: number, b: number, c: number) => {
        const p: Tri['p'] = [pos[a], pos[b], pos[c]];
        const k = cross(sub(p[1], p[0]), sub(p[2], p[0]));
        const rgb = [0, 1, 2].map(i => f[i] * (vc ? (vc[a][i] + vc[b][i] + vc[c][i]) / 3 : 1)) as V3;
        tris.push({ p, rgb, node: ni, area: Math.sqrt(dot(k, k)) / 2, color: '' });
      };
      if (mode === 4) for (let i = 0; i + 2 < ix.length; i += 3) push(ix[i], ix[i + 1], ix[i + 2]);
      else if (mode === 5) for (let i = 0; i + 2 < ix.length; i++) i % 2 ? push(ix[i + 1], ix[i], ix[i + 2]) : push(ix[i], ix[i + 1], ix[i + 2]);
      else for (let i = 1; i + 1 < ix.length; i++) push(ix[0], ix[i], ix[i + 1]);
    }
    for (const c of n.children ?? []) visit(c, m);
  };
  const roots = doc.scenes?.[doc.scene ?? 0]?.nodes ?? [];
  for (const r of roots) visit(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  if (!tris.length) throw new Error('삼각형이 없다');
  return tris;
}

// ── 색 ────────────────────────────────────────────────────
const NAMES: [string, string][] = [['black', '000000'], ['white', 'ffffff'], ['gray', '808080'], ['red', 'ff0000'], ['orange', 'ff8000'], ['yellow', 'ffe000'], ['green', '00a000'], ['blue', '0050ff'], ['purple', '8000c0'], ['pink', 'ff80c0'], ['brown', '8b4513']];
const ALSO: [string, string][] = [['black', '333333'], ['gray', '505050'], ['red', 'c03028'], ['red', '8b0000'], ['blue', '000080'], ['brown', '5c4033'], ['pink', 'ffc0cb']];
const lin = (s: number) => s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
const srgb = (l: number) => l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
const lab = (c: V3): V3 => { // 선형 rgb, D65
  const f = (t: number) => t > 216 / 24389 ? Math.cbrt(t) : (t * 24389 / 27 + 16) / 116;
  const X = f((0.4124564 * c[0] + 0.3575761 * c[1] + 0.1804375 * c[2]) / 0.95047), Y = f(0.2126729 * c[0] + 0.7151522 * c[1] + 0.072175 * c[2]), Z = f((0.0193339 * c[0] + 0.119192 * c[1] + 0.9503041 * c[2]) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};
const hexLab = (h: string) => lab([0, 2, 4].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255)) as V3);
const E94 = (a: V3, b: V3) => {
  const c1 = Math.hypot(a[1], a[2]), c2 = Math.hypot(b[1], b[2]), dl = a[0] - b[0], dc = c1 - c2, dh2 = Math.max(0, (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 - dc * dc);
  return Math.sqrt(dl * dl + (dc / (1 + 0.045 * c1)) ** 2 + dh2 / (1 + 0.015 * c1) ** 2);
};
const E76 = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const T11 = NAMES.map(([n, h]) => [n, hexLab(h)] as const), T18 = [...T11, ...ALSO.map(([n, h]) => [n, hexLab(h)] as const)];
const near = (t: readonly (readonly [string, V3])[], d: typeof E76, c: V3) => t.reduce((b, [n, l]) => { const e = d(l, c); return e < b[1] ? [n, e] as [string, number] : b; }, ['', Infinity] as [string, number])[0];
const seen = new Map<string, string>();
/** 읽는 방식 네 가지(11색 ΔE76, 18색 ΔE76, 11색 ΔE94, 8비트로 줄인 뒤 11색 ΔE76)가 모두 같은 이름이어야 그 이름이다. */
function nameColor(c: V3): string {
  const key = c.join();
  if (!seen.has(key)) {
    const l = lab(c), round = lab(c.map(v => lin(Math.round(srgb(Math.min(1, Math.max(0, v))) * 255) / 255)) as V3);
    const got = new Set([near(T11, E76, l), near(T18, E76, l), near(T11, E94, l), near(T11, E76, round)]);
    seen.set(key, got.size === 1 ? [...got][0] : '?' + [...got].join('/'));
  }
  return seen.get(key)!;
}

// ── 조각 ──────────────────────────────────────────────────
type Box = { lo: V3; hi: V3 };
type Piece = Box & { color: string; area: number; tris: Tri[] };
const boxOf = (ps: Iterable<V3>): Box => { const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity]; for (const p of ps) for (let i = 0; i < 3; i++) { if (p[i] < lo[i]) lo[i] = p[i]; if (p[i] > hi[i]) hi[i] = p[i]; } return { lo, hi }; };
const join = (bs: Box[]): Box => boxOf(bs.flatMap(b => [b.lo, b.hi]));
const mid = (b: Box): V3 => [0, 1, 2].map(i => (b.lo[i] + b.hi[i]) / 2) as V3;
const ext = (b: Box): V3 => sub(b.hi, b.lo);

/** 같은 노드, 같은 색에서 꼭짓점 자리가 tol 안에 있으면 이어졌다고 본다(0이면 꼭 같은 자리). */
function split(tris: Tri[], tol: number): Piece[] {
  const up = tris.map((_, i) => i);
  const find = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const cells = new Map<string, { p: V3; t: number }[]>();
  tris.forEach((t, i) => {
    for (const p of t.p) {
      const head = t.node + '|' + t.color + '|';
      if (tol === 0) {
        const k = head + p.map(v => v + 0).join(), c = cells.get(k);
        if (c) up[find(i)] = find(c[0].t); else cells.set(k, [{ p, t: i }]);
        continue;
      }
      const g = p.map(v => Math.floor(v / tol));
      for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++)
        for (const o of cells.get(head + (g[0] + x) + ',' + (g[1] + y) + ',' + (g[2] + z)) ?? []) if (Math.hypot(...sub(o.p, p)) <= tol) up[find(i)] = find(o.t);
      const k = head + g.join(), c = cells.get(k);
      if (!c) cells.set(k, [{ p, t: i }]); else if (!c.some(o => o.p.every((v, j) => v === p[j]))) c.push({ p, t: i });
    }
  });
  const by = new Map<number, Tri[]>();
  tris.forEach((t, i) => { const r = find(i); by.has(r) ? by.get(r)!.push(t) : by.set(r, [t]); });
  return [...by.values()].map(ts => ({ ...boxOf(ts.flatMap(t => t.p)), color: ts[0].color, area: ts.reduce((s, t) => s + t.area, 0), tris: ts }));
}

// ── 삼각형 사이의 거리(조각이 닿아 있는지) ─────────────────
function segSeg(p1: V3, q1: V3, p2: V3, q2: V3): number {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), cl = (v: number) => Math.min(1, Math.max(0, v));
  let s = 0, t = 0;
  if (a <= 1e-24 && e <= 1e-24) return Math.sqrt(dot(r, r));
  if (a <= 1e-24) t = cl(f / e);
  else {
    const c = dot(d1, r);
    if (e <= 1e-24) s = cl(-c / a);
    else { const b = dot(d1, d2), den = a * e - b * b; s = den > 1e-24 ? cl((b * f - c * e) / den) : 0; t = (b * s + f) / e; if (t < 0) { t = 0; s = cl(-c / a); } else if (t > 1) { t = 1; s = cl((b - c) / a); } }
  }
  const v: V3 = [r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t];
  return Math.sqrt(dot(v, v));
}
/** 점에서 면 안쪽으로 내린 수선의 길이. 발이 삼각형 밖이면 모서리 쪽(segSeg)이 답이라 Infinity. */
function drop(p: V3, t: Tri['p']): number {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), nn = dot(n, n);
  if (nn <= 1e-30) return Infinity;
  const h = dot(sub(p, t[0]), n) / nn, q: V3 = [p[0] - n[0] * h, p[1] - n[1] * h, p[2] - n[2] * h];
  for (let i = 0; i < 3; i++) if (dot(cross(sub(t[(i + 1) % 3], t[i]), sub(q, t[i])), n) < 0) return Infinity;
  return Math.abs(h) * Math.sqrt(nn);
}
const pierce = (a: V3, b: V3, t: Tri['p']): boolean => {
  const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), da = dot(sub(a, t[0]), n), db = dot(sub(b, t[0]), n);
  if (da * db > 0 || da === db) return false;
  const k = da / (da - db), q: V3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  return [0, 1, 2].every(i => dot(cross(sub(t[(i + 1) % 3], t[i]), sub(q, t[i])), n) >= 0);
};
const gapBox = (a: Box, b: Box) => Math.hypot(...[0, 1, 2].map(i => Math.max(0, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i])));
function within(a: Piece, b: Piece, lim: number): boolean {
  if (gapBox(a, b) > lim) return false;
  const pick = (x: Piece, y: Piece) => x.tris.filter(t => t.area > 0).map(t => ({ t: t.p, b: boxOf(t.p) })).filter(t => gapBox(t.b, y) <= lim);
  const A = pick(a, b), B = pick(b, a);
  for (const s of A) for (const t of B) {
    if (gapBox(s.b, t.b) > lim) continue;
    for (let i = 0; i < 3; i++) {
      if (drop(s.t[i], t.t) <= lim || drop(t.t[i], s.t) <= lim) return true;
      if (pierce(s.t[i], s.t[(i + 1) % 3], t.t) || pierce(t.t[i], t.t[(i + 1) % 3], s.t)) return true;
      for (let j = 0; j < 3; j++) if (segSeg(s.t[i], s.t[(i + 1) % 3], t.t[j], t.t[(j + 1) % 3]) <= lim) return true;
    }
  }
  return false;
}
function islands(ps: Piece[], lim: number): Piece[][] {
  const left = new Set(ps), out: Piece[][] = [];
  while (left.size) {
    const first = [...left][0], grp = [first]; left.delete(first);
    for (let i = 0; i < grp.length; i++) for (const p of [...left]) if (within(grp[i], p, lim)) { left.delete(p); grp.push(p); }
    out.push(grp);
  }
  return out;
}

// ── 재기 ──────────────────────────────────────────────────
const AX: Record<string, number> = { x: 0, y: 1, z: 2 };
const near5 = (got: number, m: number) => Math.abs(got - m) <= 0.05 * Math.min(got, m); // 명세 값의 5%로 읽어도 잰 값의 5%로 읽어도 안
const f3 = (v: number) => +v.toPrecision(4);

/** 자리 하나를 본다. cs: 부품 하나하나의 상자. 되돌리는 것은 틀린 까닭들. */
function place(w: Want, cs: Box[], ref: Box | null, whole: Box, pad: number): string[] {
  const bad: string[] = [], L = Math.max(...ext(whole)), c = cs.map(mid), eps = 1e-6 * L;
  const out = (i: number, s: number) => c.map(p => s > 0 ? p[i] - ref!.hi[i] : ref!.lo[i] - p[i]);
  const need = (i: number, s: number) => { const v = Math.min(...out(i, s)); if (!(v > eps)) bad.push(`가운데가 기준 면보다 ${f3(-v / L * 100)}% 안쪽`); };
  switch (w.word) {
    case 'above': need(1, 1); break;
    case 'below': need(1, -1); break;
    case 'left': need(0, -1); break;
    case 'right': need(0, 1); break;
    case 'back': need(2, -1); break;
    case 'front': need(2, 1); break;
    case 'sides': {
      const l = out(0, -1).filter(v => v > eps).length, r = out(0, 1).filter(v => v > eps).length;
      if (l + r !== cs.length || l !== r) bad.push(`왼쪽 ${l}, 오른쪽 ${r}, 모두 ${cs.length}`);
      break;
    }
    case 'inside': for (const b of cs) for (let i = 0; i < 3; i++) { const v = Math.max(ref!.lo[i] - b.lo[i], b.hi[i] - ref!.hi[i]); if (v > pad * L + eps) bad.push(`${'xyz'[i]}로 ${f3(v / L * 100)}% 나감`); } break;
    case 'corners': {
      const m = mid(ref!), e = ext(ref!), q = new Set<number>();
      for (const p of c) {
        const x = p[0] - m[0], z = p[2] - m[2];
        if (!(Math.abs(x) > e[0] / 4 + eps && Math.abs(z) > e[2] / 4 + eps)) bad.push('귀퉁이보다 가운데에 가깝다');
        if (Math.abs(x) > e[0] / 2 + 0.05 * L || Math.abs(z) > e[2] / 2 + 0.05 * L) bad.push('기준에서 멀리 벗어난 귀퉁이');
        q.add((x > 0 ? 1 : 0) + (z > 0 ? 2 : 0));
      }
      if (q.size < 4) bad.push(`귀퉁이 ${q.size}곳`);
      break;
    }
    case 'row': {
      const a = AX[w.axis!], v = c.map(p => p[a]).sort((x, y) => x - y), gaps = v.slice(1).map((x, i) => x - v[i]), mean = (v[v.length - 1] - v[0]) / Math.max(1, gaps.length);
      if (gaps.length && !(mean > 1e-3 * L)) bad.push('한자리에 겹침');
      for (const g of gaps) if (Math.abs(g - mean) > 0.25 * mean) { bad.push(`간격 ${f3(g)} 평균 ${f3(mean)}`); break; }
      for (const o of [0, 1, 2]) if (o !== a) { const s = Math.max(...c.map(p => p[o])) - Math.min(...c.map(p => p[o])); if (s > 0.1 * L) bad.push(`${'xyz'[o]}로 ${f3(s / L * 100)}% 흩어짐`); }
      break;
    }
    case 'ring': {
      const a = AX[w.axis!], [i, j] = [0, 1, 2].filter(k => k !== a), n = c.length;
      const mean = [i, j].map(k => c.reduce((s, p) => s + p[k], 0) / n), all = mid(whole);
      // 가리킨 부품이 있으면 고리는 그 부품을 두르는 것이다(비행기 코의 프로펠러는 비행기 상자의 가운데를 두르지 않는다). 없을 때만 물건 가운데로도 읽는다.
      const about: [string, number, number][] = [['조각 평균', mean[0], mean[1]]];
      if (!ref) about.push(['물건 가운데', all[i], all[j]]); else { const r = mid(ref); about.push(['기준 가운데', r[i], r[j]]); }
      for (const [name, ox, oy] of about) {
        const d = c.map(p => Math.hypot(p[i] - ox, p[j] - oy)), r = d.reduce((s, v) => s + v, 0) / n;
        if (!(r > 0.01 * L)) { bad.push(`[축=${name}] 반지름이 없다`); continue; }
        const far = Math.max(...d.map(v => Math.abs(v - r))); if (far > 0.15 * r) bad.push(`[축=${name}] 거리가 평균과 ${f3(far / r * 100)}% 다름`);
        const t = c.map(p => Math.atan2(p[j] - oy, p[i] - ox) * 180 / Math.PI).sort((x, y) => x - y), one = 360 / n;
        const off = Math.max(...t.map((v, k) => Math.abs((k + 1 < n ? t[k + 1] : t[0] + 360) - v - one)), ...t.map((v, k) => Math.abs(v - t[0] - k * one)));
        if (off > 15) bad.push(`[축=${name}] 각도가 ${f3(off)}도 다름`);
      }
      break;
    }
    default: bad.push('모르는 낱말');
  }
  return bad;
}

export type Result = { fails: string[]; notes: string[] };
/** want를 모두 본다. 읽는 방식(붙이는 거리 3 × 작은 조각 기준 2 × 노드 나누기)이 하나라도 틀리면 실패. */
export function measure(buf: Buffer, want: Want[], refOf: (color: string) => string | null = () => null): Result {
  let tris: Tri[];
  try { tris = readGlb(buf); } catch (e) { return { fails: [(e as Error).message], notes: [] }; }
  for (const t of tris) t.color = nameColor(t.rgb);
  const whole = boxOf(tris.flatMap(t => t.p)), L = Math.max(...ext(whole)), total = tris.reduce((s, t) => s + t.area, 0);
  const found = new Map<string, string[]>(), notes: string[] = [];
  const say = (what: string, how: string) => { const h = found.get(what); h ? h.includes(how) || h.push(how) : found.set(what, [how]); };
  for (const c of new Set(tris.map(t => t.color))) if (c[0] === '?') say('색이 읽는 법마다 다르다 ' + c, '색');
  for (const w of want) if (w.k === 'size') { const g = ext(whole)[AX[w.axis!]]; if (!near5(g, w.m!)) say(`전체 ${w.axis} ${w.m} 잰 값 ${f3(g)}`, '상자'); }
  const ones = new Set(want.filter(w => w.k === 'has').map(w => w.color!));
  for (const tol of [0, 1e-5, 1e-4]) {
    const raw = split(tris, tol);
    for (const cut of [0.0005, 0.0006]) { // 0.05% 바로 위에 걸친 것도 잡는다
      const how = `붙임 ${tol} 기준 ${cut * 100}%`;
      const by = new Map<string, Piece[]>();
      for (const p of raw) if (p.area >= cut * total) by.has(p.color) ? by.get(p.color)!.push(p) : by.set(p.color, [p]);
      const refBoxes = (color: string): Box[] => { const ps = by.get(color) ?? []; if (!ps.length) return []; const big = ps.reduce((a, b) => b.area > a.area ? b : a); return ones.has(color) && ps.length > 1 ? [join(ps), big] : [join(ps)]; };
      for (const w of want) {
        if (w.k === 'size' || w.k === 'move') continue;
        const ps = by.get(w.color!) ?? [], one = ones.has(w.color!);
        if (!ps.length) { say(`${w.color} 없음`, how); continue; }
        if (w.k === 'count' && ps.length !== w.n) say(`${w.color} 개수 ${w.n} 잰 값 ${ps.length}`, how);
        // 개수 1인데 조각이 여럿이면 합친 상자, 가장 큰 조각, 조각 하나하나로 모두 읽어 본다
        const reads: [string, Box[]][] = !one || ps.length === 1 ? [['', ps]] : [[' 합친 상자', [join(ps)]], [' 큰 조각', [ps.reduce((a, b) => b.area > a.area ? b : a)]], [' 조각마다', ps]];
        for (const [r, bs] of reads) {
          if (w.k === 'part' && r !== ' 조각마다') for (const b of bs) {
            const e = ext(b), g = w.axis === 'min' ? Math.min(...e) : w.axis === 'max' ? Math.max(...e) : e[AX[w.axis!]];
            if (!near5(g, w.m!)) { say(`${w.color} ${w.axis} ${w.m} 잰 값 ${f3(g)}`, how + r); break; }
          }
          if (w.k === 'place') {
            const ring = w.word === 'ring' ? refOf(w.color!) : null;
            const refs: (Box | null)[] = w.of ? refBoxes(w.of) : ring ? refBoxes(ring) : [null];
            if (w.of && !refs.length) { say(`${w.of} 없음`, how); continue; }
            for (const ref of refs.length ? refs : [null]) for (const b of place(w, bs, ref, whole, 0.05)) say(`${w.color} ${w.word} ${w.of ?? w.axis}: ${b}`, how + r);
          }
        }
      }
    }
    if (tol === 0) {
      const isl = islands(raw.filter(p => p.area > 0), 0.02 * L);
      if (isl.length > 1) say(`떨어진 덩어리 ${isl.length}개: ${isl.map(g => [...new Set(g.map(p => p.color))].join('+')).join(' | ')}`, '틈 2%');
      const small = raw.filter(p => p.area < 0.0005 * total); if (small.length) notes.push(`세지 않는 작은 조각 ${small.length}개(${[...new Set(small.map(p => p.color))]})`);
      for (const c of ones) { const n = raw.filter(p => p.color === c && p.area >= 0.0005 * total).length; if (n > 1) notes.push(`${c} 한 부품이 ${n}조각`); }
    }
  }
  return { fails: [...found].map(([k, v]) => `${k}  (${v.length > 2 ? v[0] + ' 등 ' + v.length : v.join(', ')})`), notes };
}

/** 명세의 want를 alt의 숫자와 색으로 옮긴다(부품은 순서가 아니라 role로 짝짓는다). */
export function wantAlt(e: Entry): Want[] {
  const role = (c: string) => e.spec.parts.find(p => p.color === c).role, to = (c: string) => e.alt.parts.find(p => p.role === role(c));
  return e.want.map(w => {
    const o: Want = { ...w };
    if (w.k === 'size') { o.m = e.alt.size[{ x: 'width', y: 'height', z: 'depth' }[w.axis!]!]; return o; }
    if (w.k === 'move') return o;
    const p = to(w.color!); o.color = p.color;
    if (w.of) o.of = to(w.of).color;
    if (w.k === 'count') o.n = p.count;
    if (w.k === 'part') o.m = p.size[{ x: 'width', y: 'height', z: 'depth', min: 'thick', max: 'long' }[w.axis!]!];
    return o;
  });
}
const refs = (s: Spec) => (color: string): string | null => { // ring인 부품이 다른 낱말로 가리키는 부품. 축을 그 부품 가운데로 읽는 채점자를 흉내 낸다
  const pl = s.parts.find(p => p.color === color)?.place?.find((q: any) => q.of); return pl ? s.parts.find(p => p.role === pl.of)?.color ?? null : null;
};
export const judge = (buf: Buffer, e: Entry, alt: boolean): Result => measure(buf, alt ? wantAlt(e) : e.want, refs(alt ? e.alt : e.spec));

// ── 만들어서 재기 ─────────────────────────────────────────
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
type Made = { code: number; out: string; glb: Buffer | null };
export function make(spec: Spec, dir: string): Promise<Made> {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'spec.json'), to = path.join(dir, 'out');
  fs.writeFileSync(file, JSON.stringify(spec)); fs.mkdirSync(to, { recursive: true });
  return new Promise(ok => execFile(process.execPath, ['scripts/make3d.ts', file, '--out', to], { cwd: ROOT, timeout: 120000, maxBuffer: 1 << 26 }, (err, so, se) => {
    const g = path.join(to, 'object.glb');
    ok({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: so + se, glb: fs.existsSync(g) ? fs.readFileSync(g) : null });
  }));
}
const still = (s: Spec): Spec => ({ ...s, parts: s.parts.map(({ move, with: w, ...p }) => p) });
export type Line = { id: string; ok: boolean; text: string[] };
export async function runAll(b: Bundle, o: { only?: string; still?: boolean; keep?: string; jobs?: number } = {}): Promise<Line[]> {
  const base = o.keep ?? fs.mkdtempSync(path.join(os.tmpdir(), 'ruler2-')), jobs: (() => Promise<Line>)[] = [];
  const hit = (id: string) => !o.only || id.startsWith(o.only);
  for (const e of b.words.filter(w => hit(w.id))) for (const kind of ['spec', 'alt', 'other'] as const) jobs.push(async () => {
    const s = kind === 'alt' ? e.alt : kind === 'other' ? { ...e.spec, name: e.other } : e.spec;
    const m = await make(o.still ? still(s) : s, path.join(base, `${e.id}-${kind}`));
    const r = m.glb ? judge(m.glb, e, kind === 'alt') : { fails: ['object.glb 없음'], notes: [] };
    if (m.code) r.fails.unshift(`종료 코드 ${m.code}: ${m.out.trim().split('\n').slice(0, 2).join(' / ')}`);
    return { id: `${e.id} ${kind}`, ok: !r.fails.length, text: [...r.fails, ...r.notes.map(n => '참고: ' + n)] };
  });
  for (const e of (b.bad ?? []).filter(w => hit(w.id))) jobs.push(async () => {
    const m = await make(e.spec, path.join(base, e.id)), first = m.out.split('\n').find(l => l.startsWith('E ')) ?? '', field = first.split(' ')[1] ?? '';
    const t: string[] = [];
    if (!m.code) t.push('종료 코드 0'); if (m.glb) t.push('object.glb를 만들었다');
    if (!e.fields.includes(field)) t.push(`첫 줄 "${first}" 바란 칸 ${e.fields.join(' | ')}`);
    return { id: e.id, ok: !t.length, text: t };
  });
  const out: Line[] = new Array(jobs.length); let at = 0;
  await Promise.all(Array.from({ length: o.jobs ?? Math.max(1, Math.min(8, os.availableParallelism())) }, async () => { while (at < jobs.length) { const i = at++; out[i] = await jobs[i](); } }));
  if (!o.keep) fs.rmSync(base, { recursive: true, force: true });
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), val = (k: string) => a.includes(k) ? a[a.indexOf(k) + 1] : undefined;
  if (a[0] === '--all') {
    const ls = await runAll(JSON.parse(fs.readFileSync(a[1], 'utf8')), { only: val('--only'), still: a.includes('--still'), keep: val('--keep') });
    for (const l of ls) { console.log(`${l.ok ? 'ok  ' : 'FAIL'} ${l.id}`); if (!l.ok || a.includes('--notes')) for (const t of l.text) console.log('       ' + t); }
    console.log(`둘째 자: ${ls.filter(l => l.ok).length}/${ls.length}`); process.exitCode = ls.every(l => l.ok) ? 0 : 1;
  } else if (a.length >= 3) {
    const e = (JSON.parse(fs.readFileSync(a[1], 'utf8')) as Bundle).words.find(w => w.id === a[2]);
    if (!e) { console.error('그런 id가 없다: ' + a[2]); process.exit(2); }
    const r = judge(fs.readFileSync(a[0]), e, a.includes('--alt'));
    for (const t of r.fails) console.log('FAIL ' + t); for (const t of r.notes) console.log('참고 ' + t);
    console.log(r.fails.length ? '틀림' : '맞음'); process.exitCode = r.fails.length ? 1 : 0;
  } else { console.error('쓰는 법: ruler2.ts object.glb 묶음.json id [--alt] | --all 묶음.json [--only 앞글자] [--still] [--keep 폴더] [--notes]'); process.exitCode = 2; }
}
