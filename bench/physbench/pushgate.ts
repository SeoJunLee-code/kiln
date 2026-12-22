// What a rigid body does to a mover it runs into, presses on, lies on or rides, on every backend, beside what the engine's own
// rule says (src/rigid.ts `advance`, `pressed`: the two share a blow by their weights, the mover's being its box's volume).
//   node bench/physbench/pushgate.ts [--root CHECKOUT] [--backends rapier,box2d,box3d]     exit 1 when a case is off
//
// thrown: no gravity, a body of mass m at v runs into a hero of volume 1 that stands free. Every tick in touch the body keeps
//   m / (1 + m) of its speed and the hero goes as far, so the hero goes v * m / 60 in all (the sum of the series).
// on a floor: the same with gravity and friction: the way of the blow, and no further than the free case.
// force: a body pushed by a force F, no gravity, for a second. What the body gains in a tick, F / m / 60, is shared the same way, and
//   once the two go on together the hero goes at (F / 60) * m / (1 + m) / ... : held to going that way and to never being passed.
// load: a crate on the hero's head, on a floor: neither moves. plate: a pacing plate with a crate on it against the same empty.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const argv = process.argv.slice(2), opt = (k: string, or: string): string => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1]! : or; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url))))).href.replace(/\/?$/, '/');
const { parseScene } = await import(`${root}src/scene.ts`), { step } = await import(`${root}src/sim.ts`), { freeLink, loadBackend } = await import(`${root}src/physics.ts`);
const ONE = 65536;
type Row = { name: string; want: string; got: number[]; ok: (x: number[]) => boolean };
let bad = 0;
const f3 = (x: number): string => (Math.abs(x) < 0.0005 ? 0 : x).toFixed(3);

for (const be of opt('--backends', 'rapier,box2d,box3d').split(',')) {
  await loadBackend(be);
  const flat = be === 'box2d', z = flat ? '' : ' 0', d = flat ? '' : ' 1', zero = flat ? '' : ' 0';
  const view = flat ? '' : 'entity view\n  pos 0 -5 0\n  eye 0 -5 20\n';
  /** Plays a scene and gives, per tick, where the named entities are (x, y of the corner). */
  const play = (g: number, text: string, ticks: number, names: string[], each?: (w: any, t: number) => void): number[][] => {
    const w = parseScene(`world hz=60 gravity=0,${g} physics=${be}\n${view}${text}`).world, ids = names.map((n) => w.ids.get(n));
    for (let t = 1; t <= ticks; t++) { step(w); each?.(w, t); }
    const out = ids.map((id: number) => { const p = w.get(id, 'pos'); return [p.x / ONE, p.y / ONE]; });
    freeLink(w);
    return out;
  };
  const FLOOR = `entity floor\n  pos -30 0${flat ? '' : ' -5'}\n  box 60 1${flat ? '' : ' 10'}\n  solid\n`;
  const HERO = `entity hero\n  pos 0 -1${z}\n  box 1 1${d}\n  vel\n  body\n`;
  // Every body has the mass asked for: a box of 1 has its density's, a ball less (pi / 6 of it).
  const thrown = (shape: string, m: number, v: number, x: number): string => `entity b\n  pos ${x} -1${z}\n  box 1 1${d}\n  vel ${v} 0${zero}\n  rigid ${shape} density=${shape === 'ball' ? (m * 6) / Math.PI : m} friction=0\n`;
  const rows: Row[] = [];
  for (const shape of ['box', 'ball']) for (const m of [0.25, 1, 4]) for (const v of [3, 6, 12]) {
    const want = (v * m) / 60, side = v / 30 + 1.2;
    const [h] = play(0, HERO + thrown(shape, m, v, -side), 240, ['hero']);
    const [g] = play(0, HERO + thrown(shape, m, -v, side), 240, ['hero']);
    const [k] = play(30, FLOOR + HERO + thrown(shape, m, v, -side), 240, ['hero']);
    // The blow may be told over two ticks and rounds to 1/65536 each: a fifth, and a hundredth, off is still the rule.
    rows.push({ name: `thrown ${shape} m=${m} v=${v}: from the left, from the right, on a floor`, want: `${f3(want)}, ${f3(-want)}, 0 to ${f3(want)}`, got: [h![0]!, g![0]!, k![0]!],
      ok: ([a, b, c]) => Math.abs(a! - want) <= 0.2 * want + 0.01 && Math.abs(b! + want) <= 0.2 * want + 0.01 && c! > 0 && c! <= 1.2 * want + 0.01 });
  }
  for (const m of [0.5, 4]) {
    let inside = 0;
    const [h, b] = play(0, HERO + `entity b\n  pos -1.1 -1${z}\n  box 1 1${d}\n  rigid box density=${m}\n  force 10 0${zero}\n`, 60, ['hero', 'b'], (w) => { inside = Math.max(inside, 1 - (w.get(w.ids.get('hero'), 'pos').x - w.get(w.ids.get('b'), 'pos').x) / ONE); });
    rows.push({ name: `force 10 on a box of ${m}, a second: hero, box, deepest inside`, want: 'over 0.05, behind it, under 0.02', got: [h![0]!, b![0]!, inside], ok: ([a, c, i]) => a! > 0.05 && c! < a! && i! < 0.02 });
  }
  for (const m of [1, 8]) {
    const [h, b] = play(30, `${FLOOR}${HERO}entity b\n  pos 0.1 -2.1${flat ? '' : ' 0.1'}\n  box 0.8 1${flat ? '' : ' 0.8'}\n  rigid box density=${m}\n`, 240, ['hero', 'b']);
    rows.push({ name: `load of ${m} on the hero's head, on a floor: hero x, y, load y`, want: '0, -1, -2', got: [h![0]!, h![1]!, b![1]!], ok: ([x, y, c]) => Math.abs(x!) < 0.001 && Math.abs(y! + 1) < 0.001 && Math.abs(c! + 2) < 0.02 });
  }
  for (const [axis, pace] of [['x', 'pace x 0 4 1'], ['y', 'pace y -6 -2 1']] as const) for (const body of ['', '  body\n']) {
    if (axis === 'y' && body) continue; // (A body falls: it is no lift.)
    const at = axis === 'x' ? -1 : -3, k = axis === 'x' ? 0 : 1, plate = `entity plate\n  pos 0 ${at}${flat ? '' : ' -1'}\n  box 3 1${flat ? '' : ' 3'}\n  vel\n${body}  ${pace}\n`;
    const crate = `entity b\n  pos 1 ${at - 1.05}${z}\n  box 1 1${d}\n  rigid box density=2\n`;
    let off = 0, lost = 0;
    const path: number[] = [], base = axis === 'x' && body ? FLOOR : '';
    play(30, base + plate, 480, ['plate'], (w) => { path.push(w.get(w.ids.get('plate'), 'pos')[axis] / ONE); });
    play(30, base + plate + crate, 480, ['plate'], (w, t) => {
      const p = w.get(w.ids.get('plate'), 'pos'), b = w.get(w.ids.get('b'), 'pos');
      off = Math.max(off, Math.abs(p[axis] / ONE - path[t - 1]!), k ? 0 : Math.abs(p.y / ONE - at));
      if (t > 60) lost = Math.max(lost, Math.abs(b.y / ONE - (p.y / ONE - 1)));
    });
    rows.push({ name: `plate pacing along ${axis}${body ? ' (a body, on a floor)' : ''} with a crate of 2: off its empty path, crate off its top`, want: 'under 0.05, under 0.1', got: [off, lost], ok: ([a, c]) => a! < 0.05 && c! < 0.1 });
  }
  // A lift under a roof: the crate on it has nowhere to go, so the lift stops under it, and nothing ends up in the roof.
  {
    let deep = 0;
    const roof = `entity roof\n  pos -2 -8${flat ? '' : ' -3'}\n  box 8 1${flat ? '' : ' 7'}\n  solid\n`;
    const [p, b] = play(30, `${roof}entity plate\n  pos 0 -3${flat ? '' : ' -1'}\n  box 3 1${flat ? '' : ' 3'}\n  vel\n  pace y -7 -2 1\nentity b\n  pos 1 -4.05${z}\n  box 1 1${d}\n  rigid box density=2\n`, 900, ['plate', 'b'], (w) => { deep = Math.max(deep, -7 - w.get(w.ids.get('b'), 'pos').y / ONE, w.get(w.ids.get('b'), 'pos').y / ONE + 1 - w.get(w.ids.get('plate'), 'pos').y / ONE); });
    rows.push({ name: 'lift with a crate of 2 under a roof: lift y, crate y, deepest of crate in roof or lift', want: 'under the crate, under the roof, under 0.06', got: [p![1]!, b![1]!, deep], ok: ([y, c, i]) => y! > -6.1 && c! > -7.06 && i! < 0.06 });
  }
  // Three things on a lift, one of them a ball, one turned: all of them ride for 16 seconds.
  {
    let lost = -Infinity;
    const load = `entity b0\n  pos 0.2 -4.1${z}\n  box 0.8 0.8${flat ? '' : ' 0.8'}\n  rigid box density=3\nentity b1\n  pos 1.6 -4.3${z}\n  box 1 1${d}\n  rigid box\n  quat 0 0 0.2 0.98\nentity b2\n  pos 0.3 -5.2${z}\n  box 0.6 0.6${flat ? '' : ' 0.6'}\n  rigid box\n`;
    play(30, `entity plate\n  pos 0 -3${flat ? '' : ' -1'}\n  box 3 1${flat ? '' : ' 3'}\n  vel\n  pace y -6 -2 1.5\n${load}`, 960, ['plate'], (w, t) => { if (t > 120) for (const n of ['b0', 'b1', 'b2']) lost = Math.max(lost, w.get(w.ids.get(n), 'pos').y / ONE - w.get(w.ids.get('plate'), 'pos').y / ONE); });
    rows.push({ name: 'three crates, one on another, one turned, ride a lift: how far any gets below its top', want: 'under 0', got: [lost], ok: ([l]) => l! <= 0 });
  }
  const off = rows.filter((r) => !r.ok(r.got)).length;
  bad += off;
  console.log(`\n### ${be}: ${rows.length - off} of ${rows.length} as the rule says\n\n| case | the rule | got | |\n|---|---|---|---|`);
  for (const r of rows) console.log(`| ${r.name} | ${r.want} | ${r.got.map(f3).join(', ')} | ${r.ok(r.got) ? 'ok' : '**off**'} |`);
}
process.exit(bad ? 1 : 0);
