// Pinball
const ORANGE = '#FF9020', YELLOW = '#FFE020', GREEN = '#20D040', CYAN = '#20D0FF', BLUE = '#3050FF', MAGENTA = '#FF30D0'
let balls = 3, score = 0, ball, waiting = true, slow = 0
gravity(0, 800)
const wall = (...line) => body({ line, thick: 10, still: true, bounce: .4, friction: .1, color: '#8a8d98' })
const arc = []; for (let i = 0; i <= 24; i++) { const a = Math.PI * (1 + i / 24); arc.push([480 + 210 * Math.cos(a), 265 + 210 * Math.sin(a)]) }
wall([270, 410], ...arc, [690, 540]); wall([645, 250], [645, 540]); wall([270, 410], [385, 478]); wall([645, 400], [530, 478])
body({ x: 667, y: 536, w: 44, h: 10, still: true, color: '#8a8d98' })
const bumpers = [[322, 232], [440, 190], [560, 200], [500, 280]].map(([x, y]) => body({ x, y, r: 26, still: true, color: ORANGE, glow: 0 }))
const flip = (x, s) => body({ x, y: 482, points: [[0, -8], [s * 60, -5], [s * 60, 5], [0, 8]], still: true, angle: s * .45, side: s, bounce: 0, color: CYAN })
const left = flip(388, 1), right = flip(527, -1)
const born = () => { ball = body({ x: 667, y: 520, r: 9, color: YELLOW, bounce: .3, friction: .1, density: 1 }); waiting = true }
born()
function step() {
  for (const f of [left, right]) { const to = f.side * (on(f === left ? 'left' : 'right') ? -.5 : .45); f.angle += clamp(to - f.angle, -.22, .22) }
  if (waiting && hit('space')) { ball.vy = -1050 - random(120); waiting = false; beep(200, .2) }
  for (const b of bumpers) {
    b.glow = Math.max(0, b.glow - 1)
    if (b.hits.includes(ball)) { const dx = ball.x - b.x, dy = ball.y - b.y, d = Math.hypot(dx, dy); ball.vx = dx / d * 480; ball.vy = dy / d * 480; score++; b.glow = 10; beep(700, .06) }
  }
  slow = !waiting && Math.hypot(ball.vx, ball.vy) < 15 ? slow + 1 : 0
  if (slow > 90) { ball.vx = random(-200, 200); ball.vy = -300 }
  if (!waiting && ball.x > 645 && ball.y > 515 && Math.abs(ball.vy) < 5) waiting = true
  if (ball.y > 560) { ball.remove(); beep(90, .5); if (--balls) born(); else go('over') }
}
function draw() {
  rect(0, 0, W, H, '#15161a'); ctx.fillStyle = '#23252d'; ctx.beginPath(); ctx.arc(480, 265, 210, Math.PI, 0); ctx.lineTo(690, 540); ctx.lineTo(270, 540); ctx.fill()
  for (const b of bumpers) circle(b.x, b.y, 32 + b.glow / 2, b.glow ? '#ddd' : '#555')
  for (const b of bodies) show(b)
  rect(0, 0, W, 40, '#0c0d10'); rect(0, 0, Math.min(W, score * 8), 16, BLUE)
  for (let i = 0; i < balls; i++) rect(10 + i * 24, 20, 16, 16, GREEN)
  text('Left and Right: flippers', 130, 300, 17, '#888'); text('Space: shoot', 130, 326, 17, '#888')
}
const page = (a, b, c) => { rect(0, 0, W, H, '#15161a'); text(a, 480, 170, 72); rect(330, 240, 300, 50, c); text(b, 480, 350, 24, '#bbb') }
function title() { page('PINBALL', 'Enter to start', CYAN) }
function over() { page('GAME OVER', `${score} hits - Enter to play again`, MAGENTA) }

check('title: a cyan bar and no other colour', p => { const b = p.see(CYAN)[0]; p.ok(b.w >= 200 && b.h >= 40); for (const c of [ORANGE, YELLOW, GREEN, BLUE, MAGENTA]) p.eq(p.see(c).length, 0) })
check('one ball, three bumpers in the upper half, two flippers with a gap, no score yet', p => { const b = p.see(YELLOW); p.eq(b.length, 1); p.ok(b[0].w >= 14 && b[0].w <= 24); p.ok(p.see(ORANGE).filter(s => s.cy < 290).length >= 3); const [l, r] = p.see(CYAN); p.ok(r.x - l.x - l.w > 10); p.ok(l.y > 440); p.eq(p.see(BLUE).length, 0); p.eq(p.see(GREEN, [0, 0, 960, 40]).length, 3) })
check('the ball waits for Space, then reaches the bumpers and scores', p => { const y = p.see(YELLOW)[0].y; p.wait(60); p.near(p.see(YELLOW)[0].y, y, 6); p.press('space'); p.until(() => score > 0, 600); p.wait(1); p.ok(p.see(BLUE, [0, 0, 960, 40])[0].w >= 5); const w = p.see(BLUE)[0].w, s = score; score = s + 1; p.ok(p.see(BLUE)[0].w >= w + 5) })
check('it falls faster and faster', p => { ball.x = 330; ball.y = 300; waiting = false; p.wait(5); const a = ball.vy; p.wait(5); p.near(ball.vy - a, 67, 3) })
check('a held flipper is up, and shoots the ball up the table', p => { const a = p.see(CYAN)[0]; p.hold('left', 10); p.ok(p.see(CYAN)[0].y < a.y - 15); p.wait(20); waiting = false; ball.x = 425; ball.y = 470; ball.vx = ball.vy = 0; p.wait(6); p.hold('left', 6); p.ok(ball.vy < -300, `up at ${ball.vy}`); p.hold('right', 10); p.ok(p.see(CYAN)[1].y < a.y - 15) })
check('a lost ball takes a square, the third ends it', p => { for (let i = 2; i >= 0; i--) { waiting = false; ball.x = 457; ball.y = 545; p.wait(20); if (i) { p.eq(p.see(GREEN, [0, 0, 960, 40]).length, i); p.ok(waiting) } } p.eq(p.page, 'over'); p.ok(p.see(MAGENTA)[0].w >= 200); p.press('enter'); p.eq([balls, score], [3, 0]) })
check('it never sticks and never leaves but at the bottom', p => { for (let i = 0; i < 5 && p.page === 'play'; i++) { p.press('space'); let n = 0; while (!waiting && p.page === 'play' && n++ < 3000) { p.hold(n % 40 < 20 ? 'left' : 'right', 1); p.ok(ball.x > 265 && ball.x < 695 && ball.y > 50, `at ${ball.x}, ${ball.y}`) } p.ok(n < 3000 || score > 20, 'stuck') } })
