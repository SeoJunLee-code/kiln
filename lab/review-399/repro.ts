// The joint that holds worse with #399 than on main, open to its maker: node lab/review-399/repro.ts --root DIR [--physics box3d|rapier]
// Prints how far each opens at most, in thousandths of a unit, at 60 and 120 ticks a second.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box3d');
const { parseScene } = await import(`${root}src/scene.ts`), { step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`);
await loadBackend(physics);
const ONE = 65536, mid = (w: any, n: string): number[] => { const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'); return [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, (p.z + b.d / 2) / ONE]; };
const run = (text: string, hz: number, open: (w: any) => number): number => { const w = parseScene(`world hz=${hz} gravity=0,20 physics=${physics}\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\n${text}`).world; let m = 0; for (let t = 0; t < 10 * hz; t++) { step(w); m = Math.max(m, open(w)); } freeLink(w); return +(1000 * m).toFixed(2); };
for (const hz of [60, 120]) {
  for (const v of [2, 3, 4, 5, 6, 8]) console.log(`${hz} Hz  rope of 0.8 to a mover that paces at ${v}, from -1.5 to 1.5, -2 to 2, -2.7 to 2.7: ${[1.5, 2, 2.7].map((r) => run(`entity m\n  pos -0.4 -0.2 -0.4\n  box 0.8 0.4 0.8\n  vel\n  pace x ${-r} ${r} ${v}\nentity b\n  pos -0.3 0.35 -0.15\n  box 0.6 0.3 0.3\n  rigid\n  joint rope m length=0.8\n`, hz, (w) => { const a = mid(w, 'm'), b = mid(w, 'b'); return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) - 0.8; })).join(' ')}`);
}
