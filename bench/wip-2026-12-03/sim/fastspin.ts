// Item 2. A thin bar (4 x 0.4, middle at (4, 4)) spins where it stands; a puck 0.5 x 0.5 lies in its way, nothing else about.
// Worked out here in floats, apart from the engine, at the end of every tick, against the bar as it stood when that tick began
// (the turn the bar makes at the end of a tick is felt by what is about in the next one):
//   crossed  how often the bar's middle line went across the puck's middle while that was nearer the bar's middle than the bar is long from there (the bar went through it)
//   inside   ticks that ended with the puck more than 0.02 inside the bar as it then stood
//   moved    ticks in which the puck was moved at all
//   node fastspin.ts [ROOT] [TICKS]
const ROOT = process.argv[2] ?? '/home/user/kiln', TICKS = Number(process.argv[3] ?? 240);
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
const { hash, step } = await import(`${ROOT}/src/sim.ts`);
await import(`${ROOT}/src/round.ts`);

type Turn = { kind: 'rot' | 'roty' | 'quat'; spin: number };
const scene = (t: Turn, puck: [number, number]): string => t.kind === 'roty' ? `world hz=60
entity bar
  pos 2 0 3.8
  box 4 1 0.4
  solid
  rot 0 spin=${t.spin} axis=y
  poly turned
entity puck
  pos ${puck[0]} 0.25 ${puck[1]}
  box 0.5 0.5 0.5
  vel 0 0 0
` : `world hz=60
entity bar
  pos 2 3.8
  box 4 0.4
  solid
  ${t.kind === 'rot' ? `rot 0 spin=${t.spin}` : `quat 0 0 0 1 sz=${t.spin}`}
  poly turned
entity puck
  pos ${puck[0]} ${puck[1]}
  box 0.5 0.5
  vel 0 0
`;

export function run(t: Turn, at: [number, number], ticks = TICKS, say = true): { crossed: number; inside: number; moved: number; hash: string; end: string } {
  const w = parseScene(scene(t, at)).world, bar = w.ids.get('bar'), puck = w.ids.get('puck');
  const p = w.get(puck, 'pos'), rot = w.get(bar, 'rot'), q = w.get(bar, 'quat');
  // The plane the bar turns in: x and y, or (about y) z and x.
  const U = t.kind === 'roty' ? 'z' : 'x', V = t.kind === 'roty' ? 'x' : 'y';
  const mid = t.kind === 'roty' ? [4, 4] : [4, 4];
  const angle = (): number => rot ? (rot.angle / 65536) * Math.PI / 180 : 2 * Math.atan2(q.z, q.w);
  let crossed = 0, inside = 0, moved = 0, side0 = NaN;
  for (let i = 0; i < ticks; i++) {
    // The bar as it stood when the tick began: that is what the tick sweeps the puck with (the turn it makes at the end of a tick is felt in the next).
    const bu = p[U], bv = p[V], a = angle();
    step(w);
    if (p[U] !== bu || p[V] !== bv) moved++;
    const c = Math.cos(a), s = Math.sin(a);
    const cu = p[U] / 65536 + 0.25 - mid[0], cv = p[V] / 65536 + 0.25 - mid[1];
    // Along the bar and across it. (About y the plane is (z, x); the bar's long side lies along x there, its second axis.)
    const along = t.kind === 'roty' ? cv * c - cu * s : cu * c + cv * s, side = t.kind === 'roty' ? cu * c + cv * s : cv * c - cu * s;
    if (Math.hypot(cu, cv) < 2 && side0 === side0 && Math.sign(side) !== Math.sign(side0) && Math.abs(side) + Math.abs(side0) < 2) crossed++;
    side0 = side;
    // The puck's box against the bar's: how far in on the bar's two axes and on the puck's own two (the least of them is the depth).
    const e = 0.25 * (Math.abs(c) + Math.abs(s));
    const deep = Math.min(2 + e - Math.abs(along), 0.2 + e - Math.abs(side), 0.25 + (2 * Math.abs(c) + 0.2 * Math.abs(s)) - Math.abs(t.kind === 'roty' ? cv : cu), 0.25 + (2 * Math.abs(s) + 0.2 * Math.abs(c)) - Math.abs(t.kind === 'roty' ? cu : cv));
    if (deep > 0.02) inside++;
  }
  const end = `(${(p.x / 65536).toFixed(3)}, ${(p.y / 65536).toFixed(3)}, ${(p.z / 65536).toFixed(3)})`;
  const out = { crossed, inside, moved, hash: hash(w), end };
  if (say) console.log(`  ${t.kind.padEnd(4)} spin=${String(t.spin).padStart(5)} (${(t.spin / 60).toFixed(1).padStart(5)} a tick) puck from (${at[0]}, ${at[1]}): crossed ${String(crossed).padStart(3)}  inside ${String(inside).padStart(3)}  moved ${String(moved).padStart(3)}  ends ${end} ${out.hash}`);
  return out;
}

if (import.meta.main) {
  console.log(`engine: ${ROOT}, ${TICKS} ticks`);
  for (const kind of ['rot', 'roty', 'quat'] as const) for (const spin of [90, 360, 900, 1800, 3600, -2700]) run({ kind, spin }, [5, 2.6]);
  console.log('  the puck further in (0.6 from the middle), where the bar is slowest:');
  for (const spin of [90, 1800, 3600]) run({ kind: 'rot', spin }, [4.2, 3.0]);
}
