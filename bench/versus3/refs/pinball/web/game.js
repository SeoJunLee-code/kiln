import { BUMPERS, FLIPS, newBall, newFlips, R, step, thick, tip, WALLS } from './table.js';
const c = document.getElementById('c').getContext('2d'), held = {};
let mode = 'title', b, flips = newFlips(), balls = 3, score = 0;
addEventListener('keydown', (e) => {
  held[e.key] = true;
  if (e.key === 'Enter' && mode !== 'play') { mode = 'play'; b = newBall(); balls = 3; score = 0; }
  if (e.key === ' ' && mode === 'play' && b.wait) { b.wait = false; b.vy = -900 - Math.random() * 60; }
});
addEventListener('keyup', (e) => { held[e.key] = false; });
function text(s, y, size, colour = '#ddd') { c.fillStyle = colour; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.fillText(s, 480, y); }
function line(x0, y0, x1, y1, w, colour) { c.strokeStyle = colour; c.lineWidth = w; c.lineCap = 'round'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); }
function dot(x, y, r, colour) { c.fillStyle = colour; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
function draw() {
  c.fillStyle = '#14161b'; c.fillRect(0, 0, 960, 540);
  if (mode !== 'play') { c.fillStyle = mode === 'title' ? '#20D0FF' : '#FF30D0'; c.fillRect(280, 150, 400, 50); text(mode === 'title' ? 'PINBALL' : `Score ${score}`, 290, 56); text('Enter to play', 340, 24, '#999'); return; }
  for (const w of WALLS) line(...w, 4, '#7b8190');
  for (const [x, y, r] of BUMPERS) dot(x, y, r, '#FF9020');
  for (const f of flips) line(f.x, f.y, ...tip(f), 2 * thick, '#20D0FF');
  dot(b.x, b.y, R, '#FFE020');
  c.fillStyle = '#20D040'; for (let i = 0; i < balls; i++) c.fillRect(900 - i * 26, 10, 18, 18);
  c.fillStyle = '#3050FF'; c.fillRect(20, 12, Math.min(800, score * 8), 16);
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + now - last, 200); last = now;
  for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play') {
    score += step(b, flips, [held.ArrowLeft, held.ArrowRight]);
    if (b.y > 560) { if (--balls) b = newBall(); else mode = 'end'; }
  }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
