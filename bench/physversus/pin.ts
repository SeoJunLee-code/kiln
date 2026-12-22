// The hinge of box3d, doubted and asked again: one bar let go level, 10 s, with one thing changed at a time.
//   node bench/physversus/pin.ts        gives the pin's opening at worst (mm) and the energy that came from nowhere (%)
// Right is 0 and 0. A solver's own error shrinks as the ticks get shorter; an error in this file would not know the backend.
import { parseScene } from '../../src/scene.ts';
import { step } from '../../src/sim.ts';
import { loadBackend } from '../../src/physics.ts';

const ONE = 65536, G = 10;
interface Bar { hz: number; long: number; thick: number; density: number; kind: string }
const BASE: Bar = { hz: 60, long: 4, thick: 0.2, density: 1, kind: 'hinge' };
function swing(phys: string, b: Bar): string {
  const L = b.long / 2, h = b.thick / 2, flat = phys === 'box2d', z = (v: number): string => (flat ? '' : ` ${v}`);
  const w = parseScene(`world hz=${b.hz} gravity=0,${G} physics=${phys}\nentity bar\n  pos 0 ${-h}${z(-h)}\n  box ${b.long} ${b.thick}${z(b.thick)}\n  rigid box density=${b.density}\n  joint ${b.kind} world ${-L} 0${b.kind === 'hinge' ? ' axis=z' : ''}\nentity far\n  pos 0 500${z(50)}\n  box 1 1 1\n  solid\n`).world as any;
  const id = w.ids.get('bar'), I = (L * L + h * h) / 3; let open = 0, gain = 0;
  for (let t = 0; t < 10 * b.hz; t++) {
    step(w);
    const p = w.get(id, 'pos'), q = w.get(id, 'quat'), v = w.get(id, 'vel'), x = p.x / ONE + L, y = p.y / ONE + h, zz = p.z / ONE + (flat ? 0 : h);
    const [a, bq, c, d] = [q.x, q.y, q.z, q.w].map((k: number) => k / ONE);
    // Where the bar's end is: its middle, less L along its own x axis.
    const ex = x - L * (1 - 2 * (bq * bq + c * c)), ey = y - L * 2 * (a * bq + c * d), ez = zz - L * 2 * (a * c - bq * d);
    open = Math.max(open, Math.sqrt(ex * ex + ey * ey + ez * ez));
    const s = ((q.sz / ONE) * Math.PI) / 180;
    gain = Math.max(gain, ((v.x / ONE) ** 2 + (v.y / ONE) ** 2 + (v.z / ONE) ** 2 + I * s * s) / 2 - G * y);
  }
  return `${(1000 * open).toPrecision(3)} mm, ${((100 * gain) / (G * L)).toPrecision(3)}%`;
}
const ROWS: [string, Partial<Bar>][] = [['as in the comparison', {}], ['ball joint', { kind: 'ball' }], ['120 ticks a second', { hz: 120 }], ['240 ticks', { hz: 240 }], ['960 ticks', { hz: 960 }],
  ['100 times as heavy', { density: 100 }], ['1 m long', { long: 1 }], ['8 m long', { long: 8 }], ['0.5 m thick', { thick: 0.5 }], ['1 m thick', { thick: 1 }], ['4 m cube', { thick: 4 }]];
const BACKENDS = ['box2d', 'box3d', 'rapier'];
for (const b of BACKENDS) await loadBackend(b);
console.log(`| one bar, 4 x 0.2 m, 60 ticks | ${BACKENDS.join(' | ')} |\n|---|---:|---:|---:|`);
for (const [name, d] of ROWS) console.log(`| ${name} | ${BACKENDS.map((p) => (p === 'box2d' && d.kind ? '-' : swing(p, { ...BASE, ...d }))).join(' | ')} |`);
// A 1 m cube hung still under its pin (the pin 1 m over its middle): how far it sags, and how that goes with gravity.
console.log(`\n| a cube hung still, sag after 5 s, mm | ${BACKENDS.join(' | ')} |\n|---|---:|---:|---:|`);
for (const [name, g, to, kind] of [['gravity 10', 10, 'world', 'hinge'], ['gravity 20', 20, 'world', 'hinge'], ['gravity 10, on a solid', 10, 'far', 'hinge'], ['gravity 10, a weld', 10, 'world', 'fixed']] as const)
  console.log(`| ${name} | ${BACKENDS.map((phys) => {
    const z = phys === 'box2d' ? '' : ' 0', w = parseScene(`world hz=60 gravity=0,${g} physics=${phys}\nentity a\n  pos 0 0${z}\n  box 1 1${z && ' 1'}\n  rigid box\n  joint ${kind} ${to} 0 -1${kind === 'hinge' ? ' axis=z' : ''}\nentity far\n  pos 0 -9${z && ' 50'}\n  box 1 1${z && ' 1'}\n  solid\n`).world as any;
    for (let t = 0; t < 300; t++) step(w);
    return ((1000 * w.get(w.ids.get('a'), 'pos').y) / ONE).toPrecision(3);
  }).join(' | ')} |`);
process.exit(0);
