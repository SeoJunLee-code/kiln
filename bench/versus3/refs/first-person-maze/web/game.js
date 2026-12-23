import { KEY, newGame, OUT, ray, step } from './maze.js';
const c = document.getElementById('c').getContext('2d'), held = {}, F = 520, EYE = 0.8, TALL = 1.25;
let mode = 'title', g = newGame(), t = 0;
addEventListener('keydown', (e) => { held[e.key] = true; if (e.key === 'Enter' && mode !== 'play') { g = newGame(); mode = 'play'; } });
addEventListener('keyup', (e) => { held[e.key] = false; });
function text(s, y, size, colour = '#ddd') { c.fillStyle = colour; c.font = `${size}px sans-serif`; c.textAlign = 'center'; c.fillText(s, 480, y); }
function rect(x, y, w, h, colour) { c.fillStyle = colour; c.fillRect(x, y, w, h); }
function draw() {
  rect(0, 0, 960, 540, '#101215');
  if (mode !== 'play') { rect(280, 150, 400, 50, mode === 'title' ? '#20D0FF' : '#FF30D0'); text(mode === 'title' ? 'THE MAZE' : 'You are out', 290, 56); text('Enter to play', 340, 24, '#999'); return; }
  rect(0, 270, 960, 270, '#3b3731');
  const far = [];
  for (let x = 0; x < 960; x += 2) {
    const off = Math.atan((x + 1 - 480) / F), r = ray(g, g.a + off), d = Math.max(0.05, r.d * Math.cos(off)), shade = Math.max(0.25, 1 - d / 9) * (r.side ? 0.75 : 1);
    far.push(d);
    const y = 270 - (TALL - EYE) * F / d, h = TALL * F / d, v = Math.round(190 * shade);
    rect(x, y, 2, h, r.kind === 2 ? `rgb(${Math.round(150 + 105 * shade)},25,25)` : `rgb(${v},${v},${Math.round(v * 1.05)})`);
  }
  const things = [[OUT[0] + 0.5, OUT[1] + 0.5, 0.35, 0, 1.2, '#20D040']];
  if (!g.key) things.push([...KEY, 0.25, 0.68 + 0.03 * Math.sin(t / 20), 0.93, '#FFE020']);
  for (const [x, y, w, low, high, colour] of things) {
    const dx = x - g.x, dy = y - g.y, d = dx * Math.cos(g.a) + dy * Math.sin(g.a), side = -dx * Math.sin(g.a) + dy * Math.cos(g.a);
    if (d < 0.1) continue;
    for (let px = Math.round((480 + (side - w / 2) * F / d) / 2) * 2; px < 480 + (side + w / 2) * F / d; px += 2) if (px >= 0 && px < 960 && far[px / 2] > d) rect(px, 270 - (high - EYE) * F / d, 2, (high - low) * F / d, colour);
  }
  if (g.key) rect(900, 20, 30, 30, '#FFE020');
}
let last = performance.now(), acc = 0;
function frame(now) {
  acc = Math.min(acc + now - last, 200); last = now;
  for (; acc >= 1000 / 60 - 0.01; acc -= 1000 / 60) if (mode === 'play') { t++; step(g, (held.ArrowUp ? 1 : 0) - (held.ArrowDown ? 1 : 0), (held.ArrowRight ? 1 : 0) - (held.ArrowLeft ? 1 : 0)); if (g.over) mode = 'end'; }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
