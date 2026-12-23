// The scoreboard is the roadmap, so its counts are read from its own tables: a row
// without an edition, or a summary that no longer matches the rows, fails here. So does a
// row that names a check which is not there: a test file, an example, a reference image or
// a linked file that does not exist, or a row that says gated with an empty check column.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { faults, lacks, order, rewrite, rowsOf } from '../scripts/godotdemos.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const text = readFileSync(join(root, 'docs/PARITY.md'), 'utf8').replace(/\r\n/g, '\n')

// Ultra was removed from the plan on 2026-12-02; its rows are in "Left with Ultra", outside the count.
const EDITIONS = ['all', 'Lite', 'Standard', '—']
const STATUSES = ['full', 'part', 'works', 'none', 'number'] as const
type Status = (typeof STATUSES)[number]

const status = (cell: string): Status => {
  if (cell.startsWith('**gated**')) return /^\*\*gated\*\*\s*\(/.test(cell) ? 'part' : 'full'
  if (cell.startsWith('works')) return 'works'
  if (cell.startsWith('none')) return 'none'
  assert.match(cell, /^\d/, `unknown status "${cell}"`)
  return 'number'
}

/** Every feature row of every table that has a Kiln column. */
const rows = () => {
  const found: { name: string; edition: string; status: Status; check: string; line: string }[] = []
  let kiln = -1, check = -1
  for (const line of text.split('\n')) {
    const cells = line.startsWith('|') ? line.slice(1, -1).split('|').map(c => c.trim()) : null
    if (!cells) kiln = -1
    else if (cells[0] === 'Feature') {
      assert.equal(cells[1], 'Edition', `a table without an edition column: ${line}`)
      kiln = cells.indexOf('Kiln')
      check = cells.indexOf('Check')
    } else if (kiln >= 0 && !cells[0].startsWith('---')) {
      found.push({ name: cells[0], edition: cells[1], status: status(cells[kiln]), check: check >= 0 ? cells[check] ?? '' : '', line })
    }
  }
  return found
}

const count = (list: ReturnType<typeof rows>) => STATUSES.map(s => list.filter(r => r.status === s).length)

test('every row of the scoreboard names its edition', () => {
  const all = rows()
  assert.ok(all.length > 50)
  for (const r of all) assert.ok(EDITIONS.includes(r.edition), `${r.name}: edition "${r.edition}"`)
})

test('the counts written above the tables are the counts of the rows', () => {
  const all = rows()
  const [full, part, works, none, number] = count(all)
  const said = text.match(/(\d+) rows: \*\*(\d+) gated in full, (\d+) gated in part, (\d+) works,\s+(\d+) none\*\*/)
  assert.ok(said, 'the summary sentence is missing')
  assert.deepEqual(said.slice(1).map(Number), [all.length, full, part, works, none])
  assert.equal(number, 1)
  for (const edition of EDITIONS) {
    const line = text.split('\n').find(l => l.startsWith(`| ${edition} |`) && /^\|[^|]+\|(\s*\d+\s*\|){6}$/.test(l))
    assert.ok(line, `no count line for ${edition}`)
    const of = all.filter(r => r.edition === edition)
    assert.deepEqual(line.split('|').slice(2, -1).map(Number), [...count(of), of.length], edition)
  }
  assert.ok(!text.split('\n').some(l => l.startsWith('| Ultra |')), 'Ultra has no count line any more')
})

test('a gated row names its check', () => {
  for (const r of rows()) if (r.status === 'full' || r.status === 'part') assert.ok(r.check.length > 0, `${r.name}: gated, and the check column is empty`)
})

test('what the scoreboard names is there: test files, examples, reference images, linked files', () => {
  const missing: string[] = []
  for (const m of text.matchAll(/tests\/[\w-]+\.test\.ts/g)) if (!existsSync(join(root, m[0]))) missing.push(m[0])
  // Links are relative to docs/; an anchor is not part of the path.
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1].split('#')[0]
    if (target && !/^[a-z]+:/.test(target) && !existsSync(join(root, 'docs', target))) missing.push(target)
  }
  const hashed = new Set(readFileSync(join(root, 'examples/HASHES'), 'utf8').split('\n').map(l => l.split('.kiln')[0]).filter(Boolean))
  for (const m of text.matchAll(/examples? ((?:`\w+`(?:, | and )?)+) in `examples\/HASHES`/g)) {
    for (const [, name] of m[1].matchAll(/`(\w+)`/g)) if (!hashed.has(name)) missing.push(`examples/${name}.kiln in HASHES`)
  }
  const images = readdirSync(join(root, 'tests/images')).map(f => f.split('@')[0])
  for (const m of text.matchAll(/[Rr]eference images? \(`(\w+)`/g)) if (!images.includes(m[1])) missing.push(`tests/images/${m[1]}@*.png`)
  assert.deepEqual(missing, [], 'named in docs/PARITY.md and not in the repository')
})

// docs/GODOT-DEMOS.ko.md: Godot's official demos, each one possible now, blocked, not known or not meant for Kiln.
test('the table of Godot demos: its sums and its order are what its rows give, what is possible names its ground', () => {
  const demos = readFileSync(join(root, 'docs/GODOT-DEMOS.ko.md'), 'utf8').replace(/\r\n/g, '\n'), all = rowsOf(demos);
  assert.equal(all.length, 140);
  assert.deepEqual(faults(all), []);
  assert.equal(rewrite(demos), demos, 'node scripts/godotdemos.ts --write');
  assert.doesNotMatch(demos, /\| \? \|$/m, 'a feature without a cost');
  for (const r of all) for (const m of r.why.matchAll(/\]\(([^)]+)\)/g)) assert.ok(existsSync(join(root, 'docs', m[1])), `${r.name}: ${m[1]}`);
})

test('the order of what to build next: what newly opens the most demos, then what more demos wait for, XR last', () => {
  const row = (name: string, why: string) => ({ kind: 'k', name, what: '', state: '막힘', why });
  const steps = order([row('a', 'x, y'), row('b', 'x (a note, with a comma)'), row('c', 'y, z(p·q)'), row('d', 'XR'), row('e', 'XR'), row('f', 'XR, x'), { ...row('g', 'x'), state: '가능' }]);
  assert.deepEqual(steps.map((s) => [s.feature, s.wanted, s.alone, s.opens, s.total]), [['x', 3, 1, 1, 1], ['y', 2, 0, 1, 2], ['z(p·q)', 1, 0, 1, 3], ['XR', 3, 2, 3, 6]]);
})

test('a row at none that counts Godot demos gives the count of the table of demos', () => {
  const demos = readFileSync(join(root, 'docs/GODOT-DEMOS.ko.md'), 'utf8').replace(/\r\n/g, '\n');
  const blocked = rowsOf(demos).map(lacks);
  const said = [...text.matchAll(/\| none \| (\d+) of Godot's (\d+) official demos need it \([^"]*"([^"]+)"\)/g)];
  assert.equal(said.length, 4);
  for (const [, n, , feature] of said) assert.equal(+n, blocked.filter((b) => b.includes(feature)).length, feature);
})

test('the rows that left with Ultra are not counted', () => {
  const left = text.slice(text.indexOf('## Left with Ultra'))
  assert.ok(left.length > 100, 'the section is missing')
  for (const name of ['Nanite', 'Lumen', 'World streaming']) {
    assert.ok(left.includes(name), name)
    assert.ok(!rows().some(r => r.name.includes(name)), `${name} is counted`)
  }
})
