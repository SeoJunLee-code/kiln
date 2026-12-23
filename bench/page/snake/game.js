// Snake
const RED = '#FF2020', YELLOW = '#FFE020', GREEN = '#20D040', CYAN = '#20D0FF', BLUE = '#3050FF', MAGENTA = '#FF30D0'
const X = 80, Y = 50, C = 40
let snake = [[10, 6], [9, 6], [8, 6]], dir = [1, 0], next = [1, 0], score = 0, clock = 0, paused = false, food
const free = () => { const f = []; for (let x = 0; x < 20; x++) for (let y = 0; y < 12; y++) if (!snake.some(s => s[0] === x && s[1] === y)) f.push([x, y]); return f }
food = pick(free())
const turn = (x, y) => { if (x !== -dir[0] || y !== -dir[1]) next = [x, y] }
function step() {
  if (hit('p')) paused = !paused
  if (paused) return
  if (hit('left')) turn(-1, 0); if (hit('right')) turn(1, 0); if (hit('up')) turn(0, -1); if (hit('down')) turn(0, 1)
  if (++clock % 8) return
  dir = next
  const [x, y] = [snake[0][0] + dir[0], snake[0][1] + dir[1]], eats = x === food[0] && y === food[1]
  if (!eats) snake.pop()
  if (x < 0 || y < 0 || x > 19 || y > 11 || snake.some(s => s[0] === x && s[1] === y)) { beep(110, .4); return go('over') }
  snake.unshift([x, y])
  if (eats) { score++; food = pick(free()); beep(660) }
}
const cell = ([x, y], c, r = 6) => rect(X + x * C + 4, Y + y * C + 4, 32, 32, c, r)
function draw() {
  rect(0, 0, W, H, '#15161a'); rect(X - 4, Y - 4, 808, 488, '#4a4c55', 6); rect(X, Y, 800, 480, '#1f2127')
  for (let i = 0; i < 240; i++) if ((i + Math.floor(i / 20)) % 2) rect(X + i % 20 * C, Y + Math.floor(i / 20) * C, C, C, '#23252c')
  cell(food, RED, 14); snake.forEach((s, i) => cell(s, i ? GREEN : YELLOW))
  for (let i = 0; i < score; i++) rect(X + i * 26, 14, 20, 20, BLUE)
  if (paused) text('PAUSED', 480, 290, 48, '#ddd')
}
const page = (a, b, c) => { rect(0, 0, W, H, '#15161a'); text(a, 480, 170, 72); rect(330, 240, 300, 50, c); text(b, 480, 350, 24, '#bbb') }
function title() { page('SNAKE', 'Enter to start - arrows turn, P pauses', CYAN) }
function over() { page('GAME OVER', `${score} eaten - Enter to play again`, MAGENTA) }

check('title: a cyan bar and no other colour', p => { const b = p.see(CYAN)[0]; p.ok(b.w >= 200 && b.h >= 40); for (const c of [RED, YELLOW, GREEN, BLUE, MAGENTA]) p.eq(p.see(c).length, 0) })
check('three cells in the middle, going right one cell every 8 steps', p => { p.eq(snake.length, 3); const a = p.see(YELLOW)[0]; p.near(a.cx, 480, 41); p.near(a.cy, 290, 41); p.wait(8); p.eq(p.see(YELLOW)[0].x, a.x + 40); p.wait(7); p.eq(p.see(YELLOW)[0].x, a.x + 40); p.wait(1); p.eq(p.see(YELLOW)[0].x, a.x + 80) })
check('arrows turn it, never back on itself', p => { p.press('left'); p.wait(8); p.eq(dir, [1, 0]); p.press('up'); p.wait(8); p.eq(dir, [0, -1]); p.press('down'); p.wait(8); p.eq(dir, [0, -1]); p.press('left'); p.wait(8); p.eq(dir, [-1, 0]); p.press('down'); p.wait(8); p.eq(dir, [0, 1]) })
check('food makes it longer, scores a blue square and comes again on a free cell', p => { for (let i = 1; i < 4; i++) { food = [snake[0][0] + 1, 6]; p.wait(8); p.eq(snake.length, 3 + i); p.eq(p.see(BLUE, [0, 10, 960, 30]).length, i); p.eq(p.see(RED).length, 1); p.ok(!snake.some(s => s + '' === food + '')) } })
check('everything stays in its cell', p => { for (const c of [RED, YELLOW]) { const s = p.see(c)[0]; p.eq([s.w, s.h, (s.x - 80) % 40, (s.y - 50) % 40], [32, 32, 4, 4]) } })
check('the edge ends it, Enter begins anew', p => { food = [0, 0]; p.until(() => p.page === 'over', 100); p.eq(snake[0][0], 19); p.ok(p.see(MAGENTA)[0].w >= 200); p.press('enter'); p.eq(p.page, 'play'); p.eq([snake.length, score], [3, 0]) })
check('its own body ends it', p => { food = [0, 0]; snake = [[10, 6], [9, 6], [8, 6], [7, 6], [6, 6]]; for (const k of ['up', 'left', 'down']) { p.press(k); p.wait(7) } p.eq(p.page, 'over') })
check('P stops it and lets it go on', p => { p.press('p'); const x = snake[0][0]; p.wait(40); p.eq(snake[0][0], x); p.press('p'); p.wait(16); p.ok(snake[0][0] > x) })
