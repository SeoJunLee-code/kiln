// Maze in first person
const RED = '#FF2020', YELLOW = '#FFE020', GREEN = '#20D040', CYAN = '#20D0FF', MAGENTA = '#FF30D0'
const MAP = ['#########', '#S..#..K#', '###.#.###', '#...#...#', '#.#####.#', '#.......#', '#.###.###', '#...#..D#', '#######E#', '#########']
const find = c => { const z = MAP.findIndex(r => r.includes(c)); return { x: MAP[z].indexOf(c) * 2 + 1, z: z * 2 + 1 } }
const key = find('K'), door = find('D'), exit = find('E'), start = find('S')
let x = start.x, z = start.z, a = 0, has = false, open = false, t = 0
const at = (x, z) => MAP[Math.floor(z / 2)][Math.floor(x / 2)]
const blocked = (x, z) => { for (const dx of [-.3, .3]) for (const dz of [-.3, .3]) { const c = at(x + dx, z + dz); if (c === '#' || c === 'D' && !open) return true } return false }
function step() {
  t++
  a += (on('right') - on('left')) * Math.PI / 120
  const v = (on('up') - on('down')) / 20, nx = x + Math.cos(a) * v, nz = z + Math.sin(a) * v
  if (has && !open && Math.hypot(nx - door.x, nz - door.z) < 1.5) { open = true; beep(200, .3) }
  if (!blocked(nx, z)) x = nx
  if (!blocked(x, nz)) z = nz
  if (at(x, z) === 'K' && !has) { has = true; beep(800, .2) }
  if (at(x, z) === 'E') go('over')
}
function draw() {
  camera(x, 1.6, z, x + Math.cos(a), 1.6, z + Math.sin(a), 65); sky('#1a1b20')
  box(9, -.05, 10, 18, .1, 20, '#5b5a56'); box(9, 2.55, 10, 18, .1, 20, '#3a3b40')
  MAP.forEach((r, j) => [...r].forEach((c, i) => { if (c === '#') { box(i * 2 + 1, 1.25, j * 2 + 1, 2, 2.5, 2, (i + j) % 2 ? '#8d8a84' : '#a19d95'); box(i * 2 + 1, .06, j * 2 + 1, 2.04, .12, 2.04, '#3c3b39') } }))
  if (!has) box(key.x, 1.6, key.z, .45, .45, .45, YELLOW, [t / 40, t / 30, 0])
  if (!open) box(door.x, 1.25, door.z, 1.98, 2.5, 1.98, RED)
  tube(exit.x, 1.25, exit.z, .3, 2.5, GREEN)
  if (has) rect(900, 20, 30, 30, YELLOW)
}
const page = (a, b, c) => { rect(0, 0, W, H, '#15161a'); text(a, 480, 170, 72); rect(330, 240, 300, 50, c); text(b, 480, 350, 24, '#bbb') }
function title() { page('MAZE', 'Enter to start - find the key, then the door', CYAN) }
function over() { page('YOU ARE OUT', 'Enter to play again', MAGENTA) }

const walk = (p, cells) => { for (const [i, j] of cells) { const tx = i * 2 + 1, tz = j * 2 + 1, want = Math.atan2(tz - z, tx - x); let d = Math.atan2(Math.sin(want - a), Math.cos(want - a)); if (Math.abs(d) > .02) p.hold(d > 0 ? 'right' : 'left', Math.round(Math.abs(d) * 120 / Math.PI)); p.hold('up', Math.round(Math.hypot(tx - x, tz - z) * 20)) } }
const toKey = [[3, 1], [3, 3], [1, 3], [1, 5], [7, 5], [7, 3], [5, 3], [5, 1], [7, 1]], toDoor = [[5, 1], [5, 3], [7, 3], [7, 5], [5, 5], [5, 7]]
check('title: a cyan bar and no other colour', p => { const b = p.see(CYAN)[0]; p.ok(b.w >= 200 && b.h >= 40); for (const c of [RED, YELLOW, GREEN, MAGENTA]) p.eq(p.see(c).length, 0) })
check('it starts in S looking east, 3 metres a second forward and back', p => { p.eq([x, z, a], [3, 3, 0]); p.hold('up', 40); p.near(x, 5, .01); p.eq(z, 3); p.hold('down', 40); p.near(x, 3, .01) })
check('it turns 90 degrees a second, right is south', p => { p.hold('right', 60); p.near(a, Math.PI / 2, .001); p.hold('left', 120); p.near(a, -Math.PI / 2, .001) })
check('walls stop it, at a slant it slides', p => { p.hold('down', 100); p.near(x, 2.3, .06); p.hold('right', 30); const was = x; p.hold('up', 60); p.near(z, 3.7, .06); p.ok(x > was + 1.5) })
check('without the key the door is a wall', p => { walk(p, [...toKey.slice(0, 5), [5, 5], [5, 7]]); p.hold('left', 60); p.hold('up', 100); p.ok(p.see(RED)[0].n > 5000); p.eq(p.see(GREEN).length, 0); p.ok(!open); p.ok(x < 14) })
check('the key is seen, taken and shown; the door opens; the exit ends it; Enter begins anew', p => { walk(p, toKey.slice(0, -1)); p.hold('right', 60); p.ok(p.see(YELLOW)[0].w > 20); walk(p, toKey.slice(-1)); p.ok(has); const k = p.see(YELLOW); p.eq([k.length, k[0].x, k[0].y, k[0].w, k[0].h], [1, 900, 20, 30, 30]); walk(p, toDoor); p.hold('left', 60); p.hold('up', 38); p.eq(p.see(RED).length, 1); p.hold('up', 42); p.ok(open); p.hold('right', 60); p.ok(p.see(GREEN)[0].h > 100); p.eq(p.see(RED).length, 0); p.hold('up', 60); p.eq(p.page, 'over'); p.ok(p.see(MAGENTA)[0].w >= 200); p.press('enter'); p.eq([x, z, a, has, open], [3, 3, 0, false, false]) })
