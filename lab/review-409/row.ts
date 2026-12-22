// Open to #409's maker: node lab/review-409/row.ts --root DIR [--physics box3d|rapier] [--runs 300] [--step 0.2] [--capsules: standing capsules and balls among the crates] [--trace K]
// A hero 0.3 or 0.8 wide, key held, walks along a row of six to nine bodies whose tops are level: crates, with a ball or a drum in one place
// in three, side against side. --step: the hero may walk up a ledge that high.
// stopped: it stands still on the row while its key is held, seconds later; deep: at some tick more than 0.1 inside a ball.
// The last figure: what the hero stands on shoots up from under it.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; };
const root = pathToFileURL(resolve(arg('--root', '.')) + '/').href, physics = arg('--physics', 'box3d'), runs = Number(arg('--runs', '300')), trace = Number(arg('--trace', '0')), STEP = Number(arg('--step', '0')), CAPS = process.argv.includes('--capsules'), ONE = 65536;
const { parseScene } = await import(`${root}src/scene.ts`), { parseInput, step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`); await loadBackend(physics);
const random = (k: number) => { let a = (k * 2654435761) >>> 0; return (): number => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const keys = parseInput('30 right down\n'), stopped: number[] = [], deep: number[] = [], flew: number[] = [], at: Record<string, number> = {};
for (let k = trace || 1; k <= (trace || runs); k++) {
  const r = random(k), h = 0.2 + 0.3 * r(), speed = 1 + 6 * r(), fall = r() < 0.5 ? 0 : 1.2 * r(), hx = r() < 0.5 ? 0.15 : 0.4, row: { x: number; kind: string }[] = [];
  let t = `world hz=60 gravity=0,${(15 + 25 * r()).toFixed(2)} physics=${physics}\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity floor\n  pos -20 0 -20\n  box 60 1 40\n  solid\n`, x = -1.5;
  for (let i = 0; x < 6; i++) {
    const kind = i && r() < 0.34 ? (CAPS ? (r() < 0.7 ? 'capsule' : 'ball') : r() < 0.5 ? 'ball' : 'cylinder') : 'box', half = kind === 'ball' ? h : kind === 'capsule' ? h * (0.5 + 0.4 * r()) : 0.25 + 0.45 * r(), z = kind === 'box' ? 1 : half;
    t += `entity b${i}\n  pos ${x.toFixed(4)} ${(-2 * h).toFixed(4)} ${(-z).toFixed(4)}\n  box ${(2 * half).toFixed(4)} ${(2 * h).toFixed(4)} ${(2 * z).toFixed(4)}\n  rigid ${kind} density=${(0.5 + 4 * r()).toFixed(2)}\n`;
    row.push({ x: x + half, kind }); x += 2 * half;
  }
  const w = parseScene(`${t}entity hero\n  pos ${-1.05 - hx} ${(-2 * h - 1.005 - fall).toFixed(4)} -0.4\n  box ${2 * hx} 1 0.8\n  vel\n  body${STEP ? ` step=${STEP}` : ""}\n  ctrl ${speed.toFixed(2)} 8 xz\n`).world, hero = w.ids.get('hero');
  let was = 0, now = 0, low = 0, most = 0, up = 0;
  for (let n = 1; n <= 480; n++) {
    step(w, keys); const p = w.get(hero, 'pos'); now = p.x / ONE; low = p.y / ONE + 1; if (n === 400) was = now;
    row.forEach((b, i) => { const c = w.get(w.ids.get(`b${i}`), 'pos'); up = Math.max(up, -2 * h - c.y / ONE); if (b.kind !== 'ball') return; const d = [c.x / ONE + h, c.y / ONE + h, c.z / ONE + h], e = [p.x, p.y, p.z].map((q, a) => Math.max(Math.abs(d[a]! - q / ONE - [hx, 0.5, 0.4][a]!) - [hx, 0.5, 0.4][a]!, 0)); most = Math.max(most, h - Math.hypot(...e)); });
    if (trace && n % 20 === 0) console.log(n, 'hero', now.toFixed(3), low.toFixed(4), 'row', row.map((b, i) => { const c = w.get(w.ids.get(`b${i}`), 'pos'); return `${b.kind}@${(c.x / ONE).toFixed(2)},${(c.y / ONE).toFixed(4)}`; }).join(' '));
  }
  freeLink(w);
  if (Math.abs(now - was) < 0.01 && now < 5 && low < -0.05) { stopped.push(k); const next = row.filter((b) => b.x > now + hx).sort((a, b) => a.x - b.x)[0]?.kind ?? 'none'; at[next] = (at[next] ?? 0) + 1; }
  if (most > 0.1) deep.push(k); if (up > 0.1) flew.push(k);
}
if (!trace) console.log(`${physics}, ${runs} runs: stopped ${stopped.length} ${JSON.stringify(at)} (${stopped.slice(0, 8).join(' ')}), deep in a ball ${deep.length} (${deep.slice(0, 8).join(' ')}), a body of the row went up by over 0.1 in ${flew.length}`);
