// A joint holds where it was put, on every backend: a bar let go level swings for 10 s on each kind, and its end stays at its pin; and
// nothing swings higher than it was let go. On Box3D it did not until 2026-12-22: the glue made joints with no stiffness (constraintHertz 0
// over Box3D's default of 60), so a hinge opened by 102 mm in this scene and the bar gained 13.5% energy (docs/PHYS-VERSUS-2026-12-22.ko.md).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { freeLink, loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { step } from '../src/sim.ts';

const ONE = 65536, G = 10, L = 2, H = 0.1;
/** The farthest the bar's end is from where the joint has it (mm), and the most energy it has over what it began with (% of the fall). */
function swing(backend: string, joint: string): { open: number; gain: number } {
  const flat = backend === 'box2d', w = parseScene(`world hz=60 gravity=0,${G} physics=${backend}\nentity far\n  pos 0 500${flat ? '' : ' 50'}\n  box 1 1${flat ? '' : ' 1'}\n  solid\nentity bar\n  pos 0 ${-H}${flat ? '' : ` ${-H}`}\n  box ${2 * L} ${2 * H}${flat ? '' : ` ${2 * H}`}\n  rigid box\n  joint ${joint}\n`).world;
  const id = w.ids.get('bar')!, I = (L * L + H * H) / 3; let open = 0, gain = 0;
  for (let t = 0; t < 600; t++) {
    step(w);
    const p: any = w.get(id, 'pos'), q: any = w.get(id, 'quat'), v: any = w.get(id, 'vel'), [a, b, c, d] = [q.x, q.y, q.z, q.w].map((x: number) => x / ONE) as [number, number, number, number];
    // The bar's middle, less L along its own x: its end.
    const end = [p.x / ONE + L - L * (1 - 2 * (b * b + c * c)), p.y / ONE + H - L * 2 * (a * b + c * d), flat ? 0 : p.z / ONE + H - L * 2 * (a * c - b * d)];
    // (A rope is tied to the bar's middle.)
    const far = Math.hypot(end[0]!, end[1]!, end[2]!), mid = Math.hypot(p.x / ONE + L, p.y / ONE + H, flat ? 0 : p.z / ONE + H), s = ((q.sz / ONE) * Math.PI) / 180;
    // (A rope lets it come nearer; a slider lets it go along x.)
    open = Math.max(open, joint.startsWith('rope') ? mid - 3 : joint.startsWith('slider') ? Math.hypot(end[1]!, end[2]!) : far);
    gain = Math.max(gain, (((v.x / ONE) ** 2 + (v.y / ONE) ** 2 + (v.z / ONE) ** 2 + I * s * s) / 2 - G * (p.y / ONE + H)) / (G * L));
  }
  freeLink(w);
  return { open: 1000 * open, gain: 100 * gain };
}
const KINDS = ['hinge world -2 0 axis=z', 'ball world -2 0', 'fixed world -2 0', 'slider world -2 0 axis=x', 'rope world -2 0 length=3'];
for (const backend of ['box3d', 'box2d', 'rapier']) {
  const skip = backend === 'rapier' && !existsSync(fileURLToPath(new URL('../backends/rapier/node_modules', import.meta.url))) ? 'npm ci --prefix backends/rapier' : false;
  test(`${backend}: joints hold a swinging bar where they were put, and give it no energy`, { skip }, async (t) => {
    await loadBackend(backend);
    for (const joint of KINDS) {
      const { open, gain } = swing(backend, joint);
      t.diagnostic(`${joint}: open ${open.toFixed(2)} mm, energy ${gain.toFixed(2)}%`);
      assert.ok(open < 3, `${joint}: ${open.toFixed(1)} mm open`);
      assert.ok(gain < 1, `${joint}: ${gain.toFixed(1)}% energy from nowhere`);
    }
  });
}

// A rope tied to a mover that turns round in one tick, and what hangs on it whirls: on Box3D it opened by up to 9.6 mm here with no stiffness
// and by 23 with Box3D's own (the straight step of what goes round a circle; k3/box3d.patch, distance_joint.c). And a chain with a weight of
// a hundred links on its end, which has to neither open far nor fly apart.
const middle = (w: any, n: string): number[] => { const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'); return [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, (p.z + b.d / 2) / ONE]; };
const apart = (a: number[], b: number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
test('box3d: a rope on a mover that turns round in one tick keeps its length, and a chain with a heavy end holds', async (t) => {
  await loadBackend('box3d');
  const head = 'world hz=60 gravity=0,20 physics=box3d\nentity far\n  pos 0 500 50\n  box 1 1 1\n  solid\n';
  for (const v of [2, 4, 6, 8]) {
    const w = parseScene(`${head}entity m\n  pos -0.4 -0.2 -0.4\n  box 0.8 0.4 0.8\n  vel\n  pace x -2 2 ${v}\nentity b\n  pos -0.3 0.35 -0.15\n  box 0.6 0.3 0.3\n  rigid\n  joint rope m length=0.8\n`).world; let open = 0;
    for (let i = 0; i < 600; i++) { step(w); open = Math.max(open, apart(middle(w, 'm'), middle(w, 'b')) - 0.8); }
    freeLink(w);
    t.diagnostic(`rope, mover at ${v}: open ${(1000 * open).toFixed(2)} mm`);
    assert.ok(open < 0.002, `mover at ${v}: the rope is ${(1000 * open).toFixed(1)} mm longer`);
  }
  const n = 15, w = parseScene(head + Array.from({ length: n }, (_, i) => `entity l${i}\n  pos ${0.5 * i} -0.06 -0.06\n  box 0.5 0.12 0.12\n  rigid\n  joint ball ${i ? `l${i - 1}` : 'world'} -0.25 0 0\n`).join('') + `entity end\n  pos ${0.5 * n} -0.3 -0.3\n  box 0.6 0.6 0.6\n  rigid ball density=6.4\n  joint ball l${n - 1} -0.3 0 0\n`).world; let far = 0;
  for (let i = 0; i < 600; i++) { step(w); far = Math.max(far, apart(middle(w, 'end'), [0, 0, 0]) - (0.5 * n + 0.3)); }
  freeLink(w);
  t.diagnostic(`chain of ${n}, a weight of 100 links: ${(1000 * far).toFixed(0)} mm longer at most`);
  assert.ok(far < 1.2, `the chain is ${(1000 * far).toFixed(0)} mm longer`);
});
