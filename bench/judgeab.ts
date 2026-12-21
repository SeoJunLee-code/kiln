// Judge model A/B (docs/EXP-JUDGEAB-2026-12-21.ko.md, plan decision 10): the TTVG judge
// (`scripts/ttvg.ts judge`, the default protocol, the play box and kiln trial) with one model against
// another on the same fixed games as card ① (bench/judgebatch.ts GAMES), in turns, so neither
// meets the day's conditions all at once. Paid calls run only in Actions (.github/workflows/judgeab.yml)
// with the repository's key, never on a subscription.
//
//   node bench/judgeab.ts run --out DIR --cap USD --spec S4 [--models claude-opus-5-5:1:2,claude-sonnet-5-5:3:1.2] [--reps 3] [--usd 2]
//       An entry may name its protocol, MODEL@v1.3:REPS:USD (else ttvg.ts's default, v1.4 since 2026-12-21): the judge protocol A/B of
//       docs/EXP-JUDGEBATCH-2026-12-19.ko.md section 7, both arms on this checkout's engine.
//       judges named SPEC-MODEL-REP (MODEL = opus56, sonnet56, ...; plain opus, sonnet = the 5.5 models), models in turns (MODEL:REPS:USD sets one
//       model's count and per-judge cap); before each, stops when what was spent
//       under DIR plus the next judge's own cap (--usd, also its --max-budget-usd) would pass --cap.
//   node bench/judgeab.ts plays DIR
//       every play command of each judge's log, with its machine time and what its seeks said.
//   node bench/judgeab.ts table DIR... [--json FILE]
//       every judge under the folders (SPEC-ARM-REP; card ①'s SPEC-A-N read as arm "opus1219"):
//       per spec and arm the pass rate, price and time medians; agreement per check between arms
//       and, as the noise floor, between runs of one arm.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES, median, rowOf, spentUnder } from './judgebatch.ts'
import type { Row } from './judgebatch.ts'
import { isProtocol, PROTOCOL, PROTOCOLS, runUsd } from '../scripts/ttvg.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** A model's name in an arm: family and version (opus56, sonnet56), its date left out. The 5.5 models keep the bare names (opus, sonnet) the folders and rows of 2026-12-19 and 12-21 were written with. */
export const short = (model: string): string => {
  const m = /^claude-(opus|sonnet|haiku)-(\d+(?:-\d{1,2})?)(?:-\d{8})?$/.exec(model)
  if (!m) return model.replace(/[^a-z0-9]/gi, '')
  return m[1] + (m[2] === '5-5' ? '' : m[2].replace('-', ''))
}

/** --models entries: MODEL, MODEL:REPS or MODEL:REPS:USD (that model's own judge count and per-judge cap); MODEL@v1.3 judges by that protocol, ttvg.ts's default when not said. */
export function plan(models: string, reps: number, usd: number): { model: string, protocol: string, rep: number, usd: number }[] {
  const arms = models.split(',').filter(Boolean).map((m) => { const [who, r, u] = m.split(':'), [model, protocol = PROTOCOL] = who.split('@'); return { model, protocol, reps: r ? Number(r) : reps, usd: u ? Number(u) : usd } })
  const out: { model: string, protocol: string, rep: number, usd: number }[] = []
  for (let rep = 1; rep <= Math.max(...arms.map((a) => a.reps)); rep++) for (const a of arms) if (rep <= a.reps) out.push({ model: a.model, protocol: a.protocol, rep, usd: a.usd })
  return out
}

/** A judge's arm in its folder name: the model, and the protocol when it is not v1.3 (opus, opusv14). "opus" stays v1.3 whatever the default is: the folders and rows kept before 2026-12-21 are named so. */
export const armName = (model: string, protocol: string): string => short(model) + (protocol === 'v1.3' ? '' : protocol.replace('.', ''))

/** The play commands of a judge's log in order, each with the machine time its trials printed and its seek lines. */
export function plays(log: string): { command: string, ms: number, seeks: string[] }[] {
  const by = new Map<string, { command: string, ms: number, seeks: string[] }>()
  for (const line of log.split('\n')) {
    let content: unknown
    try { content = JSON.parse(line).message?.content } catch { continue }
    if (!Array.isArray(content)) continue
    for (const c of content as { type: string, id?: string, tool_use_id?: string, input?: { command?: string }, content?: unknown }[]) {
      if (c.type === 'tool_use' && /(trial|play)\.mjs/.test(c.input?.command ?? '')) by.set(c.id!, { command: c.input!.command!, ms: 0, seeks: [] })
      const p = c.type === 'tool_result' ? by.get(c.tool_use_id!) : undefined
      if (!p) continue
      const text = typeof c.content === 'string' ? c.content : ((c.content ?? []) as { text?: string }[]).map((x) => x.text ?? '').join('\n')
      p.ms = [...text.matchAll(/ machine_ms=(\d+)/g)].reduce((s, m) => s + Number(m[1]), 0)
      p.seeks = text.split('\n').filter((l) => /^seek /.test(l)).map((l) => l.slice(0, 220))
    }
  }
  return [...by.values()]
}

interface Kept { usd?: number, void?: string, voids?: { void: string, usd: number }[] }
const runOf = (out: string, name: string): Kept | undefined => { const f = join(out, name, 'run.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined }

/** An arm's answers under OUT that were no verdict through its own doing: not the provider's limit, not a failed call. */
export function ownVoids(out: string, arm: string): number {
  if (!existsSync(out)) return 0
  return readdirSync(out).filter((n) => armOf(n) === arm).flatMap((n) => { const r = runOf(out, n); return [r?.void, ...(r?.voids ?? []).map((v) => v.void)] }).filter((v) => v && !/^(limit|error)$/.test(v)).length
}

function run(o: Record<string, string>): number {
  const out = resolve(o.out), cap = Number(o.cap), spec = o.spec
  const todo = plan(o.models ?? 'claude-sonnet-5-5,claude-opus-5-5', Number(o.reps ?? 3), Number(o.usd ?? 2))
  if (!GAMES[spec] || todo.some((t) => !(t.usd > 0) || !t.model)) { console.log(`--spec ${Object.keys(GAMES).join('|')} and each judge's usd > 0`); return 2 }
  const odd = todo.find((t) => !isProtocol(t.protocol))
  if (odd) { console.log(`unknown protocol '${odd.protocol}': one of ${PROTOCOLS.join(', ')}`); return 2 }
  // A folder that is there is not judged again, so two models under one name would lose the second one's judges without a word.
  const named = new Map<string, string>()
  for (const { model, protocol } of todo) {
    const arm = armName(model, protocol), who = `${model}@${protocol}`
    if ((named.get(arm) ?? who) !== who) { console.log(`two arms share the name '${arm}': ${named.get(arm)} and ${who}`); return 2 }
    named.set(arm, who)
  }
  let left = 0
  for (const { model, protocol, rep, usd } of todo) {
    const name = `${spec}-${armName(model, protocol)}-${rep}`
    const arm = armName(model, protocol), kept = runOf(out, name)
    if (kept && !/^(limit|error)$/.test(kept.void ?? '')) continue
    // Two answers of an arm's own that are no verdict (cut, refused, no JSON) and the arm is out; the others go on.
    if (ownVoids(out, arm) >= 2) { console.log(`skip ${name}: arm ${arm} is out, ${ownVoids(out, arm)} answers without a verdict`); left = 1; continue }
    if (existsSync(join(out, name))) renameSync(join(out, name), join(out, `unfinished-${name}-${Date.now()}`))
    const spent = spentUnder(out)
    if (spent + usd > cap) { console.log(`stop before ${name}: $${spent.toFixed(2)} spent + $${usd} next > cap $${cap}`); return 0 }
    console.log(`# ${name}, spent so far $${spent.toFixed(2)}`)
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'ttvg.ts'), 'judge', '--spec', spec, '--engine', 'kiln', '--game', join(ROOT, GAMES[spec]),
      '--out', out, '--name', name, '--cap', String(cap), '--protocol', protocol, '--model', model, '--usd', String(usd)], { stdio: 'inherit' })
    if (r.status !== 0 && r.status !== 3) { console.log(`stop: ${name} ended with ${r.status}`); return 1 }
    if (/^(limit|error)$/.test(runOf(out, name)?.void ?? '')) { console.log(`stop: no verdict for ${name}: the provider's limit or a failed call, twice`); return 1 }
  }
  console.log(`done: $${spentUnder(out).toFixed(2)} spent under ${out}`)
  return left
}

/** The arm of a judge folder: SPEC-ARM-REP; card ①'s A arm (Opus, v1.3, 2026-12-19) is "opus1219", its B arm (v1.4) is left out. */
export function armOf(name: string): string | undefined {
  const m = /^(S\d)-([A-Za-z0-9]+)-(\d+)$/.exec(name)
  if (!m) return undefined
  return m[2] === 'A' ? 'opus1219' : m[2] === 'B' ? undefined : m[2]
}

/** Share of (run, run) pairs × checks that gave the same answer: between two arms, or within one (pairs of different runs). */
export function agreement(a: Row[], b: Row[], ids: string[], same = false): { agree: number, pairs: number } {
  let agree = 0, pairs = 0
  a.forEach((x, i) => b.forEach((y, j) => {
    if (same && j <= i) return
    for (const id of ids) { pairs++; if ((x.verdict[id] ?? '-') === (y.verdict[id] ?? '-')) agree++ }
  }))
  return { agree, pairs }
}

/** The most common answer of a check across runs (ties: the first answer met in pass, fail, unsure order). */
export function mode(rows: Row[], id: string): string {
  const n: Record<string, number> = {}
  for (const r of rows) { const v = r.verdict[id] ?? '-'; n[v] = (n[v] ?? 0) + 1 }
  return ['pass', 'fail', 'unsure', '-'].reduce((best, v) => (n[v] ?? 0) > (n[best] ?? 0) ? v : best, 'pass')
}

const pctOf = (x: { agree: number, pairs: number }): string => x.pairs ? `${(100 * x.agree / x.pairs).toFixed(1)}% (${x.agree}/${x.pairs})` : '-'

export function table(dirs: string[], json?: string): string {
  const all: (Row & { armName: string })[] = []
  for (const dir of dirs) for (const n of readdirSync(dir).sort()) {
    const arm = armOf(n), r = arm ? rowOf(dir, n) : undefined
    if (r && arm) all.push({ ...r, armName: arm })
  }
  const rows = all.filter((r) => r.valid), out: string[] = []
  for (const r of all) if (!r.valid) out.push(`left out: ${r.armName} ${r.name} (${r.why})`)
  for (const r of rows) for (const v of r.voids) out.push(`asked twice: ${r.armName} ${r.name} (first ${v.void}, $${v.usd.toFixed(2)})`)
  if (json) writeFileSync(json, JSON.stringify(rows, null, 1) + '\n')
  const arms = [...new Set(rows.map((r) => r.armName))].sort(), specs = [...new Set(rows.map((r) => r.spec))].sort()
  out.push('| spec | arm | protocol | n | all pass | pass/fail/unsure (sum) | price $ median [min-max] | time s median [min-max] | turns median |', '|---|---|---|---:|---|---|---|---|---:|')
  for (const spec of specs) for (const arm of arms) {
    const xs = rows.filter((r) => r.spec === spec && r.armName === arm)
    if (!xs.length) continue
    const u = xs.map((r) => r.usd), t = xs.map((r) => r.seconds), sum = (k: 'pass' | 'fail' | 'unsure'): number => xs.reduce((s, r) => s + r[k], 0)
    out.push(`| ${spec} | ${arm} | ${[...new Set(xs.map((r) => r.protocol))].join(', ')} | ${xs.length} | ${xs.filter((r) => r.pass === r.checks).length}/${xs.length} | ${sum('pass')}/${sum('fail')}/${sum('unsure')} | ${median(u).toFixed(2)} [${Math.min(...u).toFixed(2)}-${Math.max(...u).toFixed(2)}] | ${median(t)} [${Math.min(...t)}-${Math.max(...t)}] | ${median(xs.map((r) => r.turns))} |`)
  }
  out.push('', '| arm | n | price $ median | time s median |', '|---|---:|---:|---:|')
  for (const arm of arms) { const xs = rows.filter((r) => r.armName === arm); out.push(`| ${arm} | ${xs.length} | ${median(xs.map((r) => r.usd)).toFixed(2)} | ${median(xs.map((r) => r.seconds))} |`) }
  // Agreement: every pair of runs, check by check; within an arm it is the noise floor the arms are read against.
  out.push('', '| spec | pair | agreement per check (run pairs × checks) | checks where the majority answers differ |', '|---|---|---|---|')
  for (const spec of specs) {
    const of = (arm: string): Row[] => rows.filter((r) => r.spec === spec && r.armName === arm)
    const ids = [...new Set(rows.filter((r) => r.spec === spec).flatMap((r) => Object.keys(r.verdict)))].sort((x, y) => Number(x) - Number(y))
    const present = arms.filter((a) => of(a).length)
    for (const a of present) if (of(a).length > 1) out.push(`| ${spec} | ${a} × ${a} | ${pctOf(agreement(of(a), of(a), ids, true))} | |`)
    for (let i = 0; i < present.length; i++) for (let j = i + 1; j < present.length; j++) {
      const a = present[i], b = present[j], diff = ids.filter((id) => mode(of(a), id) !== mode(of(b), id))
      out.push(`| ${spec} | ${a} × ${b} | ${pctOf(agreement(of(a), of(b), ids))} | ${diff.map((id) => `${id} (${mode(of(a), id)}/${mode(of(b), id)})`).join(', ') || 'none'} |`)
    }
  }
  out.push('', '| spec | check | answers per arm (run order) |', '|---|---|---|')
  for (const spec of specs) {
    const ids = [...new Set(rows.filter((r) => r.spec === spec).flatMap((r) => Object.keys(r.verdict)))].sort((x, y) => Number(x) - Number(y))
    for (const id of ids) {
      const per = arms.map((a) => [a, rows.filter((r) => r.spec === spec && r.armName === a).map((r) => r.verdict[id] ?? '-').join(' ')] as const).filter(([, s]) => s)
      if (new Set(per.flatMap(([, s]) => s.split(' '))).size > 1) out.push(`| ${spec} | ${id} | ${per.map(([a, s]) => `${a}: ${s}`).join('; ')} |`)
    }
  }
  out.push('(checks where every run gave the same answer are left out)', '', `spent: $${all.filter((r) => r.armName !== 'opus1219').reduce((s, r) => s + runUsd(r), 0).toFixed(2)} over ${all.filter((r) => r.armName !== 'opus1219').length} new judges (API list price, each run's result line)`)
  return out.join('\n')
}

function main(argv: string[]): number {
  const [cmd, ...rest] = argv, o: Record<string, string> = {}, pos: string[] = []
  for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) o[rest[i].slice(2)] = rest[++i]; else pos.push(rest[i]) }
  if (cmd === 'run' && o.out && Number(o.cap) > 0 && o.spec) return run(o)
  if (cmd === 'plays' && pos.length) {
    for (const d of readdirSync(pos[0]).sort()) if (existsSync(join(pos[0], d, 'judge.jsonl'))) for (const p of plays(readFileSync(join(pos[0], d, 'judge.jsonl'), 'utf8'))) console.log(`JUDGEAB-PLAY ${d} ${p.ms}ms ${JSON.stringify(p.command)}${p.seeks.map((s) => `\nJUDGEAB-SEEK ${d} ${s}`).join('')}`)
    return 0
  }
  if (cmd === 'table' && pos.length) { console.log(table(pos, o.json)); return 0 }
  console.log('bench/judgeab.ts run --out DIR --cap USD --spec S1|S2|S4 [--models A,B] [--reps 3] [--usd 2] | table DIR... [--json FILE]')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
