// A scene and its mirror image go the same way. Box2D and Box3D solved the points of a contact one after the other, and which is first does
// not turn round in a mirror: a crate of bounce=0.9 went 2.2 cells thrown right and 0.9 thrown left (lab/mirror/README.ko.md).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeLink, loadBackend } from '../src/physics.ts';
import '../src/round.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

interface Body { x: number; y: number; z: number; w: number; h: number; vx: number; turn: number; say: string }
const grid = (v: number): number => Math.round(v * 256) / 256;
let at = 11; const rnd = (): number => (at = (Math.imul(at, 1103515245) + 12345) >>> 0) / 4294967296;

/** Where each body's middle is after every tick, in 1/131072, x turned round for the image (`m` -1). */
function play(on: string, bodies: Body[], m: number, ticks: number, walls: string): Int32Array {
  const deep = on === 'box3d', z = (v: number): string => (deep ? ` ${v}` : ''), n = bodies.length;
  const w = parseScene(`world hz=60 gravity=0,20 physics=${on}\nentity g\n  pos -60 0${z(-20)}\n  box 120 2${z(40)}\n  solid\n${walls}${bodies.map((b, i) => `entity b${i}\n  pos ${m * b.x - b.w / 2} ${b.y - b.h}${z(b.z - b.w / 2)}\n  box ${b.w} ${b.h}${z(b.w)}\n  rot ${m * b.turn}${deep ? ' axis=z' : ''}\n  ${b.say}\n${b.say.startsWith('solid') ? '' : `  vel ${m * b.vx} 0${z(0)}\n`}`).join('')}`).world;
  const ids = bodies.map((_, i) => w.ids.get(`b${i}`)!), out = new Int32Array(ticks * n * 2);
  for (let t = 0, k = 0; t < ticks; t++) { step(w); for (let i = 0; i < n; i++) { const p = w.get(ids[i]!, 'pos')!; out[k++] = m * (2 * (p.x as number) + bodies[i]!.w * 65536); out[k++] = 2 * (p.y as number); } }
  freeLink(w);
  return out;
}
const thrown = (shape: string, bounce: number, turn = 0): Body => { const h = grid(0.4 + 0.5 * rnd()); return { x: 0, y: -grid(0.5 + 2 * rnd()), z: 0, w: shape === 'capsule' ? h / 2 : h, h, vx: grid(1 + 4 * rnd()), turn, say: `rigid ${shape} bounce=${bounce}` }; };
/** The furthest apart that the two runs ever were, in cells. */
const apart = (a: Int32Array, b: Int32Array): number => a.reduce((far, v, i) => Math.max(far, Math.abs(v - b[i]!)), 0) / 131072;
const both = (on: string, bodies: Body[], ticks: number, walls = ''): [Int32Array, Int32Array] => [play(on, bodies, 1, ticks, walls), play(on, bodies, -1, ticks, walls)];
const HAIR = 1.5 / 65536; // fixed-point rounds a half up, on either side

for (const on of ['box2d', 'box3d']) test(`${on}: thrown left goes as thrown right`, async () => {
  await loadBackend(on); at = 11;
  for (const shape of ['box', 'capsule', 'ball']) for (const bounce of [0, 0.5, 0.9]) {
    let right = 0, left = 0, far = 0; const n = 24;
    for (let k = 0; k < n; k++) {
      const b = [thrown(shape, bounce, k % 2 || shape === 'capsule' ? grid(80 * rnd() - 40) : 0)], [a, c] = both(on, b, 300);
      right += a[a.length - 2]! / 131072 / n; left += c[c.length - 2]! / 131072 / n; far = Math.max(far, apart(a, c));
    }
    // To the bit in 2D. (Not a capsule that starts upright: which of its two sides meets the floor is a tie, and the last digit may differ.)
    // In 3D the distance from a ball to a box goes by the box's corners in turn, and the last digits differ.
    if (on === 'box2d') assert.ok(far < HAIR, `${shape} bounce=${bounce}: ${far} apart`);
    assert.ok(Math.abs(right - left) < 0.05 * Math.max(right, left), `${shape} bounce=${bounce}: right ${right.toFixed(3)}, left ${left.toFixed(3)}`);
  }
});

test('box2d: a pit of bodies, and a ball over turned pegs, are their own mirror image to the bit', async () => {
  await loadBackend('box2d'); at = 5;
  const wall = (n: string, x: number): string => `entity ${n}\n  pos ${x} -20\n  box 1 20\n  solid\n`;
  for (let k = 0; k < 6; k++) {
    const heap = Array.from({ length: 10 }, (_, i) => ({ ...thrown(['box', 'ball', 'capsule'][i % 3]!, 0.5, grid(80 * rnd() - 40)), x: grid(4 * rnd() - 2), y: -1 - i, vx: grid(6 * rnd() - 3) }));
    const [a, b] = both('box2d', heap, 240, wall('l', -5) + wall('r', 4));
    assert.ok(apart(a, b) < HAIR, `heap ${k}: ${apart(a, b)} apart`);
    const pegs = [{ ...thrown('ball', 0.9), y: -15, x: grid(2 * rnd() - 1) }, ...Array.from({ length: 10 }, (_, i) => ({ x: (i % 5) * 2 - 4 + ((i / 5) | 0), y: -11 + 4 * ((i / 5) | 0), z: 0, w: 1.25, h: 0.5, vx: 0, turn: grid(100 * rnd() - 50), say: 'solid\n  poly turned' }))];
    const [c, d] = both('box2d', pegs, 300);
    assert.ok(apart(c, d) < HAIR, `pegs ${k}: ${apart(c, d)} apart`);
  }
});
