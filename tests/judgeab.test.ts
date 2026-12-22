import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { agreement, armName, armOf, mode, plan, plays, short } from '../bench/judgeab.ts'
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

test('judgeab: an entry may name its judge protocol; its arm says so', () => {
  assert.deepEqual(plan('claude-opus-5-5@v1.3:2:2,claude-opus-5-5@v1.4:2:2', 3, 2).map((x) => `${armName(x.model, x.protocol)}-${x.rep}`), ['opus-1', 'opusv14-1', 'opus-2', 'opusv14-2'])
  assert.equal(armOf('S2-opusv14-1'), 'opusv14')
})

test('judgeab: an entry that names no protocol is judged by the default, and says so in its arm; "opus" stays v1.3', () => {
  const [d, old] = plan('claude-opus-5-5,claude-opus-5-5@v1.3', 1, 2)
  assert.deepEqual([d.protocol, armName(d.model, d.protocol)], ['v1.4', 'opusv14'])
  assert.deepEqual([old.protocol, armName(old.model, old.protocol)], ['v1.3', 'opus'])
})

test('judgeab: a protocol it does not know stops the run before any judge', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'judgeab-')), 'out')
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../bench/judgeab.ts', import.meta.url)), 'run', '--out', out, '--cap', '1', '--spec', 'S4', '--usd', '2', '--models', 'claude-opus-5-5,claude-opus-5-5@v9'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stdout, /^unknown protocol 'v9': one of v1\.2, v1\.3, v1\.4/)
  assert.equal(existsSync(out), false)
})

test('judgeab: plays lists each play command with its machine time and its seeks', () => {
  const log = [
    { message: { content: [{ type: 'tool_use', id: 'a', input: { command: 'node trial.mjs --plan p.json --out o' } }, { type: 'tool_use', id: 'b', input: { file_path: 'x' } }] } },
    { message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'seek "Lap 2/3" from t=1: NOT SEEN (x)\nok trial game_ms=1 machine_ms=20 hash=0\nok trial game_ms=1 machine_ms=5 hash=0' }] } },
  ].map((x) => JSON.stringify(x)).join('\n')
  assert.deepEqual(plays(log), [{ command: 'node trial.mjs --plan p.json --out o', ms: 25, seeks: ['seek "Lap 2/3" from t=1: NOT SEEN (x)'] }])
})
