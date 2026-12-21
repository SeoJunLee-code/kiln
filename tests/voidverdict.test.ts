// A judge that gave no answer is no verdict: not a pass, not a fail, not "unsure" (scripts/answers.ts).
// Fake answers through every judging path: cut, refused, the provider's limit, a failed call, no
// JSON, and good answers laid out in ways the old readers missed. No model is called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { rowOf } from '../bench/judgebatch.ts'
import { TASKS, evaluate, table } from '../scripts/agenteval.ts'
import type { Client } from '../scripts/agenteval.ts'
import { logVoid, packetAnswer } from '../scripts/answers.ts'
import { agreement, agreementReport, parseAnswer } from '../scripts/autojudge.ts'
import { main as judgebatch } from '../scripts/batch/judgebatch.ts'
import { answerFrom } from '../scripts/judgewith.ts'
import { cells, parseVerdict, readSeries, tableText, verdictVoid } from '../scripts/ttvg.ts'

const file = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url))
const json = (f: string): any => JSON.parse(readFileSync(f, 'utf8'))
const tmp = (): string => mkdtempSync(join(tmpdir(), 'kiln-void-'))
const skip = process.platform === 'win32' && 'the stand-in for claude is a #! script'
const checks = (v = 'pass', n = 14): Record<string, unknown> => Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { v, why: 'stand-in {braces} "quoted"' }]))
const end = (o: object): string => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: '', total_cost_usd: 0.25, num_turns: 3, usage: {}, ...o })
/** How a judge's run can end without a verdict: the log's last line (none: it died), and the reason. */
const ENDS: [string, string, string][] = [
  ['limit', end({ is_error: true, stop_reason: 'stop_sequence', terminal_reason: 'api_error', api_error_status: 429, result: "You've hit your 5-hour limit · resets 3pm (UTC)", total_cost_usd: 0 }), 'limit'],
  ['refusal', end({ stop_reason: 'refusal', result: 'I cannot help with that.' }), 'refused'],
  ['token cap', end({ stop_reason: 'max_tokens', result: '{"checks": {"1": {"v": "pa' }), 'cut'],
  ['dollar cap', end({ subtype: 'error_max_budget_usd', is_error: true, result: undefined }), 'cut'],
  ['server error', end({ is_error: true, stop_reason: 'stop_sequence', api_error_status: 500, result: 'API Error: 500' }), 'error'],
  ['died', '{"type":"system","subtype":"init","model":"claude-opus-5-5"}', 'error'],
  ['prose', end({ result: 'I played {three} plans and all looked fine.' }), 'no json'],
  ['empty JSON', end({ result: '{"checks": {}, "plays": 2}' }), 'no json'],
]

test('a verdict is found whatever its spaces, line breaks and key order; an object with no answer is not one', () => {
  const v = checks('pass', 2), read = (reply: string): string[] => { const p = parseVerdict(reply, 2); return p.noReply ? ['none'] : Object.values(p.checks).map((c) => c.v) }
  for (const reply of [JSON.stringify({ checks: v }), `{ "checks": ${JSON.stringify(v)} }`, JSON.stringify({ checks: v }, null, 2), JSON.stringify({ plays: 3, checks: v }), `Seen {x}, "odd.\n\`\`\`json\n${JSON.stringify({ plays: 1, checks: v }, null, '\t')}\n\`\`\`\ndone }`]) assert.deepEqual(read(reply), ['pass', 'pass'], reply.slice(0, 40))
  assert.deepEqual(read(`{"checks": {"1": {"v": "fail"}}} then ${JSON.stringify({ checks: v })}`), ['pass', 'pass'], 'the last one counts')
  for (const reply of ['', '{"checks": {}}', '{"checks": {"1": "pass', '{"other": 1}']) assert.deepEqual(read(reply), ['none'], reply)
})

test('how a run ended, and when that leaves no verdict: nothing answered, or the provider stopped it half way', () => {
  for (const [name, log, why] of ENDS) { const end = logVoid(log); assert.equal(verdictVoid(parseVerdict(name === 'empty JSON' ? '{"checks": {}}' : '', 3), end), why, name) }
  const half = parseVerdict('', 3, { 1: { v: 'pass', why: '' } }), whole = parseVerdict('', 1, { 1: { v: 'pass', why: '' } })
  assert.equal(verdictVoid(half, 'cut'), undefined, 'at its own cap, what it had decided stands (v1.3)')
  assert.equal(verdictVoid(half, 'limit'), 'limit')
  assert.equal(verdictVoid(half, undefined), 'no json')
  assert.equal(verdictVoid(whole, 'limit'), undefined, 'every check was answered in the files')
  assert.equal(verdictVoid(parseVerdict('{"checks": {"1": {"v": "unsure"}}}', 2), undefined), undefined, 'an answer that leaves one out is an answer')
})

/** A claude that ends as `lines` say, one per call, the last one for ever; it counts its calls. */
function fakeClaude(dir: string, lines: string[]): { path: string, calls: () => number } {
  const path = join(dir, 'claude'), count = join(dir, 'calls')
  writeFileSync(count, '')
  writeFileSync(path, `#!${process.execPath}\nconst fs = require('node:fs'), lines = ${JSON.stringify(lines)}\nfs.appendFileSync(${JSON.stringify(count)}, 'x')\nconsole.log(lines[Math.min(fs.readFileSync(${JSON.stringify(count)}, 'utf8').length, lines.length) - 1])\n`)
  chmodSync(path, 0o755)
  return { path, calls: () => readFileSync(count, 'utf8').length }
}
const ttvg = (args: string[], env: Record<string, string>): number | null => spawnSync(process.execPath, [file('scripts/ttvg.ts'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } }).status
const GOOD = end({ result: JSON.stringify({ plays: 1, checks: checks() }, null, 1) })

test('ttvg judge: a void run is asked once more; valid then it counts, void again it is no verdict', { skip }, () => {
  for (const [name, bad, why] of ENDS) for (const [lines, valid] of [[[bad, GOOD], true], [[bad, bad, GOOD], false]] as const) {
    const dir = tmp(), out = join(dir, 'out'), claude = fakeClaude(dir, [...lines])
    mkdirSync(join(dir, 'game'))
    const status = ttvg(['judge', '--spec', 'S4', '--engine', 'kiln', '--game', join(dir, 'game'), '--out', out, '--name', 'S4-opus56v14-1', '--cap', '9', '--claude', claude.path], { KILN_LEDGER: join(dir, 'ledger.jsonl') })
    const run = json(join(out, 'S4-opus56v14-1', 'run.json')), row = rowOf(out, 'S4-opus56v14-1')!
    assert.deepEqual([status, claude.calls(), run.valid, run.void, run.voids[0].void], [valid ? 0 : 3, 2, valid, valid ? undefined : why, why], name)
    assert.deepEqual([row.valid, row.why, json(join(out, 'S4-opus56v14-1', 'verdict.json')).valid], [valid, valid ? '' : `no verdict: ${why}`, valid], name)
    const ledger = readFileSync(join(dir, 'ledger.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.deepEqual(ledger.map((l) => /\(no verdict: (.+?)\)/.exec(l.note)?.[1]), [why, valid ? undefined : why], name)
    assert.ok(existsSync(join(out, 'S4-opus56v14-1', 'judge-void.jsonl')))
  }
})

test('ttvg judge: a void run is not asked again when the cap has no room for it', { skip }, () => {
  const dir = tmp(), claude = fakeClaude(dir, [ENDS[6][1], GOOD])
  mkdirSync(join(dir, 'game'))
  assert.equal(ttvg(['judge', '--spec', 'S4', '--engine', 'kiln', '--game', join(dir, 'game'), '--out', join(dir, 'out'), '--name', 'x', '--cap', '2.2', '--claude', claude.path], { KILN_LEDGER: join(dir, 'l') }), 3)
  assert.equal(claude.calls(), 1, '$0.25 spent + $2 next > $2.20')
})

test('ttvg series: no verdict twice stops the series before a fix round; it is neither passed nor failed in the table', { skip }, () => {
  const build = end({ result: 'built' })
  for (const [name, bad, why] of ENDS) {
    const dir = tmp(), claude = fakeClaude(dir, [build, bad])
    assert.equal(ttvg(['series', '--spec', 'S4', '--engine', 'kiln', '--rep', '1', '--out', dir, '--claude', claude.path], { KILN_LEDGER: join(dir, 'l'), TTVG_MONTH_CAP: '100' }), 3, name)
    assert.equal(claude.calls(), 3, `${name}: one build, two judges, no fix`)
    const rec = json(join(dir, 'S4-kiln-1', 'series.json'))
    assert.deepEqual([rec.passed, rec.ttvg, rec.rounds.length, rec.noVerdict], [false, null, 1, { round: 0, why: `${why}, then ${why}` }], name)
    assert.equal(existsSync(join(dir, 'S4-kiln-1', 'run', 'JUDGE-FEEDBACK.md')), false)
    const [cell] = cells(readSeries(dir))
    assert.deepEqual([cell.n, cell.passed, cell.ttvg, cell.noVerdict], [0, 0, [], 1])
    assert.match(tableText(readSeries(dir)), /\| 1 \|$/)
  }
  const dir = tmp(), claude = fakeClaude(dir, [build, ENDS[0][1], GOOD])
  assert.equal(ttvg(['series', '--spec', 'S4', '--engine', 'kiln', '--rep', '1', '--out', dir, '--claude', claude.path], { KILN_LEDGER: join(dir, 'l') }), 0)
  const rec = json(join(dir, 'S4-kiln-1', 'series.json'))
  assert.deepEqual([rec.passed, rec.rounds.length, rec.rounds[0].judge.voids.length, rec.noVerdict], [true, 1, 1, undefined])
})

test('judgeab: an arm with two answers that are no verdict is out and the other goes on; the provider\'s limit twice stops the run', { skip }, () => {
  const run = (line: string): { status: number | null, folders: string[] } => {
    const dir = tmp(), out = join(dir, 'out'), path = join(dir, 'claude')
    writeFileSync(path, `#!${process.execPath}\nconsole.log(process.argv.includes('claude-sonnet-5-6') ? ${JSON.stringify(line)} : ${JSON.stringify(GOOD)})\n`)
    chmodSync(path, 0o755)
    const r = spawnSync(process.execPath, [file('bench/judgeab.ts'), 'run', '--out', out, '--cap', '30', '--spec', 'S4', '--reps', '2', '--models', 'claude-sonnet-5-6,claude-opus-5-6'], { encoding: 'utf8', env: { ...process.env, KILN_CLAUDE: path, KILN_LEDGER: join(dir, 'l') } })
    return { status: r.status, folders: readdirSync(out).sort() }
  }
  assert.deepEqual(run(ENDS[6][1]), { status: 1, folders: ['S4-opus56v14-1', 'S4-opus56v14-2', 'S4-sonnet56v14-1'] })
  assert.deepEqual(run(ENDS[0][1]), { status: 1, folders: ['S4-sonnet56v14-1'] })
})

test('judgeab: an old record whose reply had no JSON (every check unanswered) is left out, not read as all unsure', () => {
  const dir = tmp(), d = join(dir, 'S4-opus-1')
  mkdirSync(d)
  writeFileSync(join(d, 'run.json'), JSON.stringify({ protocol: 'v1.3', usd: 1, turns: 3, verdict: { unsure: 2 } }))
  writeFileSync(join(d, 'judge.jsonl'), end({ result: 'done' }))
  writeFileSync(join(d, 'verdict.json'), JSON.stringify({ checks: { 1: { v: 'unsure', why: 'no answer for this check' }, 2: { v: 'unsure', why: 'no answer for this check' } } }))
  assert.deepEqual([rowOf(dir, 'S4-opus-1')!.valid, rowOf(dir, 'S4-opus-1')!.why], [false, 'no verdict: no check answered'])
})

const CHECKS = [{ n: 1, do: 'a', see: 'b' }, { n: 2, do: 'c', see: 'd' }]

test('packet answers: after other braces, with values as objects, under a key; void says why', () => {
  for (const reply of ['{"1":"pass","2":"unsure"}', 'In {picture 1} and {} I see it.\n{ "2": "unsure",\n "1": "pass" }', '{"1":{"v":"pass","why":"p1"},"2":{"v":"unsure"}}', '{"checks":{"1":"pass","2":"unsure"}}']) assert.deepEqual(parseAnswer(reply, CHECKS), { checks: { 1: 'pass', 2: 'unsure' } }, reply)
  assert.equal(packetAnswer('{"a":1} {"1":"maybe"}'), undefined)
  assert.deepEqual(parseAnswer('{"void":"cut"}', CHECKS), { checks: {}, void: 'cut' })
  assert.deepEqual(parseAnswer('', CHECKS, 'error'), { checks: {}, void: 'error' })
  assert.deepEqual(parseAnswer('no idea', CHECKS), { checks: {}, void: 'no json' })
  assert.deepEqual(ENDS.map(([, log]) => answerFrom(log).void), ENDS.map(([, , why]) => why))
  const at = '', human = { a: { spec: 'H3' as const, setup: 'kiln', checks: { 1: { verdict: 'pass' as const, at } } } }
  const rows = agreement([{ id: 'a', spec: 'H3', engine: 'kiln' }], { a: { spec: 'H3', setup: 'kiln', checks: {}, void: 'cut' } }, human)
  assert.deepEqual([rows[0].judged, rows[0].noVerdict], [0, 1])
  assert.match(agreementReport(rows)[0], /no verdict on 1 games \(left out\)$/)
})

test('autojudge: a judge command with no answer runs once more, and void again is recorded as no verdict', { skip }, () => {
  const run = (outputs: string[]): { auto: any, calls: number, said: string } => {
    const dir = tmp(), archive = join(dir, 'archive'), out = join(dir, 'out'), n = join(dir, 'n'), cmd = join(dir, 'judge.cjs')
    mkdirSync(join(archive, 'holdout', 'H3', 'kiln-1', 'game'), { recursive: true })
    writeFileSync(join(archive, 'holdout', 'H3', 'kiln-1', 'game', 'main.kiln'), 'entity a\n')
    mkdirSync(join(out, 'H3-kiln-1'), { recursive: true }); writeFileSync(join(out, 'H3-kiln-1', 'PACKET.md'), '')
    writeFileSync(n, '')
    writeFileSync(cmd, `const fs = require('node:fs'), o = ${JSON.stringify(outputs)}; fs.appendFileSync(${JSON.stringify(n)}, 'x'); console.log(o[Math.min(fs.readFileSync(${JSON.stringify(n)}, 'utf8').length, o.length) - 1])\n`)
    const r = spawnSync(process.execPath, [file('scripts/autojudge.ts'), archive, '--judge', out, '--with', `"${process.execPath}" "${cmd}"`], { encoding: 'utf8' })
    return { auto: json(join(archive, 'auto-results.json'))['H3/kiln-1'], calls: readFileSync(n, 'utf8').length, said: r.stdout }
  }
  const twice = run(['{"void":"refused"}'])
  assert.deepEqual([twice.calls, twice.auto.void, twice.auto.checks], [2, 'refused', {}])
  assert.match(twice.said, /no verdict \(refused\)/)
  const once = run(['sorry', '{ "1": "pass" }'])
  assert.deepEqual([once.calls, once.auto.void, once.auto.checks[1]], [2, undefined, 'pass'])
})

test('judgebatch collect --again: void answers go once more as one batch, never a third time', async () => {
  const out = tmp(), names = ['H3-good', 'H3-late', 'H3-cut', 'H3-refused', 'H3-failed', 'H3-prose']
  for (const n of names) { mkdirSync(join(out, n)); writeFileSync(join(out, n, 'PACKET.md'), '# Judge x\n\n## Pictures\n\n## Checks\n\n| 1 | a | b |\n') }
  writeFileSync(join(out, 'batch.json'), JSON.stringify({ id: 'b1', model: 'claude-opus-5-6', spec: 'H3' }))
  const ok = (text: string, stop_reason = 'end_turn') => ({ type: 'succeeded', message: { stop_reason, content: [{ type: 'text', text }], usage: { input_tokens: 1000, output_tokens: 100 } } })
  const bad: Record<string, any> = { 'H3-cut': ok('', 'max_tokens'), 'H3-refused': ok('{"1":"pass"}', 'refusal'), 'H3-failed': { type: 'errored', error: { type: 'overloaded_error' } }, 'H3-prose': ok('It {looks} fine') }
  const batches: Record<string, Record<string, any>> = {
    b1: { 'H3-good': ok('Seen {}.\n{"1": "pass"}'), 'H3-late': ok('{"1":"fail"} and then a long expl', 'max_tokens'), ...bad },
    b2: { ...bad, 'H3-cut': ok('{"1":"pass"}') },
  }
  const sent: string[][] = [], said: string[] = []
  const api = { messages: { batches: {
    retrieve: async (id: string) => ({ id, processing_status: 'ended' }),
    results: async function* (id: string) { for (const [custom_id, result] of Object.entries(batches[id])) if (id === 'b1' || sent[0].includes(custom_id)) yield { custom_id, result } },
    create: async (p: { requests: { custom_id: string }[] }) => { sent.push(p.requests.map((r) => r.custom_id)); return { id: 'b2' } },
  } } }
  const collect = (...more: string[]) => judgebatch(['collect', out, '--ledger', join(out, 'l'), ...more], (s) => said.push(s), async () => api)
  assert.equal(await collect(), 0)
  assert.deepEqual(names.map((n) => json(join(out, n, 'answer.json')).void), [undefined, undefined, 'cut', 'refused', 'error', 'no json'])
  assert.equal(sent.length, 0, 'nothing is sent without --again')
  assert.equal(await collect('--again', '--max-usd', '0.0001'), 2, 'over the limit nothing is sent')
  assert.equal(await collect('--again'), 0)
  assert.equal(await collect('--again'), 0)
  assert.deepEqual(sent.map((s) => s.sort()), [['H3-cut', 'H3-failed', 'H3-prose', 'H3-refused']], 'once')
  assert.deepEqual(names.map((n) => { const a = json(join(out, n, 'answer.json')); return [a.attempt, a.valid, a.void] }), [[1, true, undefined], [1, true, undefined], [2, true, undefined], [2, false, 'refused'], [2, false, 'error'], [2, false, 'no json']])
  assert.equal(json(join(out, 'usage.json')).noVerdict, 3)
  await judgebatch(['answer', join(out, 'H3-refused')], (s) => said.push(s))
  assert.equal(said.at(-1), '{"void":"refused"}')
})

test('agenteval: a cut or refused reply is asked once more and is not the model\'s failure; the limit twice stops the run', async () => {
  const coin = TASKS.filter((t) => t.id === 'coin' || t.id === 'bell'), usage = { input_tokens: 10, output_tokens: 10 }
  const scene = '```kiln\nx\n```', run = (): { code: number; out: string } => ({ code: 0, out: '' })
  const go = async (steps: (string | Error)[]) => {
    let n = 0
    const api: Client = { messages: { create: async () => { const s = steps[Math.min(n++, steps.length - 1)]; if (s instanceof Error) throw s; return { content: [{ type: 'text', text: scene }], usage, stop_reason: s } } } }
    return { ...await evaluate({ models: ['claude-opus-5-6'], tasks: coin, maxUsd: 10, effort: 'medium', fixes: 2, out: tmp(), system: 'S' }, api, run, () => {}), n }
  }
  const cut = await go(['max_tokens', 'max_tokens', 'end_turn'])
  assert.deepEqual([cut.results.map((r) => [r.pass, r.void, r.calls]), cut.n], [[[false, 'cut', 2], [true, undefined, 1]], 3], 'no fix round after no verdict')
  assert.match(table(cut.results), /\| claude-opus-5-6 \| 1\/1 \| 1 \|/)
  const late = await go(['refusal', 'end_turn'])
  assert.deepEqual(late.results.map((r) => [r.pass, r.void, r.voids]), [[true, undefined, 1], [true, undefined, undefined]])
  const limit = await go([Object.assign(new Error('rate limited'), { status: 429 })])
  assert.deepEqual([limit.results.length, limit.results[0].void, limit.stopped, limit.n], [1, 'limit', true, 2])
})
