// The game with two defects put in (proof/ttvg/s4x) and the plan that judges it (bench/judge56.json).
// Check numbers only: nothing here prints a sealed spec. No model is called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { armOf, table } from '../bench/judgeab.ts'
import { GAMES, PLANTED, specOf } from '../bench/judgebatch.ts'

const file = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url))
const tmp = (): string => mkdtempSync(join(tmpdir(), 'kiln-s4x-'))

test('S4x: the S4 game but for life.ts, and only the planted checks break', () => {
  for (const f of ['life.kiln', 'life.input']) assert.deepEqual(readFileSync(file(`${GAMES.S4x}/${f}`)), readFileSync(file(`${GAMES.S4}/${f}`)), f)
  const failing = (game: string): string[] => {
    const dir = tmp()
    cpSync(file('proof/spec-checks/S4'), dir, { recursive: true })
    for (const f of ['life.kiln', 'life.ts']) copyFileSync(file(`${game}/${f}`), join(dir, f))
    const out = spawnSync(process.execPath, [file('src/cli.ts'), 'test', dir, '--spec', file('proof/compare/sealed/S4.md')], { encoding: 'utf8' }).stdout
    assert.match(out, /^checks S4\.md: \d+ of 14 /m)
    return [...out.matchAll(/^check (\d+) FAIL/gm)].map((m) => m[1])
  }
  assert.deepEqual(failing(GAMES.S4), [])
  assert.deepEqual(failing(GAMES.S4x), PLANTED.S4x)
  assert.deepEqual([specOf('S4x'), specOf('S4'), armOf('S4x-opus56v14-2'), armOf('unfinished-S4x-opus56v14-2-1')], ['S4', 'S4', 'opus56v14', undefined])
})

const judgeab = (args: string[], env: Record<string, string> = {}): { status: number | null, out: string } => {
  const r = spawnSync(process.execPath, [file('bench/judgeab.ts'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  return { status: r.status, out: r.stdout }
}

test('judge56 --dry: 23 judges in order, the money, one command per arm, and none of the spec', () => {
  const out = join(tmp(), 'out'), r = judgeab(['run', '--plan', file('bench/judge56.json'), '--out', out, '--dry'])
  assert.equal(r.status, 0)
  const rows = [...r.out.matchAll(/^\| \d+ \| (\S+?)-(\S+?)-(\d)/gm)].map((m) => `${m[1]} ${m[2]}`), count: Record<string, number> = {}
  for (const x of rows) count[x] = (count[x] ?? 0) + 1
  assert.deepEqual(count, { 'S4 opus56v14': 2, 'S4 sonnet56v14': 2, 'S4 opusv14': 1, 'S4x opus56v14': 3, 'S4x sonnet56v14': 3, 'S4x opusv14': 1, 'S1 opus56v14': 1, 'S1 sonnet56v14': 1, 'S1 opusv14': 1, 'S2 opus56v14': 3, 'S2 sonnet56v14': 3, 'S2 opusv14': 2 })
  assert.match(r.out, /^\| 1 \| S4-opus56v14-1 \(pilot, stops over \$0\.8\)/m)
  assert.match(r.out, /^\| all \| 23 \| \$15\.92 \| \$22\.5 \|$/m)
  assert.equal(r.out.match(/^timeout 1200 /gm)?.length, 12)
  assert.ok(r.out.split('\n').length < 65 && !/independent tester|Screen pass checks/.test(r.out))
  assert.equal(existsSync(out), false)
})

test('judge56 with a stand-in: all 23 run, S4x is told apart in the ledger and in the table; the pilot can stop it', { skip: process.platform === 'win32' && 'the stand-in for claude is a #! script' }, () => {
  const go = (usd: number, spoil = ''): { status: number | null, out: string, dir: string, ledger: any[] } => {
    const dir = tmp(), fake = join(dir, 'claude'), log = join(dir, 'ledger.jsonl')
    // Opus says 8 and 13 fail everywhere, Sonnet that all pass.
    writeFileSync(fake, `#!${process.execPath}\nconst sonnet = process.argv.includes('claude-sonnet-5-6')\nconst checks = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, { v: !sonnet && (i === 7 || i === 12) ? 'fail' : 'pass', why: '' }]))\nconsole.log(JSON.stringify({ type: 'result', subtype: 'success', result: ${spoil ? JSON.stringify(spoil) : 'JSON.stringify({ checks })'}, total_cost_usd: ${usd}, num_turns: 1, usage: {} }))\n`)
    chmodSync(fake, 0o755)
    const plan = join(dir, 'plan.json'), p = JSON.parse(readFileSync(file('bench/judge56.json'), 'utf8'))
    writeFileSync(plan, JSON.stringify(p))
    const r = judgeab(['run', '--plan', plan, '--out', join(dir, 'out')], { KILN_CLAUDE: fake, KILN_LEDGER: log })
    return { ...r, dir: join(dir, 'out'), ledger: readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) }
  }
  const all = go(0.1)
  assert.equal(all.status, 0)
  assert.equal(readdirSync(all.dir).length, 23)
  assert.equal(all.ledger.filter((l) => l.spec === 'S4x').length, 7)
  const t = table([all.dir])
  assert.match(t, /^\| S4x \| opus56v14 \| 3 \| 3\/3 \| 8: 3\/3, 13: 3\/3 \| 0 \|$/m)
  assert.match(t, /^\| S4x \| sonnet56v14 \| 3 \| 0\/3 \| 8: 0\/3, 13: 0\/3 \| 0 \|$/m)
  const dear = go(0.9), odd = go(0.1, 'no answer here')
  assert.deepEqual([dear.status, readdirSync(dear.dir)], [1, ['S4-opus56v14-1']])
  assert.match(dear.out, /stop: the pilot S4-opus56v14-1 cost \$0\.90, over \$0\.8/)
  assert.deepEqual([odd.status, readdirSync(odd.dir), odd.ledger.length], [1, ['S4-opus56v14-1'], 2])
})
