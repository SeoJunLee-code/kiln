// Joints and contacts in one scene (3D, box3d): what #532 changed. node lab/review-532/both.ts --root DIR [--runs 12] [--seed a] [--hz 60] [--only wake] [--rewind] [--out F]
//   wake    a chain with a heavy end hangs asleep on a hook; a ball strikes it (a link's inertia is raised before the step finds out whom it wakes)
//   dolls   dolls (ball and hinge joints, limits on some) fall on a heap of crates; tower  a wrecking ball on a chain swings into a stack
//   push    a hero shoves dolls and hinged doors through crates; carts  carts on hinged wheels run down a ramp into crates
// A line a cell: the hash of all its runs, runs that flew (faster than 200, or no number), the widest a pin came open in mm (middle / 95% of the runs), runs all asleep at the end.
// --rewind: also save at a tick, five on, restore, and play to the end: how many runs end in another state than the straight one.
import { writeFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const R = pathToFileURL(resolve(arg('--root', '.')) + '/').href, runs = Number(arg('--runs', '12')), seed = arg('--seed', 'a'), hz = Number(arg('--hz', '60')), only = arg('--only', ''), ONE = 65536;
const { parseScene } = await import(R + 'src/scene.ts'), { parseInput, step, hash } = await import(R + 'src/sim.ts'), { freeLink, loadBackend } = await import(R + 'src/physics.ts'), net = await import(R + 'src/net.ts'); await loadBackend('box3d');
const rng = (s: string) => { let a = 2166136261; for (const c of s) a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; return (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const REST = 12;
type V = [number, number, number]; type Pin = [string, V, string | null, V]; const f = (x: number): string => x.toFixed(4);
const HEAD = (g: number): string => `world hz=${hz} gravity=0,${g} physics=box3d\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity floor\n  pos -30 0 -30\n  box 60 1 60\n  solid\n`;
const ent = (n: string, c: V, h: V, rest: string): string => `entity ${n}\n  pos ${c.map((x, i) => f(x - h[i]!)).join(' ')}\n  box ${h.map((x) => f(2 * x)).join(' ')}\n${rest}`;
/** `n` held to `to` at `off` from its own centre; `at`: where that is from the other's centre (or the world). */
const crate = (n: string, c: V, h: number, d = 1): string => ent(n, c, [h, h, h], `  rigid density=${f(d)}\n`);
function doll(n: string, c: V, k: number, vx: number, pins: Pin[], extra = ''): string {
  const P: Record<string, [V, V]> = { chest: [[0, 0, 0], [0.25, 0.35, 0.15]], head: [[0, -0.55, 0], [0.15, 0.18, 0.15]], la: [[-0.55, -0.2, 0], [0.28, 0.08, 0.08]], ra: [[0.55, -0.2, 0], [0.28, 0.08, 0.08]], ll: [[-0.14, 0.7, 0], [0.09, 0.33, 0.09]], rl: [[0.14, 0.7, 0], [0.09, 0.33, 0.09]], lf: [[-0.14, 1.32, 0], [0.08, 0.28, 0.08]], rf: [[0.14, 1.32, 0], [0.08, 0.28, 0.08]] };
  const J: Record<string, [string, V, string]> = { head: ['chest', [0, 0.18, 0], 'ball'], la: ['chest', [0.28, 0, 0], 'ball'], ra: ['chest', [-0.28, 0, 0], 'ball'], ll: ['chest', [0, -0.34, 0], 'ball'], rl: ['chest', [0, -0.34, 0], 'ball'], lf: ['ll', [0, -0.29, 0], 'hinge'], rf: ['rl', [0, -0.29, 0], 'hinge'] };
  let t = '';
  for (const [p, [o, h]] of Object.entries(P)) {
    const j = J[p], at = o.map((x, i) => c[i]! + k * x) as V;
    t += ent(`${n}${p}`, at, h.map((x) => k * x) as V, `  vel ${f(vx)} 0 0\n  rigid density=1${extra}\n${j ? `  joint ${j[2]} ${n}${j[0]} ${j[1].map((x) => f(k * x)).join(' ')}${j[2] === 'hinge' ? ' axis=x min=-5 max=120' : ''}\n` : ''}`);
    if (j) pins.push([`${n}${p}`, j[1].map((x) => k * x) as V, `${n}${j[0]}`, o.map((x, i) => k * (x + j[1][i]! - P[j[0]]![0][i]!)) as V]);
  }
  return t;
}
/** A chain hanging from (x, y, z), its links h half long, a weight W times a link's mass at the end, leaning by `a` radians. */
function chain(n: string, at: V, N: number, h: number, W: number, a: number, kind: string, pins: Pin[], extra = ''): string {
  let t = ''; const s = Math.sin(a), c = Math.cos(a), E = h * 1.2, m = 8 * h * (0.3 * h) ** 2, qz = `  quat 0 0 ${f(-Math.sin(a / 2))} ${f(Math.cos(a / 2))}\n`;
  for (let i = 0; i <= N; i++) {
    const end = i === N, L = end ? E : h, d = 2 * h * i + L, C: V = [at[0] + s * d, at[1] + c * d, at[2]];
    t += ent(`${n}${i}`, C, end ? [E, E, E] : [0.3 * h, h, 0.3 * h], `${qz}  rigid density=${f(end ? (4 * W * m) / (8 * E ** 3) : 4)}${extra}\n  joint ${kind} ${i ? `${n}${i - 1}` : 'world'} ${f(-s * L)} ${f(-c * L)} 0${kind === 'hinge' ? ' axis=z' : ''}\n`);
    pins.push([`${n}${i}`, [0, -L, 0], i ? `${n}${i - 1}` : null, i ? [0, h, 0] : at]);
  }
  return t;
}
const CELLS: Record<string, (r: () => number, pins: Pin[]) => { text: string; ticks: number; input?: string }> = {
  wake: (r, pins) => { const N = 6 + Math.floor(12 * r()), h = 0.1 + 0.15 * r(), len = 2 * h * (N + 1), y = -len - 1.5 - r(), u = r(); return { text: HEAD(20 + 20 * r()) + chain('c', [0, y, 0], N, h, 20 + 180 * r(), 0, r() < 0.5 ? 'ball' : 'hinge', pins, ' damp=0.95 spin=0.95') + ent('shot', [-25, -0.3, 0.05 * u], [0.3, 0.3, 0.3], `  vel\n  rigid ball density=${f(1 + 8 * r())}\n`), ticks: (REST + 2) * hz }; },
  dolls: (r, pins) => { let t = HEAD(20 + 10 * r()); for (let i = 0; i < 20; i++) t += crate(`k${i}`, [3 * r() - 1.5, -0.5 - 3 * r(), 3 * r() - 1.5], 0.2 + 0.25 * r(), 0.5 + 3 * r()); for (let i = 0; i < 4; i++) t += doll(`d${i}`, [2.4 * r() - 1.2, -6 - 2.5 * i, 2 * r() - 1], 0.8 + 0.5 * r(), 8 * r() - 4, pins, r() < 0.5 ? ' spin=0.5' : ''); return { text: t, ticks: 8 * hz }; },
  tower: (r, pins) => { const N = 6 + Math.floor(10 * r()), h = 0.12 + 0.12 * r(), len = 2 * h * (N + 1), y = -len - 0.8; let t = HEAD(20 + 15 * r()) + chain('c', [0, y, 0], N, h, 30 + 120 * r(), 0.9 + 0.5 * r(), 'ball', pins); for (let i = 0; i < 24; i++) t += crate(`k${i}`, [-0.9 - 0.5 * (i % 2), -0.25 - 0.5 * Math.floor(i / 4), i % 4 < 2 ? -0.25 : 0.25], 0.25, 1 + r()); return { text: t, ticks: 6 * hz }; },
  push: (r, pins) => { let t = HEAD(30); for (let i = 0; i < 2; i++) t += doll(`d${i}`, [3 + 3 * i, -2.2, 0.4 * r()], 1, 0, pins, ' spin=0.3'); for (let i = 0; i < 8; i++) t += crate(`k${i}`, [2 + 1.1 * i, -0.4, r() - 0.5], 0.3 + 0.1 * r(), 0.5 + 2 * r()); t += ent('post', [8, -1.2, 1.6], [0.1, 1.2, 0.1], '  solid\n') + ent('door', [8, -1.2, 0.6], [0.08, 1.1, 0.85], '  rigid density=1\n  joint hinge post 0 0 1 axis=y\n'); pins.push(['door', [0, 0, 1], 'post', [0, 0, 0]]); t += `entity hero\n  pos -1.4 -1 -0.4\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl ${f(3 + 5 * r())} 8 xz\n`; return { text: t, ticks: 6 * hz, input: `${hz / 2} right down\n${4 * hz} right up\n${4 * hz + 5} left down\n` }; },
  // one doll thrown on a bare floor and left for 25 s: how many never sleep. loose: as written; spun: spin=0.5
  loose: (r, pins) => ({ text: HEAD(20 + 10 * r()) + doll('d', [0, -3 - 3 * r(), 0], 0.8 + 0.5 * r(), 12 * r() - 6, pins), ticks: 25 * hz }),
  spun: (r, pins) => ({ text: HEAD(20 + 10 * r()) + doll('d', [0, -3 - 3 * r(), 0], 0.8 + 0.5 * r(), 12 * r() - 6, pins, ' spin=0.5'), ticks: 25 * hz }),
  carts: (r, pins) => { let t = HEAD(25); for (let c = 0; c < 3; c++) { const x = -6 + 0, z = 3 * c - 3, y = -0.95; t += ent(`b${c}`, [x, y, z], [1, 0.25, 0.5], `  vel ${f(6 + 8 * r())} 0 0\n  rigid density=${f(1 + 3 * r())}\n`); for (const [i, sx, sz] of [[0, -0.7, -0.65], [1, 0.7, -0.65], [2, -0.7, 0.65], [3, 0.7, 0.65]] as const) { t += ent(`b${c}w${i}`, [x + sx, y + 0.45, z + sz], [0.45, 0.45, 0.45], `  vel 6 0 0\n  rigid ball density=1\n  joint hinge b${c} 0 0 0 axis=z\n`); pins.push([`b${c}w${i}`, [0, 0, 0], `b${c}`, [sx, 0.45, sz]]); } for (let i = 0; i < 6; i++) t += crate(`k${c}${i}`, [3 + 0.7 * (i % 2), -0.35 - 0.7 * Math.floor(i / 2), z], 0.34, 1 + r()); } return { text: t, ticks: 6 * hz }; },
};
const near = (x: number[], p: number): number => x.slice().sort((a, b) => a - b)[Math.min(x.length - 1, Math.floor(p * x.length))]!, all: Record<string, unknown> = {};
for (const [name, make] of Object.entries(CELLS)) {
  if (only && !only.split(',').includes(name)) continue;
  const hs: string[] = [], opens: number[] = [], lates: number[] = []; const struck: number[] = []; let flew = 0, slept = 0, asleep = 0, off = 0, firstOff = '';
  for (let k = 1; k <= runs; k++) {
    const pins: Pin[] = [], { text, ticks, input } = make(rng(`${name}|${seed}|${k}`), pins), keys = input ? parseInput(input) : undefined, sum: string[] = [];
    // (what get gives is the world's own)
    const strike = (w: any): void => { if (name !== 'wake' || w.tick !== REST * hz) return; const id = w.ids.get('shot'), p = w.get(id, 'pos'), v = w.get(id, 'vel'), c = w.get(w.ids.get('c3'), 'pos'); p.x = Math.round(-1.5 * ONE); p.y = c.y; v.x = Math.round((8 + (k % 5) * 4) * ONE); v.y = Math.round(-1 * ONE); };
    const place = (w: any, n: string, o: V): V => { const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'), q = w.get(id, 'quat') ?? { x: 0, y: 0, z: 0, w: ONE }, l = Math.hypot(q.x, q.y, q.z, q.w) || 1, [x, y, z, s] = [q.x / l, q.y / l, q.z / l, q.w / l] as [number, number, number, number], t: V = [2 * (y * o[2] - z * o[1]), 2 * (z * o[0] - x * o[2]), 2 * (x * o[1] - y * o[0])]; return [(p.x + b.w / 2) / ONE + o[0] + s * t[0] + y * t[2] - z * t[1], (p.y + b.h / 2) / ONE + o[1] + s * t[1] + z * t[0] - x * t[2], (p.z + b.d / 2) / ONE + o[2] + s * t[2] + x * t[1] - y * t[0]]; };
    const w = parseScene(text).world; let open = 0, late = 0, bad = false; 
    for (let i = 1; i <= ticks; i++) {
      if (name === 'wake' && i === REST * hz && !w.query('rigid').some((id: number) => { const v = w.get(id, 'vel'); return v && (v.x || v.y || v.z); })) slept++, struck.push(k);
      strike(w); step(w, keys); if (i % 5 === 0 || i === ticks) sum.push(hash(w));
      for (const id of w.query('rigid')) { const v = w.get(id, 'vel'); if (v && Math.hypot(v.x, v.y, v.z) / ONE > 200) bad = true; }
      if (i > ticks / 20) for (const [a, o, b, at] of pins) { const p = place(w, a, o), q = b ? place(w, b, at) : at, d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (!Number.isFinite(d)) bad = true; else { open = Math.max(open, d); if (i > ticks - hz) late = Math.max(late, d); } }
    }
    if (!w.query('rigid').some((id: number) => { const v = w.get(id, 'vel'); return v && (v.x || v.y || v.z); })) asleep++;
    freeLink(w); if (bad) flew++; opens.push(1000 * open); lates.push(1000 * late); hs.push(sum.join(''));
    if (process.argv.includes('--rewind')) { const T = name === 'wake' ? REST * hz + (k % 4) - 1 : Math.floor(ticks * (0.1 + 0.07 * (k % 12))), v = parseScene(text).world, go = (): void => { strike(v); step(v, keys); }; while (v.tick < T) go(); const s = net.save(v); for (let i = 0; i < 5; i++) go(); net.restore(v, s); while (v.tick < ticks) go(); if (hash(v) !== sum.at(-1)) { off++; firstOff ||= `run ${k} from tick ${T}`; } freeLink(v); }
  }
  let h = 0xcbf29ce484222325n; for (const c of hs.join('')) h = ((h ^ BigInt(c.charCodeAt(0))) * 0x100000001b3n) & 0xffffffffffffffffn;
  all[name] = { h: h.toString(16), hs: hs.map((x) => x.slice(-16)), opens, lates, flew };
  console.log(`${name.padEnd(6)} ${h.toString(16).padStart(16, '0')} flew ${flew}/${runs}, open ${near(opens, 0.5).toFixed(1)} / ${near(opens, 0.95).toFixed(1)} mm, last second ${near(lates, 0.5).toFixed(1)} / ${near(lates, 0.95).toFixed(1)}, asleep ${asleep}${name === 'wake' ? ` (before the blow ${slept}; those opened ${near([0, ...struck.map((k) => opens[k - 1]!)], 0.5).toFixed(1)} / ${near([0, ...struck.map((k) => opens[k - 1]!)], 0.95).toFixed(1)})` : ''}${process.argv.includes('--rewind') ? `, rewound differs ${off} ${firstOff}` : ''}`);
}
if (arg('--out', '')) writeFileSync(arg('--out', ''), JSON.stringify(all)); process.exit(0);
