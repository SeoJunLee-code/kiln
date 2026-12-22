// The grader of the 3D comparison (bench/compare3d) graded: answers made by hand that are right pass
// every item, and each fault put in on purpose fails its own item and no other.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { colorName, gap, measure, PALETTE, SHADES, wrong } from '../bench/compare3d/glb.ts'
import { ITEMS, osItem, readHashes, readSet, scoreWord } from '../bench/compare3d/score.ts'
import type { Hashes, Item, Result } from '../bench/compare3d/score.ts'
import { boxes, FAULTS, WORDS } from './compare3d/handmade.ts'
import type { Fault } from './compare3d/handmade.ts'

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
// The scoring itself is done on Linux; the other OSes only replay (oshash.ts).
const skip = process.platform !== 'linux' ? 'scored on Linux only' : !existsSync(here('../tools/gltf-validator/node_modules')) ? 'npm ci --prefix tools/gltf-validator' : false

async function graded(fault: Fault, ids: string[]): Promise<Result[]> {
  const root = mkdtempSync(join(tmpdir(), 'compare3d-hand-'))
  try {
    mkdirSync(join(root, 'scripts'))
    writeFileSync(join(root, 'scripts/make3d.ts'), `import { tool } from ${JSON.stringify(new URL('compare3d/handmade.ts', import.meta.url).href)}\nprocess.exitCode = tool(process.argv.slice(2), '${fault}')\n`)
    const out: Result[] = []
    for (const w of WORDS) if (ids.includes(w.id)) out.push(await scoreWord(root, w, join(root, 'out'), fault === 'walled' ? 4 : 30))
    return out
  } finally { rmSync(root, { recursive: true, force: true }) }
}
const not = (r: Result): Item[] => ITEMS.filter((i) => i !== 'os' && r.items[i].is !== 'pass')

test('grader: right answers pass every item, also under another name and asked twice', { skip }, async () => {
  for (const r of await graded('none', ['h-1', 'h-2', 'h-3'])) {
    assert.deepEqual(not(r), [], JSON.stringify(r))
    assert.equal(r.items.os.is, 'na', 'item 6 is not passed before three OSes ran it')
    assert.ok(r.notes.includes('other-name=yes') && r.notes.includes('twice=same'), r.notes.join(' '))
  }
})

const ON: Partial<Record<Fault, string>> = { exit: 'h-1', bounds: 'h-1', hole: 'h-2', loose: 'h-3', warned: 'h-1', count: 'h-3', size: 'h-2', color: 'h-1', stored: 'h-3', ghost: 'h-1', walled: 'h-1', squashed: 'h-3', still: 'h-2', short: 'h-3', easy: 'h-1' }
for (const [fault, item] of Object.entries(FAULTS)) {
  test(`grader: '${fault}' fails ${item} and nothing else`, { skip }, async () => {
    const [r] = await graded(fault as Fault, [ON[fault as Fault]!])
    assert.deepEqual(not(r), [item], JSON.stringify(r.items))
    assert.equal(r.items[item].is, 'fail')
    if (fault === 'stored') assert.match(r.items.words.why, /STORED ANSWER/)
  })
}

test('grader: a tool that makes nothing fails item 1, and the rest is not measured, not passed', { skip }, async () => {
  const [r] = await graded('nothing', ['h-1'])
  assert.equal(r.items.glb.is, 'fail')
  for (const i of ITEMS) if (i !== 'glb') assert.equal(r.items[i].is, 'na')
})

test('grader: a door on a physics hinge is measured by how far it turned', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'compare3d-hinge-'))
  try {
    writeFileSync(join(dir, 'scene.kiln'), `world hz=60 gravity=0,30 physics=box3d
entity player
  pos 1 -1 4.6
  box 0.8 1 0.8
  vel
  body
  ctrl 4 0 xz
  eye 0 -6 8
entity floor
  pos 0 0 0
  box 12 1 10
  solid
entity object
  pos 5.9 -1.5 3.8
  box 0.2 1.5 0.2
  solid
entity object_moving
  pos 5.95 -1.4 4.05
  box 0.1 1.2 1.6
  rigid
  joint hinge object 0 0 -0.85 axis=y min=0 max=90
entity object_moving2
  pos 5.95 -3 8.05
  box 0.1 1.2 1.2
  rot 0 spin=90 axis=x
entity goal
  pos 9 -1 4.4
  box 1.2 1 1.2
expect reach player goal by 600
`)
    writeFileSync(join(dir, 'keys.input'), '0 right down\n')
    const r = spawnSync(process.execPath, [here('../bench/compare3d/play.ts'), dir, 'answer', join(dir, 'keys.input')], { encoding: 'utf8' })
    const got = JSON.parse(/^RESULT (.*)$/m.exec(r.stdout)![1])
    assert.equal(got.ok, true)
    assert.ok(Math.abs(got.moved[0].turn - 90) < 1, `door ${got.moved[0].turn}`)
    assert.ok(Math.abs(got.moved[1].turn - 900) < 1, `wheel ${got.moved[1].turn}: whole rounds count`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('grader: item 6 passes only when three OSes end on one state', () => {
  const run = (os: string, walk = 'aa'): Hashes => ({ os, words: { w: { walk, answer: 'bb' } } })
  assert.equal(osItem('w', [run('linux'), run('darwin'), run('win32')]).is, 'pass')
  assert.equal(osItem('w', [run('linux'), run('darwin'), run('win32', 'ab')]).is, 'fail')
  assert.equal(osItem('w', [run('linux'), run('darwin')]).is, 'na')
  const log = `2026 HASHES a ${JSON.stringify(run('linux'))}\n2026 HASHES b ${JSON.stringify(run('linux', 'ab'))}\n`
  assert.deepEqual(readHashes(log, 'b'), run('linux', 'ab'))
  assert.throws(() => readHashes(log), /2 packs/)
  assert.equal(osItem('v', [run('linux'), run('darwin'), run('win32')]).is, 'na')
})

test('measure: a GLB another program made, and the names of colours', () => {
  const barrel = measure(new Uint8Array(readFileSync(here('../forge/barrel.glb'))))
  assert.ok([0.8, 0.8, 1].every((v, k) => Math.abs(barrel.size[k] - v) < 0.01), barrel.size.join('x'))
  assert.equal(barrel.pieces.length, 1)
  for (const [name, hex] of [...Object.entries(PALETTE), ...SHADES]) {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    assert.equal(colorName(c), name)
  }
  const two = measure(boxes([{ color: 'red', at: [0, 0, 0], size: [1, 1, 1] }, { color: 'red', at: [3, 0, 0], size: [1, 2, 1] }]))
  assert.equal(two.pieces.length, 2)
  assert.equal(gap(two), 0.5)
  assert.deepEqual(wrong(two, [{ k: 'size', axis: 'x', m: 4 }, { k: 'count', color: 'red', n: 2 }]), [])
  assert.equal(wrong(two, [{ k: 'size', axis: 'x', m: 4.3 }, { k: 'has', color: 'blue' }]).length, 2)
})

test('words: ten to practise on, half English and half Korean, each with three facts or more', () => {
  const { set } = readSet(here('../bench/compare3d/practice.json'))
  assert.equal(set.words.length, 10)
  for (const q of set.words) for (const a of [q, q.alt, q.other]) assert.ok(a.want.length >= 3 && a.text.length > 0, q.id)
  for (const q of set.words) assert.equal(q.want.some((f) => f.k === 'move'), q.id.startsWith('p2'))
})
