// A hero walking right over a row of touching crates (2D, the room of #325's third review: 20 x 10 tiles, gravity 30, hero
// 0.8 x 1 with `ctrl 4 12`, crates 1 x 1 from x = 3 on the floor): does it stop for good, does it end up inside a crate?
//   node bench/physbench/cratewalk.ts [--physics box2d|rapier] [--runs 60] [--root DIR: another checkout's Kiln] [--list]
// Six cases: 8 and 4 crates; the hero put on them exactly (flush), jumping up onto them from the floor, dropped on them.
// `runs` seeded runs each (the hero's place, when it jumps, how high it is dropped from), 400 ticks, right held from tick 2.
//   stuck   it has not moved 0.01 in the last 100 ticks, stands higher than the floor, and is not at the far wall
//   buried  at some tick it is more than 0.02 inside a crate: the least overlap of the two boxes over their four axes, the
//           crate as it is turned (a mover keeps 0.0078 from a body and Box2D lets bodies sink 0.005, so 0.02 is neither)
// Prints a line per case and a total; exit 0 (it measures, it does not judge).
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
const root = pathToFileURL(resolve(opt('--root', fileURLToPath(new URL('../../', import.meta.url)))) + '/').href;
const physics = opt('--physics', 'box2d'), runs = Number(opt('--runs', '60'));
const { run } = await import(new URL('src/run.ts', root).href) as typeof import('../../src/run.ts');
const { freeLink, loadBackend } = await import(new URL('src/physics.ts', root).href) as typeof import('../../src/physics.ts');
await loadBackend(physics);

const ONE = 65536, TICKS = 400, W = 0.8, H = 1;
const room = `${'#'.repeat(20)}\n${`    #${'.'.repeat(18)}#\n`.repeat(8)}    ${'#'.repeat(20)}`;

/** How deep the hero's box (corner x y) is in a 1 x 1 crate centred at (cx, cy) turned by `a`; 0 or less: apart. */
function depth(x: number, y: number, cx: number, cy: number, a: number): number {
  const c = Math.cos(a), s = Math.sin(a), dx = cx - (x + W / 2), dy = cy - (y + H / 2), r = (Math.abs(c) + Math.abs(s)) / 2;
  const own = (ax: number, ay: number): number => (Math.abs(ax) * W + Math.abs(ay) * H) / 2 + 0.5 - Math.abs(dx * ax + dy * ay);
  return Math.min(W / 2 + r - Math.abs(dx), H / 2 + r - Math.abs(dy), own(c, s), own(-s, c));
}

function walk(crates: number, how: string, rnd: () => number): { stuck: boolean; deep: number; note: string } {
  const x = how === 'jump' ? 1.05 + rnd() * 0.5 : 3.2 + rnd() * (crates - 2), y = how === 'jump' ? 8 : how === 'flush' ? 7 : 4 + rnd() * 2.5;
  const at = 3 + Math.floor(rnd() * 12), input = `2 right down\n${how === 'jump' ? `${at} up down\n${at + 20} up up\n` : ''}`;
  let text = `world gravity=0,30 physics=${physics}\nentity map\n  pos 0 0\n  tiles\n    ${room}\nentity hero\n  pos ${x.toFixed(4)} ${y.toFixed(4)}\n  box ${W} ${H}\n  vel\n  body\n  ctrl 4 12\n`;
  for (let i = 0; i < crates; i++) text += `entity c${i}\n  pos ${3 + i} 8\n  box 1 1\n  rigid\n`;
  let deep = 0, hx = 0, hy = 0, was = 0;
  const r = run(text, { ticks: TICKS, input, each: (w) => {
    const p = w.get(w.ids.get('hero')!, 'pos')!;
    hx = (p.x as number) / ONE; hy = (p.y as number) / ONE;
    if (w.tick === TICKS - 100) was = hx;
    for (let i = 0; i < crates; i++) {
      const id = w.ids.get(`c${i}`)!, c = w.get(id, 'pos')!, q = w.get(id, 'quat');
      deep = Math.max(deep, depth(hx, hy, (c.x as number) / ONE + 0.5, (c.y as number) / ONE + 0.5, q ? 2 * Math.atan2(q.z as number, q.w as number) : 0));
    }
  } });
  freeLink(r.world);
  return { stuck: Math.abs(hx - was) < 0.01 && hy + H < 8.95 && hx < 18, deep, note: `hero ${x.toFixed(4)} ${y.toFixed(4)}${how === 'jump' ? ` up at ${at}` : ''} -> ${hx.toFixed(2)} ${hy.toFixed(3)}` };
}

let stuck = 0, buried = 0, all = 0;
for (const crates of [8, 4]) for (const how of ['flush', 'jump', 'drop']) {
  let seed = 4242 + crates, s = 0, b = 0, most = 0;
  const rnd = (): number => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let i = 0; i < runs; i++) {
    const r = walk(crates, how, rnd);
    if (r.stuck) s++;
    if (r.deep > 0.02) b++;
    most = Math.max(most, r.deep);
    if (args.includes('--list') && (r.stuck || r.deep > 0.02)) console.log(`  ${crates} ${how} #${i}: ${r.note}${r.stuck ? ' stuck' : ''}${r.deep > 0.02 ? ` buried ${r.deep.toFixed(3)}` : ''}`);
  }
  console.log(`crates=${crates} ${how.padEnd(5)} runs=${runs} stuck=${s} buried=${b} deepest=${most.toFixed(4)}`);
  stuck += s; buried += b; all += runs;
}
console.log(`total runs=${all} stuck=${stuck} buried=${buried} (${physics})`);
