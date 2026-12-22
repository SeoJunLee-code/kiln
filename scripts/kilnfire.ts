// The picture on the sponsor page (website/ko/support/): a climbing kiln with 100 stoke holes, one
// a sponsor. From one geometry come two things that must agree to the pixel: the still SVG, which is
// the first paint and all there is without motion, and the Kiln scene whose particles burn over it.
// scripts/sponsors.ts writes both, with as many holes lit as website/sponsors.json has sponsors.
export const HOLES = 100;

interface Shape { w: number; h: number; rooms: number; cols: number; x0: number; y0: number; room: number; rise: number; dome: number; hole: number; gap: number }
/** Units: 1 is a hundredth of the SVG's own units and one cell of the scene. */
export const SHAPES = {
  wide: { w: 16, h: 9, rooms: 10, cols: 5, x0: 4.3, y0: 7.95, room: 1.05, rise: 0.33, dome: 1.12, hole: 0.052, gap: 0.172 },
  tall: { w: 8, h: 6.6, rooms: 5, cols: 5, x0: 1.75, y0: 5.75, room: 1.08, rise: 0.42, dome: 1.45, hole: 0.062, gap: 0.185 },
} as const satisfies Record<string, Shape>;
export type ShapeName = keyof typeof SHAPES;

const n = (v: number): string => String(Math.round(v * 100));
const u = (v: number): string => String(Math.round(v * 1000) / 1000);

/** The middle of each hole, lowest room first: the order the fire climbs in. */
export function holes(s: Shape): [x: number, y: number][] {
  const per = HOLES / s.rooms, rows = per / s.cols, out: [number, number][] = [];
  for (let r = 0; r < s.rooms; r++) {
    const cx = s.x0 + (r + 0.5) * s.room, base = s.y0 - r * s.rise;
    for (let k = 0; k < per; k++) {
      const col = k % s.cols, row = Math.floor(k / s.cols);
      out.push([cx + (col - (s.cols - 1) / 2) * s.gap, base - 0.44 - (rows - 1 - row) * s.gap]);
    }
  }
  return out;
}

const dots = (list: [number, number][], r: number): string =>
  list.map(([x, y]) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`).join('');

const mouthOf = (s: Shape): [number, number] => [s.x0 - 0.62, s.y0];
const chimneyOf = (s: Shape): [number, number] => [s.x0 + s.rooms * s.room + 0.28, s.y0 - (s.rooms - 1) * s.rise - s.dome - 0.75];

export function svg(name: ShapeName, lit: number): string {
  const s: Shape = SHAPES[name], all = holes(s), W = s.w, H = s.h;
  const end = s.x0 + s.rooms * s.room, top = s.y0 - (s.rooms - 1) * s.rise;
  const [mx, my] = mouthOf(s), [chx, chy] = chimneyOf(s);
  const out: string[] = [];
  const p = (cls: string, d: string): void => void out.push(`<path class="${cls}" d="${d}"/>`);
  // Far hills, paler the farther.
  p('h1', `M0 ${n(H * 0.72)}C${n(W * 0.18)} ${n(H * 0.52)} ${n(W * 0.3)} ${n(H * 0.7)} ${n(W * 0.46)} ${n(H * 0.52)}S${n(W * 0.78)} ${n(H * 0.24)} ${n(W)} ${n(H * 0.34)}V${n(H)}H0Z`);
  p('h2', `M0 ${n(H * 0.82)}C${n(W * 0.2)} ${n(H * 0.7)} ${n(W * 0.34)} ${n(H * 0.8)} ${n(W * 0.55)} ${n(H * 0.6)}S${n(W * 0.86)} ${n(H * 0.4)} ${n(W)} ${n(H * 0.42)}V${n(H)}H0Z`);
  // The chimney behind the last room.
  p('clay2', `M${n(chx - 0.2)} ${n(chy)}h40l6 ${n(top - chy)}h-52Z`);
  p('soot', `M${n(chx - 0.24)} ${n(chy)}h48v9h-48Z`);
  // The hill the kiln lies on.
  const slope = s.rise / s.room;
  p('soil2', `M0 ${n(s.y0 + 0.12)}H${n(s.x0 - 0.2)}L${n(end)} ${n(top - s.rise - 0.01)}L${n(W)} ${n(top - s.rise - 0.01 - (W - end) * slope * 0.5)}V${n(H)}H0Z`);
  // Rooms, the highest first, so each lower one stands before the next.
  for (let r = s.rooms - 1; r >= 0; r--) {
    const x = s.x0 + r * s.room, y = s.y0 - r * s.rise + 0.16, w = s.room + 0.06, t = y - 0.16 - s.dome, k = w * 0.5;
    const arch = (a: number, b: number, up: number): string => `M${n(a)} ${n(y)}V${n(up + k)}C${n(a)} ${n(up + k * 0.36)} ${n(a + (b - a) * 0.2)} ${n(up)} ${n((a + b) / 2)} ${n(up)}S${n(b)} ${n(up + k * 0.36)} ${n(b)} ${n(up + k)}V${n(y)}Z`;
    p('clay2', arch(x, x + w, t));
    p('clay', arch(x, x + w * 0.86, t + 0.05));
    p('edge', `M${n(x + 0.05)} ${n(t + k)}C${n(x + 0.06)} ${n(t + k * 0.4)} ${n(x + w * 0.2)} ${n(t + 0.06)} ${n(x + w * 0.45)} ${n(t + 0.06)}`);
    let c = '';
    for (let q = 1; q <= 3; q++) c += `M${n(x + 0.16 + q * 0.02)} ${n(t + 0.2 + q * 0.11)}h${n(w * 0.5 - (q % 2) * 0.1)}`;
    p('course', c);
  }
  // The firebox: a low vault with its mouth open, and split logs beside it.
  p('clay2', `M${n(mx - 0.72)} ${n(my + 0.16)}V${n(my - 0.4)}C${n(mx - 0.7)} ${n(my - 0.95)} ${n(mx + 0.5)} ${n(my - 1.02)} ${n(mx + 0.72)} ${n(my - 0.5)}V${n(my + 0.16)}Z`);
  p('clay', `M${n(mx - 0.66)} ${n(my + 0.16)}V${n(my - 0.38)}C${n(mx - 0.62)} ${n(my - 0.88)} ${n(mx + 0.4)} ${n(my - 0.94)} ${n(mx + 0.55)} ${n(my - 0.45)}V${n(my + 0.16)}Z`);
  const mouth = (g: number): string => `M${n(mx - 0.4 + g)} ${n(my + 0.12)}V${n(my - 0.2 + g)}C${n(mx - 0.38 + g)} ${n(my - 0.62 + g)} ${n(mx + 0.3 - g)} ${n(my - 0.62 + g)} ${n(mx + 0.32 - g)} ${n(my - 0.2 + g)}V${n(my + 0.12)}Z`;
  p('soot', mouth(0));
  p('ember', mouth(0.05));
  // The fire in the mouth, still: the engine's covers it.
  const tongue = (dx: number, w: number, h: number): string => `M${n(mx + dx - w)} ${n(my + 0.12)}C${n(mx + dx - w * 1.2)} ${n(my - h * 0.4)} ${n(mx + dx - w * 0.1)} ${n(my - h * 0.5)} ${n(mx + dx)} ${n(my - h)}C${n(mx + dx + w * 0.2)} ${n(my - h * 0.55)} ${n(mx + dx + w * 1.2)} ${n(my - h * 0.4)} ${n(mx + dx + w)} ${n(my + 0.12)}Z`;
  out.push(`<g class="still">`);
  p('f1', tongue(-0.2, 0.17, 0.62) + tongue(0.12, 0.19, 0.78));
  p('f2', tongue(-0.05, 0.17, 0.52) + tongue(0.15, 0.08, 0.34));
  p('f3', tongue(-0.03, 0.09, 0.26));
  out.push(`</g>`);
  // Near ground, over the foot of everything.
  p('soil', `M0 ${n(s.y0 + 0.3)}C${n(s.x0 * 0.5)} ${n(s.y0 + 0.02)} ${n(s.x0 * 0.8)} ${n(s.y0 + 0.13)} ${n(s.x0 - 0.1)} ${n(s.y0 + 0.1)}L${n(s.x0 + 0.2)} ${n(s.y0 - 0.04)}L${n(end)} ${n(top - s.rise + 0.04)}L${n(W)} ${n(top - s.rise + 0.04 - (W - end) * slope * 0.5)}V${n(H)}H0Z`);
  const lx = mx - 1.32, ly = my + 0.06;
  if (lx > 0.4) for (const [a, b] of [[-0.2, 0], [0, 0], [0.2, 0], [-0.1, -0.17], [0.1, -0.17], [0, -0.34]]) out.push(`<circle class="log" cx="${n(lx + a)}" cy="${n(ly + b)}" r="9"/><circle class="log2" cx="${n(lx + a - 0.01)}" cy="${n(ly + b - 0.01)}" r="6"/>`);
  if (lit < HOLES) p('dark', dots(all.slice(lit), s.hole));
  if (lit > 0) {
    p('halo', dots(all.slice(0, lit), s.hole * 1.9));
    p('lit', dots(all.slice(0, lit), s.hole));
  }
  return `<svg class="art ${name}" viewBox="0 0 ${n(W)} ${n(H)}" aria-hidden="true" focusable="false">\n${out.join('\n')}\n</svg>`;
}

export function scene(name: ShapeName, lit: number): string {
  const s: Shape = SHAPES[name], [mx, my] = mouthOf(s), [chx, chy] = chimneyOf(s);
  const at = (x: number, y: number): string => `  pos ${u(x)} ${u(y)}\n  box 0.02 0.02`;
  const lines = [`# The fire of the sponsor page, written by scripts/sponsors.ts from website/sponsors.json. Do not edit.
# A climbing kiln: the firebox burns on its own; each sponsor lights one stoke hole, lowest first.
world hz=60

entity glow
${at(mx - 0.04, my - 0.02)}
  particles rate=9 angle=270 spread=60 speed=0.35 life=1 size=1.5 grow=0.7 image=glow.png add=1

entity fire
${at(mx - 0.1, my - 0.08)}
  particles rate=36 angle=274 spread=26 speed=1.9 life=0.75 size=0.42 grow=0.1 image=flame.png add=1

entity fire2
${at(mx + 0.1, my - 0.08)}
  particles rate=30 angle=270 spread=20 speed=2.5 life=0.7 size=0.34 grow=0.05 image=flame.png add=1

entity sparks
${at(mx, my - 0.3)}
  particles rate=7 angle=292 spread=58 speed=1.7 life=2.6 gravity=-0.12 size=0.045 color=#ffe9a8 to=#e2481a grow=0.4

entity smoke
${at(chx, chy - 0.04)}
  particles rate=5 angle=296 spread=26 speed=0.5 life=3.4 gravity=-0.05 size=0.34 grow=3.2 image=smoke.png`];
  if (lit > 0) {
    lines.push(`prefab flame
  box 0.02 0.02
  particles rate=6 angle=272 spread=40 speed=0.3 life=0.8 size=${u(s.hole * 3.6)} grow=0.25 image=flame.png add=1`);
    holes(s).slice(0, lit).forEach(([x, y], i) => lines.push(`entity hole${i + 1}\n  like flame\n  pos ${u(x - 0.01)} ${u(y)}`));
  }
  return lines.join('\n\n') + '\n';
}
