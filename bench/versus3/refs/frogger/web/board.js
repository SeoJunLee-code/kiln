// Pixels of the view. Rows 1 to 11 from the top; a lane is what drifts in a row, `at` its things' left edges, LOOP pixels around.
export const X0 = 80, X1 = 880, LOOP = 1000, SIZE = 30, rowY = (r) => 60 + 40 * (r - 1) + 20;
export const HOMES = [160, 320, 480, 640, 800];
export const LANES = [2, 3, 4, 5].map((row, i) => ({ row, log: true, v: i % 2 ? -1 : 1, long: [160, 140, 170, 160][i], at: [0, 250, 500, 750].map((x) => x + i * 60) }))
  .concat([7, 8, 9, 10].map((row, i) => ({ row, log: false, v: i % 2 ? -1.25 : 1.25, long: 70, at: [0, 330, 660].map((x) => x + i * 90) })));
export const newFrog = () => ({ x: 460, row: 11 });
export const newGame = () => ({ frog: newFrog(), lives: 3, full: HOMES.map(() => false), t: 0, over: false });
export function things(g, l) { return l.at.map((x) => ((((x + l.v * g.t) % LOOP) + LOOP) % LOOP) + X0 - 200); }
const touching = (g, l, by) => things(g, l).some((x) => g.frog.x + by > x && g.frog.x - by < x + l.long);
function lose(g) { if (--g.lives) g.frog = newFrog(); else g.over = true; }
export function hop(g, dx, dy) {
  const f = g.frog, x = f.x + dx * 40, row = f.row + dy;
  if (g.over || row > 11 || (dx && (x < X0 + 15 || x > X1 - 15))) return;
  if (row > 1) { f.x = x; f.row = row; return; }
  const h = HOMES.findIndex((c, i) => Math.abs(c - f.x) < 25 && !g.full[i]);
  if (h < 0) return;
  g.full[h] = true; g.frog = newFrog(); g.over = g.full.every(Boolean);
}
export function step(g) {
  if (g.over) return;
  g.t++;
  const l = LANES.find((o) => o.row === g.frog.row);
  if (!l) return;
  if (!l.log) { if (touching(g, l, SIZE / 2)) lose(g); return; }
  g.frog.x += l.v;
  if (!touching(g, l, -4) || g.frog.x < X0 || g.frog.x > X1) lose(g);
}
