// Cells of 2 metres; places and lengths here are in cells. Angle 0 looks east, a quarter turn right looks south.
export const MAP = ['#########', '#S..#..K#', '###.#.###', '#...#...#', '#.#####.#', '#.......#', '#.###.###', '#...#..D#', '#######E#', '#########'];
export const RADIUS = 0.15, KEY = [7.5, 1.5], DOOR = [7, 7], OUT = [7, 8];
const WALK = 1.5 / 60, TURN = Math.PI / 2 / 60;
export const newGame = () => ({ x: 1.5, y: 1.5, a: 0, key: false, open: false, over: false });
export function wall(g, cx, cy) { const c = MAP[cy]?.[cx] ?? '#'; return c === '#' ? 1 : c === 'D' && !g.open ? 2 : 0; }
function free(g, x, y) { for (const dx of [-RADIUS, RADIUS]) for (const dy of [-RADIUS, RADIUS]) if (wall(g, Math.floor(x + dx), Math.floor(y + dy))) return false; return true; }
export function step(g, walk, turn) {
  if (g.over) return;
  g.a += turn * TURN;
  const x = g.x + Math.cos(g.a) * walk * WALK, y = g.y + Math.sin(g.a) * walk * WALK;
  if (g.key && !g.open && Math.hypot(x - 7.5, y - 7.5) < 0.5 + 2 * RADIUS) g.open = true;
  if (free(g, x, g.y)) g.x = x;
  if (free(g, g.x, y)) g.y = y;
  const cx = Math.floor(g.x), cy = Math.floor(g.y);
  if (cx === 7 && cy === 1) g.key = true;
  if (cx === OUT[0] && cy === OUT[1]) g.over = true;
}
/** The nearest wall along a ray: how far, which kind, and whether its face looks north or south. */
export function ray(g, a) {
  const dx = Math.cos(a), dy = Math.sin(a);
  let cx = Math.floor(g.x), cy = Math.floor(g.y), tx = dx > 0 ? (cx + 1 - g.x) / dx : dx < 0 ? (cx - g.x) / dx : Infinity, ty = dy > 0 ? (cy + 1 - g.y) / dy : dy < 0 ? (cy - g.y) / dy : Infinity;
  for (let i = 0; i < 40; i++) {
    const side = tx > ty, d = Math.min(tx, ty);
    if (side) { cy += Math.sign(dy); ty += Math.abs(1 / dy); } else { cx += Math.sign(dx); tx += Math.abs(1 / dx); }
    const kind = wall(g, cx, cy);
    if (kind) return { d, kind, side };
  }
  return { d: 40, kind: 1, side: false };
}
