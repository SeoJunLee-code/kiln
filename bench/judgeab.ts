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
//   node bench/judgeab.ts run --plan FILE.json --out DIR [--only S4x,...] [--dry]
//       several games in one go, in the file's order, each with its own cap (bench/judge56.json:
//       {"pilot": {"usd"}, "expect": {GAME: USD}, "games": [{"spec", "cap", "models"}]}). The first judge
//       is the pilot: void at any try, or dearer than pilot.usd, and the run stops there.
//       --dry spends nothing: every judge with its cap and expected price, the money by game, and one
//       command per arm as ttvg.ts would run it.
//       In both: an arm with two answers of its own that are no verdict is out, the others go on; the
//       provider's limit or a failed call, twice, stops the run (exit 1). A folder that has its
//       run.json is not judged again, so the same command goes on after a stop.
//   node bench/judgeab.ts publish OUT UPLOAD
//       what a run may show: for ordinary games its table, and its files into UPLOAD. When OUT has judges
//       of a sealed game (S4x), counts and money only: the answers go locked into UPLOAD/results.locked
//       and, without the long logs, into the job log as LOCKED-RESULT lines (bench/sealgame.ts unlock).
//   node bench/judgeab.ts counts OUT --planted S4x:N,M
//       the planted defects caught, missed, unsure, and the false fails, as numbers alone.
//   node bench/judgeab.ts plays DIR
//       every play command of each judge's log, with its machine time and what its seeks said.
//   node bench/judgeab.ts table DIR... [--json FILE] [--planted S4x:N,M]
//       every judge under the folders (SPEC-ARM-REP; card ①'s SPEC-A-N read as arm "opus1219"):
//       per spec and arm the pass rate, price and time medians; agreement per check between arms
//       and, as the noise floor, between runs of one arm.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES, median, rowOf, specOf, spentUnder } from './judgebatch.ts'
import type { Row } from './judgebatch.ts'
import { lock, toLines } from './sealgame.ts'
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

type Todo = ReturnType<typeof plan>
/** What is wrong with a game's judges, before any runs. */
function wrong(spec: string, todo: Todo): string | undefined {
  if (!GAMES[spec] || !todo.length || todo.some((t) => !(t.usd > 0) || !t.model)) return `--spec ${Object.keys(GAMES).join('|')} and each judge's usd > 0`
  const odd = todo.find((t) => !isProtocol(t.protocol))
  if (odd) return `unknown protocol '${odd.protocol}': one of ${PROTOCOLS.join(', ')}`
  // A folder that is there is not judged again, so two models under one name would lose the second one's judges without a word.
  const named = new Map<string, string>()
  for (const { model, protocol } of todo) {
    const arm = armName(model, protocol), who = `${model}@${protocol}`
    if ((named.get(arm) ?? who) !== who) return `two arms share the name '${arm}': ${named.get(arm)} and ${who}`
    named.set(arm, who)
  }
  return undefined
}

const RESULTS_KEY = join(ROOT, 'proof', 'ttvg', 's4x', 'results.public-key.txt')
/** Games whose judges' answers must not be read in a public log. */
export const isSealed = (spec: string): boolean => spec === 'S4x'
/** KILN_S4X_GAME stands in for the sealed game in the tests. */
const gameDir = (spec: string): string => isSealed(spec) && process.env.KILN_S4X_GAME ? resolve(process.env.KILN_S4X_GAME) : join(ROOT, GAMES[spec])

/** A game that is not there: S4x is sealed until a run is allowed. Said before any judge is paid. */
const missing = (spec: string): string | undefined => {
  if (!existsSync(gameDir(spec))) return `no game at ${GAMES[spec]}${isSealed(spec) ? ' (it is sealed: proof/ttvg/s4x/README.ko.md)' : ''}`
  // Answers that cannot be locked cannot be published, and would be paid for and lost.
  if (isSealed(spec)) try { lock({}, readFileSync(RESULTS_KEY, 'utf8')) } catch { return `the results of ${spec} cannot be locked: no usable key at ${relative(ROOT, RESULTS_KEY)}` }
  return undefined
}

const judgeCommand = (out: string, spec: string, name: string, t: Todo[number], cap: number): string[] => [join(ROOT, 'scripts', 'ttvg.ts'), 'judge', '--spec', specOf(spec), ...(specOf(spec) === spec ? [] : ['--label', spec]), '--engine', 'kiln', '--game', gameDir(spec),
  '--out', out, '--name', name, '--cap', String(cap), '--protocol', t.protocol, '--model', t.model, '--usd', String(t.usd)]

/** Dollars of one game's judges under OUT, the set-aside ones too. */
const spentOn = (out: string, spec: string): number => existsSync(out) ? readdirSync(out).filter((n) => n.replace(/^unfinished-/, '').startsWith(`${spec}-`)).reduce((s, n) => s + runUsd(runOf(out, n) ?? {}), 0) : 0

/** One game's judges within its cap. 0 done (or at the cap), 1 done without an arm that is out, 2 stopped. */
function judge(out: string, spec: string, todo: Todo, cap: number, pilot?: { name: string, usd: number }): 0 | 1 | 2 {
  let left: 0 | 1 = 0
  for (const t of todo) {
    const arm = armName(t.model, t.protocol), name = `${spec}-${arm}-${t.rep}`, kept = runOf(out, name)
    if (!kept || /^(limit|error)$/.test(kept.void ?? '')) {
      // Two answers of an arm's own that are no verdict (cut, refused, no JSON) and the arm is out; the others go on.
      if (ownVoids(out, arm) >= 2) { console.log(`skip ${name}: arm ${arm} is out, ${ownVoids(out, arm)} answers without a verdict`); left = 1; continue }
      if (existsSync(join(out, name))) renameSync(join(out, name), join(out, `unfinished-${name}-${Date.now()}`))
      const spent = spentOn(out, spec)
      if (spent + t.usd > cap) { console.log(`stop before ${name}: $${spent.toFixed(2)} spent + $${t.usd} next > cap $${cap}`); return left }
      console.log(`# ${name}, spent so far $${spent.toFixed(2)} on ${spec}, $${spentUnder(out).toFixed(2)} in all`)
      // ttvg.ts holds everything under OUT to its --cap, a second try too: what the other games cost is added.
      const r = spawnSync(process.execPath, judgeCommand(out, spec, name, t, Math.round((spentUnder(out) - spent + cap) * 1e6) / 1e6), isSealed(spec) ? { encoding: 'utf8', maxBuffer: 1 << 28 } : { stdio: 'inherit' })
      // What a sealed game's judge printed, errors too, is kept with its answers and not shown.
      if (isSealed(spec)) { mkdirSync(join(out, name), { recursive: true }); writeFileSync(join(out, name, 'printed.txt'), `${r.stdout ?? ''}${r.stderr ?? ''}`) }
      if (r.status !== 0 && r.status !== 3) { console.log(`stop: ${name} ended with ${r.status}`); return 2 }
      if (/^(limit|error)$/.test(runOf(out, name)?.void ?? '')) { console.log(`stop: no verdict for ${name}: the provider's limit or a failed call, twice`); return 2 }
    }
    const did = runOf(out, name)
    if (pilot?.name === name && did && (did.void || did.voids?.length || (did.usd ?? 0) > pilot.usd)) { console.log(`stop: the pilot ${name} ${did.void || did.voids?.length ? `gave an answer that was no verdict (${did.void ?? did.voids![0].void})` : `cost $${did.usd!.toFixed(2)}, over $${pilot.usd}`}: look at it before the rest`); return 2 }
  }
  return left
}

function run(o: Record<string, string>): number {
  const out = resolve(o.out), todo = plan(o.models ?? 'claude-sonnet-5-5,claude-opus-5-5', Number(o.reps ?? 3), Number(o.usd ?? 2)), odd = wrong(o.spec, todo) ?? missing(o.spec)
  if (odd) { console.log(odd); return 2 }
  const end = judge(out, o.spec, todo, Number(o.cap))
  if (end !== 2) console.log(`done: $${spentUnder(out).toFixed(2)} spent under ${out}`)
  return end ? 1 : 0
}

export interface PlanFile { pilot?: { usd: number }, expect?: Record<string, number>, games: { spec: string, cap: number, models: string }[] }

function runPlan(file: string, o: Record<string, string>, dry: boolean): number {
  const p = JSON.parse(readFileSync(file, 'utf8')) as PlanFile, out = resolve(o.out)
  const only = o.only?.split(','), games = p.games.filter((g) => !only || only.includes(g.spec)).map((g) => ({ ...g, todo: plan(g.models, 1, 0) }))
  if (!games.length || only?.some((x) => !games.some((g) => g.spec === x))) { console.log(`${file} has the games ${p.games.map((g) => g.spec).join(', ')}, not all of '${o.only ?? ''}'`); return 2 }
  for (const g of games) { const odd = wrong(g.spec, g.todo) ?? (g.cap > 0 ? undefined : 'a cap in dollars for every game'); if (odd) { console.log(`${file}, ${g.spec}: ${odd}`); return 2 } }
  const first = games[0].todo[0], pilot = p.pilot && { name: `${games[0].spec}-${armName(first.model, first.protocol)}-${first.rep}`, usd: p.pilot.usd }
  if (dry) return dryPlan(games, p, out, pilot?.name)
  const shut = games.map((g) => missing(g.spec)).find(Boolean)
  if (shut) { console.log(shut); return 2 }
  let left = 0
  for (const g of games) {
    const end = judge(out, g.spec, g.todo, g.cap, pilot)
    if (end === 2) return 1
    left ||= end
  }
  console.log(`done: $${spentUnder(out).toFixed(2)} spent under ${out}`)
  return left
}

/** What a plan would do, for nothing. Expected: `expect` is Opus's price for the game; Sonnet, at half the list price, is taken as half. */
function dryPlan(games: (PlanFile['games'][number] & { todo: Todo })[], p: PlanFile, out: string, pilot?: string): number {
  const expected = (spec: string, t: Todo[number]): number => (p.expect?.[spec] ?? NaN) * (/sonnet/.test(t.model) ? 0.5 : 1), usd = (x: number): string => Number.isFinite(x) ? `$${x.toFixed(2)}` : '-'
  const sums: string[] = ['| game | judges | expected | cap |', '|---|---:|---:|---:|']
  let n = 0, all = 0
  console.log('| # | judge | model | protocol | cap | expected |\n|---:|---|---|---|---:|---:|')
  for (const g of games) {
    for (const t of g.todo) { const name = `${g.spec}-${armName(t.model, t.protocol)}-${t.rep}`; console.log(`| ${++n} | ${name}${name === pilot ? ` (pilot, stops over $${p.pilot!.usd})` : ''} | ${t.model} | ${t.protocol} | $${t.usd} | ${usd(expected(g.spec, t))} |`) }
    const sum = g.todo.reduce((s, t) => s + expected(g.spec, t), 0)
    all += sum; sums.push(`| ${g.spec} | ${g.todo.length} | ${usd(sum)} | $${g.cap} |`)
  }
  console.log(`\n${sums.join('\n')}\n| all | ${n} | ${usd(all)} | $${games.reduce((s, g) => s + g.cap, 0)} |\n`)
  // Each arm's command through ttvg.ts --dry. Only its first two lines: the rest is the prompt, which holds a sealed spec.
  for (const g of games) for (const t of g.todo.filter((x) => x.rep === 1)) {
    const r = spawnSync(process.execPath, [...judgeCommand(out, g.spec, `${g.spec}-${armName(t.model, t.protocol)}-1`, t, g.cap), '--dry'], { encoding: 'utf8' })
    if (r.status !== 0) { console.log(`${g.spec} ${t.model}: ttvg.ts judge --dry ended with ${r.status}: ${r.stdout.split('\n')[0]}`); return 2 }
    console.log(r.stdout.split('\n').slice(0, 2).join('\n'))
  }
  console.log('dry: nothing sent')
  return 0
}

/** The arm of a judge folder: SPEC-ARM-REP (S4x-opus56v14-1 too); card ①'s A arm (Opus, v1.3, 2026-12-19) is "opus1219", its B arm (v1.4) is left out. */
export function armOf(name: string): string | undefined {
  const m = /^(S\dx?)-([A-Za-z0-9]+)-(\d+)$/.exec(name)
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

/** The planted checks (S4x:N,M) by arm: fail is caught, pass is missed, unsure is neither; a fail on any other check is false. Numbers alone, so the line can be shown where the checks may not. */
export function counts(rows: (Row & { armName: string })[], planted: string): string {
  const [game, list] = planted.split(':'), bad = (list ?? '').split(',').filter(Boolean), mine = rows.filter((r) => r.valid && r.spec === game)
  if (!bad.length) throw new Error('E K002 --planted GAME:N,M: the game and the checks its defects break')
  if (!mine.length) throw new Error(`E K004 no judge of ${game} with a verdict here (hint: the folder that holds ${game}-ARM-N/run.json and verdict.json)`)
  const odd = mine.find((r) => bad.some((id) => !(id in r.verdict)))
  if (odd) throw new Error(`E K002 ${odd.name} has no answer for one of the checks given (no verdict.json, or a check the game does not have)`)
  const out = ['| game | arm | judges | both caught in | defects caught / missed / unsure | false fails | unsure on sound checks |', '|---|---|---:|---:|---|---:|---:|']
  for (const arm of [...new Set(mine.map((r) => r.armName))].sort()) {
    const xs = mine.filter((r) => r.armName === arm), of = (v: string, planted: boolean): number => xs.reduce((s, r) => s + Object.entries(r.verdict).filter(([id, x]) => bad.includes(id) === planted && x === v).length, 0)
    out.push(`| ${game} | ${arm} | ${xs.length} | ${xs.filter((r) => bad.every((id) => r.verdict[id] === 'fail')).length} | ${of('fail', true)} / ${of('pass', true)} / ${of('unsure', true)} | ${of('fail', false)} | ${of('unsure', false)} |`)
  }
  return out.join('\n')
}

const rowsOf = (dir: string): (Row & { armName: string })[] => readdirSync(dir).sort().flatMap((n) => { const arm = armOf(n), r = arm ? rowOf(dir, n) : undefined; return r && arm ? [{ ...r, armName: arm }] : [] })

/** Every file under a folder but the copies of the game, by relative path. */
function filesUnder(dir: string, at = dir): string[] {
  return readdirSync(at).sort().flatMap((n) => { const f = join(at, n); return n === 'judged-game' ? [] : statSync(f).isDirectory() ? filesUnder(dir, f) : [relative(dir, f)] })
}

export function publish(out: string, upload: string, key = RESULTS_KEY): string {
  rmSync(upload, { recursive: true, force: true }); mkdirSync(upload, { recursive: true })
  if (!existsSync(out)) return 'no judges ran'
  const secret = readdirSync(out).some((n) => isSealed(n.replace(/^unfinished-/, '').split('-')[0]))
  if (!secret) {
    cpSync(out, upload, { recursive: true, filter: (f) => !/[\\/]judged-game$/.test(f) })
    return table([out])
  }
  const files = filesUnder(out), read = (list: string[]): Record<string, Buffer> => Object.fromEntries(list.map((f) => [f, readFileSync(join(out, f))])), pem = readFileSync(key, 'utf8')
  writeFileSync(join(upload, 'results.locked'), lock(read(files), pem))
  const rows = rowsOf(out), sum = (k: 'pass' | 'fail' | 'unsure'): number => rows.filter((r) => r.valid).reduce((s, r) => s + r[k], 0)
  return ['| judge | verdict | price $ | time s |', '|---|---|---:|---:|', ...rows.map((r) => `| ${r.name} | ${r.valid ? 'yes' : 'none'} | ${runUsd(r).toFixed(2)} | ${r.seconds} |`), '',
    `${rows.length} judges, ${rows.filter((r) => r.valid).length} with a verdict, $${spentUnder(out).toFixed(2)}; answers in all: ${sum('pass')} pass, ${sum('fail')} fail, ${sum('unsure')} unsure. Which checks, and why, is locked.`, '',
    toLines(lock(read(files.filter((f) => /(^|[\\/])(run|verdict)\.json$|ledger-lines\.jsonl$/.test(f))), pem))].join('\n')
}

/** `planted`: a game's checks that must be judged fail, as S4x:N,M. It is said when the table is read; it is not kept in the repository. */
export function table(dirs: string[], json?: string, planted?: string): string {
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
  if (planted) out.push('', counts(rows, planted))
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
  let dry = false
  for (let i = 0; i < rest.length; i++) { if (rest[i] === '--dry') dry = true; else if (rest[i].startsWith('--')) o[rest[i].slice(2)] = rest[++i]; else pos.push(rest[i]) }
  if (cmd === 'run' && o.out && o.plan) return runPlan(o.plan, o, dry)
  if (cmd === 'run' && o.out && Number(o.cap) > 0 && o.spec && !dry) return run(o)
  if (cmd === 'plays' && pos.length) {
    for (const d of readdirSync(pos[0]).sort()) if (existsSync(join(pos[0], d, 'judge.jsonl'))) for (const p of plays(readFileSync(join(pos[0], d, 'judge.jsonl'), 'utf8'))) console.log(`JUDGEAB-PLAY ${d} ${p.ms}ms ${JSON.stringify(p.command)}${p.seeks.map((s) => `\nJUDGEAB-SEEK ${d} ${s}`).join('')}`)
    return 0
  }
  if (cmd === 'publish' && pos.length === 2) { console.log(publish(resolve(pos[0]), resolve(pos[1]))); return 0 }
  if (cmd === 'counts' && pos.length && o.planted) { console.log(counts(pos.flatMap(rowsOf), o.planted)); return 0 }
  if (cmd === 'table' && pos.length) { console.log(table(pos, o.json, o.planted)); return 0 }
  console.log('bench/judgeab.ts run --plan FILE.json --out DIR [--only GAMES] [--dry] | run --out DIR --cap USD --spec S1|S2|S4|S4x [--models A,B] [--reps 3] [--usd 2] | publish OUT UPLOAD | counts OUT --planted S4x:N,M | table DIR... [--json FILE] [--planted S4x:N,M]')
  return 2
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try { process.exitCode = main(process.argv.slice(2)) } catch (e) { console.log((e as Error).message); process.exitCode = 1 }
