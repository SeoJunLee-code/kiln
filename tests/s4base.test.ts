// The game a judge's control game is made from (proof/ttvg/s4x/base): right in every point of its
// open spec (proof/ttvg/v12/S4-kiln-1/run/SPEC.md), played by the page's model as a hand would,
// quickly too. The first S4 game was taken as "passes every check" and was not (a quick drag
// skipped cells, COMPARE.ko.md), so nothing here is taken from what a judge said. Boards are
// worked out here from the spec's rule.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Game, Player } from '../src/prove.ts'

const game = await Game.open(process.env.KILN_S4_GAME ?? fileURLToPath(new URL('../proof/ttvg/s4x/base', import.meta.url)))
const W = 40, H = 30, SCALE = 540 / 32, OX = (960 - 54 * SCALE) / 2
type Cells = [number, number][]
const board = (on: Cells): string => { const b = Array<string>(W * H).fill('0'); for (const [x, y] of on) b[((y + H) % H) * W + ((x + W) % W)] = '1'; return b.join('') }
const next = (b: string): string => [...b].map((c, i) => {
  let n = 0
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && b[((Math.floor(i / W) + dy + H) % H) * W + ((i % W) + dx + W) % W] === '1') n++
  return n === 3 || (n === 2 && c === '1') ? '1' : '0'
}).join('')
const at = (c: number, r: number): [number, number] => [OX + (c + 1.5) * SCALE, (r + 1.5) * SCALE]
const BUTTON: Record<string, [number, number]> = { play: [0, 0], step: [1, 0], clear: [0, 1], random: [1, 1], slower: [0, 2], faster: [1, 2], undo: [0, 3], glider: [0, 4.5], blinker: [1, 4.5], block: [0, 5.5] }
const KEY: Record<string, string> = { play: 'Space', step: 'n', clear: 'c', random: 'r', slower: '-', faster: '+', undo: 'z' }
const GLIDER: Cells = [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]], BLINKER: Cells = [[0, 0], [1, 0], [2, 0]], BLOCK: Cells = [[0, 0], [1, 0], [0, 1], [1, 1]]
const moved = (x: number, y: number, on: Cells): Cells => on.map(([a, b]) => [a + x, b + y])

/** A hand on the game: buttons, cells, keys, and what the panel says. */
class Hand {
  p = Player.open(game)
  wait(ms: number): this { this.p.wait(ms / 1000); return this }
  button(n: string): this { const [c, r] = BUTTON[n]; this.p.click(OX + (44.9 + 5.2 * c) * SCALE, (2.75 + 2 * r) * SCALE); return this.wait(60) }
  cell(c: number, r: number): this { this.p.click(...at(c, r)); return this.wait(60) }
  key(n: string): this { this.p.tap(KEY[n] ?? n, 30); return this.wait(40) }
  /** From cell to cell in `ms`, a move every `every` ms, the button down all the way; `phase` ms into a tick. */
  drag(from: [number, number], to: [number, number], ms: number, every = 8): this {
    const [x0, y0] = at(...from), [x1, y1] = at(...to)
    this.p.move(x0, y0); this.wait(50); this.p.mouseDown(x0, y0)
    let left = 0
    for (let t = every; t < ms; t += every) { left += every; while (left >= 1000 / 60) { this.p.frame(); left -= 1000 / 60 } this.p.move(x0 + (x1 - x0) * t / ms, y0 + (y1 - y0) * t / ms) }
    this.p.move(x1, y1); this.p.mouseUp(x1, y1)
    return this.wait(80)
  }
  get life(): Record<string, unknown> { return this.p.world.get(this.p.world.ids.get('game')!, 'life') as Record<string, unknown> }
  get cells(): string { return this.life.cells as string }
  says(text: string): boolean { return this.p.screen().items.some((i) => i.text === text) }
  /** The board as drawn, the panel and the state say the same. */
  is(on: string, gen?: number): void {
    assert.equal(this.cells, on)
    assert.ok(this.says(`Alive ${[...on].filter((c) => c === '1').length}`))
    const drawn = this.p.world, colour = (i: number): string => (drawn.get(drawn.ids.get(`cell${i}`)!, 'sprite') as { color: string }).color
    const [live, dead] = ['#7CFC00', '#1b1f2a']
    for (let i = 0; i < W * H; i++) assert.equal(colour(i), on[i] === '1' ? live : dead, `cell ${i} as drawn`)
    if (gen !== undefined) assert.ok(this.says(`Generation ${gen}`), `Generation ${gen}`)
  }
}

test('S4 base 1, 9: it opens paused and empty, with its board, ten buttons and panel', () => {
  const h = new Hand()
  h.wait(1000).is(board([]), 0)
  for (const t of ['Play', 'Step', 'Clear', 'Random', 'Slower', 'Faster', 'Undo', 'Glider', 'Blinker', 'Block', 'Speed 5']) assert.ok(h.says(t), t)
})

test('S4 base 2: the cell under the pointer, corner to corner; a button under the pointer looks different', () => {
  const h = new Hand()
  for (const [c, r] of [[0, 0], [39, 0], [0, 29], [39, 29], [17, 11]] as Cells) { h.p.move(...at(c, r)); h.wait(40); assert.ok(h.says(`Cell ${c},${r}`), `${c},${r}`) }
  for (const n of Object.keys(BUTTON)) {
    const colour = (): string => (h.p.world.get(h.p.world.ids.get(`b_${n}`)!, 'sprite') as { color: string }).color
    h.p.move(...at(5, 5)); h.wait(40); const away = colour(), [c, r] = BUTTON[n]
    h.p.move(OX + (44.9 + 5.2 * c) * SCALE, (2.75 + 2 * r) * SCALE); h.wait(40)
    assert.notEqual(colour(), away, n)
  }
})

test('S4 base 3: a click flips one cell and flips it back, at the corners and in quick turn', () => {
  const h = new Hand()
  for (const [c, r] of [[0, 0], [39, 29], [12, 7]] as Cells) { h.cell(c, r).is(board([[c, r]])); h.cell(c, r).is(board([])) }
  h.p.click(...at(3, 3)); h.wait(34); h.p.click(...at(4, 3)); h.wait(34); h.p.click(...at(3, 3)); h.wait(60)
  h.is(board([[4, 3]]))
})

test('S4 base 4: a drag paints every cell passed over, however fast, and one started on a live cell clears them', () => {
  const ten: Cells = Array.from({ length: 10 }, (_, i) => [10 + i, 5])
  for (const ms of [8, 16, 30, 50, 80, 100, 150, 300, 1000]) for (const every of [2, 8, 16]) {
    const h = new Hand()
    h.drag([10, 5], [19, 5], ms, every).is(board(ten))
    h.drag([19, 5], [10, 5], ms, every).is(board([]))
    h.button('undo').is(board(ten)); h.button('undo').is(board([]))
  }
  for (const [a, b] of [[[5, 5], [5, 25]], [[0, 0], [39, 29]], [[30, 3], [8, 20]]] as [number, number][][]) {
    const h = new Hand().drag(a as [number, number], b as [number, number], 40), on = [...h.cells].flatMap((c, i) => c === '1' ? [[i % W, Math.floor(i / W)]] : [])
    assert.ok(on.length >= Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) + 1)
    const all = new Set(on.map(String))
    assert.ok(all.has(String(a)) && all.has(String(b)))
    for (const [x, y] of on) if (String([x, y]) !== String(b)) assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].filter(([i, j]) => all.has(String([x + i, y + j]))).length >= 1)
  }
})

test('S4 base 5, 13: a pattern button stays marked, its next click stamps top-left there, then clicks are cells again; Escape drops it', () => {
  for (const [n, on] of [['glider', GLIDER], ['blinker', BLINKER], ['block', BLOCK]] as [string, Cells][]) for (const [x, y] of [[10, 10], [39, 29]]) {
    const h = new Hand(), colour = (): string => (h.p.world.get(h.p.world.ids.get(`b_${n}`)!, 'sprite') as { color: string }).color
    h.p.move(...at(1, 1)); h.wait(40); const plain = colour()
    h.button(n); h.p.move(...at(1, 1)); h.wait(500); assert.notEqual(colour(), plain, `${n} stays marked`)
    h.cell(x, y).is(board(moved(x, y, on))); assert.equal(colour(), plain)
    h.cell(20, 20).is(board([...moved(x, y, on), [20, 20]]))
    h.button('undo').button('undo').is(board([]))
    h.button(n); h.p.tap('Escape', 30); h.wait(60); assert.notEqual(colour(), '#e0a020')
    h.cell(3, 3).is(board([[3, 3]]))
  }
})

for (const by of ['button', 'key'] as const) {
  const go = (h: Hand, n: string): Hand => h[by](n)
  test(`S4 base 6, 14 by ${by}: Step is one generation, and nothing while it runs`, () => {
    const h = new Hand().button('blinker').cell(10, 10), b = board(moved(10, 10, BLINKER))
    go(h, 'step').is(next(b), 1); go(h, 'step').is(b, 2)
    for (let i = 0; i < 6; i++) go(h, 'step')
    h.is(b, 8)
  })
  test(`S4 base 7, 14 by ${by}: a still life stops by itself and says Stable until the next change`, () => {
    for (const change of ['cell', 'undo', 'random', 'clear']) {
      const h = new Hand().button('block').cell(10, 10)
      assert.ok(!h.says('Stable'))
      go(h, 'play'); h.wait(1500)
      assert.ok(h.says('Stable') && h.says('Play'))
      const gen = h.life.gen; h.wait(1000); assert.equal(h.life.gen, gen)
      if (change === 'cell') h.cell(1, 1); else go(h, change)
      assert.ok(!h.says('Stable'), change)
    }
  })
  test(`S4 base 12, 14 by ${by}: Undo takes back flips, a drag, a stamp, Clear and Random, twenty back, never a generation`, () => {
    const h = new Hand().cell(3, 3).cell(6, 4).cell(9, 5), three = board([[3, 3], [6, 4], [9, 5]])
    go(h, 'clear').is(board([]), 0); go(h, 'undo').is(three); go(h, 'undo').is(board([[3, 3], [6, 4]])); go(h, 'undo'); go(h, 'undo').is(board([])); go(h, 'undo').is(board([]))
    h.cell(1, 1); go(h, 'random'); go(h, 'undo').is(board([[1, 1]]))
    h.drag([10, 5], [19, 5], 60); go(h, 'undo').is(board([[1, 1]]))
    const many = new Hand()
    for (let i = 0; i < 22; i++) many.cell(i, 2)
    for (let i = 0; i < 25; i++) go(many, 'undo')
    many.is(board([[0, 2], [1, 2]]))
    const g = new Hand().button('blinker').cell(10, 10)
    go(g, 'step'); assert.equal(g.life.gen, 1); go(g, 'undo'); assert.equal(g.life.gen, 1)
  })
  test(`S4 base 10, 14 by ${by}: five speeds, each as many generations a second as it says, and it stops at both ends`, () => {
    const h = new Hand().button('glider').cell(10, 10)
    for (let i = 0; i < 6; i++) go(h, 'slower')
    for (const s of [1, 2, 5, 10, 30]) {
      assert.ok(h.says(`Speed ${s}`), `Speed ${s}`)
      go(h, 'play'); const from = h.life.gen as number; h.wait(4000)
      assert.ok(Math.abs((h.life.gen as number) - from - 4 * s) <= 1, `${s} a second`)
      go(h, 'play'); const stopped = h.life.gen; h.wait(500); assert.equal(h.life.gen, stopped); go(h, 'faster')
    }
    assert.ok(h.says('Speed 30'))
  })
  test(`S4 base 11, 14 by ${by}: Random is about a third, and the same the first time after every start, whenever it is pressed`, () => {
    const boards = [0, 700, 3210].map((ms) => { const h = new Hand().wait(ms); go(h, 'random'); return h })
    const alive = [...boards[0].cells].filter((c) => c === '1').length
    assert.ok(alive >= 300 && alive <= 500, `${alive}`)
    for (const h of boards) h.is(boards[0].cells)
    const again = new Hand().cell(2, 2).button('glider').cell(10, 10); go(again, 'random'); again.is(boards[0].cells)
    const first = boards[0].cells; boards[0].p.restart(); boards[0].wait(100); go(boards[0], 'random').is(first)
  })
}

test('S4 base 8: a Glider goes down and right, out at the bottom right and in at the top left, over every edge', () => {
  for (const [x, y] of [[36, 26], [36, 5], [5, 26]]) {
    const h = new Hand().button('faster').button('faster').button('glider').cell(x, y)
    let b = board(moved(x, y, GLIDER)), g = 0
    h.is(b, 0); h.button('play')
    for (let i = 0; i < 200; i++) { h.p.frame(); while (g < (h.life.gen as number)) { b = next(b); g++ } assert.equal(h.cells, b) }
    assert.ok(g > 90); h.is(b, g)
  }
})

test('S4 base 9: Step does nothing while it runs, Pause stops the count, Clear pauses and sets it to 0', () => {
  const h = new Hand().button('slower').button('slower').button('glider').cell(10, 10).button('play')
  assert.ok(h.says('Pause')); const gen = h.life.gen as number
  for (let i = 0; i < 5; i++) h.button('step')
  assert.ok((h.life.gen as number) - gen <= 1)
  h.button('play'); assert.ok(h.says('Play')); const at0 = h.life.gen; h.wait(3000); assert.equal(h.life.gen, at0)
  h.button('play').button('clear').wait(2000).is(board([]), 0); assert.ok(h.says('Play'))
})
