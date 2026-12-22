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
