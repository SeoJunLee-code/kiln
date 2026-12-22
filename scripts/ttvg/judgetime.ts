// Where a TTVG judge's time went, from what a series leaves (series.json and the judge's folder),
// without reading the logs by eye.
//
//   node scripts/ttvg/judgetime.ts DIR...            one line per series: its judge protocol, judge seconds by round,
//        rounds that ended with no answer (the time cap), the judge's plans (files with "end"),
//        the game time they asked for (a play box play takes that long, in real time) and the shots
//   node scripts/ttvg/judgetime.ts --replay SERIES [--only p1,p4] [--skip-box]
//        play every plan of a Kiln series' judge again, through the play box (real time, as the
//        judge did) and through `kiln trial` (no clock), and print the machine seconds of each
//        and whether the last shot's text is the same (trial prints it; the box's picture is not read)
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

interface Plan { end: number, shots: number[], events?: object[] }
export interface JudgeTime { series: string, protocol: string, rounds: { judge: number, noAnswer: boolean, usd: number }[], judgeSeconds: number, capped: number, plans: number, playSeconds: number, shots: number }

/** The judge's plans in its folder: JSON files with a numeric `end` and a list of shots. */
export function plansOf(work: string): { file: string, plan: Plan }[] {
  if (!existsSync(work)) return []
  return readdirSync(work).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    try { const p = JSON.parse(readFileSync(join(work, f), 'utf8')); return p && typeof p.end === 'number' && Array.isArray(p.shots) ? [{ file: f, plan: p as Plan }] : [] } catch { return [] }
  })
}

export function judgeTime(dir: string): JudgeTime {
  const s = JSON.parse(readFileSync(join(dir, 'series.json'), 'utf8')) as { protocol?: string, rounds: { judge?: { seconds: number, usd: number, verdict: { checks: Record<string, { why: string }> } } }[] }
  const rounds = s.rounds.filter((r) => r.judge).map((r) => ({ judge: r.judge!.seconds, usd: r.judge!.usd, noAnswer: Object.values(r.judge!.verdict.checks).every((c) => c.why === 'no answer for this check') }))
  const plans = plansOf(join(dir, 'judge'))
  return {
    series: basename(dir), protocol: s.protocol ?? '-', rounds, judgeSeconds: rounds.reduce((a, r) => a + r.judge, 0), capped: rounds.filter((r) => r.noAnswer).reduce((a, r) => a + r.judge, 0),
    plans: plans.length, playSeconds: Math.round(plans.reduce((a, p) => a + p.plan.end, 0) / 1000), shots: plans.reduce((a, p) => a + p.plan.shots.length, 0),
  }
}

function replay(dir: string, only: string[] | undefined, box: boolean): void {
  const game = join(dir, 'run', 'game')
  const plans = plansOf(join(dir, 'judge')).filter((p) => !only || only.includes(p.file.replace(/\.json$/, '')))
  console.log('| plan | game s | play box s | trial s | trial last shot |\n|---|---|---|---|---|')
  let a = 0, b = 0
  for (const { file, plan } of plans) {
    const out = mkdtempSync(join(tmpdir(), 'judgetime-'))
    let boxS = NaN
    if (box) {
      const t0 = Date.now()
      spawnSync(process.execPath, [join(ROOT, 'scripts', 'ttvg', 'playbox.ts'), '--engine', 'kiln', '--game', game, '--plan', join(dir, 'judge', file), '--out', join(out, 'box')], { encoding: 'utf8', timeout: 400000 })
      boxS = (Date.now() - t0) / 1000
    }
    const t1 = Date.now()
    const r = spawnSync(process.execPath, [join(ROOT, 'src', 'cli.ts'), 'trial', game, '--plan', join(dir, 'judge', file), '--out', join(out, 'trial')], { encoding: 'utf8', timeout: 400000 })
    const trialS = (Date.now() - t1) / 1000
    const last = r.stdout.split('\n').filter((l) => l.startsWith('shot ')).at(-1)?.replace(/^shot \S+ (\(\d+\) )?tick=\d+ hash=\S+ /, '').replace(/\s+shot-\d+\.png$/, '') ?? r.stdout.trim().split('\n').at(-1)
    if (!isNaN(boxS)) a += boxS
    b += trialS
    console.log(`| ${file} | ${plan.end / 1000} | ${isNaN(boxS) ? '-' : boxS.toFixed(1)} | ${trialS.toFixed(1)} | ${(last ?? '').slice(0, 90)} |`)
    rmSync(out, { recursive: true, force: true })
  }
  console.log(`| all ${plans.length} | ${Math.round(plans.reduce((s, p) => s + p.plan.end, 0) / 1000)} | ${box ? a.toFixed(0) : '-'} | ${b.toFixed(0)} | |`)
}

function main(argv: string[]): number {
  if (argv[0] === '--replay' && argv[1]) {
    const i = argv.indexOf('--only')
    replay(resolve(argv[1]), i >= 0 ? argv[i + 1].split(',') : undefined, !argv.includes('--skip-box'))
    return 0
  }
  const dirs = argv.flatMap((d) => existsSync(join(d, 'series.json')) ? [d] : existsSync(d) && statSync(d).isDirectory() ? readdirSync(d).map((x) => join(d, x)).filter((x) => existsSync(join(x, 'series.json'))) : [])
  if (!dirs.length) { console.log('node scripts/ttvg/judgetime.ts DIR... | --replay SERIES [--only p1,p4] [--skip-box]'); return 2 }
  console.log('| series | protocol | judge s (rounds) | capped, no answer | plans | play s asked | shots |\n|---|---|---|---|---|---|---|')
  for (const d of dirs.sort()) {
    const t = judgeTime(d)
    console.log(`| ${t.series} | ${t.protocol} | ${t.judgeSeconds} (${t.rounds.map((r) => r.judge).join('+')}) | ${t.capped} | ${t.plans} | ${t.playSeconds} | ${t.shots} |`)
  }
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
