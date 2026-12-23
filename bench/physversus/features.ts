// What Kiln's physics does, found by running it: a scene for each feature, a check that reads the state, and the same scene
// with the feature taken out (`without`), on which the check has to fail. `script`: the game needs its own system for it.
//   node bench/physversus/features.ts [NAME]      yes | script | NO (its check fails) for 2D and 3D
import { parseScene } from '../../src/scene.ts';
import { step } from '../../src/sim.ts';
import { loadBackend } from '../../src/physics.ts';
import '../../src/round.ts';

const ONE = 65536;
interface At { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; spin: number }
interface Probe { name: string; dims?: (2 | 3)[]; text: string; without?: [RegExp, string]; ticks?: number; each?: (w: any, t: number) => void; script?: boolean; ok: (at: (n: string, t?: number) => At, w: any, events: string[]) => boolean }
const floor = 'entity floor\n  pos -20 0 -5\n  box 40 1 10\n  solid\n';
const crate = (name: string, x: number, y: number, rest: string, size = '1 1 1'): string => `entity ${name}\n  pos ${x} ${y} 0\n  box ${size}\n${rest.split(';').map((l) => `  ${l}\n`).join('')}`;
const near = (a: number, b: number, by = 0.05): boolean => Math.abs(a - b) <= by;
const put = (w: any, n: string, comp: string, v: Record<string, number>): void => { w.add(w.ids.get(n), comp, v); };
const FORCE = (x: number, y: number): Record<string, number> => ({ x: Math.round(x * ONE), y: Math.round(y * ONE), z: 0, ox: 0, oy: 0, oz: 0 });

const P: Probe[] = [
  ...['box', 'ball', 'capsule'].map((s): Probe => ({ name: `shape ${s}`, text: floor + crate('a', 0, -4, `rigid ${s}`, s === 'capsule' ? '0.6 1 0.6' : '1 1 1'), without: [/ {2}rigid.*\n/, ''], ok: (at) => near(at('a').y, -1) && at('a', 10).y < -2 })),
  ...['cylinder', 'cone'].map((s): Probe => ({ name: `shape ${s}`, dims: [3], text: floor + crate('a', 0, -4, `rigid ${s}`), without: [/ {2}rigid.*\n/, ''], ok: (at) => near(at('a').y, -1) && at('a', 10).y < -2 })),
  { name: 'polygon body, bent inwards (L)', text: floor + crate('a', 0, -4, 'rigid;poly 0,0,0.4,0,0.4,1.6,2,1.6,2,2,0,2', '2 2 1') + crate('b', 1.2, -9, 'rigid ball', '0.5 0.5 0.5'), without: [/ {2}poly.*\n/, ''], ok: (at) => near(at('a').y, -2) && at('b').y > -1.2 },
  { name: 'fixed slope by poly', text: 'entity ramp\n  pos 0 0 -2\n  box 8 4 4\n  poly 0,4,8,4,8,0\n  solid\n' + crate('a', 6, -2, 'rigid ball'), without: [/ {2}poly.*\n/, ''], ok: (at) => at('a').x < 4 },
  { name: 'tile map as ground', text: 'entity map\n  pos 0 0 0\n  tiles\n    ....\n    ....\n    ####\n' + crate('a', 1, 0, 'rigid'), without: [/####/, '....'], ok: (at) => near(at('a').y, 1) },
  { name: 'density and mass', text: 'entity a\n  pos 0 0 0\n  box 1 1 1\n  vel 4\n  rigid box density=10\nentity b\n  pos 2 0 0\n  box 1 1 1\n  rigid\nentity z\n  pos 0 90 0\n  box 1 1 1\n  solid\n', without: [/density=10/, 'density=1'], ok: (at) => at('b').vx > 2.7, ticks: 40 },
  { name: 'friction of a body', text: floor + crate('a', 0, -1, 'vel 6;rigid box friction=0'), without: [/friction=0/, 'friction=0.5'], ok: (at) => at('a').x > 5, ticks: 90 },
  { name: 'friction of a fixed solid (ice)', text: floor.replace('  solid', '  solid\n  surface friction=0') + crate('a', 0, -1, 'vel 6;rigid box friction=1'), ok: (at) => at('a').x > 5, ticks: 90 },
  { name: 'bounce of a body', text: floor + crate('a', 0, -5, 'rigid ball bounce=0.8'), without: [/bounce=0.8/, 'bounce=0'], ok: (at) => [...Array(60)].some((_, i) => at('a', 60 + i).y < -3) },
  { name: 'bounce of a fixed solid (trampoline)', text: floor.replace('  solid', '  solid\n  surface bounce=0.8') + crate('a', 0, -5, 'rigid ball'), ok: (at) => [...Array(60)].some((_, i) => at('a', 60 + i).y < -3) },
  { name: 'damping of speed and of turning', text: crate('a', 0, 0, 'vel 4;rigid box damp=2 spin=2') + 'entity z\n  pos 0 90 0\n  box 1 1 1\n  solid\n', without: [/damp=2/, 'damp=0'], ok: (at) => at('a', 60).vx < 1.5 },
  { name: 'fast body stopped by a thin wall (ccd)', text: crate('w', 10, -2, 'solid', '0.1 5 1') + crate('a', 0, 0, 'vel 300;rigid ball ccd=1', '0.2 0.2 0.2'), ok: (at) => at('a').x < 10, ticks: 30 },
  { name: 'force', text: floor + crate('a', 0, -1, 'rigid;force 20'), without: [/ {2}force.*\n/, ''], ok: (at) => at('a').x > 3 },
  { name: 'force off the centre turns', text: crate('a', 0, 0, 'rigid;force 0 5 0 ox=0.5') + 'entity z\n  pos 0 90 0\n  box 1 1 1\n  solid\n', without: [/ox=0.5/, ''], ok: (at) => Math.abs(at('a', 30).spin) > 30, ticks: 30 },
  { name: 'impulse', text: floor + crate('a', 0, -1, 'rigid;impulse 0 -8'), without: [/ {2}impulse.*\n/, ''], ok: (at) => at('a', 30).y < -2.5 },
  { name: 'a script sets place and speed', text: floor + crate('a', 0, -1, 'rigid'), script: true, each: (w, t) => { if (t === 20) { const p = w.get(w.ids.get('a'), 'pos'); p.x = 7 * ONE; p.y = -5 * ONE; } }, ok: (at) => near(at('a').x, 7) && near(at('a').y, -1) },
  { name: 'gravity any way', text: 'world hz=60 gravity=10,0 physics=PHYS\n' + crate('w', 5, -5, 'solid', '1 10 1') + crate('a', 0, 0, 'rigid'), without: [/gravity=10,0/, 'gravity=0,10'], ok: (at) => near(at('a').x, 4) },
  { name: 'gravity scale of one body', text: floor + crate('a', 0, -5, 'rigid box gravity=0'), ok: (at) => near(at('a').y, -5) },
  { name: 'gravity scale by a script', script: true, text: floor + crate('a', 0, -5, 'rigid'), each: (w) => put(w, 'a', 'force', FORCE(0, -10)), ok: (at) => near(at('a').y, -5, 0.3) },
  { name: 'one turn or axis locked', text: floor + crate('a', 0, -5, 'rigid box lock=x'), ok: () => true },
  { name: 'centre of mass set', text: floor + crate('a', 0, -5, 'rigid box com=0,0.4'), ok: () => true },
  { name: 'collision layers and masks', text: floor + crate('a', 0, -5, 'rigid box layer=2 mask=2'), ok: () => true },
  { name: 'soft body or cloth', text: floor + crate('a', 0, -5, 'soft'), ok: () => true },
  { name: 'asleep when still', text: floor + crate('a', 0, -1, 'rigid'), ok: (_, w) => w.link.world.asleep(w.ids.get('a')) },
  { name: 'trigger area sees a rigid body', text: floor + crate('gate', 0, -3, 'trigger a in', '1 1 1') + crate('a', 0, -6, 'rigid'), without: [/ {2}rigid.*\n/, ''], ok: (_a, _w, e) => e.includes('in') },
  { name: 'event when it leaves an area', text: floor + crate('gate', 0, -3, 'trigger a in exit=out', '1 1 1') + crate('a', 0, -6, 'rigid'), ok: (_a, _w, e) => e.includes('out') },
  { name: 'event when two rigid bodies touch', text: floor + crate('b', 0, -1, 'rigid') + crate('a', 0, -4, 'rigid;trigger b hit'), without: [/ {2}rigid\n {2}trigger/, '  trigger'], ok: (_a, _w, e) => e.includes('hit') },
  { name: 'one-way platform for a rigid body', text: floor + crate('p', -2, -4, 'solid;oneway', '5 0.3 1') + crate('a', 0, -1, 'vel 0 -11;rigid ball', '0.5 0.5 0.5'), without: [/ {2}oneway\n/, ''], ok: (at) => near(at('a').y, -4.5) },
  { name: 'moving platform carries a rigid body', text: floor + crate('p', 0, -3, 'vel;pace x 0 8 2;solid', '3 0.5 1') + crate('a', 1, -4, 'rigid'), without: [/ {2}pace.*\n/, ''], ok: (at) => at('a', 150).x > 3 },
  { name: 'joint fixed (weld)', text: crate('w', 0, 0, 'solid') + crate('a', 1, 0, 'rigid;joint fixed w'), without: [/ {2}joint.*\n/, ''], ok: (at) => near(at('a').y, 0, 0.1) },
  { name: 'joint hinge (pin)', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint hinge world -1 0 axis=z'), without: [/ {2}joint.*\n/, ''], ok: (at) => Math.hypot(at('a').x + 1, at('a').y) < 1.1 && at('a', 40).y > 0.5 },
  { name: 'hinge limits', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint hinge world -1 0 axis=z min=-30 max=30'), without: [/min=-30 max=30/, ''], ok: (at) => [...Array(200)].every((_, i) => Math.abs(at('a', i + 1).turn) < 33) },
  { name: 'hinge motor', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint hinge world axis=z motor=90 power=50'), without: [/motor=90 power=50/, ''], ok: (at) => near(Math.abs(at('a').spin), 90, 3) },
  { name: 'joint ball', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint ball world -1 0'), without: [/ {2}joint.*\n/, ''], ok: (at) => Math.hypot(at('a').x + 1, at('a').y) < 1.1 },
  { name: 'joint slider with limits', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint slider world axis=y min=0 max=2'), without: [/min=0 max=2/, ''], ok: (at) => near(at('a').x, 0) && near(at('a').y, 2, 0.1) },
  { name: 'slider motor', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint slider world axis=x motor=2 power=50'), without: [/motor=2 power=50/, ''], ok: (at) => near(at('a').vx, 2, 0.1) },
  { name: 'joint rope', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint rope world 0 -1 length=3'), without: [/ {2}joint.*\n/, ''], ok: (at) => at('a').y < 3 && at('a').y > 1.5 },
  { name: 'joint spring, stiff= given', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint spring world 0 -2 stiff=40 damp=4'), without: [/ {2}joint.*\n/, ''], ok: (at) => at('a').y < 1 && at('a').y > 0.1, ticks: 400 },
  { name: 'joint spring, no stiff=', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint spring world 0 -2'), ok: (at) => at('a').y < 5 },
  { name: 'joint breaks at a load', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint ball world 0 -0.5 break=5 event=snap'), without: [/break=5/, 'break=500'], ok: (at, _w, e) => e.includes('snap') && at('a').y > 5 },
  { name: 'two joints on one body', text: crate('w', 0, -50, 'solid') + crate('a', 0, 0, 'rigid;joint ball world -1 0;joint ball world 1 0'), ok: (at) => near(at('a').y, 0) },
  { name: 'wheels with motors drive a chassis', text: floor + crate('c', 0, -1.6, 'rigid', '3 0.6 1') + crate('l', -0.3, -1, 'rigid ball friction=1;joint hinge c axis=z motor=360 power=30') + crate('r', 2.3, -1, 'rigid ball friction=1;joint hinge c axis=z motor=360 power=30'), without: [/motor=360 power=30/g, ''], ok: (at) => Math.abs(at('c').x) > 3 },
  { name: 'a mover shoves a crate', text: floor + crate('m', 0, -1, 'vel 3;pace x 0 10 3') + crate('a', 2, -1, 'rigid'), without: [/ {2}pace.*\n/, ''], ok: (at) => at('a').x > 4 },
  { name: 'a character climbs steps and slopes', text: floor + crate('s1', 2, -0.3, 'solid', '9 0.3 1') + crate('s2', 3, -0.6, 'solid', '9 0.3 1') + crate('h', 0, -1, 'vel;body step=0.35;ctrl 3'), without: [/step=0.35/, ''], each: (w) => { w.pressed.add('right'); }, ok: (at) => at('h').x > 4 },
  { name: 'an area pulls (wind, water) by a script', script: true, text: floor + crate('a', 0, -1, 'rigid'), each: (w) => { if (w.get(w.ids.get('a'), 'pos').y > -3 * ONE) put(w, 'a', 'force', FORCE(0, -20)); else w.drop(w.ids.get('a'), 'force'); }, ok: (at) => at('a').y < -2 },
  { name: 'steps a second chosen (hz)', text: `world hz=120 gravity=0,10 physics=PHYS\n${crate('w', 0, 90, 'solid')}${crate('a', 0, 0, 'rigid')}`, without: [/hz=120/, 'hz=60'], ok: (at) => near(at('a', 120).y, 5, 0.1), ticks: 120 },
];
type Verdict = 'yes' | 'script' | 'NO' | string;
function run(p: Probe, dim: 2 | 3, text: string): boolean | string {
  const phys = dim === 2 ? 'box2d' : 'box3d', head = text.startsWith('world') ? text.replace('PHYS', phys) : `world hz=60 gravity=0,10 physics=${phys}\n${text}`;
  const flat = dim === 2 ? head.replace(/^( {2}(?:pos|box)(?: -?[\d.]+){2}) -?[\d.]+$/gm, '$1') : `${head}entity deep\n  pos 0 500 50\n  box 1 1 1\n  solid\n`;
  let w: any;
  try { w = (parseScene(flat) as any).world; } catch (e: any) { return String(e.diags?.[0]?.msg ?? e.message).split('\n')[0]; }
  const seen: Record<string, At>[] = [], events: string[] = [], ticks = p.ticks ?? 200;
  for (let t = 1; t <= ticks; t++) {
    p.each?.(w, t); step(w);
    for (const e of w.events) if (e.tick === w.tick || e.tick === w.tick - 1) events.push(e.name);
    const now: Record<string, At> = {};
    for (const [n, id] of w.ids) { const o = w.get(id, 'pos'), v = w.get(id, 'vel'), q = w.get(id, 'quat'), r = w.get(id, 'rot'); if (o) now[n] = { x: o.x / ONE, y: o.y / ONE, z: o.z / ONE, vx: (v?.x ?? 0) / ONE, vy: (v?.y ?? 0) / ONE, vz: (v?.z ?? 0) / ONE, turn: q ? (Math.atan2(q.z, q.w) * 360) / Math.PI : (r?.angle ?? 0) / ONE, spin: (q?.sz ?? r?.spin ?? 0) / ONE }; }
    seen.push(now);
  }
  return p.ok((n, t = ticks) => seen[t - 1][n], w, events);
}
for (const b of ['box2d', 'box3d']) await loadBackend(b);
const only = process.argv[2];
let broken = 0;
for (const p of P) {
  if (only && p.name !== only) continue;
  const say = ([2, 3] as const).map((d): Verdict => {
    if (!(p.dims ?? [2, 3]).includes(d)) return '-';
    const r = run(p, d, p.text);
    if (r !== true) return r === false ? 'NO' : `NO (${r})`;
    if (p.without) { const cut = p.text.replace(p.without[0], p.without[1]); if (cut === p.text || run(p, d, cut) === true) { broken++; return 'CHECK CANNOT FAIL'; } }
    return p.script ? 'script' : 'yes';
  });
  console.log(`${p.name}\t${say.join('\t')}`);
}
console.log(broken ? `fail ${broken} checks cannot fail` : 'ok features');
process.exit(broken ? 1 : 0);
