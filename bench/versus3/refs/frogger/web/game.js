import { HOMES, hop, LANES, newGame, rowY, SIZE, step, things, X0, X1 } from './board.js';
const c = document.getElementById('c').getContext('2d'), DIR = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
let mode = 'title', g = newGame();
addEventListener('keydown', (e) => { if (e.repeat) return; if (e.key === 'Enter' && mode !== 'play') { g = newGame(); mode = 'play'; } else if (mode === 'play' && DIR[e.key]) hop(g, ...DIR[e.key]); });
function text(s, y, size, colour = '#ddd') { c.fillStyle = colour; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.fillText(s, 480, y); }
function rect(x, y, w, h, colour) { c.fillStyle = colour; c.fillRect(x, y, w, h); }
function draw() {
  rect(0, 0, 960, 540, '#101215');
  if (mode !== 'play') { rect(280, 150, 400, 50, mode === 'title' ? '#20D0FF' : '#FF30D0'); text(mode === 'title' ? 'FROGGER' : g.lives ? 'All home!' : 'Game over', 290, 56); text('Enter to play', 340, 24, '#999'); return; }
  rect(X0, 60, 800, 40, '#3a3f3a'); rect(X0, 100, 800, 160, '#20262e'); rect(X0, 260, 800, 40, '#3a3f3a'); rect(X0, 300, 800, 160, '#1b1b1e'); rect(X0, 460, 800, 40, '#3a3f3a');
  c.save(); c.beginPath(); c.rect(X0, 60, 800, 440); c.clip();
  HOMES.forEach((x, i) => rect(x - 25, 64, 50, 32, g.full[i] ? '#FFE020' : '#FF30D0'));
  for (const l of LANES) for (const x of things(g, l)) rect(x, rowY(l.row) - (l.log ? 16 : 14), l.long, l.log ? 32 : 28, l.log ? '#FF9020' : '#FF2020');
  rect(g.frog.x - SIZE / 2, rowY(g.frog.row) - SIZE / 2, SIZE, SIZE, '#20D040');
  c.restore();
  for (let i = 0; i < g.lives; i++) rect(X0 + i * 28, 20, 18, 18, '#3050FF');
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + now - last, 200); last = now;
  for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play') { step(g); if (g.over) mode = 'end'; }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
