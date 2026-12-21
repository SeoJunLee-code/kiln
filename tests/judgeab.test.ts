import { test } from 'node:test'
import assert from 'node:assert/strict'
import { agreement, armOf, mode, plan, short } from '../bench/judgeab.ts'
import type { Row } from '../bench/judgebatch.ts'

const row = (verdict: Record<string, string>): Row => ({ verdict } as unknown as Row)

test('judgeab: arm names, card ① A arm as opus1219, B arm left out', () => {
  assert.equal(armOf('S4-sonnet-2'), 'sonnet')
  assert.equal(armOf('S1-A-3'), 'opus1219')
  assert.equal(armOf('S1-B-3'), undefined)
  assert.equal(armOf('unfinished-S1-opus-1-17'), undefined)
  assert.equal(short('claude-opus-5-5'), 'opus')
  assert.equal(short('claude-sonnet-5-5'), 'sonnet')
})

test('judgeab: agreement counts run pairs × checks, within an arm only distinct pairs', () => {
  const a = [row({ 1: 'pass', 2: 'pass' }), row({ 1: 'pass', 2: 'unsure' })]
  const b = [row({ 1: 'pass', 2: 'fail' })]
  assert.deepEqual(agreement(a, b, ['1', '2']), { agree: 2, pairs: 4 })
  assert.deepEqual(agreement(a, a, ['1', '2'], true), { agree: 1, pairs: 2 })
  assert.equal(mode([...a, row({ 2: 'unsure' })], '2'), 'unsure')
  assert.equal(mode(a, '2'), 'pass')
})

test('judgeab: plan takes turns, each model with its own count and cap', () => {
  assert.deepEqual(plan('claude-opus-5-5:1:2,claude-sonnet-5-5:3:1.2', 3, 2).map((x) => `${x.model}/${x.rep}/${x.usd}`),
    ['claude-opus-5-5/1/2', 'claude-sonnet-5-5/1/1.2', 'claude-sonnet-5-5/2/1.2', 'claude-sonnet-5-5/3/1.2'])
  assert.deepEqual(plan('a,b', 2, 1).map((x) => x.model + x.rep), ['a1', 'b1', 'a2', 'b2'])
})
