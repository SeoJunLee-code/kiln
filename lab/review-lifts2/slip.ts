// Loads that hardly move seen from the lift they are on: is one lost, or let in, by not being swept or by a contact kept?
//   node slip.ts --on box2d|box3d --roots DIR,DIR [--n 60] [--seed 1] [--only WORD]
// For each scene and root: thru = a load under the lift's lower side while within its width; in = a load over 0.1 (or half the lift) in it; threw; end = the median way of the first load across, seen from the lift.
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const arg = (n: string, d: string): string => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1]! : d; }, on = arg('--on', 'box2d'), deep = on === 'box3d', N = +arg('--n', '60'), SEED = +arg('--seed', '1'), only = arg('--only', '');
const K = await Promise.all(arg('--roots', '').split(',').map(async (d) => { const R = pathToFileURL(resolve(d) + '/').href, k = { d: d.split('/').pop()!, ...await import(R + 'src/scene.ts'), ...await import(R + 'src/sim.ts'), ...await import(R + 'src/physics.ts') }; await import(R + 'src/round.ts'); await k.loadBackend(on); return k as any; }));
let s = 0; const r = (): number => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const O = 65536, f = (v: number): string => String(+v.toFixed(4)), z = (v: number): string => (deep ? ` ${f(v)}` : ''), pick = <T,>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
const box = (n: string, x: number, y: number, w: number, h: number, d: number, more: string): string => `entity ${n}\n  pos ${f(x - w / 2)} ${f(y - h / 2)}${z(-d / 2)}\n  box ${f(w)} ${f(h)}${z(d)}\n${more}`;
const load = (n: string, x: number, bottom: number, a: number, more: string, kind = ''): string => box(n, x, bottom - a / 2 - 0.005, a, a, a, `  rigid ${kind}${more}`);
const set = (w: any, n: string, c: string, v: Record<string, number>): void => { const id = w.ids.get(n); if (id === undefined) return; for (const k in v) w.get(id, c)[k] = Math.round(v[k]! * O); };
interface S { t: string; th: number; loads: number; wide: number; each?: (w: any, t: number, hz: number) => void }
const head = (hz: number, g = 20): string => `world hz=${hz} gravity=0,${g} physics=${on}\n${deep ? 'entity view\n  pos 0 -90 0\n  eye 0 -20 40\n' : ''}`;
// The lift is `l`, 4 wide, its top at y = 0 at first.
const lift = (th: number, more: string, w = 4): string => box('l', 0, th / 2, w, th, 4, `  vel\n${more}`), solid = (): string => (r() < 0.5 ? '  solid\n' : '');
const drive = (vy: (t: number) => number, vx: (t: number) => number = () => 0) => (w: any, t: number, hz: number): void => set(w, 'l', 'vel', { x: vx(t / hz), y: vy(t / hz) });
const C: Record<string, (hz: number) => S> = {
  // Comes down on a lift that goes down nearly as fast: seen from the lift it creeps in.
  'falls beside': (hz) => { const th = pick([0.03, 0.05, 0.1, 0.2]), v = 3 + 17 * r(), a = 0.1 + 0.8 * r(), dv = 0.02 * hz * (0.2 + 1.2 * r()); return { th, loads: 1, wide: 4, t: head(hz, 0) + lift(th, solid()) + load('c0', r() - 0.5, -0.05 - 0.3 * r(), a, `\n  vel 0 ${f(v + dv)}${z(0)}\n  rot ${f(pick([0, 0, 40 * r()]))}\n`), each: drive((t) => (t < 1.5 ? v : -v)) }; },
  // A tall heap on a thin lift that goes up and down, and stops dead.
  'under a heap': (hz) => { const th = pick([0.03, 0.05, 0.1]), v = 1 + 5 * r(), a = 0.5, n = 8; let t = head(hz) + lift(th, solid()); for (let i = 0; i < n; i++) t += load(`c${i}`, 0.06 * (r() - 0.5), -i * (a + 0.01), a, `\n    density ${i ? 1 + 9 * r() : 1}\n`.replace(/\n    density (\S+)\n/, ' density=$1\n')); return { th, loads: n, wide: 4, t, each: drive((q) => (q % 1 < 0.4 ? -v : q % 1 < 0.8 ? v : 0)) }; },
  // Slides slowly over it, by its own speed on ice.
  'slides slowly': (hz) => { const th = pick([0.05, 0.1, 0.3]), v = 1 + 3 * r(), a = 0.2 + 0.6 * r(), sl = 0.01 + 0.5 * r(); return { th, loads: 1, wide: 4, t: head(hz) + lift(th, solid()) + load('c0', -1.3, 0, a, ` friction=0\n  vel ${f(sl)} 0${z(0)}\n`), each: drive((q) => (q % 2 < 1 ? -v : v)) }; },
  // Friction that stops it, and is taken away after two seconds.
  'friction taken': (hz) => { const th = 0.3, a = 0.4 + 0.4 * r(), v = 1.5; return { th, loads: 1, wide: 4, t: head(hz) + lift(th, solid()) + load('c0', 0, 0, a, ` friction=0.9\n`), each: (w, t, h) => { const q = t / h; if (t === 2 * h) set(w, 'c0', 'rigid', { friction: 0 }); set(w, 'l', 'vel', { x: q < 2 ? 0 : 0.6, y: q % 1 < 0.5 ? -v : v }); } }; },
  // A lift that goes aside, gently: what lies on it goes along.
  'carried aside': (hz) => { const th = 0.3, a = 0.3 + 0.5 * r(), v = 0.3 + 3 * r(); return { th, loads: 1, wide: 4, t: head(hz) + lift(th, solid()) + load('c0', 0, 0, a, ` friction=${f(0.3 + 0.6 * r())}\n`), each: drive(() => 0, (q) => v * Math.sin(q * 2)) }; },
  // Turns round at once, at speed: the load leaves it and comes back.
  'turns round at once': (hz) => { const th = pick([0.05, 0.1, 0.2]), v = 2 + 8 * r(), a = 0.1 + 0.5 * r(), p = 0.2 + 0.4 * r(); return { th, loads: 1, wide: 4, t: head(hz) + lift(th, solid()) + load('c0', 0, 0, a, pick(['', ' friction=0.8']) + '\n', pick(['', 'ball'])), each: drive((q) => (Math.floor(q / p) % 2 ? v : -v)) }; },
  // Spins on its place.
  'spins on it': (hz) => { const th = pick([0.05, 0.2]), v = 1 + 2 * r(), a = 0.3 + 0.6 * r(), b = a * pick([1, 2, 3]); return { th, loads: 1, wide: 4, t: head(hz) + lift(th, solid()) + box('c0', 0, -Math.max(a, b) * 0.75, b, a, a, `  rigid\n  quat 0 0 0 1 0 0 ${f(60 + 700 * r())}\n`), each: drive((q) => (q % 2 < 1 ? -v : v)) }; },
  // Small things strewn on it.
  'gravel': (hz) => { const th = pick([0.03, 0.05, 0.1]), v = 1 + 4 * r(); let t = head(hz) + lift(th, solid()); for (let i = 0; i < 12; i++) t += load(`c${i}`, -1.4 + 0.25 * i, -0.3 * (i % 3), 0.1 + 0.12 * r(), '\n', pick(['', 'ball'])); return { th, loads: 12, wide: 4, t, each: drive((q) => v * Math.sin(3 * q)) }; },
  // Pressed on it by a slab that comes down as fast as the lift does, or a little faster.
  'pressed down': (hz) => { const th = pick([0.05, 0.1, 0.2]), v = 0.5 + 2 * r(), a = 0.4 + 0.4 * r(), more = 1 + 0.15 * r(); return { th, loads: 1, wide: 4, t: head(hz) + lift(th, '  solid\n') + load('c0', 0, 0, a, '\n') + box('top', 0, -a - 0.3, 4, 0.5, 4, '  vel\n'), each: (w, t, h) => { const q = t / h; set(w, 'l', 'vel', { x: 0, y: q < 3 ? v : 0 }); set(w, 'top', 'vel', { x: 0, y: q < 3 ? v * more : 0 }); } }; },
};
const mid = (w: any, n: string): number[] | null => { const i = w.ids.get(n); if (i === undefined) return null; const p = w.get(i, 'pos'), b = w.get(i, 'box'); return [(p.x + b.w / 2) / O, (p.y + b.h / 2) / O, deep ? (p.z + b.d / 2) / O : 0, b.w / O / 2, b.h / O / 2]; };
/** How far down the load reaches from its middle. */
const down = (w: any, n: string, m: number[]): number => { const id = w.ids.get(n); if (w.get(id, 'rigid').shape === 'ball' || w.get(id, 'rigid').kind === 'ball') return m[4]!; const q = w.get(id, 'quat'), [x, y, Z, c] = q ? [q.x / O, q.y / O, q.z / O, q.w / O] : [0, 0, 0, 1]; return Math.abs(2 * (x! * y! + Z! * c!)) * m[3]! + Math.abs(1 - 2 * (x! * x! + Z! * Z!)) * m[4]! + (deep ? Math.abs(2 * (y! * Z! - x! * c!)) * m[3]! : 0); };
for (const [name, mk] of Object.entries(C)) { if (only && !name.includes(only)) continue; const A = K.map(() => ({ thru: 0, in: 0, most: 0, threw: 0, end: [] as number[], why: '' })), way: number[] = [];
  for (let k = 0; k < N; k++) { s = SEED * 7919 + k * 104729; const hz = [30, 60, 120][k % 3]!, sc = mk(hz), ends: number[] = [];
    K.forEach((e, j) => { let w: any, thru = false, m = 0, end = 0; try { w = e.parseScene(sc.t).world; for (let t = 0; t < 5 * hz && !thru; t++) { sc.each?.(w, t, hz); e.step(w); const l = mid(w, 'l')!; for (let i = 0; i < sc.loads; i++) { const c = mid(w, `c${i}`); if (!c) continue; if (i === 0) end = c[0]! - l[0]!; if (Math.abs(c[0]! - l[0]!) > sc.wide / 2 - 0.05 || Math.abs(c[2]!) > 1.9) continue; const low = c[1]! + down(w, `c${i}`, c) - (l[1]! - l[4]!); if (c[1]! > l[1]! + l[4]!) { if (t > 0 && c[1]! < l[1]! + 1.5) thru = true; } else m = Math.max(m, low); } } } catch (x: any) { A[j]!.threw++; A[j]!.why = String(x.message).slice(0, 200); }
      if (w) e.freeLink(w); if (thru) { A[j]!.thru++; if (process.argv.includes("--dump")) console.log(`  ${K[j].d} ${name} seed ${SEED} k ${k} hz ${hz}: thru; most ${m.toFixed(3)}`); } if (m > 0.1) A[j]!.in++; A[j]!.most = Math.max(A[j]!.most, m); A[j]!.end.push(end); ends.push(end); }); way.push(Math.max(...ends) - Math.min(...ends)); }
  const md = (a: number[], p = 0.5): number => [...a].sort((x, y) => x - y)[Math.floor(a.length * p)]!; console.log(`${on} ${name.padEnd(20)} ${A.map((a, j) => `${K[j].d}: thru ${a.thru} in ${a.in} most ${a.most.toFixed(3)} end ${md(a.end).toFixed(3)}${a.threw ? ` THREW ${a.threw} ${a.why}` : ''}`).join(' | ')} | apart median ${md(way).toFixed(4)} p90 ${md(way, 0.9).toFixed(3)}`); }
process.exit(0);
