// Characters: only what has one right answer, with the same step height and slope limit given to both.
//   node bench/physversus/walkers.ts [--root KILN_CHECKOUT]     (needs setup.sh)
// Unity 2D has no character of its own in what we could read, so this is 3D only.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const opt = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const root = opt('root', fileURLToPath(new URL('../..', import.meta.url))), at = (p: string): Promise<any> => import(pathToFileURL(`${root}/${p}`).href), here = fileURLToPath(new URL('.', import.meta.url));
const { parseScene } = await at('src/scene.ts'), { step } = await at('src/sim.ts'), { loadBackend } = await at('src/physics.ts'); await at('src/round.ts');
await loadBackend('box3d');
const RAD = Math.PI / 180, SPEED = 3, STEP = 0.3, LIMIT = 45, W = 0.3, H = 1.8, n = (x: number): string => String(+x.toFixed(6));
interface Box { kind: 0 | 1 | 2; half: number[]; at: number[]; turn?: number; v?: number }
/** go: for each tick, which way along x and z. */
interface Walk { boxes: Box[]; start: number[]; go: [number, number][] }
type Row = [number, number, number, number]; // the foot's middle, and the deck's x
const line = (ticks: number, x: number, z = 0): [number, number][] => Array.from({ length: ticks }, () => [x, z]);

function kiln(s: Walk): Row[] {
  const out = ['world hz=60 gravity=0,10 physics=box3d'];
  s.boxes.forEach((b, i) => {
    out.push(`entity b${i}`, `  pos ${n(b.at[0] - b.half[0])} ${n(-b.at[1] - b.half[1])} ${n(b.at[2] - b.half[2])}`, `  box ${b.half.map((h) => n(2 * h)).join(' ')}`);
    if (b.turn) out.push(`  rot ${n(-b.turn)}`);
    if (b.kind === 2) out.push('  vel', `  pace x ${n(b.at[0] - b.half[0])} 1000 ${n(b.v!)}`);
    out.push(b.kind === 1 ? '  rigid box' : '  solid');
  });
  out.push('entity hero', `  pos ${n(s.start[0] - W)} ${n(-s.start[1] - H)} ${n(s.start[2] - W)}`, `  box ${2 * W} ${H} ${2 * W}`, '  vel', `  body step=${STEP}`, `  ctrl ${SPEED} 0 xz`, 'entity deep', '  pos 0 500 50', '  box 1 1 1', '  solid');
  const w = parseScene(out.join('\n') + '\n').world, id = w.ids.get('hero'), deck = s.boxes.findIndex((b) => b.kind === 2), rows: Row[] = [];
  for (const [x, z] of s.go) {
    for (const [k, on] of [['right', x > 0], ['left', x < 0], ['down', z > 0], ['up', z < 0]] as const) on ? w.pressed.add(k) : w.pressed.delete(k);
    step(w);
    const p = w.get(id, 'pos'), d = deck < 0 ? 0 : w.get(w.ids.get(`b${deck}`), 'pos').x / 65536 + s.boxes[deck].half[0];
    rows.push([p.x / 65536 + W, -(p.y / 65536 + H), p.z / 65536 + W, d]);
  }
  return rows;
}
const cct = (shape: string, skin: number) => (s: Walk): Row[] => {
  const f = `${here}.deps/walk.txt`, go = s.go.map(([x, z]) => { const l = Math.hypot(x, z) || 1; return `${(SPEED * x) / l} ${(SPEED * z) / l}`; });
  writeFileSync(f, `${s.go.length} ${s.boxes.length} ${STEP} ${LIMIT * RAD} ${s.start.join(' ')}\n${s.boxes.map((b) => [b.kind, ...b.half, ...b.at, (b.turn ?? 0) * RAD, b.v ?? 0].join(' ')).join('\n')}\n${go.join('\n')}\n`);
  return execFileSync(`${here}.deps/walkers`, [f, shape, String(skin)], { encoding: 'utf8', maxBuffer: 1 << 26 }).trim().split('\n').map((l) => l.split(' ').map(Number) as Row);
};
const floor: Box = { kind: 0, half: [40, 0.5, 40], at: [0, -0.5, 0] };
const ramp = (deg: number, long = 12): Box => { const a = deg * RAD; return { kind: 0, half: [long / 2, 0.5, 3], at: [2 + (long / 2) * Math.cos(a) + 0.5 * Math.sin(a), (long / 2) * Math.sin(a) - 0.5 * Math.cos(a), 0], turn: deg }; };
const max = (a: number[]): number => Math.max(...a), span = (a: number[]): number => max(a) - Math.min(...a);

function measure(run: (s: Walk) => Row[]): Record<string, number> {
  const e: Record<string, number> = {};
  const flat = run({ boxes: [floor], start: [0, 0, 0], go: line(120, 1) });
  e['walk 2 s on the flat, off by mm'] = 1000 * Math.abs(flat[119][0] - 6);
  // Ledges of 20 to 70 cm: the highest climbed against the 30 cm asked for.
  let top = 0;
  for (let h = 20; h <= 70; h++) { const r = run({ boxes: [floor, { kind: 0, half: [3, h / 200, 3], at: [5, h / 200, 0] }], start: [0, 0, 0], go: line(90, 1) })[89]; if (r[1] > h / 100 - 0.05 && r[0] > 2.5) top = h; }
  e[`highest ledge climbed, off ${100 * STEP} cm by cm`] = Math.abs(top - 100 * STEP);
  const up = run({ boxes: [floor, ramp(30)], start: [0, 0, 0], go: [...line(180, 1), ...line(180, 0), ...line(60, -1)] }), under = (r: Row): number => r[1] - (r[0] - 2) * Math.tan(30 * RAD);
  e['30 degree slope: climbed, 0 yes 1 no'] = max(up.slice(0, 180).map((r) => r[1])) > 2 ? 0 : 1;
  e['30 degree slope: slid while standing 3 s, mm'] = 1000 * Math.hypot(up[359][0] - up[185][0], up[359][1] - up[185][1]);
  e['30 degree slope: hops going down, mm'] = 1000 * span(up.slice(370, 420).map(under));
  const ride = run({ boxes: [{ kind: 2, half: [3, 0.5, 3], at: [0, -0.5, 0], v: 2 }], start: [0, 0, 0], go: line(240, 0) });
  e['carried by a deck, left behind from second 1 to 4, mm'] = 1000 * Math.abs(ride[239][0] - ride[239][3] - ride[59][0] + ride[59][3]);
  for (const [name, gap] of [['touching', 0], ['2 cm apart', 0.02]] as const) {
    const row: Box[] = Array.from({ length: 14 }, (_, i) => ({ kind: 1, half: [0.5, 0.5, 0.5], at: [2.5 + gap + i * (1 + gap), 0.5, 0] }));
    const r = run({ boxes: [floor, { kind: 0, half: [2, 0.5, 2], at: [0, 0.5, 0] }, ...row], start: [0, 1, 0], go: [...line(60, 0), ...line(240, 1)] });
    e[`row of crates ${name}: short of 12 m, mm`] = 1000 * Math.abs(12 - (r[299][0] - r[59][0]));
    e[`row of crates ${name}: up and down, mm`] = 1000 * span(r.slice(60, 300).map((x) => x[1]));
  }
  // A wall of 1 m boxes along x, walked into slantwise, then the corner where it ends.
  const wall: Box[] = Array.from({ length: 14 }, (_, i) => ({ kind: 0, half: [0.5, 1.5, 0.5], at: [i - 1.5, 1.5, 1.5] }));
  const along = run({ boxes: [floor, ...wall], start: [0, 0, 0.5], go: line(240, 1, 1) }), late = along.slice(60, 240);
  e['along a wall of boxes, slantwise: held up, mm'] = 1000 * Math.abs((3 / Math.SQRT2) * 3 - (late[179][0] - late[0][0]) * (180 / 179));
  e['along a wall of boxes: shakes, mm'] = 1000 * span(late.map((r) => r[2]));
  const nook = run({ boxes: [floor, ...wall.slice(0, 5), { kind: 0, half: [0.5, 1.5, 3], at: [3.5, 1.5, -1] }], start: [0, 0, 0.5], go: line(300, 1, 1) }).slice(240);
  e['pressed into a corner 1 s: shakes, mm'] = 1000 * max([0, 1, 2].map((k) => span(nook.map((r) => r[k]))));
  return e;
}
const SIDES: [string, (s: Walk) => Row[]][] = [['Kiln 3D', kiln], ['PhysX capsule, skin 0.03 (what Unity advises)', cct('capsule', 0.03)], ['PhysX capsule, skin 0.1 (the SDK as it comes)', cct('capsule', 0.1)], ['PhysX box, skin 0.03 (reference: Kiln\'s shape)', cct('box', 0.03)]];
const got = SIDES.map(([, f]) => measure(f));
console.log(`| character, step ${STEP} m, slope limit ${LIMIT} | ${SIDES.map((x) => x[0]).join(' | ')} |\n|---|${SIDES.map(() => '---:|').join('')}`);
for (const k of Object.keys(got[0])) console.log(`| ${k} | ${got.map((e) => (Math.abs(e[k]) < 5e-4 ? '0' : String(+e[k].toPrecision(3)))).join(' | ')} |`);
process.exit(0);
