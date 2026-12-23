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
// and by 23 with Box3D's own (the straight step of what goes round a circle; k3/box3d.patch, distance_joint.c).
const middle = (w: any, n: string): number[] => { const id = w.ids.get(n), p = w.get(id, 'pos'), b = w.get(id, 'box'); return [(p.x + b.w / 2) / ONE, (p.y + b.h / 2) / ONE, (p.z + b.d / 2) / ONE]; };
const apart = (a: number[], b: number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
test('box3d: a rope on a mover that turns round in one tick keeps its length', async (t) => {
  await loadBackend('box3d');
  const head = 'world hz=60 gravity=0,20 physics=box3d\nentity far\n  pos 0 500 50\n  box 1 1 1\n  solid\n';
  for (const v of [2, 4, 6, 8]) {
    const w = parseScene(`${head}entity m\n  pos -0.4 -0.2 -0.4\n  box 0.8 0.4 0.8\n  vel\n  pace x -2 2 ${v}\nentity b\n  pos -0.3 0.35 -0.15\n  box 0.6 0.3 0.3\n  rigid\n  joint rope m length=0.8\n`).world; let open = 0;
    for (let i = 0; i < 600; i++) { step(w); open = Math.max(open, apart(middle(w, 'm'), middle(w, 'b')) - 0.8); }
    freeLink(w);
    t.diagnostic(`rope, mover at ${v}: open ${(1000 * open).toFixed(2)} mm`);
    assert.ok(open < 0.002, `mover at ${v}: the rope is ${(1000 * open).toFixed(1)} mm longer`);
  }
});

// A taut chain's light links swing across the pull faster than a sub-step follows when they are short, gravity strong and the end heavy, and
// the chain then flew apart (review of #399: 22 of 36 such chains; ropes ended in states that were no numbers). k3/box3d.patch, joint.c
// b3SteadyInertia.
test('box3d: chains of short links with an end of 100 links\' weight hold, at 30, 60 and 120 ticks a second', async (t) => {
  await loadBackend('box3d');
  const N = 15, state = new Float64Array(13);
  for (const hz of [30, 60, 120]) for (const kind of ['ball', 'hinge', 'rope']) for (const [L, g] of [[0.5, 20], [0.3, 30], [0.2, 30]] as const) {
    const h = [0.475 * L, 0.15 * L, 0.15 * L], R = 0.45 * L, rope = kind === 'rope';
    let s = `world hz=${hz} gravity=0,${g} physics=box3d\nentity far\n  pos 0 500 50\n  box 1 1 1\n  solid\n`;
    for (let i = 0; i <= N; i++) {
      const b = i < N ? h : [R, R, R], x = (i + 0.5) * L;
      s += `entity c${i}\n  pos ${b.map((k, a) => (a ? 0 : x) - k).join(' ')}\n  box ${b.map((k) => 2 * k).join(' ')}\n  rigid density=${i < N ? 1 : (100 * h[0]! * h[1]! * h[2]!) / R ** 3}\n`;
      s += `  joint ${kind} ${i ? `c${i - 1}` : 'world'} ${rope && i ? '' : `${-L / 2} 0 0`}${kind === 'hinge' ? ' axis=z' : ''}${rope && i ? `length=${L}` : ''}\n`;
    }
    const w = parseScene(s).world; let open = 0;
    for (let i = 0; i < 10 * hz; i++) {
      step(w);
      for (let k = 0; k <= N; k++) { w.link!.world.read(w.ids.get(`c${k}`)!, state); assert.ok(state.every(Number.isFinite), `${kind}, link ${L}, ${hz} ticks: no number at tick ${i}`); }
      open = Math.max(open, apart(middle(w, `c${N}`), [0, 0, 0]) - (N + 0.5) * L);
    }
    freeLink(w);
    t.diagnostic(`${hz} ticks, ${kind}, link ${L}, gravity ${g}: ${(100 * open / (N * L)).toFixed(0)}% longer at most`);
    assert.ok(open < (hz === 30 ? 1.6 : hz === 60 ? 0.5 : 0.2) * N * L, `${kind}, link ${L}, ${hz} ticks: ${open.toFixed(1)} longer`);
  }
});

// A double pendulum of small boxes on hinges far outside them. A taut link that turns too fast for a sub-step is given more inertia; given to these,
// which held without, it swung them ever higher (on Box2D up to 23 times the energy, before that was merged; on Box3D 1 in 8 of them at 30 ticks).
for (const backend of ['box3d', 'box2d']) test(`${backend}: a double pendulum on long arms gains no energy in 40 s`, async () => {
  await loadBackend(backend);
  const flat = backend === 'box2d', z = (v: number): string => (flat ? '' : ` ${v}`), s = 0.15, g = 20;
  for (const hz of [30, 60]) for (const [arm, m2, up] of [[1, 1, 0.3], [1.6, 1, 0.9], [2.2, 1, 0.6], [1.3, 0.3, 1.1]] as const) {
    const at = [1, 2].map((k) => [k * arm * Math.cos(up), -k * arm * Math.sin(up)]) as [number, number][], out = (1.0 * arm) / 1;
    let t = `world hz=${hz} gravity=0,${g} physics=${backend}\nentity far\n  pos 0 500${z(50)}\n  box 1 1${z(1)}\n  solid\n`;
    at.forEach(([x, y], i) => { t += `entity b${i}\n  pos ${(x - s).toFixed(4)} ${(y - s).toFixed(4)}${z(-s)}\n  box 0.3 0.3${z(0.3)}\n  rigid density=${i ? m2 : 1}\n  joint hinge ${i ? 'b0' : 'world'} ${(-out * Math.cos(up)).toFixed(4)} ${(out * Math.sin(up)).toFixed(4)}${z(0)} axis=z\n`; });
    const w = parseScene(t).world, m = [1, m2], I = (2 * s * s) / 3;
    const energy = (): number => m.reduce((e, mass, i) => { const id = w.ids.get(`b${i}`)!, p: any = w.get(id, 'pos'), v: any = w.get(id, 'vel') ?? { x: 0, y: 0 }, q: any = w.get(id, 'quat'), turn = (((q?.sz ?? 0) / ONE) * Math.PI) / 180; return e + mass * (((v.x / ONE) ** 2 + (v.y / ONE) ** 2 + I * turn * turn) / 2 - g * ((p.y / ONE + s) - 2 * arm)); }, 0);
    const first = energy(); let most = 0;
    for (let k = 0; k < 40 * hz; k++) { step(w); most = Math.max(most, energy()); }
    freeLink(w);
    assert.ok(most < 1.05 * first, `${hz} ticks, arm ${arm}, mass ${m2}: ${(most / first).toFixed(2)} of its energy`);
  }
});

// Each body: its middle, side, mass and hinge. The hinge is outside both boxes it joins, so what swings is the box's mass on a long arm, slow for the
// pull on it, however little the box itself resists turning: given more inertia for that alone, these gained 3 to 170 times what their weight can give.
test('box3d: a bar that swings from a ball joint at one end does not take to spinning about its own length', async (t) => {
  if (!existsSync(fileURLToPath(new URL('../backends/box3d/kbox3d.wasm', import.meta.url)))) return t.skip('the box3d backend is not installed');
  await loadBackend('box3d');
  // The joint pushed a bar by the inertia it had as the step began: of 24 bars 2, 4 and 9 (4, 8 and 16 sub-steps) came
  // to turn over four times as fast as a fall makes them swing, up to 13 times. Now 2.4 at most: so thin a bar needs next to no energy for that.
  let seed = 5; const r = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296, f = (v: number): string => v.toFixed(4);
  for (const substeps of [4, 8, 16]) for (let k = 0; k < 24; k++) {
    const long = 0.6 + 1.3 * r(), thick = long * (0.1 + 0.1 * r()), g = 10 + 20 * r(), way = 6.28 * r();
    const w = parseScene(`world hz=${k % 2 ? 60 : 120} gravity=0,${f(g)} substeps=${substeps} physics=box3d\nentity view\n  pos 0 -20 0\n  eye 0 -20 40\nentity bar\n  pos ${f((Math.cos(way) * long - long) / 2)} ${f(-thick / 2)} ${f((-Math.sin(way) * long - thick) / 2)}\n  box ${f(long)} ${f(thick)} ${f(thick)}\n  quat 0 ${f(Math.sin(way / 2))} 0 ${f(Math.cos(way / 2))}\n  rigid\n  vel ${f(4 * r() - 2)} 0 ${f(4 * r() - 2)}\n  joint ball world ${f(-long / 2)} 0 0\n`).world, id = w.ids.get('bar')!;
    let most = 0;
    for (let i = 0; i < (k % 2 ? 900 : 1800); i++) { step(w); const q: any = w.get(id, 'quat'); most = Math.max(most, (Math.hypot(q.sx, q.sy, q.sz) / ONE) * (Math.PI / 180)); }
    freeLink(w);
    // (Level to upright a bar held at its end turns at the root of 3 g / long; it was given up to 2.8 sideways.)
    const fall = Math.sqrt((3 * g) / long + (4.3 / long) ** 2);
    assert.ok(most < 4 * fall, `substeps ${substeps}, bar ${k} (${f(long)} by ${f(thick)}): ${most.toFixed(1)} rad/s, ${(most / fall).toFixed(1)} times what the fall gives it`);
  }
});

test('box2d: chains whose hinges lie outside both boxes gain no energy in 30 s', async () => {
  await loadBackend('box2d');
  for (const [g, bodies] of [
    [26.18, [[1.14, 4.4, 0.17, 1.41, 0, 0], [4.55, 7.69, 0.95, 0.95, 4.13, 7.29], [2.93, 11.45, 0.87, 1.01, 3.42, 10.33]]],
    [22.55, [[0.98, 3.07, 0.56, 0.32, 0, 0], [-2.05, 6.81, 0.43, 1.78, -1.65, 6.31], [-4.25, 7.52, 0.55, 1.74, -4.16, 7.49], [-8.05, 10.38, 0.99, 0.2, -7.62, 10.06], [-9.65, 14.64, 0.2, 1.39, -9.49, 14.22]]],
    [22.06, [[1.83, 2.22, 0.65, 1, 0, 0], [-1.85, 3.39, 0.24, 1, -0.39, 2.92], [-2.63, 8.07, 0.83, 1, -2.61, 7.99], [-0.53, 10.33, 0.75, 1, -1.31, 9.49], [-2.32, 13.75, 0.27, 1, -1.11, 11.43]]],
  ] as [number, number[][]][]) {
    const w = parseScene(`world gravity=0,${g} physics=box2d\n${bodies.map(([x, y, s, m, px, py], i) => `entity b${i}\n  pos ${(x! - s! / 2).toFixed(4)} ${(y! - s! / 2).toFixed(4)}\n  box ${s} ${s}\n  rigid density=${(m! / s! / s!).toFixed(4)}\n  joint hinge ${i ? `b${i - 1}` : 'world'} ${(px! - x!).toFixed(4)} ${(py! - y!).toFixed(4)}\n`).join('')}`).world;
    const at = new Float64Array(13), link = (): any => w.link;
    // From where it hangs level with the first hinge; what its weight could give it at most is the scale.
    const energy = (): number => bodies.reduce((e, [, , s, m], i) => { link().world.read(w.ids.get(`b${i}`)!, at); return e + (m! * (at[7]! ** 2 + at[8]! ** 2 + ((s! * s!) / 6) * at[12]! ** 2)) / 2 - m! * g * at[1]!; }, 0);
    const scale = bodies.reduce((a, b) => a + b[3]!, 0) * g * Math.max(...bodies.map(([x, y]) => Math.hypot(x!, y!)));
    step(w);
    const first = energy(); let most = 0;
    for (let k = 0; k < 1800; k++) { step(w); most = Math.max(most, (energy() - first) / scale); }
    freeLink(w);
    assert.ok(most < 0.05, `${bodies.length} boxes: gained ${most.toFixed(2)} of what their weight can give`);
  }
});
