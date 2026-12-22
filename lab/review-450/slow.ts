// Open to #450's maker: node lab/review-450/slow.ts --root DIR [--physics box2d|rapier|box3d] [--3d] [--runs 100] [--hz 60] [--secs 20] [--speeds 0.5,1] [--trace K --speed 1]
// A hero walks right, key held, over crates that stand side against side, their tops level. By its speed:
// --3d (box3d always): the same in 3D, everything 1 deep.
// stopped: it went under 0.01 in the last 3 seconds, on the row and short of its end; late: it got half as far as its speed says, or less.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box2d'), runs = Number(arg('--runs', '100')), hz = Number(arg('--hz', '60')), secs = Number(arg('--secs', '20')), trace = Number(arg('--trace', '0')), deep = physics === 'box3d' || process.argv.includes('--3d'), Z = deep ? ' -0.5' : '', D = deep ? ' 1' : '', ONE = 65536;
const { parseScene } = await import(`${root}src/scene.ts`), { parseInput, step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`); await loadBackend(physics);
const random = (k: number) => { let a = (k * 2654435761) >>> 0; return (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
for (const speed of trace ? [Number(arg('--speed', '1'))] : (arg('--speeds', '0.5,1,1.5,2,3,4,6').split(',').map(Number))) {
  const stopped: number[] = [], late: number[] = [];
  for (let k = trace || 1; k <= (trace || runs); k++) {
    const r = random(k), h = 0.4 + 0.8 * r(), wide = 0.6 + 0.8 * r(), n = Math.ceil((speed * secs + 6) / wide), hx = 0.6 + 0.6 * r(), end = n * wide;
    let t = `world hz=${hz} gravity=0,${(15 + 25 * r()).toFixed(2)} physics=${physics}\n${deep ? 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n' : ''}entity floor\n  pos -20 0${deep ? ' -5' : ''}\n  box ${Math.ceil(end) + 60} 1${deep ? ' 10' : ''}\n  solid\nentity hero\n  pos ${(wide * r()).toFixed(4)} ${(-h - 1.001).toFixed(4)}${Z}\n  box ${hx.toFixed(3)} 1${D}\n  vel\n  body\n  ctrl ${speed} 8${deep ? ' xz' : ''}\n`;
    const d = 0.5 + 3.5 * r(); for (let i = 0; i < n; i++) t += `entity c${i}\n  pos ${(i * wide).toFixed(4)} ${(-h).toFixed(4)}${Z}\n  box ${wide.toFixed(4)} ${h.toFixed(4)}${D}\n  rigid density=${d.toFixed(2)}\n`;
    const w = parseScene(t).world, keys = parseInput('10 right down\n'), id = w.ids.get('hero'), x0 = w.get(id, 'pos').x / ONE; let was = 0, x = 0, y = 0;
    for (let q = 1; q <= secs * hz; q++) { step(w, keys); const p = w.get(id, 'pos'); x = p.x / ONE; y = p.y / ONE + 1; if (q === (secs - 3) * hz) was = x; if (trace && q % hz === 0) console.log(`${q / hz} s: hero's right side ${(x + hx).toFixed(4)}, feet ${y.toFixed(4)} |`, Array.from({ length: n }, (_, i) => w.get(w.ids.get(`c${i}`), 'pos')).map((c, i) => [i, c.x / ONE, c.y / ONE]).filter(([, a]) => a! + wide > x + hx - 0.3 && a! < x + hx + 0.3).map(([i, a, b]) => `c${i} from ${a!.toFixed(4)}, top ${b!.toFixed(4)}`).join(', ')); }
    freeLink(w); if (Math.abs(x - was) < 0.01 && y < -0.05) stopped.push(k); if (x - x0 < 0.5 * speed * secs) late.push(k);
  }
  if (!trace) console.log(`${physics} ${hz} Hz, speed ${speed}, ${runs} runs: stopped ${stopped.length} (${stopped.slice(0, 6).join(' ')}), got no half as far ${late.length}`);
}
