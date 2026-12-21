// The tools of the person who supervises an agent, in a real browser: stepping through a run,
// looking into an entity. Without a browser on the machine these are skipped.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findChrome, launch } from '../src/chrome.ts'
import type { Browser } from '../src/chrome.ts'
import { GPU_SWITCHES, openPlayer } from '../src/look.ts'
import { run } from '../src/run.ts'
import { serve } from '../src/serve.ts'
import { differences, differing } from '../web/compare.ts'

const ex = (name: string): string => fileURLToPath(new URL(`../examples/${name}`, import.meta.url))
const skip = findChrome() ? false : 'no Chrome or Edge on this machine'
let browser: Browser
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }) })
after(async () => { if (!skip) await browser.close() })

const headless = (tick: number): string =>
  run(readFileSync(ex('platformer.kiln'), 'utf8'), { input: readFileSync(ex('platformer.input'), 'utf8'), ticks: tick }).hash

test('browser: a replay is stepped through, back and forward, to the headless states', { skip }, async () => {
  const player = await openPlayer(ex('platformer.kiln'), { inputFile: ex('platformer.input'), browser })
  try {
    const at = (code: string) => player.page.eval<[number, string]>(`(() => { ${code}; return [kiln.world.tick, kiln.hash()] })()`)
    assert.deepEqual(await at('kiln.seek(90)'), [90, headless(90)])
    assert.deepEqual(await at('kiln.seek(30)'), [30, headless(30)])
    assert.deepEqual(await at(`dispatchEvent(new KeyboardEvent('keydown', { key: '.' }))`), [31, headless(31)])
    assert.deepEqual(await at(`dispatchEvent(new KeyboardEvent('keydown', { key: ',' }))`), [30, headless(30)])
    assert.deepEqual(await at(`dispatchEvent(new KeyboardEvent('keydown', { key: '>' }))`), [40, headless(40)])
    // The panel's own controls: a button, and a tick typed in.
    assert.deepEqual(await at(`[...document.querySelectorAll('#inspect button')].find((b) => b.textContent === '-10').click()`), [30, headless(30)])
    assert.deepEqual(await at(`const g = document.getElementById('goto'); g.value = '75'; g.dispatchEvent(new Event('change'))`), [75, headless(75)])
    assert.deepEqual(player.page.errors(), [])
  } finally { await player.close() }
})

test('browser: live input recorded here survives a rewind; a new press in the past drops what followed', { skip }, async () => {
  const player = await openPlayer(ex('platformer.kiln'), { browser })
  try {
    const out = await player.page.eval<{ first: string; again: string; log: string; cut: string }>(`(() => {
      const key = (type, k) => dispatchEvent(new KeyboardEvent(type, { key: k }))
      kiln.runTo(10); key('keydown', 'ArrowRight'); kiln.runTo(40); key('keyup', 'ArrowRight'); kiln.runTo(60)
      const first = kiln.hash()
      kiln.seek(5); kiln.seek(60)
      const again = kiln.hash(), log = kiln.inputLog()
      kiln.seek(20); key('keydown', 'ArrowLeft')
      return { first, again, log, cut: kiln.inputLog() }
    })()`)
    assert.equal(out.again, out.first)
    assert.equal(out.log, '10 right down\n40 right up')
    assert.equal(out.cut, '10 right down\n20 left down')
    assert.deepEqual(player.page.errors(), [])
  } finally { await player.close() }
})

test('browser: an entity is looked into, chosen by name or by clicking it', { skip }, async () => {
  const player = await openPlayer(ex('platformer.kiln'), { inputFile: ex('platformer.input'), browser })
  try {
    const out = await player.page.eval<{ names: string[]; inside: string; clicked: string; later: string; marked: number }>(`new Promise((done) => {
      const pick = document.getElementById('entity'), inside = document.getElementById('inside')
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      ;(async () => {
        await frame()
        // The first click that lands on something chooses it.
        const view = document.getElementById('view'), box = view.getBoundingClientRect()
        for (let y = 5; y < box.height && !pick.value; y += 12) for (let x = 5; x < box.width && !pick.value; x += 12) {
          view.dispatchEvent(new PointerEvent('pointerdown', { clientX: box.left + x, clientY: box.top + y, bubbles: true }))
        }
        const clicked = pick.value
        const name = kiln.world.names[kiln.world.query('mover')[0] ?? kiln.world.query('vel')[0]]
        pick.value = name; pick.dispatchEvent(new Event('change'))
        await frame()
        const before = inside.textContent
        kiln.seek(30)
        done({ names: [...pick.options].map((o) => o.value), inside: before, clicked, later: inside.textContent, marked: inside.querySelectorAll('.pass').length })
      })()
    })`)
    assert.ok(out.names.length > 2)
    assert.ok(out.names.includes(out.clicked), `clicked '${out.clicked}'`)
    assert.match(out.inside, /pos /)
    assert.notEqual(out.later, out.inside)
    assert.ok(out.marked > 0, 'what the step changed is marked')
    assert.deepEqual(player.page.errors(), [])
  } finally { await player.close() }
})

test('browser: in the 3D view an entity is chosen by clicking it, the nearest first, then the one behind', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-pick3-'))
  writeFileSync(join(dir, 'pick.kiln'), 'world hz=60\nentity hero\n  pos 0 -1 0\n  box 1 1 1\n  eye 0 -4 6\nentity floor\n  pos -6 0 -6\n  box 12 1 12\nentity post\n  pos 4 -3 -4\n  box 1 3 1\n')
  const player = await openPlayer(join(dir, 'pick.kiln'), { browser })
  try {
    const out = await player.page.eval<string[]>(`new Promise((done) => {
      const pick = document.getElementById('entity'), view = document.getElementById('view3d')
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const at = (fx, fy) => { const b = view.getBoundingClientRect(); for (const type of ['pointerdown', 'pointerup']) view.dispatchEvent(new PointerEvent(type, { clientX: b.left + b.width * fx, clientY: b.top + b.height * fy, bubbles: true })); return pick.value }
      ;(async () => {
        // The 3D view picks from the last frame it drew: wait for one (a slow renderer may take a while to start).
        for (let i = 0; i < 300 && !pick.value; i++) { await frame(); at(0.5, 0.5) }
        if (!pick.value) return done(['no 3D frame', view.hidden ? 'hidden' : 'shown'])
        // The eye looks at the middle of its own entity: the middle of the view is the hero, then the floor behind it.
        done([pick.value, at(0.5, 0.5), at(0.5, 0.5), at(0.5, 0.02)])
      })()
    })`)
    // The top edge of the view is sky: nothing is there, and what was chosen stays.
    assert.deepEqual(out, ['hero', 'floor', 'hero', 'hero'])
    assert.deepEqual(player.page.errors(), [])
  } finally { await player.close() }
})

// A small change an agent might make: the hero starts further right and a coin is gone.
const changed = (): { dir: string; before: string; after: string } => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-before-'))
  const was = 'world gravity=0,0\nentity hero\n  pos 1 1\n  vel 2 0\n  box 1 1\nentity coin\n  pos 9 1\n  box 1 1\nexpect at 60 hero.pos.x > 2\n'
  writeFileSync(join(dir, 'old.kiln'), was)
  writeFileSync(join(dir, 'new.kiln'), was.replace('pos 1 1', 'pos 4 1').replace('entity coin\n  pos 9 1\n  box 1 1\n', ''))
  return { dir, before: join(dir, 'old.kiln'), after: join(dir, 'new.kiln') }
}

test('compare: what differs is said by entity and component, and values alone are not news', () => {
  const g = changed()
  const world = (file: string, ticks: number) => run(readFileSync(file, 'utf8'), { ticks }).world
  const diff = differences(world(g.before, 0), world(g.after, 0))
  assert.deepEqual(diff, ['~ hero', '    - pos 1 1', '    + pos 4 1', '- coin'])
  assert.equal(differing(diff), differing(differences(world(g.before, 30), world(g.after, 30))))
  assert.deepEqual(differences(world(g.before, 5), world(g.before, 5)), [])
})

test('play --before: a revision that does not have the scene is an error, as is an option', async () => {
  const g = changed()
  await assert.rejects(async () => serve(g.after, undefined, 0, 'HEAD'), /E K001/)
  await assert.rejects(async () => serve(g.after, undefined, 0, '--output=x'), /E K001/)
})

test('play --before: the game at a git revision is served beside the game as it is', async () => {
  const g = changed()
  const git = (...args: string[]) => execFileSync('git', ['-C', g.dir, '-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe' })
  git('init', '-q')
  git('add', 'new.kiln')
  git('commit', '-qm', 'first')
  const first = readFileSync(g.after, 'utf8')
  writeFileSync(g.after, first.replace('pos 4 1', 'pos 6 1'))
  const server = await serve(g.after, undefined, 0, 'HEAD')
  try {
    const get = async (path: string) => { const r = await fetch(`http://127.0.0.1:${server.port}${path}`); return [r.status, await r.text()] as const }
    assert.equal((await get('/before/game/new.kiln'))[1], first)
    assert.match((await get('/game/new.kiln'))[1], /pos 6 1/)
    assert.equal((await get('/compare'))[0], 200)
    assert.equal((await get('/before/'))[0], 200)
    assert.equal((await get('/before/engine/web/player.ts'))[0], 200)
    assert.equal((await get('/before/game/..%2f..%2fsecret.kiln'))[0], 403)
  } finally { server.close() }
})

// An engine in a repository of its own with a game inside it: the engine's tracked src/ and web/
// copied, committed with a mark in the player, and the mark changed since. `--before HEAD` is
// then a change to the engine as well as to the game.
const engineRepo = (): { root: string; scene: string } => {
  const root = mkdtempSync(join(tmpdir(), 'kiln-engine-'))
  const own = fileURLToPath(new URL('..', import.meta.url))
  for (const rel of execFileSync('git', ['-C', own, 'ls-files', '-z', 'src', 'web'], { encoding: 'utf8' }).split('\0').filter(Boolean)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    cpSync(join(own, rel), join(root, rel))
  }
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { stdio: 'pipe' })
  const player = join(root, 'web/player.ts'), text = readFileSync(player, 'utf8')
  writeFileSync(player, `${text}\n;(window as any).engineMark = 'was'\n`)
  const g = changed()
  mkdirSync(join(root, 'game'))
  writeFileSync(join(root, 'game/new.kiln'), readFileSync(g.before, 'utf8'))
  git('init', '-q')
  git('add', '.')
  git('commit', '-qm', 'engine as it was')
  writeFileSync(player, `${text}\n;(window as any).engineMark = 'is'\n`)
  writeFileSync(join(root, 'game/new.kiln'), readFileSync(g.after, 'utf8'))
  return { root, scene: join(root, 'game/new.kiln') }
}

test('play --before GITREV: inside the engine repository, its src/ and web/ are served as they were', async () => {
  const e = engineRepo()
  const server = await serve(e.scene, undefined, 0, 'HEAD', { engine: e.root })
  try {
    const get = async (path: string) => { const r = await fetch(`http://127.0.0.1:${server.port}${path}`); return [r.status, await r.text()] as const }
    assert.match((await get('/before/engine/web/player.ts'))[1], /engineMark = 'was'/)
    assert.match((await get('/engine/web/player.ts'))[1], /engineMark = 'is'/)
    assert.equal((await get('/before/'))[1], readFileSync(join(e.root, 'web/index.html'), 'utf8'))
    // Outside src/ and web/, and files git does not hold, are the engine as it is.
    assert.equal((await get('/before/engine/web/..%2f..%2fsecret'))[0], 403)
  } finally { server.close() }
  // A game in a repository of its own says nothing of the engine's revisions: both sides run the engine as it is.
  const g = changed()
  const git = (...args: string[]) => execFileSync('git', ['-C', g.dir, '-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { stdio: 'pipe' })
  git('init', '-q'); git('add', 'new.kiln'); git('commit', '-qm', 'first')
  const apart = await serve(g.after, undefined, 0, 'HEAD', { engine: e.root })
  try {
    assert.match(await (await fetch(`http://127.0.0.1:${apart.port}/before/engine/web/player.ts`)).text(), /engineMark = 'is'/)
  } finally { apart.close() }
})

test('browser: --before GITREV runs the engine as it was beside the engine as it is', { skip }, async () => {
  const e = engineRepo()
  const server = await serve(e.scene, undefined, 0, 'HEAD', { engine: e.root })
  try {
    const page = await browser.open(`http://127.0.0.1:${server.port}/compare`, { width: 1100, height: 700 }, { serve: server.files })
    const out = await page.eval<{ marks: string[]; at0: string; errors: string }>(`new Promise((done) => {
      const poll = () => {
        if (!window.compare) return setTimeout(poll, 30)
        const sides = [...document.querySelectorAll('iframe')]
        done({ marks: sides.map((f) => f.contentWindow.engineMark), at0: document.getElementById('diff').textContent, errors: sides.map((f) => f.contentDocument.getElementById('error').textContent).join('') })
      }
      poll()
    })`)
    assert.deepEqual(out.marks, ['was', 'is'])
    assert.match(out.at0, /\+ pos 4 1[\s\S]*- coin/)
    assert.equal(out.errors, '')
    assert.deepEqual(page.errors(), [])
  } finally { server.close() }
})

test('browser: before and after are stepped together and what differs is listed', { skip }, async () => {
  const g = changed()
  const server = await serve(g.after, undefined, 0, g.before)
  try {
    const page = await browser.open(`http://127.0.0.1:${server.port}/compare`, { width: 1100, height: 700 }, { serve: server.files })
    const out = await page.eval<{ at0: string; tick: string; diff: string; was: string; is: string; errors: string }>(`new Promise((done) => {
      const text = (id) => document.getElementById(id).textContent
      const poll = () => {
        if (!window.compare) return setTimeout(poll, 30)
        const at0 = text('diff')
        compare.go(60)
        done({ at0, tick: text('tick'), diff: text('diff'), was: text('was'), is: text('is'), errors: [...document.querySelectorAll('iframe')].map((f) => f.contentDocument.getElementById('error').textContent).join('') })
      }
      poll()
    })`)
    assert.match(out.at0, /\+ pos 4 1[\s\S]*- coin/)
    assert.equal(out.tick, 'tick 60')
    assert.match(out.diff, /~ hero[\s\S]*- coin/)
    assert.notEqual(out.diff, out.at0)
    assert.match(out.was, /^pass /)
    assert.match(out.is, /^pass /)
    assert.equal(out.errors, '')
    assert.deepEqual(page.errors(), [])
  } finally { server.close() }
})

// A value changed in the panel at a tick: the run goes on from it, a rewind makes it again,
// undoing it gives back the scene's own run, and saving writes it into the scene file.
test('browser: a value is changed at a tick, kept through a rewind, undone, and saved into the scene', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-change-'))
  const scene = 'world gravity=0,0\nentity hero\n  pos 1 1\n  vel 2 0\n  box 1 1   # the one that moves\nentity wall\n  pos 9 1\n  box 1 1\n  solid\n'
  writeFileSync(join(dir, 'a.kiln'), scene)
  const plain = (t: number) => run(scene, { ticks: t }).hash
  const server = await serve(join(dir, 'a.kiln'), undefined, 0)
  try {
    const page = await browser.open(`http://127.0.0.1:${server.port}/?paused`, { width: 1000, height: 640 }, { serve: server.files })
    const out = await page.eval<Record<string, string | number>>(`new Promise((done) => {
      const $ = (id) => document.getElementById(id)
      const type = (text) => { const c = $('change'); c.value = text; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) }
      const poll = async () => {
        if ($('error').textContent) return done({ err: $('error').textContent })
        if (!window.kiln || !$('change')) return setTimeout(poll, 30)
        // A fault in here is a failed test, not a call that never answers.
        try { await steps() } catch (e) { done({ err: String(e) }) }
      }
      const steps = async () => {
        const pick = $('entity'); pick.value = 'hero'; pick.dispatchEvent(new Event('change'))
        kiln.seek(30)
        // R typed into the field is a letter, not a restart.
        $('change').dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }))
        type('vel x=-1')
        kiln.seek(60)
        const x60 = kiln.world.get(kiln.world.ids.get('hero'), 'pos').x / 65536
        type('nope 1')
        const bad = $('changed').textContent
        kiln.seek(10); kiln.seek(60)
        const again = kiln.world.get(kiln.world.ids.get('hero'), 'pos').x / 65536
        const listed = $('changes').textContent
        $('save').click()
        for (const end = Date.now() + 10000; Date.now() < end && $('changed').textContent === bad;) await new Promise((r) => setTimeout(r, 30))
        const saved = $('changed').textContent
        $('changes').querySelector('button').click()
        done({ x60, again, bad, listed, saved, undone: kiln.hash(), tick: kiln.world.tick, left: $('changes').children.length, err: $('error').textContent })
      }
      poll()
    })`)
    // 30 ticks at 2 a second, then 30 at -1: 1 + 1 - 0.5.
    assert.equal(out.x60, 1.5)
    assert.equal(out.again, 1.5)
    assert.match(String(out.bad), /^E K102 change:1 unknown component 'nope'/)
    assert.match(String(out.listed), /30 hero vel x=-1/)
    assert.match(String(out.saved), /^saved a\.kiln lines=1/)
    assert.equal(out.tick, 60)
    assert.equal(out.undone, plain(60))
    assert.equal(out.left, 0)
    assert.equal(out.err, '')
    assert.deepEqual(page.errors(), [])
    // The scene file now starts the hero at the speed it was given; the comment stays.
    assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'), scene.replace('  vel 2 0', '  vel -1'))
  } finally { server.close() }
})

// By hand, in the panel at a tick: the hero dragged to a new place, a copy of it made beside it, a
// new entity made, the wall taken out (undone, and again), cells of the map painted by a click and
// a drag. A rewind makes them all again; saving writes them into the scene's lines.
test('browser: an entity is dragged, copied, made and deleted, and tiles are painted, kept through a rewind, undone, and saved into the scene', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-place-'))
  const scene = 'world gravity=0,0\nentity hero\n  pos 1 1\n  vel 2 0\n  box 1 1   # the one that moves\nentity wall\n  pos 9 1\n  box 1 1\n  solid\nentity map\n  pos 0 4\n  tiles\n    #.......\n    ........\n'
  writeFileSync(join(dir, 'a.kiln'), scene)
  const server = await serve(join(dir, 'a.kiln'), undefined, 0)
  try {
    const page = await browser.open(`http://127.0.0.1:${server.port}/?paused`, { width: 1000, height: 640 }, { serve: server.files })
    const out = await page.eval<Record<string, string | number | boolean | string[]>>(`new Promise((done) => {
      const $ = (id) => document.getElementById(id)
      const poll = async () => {
        if ($('error').textContent) return done({ err: $('error').textContent })
        if (!window.kiln || !$('new-entity')) return setTimeout(poll, 30)
        try { await steps() } catch (e) { done({ err: [e.stack, $('changed').textContent, $('changes').textContent].join(' | ') }) }
      }
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const view = $('view'), box = () => view.getBoundingClientRect()
      const send = (type, x, y) => view.dispatchEvent(new PointerEvent(type, { clientX: box().left + x, clientY: box().top + y, bubbles: true, isPrimary: true }))
      const click = (x, y) => { send('pointerdown', x, y); send('pointerup', x, y) }
      const n = () => $('changes').children.length
      const world = () => kiln.world, id = (name) => world().ids.get(name)
      const x = (name) => world().get(id(name), 'pos').x / 65536
      const state = () => [kiln.hash(), [...world().ids.keys()].sort().join(), world().get(id('map'), 'tiles').rows]
      // The first point of the view that chooses this entity.
      const find = (name) => {
        for (let y = 3; y < box().height; y += 6) for (let x = 3; x < box().width; x += 6) { click(x, y); if ($('entity').value === name) return [x, y] }
        return null
      }
      const steps = async () => {
        await frame()
        kiln.seek(30)
        await frame()
        const at = find('hero')
        if (!at) return done({ err: 'the hero is not found in the view' })
        // Dragged right by 60 pixels: it is there now, and a tick later it has gone on from there.
        send('pointerdown', at[0], at[1]); send('pointermove', at[0] + 30, at[1]); send('pointermove', at[0] + 60, at[1]); send('pointerup', at[0] + 60, at[1])
        const dragged = $('changes').textContent, x30 = x('hero')
        kiln.seek(60)
        const x60 = x('hero')
        $('copy-entity').click()
        const copied = [$('entity').value, x('hero2')]
        $('new-entity').click()
        const made = $('entity').value
        const pick = $('entity'); pick.value = 'wall'; pick.dispatchEvent(new Event('change'))
        $('delete-entity').click()
        const gone = id('wall') === undefined
        $('changes').lastChild.querySelector('button').click()
        const back = id('wall') !== undefined && kiln.world.tick === 60
        pick.value = 'wall'; pick.dispatchEvent(new Event('change'))
        $('delete-entity').click()
        // Painting: a click on a cell, then a drag over the cells beside it, each one change.
        $('paint').value = '#'
        const rows = world().get(id('map'), 'tiles').rows
        let cell = null
        for (let y = box().height - 3; y > 0 && n() < 5; y -= 6) for (let x = 3; x < box().width && n() < 5; x += 6) { click(x, y); if (n() === 5) cell = [x, y] }
        if (!cell) return done({ err: 'no cell painted' })
        // From that cell, along its row to the right: the one painted already is not painted again.
        send('pointerdown', cell[0], cell[1])
        for (let d = 6; d <= 150; d += 6) send('pointermove', cell[0] + d, cell[1])
        send('pointerup', cell[0] + 150, cell[1])
        $('paint').value = ''
        const painted = world().get(id('map'), 'tiles').rows
        const listed = [...$('changes').children].map((c) => c.textContent.slice(1))
        const now = state()
        kiln.seek(10); kiln.seek(60)
        const again = state()
        $('save').click()
        for (const end = Date.now() + 10000; Date.now() < end && !/^saved/.test($('changed').textContent);) await new Promise((r) => setTimeout(r, 30))
        done({ dragged, x30, x60, copied, made, gone, back, rows, painted, listed, kept: JSON.stringify(now) === JSON.stringify(again), saved: $('changed').textContent, err: $('error').textContent })
      }
      poll()
    })`)
    assert.equal(out.err, '', String(out.err))
    // The drag: one change at tick 30 that puts the hero further right; 30 ticks at 2 a second later it is 1 further.
    const drag = /^30 hero pos x=(\S+) y=(\S+)$/.exec((out.listed as string[])[0])
    assert.ok(drag, `listed ${out.listed}`)
    assert.equal(out.x30, +drag[1])
    assert.ok(+drag[1] > 1.5, `dragged to ${drag[1]}`)
    assert.equal(out.x60, out.x30 + 1)
    // The copy beside the hero, and a new one, chosen once made; the wall taken out, back when that is undone.
    assert.deepEqual(out.copied, ['hero2', (out.x60 as number) + 1])
    assert.equal(out.made, 'thing2')
    assert.equal(out.gone, true)
    assert.equal(out.back, true)
    const listed = out.listed as string[]
    assert.equal(listed[1], `60 hero2 +entity hero; 60 hero2 pos x=${(out.x60 as number) + 1}`)
    const make = /^60 thing2 \+entity; 60 thing2 pos (\S+) (\S+); 60 thing2 box 1 1$/.exec(listed[2])
    assert.ok(make, listed[2])
    assert.equal(listed[3], '60 wall -entity')
    const click = /^60 map tile (\d+),(\d+)=#$/.exec(listed[4]), stroke = listed[5]?.split('; ')
    assert.ok(click, listed[4])
    assert.ok(stroke && stroke.length >= 2 && stroke.every((l) => /^60 map tile \d+,\d+=#$/.test(l)), listed[5])
    assert.equal(listed.length, 6)
    // The map as painted at tick 60 is the map the lines say.
    const cells = [listed[4], ...stroke].map((l) => /tile (\d+),(\d+)/.exec(l)!.slice(1).map(Number))
    const rows = (out.rows as string).split('\n').map((r) => [...r])
    for (const [c, r] of cells) rows[r][c] = '#'
    assert.equal(out.painted, rows.map((r) => r.join('')).join('\n'))
    assert.notEqual(out.painted, out.rows)
    assert.equal(out.kept, true, 'a rewind makes every change again')
    assert.match(String(out.saved), /^saved a\.kiln lines=\d+/)
    assert.deepEqual(page.errors(), [])
    // The scene file: the hero starts where it was put, the wall is gone, the map painted, the two made at the end.
    const x = drag[1], y = drag[2], h2 = (out.x60 as number) + 1
    assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'),
      `world gravity=0,0\nentity hero\n  pos ${x} ${y}\n  vel 2 0\n  box 1 1   # the one that moves\nentity map\n  pos 0 4\n  tiles\n${rows.map((r) => `    ${r.join('')}\n`).join('')}` +
      `entity hero2\n  pos ${h2} ${y}\n  vel 2\n  box 1 1\nentity thing2\n  pos ${make[1]} ${make[2]}\n  box 1 1\n`)
  } finally { server.close() }
})

test('browser: in the 3D view an entity is dragged along the floor and a floor plan is painted, kept through a rewind, and saved into the scene', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-place3-'))
  // The eye is on an entity of its own that has no box, so it stays put while the hero is moved, and looks at the hero's middle.
  const scene = 'world hz=60 gravity=0,0\nentity cam\n  pos 0.5 -0.5 0.5\n  eye 0 -8 6\nentity hero\n  pos 0 -1 0\n  box 1 1 1\nentity map\n  pos -4 0 -4\n  tiles plane=xz\n    ........\n    ........\n    ........\n    ........\n    ........\n    ........\n    ........\n    ........\n'
  writeFileSync(join(dir, 'a.kiln'), scene)
  const server = await serve(join(dir, 'a.kiln'), undefined, 0)
  try {
    const page = await browser.open(`http://127.0.0.1:${server.port}/?paused&offscreen`, { width: 1000, height: 640 }, { serve: server.files })
    const out = await page.eval<Record<string, string | number | boolean | string[]>>(`new Promise((done) => {
      const $ = (id) => document.getElementById(id)
      const poll = async () => {
        if ($('error').textContent) return done({ err: $('error').textContent })
        if (!window.kiln || !$('new-entity')) return setTimeout(poll, 30)
        try { await steps() } catch (e) { done({ err: [e.stack, $('changed').textContent, $('changes').textContent].join(' | ') }) }
      }
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const view = $('view3d'), box = () => view.getBoundingClientRect()
      const send = (type, x, y) => view.dispatchEvent(new PointerEvent(type, { clientX: box().left + x, clientY: box().top + y, bubbles: true, isPrimary: true }))
      const click = (x, y) => { send('pointerdown', x, y); send('pointerup', x, y) }
      const n = () => $('changes').children.length
      const world = () => kiln.world, id = (name) => world().ids.get(name)
      const pos = (name) => { const p = world().get(id(name), 'pos'); return [p.x / 65536, p.y / 65536, p.z / 65536] }
      const state = () => [kiln.hash(), world().get(id('map'), 'tiles').rows]
      const steps = async () => {
        // The middle of the view, once it is laid out.
        let mid = [0, 0]
        // The 3D view picks from the last frame it drew: wait for one.
        for (const end = Date.now() + 30000; Date.now() < end && $('entity').value !== 'hero';) { await frame(); mid = [box().width / 2, box().height / 2]; click(mid[0], mid[1]) }
        if ($('entity').value !== 'hero') return done({ err: 'no 3D frame: ' + (view.hidden ? 'hidden' : 'shown') + ', chose ' + $('entity').value })
        kiln.seek(20)
        // Dragged right by 80 pixels: along x on the level of its top, not up or down, nor nearer.
        send('pointerdown', mid[0], mid[1]); send('pointermove', mid[0] + 40, mid[1]); send('pointermove', mid[0] + 80, mid[1]); send('pointerup', mid[0] + 80, mid[1])
        const dragged = pos('hero')
        // Painting: a click on a cell of the floor in front of the hero, then a drag to the right along its row.
        $('paint').value = '#'
        const rows = world().get(id('map'), 'tiles').rows
        let cell = null
        for (let y = mid[1] + 30; y < box().height && !cell; y += 10) { click(mid[0] - 100, y); if (n() === 2) cell = [mid[0] - 100, y] }
        if (!cell) return done({ err: 'no cell painted' })
        send('pointerdown', cell[0], cell[1])
        for (let d = 10; d <= 200; d += 10) send('pointermove', cell[0] + d, cell[1])
        send('pointerup', cell[0] + 200, cell[1])
        $('paint').value = ''
        const painted = world().get(id('map'), 'tiles').rows
        const listed = [...$('changes').children].map((c) => c.textContent.slice(1))
        const now = state()
        kiln.seek(5); kiln.seek(20)
        const again = state()
        // The floor drawn again from the painted map: a frame takes it.
        await frame()
        $('save').click()
        for (const end = Date.now() + 10000; Date.now() < end && !/^saved/.test($('changed').textContent);) await new Promise((r) => setTimeout(r, 30))
        done({ dragged, rows, painted, listed, kept: JSON.stringify(now) === JSON.stringify(again), saved: $('changed').textContent, err: $('error').textContent })
      }
      poll()
    })`)
    assert.equal(out.err, '', String(out.err))
    const listed = out.listed as string[]
    const drag = /^20 hero pos x=(\S+) z=(\S+)$/.exec(listed[0])
    assert.ok(drag, `listed ${listed}`)
    assert.deepEqual(out.dragged, [+drag[1], -1, +drag[2]])
    assert.ok(+drag[1] > 0.5, `dragged to x=${drag[1]}`)
    assert.equal(+drag[2], 0, 'a drag across the view keeps the depth')
    const click = /^20 map tile (\d+),(\d+)=#$/.exec(listed[1]), stroke = listed[2]?.split('; ')
    assert.ok(click, listed[1])
    // In front of the hero (the eye is on the +z side), and the stroke along the same row, to the right.
    assert.ok(+click[2] >= 4, `row ${click[2]}`)
    assert.ok(stroke && stroke.length >= 2 && stroke.every((l) => l.startsWith(`20 map tile `) && l.endsWith(`,${click[2]}=#`)), listed[2])
    const cols = [click[1], ...stroke.map((l) => /tile (\d+),/.exec(l)![1])].map(Number)
    assert.deepEqual(cols, [...cols].sort((a, b) => a - b), 'left to right')
    assert.equal(listed.length, 3)
    const rows = (out.rows as string).split('\n').map((r) => [...r])
    for (const c of cols) rows[+click[2]][c] = '#'
    assert.equal(out.painted, rows.map((r) => r.join('')).join('\n'))
    assert.equal(out.kept, true, 'a rewind makes every change again')
    assert.match(String(out.saved), /^saved a\.kiln lines=\d+/)
    assert.deepEqual(page.errors(), [])
    // The scene file: the hero where it was put (a z of 0 is not written), the floor painted.
    assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'),
      scene.replace('pos 0 -1 0', `pos ${drag[1]} -1`).replace(/(    \.{8}\n){8}/, rows.map((r) => `    ${r.join('')}\n`).join('')))
  } finally { server.close() }
})

test('play: only the served page may save, only over a scene of the game, and not over a file changed since', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-save-'))
  writeFileSync(join(dir, 'a.kiln'), 'entity a\n  pos 0 0\n')
  writeFileSync(join(dir, 'notes.txt'), 'keep')
  const server = await serve(join(dir, 'a.kiln'), undefined, 0)
  const origin = `http://127.0.0.1:${server.port}`
  const post = async (body: object, headers: Record<string, string> = { origin, 'content-type': 'application/json' }) => {
    const r = await fetch(`${origin}/save`, { method: 'POST', headers, body: JSON.stringify(body) })
    return [r.status, await r.text()] as const
  }
  try {
    const base = 'entity a\n  pos 0 0\n', text = 'entity a\n  pos 1 0\n'
    assert.equal((await post({ scene: 'a.kiln', base, text }, { origin: 'http://evil.test', 'content-type': 'application/json' }))[0], 403)
    assert.equal((await post({ scene: 'a.kiln', base, text }, { origin, 'content-type': 'text/plain' }))[0], 403)
    assert.equal((await post({ scene: 'notes.txt', base: 'keep', text: 'x' }))[0], 400)
    assert.equal((await post({ scene: '../a.kiln', base, text }))[0], 400)
    assert.equal((await post({ scene: 'a.kiln', base: 'entity b\n', text }))[0], 409)
    assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'), base)
    assert.deepEqual(await post({ scene: 'a.kiln', base, text }), [200, 'saved a.kiln'])
    assert.equal(readFileSync(join(dir, 'a.kiln'), 'utf8'), text)
    assert.equal(readFileSync(join(dir, 'notes.txt'), 'utf8'), 'keep')
    assert.equal((await fetch(`${origin}/game/a.kiln`, { method: 'POST' })).status, 404)
  } finally { server.close() }
})
