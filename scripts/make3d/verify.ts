// Whether what was made is what the spec says, measured from the files alone by the rules of
// bench/compare3d/CONTRACT.ko.md: the triangles of object.glb, and the scene played by Kiln. It shares
// nothing with layout.ts and build.ts but the spec.
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../../src/commands.ts';
import { ONE } from '../../src/fx.ts';
import { checkMesh } from '../../src/meshcheck.ts';
import { run } from '../../src/run.ts';
import type { World } from '../../src/world.ts';
import { AXES, DIMS } from './spec.ts';
import type { Color, Spec } from './spec.ts';

type V3 = [number, number, number];
export interface Lump { color: string; lo: V3; hi: V3; area: number; tris: number[] }
export interface Seen { lo: V3; hi: V3; lumps: Lump[] }

const PALETTE: Record<Color, string> = { black: '000000', white: 'ffffff', gray: '808080', red: 'ff0000', orange: 'ff8000', yellow: 'ffe000', green: '00a000', blue: '0050ff', purple: '8000c0', pink: 'ff80c0', brown: '8b4513' };
const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** CIELAB of linear light. */
function lab([r, g, b]: number[]): number[] {
  const h = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = h((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = h(0.2126 * r + 0.7152 * g + 0.0722 * b), z = h((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const LAB = Object.entries(PALETTE).map(([name, h]) => [name, lab([0, 2, 4].map((i) => linear(parseInt(h.slice(i, i + 2), 16) / 255)))] as const);
function nameOf(light: number[]): string {
  const q = lab(light);
  let best = '', d = Infinity;
  for (const [n, p] of LAB) { const e = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]); if (e < d) { d = e; best = n; } }
  return best;
}

/** What is in a GLB: its box, and its lumps (joined triangles of one colour in one node). */
export function look(bytes: Uint8Array): Seen {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + n))), bin = 20 + n + 8;
  const read = (i: number): number[] => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], at = bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out: number[] = [];
    for (let k = 0; k < a.count * 3; k++) out.push(dv.getFloat32(at + k * 4, true));
    return out;
  };
  const lumps: Lump[] = [], lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const node of json.nodes) for (const prim of json.meshes[node.mesh].primitives) {
    const p = read(prim.attributes.POSITION), f = json.materials[prim.material].pbrMetallicRoughness.baseColorFactor, color = nameOf(f), raw = nameOf(f.slice(0, 3).map(linear));
    const ids = new Map<string, number>(), up: number[] = [], root = (x: number): number => { while (up[x] !== x) x = up[x]; return x; };
    const v = (i: number): number => { const k = `${p[i]},${p[i + 1]},${p[i + 2]}`; if (!ids.has(k)) { ids.set(k, up.length); up.push(up.length); } return ids.get(k)!; };
    const tri: number[] = [];
    for (let i = 0; i < p.length; i += 9) { const a = root(v(i)), b = root(v(i + 3)); up[b] = a; up[root(v(i + 6))] = root(a); tri.push(v(i)); }
    const by = new Map<number, Lump>();
    tri.forEach((t, k) => {
      const r = root(t), i = k * 9, l = by.get(r) ?? { color: color === raw ? color : `${color}?${raw}`, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], area: 0, tris: [] };
      by.set(r, l);
      for (let j = 0; j < 9; j++) { const x = p[i + j], a = j % 3; l.tris.push(x); l.lo[a] = Math.min(l.lo[a], x); l.hi[a] = Math.max(l.hi[a], x); lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); }
      const a = [0, 1, 2].map((j) => p[i + 3 + j] - p[i + j]), b = [0, 1, 2].map((j) => p[i + 6 + j] - p[i + j]);
      l.area += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2;
    });
    lumps.push(...by.values());
  }
  const all = lumps.reduce((s, l) => s + l.area, 0);
  return { lo, hi, lumps: lumps.filter((l) => l.area >= 0.0005 * all) };
}

const mid = (l: { lo: V3; hi: V3 }): V3 => [0, 1, 2].map((a) => (l.lo[a] + l.hi[a]) / 2) as V3;
const near = (got: number, want: number, off = 0.05): boolean => Math.abs(got - want) <= off * want;
const m = (v: number): string => String(+v.toFixed(4));
function union(ls: { lo: V3; hi: V3 }[]): { lo: V3; hi: V3 } {
  return { lo: [0, 1, 2].map((a) => Math.min(...ls.map((l) => l.lo[a]))) as V3, hi: [0, 1, 2].map((a) => Math.max(...ls.map((l) => l.hi[a]))) as V3 };
}

/** What object.glb has wrong of the spec: size, count, colour, place. Each as a field and what was measured. */
export function measure(spec: Spec, s: Seen): string[] {
  const bad: string[] = [], longest = Math.max(...s.hi.map((v, a) => v - s.lo[a]));
  DIMS.forEach((d, a) => { const w = spec.size[d]; if (w !== undefined && !near(s.hi[a] - s.lo[a], w)) bad.push(`size.${d} ${m(s.hi[a] - s.lo[a])}, 명세는 ${w}`); });
  const of = new Map(spec.parts.map((p) => [p.role, s.lumps.filter((l) => l.color === p.color)]));
  spec.parts.forEach((p, i) => {
    const at = `parts[${i}]`, ls = of.get(p.role)!;
    if (!ls.length) { bad.push(`${at}.color ${p.color}이 없다`); return; }
    if (p.count > 1 && ls.length !== p.count) bad.push(`${at}.count ${ls.length}, 명세는 ${p.count}`);
    const each = p.count > 1 ? ls : [union(ls)], c = each.map(mid);
    for (const [k, want] of Object.entries(p.size ?? {})) for (const l of each) {
      const d = l.hi.map((v, a) => v - l.lo[a]), got = k === 'thick' ? Math.min(...d) : k === 'long' ? Math.max(...d) : d[DIMS.indexOf(k as 'width')];
      if (!near(got, want)) { bad.push(`${at}.size.${k} ${m(got)}, 명세는 ${want}`); break; }
    }
    p.place?.forEach((q, k) => {
      const say = (why: string): void => { bad.push(`${at}.place[${k}] ${q.word}: ${why}`); };
      if (q.word === 'row') {
        const a = AXES.indexOf(q.along!), v = c.map((x) => x[a]).sort((x, y) => x - y), gaps = v.slice(1).map((x, j) => x - v[j]), mean = gaps.reduce((x, y) => x + y, 0) / (gaps.length || 1);
        if (gaps.length && (mean <= 1e-6 || gaps.some((g) => Math.abs(g - mean) > 0.25 * mean))) say('간격이 고르지 않다');
        for (let b = 0; b < 3; b++) if (b !== a && Math.max(...c.map((x) => x[b])) - Math.min(...c.map((x) => x[b])) > 0.1 * longest) say(`${AXES[b]}로 벗어난다`);
        return;
      }
      if (q.word === 'ring') {
        const a = AXES.indexOf(q.about!), [u, v] = [0, 1, 2].filter((b) => b !== a), o = [u, v].map((b) => c.reduce((x, y) => x + y[b], 0) / c.length);
        const r = c.map((x) => Math.hypot(x[u] - o[0], x[v] - o[1])), mean = r.reduce((x, y) => x + y, 0) / r.length;
        if (c.length > 1 && (mean < 1e-6 || r.some((x) => Math.abs(x - mean) > 0.15 * mean))) say('가운데에서 거리가 고르지 않다');
        const t = c.map((x) => Math.atan2(x[v] - o[1], x[u] - o[0]) * 180 / Math.PI).sort((x, y) => x - y);
        if (c.length > 1 && t.some((x, j) => Math.abs((j + 1 < t.length ? t[j + 1] : t[0] + 360) - x - 360 / t.length) > 15)) say('각도가 고르지 않다');
        return;
      }
      const R = of.get(q.of!)!;
      if (!R.length) { say('기준이 없다'); return; }
      const r = union(R), left = c.filter((x) => x[0] < r.lo[0]).length, right = c.filter((x) => x[0] > r.hi[0]).length, o = mid(r), quad = (r.hi[0] - r.lo[0]) / 4, deep = (r.hi[2] - r.lo[2]) / 4;
      const ok = q.word === 'above' ? c.every((x) => x[1] > r.hi[1]) : q.word === 'below' ? c.every((x) => x[1] < r.lo[1])
        : q.word === 'left' ? left === c.length : q.word === 'right' ? right === c.length : q.word === 'back' ? c.every((x) => x[2] < r.lo[2]) : q.word === 'front' ? c.every((x) => x[2] > r.hi[2])
        : q.word === 'sides' ? left === right && left + right === c.length
        : q.word === 'inside' ? each.every((l) => l.lo.every((v, a) => v >= r.lo[a] - 1e-3 * longest) && l.hi.every((v, a) => v <= r.hi[a] + 1e-3 * longest))
        : c.every((x) => Math.abs(x[0] - o[0]) > quad && Math.abs(x[2] - o[2]) > deep) && new Set(c.map((x) => `${x[0] > o[0]}${x[2] > o[2]}`)).size === 4;
      if (!ok) say(`'${q.of}'에 대해 맞지 않다`);
    });
  });
  return bad;
}

/** The least distance from a corner of one lump to a face of another; crossing surfaces may read a little above 0, never below the truth. */
function apart(a: Lump, b: Lump, enough: number): number {
  let best = Infinity;
  const dot = (x: number[], y: number[]): number => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], less = (x: number[], y: number[]): number[] => [x[0] - y[0], x[1] - y[1], x[2] - y[2]];
  const segment = (p: number[], q: number[], x: number[]): number => { const d = less(q, p), t = Math.min(1, Math.max(0, dot(less(x, p), d) / (dot(d, d) || 1))); return Math.hypot(...less(x, p.map((v, k) => v + d[k] * t))); };
  for (const [s, t] of [[a, b], [b, a]]) {
    const pts = new Map<string, number[]>();
    for (let i = 0; i < s.tris.length; i += 3) { const p = s.tris.slice(i, i + 3); pts.set(p.join(), p); }
    for (const p of pts.values()) for (let i = 0; i < t.tris.length; i += 9) {
      const A = t.tris.slice(i, i + 3), B = t.tris.slice(i + 3, i + 6), C = t.tris.slice(i + 6, i + 9), u = less(B, A), v = less(C, A), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], w = less(p, A), nn = dot(n, n);
      const g = dot([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], n) / nn, k = dot([w[1] * v[2] - w[2] * v[1], w[2] * v[0] - w[0] * v[2], w[0] * v[1] - w[1] * v[0]], n) / nn;
      const d = g >= 0 && k >= 0 && g + k <= 1 ? Math.abs(dot(w, n)) / Math.sqrt(nn) : Math.min(segment(A, B, p), segment(B, C, p), segment(A, C, p));
      if (d < best) { best = d; if (best <= enough) return best; }
    }
  }
  return best;
}
/** How many separate things the lumps make, where a gap of up to 2% of the longest side is none. */
export function loose(s: Seen): number {
  const most = 0.02 * Math.max(...s.hi.map((v, a) => v - s.lo[a])), up = s.lumps.map((_, i) => i), root = (x: number): number => { while (up[x] !== x) x = up[x]; return x; };
  for (let i = 0; i < up.length; i++) for (let j = i + 1; j < up.length; j++) {
    const a = s.lumps[i], b = s.lumps[j];
    if (root(i) === root(j) || [0, 1, 2].some((k) => a.lo[k] > b.hi[k] + most || b.lo[k] > a.hi[k] + most)) continue;
    if (apart(a, b, most) <= most) up[root(j)] = root(i);
  }
  return new Set(up.map((_, i) => root(i))).size;
}

type Quat = [number, number, number, number];
interface Pose { c: V3; q: Quat }
function pose(w: World, id: number): Pose {
  const p = w.get(id, 'pos')!, b = w.get(id, 'box')!, q = w.get(id, 'quat'), r = w.get(id, 'rot');
  const c = [(p.x as number) + (b.w as number) / 2, (p.y as number) + (b.h as number) / 2, ((p.z as number) ?? 0) + (b.d as number) / 2].map((v) => v / ONE) as V3;
  if (q) return { c, q: [q.x, q.y, q.z, q.w].map((v) => (v as number) / ONE) as Quat };
  const t = r ? (r.angle as number) / ONE * Math.PI / 360 : 0, out: Quat = [0, 0, 0, Math.cos(t)];
  if (r) out[AXES.indexOf(r.axis as 'x')] = Math.sin(t);
  return { c, q: out };
}
/** How far `b` is turned from `a`: the axis (unit) and degrees, 0 to 180. */
function between(a: Pose, b: Pose): { axis: V3; deg: number } {
  const [x, y, z, w] = a.q.map((v, i) => (i < 3 ? -v : v)), [X, Y, Z, W] = b.q;
  const q = [W * x + X * w + Y * z - Z * y, W * y - X * z + Y * w + Z * x, W * z + X * y - Y * x + Z * w, W * w - X * x - Y * y - Z * z], l = Math.hypot(q[0], q[1], q[2]);
  return { axis: (l ? q.slice(0, 3).map((v) => v / l) : [0, 0, 0]) as V3, deg: 2 * Math.atan2(l, Math.abs(q[3])) * 180 / Math.PI };
}

export interface Verdict { wrong: number; lines: string[]; hash?: string }
/** Measures the folder: items 1 to 5 of the contract (6, the same hash on three systems, needs three systems). */
export async function verify(spec: Spec, dir: string): Promise<Verdict> {
  const lines: string[] = [];
  let wrong = 0, hash: string | undefined;
  const fail = (s: string): void => { wrong++; lines.push(`F ${s}`); };
  const bytes = (n: string): Uint8Array => new Uint8Array(readFileSync(join(dir, n)));
  const whole = look(bytes('object.glb')), longest = Math.max(...whole.hi.map((v, a) => v - whole.lo[a]));
  const off = measure(spec, whole);
  off.forEach((b) => fail(`object.glb ${b}`));
  if (!off.length) lines.push('measure object.glb: size, count, colour and place as the spec says');
  const parts = loose(whole);
  if (parts > 1) fail(`object.glb ${parts}덩어리로 떨어져 있다`);
  const glbs = readdirSync(dir).filter((f) => f.endsWith('.glb')).sort();
  let skipped = false;
  for (const f of glbs) {
    const c = await checkMesh(bytes(f), f, async () => { throw new Error('no other files'); });
    for (const w of [...c.errors, ...c.warnings]) { if (w.code === 'K379') skipped = true; else if (w.code !== 'K375') fail(`${w.code} ${f} ${w.msg}`); }
  }
  lines.push(`check ${glbs.length} glb${skipped ? ' (glTF-Validator not installed: the shapes only)' : ' with the glTF-Validator'}`);

  const file = join(dir, 'scene.kiln'), text = readFileSync(file, 'utf8'), checked = await command('check', { file });
  if (checked.code !== 0 || /^[EW] /m.test(checked.text)) fail(`check scene.kiln: ${checked.text.trim().split('\n').filter((l) => /^[EW] /.test(l)).slice(0, 3).join(' / ')}`);
  // The scene as it begins: its models put together are the object.
  const first = run(text, { ticks: 0, file }).world, objects = first.names.map((n, i) => [n, i] as const).filter(([n]) => n?.startsWith('object')) as [string, number][];
  const lumps: Lump[] = [], models = new Map<string, Seen>();
  for (const [name, id] of objects) {
    const mesh = first.get(id, 'sprite')?.mesh as string | undefined;
    if (!mesh) continue;
    if (!existsSync(join(dir, mesh))) { fail(`${name} ${mesh} 파일이 없다`); continue; }
    const s = look(bytes(mesh)), b = first.get(id, 'box')!, p = first.get(id, 'pos')!, size = [b.w, b.h, b.d].map((v) => (v as number) / ONE), corner = [p.x, p.y, p.z].map((v) => ((v as number) ?? 0) / ONE), turn = pose(first, id).q;
    models.set(name, s);
    size.forEach((v, a) => { if (!near(v, s.hi[a] - s.lo[a])) fail(`${name} 상자 ${AXES[a]} ${m(v)}, GLB는 ${m(s.hi[a] - s.lo[a])}`); });
    if (Math.hypot(turn[0], turn[1], turn[2]) > 1e-3) fail(`${name} 처음부터 돌아가 있다`);
    for (const l of s.lumps) lumps.push({ ...l, lo: [corner[0] + l.lo[0] - s.lo[0], -(corner[1] + size[1]) + l.lo[1] - s.lo[1], corner[2] + l.lo[2] - s.lo[2]], hi: [corner[0] + l.hi[0] - s.lo[0], -(corner[1] + size[1]) + l.hi[1] - s.lo[1], corner[2] + l.hi[2] - s.lo[2]] });
  }
  if (lumps.length) {
    const u = union(lumps), tally = (ls: Lump[]): string => [...new Set(ls.map((l) => l.color))].sort().map((c) => `${c}:${ls.filter((l) => l.color === c).length}`).join(' ');
    u.hi.forEach((v, a) => { if (!near(v - u.lo[a], whole.hi[a] - whole.lo[a])) fail(`장면의 물건 ${AXES[a]} ${m(v - u.lo[a])}, object.glb는 ${m(whole.hi[a] - whole.lo[a])}`); });
    if (tally(lumps) !== tally(whole.lumps)) fail(`장면의 조각 ${tally(lumps)}, object.glb는 ${tally(whole.lumps)}`);
    // The pieces are where they are in object.glb too.
    const place = (ls: Lump[], o: { lo: V3; hi: V3 }): string[] => ls.map((l) => `${l.color} ${mid(l).map((v, a) => Math.round((v - mid(o)[a]) / longest * 100)).map((v) => v || 0).join()}`).sort();
    const a = place(lumps, u), b = place(whole.lumps, whole), miss = a.filter((x) => !b.some((y) => y.split(' ')[0] === x.split(' ')[0] && x.split(' ')[1].split(',').every((v, k) => Math.abs(+v - +y.split(' ')[1].split(',')[k]) <= 1)));
    if (miss.length) fail(`장면에서 자리가 다른 조각 ${miss.length}개`);
  } else fail('장면에 GLB를 그리는 object가 없다');

  const px = (w: World, name: string): V3 => pose(w, w.ids.get(name)!).c, held = '0 right down\n', walk = (t: string, ticks: number): number => px(run(t, { input: held, ticks, file }).world, 'player')[0];
  if (px(first, 'player')[0] >= -0 || px(first, 'player')[0] >= pose(first, objects[0][1]).c[0]) fail('player가 물건 왼쪽에서 시작하지 않는다');
  if (px(first, 'goal')[0] <= pose(first, first.ids.get('object_block') ?? objects[0][1]).c[0]) fail('goal이 물건 오른쪽에 있지 않다');
  const open = text.replace(/^(entity object\S*\n(?:[ \t]+.*\n)*)/gm, (b) => b.replace(/^\s+solid.*\n/gm, ''));
  const met = walk(text, 240), free = walk(open, 240);
  if (!(free - met > 0.2)) fail(`right만 눌러도 물건에 막히지 않는다 (${m(met)}, 물건이 없으면 ${m(free)})`);
  const by = Math.max(...[...text.matchAll(/^expect .* by (\d+)$/gm)].map((x) => +x[1]), 0);
  if (!/^expect reach player goal by \d+$/m.test(text) || by > 1800) fail('expect reach player goal by N (N <= 1800)이 없다');
  if (run(text, { input: '', file }).expects.some((e) => e.ok && /^reach player goal/.test(e.text))) fail('아무 키도 누르지 않아도 닿는다');
  const answer = join(dir, '.answer.input'), t0 = performance.now(), solved = await command('solve', { file, out: answer, budget: 50 });
  if (solved.code !== 0 || !existsSync(answer)) { fail(`solve: ${solved.text.trim().split('\n').at(-1)}`); return { wrong, lines }; }
  const input = readFileSync(answer, 'utf8');
  rmSync(answer);
  const movers = objects.filter(([n]) => n.startsWith('object_moving')), from = new Map<string, Pose>(), last = new Map<string, Pose>(), most = new Map<string, { turn: number; go: number; sum: number; off: number; side: number }>();
  let reached = 0;
  const played = run(text, { input, file, each: (w) => {
    for (const [n] of movers) {
      const id = w.ids.get(n);
      if (id === undefined) continue;
      const now = pose(w, id);
      if (!from.has(n)) { from.set(n, now); last.set(n, now); most.set(n, { turn: 0, go: 0, sum: 0, off: 0, side: 0 }); continue; }
      const t = between(from.get(n)!, now), s = between(last.get(n)!, now), o = most.get(n)!, part = partOf(n);
      const ax = part ? AXES.indexOf(part.move!.axis) : 0, d = now.c.map((v, k) => v - from.get(n)!.c[k]);
      o.turn = Math.max(o.turn, t.deg); o.go = Math.max(o.go, Math.abs(d[ax])); o.sum += s.deg; o.side = Math.max(o.side, Math.hypot(...d.filter((_, k) => k !== ax)));
      if (t.deg > 1) o.off = Math.max(o.off, 1 - Math.abs(t.axis[ax]));
      last.set(n, now);
    }
    if (!reached && w.tick) { const a = w.get(w.ids.get('player')!, 'pos')!, g = w.get(w.ids.get('goal')!, 'pos')!, gb = w.get(w.ids.get('goal')!, 'box')!; if ((a.x as number) + ONE / 2 > (g.x as number) && (a.x as number) < (g.x as number) + (gb.w as number) && Math.abs((a.z as number) - (g.z as number)) < ONE) { reached = w.tick; for (const [k, v] of most) atGoal.set(k, { ...v }); } }
  } });
  hash = played.hash;
  if (!played.ok) fail('solve의 답으로 목표에 닿지 않는다');
  for (const p of spec.parts) {
    if (!p.move) continue;
    const mine = movers.filter(([n]) => partOf(n) === p), a = p.move.amount ?? 0, i = spec.parts.indexOf(p);
    if (p.move.together || p.count === 1 ? mine.length < 1 : mine.length !== p.count) fail(`parts[${i}].move 움직이는 엔티티 ${mine.length}개, 명세는 ${p.count}`);
    const colors = [p.color, ...spec.parts.filter((q) => q.with === p.role && !q.move).map((q) => q.color)];
    for (const [n] of mine) {
      const o = most.get(n)!, g = atGoal.get(n) ?? o, lack = colors.filter((c) => !models.get(n)?.lumps.some((l) => l.color === c));
      if (lack.length) fail(`${n} ${lack.join(', ')} 색이 없다`);
      for (const [when, x] of [['끝까지', o], ['닿을 때까지', g]] as const) {
        if (p.move.kind === 'turn' && (!near(x.turn, a) && a <= 180 || !near(x.sum, a) || x.off > 0.01)) fail(`${n} ${when} ${m(x.turn)}도 돌았다, 명세는 ${p.move.axis}로 ${a}`);
        if (p.move.kind === 'slide' && (!near(x.go, a) || x.turn > 0.5 || x.side > 0.01 * longest)) fail(`${n} ${when} ${m(x.go)} m 갔다, 명세는 ${p.move.axis}로 ${a}`);
        if (p.move.kind === 'spin' && (x.sum <= 380 || x.off > 0.01)) fail(`${n} ${when} ${m(x.sum)}도 돌았다, 명세는 한 바퀴 넘게`);
      }
    }
  }
  lines.push(`play solve=${((performance.now() - t0) / 1000).toFixed(1)}s goal=tick ${reached} movers=${movers.length} hash=${hash}`);
  return { wrong, lines, hash };

  /** Whose colour a moving model has. */
  function partOf(n: string): Spec['parts'][number] | undefined { return spec.parts.find((p) => p.move && models.get(n)?.lumps.some((l) => l.color === p.color)); }
}
const atGoal = new Map<string, { turn: number; go: number; sum: number; off: number; side: number }>();
