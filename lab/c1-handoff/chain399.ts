// Chains with a heavy end, open to #399's maker: node lab/review-399/chain.ts --root DIR [--physics box3d|rapier] [--hz 60] [--weight 100]
// 15 links, let go level or leaning up, the end a cube of --weight links' mass; by how long a link is and how strong gravity is.
// flew: a body went faster than 200, or its state is no number; else how far the farthest joint opened (thousandths).
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box3d'), hz = Number(arg('--hz', '60')), weight = Number(arg('--weight', '100'));
const { parseScene } = await import(`${root}src/scene.ts`), { step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`);
// (Where a body's state is no number any more the game sees 0: the backend is asked itself.)
let nan = 0; const state = new Float64Array(13);
await loadBackend(physics);
const N = 15, ONE = 65536, f = (x: number): string => x.toFixed(5);
for (const kind of ['ball', 'hinge', 'rope']) for (const up of [0, 0.35]) for (const [len, g] of [[0.5, 20], [0.5, 30], [0.3, 20], [0.3, 30], [0.2, 20], [0.2, 30]] as const) {
  const L = len / 2, c = Math.cos(up), s = -Math.sin(up), mid = (i: number): number[] => [c * L * (2 * i + 1), s * L * (2 * i + 1), 0], v = 8 * L * 0.95 * (L * 0.3) ** 2; let t = `world hz=${hz} gravity=0,${g} physics=${physics}\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\n`;
  for (let i = 0; i < N; i++) { const h = i < N - 1 ? [L * 0.95, L * 0.3, L * 0.3] : [L * 0.95, L * 0.95, L * 0.95], m = mid(i), o = kind === 'rope' && i ? '' : ` ${f(-c * L)} ${f(-s * L)} 0`; t += `entity l${i}\n  pos ${m.map((x, a) => f(x - h[a]!)).join(' ')}\n  box ${h.map((x) => f(2 * x)).join(' ')}\n  quat 0 0 ${f(Math.sin(-up / 2))} ${f(Math.cos(up / 2))}\n  rigid density=${f(i < N - 1 ? 5 : (5 * weight * v) / (8 * (L * 0.95) ** 3))}\n  joint ${kind} ${i ? `l${i - 1}` : 'world'}${o}${kind === 'hinge' ? ' axis=z' : ''}${kind === 'rope' && i ? ` length=${f(2 * L)}` : ''}\n`; }
  const w = parseScene(t).world; let flew = 0, open = 0; nan = 0;
  for (let k = 1; k <= 10 * hz && !flew; k++) { step(w); for (let i = 0; i < N; i++) { w.link.world.read(w.ids.get(`l${i}`), state); if (!state.every(Number.isFinite)) nan++; } let was: number[] | undefined; for (let i = 0; i < N; i++) { const id = w.ids.get(`l${i}`), p = w.get(id, 'pos'), b = w.get(id, 'box'), q = w.get(id, 'quat'), e = w.get(id, 'vel'), n = Math.hypot(q.x, q.y, q.z, q.w) || 1, z = [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, (p.z + b.d / 2) / ONE], ax = [1 - (2 * (q.y * q.y + q.z * q.z)) / n / n, (2 * (q.x * q.y + q.z * q.w)) / n / n, (2 * (q.x * q.z - q.y * q.w)) / n / n]; if (Math.hypot(e.x, e.y, e.z) / ONE > 200 || nan) flew ||= k; const near = z.map((x, a) => x - ax[a]! * L); if (!flew) { if (kind === 'rope') { if (was) open = Math.max(open, Math.hypot(...z.map((x, a) => x - was![a]!)) - 2 * L); } else open = Math.max(open, Math.hypot(...near.map((x, a) => x - (was?.[a] ?? 0)))); } was = kind === 'rope' ? z : z.map((x, a) => x + ax[a]! * L); } }
  freeLink(w); console.log(`${kind.padEnd(5)} ${up ? 'leaning' : 'level  '} link ${len}, gravity ${g} (g / half a link ${(g / L).toFixed(0)}): ${flew ? `FLEW at tick ${flew}${nan ? ' (no number)' : ''}` : `opened ${(1000 * open).toFixed(0)}`}`);
}
