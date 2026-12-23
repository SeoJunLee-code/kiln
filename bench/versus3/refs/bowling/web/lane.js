// Metres: x across the lane, z along it (0 at the ball, the pins from 9 on). A step is 1/60 s.
export const HALF = 0.53, BALL = 0.11, PIN = 0.06, TALL = 0.38, SPEED = 6, EDGE = 0.8;
export function rack() {
  const pins = [];
  for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) pins.push({ x: (i - row / 2) * 0.305, z: 9 + row * 0.264, vx: 0, vz: 0, tilt: 0, dx: 0, dz: 1, down: false });
  return pins;
}
export const newGame = () => ({ x: 0, z: 0, vx: 0, vz: 0, rolling: 0, pins: rack(), frame: 1, second: false, score: 0, over: false });
export function move(g, dir) { if (!g.rolling && !g.over) g.x = Math.max(-EDGE, Math.min(EDGE, g.x + dir * 0.012)); }
export function throwBall(g) { if (!g.rolling && !g.over) { g.rolling = 1; g.vz = SPEED; g.vx = 0; } }
function hit(a, b, ra, rb, ma, mb) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  if (d >= ra + rb || d === 0) return false;
  const nx = dx / d, nz = dz / d, v = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
  if (v <= 0) return false;
  const j = 1.6 * v / (1 / ma + 1 / mb);
  a.vx -= j / ma * nx; a.vz -= j / ma * nz; b.vx += j / mb * nx; b.vz += j / mb * nz;
  return v;
}
function fall(p) { if (!p.down) { const v = Math.hypot(p.vx, p.vz); if (v < 0.25) return; p.down = true; p.dx = p.vx / v; p.dz = p.vz / v; } }
export function step(g) {
  if (!g.rolling) return;
  for (let n = 0; n < 4; n++) {
    const h = 1 / 240, gutter = Math.abs(g.x) > HALF;
    g.x += g.vx * h; g.z += g.vz * h;
    for (const p of g.pins) {
      if (!gutter && hit(g, p, BALL, PIN, 6, 1.5)) fall(p);
      p.x += p.vx * h; p.z += p.vz * h;
      if (p.down) { p.tilt = Math.min(Math.PI / 2, p.tilt + 4 * h); p.vx *= 1 - 2 * h; p.vz *= 1 - 2 * h; }
      for (const q of g.pins) if (p.down && q !== p && hit(p, q, PIN + 0.05, PIN, 1.5, 1.5)) fall(q);
    }
  }
  if (++g.rolling < 210) return;
  g.score += g.pins.filter((p) => p.down).length; g.pins = g.pins.filter((p) => !p.down);
  if (g.second || !g.pins.length) { g.frame++; g.second = false; g.pins = rack(); } else g.second = true;
  g.x = g.z = g.vx = g.vz = g.rolling = 0; g.over = g.frame > 3;
}
