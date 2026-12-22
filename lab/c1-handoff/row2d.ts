// 2D: a hero, key held, over a row of capsules whose tops are level. node row2c.ts --root DIR --physics box2d|rapier [--runs 600] [--wide 0] [--trace K]
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box2d'), runs = +arg('--runs', '600'), trace = +arg('--trace', '0'), wide = +arg('--wide', '0'), hz = +arg('--hz', '60'), ONE = 65536;
const { parseScene } = await import(`${root}src/scene.ts`), { parseInput, step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`); await loadBackend(physics);
const random = (k) => { let a = (k * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const keys = parseInput('30 right down\n'), stopped = [], late = [], flew = [];
for (let k = trace || 1; k <= (trace || runs); k++) {
  const r = random(k), h = 0.2 + 0.4 * r(), speed = 1 + 7 * r(), hx = 0.15 + 0.35 * r(), row = [], d = 0.5 + 3.5 * r(); let x = -1.5;
  let t = `world hz=${hz} gravity=0,${(15 + 25 * r()).toFixed(2)} physics=${physics}\nentity floor\n  pos -20 0\n  box 60 1\n  solid\n`;
  for (let i = 0; x < 8; i++) { const half = i ? h * (wide ? wide : 0.4 + 0.55 * r()) : 0.5; t += `entity b${i}\n  pos ${x.toFixed(4)} ${(-2 * h).toFixed(4)}\n  box ${(2 * half).toFixed(4)} ${(2 * h).toFixed(4)}\n  rigid ${i ? 'capsule' : 'box'} density=${d.toFixed(2)}\n`; row.push({ x, half }); x += 2 * half; }
  const w = parseScene(`${t}entity hero\n  pos ${-1 - hx} ${(-2 * h - 1.002).toFixed(4)}\n  box ${2 * hx} 1\n  vel\n  body\n  ctrl ${speed.toFixed(2)} 8\n`).world, hero = w.ids.get('hero'); let was = 0, now = 0, low = 0, up = 0; const x0 = -1 - hx, N = Math.ceil((8 / speed + +arg('--more','3')) * hz); let done = false;
  for (let n = 1; n <= N; n++) { step(w, keys); const p = w.get(hero, 'pos'); now = p.x / ONE; low = p.y / ONE + 1; if (n === N - hz) was = now; if (now > 6) done = true;
    row.forEach((b, i) => { const c = w.get(w.ids.get(`b${i}`), 'pos'); up = Math.max(up, -2 * h - c.y / ONE); });
    if (trace && n % 10 === 0) console.log(n, 'hero', now.toFixed(4), (now + 2 * hx).toFixed(4), low.toFixed(4), 'speed', speed.toFixed(2), 'h', h.toFixed(3), row.map((b, i) => { const c = w.get(w.ids.get(`b${i}`), 'pos'), a = w.get(w.ids.get(`b${i}`), 'rot'); return [c.x / ONE, 2 * b.half, c.y / ONE, (a?.a ?? a?.deg ?? 0) / ONE]; }).filter(([a, b]) => a + b > now - 0.2 && a < now + 2 * hx + 0.4).map((v) => v.map((q) => q.toFixed(3)).join(',')).join(' | ')); }
  freeLink(w); if (!done && Math.abs(now - was) < 0.01 && low < -0.03) stopped.push(k); if (up > 0.5) flew.push(k);
}
if (!trace) console.log(`${physics} ${runs}: stopped ${stopped.length} (${stopped.slice(0, 10).join(' ')}), flew ${flew.length}`);
