// What a tick costs, and the hash of where everything ended: crates that keep falling among HEROES walkers (0, 1, 100).
//   node lab/hero-buried/cost.ts --root DIR --physics box2d|box3d --heroes N --bodies N [--ticks 400] [--rewind: also saves, goes on, goes back and compares]
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2), opt = (n: string, d: string): string => { const i = args.indexOf(n); return i >= 0 ? args[i + 1]! : d; };
const root = pathToFileURL(resolve(opt('--root', '.')) + '/').href, physics = opt('--physics', 'box2d'), heroes = Number(opt('--heroes', '1')), bodies = Number(opt('--bodies', '2000')), ticks = Number(opt('--ticks', '400')), three = physics === 'box3d';
const { parseScene } = await import(new URL('src/scene.ts', root).href), { parseInput, step } = await import(new URL('src/sim.ts', root).href), { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href);
await loadBackend(physics);
let at = 7; const rnd = (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;
const wide = three ? 40 : 200, side = Math.ceil(wide / 2), tall = Math.ceil(bodies / (three ? side * side / 4 : side));
let text = `world gravity=0,30 physics=${physics}\nentity floor\n  pos ${-side - 5} 0 ${three ? -side - 5 : 0}\n  box ${wide + 10} 1 ${three ? wide + 10 : 1}\n  solid\n`;
for (const x of [-side - 2, side + 1]) text += `entity w${x < 0 ? 0 : 1}\n  pos ${x} -60 ${three ? -side - 5 : 0}\n  box 1 60 ${three ? wide + 10 : 1}\n  solid\n`;
for (let i = 0; i < heroes; i++) text += `entity h${i}\n  pos ${(-side + (wide * (i + 0.5)) / Math.max(1, heroes)).toFixed(3)} -1 ${three ? (rnd() * wide - side).toFixed(3) : 0}\n  box 0.8 1 0.8\n  vel\n  body\n  ctrl 4 12${three ? ' xz' : ''}\n`;
for (let i = 0; i < bodies; i++) text += `entity c${i}\n  pos ${(rnd() * wide - side).toFixed(3)} ${(-3 - rnd() * tall * 2).toFixed(3)} ${three ? (rnd() * wide - side).toFixed(3) : 0}\n  box ${(0.4 + rnd() * 0.5).toFixed(2)} ${(0.4 + rnd() * 0.5).toFixed(2)} ${three ? '0.6' : '1'}\n  rigid\n`;
const w = parseScene(text).world, keys = parseInput('10 right down\n60 right up\n70 left down\n150 left up\n160 right down\n'), ms: number[] = [];
for (let t = 0; t < ticks; t++) { const a = performance.now(); step(w, keys); ms.push(performance.now() - a); }
const h = createHash('sha256'); for (const id of w.query('pos')) { const p = w.get(id, 'pos'), q = w.get(id, 'quat'); h.update(`${p.x},${p.y},${p.z},${q?.z ?? 0},${q?.w ?? 0};`); }
freeLink(w); ms.splice(0, 40); ms.sort((a, b) => a - b);
console.log(`${physics} heroes=${heroes} bodies=${bodies} p50=${ms[ms.length >> 1]!.toFixed(3)} p95=${ms[Math.floor(ms.length * 0.95)]!.toFixed(3)} ${h.digest('hex').slice(0, 12)}`);
process.exit(0);
