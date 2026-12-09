// The C1 pilot's pieces that hold without running anything: the seals, the shape of every spec and
// its independent checks, what an agent is given, the budget gate and the record. Messages name files
// and numbers only, so a failure does not print a held-out text.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { C1, gate, givenText, PILOT, rows, RUN_CAP, sealFailures, verdict } from '../scripts/c1pilot.ts'
import type { Outcome } from '../scripts/c1pilot.ts'
import { parseChecks } from '../scripts/judge.ts'
import type { Run } from '../scripts/ledger.ts'

const news = PILOT.filter((p) => p.sealed === 'c1')

test('every new spec and check file is sealed, and the seal holds', () => {
  const sealed = readFileSync(join(C1, 'SEAL.sha256'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => l.trim().split(/\s+/)[1])
  const files = ['specs', 'checks'].flatMap((d) => readdirSync(join(C1, d)).map((n) => `${d}/${n}`))
  assert.deepEqual([...sealed].sort(), [...files].sort())
  assert.deepEqual(sealFailures(C1), [])
})

test('between eight and twelve new specs, each with its checks', () => {
  assert.ok(news.length >= 8 && news.length <= 12, `${news.length} new specs`)
  for (const p of news) {
    assert.ok(existsSync(p.file), p.id)
    assert.ok(existsSync(join(C1, 'checks', `${p.id}.md`)), `${p.id} checks`)
  }
})

test('every spec says what done means, and every check is numbered, tagged and follows from a line of its spec', () => {
  for (const p of news) {
    const spec = readFileSync(p.file, 'utf8')
    assert.match(spec, /^## What done means$/m, p.id)
    const rules = new Set([...spec.matchAll(/^- (R\d+|G\d+)\./gm)].map((m) => m[1]))
    const checks = parseChecks(readFileSync(join(C1, 'checks', `${p.id}.md`), 'utf8'))
    assert.ok(checks.length >= 12, `${p.id}: ${checks.length} checks`)
    checks.forEach((c, i) => {
      assert.equal(c.n, i + 1, `${p.id} check numbering`)
      const tail = /\(([^()]*);\s*([FPSH](?:,\s*[FPSH])*)\)\s*$/.exec(c.see)
      assert.ok(tail || /\(H\)\s*$/.test(c.see), `${p.id} check ${c.n}: no (rules; tags) at the end`)
      for (const r of tail ? tail[1].match(/\b[RG]\d+\b/g) ?? [] : []) assert.ok(rules.has(r), `${p.id} check ${c.n} cites ${r}, not in the spec`)
    })
  }
})

test('a 2026-11-28 spec gives the agent only the text between its two lines', () => {
  assert.equal(givenText('head\n---\nthe game\n\nmore\n---\n## Checks\n| 1 | a | b |\n', true), 'the game\n\nmore\n')
  assert.equal(givenText('whole\n', false), 'whole\n')
  assert.throws(() => givenText('no lines\n', true), /K002/)
})

const run = (spec: string, usd: number, done = true): Run => ({ date: '2026-12-10', spec, setup: 'kiln', engine: 'e', model: 'm', effort: 'medium', usd, turns: 10, output: 1, seconds: 100, failures: 0, done, judge: null })

test('the gate counts only pilot specs and keeps the next run within the cap', () => {
  const ledger = [run('H3', 50), run('N1', 10), run('N9', 9)]
  assert.equal(gate(ledger, 'N1').spent, 19)
  assert.equal(gate(ledger, 'N1').go, 19 + 1.5 <= RUN_CAP)
  assert.equal(gate(ledger, 'N10').go, false)
})

test('the record: strict and usable verdicts, price per success, causes', () => {
  const o = (r: string, checks: Outcome['checks'], cause?: string): Outcome => ({ run: r, spec: 'N3', judge: 'person', checks, cause })
  assert.deepEqual(verdict(o('a', { 1: 'pass', 2: 'skip', 3: 'pass' })), { strict: true, usable: true })
  assert.deepEqual(verdict(o('a', { 1: 'pass', 2: 'pass', 3: 'pass', 4: 'pass', 5: 'fail' })), { strict: false, usable: true })
  const r = rows([{ run: 'r1/N3-1', s: run('N3', 0.6) }, { run: 'r2/N3-1', s: run('N3', 1.0, false) }],
    [o('r1/N3-1', { 1: 'pass' }), o('r2/N3-1', { 1: 'fail' }, 'F-QUALITY')])
  assert.equal(r.length, 1)
  assert.equal(r[0].strict, 1)
  assert.equal(r[0].perStrict, 1.6)
  assert.deepEqual(r[0].causes, { 'F-QUALITY': 1 })
})
