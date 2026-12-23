// A scene and its mirror image (x -> -x), run side by side: does what is thrown left go as what is thrown right?
//   node lab/mirror/mirror.ts --on box2d|box3d [--root DIR] [--part one|pair|heap|pegs|pyramid] [--n 300] [--seed 5] [--sub 0] [--floor solid|tiles]
//     [--shape box,ball,capsule] [--bounce 0,0.3,0.5,0.9] [--friction 0.5] [--tilt 0|1] [--ticks 480]
// one: a body thrown along a floor. pair: two at once in one world, from either side of the middle, outwards. heap: 12 bodies thrown into a pit.
// pegs: a ball let go over turned solids (pinball). pyramid: a symmetric pile, compared with itself.
// "way": how far each went, away from where it was thrown. "same": runs in which every body is at the mirrored place on every tick, to 1/65536.
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1]! : d; };
const root = pathToFileURL(resolve(arg('root', '.')) + '/').href, on = arg('on', 'box2d'), deep = on === 'box3d', part = arg('part', 'one'), N = +arg('n', '300'), sub = +arg('sub', '0'), ticks = +arg('ticks', '480'), tiles = arg('floor', 'solid') === 'tiles', tilts = arg('tilt', '0,1').split(',').map(Number);
const { parseScene } = await import(root + 'src/scene.ts'), { step } = await import(root + 'src/sim.ts'), { freeLink, loadBackend } = await import(root + 'src/physics.ts'); await loadBackend(on);
await import(root + 'src/round.ts');
let s0 = 0; const r = (): number => { s0 = (s0 + 0x6d2b79f5) >>> 0; let t = s0; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** On a grid of 1/256, so that both images are exact in fixed-point. */
const g = (v: number): number => Math.round(v * 256) / 256, f = (v: number): string => v.toFixed(8).replace(/\.?0+$/, '') || '0';
type B = { x: number; y: number; z: number; w: number; h: number; d: number; vx: number; vy: number; vz: number; q: number[]; say: string; still?: boolean; bounce?: number; deg?: number };
const unit = (q: number[]): number[] => { const n = Math.hypot(...q); return q.map((v) => Math.round(v / n * 65536) / 65536); };
/** `x`, `y`, `z` are the middle. */
function text(bodies: B[], m: number, ground: string): string {
  return `world hz=60 gravity=0,20 physics=${on}${sub ? ` substeps=${sub}` : ''}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}${ground}` + bodies.map((b, i) => `entity b${i}\n  pos ${f(m * b.x - b.w / 2)} ${f(b.y - b.h / 2)}${deep ? ` ${f(b.z - b.d / 2)}` : ''}\n  box ${f(b.w)} ${f(b.h)}${deep ? ` ${f(b.d)}` : ''}\n${b.deg !== undefined ? `  rot ${f(m * b.deg)}${deep ? ' axis=z' : ''}\n` : b.q[3] === 1 ? '' : `  quat ${f(b.q[0])} ${f(m * b.q[1])} ${f(m * b.q[2])} ${f(b.q[3])}\n`}  ${b.say}\n${b.still ? '' : `  vel ${f(m * b.vx)} ${f(b.vy)}${deep ? ` ${f(b.vz)}` : ''}\n`}`).join('');
}
const tilesOf = (x: number, y: number, w: number, h: number): string => `entity g\n  pos ${x} ${y}${deep ? ' -20' : ''}\n  tiles solid=#${deep ? ' plane=xz depth=1' : ''} size=1\n    ${Array.from({ length: deep ? 40 : h }, () => '#'.repeat(w)).join('\n    ')}\n`;
const solidOf = (n: string, x: number, y: number, w: number, h: number): string => `entity ${n}\n  pos ${x} ${y}${deep ? ' -20' : ''}\n  box ${w} ${h}${deep ? ' 40' : ''}\n  solid\n`;
const ground = tiles ? tilesOf(-60, 0, 120, 2) : solidOf('g', -60, 0, 120, 2);
type Run = { x: Int32Array; w: number };
function play(src: string, n: number): Int32Array {
  const w = parseScene(src).world, ids = Array.from({ length: n }, (_, i) => w.ids.get(`b${i}`)), out = new Int32Array(ticks * n * 3);
  for (let t = 0, k = 0; t < ticks; t++) { step(w); for (const id of ids) { const p = w.get(id, 'pos'), b = w.get(id, 'box'); out[k++] = 2 * p.x + b.w; out[k++] = p.y; out[k++] = deep ? p.z : 0; } }
  freeLink(w); return out;
}
const body = (shape: string, bounce: number, friction: number, tilt: number): B => {
  const d = g(0.4 + 0.5 * r()), w = shape === 'capsule' ? g(d / 2) : d, h = d, a = tilt ? (r() - 0.5) * 1.5 : 0, b = tilt && deep ? (r() - 0.5) * 1.5 : 0, c = tilt && deep ? (r() - 0.5) * 1.5 : 0, lie = shape === 'capsule' ? Math.PI / 2 : 0;
  return { x: 0, y: -h / 2 - g(0.5 + 2 * r()), z: 0, w, h, d: w, vx: g(1 + 4 * r()), vy: 0, vz: tilt && deep ? g(2 * r() - 1) : 0, q: a || b || c || lie ? unit([b / 2, c / 2, Math.sin((a + lie) / 2), Math.cos((a + lie) / 2)]) : [0, 0, 0, 1], say: `rigid ${shape} bounce=${bounce} friction=${friction}`, bounce };
};
function tally(name: string, make: () => { bodies: B[]; ground: string; pairs?: boolean }): void {
  s0 = +arg('seed', '5'); let R = 0, L = 0, D = 0, D2 = 0, same = 0, near = 0, when = 0, m = 0;
  for (let k = 0; k < N; k++) { const { bodies, ground: under, pairs } = make(), n = bodies.length, a = play(text(bodies, 1, under), n), move = bodies.filter((b) => !b.still).length;
    // `pairs`: body 2i and 2i+1 are each other's image, so one run is compared with itself.
    const b = pairs ? a : play(text(bodies, -1, under), n), of = (i: number): number => (pairs ? i ^ 1 : i); let first = ticks, close = true;
    for (let t = 0, o = 0; t < ticks; t++, o += n * 3) for (let i = 0; i < n; i++) { const p = o + i * 3, q = o + of(i) * 3, dx = Math.abs(a[p]! + b[q]!), dy = Math.abs(a[p + 1]! - b[q + 1]!), dz = Math.abs(a[p + 2]! - b[q + 2]!); if (first === ticks && (dx > 2 || dy > 1 || dz > 1)) first = t; if (dx > 13107 || dy > 6554 || dz > 6554) close = false; }
    if (first === ticks) same++; else when += first; if (close) near++;
    let ra = 0, lb = 0; const e = (ticks - 1) * n * 3; for (let i = 0; i < n; i++) if (!bodies[i]!.still) { const from = bodies[i]!.x; if (pairs) { if (i & 1) lb += -a[e + i * 3]! / 131072 + from; else ra += a[e + i * 3]! / 131072 - from; } else { ra += a[e + i * 3]! / 131072 - from; lb += -b[e + i * 3]! / 131072 - from; } }
    const c = pairs ? move / 2 : move; ra /= c; lb /= c; R += ra; L += lb; D += ra - lb; D2 += (ra - lb) ** 2; m++; }
  const mean = D / m, se = Math.sqrt((D2 / m - mean * mean) / m);
  console.log(`${on} ${part} ${name}: way right ${(R / m).toFixed(3)} left ${(L / m).toFixed(3)}, apart ${mean.toFixed(3)} +- ${se.toFixed(3)}; same ${same}/${m}, within 0.1 ${near}/${m}${same < m ? `, first apart at tick ${(when / (m - same)).toFixed(0)}` : ''}`);
}
const shapes = arg('shape', 'box,ball,capsule').split(','), bounces = arg('bounce', '0,0.3,0.5,0.9').split(',').map(Number), frictions = arg('friction', '0.5').split(',').map(Number);
if (part === 'one' || part === 'pair') { for (const shape of shapes) for (const tilt of tilts) for (const bounce of bounces) for (const friction of frictions) tally(`${shape} bounce=${bounce} friction=${friction} ${tilt ? 'tilted' : 'flat'} ${tiles ? 'tiles' : 'solid'}`, () => {
  const b = body(shape, bounce, friction, tilt); if (part === 'one') return { bodies: [b], ground };
  b.x = 1; return { bodies: [b, { ...b, x: -1, vx: -b.vx, q: [b.q[0]!, -b.q[1]!, -b.q[2]!, b.q[3]!] }], ground, pairs: true }; }); }
else if (part === 'heap') for (const bounce of bounces) tally(`12 bodies bounce=${bounce} ${tiles ? 'tiles' : 'solid'}`, () => ({ bodies: Array.from({ length: 12 }, (_, i) => { const b = body(shapes[i % shapes.length]!, bounce, frictions[0]!, 1); b.x = g(4 * r() - 2); b.y -= g(0.9 * i); b.vx = g(6 * r() - 3); if (deep) b.z = g(4 * r() - 2); return b; }), ground: ground + solidOf('wl', -5, -20, 1, 20) + solidOf('wr', 4, -20, 1, 20) }));
else if (part === 'pegs') for (const bounce of bounces) tally(`ball bounce=${bounce}`, () => ({ bodies: [...Array.from({ length: 1 }, () => { const b = body('ball', bounce, frictions[0]!, 0); b.y = -16; b.x = g(2 * r() - 1); b.vx = g(4 * r() - 2); return b; }), ...Array.from({ length: 14 }, (_, i): B => { const a = (r() - 0.5) * 2; return { x: g((i % 5) * 2 - 4 + (((i / 5) | 0) & 1) + r() * 0.5), y: -13 + 4 * ((i / 5) | 0), z: 0, w: 1.25, h: 0.5, d: 1.25, vx: 0, vy: 0, vz: 0, q: unit([0, 0, Math.sin(a / 2), Math.cos(a / 2)]), say: 'solid\n  poly turned', still: true, deg: g(a * 57.3) }; })], ground }));
else if (part === 'pyramid') { const rows = 6; tally(`${rows} rows, bounce=${bounces[0]}`, () => { const bodies: B[] = [], w = g(0.5 + 0.5 * r()), gap = g(0.02 + 0.1 * r()), drop = g(0.01 + 0.2 * r()); for (let row = 0; row < rows; row++) { const c = 2 * (rows - row); for (let i = 0; i < c / 2; i++) for (const s of [1, -1]) bodies.push({ x: s * (i + 0.5) * (w + gap * 2), y: -(row + 0.5) * w - (row + 1) * drop, z: 0, w, h: w, d: w, vx: 0, vy: 0, vz: 0, q: [0, 0, 0, 1], say: `rigid bounce=${bounces[0]} friction=${frictions[0]}` }); } return { bodies, ground, pairs: true }; }); }
process.exit(0);
