// Item 1, many cases. A box turned by `rot` goes along one axis at a ball, a wedge, a polygon with a notch and a
// turned solid, from each of the four sides. Its outline is worked out here in floats, apart from the engine:
// every tick it may not be inside the other's outline, and where it stopped it should be touching it.
//   node turnedfuzz.ts [ROOT] [CASES]
const ROOT = process.argv[2] ?? '/home/user/kiln', CASES = Number(process.argv[3] ?? 400);
const { parseScene } = await import(`${ROOT}/src/scene.ts`);
const { step, round } = await import(`${ROOT}/src/sim.ts`);
await import(`${ROOT}/src/round.ts`);

const DIAG = process.argv[5] === "diag" ? 1 : 0;
let seed = 12345;
const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
const pick = (lo: number, hi: number, by = 0.01): number => Math.round((lo + rnd() * (hi - lo)) / by) * by;

type Pt = [number, number];
const turned = (x: number, y: number, w: number, h: number, deg: number): Pt[] => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180), mx = x + w / 2, my = y + h / 2;
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as Pt[]).map(([a, b]) => [mx + a * c - b * s, my + a * s + b * c]);
};
/** How far apart two convex outlines are on the line that parts them most (under 0: how far in). */
const apart = (p: Pt[], q: Pt[]): number => {
  let best = -Infinity;
  for (const poly of [p, q]) for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length], l = Math.hypot(bx - ax, by - ay);
    if (!l) continue;
    const nx = (by - ay) / l, ny = (ax - bx) / l;
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (const [x, y] of p) { const d = x * nx + y * ny; p0 = Math.min(p0, d); p1 = Math.max(p1, d); }
    for (const [x, y] of q) { const d = x * nx + y * ny; q0 = Math.min(q0, d); q1 = Math.max(q1, d); }
    best = Math.max(best, q0 - p1, p0 - q1);
  }
  return best;
};
/** From a convex outline to a circle: under 0 when the circle is in it. */
const fromBall = (p: Pt[], cx: number, cy: number, r: number): number => {
  let out = -Infinity, near = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], ex = bx - ax, ey = by - ay, l = Math.hypot(ex, ey);
    const side = ((cx - ax) * ey - (cy - ay) * ex) / l;
    out = Math.max(out, Math.abs(side) * Math.sign(side));
    const t = Math.max(0, Math.min(1, ((cx - ax) * ex + (cy - ay) * ey) / (l * l)));
    near = Math.min(near, Math.hypot(cx - ax - t * ex, cy - ay - t * ey));
  }
  // Which sign is outside depends on the way the corners go round: the centre is inside when it is on the same side of every edge.
  let inside = true, sign = 0;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], s = Math.sign((cx - ax) * (by - ay) - (cy - ay) * (bx - ax));
    if (s && sign && s !== sign) inside = false;
    if (s) sign = sign || s;
  }
  return (inside ? -near : near) - r;
};

const KINDS = ['ball', 'wedge', 'notch', 'block'] as const;
const NOTCH = '0,0,1,0,2,2,3,0,4,0,4,3,0,3';
const tally: Record<string, { n: number; stopped: number; touching: number; worstIn: number; worstGap: number; sumGap: number }> = {};
let shown = 0;
for (let n = 0; n < CASES; n++) {
  const kind = KINDS[n % 4], side = (n >> 2) % 4, w = pick(0.4, 1.6), h = pick(0.4, 1.6), deg = pick(1, 359, 0.5), speed = pick(1, 6, 0.25), off = pick(-2.5, 2.5), bdeg = pick(5, 85, 0.5);
  const ox = 10, oy = 10, cross = pick(-1.5, 1.5, 0.25);
  const obst = kind === 'ball' ? `  box 2 2\n  solid\n  round` : kind === 'wedge' ? `  box 3 3\n  solid\n  poly 3,0,3,3,0,3` : kind === 'notch' ? `  box 4 3\n  solid\n  poly ${NOTCH}` : `  box 2 1.5\n  solid\n  rot ${bdeg}\n  poly turned`;
  const ow = kind === 'ball' ? 2 : kind === 'wedge' ? 3 : kind === 'notch' ? 4 : 2, oh = kind === 'ball' ? 2 : kind === 'block' ? 1.5 : 3;
  const mx = ox + ow / 2, my = oy + oh / 2, a = side < 2 ? 0 : 1, sg = side % 2 ? -1 : 1;
  const x = (a === 0 ? mx - sg * 6 : mx + off) - w / 2, y = (a === 1 ? my - sg * 6 : my + off) - h / 2;
  const text = `world hz=60\nentity obst\n  pos ${ox} ${oy}\n${obst}\nentity die\n  pos ${x.toFixed(4)} ${y.toFixed(4)}\n  box ${w.toFixed(2)} ${h.toFixed(2)}\n  vel ${a === 0 ? sg * speed : DIAG * cross} ${a === 1 ? sg * speed : DIAG * cross}\n  rot ${deg}\n  poly turned\n`;
  const world = parseScene(text).world, die = world.ids.get('die'), p = world.get(die, 'pos'), v = world.get(die, 'vel');
  const parts: Pt[][] = kind === 'ball' ? [] : kind === 'block' ? [turned(ox, oy, ow, oh, bdeg)]
    : round.parts(kind === 'wedge' ? '3,0,3,3,0,3' : NOTCH).map((c: number[]) => { const out: Pt[] = []; for (let i = 0; i < c.length; i += 2) out.push([ox + c[i] / 131072, oy + c[i + 1] / 131072]); return out; });
  const gap = (): number => {
    const m = turned(p.x / 65536, p.y / 65536, w, h, deg);
    return kind === 'ball' ? fromBall(m, ox + 1, oy + 1, 1) : Math.min(...parts.map((q) => apart(m, q)));
  };
  let worst = Infinity;
  for (let i = 0; i < 480; i++) { step(world); worst = Math.min(worst, gap()); }
  const t = (tally[kind] ??= { n: 0, stopped: 0, touching: 0, worstIn: 0, worstGap: 0, sumGap: 0 });
  t.n++;
  if (worst < t.worstIn) t.worstIn = worst;
  const halted = v[a === 0 ? "x" : "y"] === 0;
  if (worst < -0.0005 && process.argv[4] && shown++ < Number(process.argv[4])) console.log(`case ${n} halted ${halted} worst ${worst.toFixed(4)}\n${text}`);
  if (halted) {
    const g = gap();
    t.stopped++; t.sumGap += g;
    if (g < 0.001) t.touching++;
    if (g > t.worstGap) t.worstGap = g;
    if ((g > 0.001 || worst < -0.0005) && process.argv[4] && shown++ < Number(process.argv[4])) console.log(`case ${n} gap ${g.toFixed(4)} worst ${worst.toFixed(4)}\n${text}`);
  }
}
console.log('kind    cases stopped touching(<0.001)  mean gap  widest gap  furthest in');
for (const k of KINDS) { const t = tally[k]; console.log(`${k.padEnd(7)} ${String(t.n).padStart(5)} ${String(t.stopped).padStart(7)} ${String(t.touching).padStart(8)}          ${(t.sumGap / Math.max(1, t.stopped)).toFixed(5)}   ${t.worstGap.toFixed(5)}     ${t.worstIn.toFixed(5)}`); }
