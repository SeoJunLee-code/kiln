// Breakout
const COLORS = ['#e8382f', '#f08a24', '#f2d02c', '#38b84a'], CYAN = '#22ccee', WHITE = '#ffffff', GREY = '#8a8d98'
let bricks = [], pad = { x: 420, y: 500, w: 120, h: 16 }, ball, balls = 3, score = 0
for (let i = 0; i < 40; i++) bricks.push({ x: 35 + i % 10 * 90, y: 70 + Math.floor(i / 10) * 34, w: 80, h: 24, color: COLORS[Math.floor(i / 10)] })
const born = () => { ball = { x: 480, y: 491, r: 9, vx: 0, vy: 0, wait: true } }
born()
function step() {
  pad.x = clamp(pad.x + (on('right') - on('left')) * 8, 0, W - pad.w)
  if (ball.wait) { ball.x = pad.x + 60; if (hit('space')) { ball.wait = false; ball.vx = 1.5; ball.vy = -Math.sqrt(49 - 2.25) } return }
  for (const a of ['x', 'y']) {
    const v = 'v' + a
    ball[a] += ball[v]
    const b = bricks.find(b => hits(ball, b))
    if (b) { ball[a] -= ball[v]; ball[v] *= -1; bricks = bricks.filter(c => c !== b); score += 10; beep(400 + score) }
  }
  if (ball.x < 9 || ball.x > W - 9) { ball.vx *= -1; ball.x = clamp(ball.x, 9, W - 9) }
  if (ball.y < 9) { ball.vy *= -1; ball.y = 9 }
  if (ball.vy > 0 && hits(ball, pad)) { const a = clamp((ball.x - pad.x - 60) / 60, -1, 1) * 1.1; ball.vx = Math.sin(a) * 7; ball.vy = -Math.cos(a) * 7; ball.y = 490; beep(220) }
  if (!bricks.length) return go('over')
  if (ball.y > H + 20) { beep(90, .4); if (--balls) born(); else go('over') }
}
function draw() {
  rect(0, 0, W, H, '#14151b'); rect(0, 0, W, 44, '#1d1f28')
  for (const b of bricks) { rect(b.x, b.y + 3, b.w, b.h, '#0b0c10', 5); rect(b.x, b.y, b.w, b.h, b.color, 5) }
  rect(pad.x, pad.y, pad.w, pad.h, WHITE, 8); circle(ball.x, ball.y, 9, CYAN)
  for (let i = 0; i < balls; i++) circle(26 + i * 26, 22, 8, GREY)
  text(score, 936, 22, 26, '#ddd', 'right')
}
const page = (a, b) => { rect(0, 0, W, H, '#14151b'); COLORS.forEach((c, i) => rect(330 + i * 76, 250, 70, 20, c, 5)); text(a, 480, 170, 72); text(b, 480, 340, 26, '#bbb') }
function title() { page('BREAKOUT', 'Enter to start - arrows move, Space sends the ball') }
function over() { page(bricks.length ? 'YOU LOST' : 'YOU WON', `Score ${score} - Enter to play again`) }

const fly = (x, y, vx, vy) => Object.assign(ball, { x, y, vx, vy, wait: false })
check('title, then Enter', p => { p.ok(p.says('Enter')); p.press('enter'); p.eq(p.page, 'play') })
check('the paddle: 120 x 16, 480 a second, stays in view', p => { const a = p.see(WHITE, [0, 480, 960, 60])[0]; p.eq([a.w, a.h], [120, 16]); p.hold('left', 30); p.eq(p.see(WHITE, [0, 480, 960, 60])[0].x, a.x - 240); p.hold('left', 60); p.eq(pad.x, 0); p.hold('right', 200); p.eq(pad.x, 840) })
check('40 bricks, a colour a row, in the upper half', p => { let y = 0; for (const c of COLORS) { const s = p.see(c); p.eq(s.length, 10); p.ok(s[0].y > y && s[9].y + s[9].h < 270); p.eq(s[0].y, s[9].y); y = s[0].y } })
check('the ball waits, goes with the paddle, Space sends it up at 420', p => { p.wait(20); p.hold('left', 20); const b = p.see(CYAN)[0]; p.near(b.cx, pad.x + 60, 1); p.ok(b.w >= 14 && b.w <= 20); p.press('space'); const s = p.speed(CYAN); p.ok(s.y < 0); p.near(Math.hypot(s.x, s.y), 420, 12) })
check('it bounces off the three walls', p => { fly(20, 300, -7, 0); p.wait(4); p.ok(ball.vx > 0); fly(940, 300, 7, 0); p.wait(4); p.ok(ball.vx < 0); bricks = bricks.slice(-1); fly(100, 20, 0, -7); p.wait(4); p.ok(ball.vy > 0) })
check('a brick that is hit is gone, 10 points, the ball turns back', p => { fly(500, 240, 0, -7); p.until(() => score); p.eq([bricks.length, score, ball.vy], [39, 10, 7]); p.eq(p.see(COLORS[3]).length, 9); p.ok(p.says('10')); fly(480, 185, 4.95, 4.95); bricks = [{ x: 500, y: 150, w: 80, h: 100, color: COLORS[0] }]; p.wait(5); p.ok(ball.vx < 0) })
check('the paddle sends it to the side it was met on, always at 420', p => { for (const [d, s] of [[-50, -1], [-20, -1], [20, 1], [50, 1]]) { fly(pad.x + 60 + d, 480, 0, 7); p.wait(4); p.eq(Math.sign(ball.vx), s); p.ok(ball.vy < 0); p.near(Math.hypot(ball.vx, ball.vy) * 60, 420, .1); if (d === 50) p.ok(ball.vx > 4.5); if (d === 20) p.ok(ball.vx < 3) } })
check('a lost ball takes a dot, the next waits, the third ends it as lost', p => { for (let i = 2; i >= 0; i--) { p.eq(p.see(GREY).length, i + 1); fly(5, 530, 0, 7); p.wait(6); if (i) p.ok(ball.wait) } p.eq(p.page, 'over'); p.ok(p.says('lost') && p.says('Score 0')); p.press('enter'); p.eq([balls, score, bricks.length], [3, 0, 40]) })
check('all bricks gone wins', p => { bricks = bricks.slice(0, 1); score = 390; const b = bricks[0]; fly(b.x + 40, b.y + 60, 0, -7); p.until(() => p.page === 'over', 60); p.ok(p.says('won') && p.says('400')) })
