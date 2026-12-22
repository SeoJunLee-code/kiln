// The grader of the 3D comparison (bench/compare3d) graded: answers made by hand that are right pass
// every item, and each fault put in on purpose fails its own item and no other.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { colorName, gap, measure, PALETTE, SHADES, stands, wrong } from '../bench/compare3d/glb.ts'
import { ITEMS, osItem, readHashes, readSet, refuse, scoreWord } from '../bench/compare3d/score.ts'
import type { Hashes, Item, Refusal, Result } from '../bench/compare3d/score.ts'
import { facts } from '../bench/compare3d/spec.ts'
import { BAD, boxes, FAULTS, WORDS } from './compare3d/handmade.ts'
import type { Fault } from './compare3d/handmade.ts'

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))
// The scoring itself is done on Linux; the other OSes only replay (oshash.ts).
const skip = process.platform !== 'linux' ? 'scored on Linux only' : !existsSync(here('../tools/gltf-validator/node_modules')) ? 'npm ci --prefix tools/gltf-validator' : false

async function graded(fault: Fault, ids: string[]): Promise<Result[]> { return (await asked(fault, ids)).results }
async function asked(fault: Fault, ids: string[]): Promise<{ results: Result[], refusal: Refusal }> {
  const root = mkdtempSync(join(tmpdir(), 'compare3d-hand-'))
  try {
    mkdirSync(join(root, 'scripts'))
    writeFileSync(join(root, 'scripts/make3d.ts'), `import { tool } from ${JSON.stringify(new URL('compare3d/handmade.ts', import.meta.url).href)}\nprocess.exitCode = tool(process.argv.slice(2), '${fault}')\n`)
    const out: Result[] = []
    for (const w of WORDS) if (ids.includes(w.id)) out.push(await scoreWord(root, w, join(root, 'out'), fault === 'walled' ? 4 : 30))
    return { results: out, refusal: refuse(root, BAD, join(root, 'out')) }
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

test('grader: a part that hangs on a turning pivot is as right as one that turns in place', { skip }, async () => {
  const [r] = await graded('hinged', ['h-2'])
  assert.deepEqual(not(r), [], JSON.stringify(r))
})

const ON: Partial<Record<Fault, string>> = { exit: 'h-1', bounds: 'h-1', hole: 'h-2', loose: 'h-3', warned: 'h-1', count: 'h-3', size: 'h-2', color: 'h-1', stored: 'h-3', ghost: 'h-1', walled: 'h-1', squashed: 'h-3', still: 'h-2', short: 'h-3', easy: 'h-1', place: 'h-1', axis: 'h-2', bystander: 'h-2', 'hinged-half': 'h-2', 'hinged-axis': 'h-2', 'hinged-pair': 'h-2' }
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

test('grader: a wrong spec has to be refused by the field that is wrong', { skip }, async () => {
  assert.deepEqual((await asked('none', [])).refusal, { id: 'h-bad', ok: true, why: '' })
  assert.equal((await asked('agrees', [])).refusal.ok, false)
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

test('grader: what hangs on a parent is measured by its turn in the world, once', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'compare3d-parent-'))
  // Two and a half seconds: spin=30 goes 75 degrees. Each part stands on its own chain of parents.
  const arm = (name: string, more: string): string => `entity ${name}\n  box 1 0.2 0.2\n${more}`
  const scene = (first: string): string => `world hz=60 gravity=0,30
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
entity pivot
  pos 6 -1 5
  box 0.1 0.1 0.1
${first}entity quiet
  pos 6 -3 5
  box 0.1 0.1 0.1
entity goal
  pos 9 -1 4.4
  box 1.2 1 1.2
${arm('object_moving_bare', '  parent pivot 0.5 0 0\n')}${arm('object_moving_still', '  parent pivot 0.5 0 0\n  rot 0 axis=y\n')}${arm('object_moving_both', '  parent pivot 0.5 0 0\n  rot 0 spin=10 axis=y\n')}${arm('object_moving_back', '  parent pivot 0.5 0 0\n  rot 0 spin=-30 axis=y\n')}${arm('object_moving_grandchild', '  parent object_moving_both 0.5 0 0\n  rot 0 spin=4 axis=y\n')}${arm('object_moving_alone', '  parent quiet 0.5 0 0\n  rot 0 spin=20 axis=x\n')}expect reach player goal by 150
`
  const play = (mode: string[]): any => JSON.parse(/^RESULT (.*)$/m.exec(spawnSync(process.execPath, [here('../bench/compare3d/play.ts'), dir, ...mode], { encoding: 'utf8' }).stdout)![1])
  try {
    writeFileSync(join(dir, 'scene.kiln'), scene('  rot 0 spin=30 axis=y\n'))
    writeFileSync(join(dir, 'keys.input'), '0 right down\n')
    const moved = Object.fromEntries(play(['answer', join(dir, 'keys.input')]).moved.map((m: any) => [m.name.slice('object_moving_'.length), m]))
    const turns = Object.fromEntries(Object.entries(moved).map(([n, m]: [string, any]) => [n, Math.round(m.turn)]))
    assert.deepEqual(turns, { bare: 75, still: 75, both: 100, back: 0, grandchild: 110, alone: 50 })
    assert.ok(Math.abs(moved.bare.about[1]) > 0.999 && Math.abs(moved.alone.about[0]) > 0.999, 'and about its own axis')
    // An arm half a metre from the pivot goes along the arc: its place is the engine's, whatever the turn is taken for.
    assert.ok(Math.abs(moved.bare.slide - Math.sin(75 / 2 * Math.PI / 180)) < 0.01, `slide ${moved.bare.slide}`)
    // Turned at the start: by a parent too, and half round is turned.
    for (const [first, turned] of [['', false], ['  rot 90 axis=y\n', true], ['  rot 180 axis=y\n', true]] as const) {
      writeFileSync(join(dir, 'scene.kiln'), scene(first))
      assert.equal(play(['hit']).items.find((i: any) => i.name === 'object_moving_bare').turned, turned, first)
    }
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

test('stands: each word of place, right and wrong', () => {
  const at = (...mids: number[][]): { lo: number[], hi: number[] }[] => mids.map((c) => ({ lo: c.map((v) => v - 0.05), hi: c.map((v) => v + 0.05) }))
  const ref = { lo: [-1, 0, -1], hi: [1, 1, 1] }, four = [[-0.9, 0, -0.9], [0.9, 0, -0.9], [-0.9, 0, 0.9], [0.9, 0, 0.9]]
  const right: [string, number[][], ('x' | 'y' | 'z')?][] = [['above', [[0, 1.05, 0]]], ['below', [[0, -0.1, 0]]], ['left', [[-1, 0, 0]]], ['right', [[1.2, 0, 0]]], ['front', [[0, 0, 1.1]]], ['back', [[0, 0, -1.1]]],
    ['sides', [[-1.1, 0, 0], [1.1, 0, 0]]], ['inside', [[0, 0.5, 0]]], ['corners', four], ['row', [[0, 0, 0], [0.5, 0, 0], [1, 0, 0]], 'x'], ['ring', [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]], 'z']]
  const off: typeof right = [['above', [[0, 0.5, 0]]], ['below', [[0, 0.5, 0]]], ['left', [[0, 0, 0]]], ['right', [[0, 0, 0]]], ['front', [[0, 0, 0]]], ['back', [[0, 0, 1.1]]],
    ['sides', [[1.1, 0, 0.5], [1.1, 0, 0]]], ['inside', [[0, 1.2, 0]]], ['corners', four.slice(0, 3)], ['row', [[0, 0, 0], [0.2, 0, 0], [1, 0, 0]], 'x'], ['ring', [[1, 0, 0], [0.9, 0.3, 0], [-1, 0, 0], [0, -1, 0]], 'z']]
  for (const [word, mids, axis] of right) assert.equal(stands(word, at(...mids), ref, axis, 0.05), true, word)
  for (const [word, mids, axis] of off) assert.equal(stands(word, at(...mids), ref, axis, 0.05), false, `not ${word}`)
})

test('practice: ten specs and four wrong ones, and the answers beside them are what the specs say', () => {
  const { set } = readSet(here('../bench/compare3d/practice.json'))
  assert.equal(set.words.length, 10)
  assert.equal(set.bad.length, 4)
  for (const q of set.words as (typeof set.words[number] & { want: unknown })[]) {
    assert.deepEqual(q.want, JSON.parse(JSON.stringify(facts(q.spec))), q.id)
    assert.ok(facts(q.alt).length >= 3)
    assert.equal(facts(q.spec).some((f) => f.k === 'move'), q.id.startsWith('p2'))
    for (const s of [q.spec, q.alt]) assert.equal(new Set(s.parts.map((p) => p.color)).size, s.parts.length, `${q.id}: a colour for each part`)
  }
})
