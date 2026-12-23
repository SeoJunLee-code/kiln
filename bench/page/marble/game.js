// Marble
const BLUE = '#2f6bff', YELLOW = '#ffd21f', GREEN = '#21c45a'
const START = [0, 1, 0]
let falls = 3, steps = 0, won = false, ball, gate = false, lift, cam = 0
const plate = (x, y, z, w, d, color = '#8f949f', rot) => body({ x, y, z, w, h: .5, d, rot, color, still: true, friction: .9 })
plate(0, 0, -4, 8, 14); plate(0, 1.13, -14.3, 4, 7.2, '#7a7f8c', [Math.sin(.16), 0, 0, Math.cos(.16)]); plate(0, 2.25, -22, 10, 9)
plate(9, 2.25, -22, 8.4, 1.6, '#7a7f8c'); plate(17, 2.25, -22, 8, 9)
lift = plate(17, 2.25, -28.7, 4, 4, '#b08a5a'); plate(17, 6, -35, 9, 8.4)
let coins = [[-2.5, .9, -8], [3.5, 3.1, -24], [9, 3.1, -22], [19, 3.1, -20], [15, 6.85, -34]].map(([x, y, z]) => ({ x, y, z }))
const born = () => { ball?.remove(); ball = body({ x: START[0], y: START[1], z: START[2], r: .5, color: BLUE, friction: .9, density: 1, bounce: .1 }) }
born()
const near = (a, d) => Math.hypot(ball.x - a.x, ball.y - a.y, ball.z - a.z) < d
function step() {
  steps++
  lift.y = 4.125 - Math.cos(steps / 90) * 1.875
  const dx = on('right') - on('left'), dz = on('down') - on('up')
  if (dx && ball.vx * dx < 8) ball.vx += dx * .2
  if (dz && ball.vz * dz < 8) ball.vz += dz * .2
  ball.vx *= .985; ball.vz *= .985
  const left = coins.filter(c => !near(c, 1))
  if (left.length < coins.length) beep(900, .15)
  coins = left; gate = !coins.length
  if (gate && near({ x: 17, y: 6.8, z: -37 }, 1.3)) { won = true; return go('over') }
  if (ball.y < -8) { beep(100, .4); if (--falls) born(); else go('over') }
}
function draw() {
  camera(ball.x, ball.y + 5, ball.z + 8.5, ball.x, ball.y, ball.z - 3, 55); sky('#aebfd2')
  for (const b of bodies) show(b)
  for (const c of coins) tube(c.x, c.y, c.z, .45, .12, YELLOW, [Math.PI / 2, 0, steps / 25])
  if (gate) { box(16, 7.4, -37, .4, 2.4, .4, GREEN); box(18, 7.4, -37, .4, 2.4, .4, GREEN); box(17, 8.7, -37, 2.4, .4, .4, GREEN) }
  coins.forEach((c, i) => rect(20 + i * 32, 18, 24, 24, YELLOW, 4)); for (let i = 0; i < falls; i++) rect(916 - i * 32, 18, 24, 24, BLUE, 4)
}
const page = (a, b) => { rect(0, 0, W, H, '#1c2530'); circle(480, 265, 26, BLUE); text(a, 480, 170, 72); text(b, 480, 350, 26, '#bcc7d4') }
function title() { page('MARBLE', 'Enter to start - arrows roll, take five coins, find the gate') }
function over() { page(won ? 'YOU WON' : 'YOU LOST', `${Math.round(steps / 60)} seconds - Enter to play again`) }

const put = (x, y, z) => Object.assign(ball, { x, y, z, vx: 0, vy: 0, vz: 0, spin: [0, 0, 0] })
check('title, then Enter', p => { p.ok(p.says('MARBLE') && p.says('Enter')); p.press('enter'); p.eq(p.page, 'play') })
check('a blue marble rests on a platform and is seen; five coins, three falls', p => { p.wait(90); p.near(ball.y, .75, .03); p.ok(p.see(BLUE, [300, 100, 360, 400]).length); p.eq([p.see(YELLOW, [0, 0, 400, 50]).length, p.see(BLUE, [700, 0, 260, 50]).length], [5, 3]) })
check('the arrows push it, no faster than 8 metres a second', p => { p.wait(60); for (const [k, a, s] of [['up', 'z', -1], ['down', 'z', 1], ['left', 'x', -1], ['right', 'x', 1]]) { put(0, .75, -4); p.hold(k, 25); p.ok((ball[a] - (a === 'z' ? -4 : 0)) * s > .5, k) } put(0, .75, 2); for (let i = 0; i < 60; i++) { p.hold('up', 1); p.ok(Math.abs(ball.vz) < 8.5) } p.ok(ball.vz < -5) })
check('it rolls by physics', p => { p.wait(30); p.hold('up', 40); p.ok(Math.hypot(...ball.spin) > 3) })
check('a coin is taken by rolling into it', p => { put(-2.5, .75, -5); p.hold('up', 60); p.eq(coins.length, 4); p.eq(p.see(YELLOW, [0, 0, 400, 50]).length, 4) })
check('the ramp and the bridge can be rolled', p => { put(0, .75, -6); for (let i = 0; i < 400 && ball.z > -19; i++) p.hold('up', 1); p.hold('down', 30); p.wait(40); p.near(ball.y, 3, .05); put(4, 3, -22); for (let i = 0; i < 400 && ball.x < 16; i++) p.hold('right', 1); p.near(ball.y, 3, .15) })
check('the lift carries it up', p => { p.until(() => lift.y < 2.3 && steps > 100, 700); put(17, 3, -28.7); p.wait(250); p.ok(ball.y > 6, `at ${ball.y}`); p.ok(near(lift, 1.2)) })
check('the gate is there when all coins are taken, and wins', p => { put(17, 6.75, -33); p.wait(1); p.eq(p.see(GREEN).length, 0); coins = []; p.wait(2); p.ok(p.see(GREEN).length); for (let i = 0; i < 200 && p.page === 'play'; i++) p.hold('up', 1); p.eq(p.page, 'over'); p.ok(p.says('won') && p.says('seconds')) })
check('a fall brings it back, coins stay taken; the third ends it as lost', p => { coins = coins.slice(1); for (let i = 2; i >= 0; i--) { put(30, 0, 0); p.until(() => falls === i, 200); if (i) { p.eq([ball.x, ball.z, coins.length], [0, 0, 4]); p.wait(1); p.eq(p.see(BLUE, [700, 0, 260, 50]).length, i) } } p.eq(p.page, 'over'); p.ok(p.says('lost')); p.press('enter'); p.eq([falls, coins.length], [3, 5]) })
