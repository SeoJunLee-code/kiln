// One Kiln run of a scene, in a process of its own: prints what the game sees (pos, quat, vel) after every tick, as `Run`.
//   node bench/physversus/kiln.ts SCENE box2d|box3d [time]
// time: instead, the milliseconds of every tick (`ms`: all of it; `solver`: the backend's own step in it, before anything is written back), the bodies awake after it, and the last state (KILN_PHYS_THREADS: how many threads).
// Kiln has y down and turns the other way about z; a hinge is placed from its body's centre. A solid's friction is 0.5 and
// its bounce 0, with pairs mixed as root and greatest, so the scenes' pair friction of 0.5 and their e come out as asked.
import { parseScene } from '../../src/scene.ts';
import { step } from '../../src/sim.ts';
import { loadBackend } from '../../src/physics.ts';
import '../../src/round.ts';
import { dynamics, sceneOf } from './scenes.ts';
import type { Scene } from './scenes.ts';

const n = (x: number): string => String(+x.toFixed(6));
export function textOf(s: Scene, backend: string): string {
  const flat = backend === 'box2d', out = [`world hz=60 gravity=0,10 physics=${backend}`], by = new Map(s.bodies.map((b) => [b.name, b]));
  if (s.mu !== 0.5) throw new Error('a solid in Kiln has friction 0.5 and no other');
  for (const b of s.bodies) {
    const c = [b.at[0], -b.at[1], b.at[2]], a = -(b.turn ?? 0), k = flat ? 2 : 3;
    out.push(`entity ${b.name}`, `  pos ${c.slice(0, k).map((x, i) => n(x - b.half[i])).join(' ')}`, `  box ${b.half.map((h) => n(2 * h)).join(' ')}`);
    if (b.pace) {
      const [axis, lo, hi, v] = b.pace, at = (x: number): number => (axis ? -x : x) - b.half[axis];
      out.push('  vel', `  pace ${'xy'[axis]} ${n(Math.min(at(lo), at(hi)))} ${n(Math.max(at(lo), at(hi)))} ${n(v)}`, '  solid');
      continue;
    }
    if (b.kind === 'static') { if (a) out.push(`  rot ${n(a)}`); out.push('  solid'); continue; }
    if (a) out.push(flat ? `  rot ${n(a)}` : `  quat 0 0 ${n(Math.sin((a * Math.PI) / 360))} ${n(Math.cos((a * Math.PI) / 360))}`);
    if (b.vel) out.push(`  vel ${n(b.vel[0])} ${n(-b.vel[1])}${flat ? '' : ` ${n(b.vel[2])}`}`);
    out.push(`  rigid ${b.shape} density=${n(b.density ?? 1)} bounce=${n(b.e ?? 0)} friction=${s.mu}${b.ccd ? ' ccd=1' : ''}`);
    const h = s.hinges.find((x) => x.a === b.name);
    if (h && (h.rope || h.spring)) out.push(`  joint ${h.rope ? 'rope' : 'spring'} ${by.get(h.b)!.name} length=${n(h.rope ?? h.spring![0])}${h.spring ? ` stiff=${n(h.spring[1])}` : ''}`);
    else if (h) out.push(`  joint ${h.ball ? 'ball' : 'hinge'} ${h.b ? by.get(h.b)!.name : 'world'} ${n(h.at[0] - b.at[0])} ${n(b.at[1] - h.at[1])}${flat ? '' : ` ${n(h.at[2] - b.at[2])}`}${h.ball ? '' : ' axis=z'}${h.limit ? ` min=${-h.limit} max=${h.limit}` : ''}${h.motor ? ` motor=${n(-h.motor[0])} power=${n(h.motor[1])}` : ''}`);
  }
  // Off z = 0 on purpose and far away, so that a 3D backend takes the scene as 3D.
  if (!flat) out.push('entity deep', '  pos 0 500 50', '  box 1 1 1', '  solid');
  return out.join('\n') + '\n';
}
if (import.meta.main) {
  const s = sceneOf(process.argv[2]), time = process.argv[4] === 'time', ms: number[] = [], awake: number[] = [], solver: number[] = [], backend = process.argv[3];
  await loadBackend(backend);
  const w = parseScene(textOf(s, backend)).world as any, ONE = 65536, DEG = Math.PI / 180, list = dynamics(s);
  const ids = list.map((b) => w.ids.get(b.name)), rows: number[][] = [];
  for (let t = 0; t < s.ticks; t++) {
    let own = 0;
    if (time && t === 1) { const b = w.link.world, go = b.step.bind(b); b.step = () => { const s0 = performance.now(); go(); own = performance.now() - s0; solver.push(own); }; }
    const t0 = performance.now(); step(w); ms.push(performance.now() - t0);
    if (time && t === 0) solver.push(ms[0]); // (the first tick makes the bodies; nothing compares it)
    if (time) awake.push(ids.reduce((a: number, id: number) => a + (w.link.world.asleep(id) ? 0 : 1), 0));
    if (time ? t === s.ticks - 1 : (t + 1) % (s.every ?? 1) === 0) rows.push(ids.flatMap((id: number, i: number) => {
      const p = w.get(id, 'pos'), q = w.get(id, 'quat') ?? { w: ONE }, v = w.get(id, 'vel'), h = list[i].half, f = (x: number): number => (x ?? 0) / ONE;
      return [f(p.x) + h[0], -(f(p.y) + h[1]), f(p.z) + (backend === 'box2d' ? 0 : h[2]), -f(q.x), f(q.y), -f(q.z), f(q.w), f(v.x), -f(v.y), f(v.z), -f(q.sx) * DEG, f(q.sy) * DEG, -f(q.sz) * DEG];
    }));
  }
  process.stdout.write(JSON.stringify(time ? { ms, solver, awake, end: rows[0] } : rows), () => process.exit(0));
}
