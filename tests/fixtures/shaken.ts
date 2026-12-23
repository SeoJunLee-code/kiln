// A physics scene run in a build whose memory is a plain one, with that memory made anew after every call into the module: each
// ArrayBuffer taken before a call is empty after it, as when the memory grows in the middle of a tick. Whoever keeps an array
// over a call then reads nothing, and the hash says so.
//   SHAKE=1 KILN_BOX3D_BUILD=alone node tests/fixtures/shaken.ts box3d        SHAKE=1 KILN_BOX2D_BUILD=compat node tests/fixtures/shaken.ts box2d
// Without SHAKE it is the plain run to compare with. Bodies of every shape and joints of every kind, a hero and a lift; what stands
// for a script here writes speeds to six bodies in ten every 20 ticks, turns one and puts one elsewhere, as a game's may.
import { loadBackend, restoreLink, saveLink } from '../../src/physics.ts';
import '../../src/round.ts';
import { parseScene } from '../../src/scene.ts';
import { hash, step } from '../../src/sim.ts';
import { cloneWorld } from '../../src/solve.ts';

const backend = process.argv[2] as string, deep = backend === 'box3d', z = (v: number): string => deep ? ` ${v}` : '';
if (process.env.SHAKE) {
  const make = WebAssembly.instantiate as unknown as (m: WebAssembly.Module, i: Record<string, Record<string, unknown>>) => Promise<WebAssembly.Instance>;
  (WebAssembly as { instantiate: unknown }).instantiate = async (module: WebAssembly.Module, imports: Record<string, Record<string, unknown>>) => {
    const inst = await make(module, imports), memory = Object.values(imports).flatMap((o) => Object.values(o)).find((v) => v instanceof WebAssembly.Memory) as WebAssembly.Memory;
    let calls = 0;
    // Box2D's host asks for the size of the memory and makes its arrays anew when that changed: there it grows, by a page now and then.
    const shake = (): void => { if (backend === 'box3d') memory.grow(0); else if (++calls % 2 === 0 && memory.buffer.byteLength < 2 ** 27) memory.grow(1); };
    const exports = Object.fromEntries(Object.entries(inst.exports).map(([k, f]) => [k, typeof f !== 'function' || k === 'kb_pages' ? f : (...a: unknown[]) => { const r = (f as (...a: unknown[]) => unknown)(...a); shake(); return r; }]));
    return { exports };
  };
}
let text = `world hz=60 gravity=0,30 physics=${backend}\n${deep ? 'entity eye\n  pos 0 -20 -40\n  eye 0 0 0\n' : ''}entity floor\n  pos -2 0${z(-2)}\n  box ${deep ? 20 : 80} 1${z(20)}\n  solid\n`
  + `entity hero\n  pos 2 -3.2${z(2)}\n  box 1 1${z(1)}\n  vel\n  body\n  ctrl 5 9${deep ? ' xz' : ''}\nentity lift\n  pos ${deep ? 6 : 70} -1${z(6)}\n  box 3 0.4${z(3)}\n  solid\n  vel\n  pace y -4 -1 2\n`;
const wide = deep ? 10 : 60, layer = deep ? 100 : 60;
for (let i = 0; i < 120; i++) text += `entity r${i}\n  pos ${((i % wide) * 1.3).toFixed(2)} ${(-1.5 - Math.floor(i / layer) * 1.2).toFixed(2)}${z((Math.floor(i / 10) % 10) * 1.3)}\n  box 1 0.9${z(1)}\n  rigid ${['box', 'ball', 'capsule', 'cylinder', 'cone'][i % 5]}\n`;
const JOINTS = [['ball', ''], ['hinge', ' axis=z motor=90 power=5'], ['slider', ' axis=x min=-1 max=1'], ['fixed', ''], ['rope', ''], ['spring', ' stiff=40 damp=2']];
for (let i = 0; i < 24; i++) text += `entity j${i}\n  pos ${(i % 6) * 2} ${-9 - Math.floor(i / 6) * 1.5}${z(4)}\n  box 0.8 0.5${z(0.5)}\n  rigid\n  joint ${JOINTS[i % 6]![0]} ${i < 6 ? 'world' : `j${i - 6}`} 0 -0.7${z(0)}${JOINTS[i % 6]![1]} break=400\n`;
// A lift with two crates on it; a walker that goes through what is tagged `mist` and pushes a crate against a wall; `mist` that meets no other `mist`.
const far = deep ? -1 : 84;
text += `entity plate\n  pos ${far} -2${z(-1)}\n  box 3 0.4${z(1.5)}\n  vel\n  pace y -6 -2 3\nentity wall\n  pos ${far + 9} -3${z(-2)}\n  box 1 3${z(3)}\n  solid\nentity walker\n  pos ${far + 4} -1.2${z(-1)}\n  box 1 1.1${z(1)}\n  vel\n  body\n  pace x ${far + 4} ${far + 8} 3\n  pass #mist\n`;
if (!deep) text += `entity ground\n  pos ${far - 1} 0\n  box 14 1\n  solid\n`;
for (const [i, x, y] of [[0, 0.2, -3.2], [1, 1.6, -3.2], [2, 6.5, -1], [3, 5.6, -1]] as const) text += `entity c${i}\n  pos ${(far + x).toFixed(2)} ${y}${z(-0.9)}\n  box 0.9 0.9${z(0.9)}\n  rigid\n`;
// In 3D a floor of tiles too, whose skin is made in the module: its cells are given in an array, and some break and are built again below.
if (deep) { text += `entity yard\n  pos 24 0 -2\n  tiles plane=xz solid=# size=1 depth=1\n${`    ${'#'.repeat(12)}\n`.repeat(12)}`; for (let i = 0; i < 9; i++) text += `entity y${i}\n  pos ${25 + (i % 3) * 3} ${-1.4 - i * 0.2} ${Math.floor(i / 3) * 3}\n  box 0.9 0.9 0.9\n  rigid ${i % 2 ? 'ball' : 'box'}\n`; }
for (let i = 0; i < 6; i++) text += `entity m${i}\n  pos ${(far + 5 + i * 0.4).toFixed(2)} ${-3 - i}${z(-0.9)}\n  box 0.8 0.8${z(0.8)}\n  rigid ball\n  tag mist\n  pass #mist\n`;
await loadBackend(backend, 'shaken', text);
const w = parseScene(text).world;
for (let t = 1; t <= 200; t++) {
  if (t % 20 === 0) {
    const ids = [...w.query('rigid')];
    for (const id of ids) {
      if ((id * 7 + t) % 10 > 5) continue;
      const v = w.get(id, 'vel')!;
      v.y = -(3 + ((id * 5 + t) % 7)) * 65536; v.x = (((id * 3 + t) % 5) - 2) * 40000;
    }
    const p = w.get(ids[t % ids.length], 'pos')!; p.x = (p.x as number) + 20000;
    const q = w.get(ids[(t * 3) % ids.length], 'quat'); if (q) q.sz = 3 * 65536;
  }
  if (deep && t % 25 === 0) { const m = w.get(w.ids.get('yard')!, 'tiles')!, rows = m.rows.split('\n'), k = (t / 25) % 12; rows[k] = rows[k]!.includes('.') ? '#'.repeat(12) : '####.##.####'; m.rows = rows.join('\n'); }
  step(w);
}
// And once more from a saved state.
const copy = cloneWorld(w), saved = saveLink(w);
restoreLink(copy, saved);
for (let t = 0; t < 30; t++) { step(w); step(copy); }
console.log(hash(w), hash(copy));
