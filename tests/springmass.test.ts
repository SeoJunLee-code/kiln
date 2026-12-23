// A spring pulls with stiff= for a unit of stretch whatever it holds, swings as fast as that and the masses say, and keeps its swing. On Box2D and
// Box3D it went by the mass of the body that carries it until 2026-12-22: a crate of 20 under a ring of 1 hung 16 low at stiff=800, not 0.75; two
// bodies swung up to 2.2 times too slowly and lost half the swing in 5 s. And a ball joint stops a body's turn about its own length, not its swing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

const ONE = 65536;
type Any = any;
const world = (phys: string, g: number, hz = 60): string => `world hz=${hz} gravity=0,${g} physics=${phys}\n${phys === 'box2d' ? '' : 'entity view\n  pos 0 -20 0\n  eye 0 -20 40\n'}`;
/** A box of 1 (0.4: `half` 0.2) with its middle at x, y. */
const box = (phys: string, name: string, x: number, y: number, density: number, joint = '', half = 0.5): string => {
  const z = phys === 'box2d' ? '' : ` ${-half}`, d = phys === 'box2d' ? '' : ` ${2 * half}`;
  return `entity ${name}\n  pos ${(x - half).toFixed(4)} ${(y - half).toFixed(4)}${z}\n  box ${2 * half} ${2 * half}${d}\n  rigid density=${density}\n${joint}`;
};
const O = (phys: string): string => (phys === 'box2d' ? '0 0' : '0 0 0');

for (const phys of ['box2d', 'box3d']) {
  test(`${phys}: a spring under a light ring holds a heavy crate as far down as its stiffness says`, async () => {
    await loadBackend(phys);
    for (const [ring, crate, stiff] of [[1, 20, 800], [1, 1, 40], [20, 1, 40]] as const) {
      const w = parseScene(world(phys, 30) + box(phys, 'ring', 0, 0, ring, `  joint ball world ${O(phys)}\n`) + box(phys, 'crate', 0, 3, crate, `  joint spring ring ${O(phys)} length=3 stiff=${stiff} damp=${Math.sqrt(stiff * crate).toFixed(2)}\n`)).world;
      for (let i = 0; i < 900; i++) step(w);
      const low = (w.get(w.ids.get('crate')!, 'pos') as Any).y / ONE - 2.5, want = (crate * 30) / stiff;
      assert.ok(Math.abs(low / want - 1) < 0.02, `ring ${ring}, crate ${crate}, stiff ${stiff}: ${low.toFixed(3)} low, not ${want}`);
      freeLink(w);
    }
  });
  // (A light ring with a stiff spring: the spring is faster than a sub-step follows, and was held to a rate that could not carry the load.)
  // Nor does it count what else is on the ring: one more rope, or two slow springs with a trinket each, shake nothing. Two fast ones without
  // damp= do, and are held; the load's own spring, which has damping, is not (it was until 2026-12-23, and let the load down up to 26 times too far).
  test(`${phys}: a stiff spring holds what hangs from its small ring by a rope`, async () => {
    await loadBackend(phys);
    for (const stiff of [800, 3000]) for (const more of ['', 'rope', 'spring', 'fast']) {
      const w = parseScene(world(phys, 30) + box(phys, 'ring', 0, 1, 1, `  joint spring world ${O(phys)} length=1 stiff=${stiff} damp=${Math.sqrt(stiff * 20).toFixed(1)}\n`.replace(O(phys), phys === 'box2d' ? '0 -1' : '0 -1 0'), 0.1) + box(phys, 'load', 0, 2.5, 20, `  joint rope ring ${O(phys)} length=1.5\n`)
        + (more ? [-3, 3].slice(more === 'rope' ? 1 : 0).map((x, i) => box(phys, `more${i}`, x, 1, 0.05, `  joint ${more === 'rope' ? more : 'spring'} ring ${O(phys)} length=3${more === 'rope' ? '' : more === 'fast' ? ' stiff=3000' : ' stiff=5 damp=1'}\n`)).join('') : '')).world;
      for (let i = 0; i < 900; i++) step(w);
      const low = (w.get(w.ids.get('ring')!, 'pos') as Any).y / ONE - 0.9, want = ((20 + (more ? more === 'rope' ? 0.05 : 0.1 : 0) + (phys === 'box2d' ? 0.04 : 0.008)) * 30) / stiff;
      assert.ok(Math.abs(low / want - 1) < 0.03, `stiff ${stiff}, with ${more || 'nothing'} more: ${low.toFixed(3)} low, not ${want.toFixed(3)}`);
      freeLink(w);
    }
  });
  test(`${phys}: two bodies on a spring swing at the rate of their masses, and go on swinging`, async () => {
    await loadBackend(phys);
    for (const d of [0.25, 1, 4]) {
      const w = parseScene(world(phys, 0) + box(phys, 'a', 0, 0, 1) + box(phys, 'b', 3, 0, d, `  joint spring a ${O(phys)} length=2.5 stiff=20\n`)).world, x: number[] = [];
      for (let i = 0; i < 600; i++) { step(w); x.push(((w.get(w.ids.get('b')!, 'pos') as Any).x - (w.get(w.ids.get('a')!, 'pos') as Any).x) / ONE - 2.5); }
      const up: number[] = []; x.forEach((v, i) => { if (i && x[i - 1]! < 0 && v >= 0) up.push(i - v / (v - x[i - 1]!)); });
      const period = (up.at(-1)! - up[0]!) / (up.length - 1) / 60, want = 2 * Math.PI * Math.sqrt(d / (1 + d) / 20), left = Math.max(...x.slice(-120)) / 0.5;
      assert.ok(Math.abs(period / want - 1) < 0.01, `1 to ${d}: ${period.toFixed(4)} s, not ${want.toFixed(4)}`);
      assert.ok(left > 0.95 && left < 1.01, `1 to ${d}: ${left.toFixed(3)} of the swing is left after 10 s`);
      freeLink(w);
    }
  });
  test(`${phys}: stiff springs on one light body gain no energy, at 30 ticks a second`, async () => {
    await loadBackend(phys);
    const K = 5000, n = 9, far = 3.4; let t = world(phys, 0, 30) + box(phys, 'hub', 0, 0, 0.1, '', 0.2);
    for (let i = 0; i < n; i++) t += box(phys, `b${i}`, far * Math.cos((2 * Math.PI * i) / n) * (1 + 0.02 * i), far * Math.sin((2 * Math.PI * i) / n), [0.06, 1, 18][i % 3]!, `  joint spring hub ${O(phys)} length=3 stiff=${K}\n`, 0.2);
    const w = parseScene(t).world, m = (i: number): number => [0.06, 1, 18][i % 3]! * (phys === 'box2d' ? 0.16 : 0.064);
    const energy = (): number => { let e = 0; const h = w.get(w.ids.get('hub')!, 'pos') as Any; for (let i = 0; i < n; i++) { const p = w.get(w.ids.get(`b${i}`)!, 'pos') as Any, v = (w.get(w.ids.get(`b${i}`)!, 'vel') ?? { x: 0, y: 0 }) as Any; e += (m(i) * (v.x ** 2 + v.y ** 2 + (v.z ?? 0) ** 2)) / 2 / ONE ** 2 + (K * (Math.hypot(p.x - h.x, p.y - h.y, (p.z ?? 0) - (h.z ?? 0)) / ONE - 3) ** 2) / 2; } return e; };
    const start = energy(); let most = 0;
    for (let i = 0; i < 300; i++) { step(w); most = Math.max(most, energy()); }
    assert.ok(most < 1.1 * start, `${(most / start).toFixed(2)} of the energy it began with`);
    freeLink(w);
  });
}

test('box3d: a ball joint stops a bar turning about its own length, on a hinge along it it turns on', async () => {
  await loadBackend('box3d');
  const spin = (joint: string): number => {
    const w = parseScene(`${world('box3d', 0)}entity bar\n  pos 0 0 0\n  box 1 0.2 0.2\n  rigid\n  joint ${joint}\n`).world, id = w.ids.get('bar')!;
    step(w); (w.get(id, 'quat') as Any).sx = 600 * ONE;
    for (let i = 0; i < 300; i++) step(w);
    const left = (w.get(id, 'quat') as Any).sx / ONE; freeLink(w); return left;
  };
  const ball = spin('ball world -0.5 0 0'), hinge = spin('hinge world -0.5 0 0 axis=x');
  assert.ok(Math.abs(ball) < 10, `on a ball: ${ball.toFixed(1)} degrees a second left of 600`);
  assert.ok(hinge > 590, `on a hinge along it: ${hinge.toFixed(1)} left of 600`);
});
