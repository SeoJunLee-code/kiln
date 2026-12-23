import { BALL, EDGE, HALF, move, newGame, PIN, step, TALL, throwBall } from './lane.js';
const c = document.getElementById('c').getContext('2d'), held = {};
let mode = 'title', g = newGame();
addEventListener('keydown', (e) => { held[e.key] = true; if (e.key === 'Enter' && mode !== 'play') { g = newGame(); mode = 'play'; } if (e.key === ' ' && mode === 'play') throwBall(g); });
addEventListener('keyup', (e) => { held[e.key] = false; });
// The eye is 1.5 m up and 3.2 m behind the ball, looking a little down.
const EYE = [1.5, -3.2], DOWN = 0.2, F = 900;
function at(x, y, z) { const dy = EYE[0] - y, dz = z - EYE[1], d = dz * Math.cos(DOWN) + dy * Math.sin(DOWN); return [480 + F * x / d, 250 + F * (dy * Math.cos(DOWN) - dz * Math.sin(DOWN)) / d, F / d]; }
function quad(points, colour) { c.fillStyle = colour; c.beginPath(); points.forEach((p, i) => { const [x, y] = at(...p); if (i) c.lineTo(x, y); else c.moveTo(x, y); }); c.fill(); }
function strip(x0, x1, y, colour) { quad([[x0, y, -0.6], [x1, y, -0.6], [x1, y, 11], [x0, y, 11]], colour); }
function text(s, y, size, colour = '#ddd') { c.fillStyle = colour; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.fillText(s, 480, y); }
function pin(p) {
  const s = Math.sin(p.tilt), up = Math.cos(p.tilt), [x0, y0, k] = at(p.x, 0.04, p.z), [x1, y1] = at(p.x + p.dx * s * TALL, 0.04 + up * TALL, p.z + p.dz * s * TALL);
  c.strokeStyle = '#e8cc1c'; c.lineCap = 'round'; c.lineWidth = 2 * PIN * k; c.beginPath(); c.moveTo(x0, y0); c.lineTo((x0 + x1) / 2, (y0 + y1) / 2); c.stroke();
  c.strokeStyle = '#FFE020'; c.lineWidth = 1.2 * PIN * k; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
}
function draw() {
  c.fillStyle = '#101216'; c.fillRect(0, 0, 960, 540);
  if (mode !== 'title') {
    strip(-1.4, 1.4, -0.1, '#1b1e24'); strip(-EDGE - 0.13, EDGE + 0.13, -0.05, '#2c3038'); strip(-HALF - 0.02, HALF + 0.02, 0, '#7d776c');
    const things = [...g.pins.map((p) => ({ z: p.z, draw: () => pin(p) }))];
    things.push({ z: g.z, draw: () => { const [x, y, k] = at(g.x, BALL - (Math.abs(g.x) > HALF ? 0.05 : 0), g.z), r = BALL * k, s = c.createRadialGradient(x - r / 3, y - r / 3, r / 6, x, y, r); s.addColorStop(0, '#5a74ff'); s.addColorStop(1, '#2238c8'); c.fillStyle = s; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); } });
    if (g.z < 11.5) things.sort((a, b) => b.z - a.z).forEach((t) => t.draw()); else things.slice(0, -1).forEach((t) => t.draw());
    c.fillStyle = '#20D040'; for (let i = 0; i < g.score; i++) c.fillRect(100 + i * 25, 20, 16, 16);
  }
  if (mode !== 'play') { c.fillStyle = mode === 'title' ? '#20D0FF' : '#FF30D0'; c.fillRect(280, 150, 400, 50); text(mode === 'title' ? 'BOWLING' : 'Game over', 290, 56); text('Enter to play', 340, 24, '#bbb'); }
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + now - last, 200); last = now;
  for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play') { move(g, (held.ArrowRight ? 1 : 0) - (held.ArrowLeft ? 1 : 0)); step(g); if (g.over) mode = 'end'; }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
