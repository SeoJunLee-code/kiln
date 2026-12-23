// Frogger
const RED = '#FF2020', ORANGE = '#FF9020', YELLOW = '#FFE020', GREEN = '#20D040', CYAN = '#20D0FF', BLUE = '#3050FF', MAGENTA = '#FF30D0'
const X = 80, Y = 60, C = 40, homes = [0, 0, 0, 0, 0], homeX = i => X + 55 + i * 160
let lives = 3, frog
const lanes = [2, 3, 4, 5, 7, 8, 9, 10].map((row, i) => ({ row, log: row < 6, v: (i % 2 ? 1 : -1) * (row < 6 ? 1 : 1.5), w: row < 6 ? 160 : 80, gap: row < 6 ? 120 : 200, off: i * 97 }))
const things = l => { const each = l.w + l.gap, n = Math.ceil(1100 / each); return Array.from({ length: n }, (_, k) => ({ x: ((k * each + l.off) % (n * each) + n * each) % (n * each) - 120, y: Y + (l.row - 1) * C + 5, w: l.w, h: 30 })) }
const born = () => { frog = { x: X + 9 * C + 5, y: Y + 405, w: 30, h: 30, row: 11 } }
born()
const die = () => { beep(110, .3); if (--lives) born(); else go('over') }
function step() {
  for (const l of lanes) l.off += l.v
  const dx = hit('right') - hit('left'), dy = hit('down') - hit('up')
  if (dx || dy) beep(500, .04)
  if (dy < 0 && frog.row === 2) {
    const i = homes.findIndex((h, i) => !h && Math.abs(frog.x + 15 - homeX(i) - 25) < 25)
    if (i >= 0) { homes[i] = 1; beep(900, .2); if (homes.every(h => h)) return go('over'); born() }
  } else frog.row = clamp(frog.row + dy, 2, 11)
  frog.y = Y + (frog.row - 1) * C + 5
  if (dx) frog.x = clamp(frog.x + dx * C, X, X + 770)
  const l = lanes.find(l => l.row === frog.row)
  if (!l) return
  const on = things(l).some(t => hits(t, l.log ? { x: frog.x + 14, y: frog.y, w: 2, h: 30 } : frog))
  if (l.log) { frog.x += l.v; if (!on || frog.x < X - 15 || frog.x > X + 785) die() } else if (on) die()
}
function draw() {
  rect(X, Y, 800, 40, '#3d4a3c'); rect(X, Y + 40, 800, 160, '#1d2a38'); rect(X, Y + 200, 800, 40, '#4c4c50'); rect(X, Y + 240, 800, 160, '#26262a'); rect(X, Y + 400, 800, 40, '#4c4c50')
  for (let i = 0; i < 60; i++) if (i % 20 < 20) rect(X + 10 + i % 20 * 40, Y + 279 + Math.floor(i / 20) * 40, 20, 2, '#55555a')
  homes.forEach((h, i) => rect(homeX(i), Y + 3, 50, 34, h ? YELLOW : MAGENTA))
  for (const l of lanes) for (const t of things(l)) rect(t.x, t.y, t.w, t.h, l.log ? ORANGE : RED)
  rect(frog.x, frog.y, 30, 30, GREEN)
  rect(0, 0, X, H, '#101114'); rect(X + 800, 0, X, H, '#101114'); rect(0, 0, W, Y, '#101114'); rect(0, Y + 440, W, 40, '#101114')
  for (let i = 0; i < lives; i++) rect(X + i * 36, 16, 28, 28, BLUE)
  text('Arrow keys hop', 790, 30, 16, '#888')
}
const page = (a, b, c) => { rect(0, 0, W, H, '#101114'); text(a, 480, 170, 72); rect(330, 240, 300, 50, c); text(b, 480, 350, 24, '#bbb') }
function title() { page('FROGGER', 'Enter to start - bring five frogs home', CYAN) }
function over() { page(homes.every(h => h) ? 'ALL HOME!' : 'GAME OVER', `${homes.filter(h => h).length} of 5 home - Enter to play again`, MAGENTA) }

const band = r => [X, Y + (r - 1) * C, 800, C]
check('title: a cyan bar and no other colour', p => { const b = p.see(CYAN)[0]; p.ok(b.w >= 200 && b.h >= 40); for (const c of [RED, ORANGE, YELLOW, GREEN, BLUE, MAGENTA]) p.eq(p.see(c).length, 0) })
check('the frog starts in row 11, column 10; one hop a press; not off the board', p => { const a = p.see(GREEN)[0]; p.eq([a.cx, a.cy], [460, 480]); p.ok(a.w >= 24 && a.w <= 36); p.hold('left', 30); p.eq(p.see(GREEN)[0].x, a.x - 40); p.press('down'); p.eq(p.see(GREEN)[0].y, a.y); p.press('left', 30); p.ok(p.see(GREEN)[0].x >= 80); p.press('right', 30); p.ok(p.see(GREEN)[0].x + 30 <= 880); lives = 1; for (const l of lanes) l.w = 0; p.press('up'); p.eq(p.see(GREEN)[0].y, a.y - 40) })
check('cars and logs: size, gaps, speed, neighbours the other way', p => { for (const [c, rows, lo, hi, gap] of [[RED, [7, 8, 9, 10], 60, 100, 160], [ORANGE, [2, 3, 4, 5], 120, 200, 80]]) { const v = rows.map(r => p.speed(c, band(r)).x); v.forEach((s, i) => { p.ok(Math.abs(s) >= 40 && Math.abs(s) <= 120, `row ${rows[i]} goes ${s}`); if (i) p.ok(s * v[i - 1] < 0) }); for (const r of rows) { const s = p.see(c, band(r)); p.ok(s.some(t => t.w >= lo && t.w <= hi)); s.slice(1).forEach((t, i) => p.ok(t.x - s[i].x - s[i].w >= gap && t.x - s[i].x - s[i].w <= (c === RED ? 999 : 160))) } } })
check('they come in again on the other side', p => { for (let i = 0; i < 20; i++) { p.wait(97); for (const r of [7, 8, 9, 10]) p.ok(p.see(RED, band(r)).length > 1); for (const r of [2, 3, 4, 5]) p.ok(p.see(ORANGE, band(r)).length > 1) } })
check('a car costs a life', p => { p.eq(p.see(BLUE, [0, 10, 960, 40]).length, 3); p.press('up'); p.until(() => lives < 3); p.eq(p.see(BLUE).length, 2); p.eq(frog.row, 11) })
check('a log carries the frog, off the board it is lost; the river costs a life', p => { const l = lanes[3], t = things(l).find(t => t.x > 300 && t.x < 600); frog.row = 5; frog.x = t.x + 60; const x = frog.x; p.wait(30); p.near(frog.x, x + 30, .1); p.until(() => lives < 3); frog.row = 5; frog.x = things(l).find(t => t.x > 200).x - 60; p.press('shift'); p.eq(lives, 1) })
const home = (p, i) => { frog.row = 2; frog.x = homeX(i) + 10; lanes[0].off = homeX(i) + 60; p.press('up') }
check('homes fill, the bank and a filled one do nothing, all five end it', p => { p.eq(p.see(MAGENTA, band(1)).length, 5); home(p, 0); p.eq([p.see(YELLOW).length, frog.row], [1, 11]); home(p, 0); p.eq([frog.row, lives], [2, 3]); frog.x = homeX(0) + 90; lanes[0].off = frog.x + 60; p.press('up'); p.eq([frog.row, lives], [2, 3]); for (let i = 1; i < 5; i++) home(p, i); p.eq(p.page, 'over'); p.ok(p.see(MAGENTA)[0].w >= 200) })
check('the last life ends it, Enter begins anew', p => { homes[1] = 1; lives = 1; p.press('up'); p.until(() => p.page === 'over'); p.press('enter'); p.eq([lives, homes], [3, [0, 0, 0, 0, 0]]) })
