// Memory cards
const RED = '#FF2020', ORANGE = '#FF9020', YELLOW = '#FFE020', GREEN = '#20D040', CYAN = '#20D0FF', BLUE = '#3050FF', MAGENTA = '#FF30D0'
let big = localStorage.getItem('big') === '1', locked = false
const COLORS = big ? [RED, ORANGE, YELLOW, GREEN, BLUE, MAGENTA] : shuffle([RED, ORANGE, YELLOW, GREEN, BLUE, MAGENTA]).slice(0, 3), cols = big ? 4 : 3
const cards = shuffle([...COLORS, ...COLORS]).map((color, i) => ({ color, up: false, x: 480 - cols * 70 + 10 + i % cols * 140, y: 270 - (big ? 3 : 2) * 75 + 10 + Math.floor(i / cols) * 150, w: 120, h: 130 }))
let first
function step() {
  if (hit('escape')) return go('menu')
  if (locked || !mouse.hit) return
  const c = cards.find(c => hits(c, { x: mouse.x, y: mouse.y, r: .5 }))
  if (!c || c.up) return
  c.up = true; beep(500, .05)
  if (!first) { first = c; return }
  const other = first; first = undefined
  if (c.color !== other.color) { locked = true; after(60, () => { c.up = other.up = false; locked = false }) }
  else if (cards.every(c => c.up)) { locked = true; after(60, () => go('over')) }
}
const back = () => rect(0, 0, W, H, '#1b1c21')
function draw() {
  back()
  for (const c of cards) { rect(c.x - 3, c.y + 2, c.w + 6, c.h + 5, '#0d0e11', 12); rect(c.x, c.y, c.w, c.h, c.up ? c.color : CYAN, 8) }
  text('Escape: menu', 90, 515, 16, '#888')
}
function title() { back(); text('MEMORY', 480, 170, 72); rect(330, 240, 300, 50, CYAN); text('Press Enter', 480, 350, 24, '#bbb'); if (hit('enter')) go('menu') }
function menu() {
  back(); text('MENU', 480, 90, 48)
  if (button('Play', 360, 160, 240, 70, GREEN)) go('play')
  if (button('Size', 360, 255, 240, 70, BLUE)) { big = !big; localStorage.setItem('big', big ? '1' : '0') }
  if (button('Help', 360, 350, 240, 70, ORANGE)) go('help')
  text(big ? 'Large deal: 12 cards' : 'Small deal: 6 cards', 480, 465, 24, '#ccc')
}
function help() {
  back(); text('HOW TO PLAY', 480, 100, 44)
  ;['Click a card to turn it over, then another.', 'Two of the same colour stay face up.', 'Others turn back after a second.', 'Find every pair to win.'].forEach((s, i) => text(s, 480, 185 + i * 42, 24, '#ccc'))
  if (button('Back', 400, 400, 160, 60, YELLOW)) go('menu')
}
function over() { back(); text('ALL PAIRS FOUND', 480, 170, 60); rect(330, 240, 300, 50, MAGENTA); text('Enter deals again - Escape goes to the menu', 480, 350, 24, '#bbb'); if (hit('escape')) go('menu') }

const play = p => { if (p.page === 'title') p.press('enter'); if (p.page === 'menu') p.click(p.see(GREEN)[0]) }
const win = p => { for (const c of cards) if (!c.up) for (const d of cards.filter(d => d.color === c.color)) p.click(d.x + 60, d.y + 65) }
check('title: a cyan bar and no other colour; Enter leads to the menu', p => { const b = p.see(CYAN)[0]; p.ok(b.w >= 200 && b.h >= 40); for (const c of COLORS) p.eq(p.see(c).length, 0); p.press('enter'); p.eq(p.page, 'menu') })
check('three buttons, one above the other', p => { const [g, b, o] = [GREEN, BLUE, ORANGE].map(c => p.see(c)[0]); for (const s of [g, b, o]) p.ok(s.w >= 200 && s.h >= 50); p.ok(g.y + g.h < b.y && b.y + b.h < o.y); for (const w of ['Play', 'Size', 'Help']) p.ok(p.says(w)) })
check('Size changes the deal, and it is kept when the game is opened again', p => { p.ok(p.says('6 cards')); play(p); p.eq(p.see(CYAN).length, 6); p.press('escape'); p.click(p.see(BLUE)[0]); p.ok(p.says('12 cards')); play(p); p.eq(p.see(CYAN).length, 12); p.reopen(); p.press('enter'); p.ok(p.says('12 cards')) })
check('Help explains, without the three buttons; yellow goes back', p => { p.click(p.see(ORANGE)[0]); p.eq(p.page, 'help'); p.eq([GREEN, BLUE, ORANGE].map(c => p.see(c).length), [0, 0, 0]); const y = p.see(YELLOW)[0]; p.ok(y.w >= 100 && y.h >= 40); p.click(y); p.eq(p.page, 'menu') })
check('cards: big enough, 10 pixels apart, in view, each colour twice', p => { p.click(p.see(BLUE)[0]); play(p); const s = p.see(CYAN); for (const c of s) p.ok(c.w >= 60 && c.h >= 60 && c.x >= 0 && c.y >= 0 && c.x + c.w <= 960 && c.y + c.h <= 540); s.forEach((a, i) => s.slice(i + 1).forEach(b => p.ok(Math.max(b.x - a.x - a.w, a.x - b.x - b.w, b.y - a.y - a.h, a.y - b.y - b.h) >= 10))); for (const c of COLORS) p.eq(cards.filter(d => d.color === c).length, 2); p.eq(COLORS.length, 6) })
check('another order each game and each time it is opened', p => { const seen = new Set(); for (let i = 0; i < 4; i++) { play(p); seen.add(cards.map(c => c.color).join()); p.press('escape'); play(p); seen.add(cards.map(c => c.color).join()); p.reopen() } p.ok(seen.size > 5) })
check('two that differ turn back after 60 steps, clicks wait till then', p => { play(p); const a = cards[0], b = cards.find(c => c.color !== a.color), o = cards.find(c => c !== a && c !== b), at = c => p.click(c.x + 60, c.y + 65); at(a); p.eq(p.see(CYAN).length, 5); p.eq(p.see(a.color).length, 1); at(a); at(b); p.eq(p.see(CYAN).length, 4); at(o); p.ok(!o.up); p.wait(55); p.ok(a.up && b.up); p.wait(4); p.eq(p.see(CYAN).length, 6); at(o); p.ok(o.up) })
check('a pair stays; all pairs, 60 steps on, end it; Enter deals the same size', p => { play(p); const c = cards.filter(d => d.color === cards[0].color); for (const d of c) p.click(d.x + 60, d.y + 65); p.wait(80); p.eq(p.see(CYAN).length, 4); win(p); p.wait(50); p.eq([p.page, p.see(CYAN).length], ['play', 0]); p.wait(12); p.eq(p.page, 'over'); p.ok(p.see(MAGENTA)[0].w >= 200); p.press('enter'); p.eq(p.see(CYAN).length, 6); win(p); p.wait(65); p.press('escape'); p.eq(p.page, 'menu') })
