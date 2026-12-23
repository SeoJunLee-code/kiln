'use strict';
const canvas = document.getElementById('c'), ctx = canvas.getContext('2d');
const W = 960, H = 540, SPEED = 420, DT = 1 / 60;
const COLORS = ['#e8382f', '#f08a24', '#f2d02c', '#38b84a'];
const keys = {};
let state = 'title', bricks, paddle, ball, balls, score, won;

function newBall() { ball = { x: paddle.x + paddle.w / 2, y: paddle.y - 9, r: 9, vx: 0, vy: 0, waiting: true }; }
function newGame() {
  state = 'play'; balls = 3; score = 0; won = false;
  paddle = { x: 420, y: 500, w: 120, h: 16 };
  bricks = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) bricks.push({ x: 35 + c * 90, y: 70 + r * 34, w: 80, h: 24, color: COLORS[r] });
  newBall();
}
function launch() {
  if (state !== 'play' || !ball.waiting) return;
  ball.waiting = false; ball.vx = 90; ball.vy = -Math.sqrt(SPEED * SPEED - 90 * 90);
}
function touches(b, r) {
  const dx = b.x - Math.max(r.x, Math.min(b.x, r.x + r.w)), dy = b.y - Math.max(r.y, Math.min(b.y, r.y + r.h));
  return dx * dx + dy * dy < b.r * b.r;
}
function hitBrick() {
  const i = bricks.findIndex(b => touches(ball, b));
  if (i < 0) return false;
  bricks.splice(i, 1); score += 10;
  return true;
}
function step() {
  if (state !== 'play') return;
  const dir = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
  paddle.x = Math.max(0, Math.min(W - paddle.w, paddle.x + dir * 480 * DT));
  if (ball.waiting) { ball.x = paddle.x + paddle.w / 2; return; }
  ball.x += ball.vx * DT;
  if (hitBrick()) { ball.x -= ball.vx * DT; ball.vx *= -1; }
  ball.y += ball.vy * DT;
  if (hitBrick()) { ball.y -= ball.vy * DT; ball.vy *= -1; }
  if (ball.x < ball.r) { ball.x = ball.r; ball.vx = Math.abs(ball.vx); }
  if (ball.x > W - ball.r) { ball.x = W - ball.r; ball.vx = -Math.abs(ball.vx); }
  if (ball.y < ball.r) { ball.y = ball.r; ball.vy = Math.abs(ball.vy); }
  if (ball.vy > 0 && touches(ball, paddle)) {
    const off = Math.max(-1, Math.min(1, (ball.x - paddle.x - paddle.w / 2) / (paddle.w / 2))), a = off * 1.1;
    ball.vx = Math.sin(a) * SPEED; ball.vy = -Math.cos(a) * SPEED; ball.y = paddle.y - ball.r;
  }
  if (!bricks.length) { won = true; state = 'end'; return; }
  if (ball.y > H + ball.r) { balls--; if (balls > 0) newBall(); else state = 'end'; }
}
addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'Space') launch();
  if (e.code === 'Enter' && state !== 'play') newGame();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function text(s, x, y, size, color, align = 'center') { ctx.fillStyle = color; ctx.font = `600 ${size}px system-ui, sans-serif`; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y); }
function box(x, y, w, h, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
function dot(x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
function draw() {
  ctx.fillStyle = '#14151b'; ctx.fillRect(0, 0, W, H);
  if (state !== 'play') {
    COLORS.forEach((c, i) => box(330 + i * 76, 250, 70, 20, 5, c));
    text(state === 'title' ? 'BREAKOUT' : won ? 'YOU WON' : 'YOU LOST', W / 2, 170, 72, '#fff');
    text(state === 'title' ? 'Enter to start - arrows move, Space sends the ball' : `Score ${score} - Enter to play again`, W / 2, 340, 26, '#bbb');
    return;
  }
  ctx.fillStyle = '#1d1f28'; ctx.fillRect(0, 0, W, 44);
  for (const b of bricks) { box(b.x, b.y + 3, b.w, b.h, 5, '#0b0c10'); box(b.x, b.y, b.w, b.h, 5, b.color); }
  box(paddle.x, paddle.y, paddle.w, paddle.h, 8, '#ffffff');
  dot(ball.x, ball.y, ball.r, '#22ccee');
  for (let i = 0; i < balls; i++) dot(26 + i * 26, 22, 8, '#8a8d98');
  text(score, W - 24, 22, 26, '#ddd', 'right');
}
let last = 0, acc = 0;
function frame(now) {
  acc += Math.min(0.25, (now - (last || now)) / 1000); last = now;
  while (acc >= DT) { step(); acc -= DT; }
  draw(); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__game = { get state() { return state; }, get ball() { return ball; }, get paddle() { return paddle; }, get bricks() { return bricks; }, set bricks(b) { bricks = b; }, get balls() { return balls; }, get score() { return score; }, get won() { return won; }, step, draw, launch };
