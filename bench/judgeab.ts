// Judge model A/B (docs/EXP-JUDGEAB-2026-12-21.ko.md, plan decision 10): the TTVG judge
// (`scripts/ttvg.ts judge`, protocol v1.3, the play box and kiln trial) with one model against
// another on the same fixed games as card ① (bench/judgebatch.ts GAMES), in turns, so neither
// meets the day's conditions all at once. Paid calls run only in Actions (.github/workflows/judgeab.yml)
// with the repository's key, never on a subscription.
//
//   node bench/judgeab.ts run --out DIR --cap USD --spec S4 [--models claude-opus-5-5:1:2,claude-sonnet-5-5:3:1.2] [--reps 3] [--usd 2]
//       judges named SPEC-MODEL-REP (MODEL = sonnet, opus), models in turns (MODEL:REPS:USD sets one
//       model's count and per-judge cap); before each, stops when what was spent
//       under DIR plus the next judge's own cap (--usd, also its --max-budget-usd) would pass --cap.
//   node bench/judgeab.ts table DIR... [--json FILE]
//       every judge under the folders (SPEC-ARM-REP; card ①'s SPEC-A-N read as arm "opus1219"):
//       per spec and arm the pass rate, price and time medians; agreement per check between arms
//       and, as the noise floor, between runs of one arm.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES, median, rowOf, spentUnder } from './judgebatch.ts'
import type { Row } from './judgebatch.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const short = (model: string): string => /opus/.test(model) ? 'opus' : /sonnet/.test(model) ? 'sonnet' : /haiku/.test(model) ? 'haiku' : model.replace(/[^a-z0-9]/gi, '')

/** --models entries: MODEL, MODEL:REPS or MODEL:REPS:USD (that model's own judge count and per-judge cap). */
export function plan(models: string, reps: number, usd: number): { model: string, rep: number, usd: number }[] {
  const arms = models.split(',').filter(Boolean).map((m) => { const [model, r, u] = m.split(':'); return { model, reps: r ? Number(r) : reps, usd: u ? Number(u) : usd } })
  const out: { model: string, rep: number, usd: number }[] = []
  for (let rep = 1; rep <= Math.max(...arms.map((a) => a.reps)); rep++) for (const a of arms) if (rep <= a.reps) out.push({ model: a.model, rep, usd: a.usd })
  return out
}

function run(o: Record<string, string>): number {
  const out = resolve(o.out), cap = Number(o.cap), spec = o.spec
  const todo = plan(o.models ?? 'claude-sonnet-5-5,claude-opus-5-5', Number(o.reps ?? 3), Number(o.usd ?? 2))
  if (!GAMES[spec] || todo.some((t) => !(t.usd > 0) || !t.model)) { console.log(`--spec ${Object.keys(GAMES).join('|')} and each judge's usd > 0`); return 2 }
  for (const { model, rep, usd } of todo) {
    const name = `${spec}-${short(model)}-${rep}`
    if (existsSync(join(out, name, 'run.json'))) continue
    if (existsSync(join(out, name))) renameSync(join(out, name), join(out, `unfinished-${name}-${Date.now()}`))
    const spent = spentUnder(out)
    if (spent + usd > cap) { console.log(`stop before ${name}: $${spent.toFixed(2)} spent + $${usd} next > cap $${cap}`); return 0 }
    console.log(`# ${name}, spent so far $${spent.toFixed(2)}`)
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts', 'ttvg.ts'), 'judge', '--spec', spec, '--engine', 'kiln', '--game', join(ROOT, GAMES[spec]),
      '--out', out, '--name', name, '--cap', String(cap), '--protocol', 'v1.3', '--model', model, '--usd', String(usd)], { stdio: 'inherit' })
    if (r.status !== 0) { console.log(`stop: ${name} ended with ${r.status}`); return 1 }
  }
  console.log(`done: $${spentUnder(out).toFixed(2)} spent under ${out}`)
  return 0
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
  if (json) writeFileSync(json, JSON.stringify(rows, null, 1) + '\n')
  const arms = [...new Set(rows.map((r) => r.armName))].sort(), specs = [...new Set(rows.map((r) => r.spec))].sort()
  out.push('| spec | arm | n | all pass | pass/fail/unsure (sum) | price $ median [min-max] | time s median [min-max] | turns median |', '|---|---|---:|---|---|---|---|---:|')
  for (const spec of specs) for (const arm of arms) {
    const xs = rows.filter((r) => r.spec === spec && r.armName === arm)
    if (!xs.length) continue
    const u = xs.map((r) => r.usd), t = xs.map((r) => r.seconds), sum = (k: 'pass' | 'fail' | 'unsure'): number => xs.reduce((s, r) => s + r[k], 0)
    out.push(`| ${spec} | ${arm} | ${xs.length} | ${xs.filter((r) => r.pass === r.checks).length}/${xs.length} | ${sum('pass')}/${sum('fail')}/${sum('unsure')} | ${median(u).toFixed(2)} [${Math.min(...u).toFixed(2)}-${Math.max(...u).toFixed(2)}] | ${median(t)} [${Math.min(...t)}-${Math.max(...t)}] | ${median(xs.map((r) => r.turns))} |`)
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
  out.push('(checks where every run gave the same answer are left out)', '', `spent: $${all.filter((r) => r.armName !== 'opus1219').reduce((s, r) => s + r.usd, 0).toFixed(2)} over ${all.filter((r) => r.armName !== 'opus1219').length} new judges (API list price, each run's result line)`)
  return out.join('\n')
}

function main(argv: string[]): number {
  const [cmd, ...rest] = argv, o: Record<string, string> = {}, pos: string[] = []
  for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) o[rest[i].slice(2)] = rest[++i]; else pos.push(rest[i]) }
  if (cmd === 'run' && o.out && Number(o.cap) > 0 && o.spec) return run(o)
  if (cmd === 'table' && pos.length) { console.log(table(pos, o.json)); return 0 }
  console.log('bench/judgeab.ts run --out DIR --cap USD --spec S1|S2|S4 [--models A,B] [--reps 3] [--usd 2] | table DIR... [--json FILE]')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
