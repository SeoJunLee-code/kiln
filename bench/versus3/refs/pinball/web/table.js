// The table in pixels of the view. A step is 1/60 s, in eight parts.
export const R = 9, BUMPERS = [[400, 200, 26], [540, 190, 26], [470, 270, 26], [470, 130, 22]], START = [636, 480];
export const WALLS = [[320, 540, 320, 120], [320, 120, 380, 60], [380, 60, 600, 60], [600, 60, 652, 112], [652, 112, 652, 500], [620, 500, 652, 500], [620, 540, 620, 160], [320, 400, 410, 452], [620, 400, 530, 452]];
const GATE = [620, 160, 652, 112];
export const FLIPS = [{ x: 410, y: 456, side: 1 }, { x: 530, y: 456, side: -1 }];
const LONG = 46, THICK = 7, REST = 0.45, UP = -0.45, G = 700, N = 8, H = 1 / 60 / N;
export const newBall = () => ({ x: START[0], y: START[1], vx: 0, vy: 0, wait: true, gate: false });
export const newFlips = () => FLIPS.map((f) => ({ ...f, a: REST, w: 0 }));
export const tip = (f) => [f.x + f.side * Math.cos(f.a) * LONG, f.y + Math.sin(f.a) * LONG];
export const thick = THICK;
function against(b, px, py, r, bounce, vx = 0, vy = 0, kick = 0) {
  const dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy) || 1e-9;
  if (d >= r) return false;
  const nx = dx / d, ny = dy / d, vn = (b.vx - vx) * nx + (b.vy - vy) * ny;
  b.x = px + nx * r; b.y = py + ny * r;
  if (vn < 0) { b.vx -= (1 + bounce) * vn * nx; b.vy -= (1 + bounce) * vn * ny; }
  if (kick) { b.vx += nx * kick; b.vy += ny * kick; }
  return true;
}
function segment(b, x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, t = Math.max(0, Math.min(1, ((b.x - x0) * dx + (b.y - y0) * dy) / (dx * dx + dy * dy)));
  return [x0 + dx * t, y0 + dy * t];
}
/** 1/60 s. Returns how many bumpers were hit; the ball is lost when it is under the view. */
export function step(b, flips, keys) {
  let hits = 0;
  for (let n = 0; n < N; n++) {
    flips.forEach((f, i) => { const to = keys[i] ? UP : REST, a = f.a; f.a += Math.max(-14 * H, Math.min(14 * H, to - f.a)); f.w = (f.a - a) / H; });
    if (b.wait) continue;
    b.vy += G * H; b.x += b.vx * H; b.y += b.vy * H;
    if (b.x < 600) b.gate = true; // the way from the launcher shuts behind the ball
    for (const [x0, y0, x1, y1] of b.gate ? [...WALLS, GATE] : WALLS) { const [x, y] = segment(b, x0, y0, x1, y1); against(b, x, y, R + 2, 0.7); }
    for (const [x, y, r] of BUMPERS) if (against(b, x, y, R + r, 0.6, 0, 0, 160)) hits++;
    for (const f of flips) { const [x, y] = segment(b, f.x, f.y, ...tip(f)), w = f.w * f.side; against(b, x, y, R + THICK, 0.2, -(y - f.y) * w, (x - f.x) * w); }
  }
  return hits;
}
