// The TTVG v1 tools (proof/ttvg/PROTOCOL.ko.md): the seeded order, the budget gate, what the judge
// and the fix round are given, the verdict reader, the table and the sample. Nothing here starts
// an agent, a browser or Godot (the capped-run test starts a stand-in for the agent: a node script).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BUILD_PROMPT, FIX_PROMPT, buildFacts, cells, claudeCode, feedback, gate, judgeCalls, judgeKit, judgePrompt, keptLine, ledgerEntry, MONTH_CAP, PROTOCOL, SERIES_CAP, median, parseVerdict, plan, ratios, readAnswers, roundPrompts, runClaude, runPrice, sample, specParts, tableText, type SeriesRecord } from '../scripts/ttvg.ts'
import { godotAutoload, steps, timeline } from '../scripts/ttvg/playbox.ts'

const SPEC = `# A spec\n\nintro\n\n---\n\n# Game\n\nDo things.\n\n---\n\n## Screen pass checks\n\n| # | Do | See |\n|---|---|---|\n| 1 | Start. | A title. |\n| 2 | Press Enter. | It runs. |\n| 3 | Press P. | Paused. |\n`

test('the order is the same for a seed, holds every series once and pairs the engines', () => {
  const a = plan('40c5bab3'), b = plan('40c5bab3'), c = plan('other')
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
  assert.equal(a.length, 18)
  assert.equal(new Set(a.map((s) => `${s.spec}-${s.engine}-${s.rep}`)).size, 18)
  for (let i = 0; i < a.length; i += 2) {
    assert.equal(a[i].spec, a[i + 1].spec); assert.equal(a[i].rep, a[i + 1].rep); assert.notEqual(a[i].engine, a[i + 1].engine)
  }
})

test('the gate refuses a run that would pass the month or the series cap', () => {
  assert.equal(gate(3, 17, 0).ok, true)
  assert.match(gate(3, MONTH_CAP - 2, 0).why, /^month/)
  assert.match(gate(3, 10, SERIES_CAP - 2).why, /^series/)
})

test('the spec splits into the agent text and the checks; the judge prompt holds both and the play command', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-')), file = join(dir, 'S9.md')
  writeFileSync(file, SPEC)
  const p = specParts(file)
  assert.equal(p.count, 3)
  assert.match(p.spec, /^# Game/)
  assert.doesNotMatch(p.spec, /Screen pass checks/)
  const prompt = judgePrompt(file, 'node play.mjs', '/w')
  assert.match(prompt, /node play\.mjs --plan PLAN\.json/)
  assert.match(prompt, /Do things\./)
  assert.match(prompt, /\| 3 \| Press P\. \| Paused\. \|/)
  assert.doesNotMatch(prompt, /\{SPEC\}|\{CHECKS\}|\{PLAYBOX\}|\{WORK\}/)
})

test('every round sends the judge the judge prompt and the builder the build or fix prompt (series, v1.3)', () => {
  // 2026-12-17: from #186 the series judge was sent the build prompt (a loop variable shadowed it) and stopped in 16 s with no answers.
  const file = join(mkdtempSync(join(tmpdir(), 'ttvg-')), 'S9.md')
  writeFileSync(file, SPEC)
  const judge = judgePrompt(file, 'node play.mjs', '/work', { trial: 'node trial.mjs', answers: true })
  for (const round of [0, 1, 2]) {
    const p = roundPrompts('kiln', round, judge)
    assert.equal(p.judge, judge)
    assert.match(p.judge, /^You are an independent tester/)
    assert.equal(p.build, round === 0 ? BUILD_PROMPT.kiln : FIX_PROMPT)
  }
})

test('a verdict is the last JSON with checks; a missing or odd answer is unsure', () => {
  const v = parseVerdict('thinking {"x":1}\nfinal: {"checks": {"1": {"v": "pass", "why": "a"}, "2": {"v": "maybe", "why": "b"}}, "plays": 4}', 3)
  assert.deepEqual(Object.fromEntries(Object.entries(v.checks).map(([k, c]) => [k, c.v])), { 1: 'pass', 2: 'unsure', 3: 'unsure' })
  assert.equal(v.plays, 4)
  assert.equal(parseVerdict('no json at all', 2).checks['1'].v, 'unsure')
})

test('v1.4 is the default judge, in ttvg.ts and in the ttvg workflow; v1.3 is answers written as it goes for both engines, kiln trial for Kiln only; v1.2 is the play box alone', () => {
  assert.equal(PROTOCOL, 'v1.4')
  const input = /\n {6}protocol:\n[\s\S]*?default: '([^']+)'/.exec(readFileSync(new URL('../.github/workflows/ttvg.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
  assert.equal(input?.[1], PROTOCOL)
  assert.deepEqual(judgeKit('v1.3', 'kiln'), { trial: true, answers: true, batch: false })
  assert.deepEqual(judgeKit('v1.3', 'godot'), { trial: false, answers: true, batch: false })
  assert.deepEqual(judgeKit('v1.2', 'kiln'), { trial: false, answers: false, batch: false })
  assert.deepEqual(judgeKit('v1.2', 'kiln', true), { trial: true, answers: false, batch: false })
  assert.deepEqual(judgeKit('v1.2', 'godot', true), { trial: false, answers: false, batch: false })
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-')), file = join(dir, 'S9.md')
  writeFileSync(file, SPEC)
  const kiln = judgePrompt(file, 'node play.mjs', '/w', { trial: 'node trial.mjs', answers: true }), godot = judgePrompt(file, 'node play.mjs', '/w', { answers: true }), old = judgePrompt(file, 'node play.mjs', '/w')
  assert.match(kiln, /node trial\.mjs --plan PLAN\.json --out DIR[\s\S]*## The spec the game was built from/)
  assert.match(kiln, /\/w\/answers\/N\.json[\s\S]*## Your answer/)
  assert.doesNotMatch(godot, /trial/)
  assert.match(godot, /\/w\/answers\/N\.json/)
  assert.doesNotMatch(old, /answers\/N\.json|trial/)
  for (const p of [kiln, godot]) assert.doesNotMatch(p, /\{SPEC\}|\{CHECKS\}|\{PLAYBOX\}|\{WORK\}|\{TRIAL\}/)
})

test('a check the final JSON lacks comes from the answer files; the final JSON wins where both answer', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-answers-'))
  writeFileSync(join(dir, '1.json'), '{"v": "fail", "why": "early look"}')
  writeFileSync(join(dir, '2.json'), '{"v": "pass", "why": "play 3, shot-002000.png"}')
  writeFileSync(join(dir, '03.json'), '{"v": "pass", "wh')
  writeFileSync(join(dir, 'notes.json'), '{"v": "pass"}')
  const answers = readAnswers(dir)
  assert.deepEqual(Object.keys(answers).sort(), ['1', '2'])
  const v = parseVerdict('{"checks": {"1": {"v": "pass", "why": "final"}}, "plays": 2}', 3, answers)
  assert.deepEqual(v.checks, { 1: { v: 'pass', why: 'final' }, 2: { v: 'pass', why: 'play 3, shot-002000.png' }, 3: { v: 'unsure', why: 'no answer for this check' } })
  assert.deepEqual(v.fromFiles, ['2'])
  assert.equal(parseVerdict('cut off, no reply', 3, answers).checks['1'].v, 'fail')
  assert.equal(parseVerdict('{"checks": {}}', 2).fromFiles, undefined)
})

test('a judge stopped at its time cap keeps the answers it wrote, and its price is read from usage (v1.3)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-cap-')), work = join(dir, 'judge'), answersDir = join(work, 'answers')
  mkdirSync(answersDir, { recursive: true })
  // A stand-in for claude -p: the stream-json lines of a judge that has decided checks 1 and 3,
  // written answers/1.json and answers/3.json, and is still playing when the cap stops it.
  const usage = { input_tokens: 1000, cache_creation_input_tokens: 10000, cache_read_input_tokens: 50000, output_tokens: 2000 }
  const lines = [
    { type: 'system', subtype: 'init', model: 'claude-opus-5-5', timestamp: '2026-12-16T10:00:00.000Z' },
    { type: 'assistant', timestamp: '2026-12-16T10:00:01.000Z', message: { id: 'm1', usage, content: [{ type: 'tool_use', id: 't1', name: 'Write', input: { file_path: join(answersDir, '1.json') } }] } },
    { type: 'user', timestamp: '2026-12-16T10:00:02.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
    { type: 'assistant', timestamp: '2026-12-16T10:00:03.000Z', message: { id: 'm2', usage, content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'node trial.mjs --plan p.json --out o' } }] } },
  ]
  const fake = join(dir, 'fake-claude.mjs')
  writeFileSync(fake, `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(join(answersDir, '1.json'))}, '{"v": "pass", "why": "play 1, shot-000000.png: the title"}')
writeFileSync(${JSON.stringify(join(answersDir, '3.json'))}, '{"v": "fail", "why": "play 2: nothing paused"}')
process.stdout.write(${JSON.stringify(lines.map((l) => JSON.stringify(l)).join('\n') + '\n')}, () => setInterval(() => {}, 1000))
`)
  const log = join(dir, 'judge.jsonl')
  const j = await runClaude(process.execPath, [fake], work, log, 2, process.env)
  assert.equal(j.cut, true)
  assert.equal(j.reply, '')
  assert.equal(j.priced, 'usage')
  // 2 requests: (1,000 x $4 + 10,000 x $8 (1-hour write) + 50,000 x $0.2 + 2,000 x $20) / 1e6 each
  assert.equal(j.usd, 0.268)
  assert.equal(j.turns, 2)
  const v = parseVerdict(j.reply, 3, readAnswers(answersDir))
  assert.deepEqual(Object.fromEntries(Object.entries(v.checks).map(([k, c]) => [k, c.v])), { 1: 'pass', 2: 'unsure', 3: 'fail' })
  assert.deepEqual(v.fromFiles, ['1', '3'])
  const calls = judgeCalls(readFileSync(log, 'utf8'))
  assert.equal(calls.calls['write answer'], 1)
  assert.equal(calls.calls.trial, 1)
  const line = JSON.parse(ledgerEntry({ spec: 'S1', setup: 'judge-kiln-trial', engine: 'kiln', model: 'claude-opus-5-5', effort: 'medium', usd: j.usd, turns: j.turns, seconds: j.seconds, failures: 0, note: 'judge', source: 'ttvg-v1.3', cut: j.cut, priced: j.priced }, '2026-12-16'))
  assert.equal(line.usd, 0.268)
  assert.match(line.note, /stopped at the time cap; price from per-request usage at list price/)
  // A run that finished prices from its result line as before.
  const done = `${JSON.stringify(lines[0])}\n${JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 1.37, num_turns: 67, usage: {} })}\n`
  assert.deepEqual([runPrice(done).usd, runPrice(done).turns, runPrice(done).priced], [1.37, 67, 'result'])
})

test('a cut-off log prices output from each response\'s final message_delta, not the assistant line\'s start count (v1.3)', () => {
  // As claude -p --include-partial-messages wrote it on 2026-12-16 (a Haiku probe, $0.00068129 in its result line).
  const usage = { input_tokens: 2, cache_creation_input_tokens: 3103, cache_read_input_tokens: 649, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 3103 } }
  const raw = [
    { type: 'system', subtype: 'init', model: 'claude-haiku-5-5' },
    { type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_1', usage: { ...usage, output_tokens: 6 } } } },
    { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Kilns fire clay.' } } },
    { type: 'assistant', message: { id: 'msg_1', usage: { ...usage, output_tokens: 6 }, content: [{ type: 'text', text: 'Kilns fire clay.' }] } },
    { type: 'stream_event', event: { type: 'message_delta', usage: { ...usage, output_tokens: 108 } } },
    { type: 'stream_event', event: { type: 'message_stop' } },
  ].map((l) => JSON.stringify(l))
  const kept = raw.filter(keptLine)
  assert.deepEqual(kept.map((l) => JSON.parse(l).event?.type ?? JSON.parse(l).type), ['system', 'message_start', 'assistant', 'message_delta'])
  const p = runPrice(kept.join('\n'))
  assert.deepEqual([p.priced, p.turns, p.usd], ['usage', 1, 0.000681])
  // Without the stream lines only the start count is there: the output is undercounted.
  assert.equal(runPrice(raw.filter((l) => !l.includes('stream_event')).join('\n')).usd, 0.00063)
})

test('the fix round is told only the checks that did not pass, with their Do/See and the reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-')), file = join(dir, 'S9.md')
  writeFileSync(file, SPEC)
  const text = feedback(specParts(file).checks, { checks: { 1: { v: 'pass', why: 'ok' }, 2: { v: 'fail', why: 'nothing moved' }, 3: { v: 'unsure', why: 'no pause seen' } } })
  assert.doesNotMatch(text, /Check 1/)
  assert.match(text, /Check 2: Press Enter\. -> It runs\.\n {2}Tester \(fail\): nothing moved/)
  assert.match(text, /Check 3/)
})

function rec(spec: string, engine: string, rep: number, ttvg: number | null, usd = 1): SeriesRecord {
  const v = { checks: { 1: { v: 'pass' as const, why: '' }, 2: { v: (ttvg === null ? 'fail' : 'pass') as 'pass' | 'fail', why: '' } } }
  return { spec, engine, rep, kiln: 'k', godot: '', protocol: 'v1', interventions: [], passed: ttvg !== null, ttvg, rounds: [{ round: 0, build: { seconds: 10, usd, turns: 1, failures: 0, modelSeconds: 9, toolSeconds: 1, secondsBy: {}, log: '' }, judge: { seconds: 5, usd: 0.5, log: '', verdict: v, errors: 0 } }] }
}

test('the table counts a failed series as infinite time and gives the ratio with its range', () => {
  const all = [rec('S1', 'kiln', 1, 100), rec('S1', 'kiln', 2, 200), rec('S1', 'kiln', 3, null), rec('S1', 'godot', 1, 300), rec('S1', 'godot', 2, 400), rec('S1', 'godot', 3, 500)]
  const cs = cells(all)
  assert.equal(median(cs[0].ttvg), 200)
  assert.equal(cs[0].passed, 2)
  assert.equal(cs[0].completeness[2], 0.5)
  const r = ratios(cs)
  assert.equal(r[0].ratio, 2)
  assert.equal(r[0].low, null) // the slowest Kiln series never passed
  assert.match(tableText(all), /\| S1 \| kiln \| v1 \| sonnet-5-5 \/ opus-5-5 \| 3 \| 2\/3 \| 3:20 \[1:40–∞\]/)
  assert.equal(ratios(cells(all.slice(0, 5))).length, 0, 'fewer than three series: no ratio')
})

test('series judged by two protocols share no cell, no median and no ratio', () => {
  const by = (protocol: string, r: SeriesRecord): SeriesRecord => ({ ...r, protocol })
  const kiln = [1, 2, 3].map((n) => by('v1.4', rec('S1', 'kiln', n, 100))), old = [1, 2, 3].map((n) => by('v1.3', rec('S1', 'kiln', n, 300)))
  const godot = [1, 2, 3].map((n) => by('v1.3', rec('S1', 'godot', n, 600)))
  assert.deepEqual(cells([...kiln, ...old]).map((c) => [c.protocol, c.n, median(c.ttvg)]), [['v1.3', 3, 300], ['v1.4', 3, 100]])
  assert.equal(ratios(cells([...kiln, ...godot])).length, 0, 'Kiln v1.4 against Godot v1.3 is no ratio')
  assert.deepEqual(ratios(cells([...kiln, ...old, ...godot])).map((r) => [r.protocol, r.ratio]), [['v1.3', 2]])
  assert.match(tableText([...kiln, ...old]), /\| S1 \| kiln \| v1\.3 \| \S+ \/ \S+ \| 3 [\s\S]*\| S1 \| kiln \| v1\.4 \| \S+ \/ \S+ \| 3 /)
})

test('series by other models share no cell and no ratio; a record that names none is Sonnet 5.5 judged by Opus 5.5', () => {
  const by = (build: string, judge: string, r: SeriesRecord): SeriesRecord => ({ ...r, build: { model: build, effort: 'medium' }, judge: { model: judge, effort: 'medium' } })
  const old = [1, 2].map((n) => rec('S1', 'kiln', n, 100)), named = by('claude-sonnet-5-5', 'claude-opus-5-5', rec('S1', 'kiln', 3, 100)), next = [1, 2, 3].map((n) => by('claude-sonnet-5-6', 'claude-opus-5-6', rec('S1', 'godot', n, 300)))
  const cs = cells([...old, named, ...next])
  assert.deepEqual(cs.map((c) => [c.engine, c.models, c.n]), [['kiln', 'sonnet-5-5 / opus-5-5', 3], ['godot', 'sonnet-5-6 / opus-5-6', 3]])
  assert.equal(ratios(cs).length, 0)
})

const TTVG = fileURLToPath(new URL('../scripts/ttvg.ts', import.meta.url))
// The output of `judge --dry` holds a sealed spec, so these tests look at its first line only and print none of it.
const ttvg = (args: string[], env: Record<string, string> = {}): { status: number | null, first: string } => {
  const r = spawnSync(process.execPath, [TTVG, ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  return { status: r.status, first: r.stdout.split('\n')[0] }
}

test('judge and series take v1.4 when no protocol is said, v1.3 when it is, and refuse a name they do not know', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'ttvg-protocol-')), 'out')
  const judge = ['judge', '--spec', 'S4', '--engine', 'kiln', '--game', '.', '--out', out, '--name', 'x', '--dry'], series = ['series', '--spec', 'S4', '--engine', 'kiln', '--rep', '1', '--out', out, '--dry']
  assert.match(ttvg(judge).first, /protocol v1\.4, kiln trial/)
  assert.match(ttvg([...judge, '--protocol', 'v1.3']).first, /protocol v1\.3, kiln trial/)
  const dry = (args: string[]): string | undefined => /# judge \(protocol (\S+?),/.exec(spawnSync(process.execPath, [TTVG, ...args], { encoding: 'utf8' }).stdout)?.[1]
  assert.equal(dry(series), 'v1.4')
  assert.equal(dry([...series, '--protocol', 'v1.3']), 'v1.3')
  // The defaults stay 5.5; 5.6 only when named; a model with no price is refused before anything runs.
  const models = (args: string[]): string[] => [...spawnSync(process.execPath, [TTVG, ...args], { encoding: 'utf8' }).stdout.matchAll(/^timeout .*? --model (\S+)/gm)].map((m) => m[1])
  assert.deepEqual(models(series), ['claude-sonnet-5-5', 'claude-opus-5-5'])
  assert.deepEqual(models([...series, '--build-model', 'claude-sonnet-5-6', '--judge-model', 'claude-opus-5-6']), ['claude-sonnet-5-6', 'claude-opus-5-6'])
  assert.deepEqual([ttvg([...series, '--judge-model', 'claude-opus-9']).status, ttvg([...judge, '--model', 'claude-opus-9']).status], [2, 2])
  for (const args of [judge, series]) for (const p of ['v1.5', '1.4', '']) assert.deepEqual(ttvg([...args, '--protocol', p]), { status: 2, first: `unknown protocol '${p}': one of v1.2, v1.3, v1.4` })
  assert.equal(existsSync(out), false)
})

test('every judge record names its protocol: run.json, series.json and the ledger lines', { skip: process.platform === 'win32' && 'the stand-in for claude is a #! script' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-record-')), ledger = join(dir, 'ledger.jsonl'), game = join(dir, 'game'), fake = join(dir, 'claude')
  mkdirSync(game)
  // It stands in for both the builder and the judge, says every check passes, and costs nothing.
  const reply = JSON.stringify({ checks: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, { v: 'pass', why: 'stand-in' }])) })
  writeFileSync(fake, `#!${process.execPath}\nconsole.log('{"type":"system","subtype":"init","claude_code_version":"2.1.354"}')\nconsole.log(${JSON.stringify(JSON.stringify({ type: 'result', subtype: 'success', result: reply, total_cost_usd: 0, num_turns: 1, usage: {} }))})\n`)
  chmodSync(fake, 0o755)
  const json = (f: string): Record<string, unknown> => JSON.parse(readFileSync(f, 'utf8'))
  const env = { KILN_LEDGER: ledger }
  for (const [said, want] of [[[], 'v1.4'], [['--protocol', 'v1.3'], 'v1.3']] as const) {
    const out = join(dir, want)
    writeFileSync(ledger, '')
    assert.equal(ttvg(['judge', '--spec', 'S4', '--engine', 'kiln', '--game', game, '--out', join(out, 'judge'), '--name', 'x', '--cap', '5', '--claude', fake, ...said], env).status, 0)
    assert.equal(ttvg(['series', '--spec', 'S4', '--engine', 'kiln', '--rep', '1', '--out', join(out, 'series'), '--claude', fake, ...said], env).status, 0)
    assert.equal(json(join(out, 'judge', 'x', 'run.json')).protocol, want)
    assert.deepEqual([typeof json(join(out, 'judge', 'x', 'run.json')).seconds, json(join(out, 'judge', 'x', 'run.json')).secondsBy], ['number', {}], 'the whole time is not written over by the time by call')
    assert.equal(json(join(out, 'series', 'S4-kiln-1', 'series.json')).protocol, want)
    for (const f of [join(out, 'judge', 'x', 'run.json'), join(out, 'series', 'S4-kiln-1', 'series.json')]) assert.equal(json(f).claudeCode, '2.1.354')
    assert.deepEqual([json(join(out, 'series', 'S4-kiln-1', 'series.json')).build, json(join(out, 'series', 'S4-kiln-1', 'series.json')).judge], [{ model: 'claude-sonnet-5-5', effort: 'medium' }, { model: 'claude-opus-5-5', effort: 'medium' }])
    const lines = readFileSync(ledger, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    assert.deepEqual(lines.map((l) => [l.setup, l.source]), [['judge-kiln-trial', `ttvg-${want}`], ['kiln', `ttvg-${want}`], ['judge-kiln-trial', `ttvg-${want}`]])
  }
})

test('the paid workflows install a Claude Code that knows the 5.6 models (2.1.354 or later), and the records say which one ran', () => {
  for (const y of ['ttvg', 'judgeab']) assert.ok(Number(/claude-code@2\.1\.(\d+) /.exec(readFileSync(new URL(`../.github/workflows/${y}.yml`, import.meta.url), 'utf8'))?.[1]) >= 354, y)
  assert.equal(claudeCode('{"type":"system","subtype":"init","claude_code_version":"2.1.354"}\n'), '2.1.354')
  assert.equal(claudeCode('{"type":"result"}'), undefined)
})

test('the sample is fixed by the seed: two per engine, no spec twice within an engine', () => {
  const all = plan('s')
  const a = sample(all, 'x'), b = sample(all, 'x')
  assert.deepEqual(a, b)
  assert.equal(a.length, 4)
  for (const e of ['kiln', 'godot']) { const mine = a.filter((s) => s.engine === e); assert.equal(mine.length, 2); assert.notEqual(mine[0].spec, mine[1].spec) }
})

test('the play box checks a plan and turns it into one timeline; the Godot autoload holds it in frames', () => {
  const plan = { end: 3000, shots: [0, 1000], events: [{ t: 500, press: 'Enter', ms: 100 }, { t: 1000, click: [10, 20] as [number, number] }] }
  assert.deepEqual(steps(plan).map((s) => `${s.t} ${s.kind}`), ['500 down', '600 up', '1000 click'])
  assert.deepEqual(timeline(plan).map((s) => (s.shot ? `${s.t} shot` : `${s.t} ${s.kind}`)), ['0 shot', '500 down', '600 up', '1000 click', '1000 shot'])
  assert.throws(() => steps({ ...plan, events: [{ t: 1, press: 'F13' }] }), /key F13/)
  assert.throws(() => steps({ ...plan, events: [{ t: 1, click: [2000, 1] }] }), /inside 960x540/)
  assert.throws(() => steps({ ...plan, shots: [] }), /plan\.shots/)
  const gd = godotAutoload(plan, '/out')
  assert.match(gd, /\[30, "down", "Enter"\]/)
  assert.match(gd, /\[60, "click", Vector2\(10, 20\)\]/)
  assert.match(gd, /\[60, "shot", "\/out\/shot-001000\.png"\]/)
  assert.match(gd, /var end_frame := 180/)
})

test('the play box drags: mousedown, moves with the button held, mouseup (v1.1)', () => {
  const plan = { end: 2000, shots: [1500], events: [{ t: 100, mousedown: [10, 10] as [number, number] }, { t: 200, move: [50, 10] as [number, number] }, { t: 300, mouseup: [50, 10] as [number, number] }] }
  assert.deepEqual(steps(plan).map((s) => `${s.t} ${s.kind}`), ['100 mousedown', '200 move', '300 mouseup'])
  const gd = godotAutoload(plan, '/out')
  assert.match(gd, /\[6, "mousedown", Vector2\(10, 10\)\]/)
  assert.match(gd, /\[18, "mouseup", Vector2\(50, 10\)\]/)
  assert.match(gd, /m\.button_mask = MOUSE_BUTTON_MASK_LEFT/)
  assert.throws(() => steps({ ...plan, events: [{ t: 1, mousedown: [2000, 1] }] }), /inside 960x540/)
})

test('the play box sends arrows by the names Godot knows, and minus, equal and plus (v1.2)', () => {
  const plan = { end: 2000, shots: [1500], events: [{ t: 100, press: 'ArrowUp' }, { t: 300, press: 'Minus' }, { t: 500, press: 'Plus' }, { t: 700, press: 'Equal' }] }
  const gd = godotAutoload(plan, '/out')
  assert.match(gd, /\[6, "down", "Up"\]/)
  assert.doesNotMatch(gd, /"ArrowUp"/)
  assert.match(gd, /"down", "Minus"/)
  assert.match(gd, /e\.shift_pressed = name == "Plus"/)
  assert.throws(() => steps({ ...plan, events: [{ t: 1, press: 'Pluss' }] }), /one of/)
})

test('facts: a starter template counts by the files that were made, not by the from= that was asked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ttvg-facts-'))
  mkdirSync(join(dir, 'S4-kiln-1')); mkdirSync(join(dir, 'S2-kiln-1')); mkdirSync(join(dir, 'S1-kiln-1'))
  const use = (input: object, id = 't1'): string => JSON.stringify({ type: 'assistant', message: { model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id, name: 'mcp__kiln__kiln', input }], usage: { input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } })
  const said = (text: string, id: string): string => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } })
  const made = [...readdirSync(new URL('../templates/editor', import.meta.url)), 'AGENTS.md'].join(' ')
  writeFileSync(join(dir, 'S4-kiln-1', 'build-0.jsonl'), `${use({ cmd: 'guide' })}\n${use({ cmd: 'new', file: 'game', from: 'editor' }, 't2')}\n${said(`ok created game from editor: ${made}\n`, 't2')}\n`)
  // As the tool answered on 2026-12-21: from= dropped, the bare scene made. Then a call that failed.
  writeFileSync(join(dir, 'S2-kiln-1', 'build-0.jsonl'), `${use({ cmd: 'new', file: 'game', from: 'race' })}\n${said('ok created game: game.kiln kiln.json CHECKS.md AGENTS.md CLAUDE.md .mcp.json\n', 't1')}\n${use({ cmd: 'new', file: 'game', from: 'race' }, 't2')}\n${said("E K004 'game' exists and is not empty", 't2')}\n`)
  writeFileSync(join(dir, 'S1-kiln-1', 'build-0.jsonl'), `${use({ cmd: 'guide' })}\n`)
  writeFileSync(join(dir, 'notes.txt'), 'a file, not a series')
  const f = buildFacts(dir)
  assert.deepEqual(f.map((x) => [x.series, x.round, x.template, x.asked, x.cmds]), [['S1-kiln-1', 0, [], [], 'guide'], ['S2-kiln-1', 0, ['(bare)'], ['race', 'race'], 'new new'], ['S4-kiln-1', 0, ['editor'], ['editor'], 'guide new']])
})
