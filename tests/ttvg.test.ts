// The TTVG v1 tools (proof/ttvg/PROTOCOL.ko.md): the seeded order, the budget gate, what the judge
// and the fix round are given, the verdict reader, the table and the sample. Nothing here starts
// an agent, a browser or Godot.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cells, feedback, gate, judgePrompt, MONTH_CAP, SERIES_CAP, median, parseVerdict, plan, ratios, sample, specParts, tableText, type SeriesRecord } from '../scripts/ttvg.ts'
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

test('a verdict is the last JSON with checks; a missing or odd answer is unsure', () => {
  const v = parseVerdict('thinking {"x":1}\nfinal: {"checks": {"1": {"v": "pass", "why": "a"}, "2": {"v": "maybe", "why": "b"}}, "plays": 4}', 3)
  assert.deepEqual(Object.fromEntries(Object.entries(v.checks).map(([k, c]) => [k, c.v])), { 1: 'pass', 2: 'unsure', 3: 'unsure' })
  assert.equal(v.plays, 4)
  assert.equal(parseVerdict('no json at all', 2).checks['1'].v, 'unsure')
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
  assert.match(tableText(all), /\| S1 \| kiln \| 3 \| 2\/3 \| 3:20 \[1:40–∞\]/)
  assert.equal(ratios(cells(all.slice(0, 5))).length, 0, 'fewer than three series: no ratio')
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
