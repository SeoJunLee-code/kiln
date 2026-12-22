// Judge A/B of card ① (docs/EXP-JUDGEBATCH-2026-12-19.ko.md): the same fixed games judged by the
// v1.3 judge (A: main's engine, prompt and play box, run from a checkout of main) and by the
// v1.4 judge (B: this checkout), in turns A, B, A, B, ... so neither meets the day's conditions
// all at once. Money is checked before every judge: it stops when what was spent under OUT plus
// the next judge's cap ($2) would pass --cap.
//
//   node bench/judgebatch.ts run --main MAIN_CHECKOUT --out DIR --cap USD [--reps 3] [--specs S4,S1]
//   node bench/judgebatch.ts table DIR [--json FILE]     time, tokens, price and verdicts, medians
//
// Each judge is `scripts/ttvg.ts judge` (its run.json, verdict.json and judge.jsonl); the table
// reads tokens from the logs with scripts/agentcost.ts.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cost, requests } from '../scripts/agentcost.ts'
import { LEDGER } from '../scripts/ledger.ts'
import { runUsd } from '../scripts/ttvg.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** The fixed games: each was judged all pass before (v1.3 S4 14/14, 2026-12-16; S1 12/12 with trial, 2026-12-16; S2 meant as a negative control: v1.2 judged it 7 pass, 4 fail, 6 unsure on 2026-12-10, but today's v1.3 judge found no failing check in 3 runs, so it did not work as one). */
export const GAMES: Record<string, string> = {
  S4: 'proof/ttvg/v12/S4-kiln-1/run/game',
  S1: 'proof/ttvg/v12/S1-kiln-3/run/game',
  S2: 'proof/ttvg/v12/S2-kiln-1/run/game',
  S4x: 'proof/ttvg/s4x/game',
}
/** The spec a game is judged by: S4x is the S4 game with its drag put right (proof/ttvg/s4x/base) and defects put in (proof/ttvg/s4x/README.ko.md; which checks they break is not written in the repository). */
export const specOf = (game: string): string => game.replace(/x$/, '')
/** Both protocols are named, so the arms stay what they were whatever ttvg.ts's default is. */
export const ARMS = [{ arm: 'A', protocol: 'v1.3' }, { arm: 'B', protocol: 'v1.4' }] as const
const JUDGE_CAP = 2

export function spentUnder(out: string): number {
  if (!existsSync(out)) return 0
  return readdirSync(out).reduce((s, d) => { const f = join(out, d, 'run.json'); return s + (existsSync(f) ? runUsd(JSON.parse(readFileSync(f, 'utf8'))) : 0) }, 0)
}

function run(o: Record<string, string>): number {
  const out = resolve(o.out), cap = Number(o.cap), reps = Number(o.reps ?? 3), main = resolve(o.main)
  const specs = (o.specs ?? 'S4,S1').split(',')
  for (const spec of specs) for (let rep = 1; rep <= reps; rep++) for (const a of ARMS) {
    const name = `${spec}-${a.arm}-${rep}`
    if (existsSync(join(out, name, 'run.json'))) continue
    // A judge that never finished (the machine or a limit stopped it) is run again from nothing.
    if (existsSync(join(out, name))) renameSync(join(out, name), join(out, `unfinished-${name}-${Date.now()}`))
    const spent = spentUnder(out)
    if (spent + JUDGE_CAP > cap) { console.log(`stop before ${name}: $${spent.toFixed(2)} spent + $${JUDGE_CAP} next > cap $${cap}`); return 1 }
    // A runs main's own ttvg.ts (its prompt, play box and engine); B runs this checkout's.
    const script = a.arm === 'A' ? join(main, 'scripts', 'ttvg.ts') : join(ROOT, 'scripts', 'ttvg.ts')
    const kiln = a.arm === 'A' ? main : ROOT
    console.log(`# ${name} (${a.protocol}), spent so far $${spent.toFixed(2)}`)
    const ledger = join(a.arm === 'A' ? main : ROOT, 'bench', 'agent-runs.jsonl'), before = existsSync(ledger) ? readFileSync(ledger, 'utf8').length : 0
    const r = spawnSync(process.execPath, [script, 'judge', '--spec', specOf(spec), '--engine', 'kiln', '--game', join(ROOT, GAMES[spec]), '--out', out, '--name', name, '--cap', String(cap), '--protocol', a.protocol, '--kiln', kiln], { stdio: 'inherit' })
    // main's ttvg.ts writes its ledger line in main's checkout: copied here, so this ledger holds every judge.
    if (a.arm === 'A' && existsSync(ledger)) appendFileSync(LEDGER, readFileSync(ledger, 'utf8').slice(before))
    if (r.status !== 0) { console.log(`stop: ${name} ended with ${r.status}`); return 1 }
    const row = rowOf(out, name)
    if (row && !row.valid) { console.log(`stop: ${name} did not end with a reply of its own (${row.why}): see its judge.jsonl`); return 1 }
  }
  console.log(`done: $${spentUnder(out).toFixed(2)} spent under ${out}`)
  return 0
}

export interface Row { name: string, spec: string, arm: string, protocol: string, seconds: number, modelSeconds: number, toolSeconds: number, turns: number, tokens: number, tokensIn: number, tokensOut: number, usd: number, pass: number, fail: number, unsure: number, checks: number, calls: Record<string, number>, verdict: Record<string, string>, valid: boolean, why: string, voids: { void: string, usd: number }[] }

export function rowOf(dir: string, name: string): Row | undefined {
  const runFile = join(dir, name, 'run.json'), log = join(dir, name, 'judge.jsonl')
  if (!existsSync(runFile)) return undefined
  // A result unlocked from a job log has no judge.jsonl: run.json then says how the run went. An older run.json does not, and is no row.
  const r = JSON.parse(readFileSync(runFile, 'utf8')), short = !existsSync(log)
  if (short && typeof r.valid !== 'boolean') return undefined
  const text = short ? '' : readFileSync(log, 'utf8'), c = short ? { seconds: typeof r.seconds === 'number' ? r.seconds : NaN, modelSeconds: r.modelSeconds ?? 0, toolSeconds: 0 } : cost(text)
  const reqs = requests(text), tokensIn = reqs.reduce((s, q) => s + q.input + q.write5m + q.write1h + q.read, 0), tokensOut = reqs.reduce((s, q) => s + q.output, 0)
  const [spec, arm] = name.split('-')
  const v = r.verdict ?? {}
  const checks = existsSync(join(dir, name, 'verdict.json')) ? JSON.parse(readFileSync(join(dir, name, 'verdict.json'), 'utf8')).checks ?? {} : {}
  // A row counts when the judge ended by itself with its answer, or at its own time cap (a result of the protocol); not when the provider refused or failed.
  const result = text.split('\n').reverse().find((l) => l.includes('"type":"result"'))
  const failed = result ? /"is_error":true/.test(result) && !r.cut : !r.cut
  const said = (): string => { try { return String(JSON.parse(result!).result ?? '').slice(0, 80) } catch { return '?' } }
  // From 2026-12-22 run.json says itself whether there is a verdict (ttvg.ts verdictVoid). In older ones a reply without its JSON left every check "unsure", which nobody answered.
  const answers = Object.values(checks) as { why?: string }[], silent = answers.length > 0 && answers.every((c) => c.why === 'no answer for this check')
  const why = typeof r.valid === 'boolean' ? (r.valid ? '' : `no verdict: ${r.void}`) : failed ? (result ? `error result: ${said()}` : 'no result line') : silent ? 'no verdict: no check answered' : r.turns > 0 ? '' : 'no turns'
  return { name, spec, arm, protocol: r.protocol, seconds: Math.round(c.seconds), modelSeconds: Math.round(c.modelSeconds), toolSeconds: Math.round(c.toolSeconds), turns: r.turns, tokens: tokensIn + tokensOut, tokensIn, tokensOut, usd: r.usd, pass: v.pass ?? 0, fail: v.fail ?? 0, unsure: v.unsure ?? 0, checks: (v.pass ?? 0) + (v.fail ?? 0) + (v.unsure ?? 0), calls: r.calls ?? {}, verdict: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, (c as { v: string }).v])), valid: why === '', why, voids: r.voids ?? [] }
}

export const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN }

function table(dir: string, json?: string): number {
  const all = readdirSync(dir).sort().map((n) => rowOf(dir, n)).filter((r): r is Row => !!r), rows = all.filter((r) => r.valid)
  for (const r of all) if (!r.valid) console.log(`left out: ${r.name} (${r.why})`)
  if (json) writeFileSync(json, JSON.stringify(rows, null, 1) + '\n')
  const out: string[] = ['| judge | protocol | time s | model s | tools s | turns | tokens (in+out) | price $ | pass/fail/unsure |', '|---|---|---:|---:|---:|---:|---:|---:|---|']
  for (const r of rows) out.push(`| ${r.name} | ${r.protocol} | ${r.seconds} | ${r.modelSeconds} | ${r.toolSeconds} | ${r.turns} | ${r.tokens.toLocaleString('en')} | ${r.usd.toFixed(2)} | ${r.pass}/${r.fail}/${r.unsure} |`)
  out.push('', '| spec | arm | n | time s (median [min-max]) | tokens (median) | price $ (median) | turns (median) | all pass | change of median: time, tokens |', '|---|---|---:|---|---:|---:|---:|---|---|')
  for (const spec of [...new Set(rows.map((r) => r.spec))]) {
    const by = (arm: string): Row[] => rows.filter((r) => r.spec === spec && r.arm === arm)
    const a = by('A'), b = by('B')
    for (const [arm, xs] of [['A', a], ['B', b]] as const) {
      if (!xs.length) continue
      const t = xs.map((r) => r.seconds)
      const change = arm === 'B' && a.length ? `${pct(median(t), median(a.map((r) => r.seconds)))}, ${pct(median(xs.map((r) => r.tokens)), median(a.map((r) => r.tokens)))}` : ''
      out.push(`| ${spec} | ${arm} (${xs[0].protocol}) | ${xs.length} | ${median(t)} [${Math.min(...t)}-${Math.max(...t)}] | ${Math.round(median(xs.map((r) => r.tokens))).toLocaleString('en')} | ${median(xs.map((r) => r.usd)).toFixed(2)} | ${median(xs.map((r) => r.turns))} | ${xs.filter((r) => r.pass === r.checks).length}/${xs.length} | ${change} |`)
    }
  }
  // Per check: the answers of each arm's runs, so a lenient or a stricter judge shows, not only the count of passes.
  out.push('', '| spec | check | A answers | B answers |', '|---|---|---|---|')
  for (const spec of [...new Set(rows.map((r) => r.spec))]) {
    const ids = [...new Set(rows.filter((r) => r.spec === spec).flatMap((r) => Object.keys(r.verdict)))].sort((x, y) => Number(x) - Number(y))
    for (const id of ids) {
      const of = (arm: string): string => rows.filter((r) => r.spec === spec && r.arm === arm).map((r) => r.verdict[id] ?? '-').join(' ')
      const a = of('A'), b = of('B')
      if (new Set((a + ' ' + b).split(' ').filter(Boolean)).size > 1) out.push(`| ${spec} | ${id} | ${a} | ${b} |`)
    }
  }
  out.push('(checks where every run of both arms gave the same answer are left out)')
  const total = all.reduce((s, r) => s + runUsd(r), 0)
  out.push('', `spent: $${total.toFixed(2)} over ${all.length} judges (API list price, from each run's result line)`)
  console.log(out.join('\n'))
  return 0
}

const pct = (b: number, a: number): string => `${b >= a ? '+' : '−'}${Math.abs(Math.round((b / a - 1) * 100))}%`

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv
  const o: Record<string, string> = {}
  let pos: string | undefined
  for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) o[rest[i].slice(2)] = rest[++i]; else pos = rest[i] }
  if (cmd === 'run' && o.main && o.out && Number(o.cap) > 0) return run(o)
  if (cmd === 'table' && pos) return table(pos, o.json)
  console.log('bench/judgebatch.ts run --main MAIN_CHECKOUT --out DIR --cap USD [--reps 3] [--specs S4,S1] | table DIR [--json FILE]')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
