import { newGame, turn, tick, W, H } from './rules.js';
let c;
const C = 40, X = 80, Y = 50, EVERY = 8;
let mode = 'play', g = newGame(Math.random), n = 0, paused = false;
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'Enter' && mode !== 'play') { g = newGame(Math.random); n = 0; paused = false; mode = 'play'; }
  else if (e.key === 'p' && mode === 'play') paused = !paused;
  else if (mode === 'play' && !paused) turn(g, e.key);
});
function text(s, y, size, colour = '#ddd') { c.fillStyle = colour; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.fillText(s, 480, y); }
function cell(p, colour, m = 4) { c.fillStyle = colour; c.fillRect(X + p[0] * C + m, Y + p[1] * C + m, C - 2 * m, C - 2 * m); }
function draw() {
  c.fillStyle = '#15171c'; c.fillRect(0, 0, 960, 540);
  if (mode === 'title') { c.fillStyle = '#20D0FF'; c.fillRect(280, 150, 400, 50); text('SNAKE', 280, 60); text('Enter to start', 340, 24, '#999'); return; }
  c.fillStyle = '#23262d'; c.fillRect(X, Y, W * C, H * C);
  cell(g.food, '#FF2020', 7);
  g.body.slice(1).forEach((p) => cell(p, '#20D040'));
  cell(g.body[0], '#FFE020');
  c.fillStyle = '#3050FF';
  for (let i = 0; i < g.score; i++) c.fillRect(X + i * 22, 16, 16, 16);
  if (paused) text('Paused', 290, 48);
  if (mode === 'end') { c.fillStyle = '#FF30D0'; c.fillRect(280, 200, 400, 50); text(`Game over: ${g.score}`, 310, 40); text('Enter for a new game', 350, 22, '#bbb'); }
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + now - last, 200); last = now;
  for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play' && !paused && ++n % EVERY === 0 && !tick(g, Math.random)) mode = 'end';
  draw(); requestAnimationFrame(frame);
}
export function begin(look) {
  const canvas = Object.assign(document.createElement('canvas'), look);
  document.body.append(canvas); c = canvas.getContext('2d'); last = performance.now(); requestAnimationFrame(frame);
}
