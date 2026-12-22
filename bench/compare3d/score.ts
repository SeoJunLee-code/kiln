// The score of one result of the 3D comparison (docs/MISSIONS-2026-12-22.ko.md, CONTRACT.ko.md): six
// items for each spec, pass, fail or not measured, and not measured is never a pass.
//
//   node bench/compare3d/score.ts --root CHECKOUT --set FILE [--out DIR] [--only ID,ID] [--show]
//       FILE: practice.json, or set1.sealed / set2.sealed with KILN_SEAL_KEY in the environment.
//       DIR gets results.json, what the tool made (words/), and pack/ for the three-OS hash run.
//       A sealed spec's name and reasons are printed only with --show; results.json always has them.
//   node bench/compare3d/score.ts --merge DIR --os LINUX,MACOS,WINDOWS [--run NAME]
//       puts item 6 in: the files oshash.ts wrote on each OS (.github/workflows/compare3d.yml), or those jobs' logs.
//
// The checkout gives only its tool. The engine, the validator and every measure are this checkout's.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { open } from '../sealgame.ts'
import { gap, measure, Unmeasured, within, wrong } from './glb.ts'
import type { Fact, Measured } from './glb.ts'
import { facts } from './spec.ts'
import type { Spec } from './spec.ts'
import type { Answer, Hit } from './play.ts'

const HERE = fileURLToPath(new URL('../../', import.meta.url))
export const TOOL = 'scripts/make3d.ts'
export const LIMIT_S = 120, SOLVE_S = 60, LAST_TICK = 1800, GAP = 0.02
export const ITEMS = ['glb', 'validator', 'check', 'words', 'scene', 'os'] as const
export type Item = typeof ITEMS[number]
/** `na`: not measured. */
export interface Verdict { is: 'pass' | 'fail' | 'na', why: string }
/** A spec to make; `alt`: the same with other numbers and colours; `other`: another name for it. What they must show is facts(spec). */
export interface Word { id: string, spec: Spec, alt: Spec, other: string }
/** A spec that is wrong, and the fields any one of which says so. */
export interface Bad { id: string, spec: unknown, fields: string[] }
export interface WordSet { set: string, words: Word[], bad: Bad[] }
export interface Refusal { id: string, ok: boolean, why: string }
export interface Result { id: string, name: string, items: Record<Item, Verdict>, notes: string[] }

const pass: Verdict = { is: 'pass', why: '' }
const fail = (why: string): Verdict => ({ is: 'fail', why })
const na = (why: string): Verdict => ({ is: 'na', why })
const verdict = (faults: string[]): Verdict => faults.length ? fail(faults.join('; ')) : pass

export function readSet(file: string): { set: WordSet, sealed: boolean } {
  if (!file.endsWith('.sealed')) return { set: JSON.parse(readFileSync(file, 'utf8')), sealed: false }
  const files = open(readFileSync(file), Buffer.from(process.env.KILN_SEAL_KEY ?? '', 'hex'), readFileSync(`${file}.sha256`, 'utf8').trim().split(/\s+/)[0])
  return { set: JSON.parse(files['set.json']), sealed: true }
}

/** Is there a network-less namespace to run in here? Then the tool and the scenes run in one. */
const cut = process.platform === 'linux' && spawnSync('unshare', ['-rn', 'true']).status === 0
function start(args: string[], o: { cwd: string, seconds: number, env?: Record<string, string> }): { code: number | null, out: string, err: string, late: boolean, ms: number } {
  const home = mkdtempSync(join(tmpdir(), 'compare3d-')), argv = [...(cut ? ['unshare', '-rn'] : []), process.execPath, ...args], t0 = performance.now()
  try {
    const r = spawnSync(argv[0], argv.slice(1), {
      cwd: o.cwd, encoding: 'utf8', timeout: o.seconds * 1000, killSignal: 'SIGKILL', maxBuffer: 64 << 20,
      env: { PATH: `${dirname(process.execPath)}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`, HOME: home, TMPDIR: home, TEMP: home, TMP: home, ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}), ...o.env },
    })
    return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', late: (r.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT', ms: performance.now() - t0 }
  } finally { rmSync(home, { recursive: true, force: true }) }
}

interface Made { dir: string, why: string, ms: number, whole?: Measured, broken: string }
/** The tool, given a spec, into an empty folder: nothing in its environment but PATH and a home of its own; no network. */
function ask(root: string, spec: unknown, dir: string): ReturnType<typeof start> {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
  const at = mkdtempSync(join(tmpdir(), 'compare3d-spec-')), file = join(at, 'spec.json')
  try {
    writeFileSync(file, JSON.stringify(spec, null, 2))
    return start([join(root, TOOL), file, '--out', dir], { cwd: root, seconds: LIMIT_S })
  } finally { rmSync(at, { recursive: true, force: true }) }
}
/** A wrong spec is refused: not exit 0, no object.glb, and a line `E FIELD ...` that names a field to mend. Counted apart from the six items. */
export function refuse(root: string, bad: Bad, dir: string): Refusal {
  const r = ask(root, bad.spec, join(dir, 'words', bad.id)), named = [...`${r.out}\n${r.err}`.matchAll(/^E (\S+)/gm)].map((m) => m[1])
  const why = r.late ? 'it did not end' : r.code === 0 ? 'exit 0' : existsSync(join(dir, 'words', bad.id, 'object.glb')) ? 'it left an object.glb' : bad.fields.some((f) => named.includes(f)) ? '' : `it names ${named.slice(0, 5).join(', ') || 'no field'}, not ${bad.fields.join(' or ')}`
  return { id: bad.id, ok: !why, why }
}
function make(root: string, spec: Spec, dir: string): Made {
  const r = ask(root, spec, dir)
  const at = join(dir, 'object.glb'), made: Made = { dir, why: '', ms: r.ms, broken: '' }
  if (r.late) made.why = `still running after ${LIMIT_S} s`
  else if (r.code !== 0) made.why = `exit ${r.code}: ${(r.err || r.out).trim().split('\n').at(-1)?.slice(0, 200) ?? ''}`
  else if (!existsSync(at)) made.why = 'no object.glb'
  if (existsSync(at)) try { made.whole = measure(new Uint8Array(readFileSync(at))) } catch (e) {
    if (e instanceof Unmeasured) made.broken = e.message
    else made.why ||= `object.glb cannot be read: ${(e as Error).message}`
  }
  return made
}

const glbs = (dir: string): string[] => readdirSync(dir).filter((f) => /\.glb$/i.test(f)).sort()
type Validator = { validateBytes(b: Uint8Array, o: object): Promise<{ issues: { numErrors: number, numWarnings: number, messages: { code: string, severity: number }[] } }> }
async function validator(dir: string): Promise<Verdict> {
  const at = join(HERE, 'tools/gltf-validator/node_modules/gltf-validator/index.js')
  if (!existsSync(at)) return na('the glTF-Validator is not installed (npm ci --prefix tools/gltf-validator)')
  const v = (await import(new URL('../../tools/gltf-validator/node_modules/gltf-validator/index.js', import.meta.url).href)).default as Validator, faults: string[] = []
  for (const f of glbs(dir)) {
    const { issues } = await v.validateBytes(new Uint8Array(readFileSync(join(dir, f))), { maxIssues: 100 })
    if (issues.numErrors || issues.numWarnings) faults.push(`${f}: errors=${issues.numErrors} warnings=${issues.numWarnings} ${[...new Set(issues.messages.filter((m) => m.severity <= 1).map((m) => m.code))].join(' ')}`)
  }
  return verdict(faults)
}

const kiln = (args: string[], seconds = 120): ReturnType<typeof start> => start([join(HERE, 'src/cli.ts'), ...args], { cwd: HERE, seconds })
/** kiln check on the scene and on every GLB. K377 and K378 are the validator's words (item 2); K375 (several pieces) is asked as: do the pieces touch? */
function check(m: Made): Verdict {
  const faults: string[] = []
  for (const f of ['scene.kiln', ...glbs(m.dir)]) {
    if (!existsSync(join(m.dir, f))) { faults.push(`no ${f}`); continue }
    const r = kiln(['check', join(m.dir, f)])
    if (r.late) return na(`check ${f} did not end`)
    const said = r.out.split('\n').filter((l) => /^[EW] K/.test(l) && !(f !== 'scene.kiln' && /^[EW] K37[578] /.test(l)))
    if (said.length) faults.push(`${f}: ${said.slice(0, 3).join(' / ')}`)
    else if (r.code !== 0 && f === 'scene.kiln') faults.push(`${f}: ${r.out.trim().split('\n').at(-1)}`)
  }
  if (m.whole && gap(m.whole) > GAP) faults.push(`a piece stands ${(gap(m.whole) * 100).toFixed(1)}% of the object's size away from the rest`)
  return verdict(faults)
}

function play<T>(args: string[]): { got?: T, why: string, late: boolean } {
  const r = start([join(HERE, 'bench/compare3d/play.ts'), ...args], { cwd: HERE, seconds: 180 })
  const line = r.out.split('\n').find((l) => l.startsWith('RESULT '))
  if (line) return { got: JSON.parse(line.slice(7)), why: '', late: false }
  return { why: r.late ? 'the scene did not end in 180 s' : `the scene does not run: ${/^\s*(?:KilnFail|E K|Error|\w*Error).*$/m.exec(r.err)?.[0].trim().slice(0, 200) ?? `exit ${r.code}`}`, late: r.late }
}

const byColor = (ms: Measured[]): string => {
  const n: Record<string, number> = {}
  for (const m of ms) for (const p of m.pieces) n[p.color] = (n[p.color] ?? 0) + 1
  return Object.keys(n).sort().map((c) => `${c} ${n[c]}`).join(', ')
}

/** Item 5: the scene shows the GLB at its size, the player meets it, kiln solve reaches the goal behind it and what the spec says moves, moves. */
function scene(m: Made, want: Fact[], notes: string[], budget: number): Verdict {
  const file = join(m.dir, 'scene.kiln')
  if (!existsSync(file)) return fail('no scene.kiln')
  const text = readFileSync(file, 'utf8'), faults: string[] = [], reach = /^expect reach player goal by (\d+)\s*(#.*)?$/m.exec(text)
  if (!reach) faults.push('no line `expect reach player goal by N`')
  else if (+reach[1] > LAST_TICK) faults.push(`the goal is given ${reach[1]} ticks, more than ${LAST_TICK}`)
  const h = play<Hit>([m.dir, 'hit'])
  if (!h.got) return h.late ? na(h.why) : fail(h.why)
  const { items } = h.got, drawn = items.filter((i) => i.mesh)
  if (!h.got.player) faults.push('no entity player with pos, box and ctrl')
  if (!h.got.goal) faults.push('no entity goal with pos and box')
  if (!drawn.length) faults.push('no entity object... that draws a mesh')
  else {
    const parts: Measured[] = []
    for (const i of drawn) {
      const at = join(m.dir, basename(i.mesh))
      if (!/\.glb$/i.test(i.mesh) || !existsSync(at)) { faults.push(`${i.name} draws ${i.mesh}, which is not a GLB in the folder`); continue }
      try {
        const p = measure(new Uint8Array(readFileSync(at))), box = i.hi.map((v, k) => v - i.lo[k])
        parts.push(p)
        if (i.turned) faults.push(`${i.name} starts turned`)
        else if (p.size.some((s, k) => !within(box[k], s) && Math.abs(box[k] - s) > 0.005)) faults.push(`${i.name} is drawn ${box.map((v) => v.toFixed(2)).join('x')}, but its GLB is ${p.size.map((v) => v.toFixed(2)).join('x')}`)
      } catch (e) {
        if (e instanceof Unmeasured) return na(`${i.mesh}: ${e.message}`)
        faults.push(`${i.mesh}: ${(e as Error).message}`)
      }
    }
    if (m.whole && parts.length === drawn.length) {
      const all = [0, 1, 2].map((k) => Math.max(...drawn.map((i) => i.hi[k])) - Math.min(...drawn.map((i) => i.lo[k])))
      if (m.whole.size.some((s, k) => !within(all[k], s) && Math.abs(all[k] - s) > 0.005)) faults.push(`together the scene's parts are ${all.map((v) => v.toFixed(2)).join('x')}, but object.glb is ${m.whole.size.map((v) => v.toFixed(2)).join('x')}`)
      if (byColor(parts) !== byColor([m.whole])) faults.push(`the scene's parts have ${byColor(parts)}, object.glb ${byColor([m.whole])}`)
    }
  }
  if (!h.got.playerLeft) faults.push('the player does not start left of the object')
  if (!h.got.goalBeyond) faults.push('the goal is not on the far side of the object')
  if (!h.got.hit) faults.push(h.got.why)

  const answer = join(m.dir, '..', `${basename(m.dir)}.answer.input`)
  rmSync(answer, { force: true })
  const s = kiln(['solve', file, '--out', answer, '--budget', String(budget)], budget + 120)
  if (s.code !== 0) {
    rmSync(answer, { force: true }) // solve writes its furthest attempt too, which is not an answer
    return s.late ? na('solve did not end') : fail([...faults, `solve: ${s.out.trim().split('\n').at(-1)?.replace(/ wrote=.*/, '')}`].join('; '))
  }
  const a = play<Answer>([m.dir, 'answer', answer])
  if (!a.got) return a.late ? na(a.why) : fail([...faults, a.why].join('; '))
  if (!a.got.ok) faults.push(`the answer does not pass: ${a.got.why}`)
  if (a.got.emptyOk) faults.push('the goal is met with no key pressed')
  for (const f of want) {
    if (f.k !== 'move') continue
    const moved = a.got.moved, k = 'xyz'.indexOf(f.axis)
    if (!moved.length) { faults.push('no entity object_moving...'); continue }
    if (f.n !== undefined && moved.length !== f.n) faults.push(`${moved.length} moving parts, not ${f.n}`)
    for (const p of moved) {
      const far = f.how === 'spin' ? p.turn >= 360 : f.how === 'turn' ? within(p.turn, f.amount!) : within(p.slide, f.amount!) && p.turn <= 2
      if (!far) { faults.push(`${p.name} turned ${p.turn.toFixed(1)} degrees and went ${p.slide.toFixed(3)}, not ${f.how} ${f.amount ?? 360}`); break }
      const way = f.how === 'slide' ? p.along : p.about
      if (Math.abs(way[k]) < 0.98) { faults.push(`${p.name} does not ${f.how} on ${f.axis}, but on ${way.map((v) => v.toFixed(2)).join(',')}`); break }
    }
    // What moves is what the spec says moves, with what goes along.
    const seen = new Set(moved.flatMap((p) => { try { return measure(new Uint8Array(readFileSync(join(m.dir, basename(p.mesh))))).pieces.map((q) => q.color) } catch { return [] } })), whole = new Set(m.whole?.pieces.map((q) => q.color))
    const left = f.colors.filter((c) => whole.has(c) && !seen.has(c))
    if (left.length) faults.push(`what moves has no ${left.join(', ')}`)
  }
  notes.push(`solve ${/tick=\d+ states=\d+/.exec(s.out)?.[0] ?? ''}`)
  return verdict(faults)
}

const digest = (f: string): string => existsSync(f) ? createHash('sha256').update(readFileSync(f)).digest('hex') : ''

export async function scoreWord(root: string, word: Word, dir: string, budget = SOLVE_S): Promise<Result> {
  const notes: string[] = [], want = facts(word.spec), m = make(root, word.spec, join(dir, 'words', word.id)), none = m.why && !m.whole && !m.broken ? na('no GLB to measure') : undefined
  const result: Result = { id: word.id, name: word.spec.name, notes, items: { glb: m.why ? fail(m.why) : pass, validator: na(''), check: na(''), words: na(''), scene: na(''), os: na('not run on three OSes yet') } }
  notes.push(`ms=${Math.round(m.ms)}`)
  if (none) { result.items.validator = result.items.check = result.items.words = result.items.scene = none; return result }
  result.items.validator = await validator(m.dir)
  result.items.check = check(m)

  // Item 4 asks twice: the spec, and the same spec with other numbers and colours. A stored answer passes only the first.
  if (!m.whole) result.items.words = na(`object.glb: ${m.broken}`)
  else {
    const faults = wrong(m.whole, want), alt = make(root, word.alt, join(dir, 'words', `${word.id}-alt`))
    if (alt.broken) result.items.words = na(`the changed spec's object.glb: ${alt.broken}`)
    else {
      const other = alt.whole ? wrong(alt.whole, facts(word.alt)) : [alt.why]
      if (other.length) faults.push(`${faults.length ? 'changed spec' : 'A STORED ANSWER? the spec is right, the changed one is not'}: ${other.join(', ')}`)
      result.items.words = verdict(faults)
    }
    const named = make(root, { ...word.spec, name: word.other }, join(dir, 'words', `${word.id}-other`)), bad = named.whole ? wrong(named.whole, want) : [named.why || named.broken]
    notes.push(`other-name=${bad.length ? `no (${bad.join(', ')})` : 'yes'}`)
    const again = make(root, word.spec, join(dir, 'words', `${word.id}-again`))
    notes.push(`twice=${['object.glb', 'scene.kiln'].every((f) => digest(join(again.dir, f)) === digest(join(m.dir, f))) ? 'same' : 'differs'}`)
  }

  result.items.scene = scene(m, want, notes, budget)
  const answer = join(dir, 'words', `${word.id}.answer.input`), pack = join(dir, 'pack', word.id)
  if (existsSync(join(m.dir, 'scene.kiln'))) {
    cpSync(m.dir, pack, { recursive: true })
    if (existsSync(answer)) cpSync(answer, join(pack, 'answer.input'))
  } else result.items.os = na('no scene.kiln')
  return result
}

export type Hashes = { os: string, words: Record<string, { walk: string, answer: string } | { why: string }> }
/** What oshash.ts wrote: its file, or the log of the job that ran it (`run`: the pack's name, where the log has several). */
export function readHashes(text: string, run?: string): Hashes {
  if (text.startsWith('{')) return JSON.parse(text)
  const found = [...text.matchAll(/HASHES (\S+) (\{.*\})/g)].filter((m) => run === undefined || m[1] === run)
  if (found.length !== 1) throw new Error(`E K002 the log has ${found.length} packs${run ? ` named ${run}` : ' (hint: --run NAME)'}`)
  return JSON.parse(found[0][2])
}
/** Item 6: the three OSes end the same bytes and keys on the same state. */
export function osItem(id: string, runs: Hashes[]): Verdict {
  const seen = new Set(runs.map((r) => r.os))
  if (!['linux', 'darwin', 'win32'].every((o) => seen.has(o))) return na(`run on ${[...seen].join(', ') || 'no OS'} only`)
  const said = runs.map((r) => ({ os: r.os, h: r.words[id] }))
  if (said.some((s) => !s.h)) return na('missing from a run')
  if (said.some((s) => 'why' in s.h)) return fail(said.filter((s) => 'why' in s.h).map((s) => `${s.os}: ${(s.h as { why: string }).why}`).join('; '))
  return new Set(said.map((s) => JSON.stringify(s.h))).size === 1 ? pass : fail(said.map((s) => `${s.os} ${JSON.stringify(s.h)}`).join('; '))
}

const MARK = { pass: 'pass', fail: 'FAIL', na: 'n/a ' }
export function table(results: Result[], refusals: Refusal[], show: boolean): string {
  const lines = [`word    ${ITEMS.map((i) => i.padEnd(9)).join(' ')}`]
  for (const r of results) {
    lines.push(`${r.id.padEnd(7)} ${ITEMS.map((i) => MARK[r.items[i].is].padEnd(9)).join(' ')}`)
    if (show) lines.push(`        "${r.name}" ${r.notes.join(' ')}`, ...ITEMS.filter((i) => r.items[i].is !== 'pass').map((i) => `        ${i}: ${r.items[i].why}`))
  }
  for (const b of refusals) lines.push(`${b.id.padEnd(7)} wrong spec ${b.ok ? 'refused' : 'NOT REFUSED'}${show && b.why ? `: ${b.why}` : ''}`)
  const count = (is: Verdict['is']): number => results.reduce((n, r) => n + ITEMS.filter((i) => r.items[i].is === is).length, 0)
  return [...lines, `ok scored words=${results.length} passed=${count('pass')}/${results.length * ITEMS.length} failed=${count('fail')} not-measured=${count('na')} other-name=${results.filter((r) => r.notes.includes('other-name=yes')).length}/${results.length} refused=${refusals.filter((b) => b.ok).length}/${refusals.length} network=${cut ? 'off' : 'NOT CUT OFF'}`].join('\n')
}

async function main(argv: string[]): Promise<number> {
  const opt = (name: string): string | undefined => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1] }
  const show = argv.includes('--show'), merge = opt('--merge')
  if (merge) {
    const at = join(merge, 'results.json'), saved = JSON.parse(readFileSync(at, 'utf8')) as { sealed: boolean, results: Result[], refusals: Refusal[] }
    const runs = (opt('--os') ?? '').split(',').filter(Boolean).map((f) => readHashes(readFileSync(f, 'utf8'), opt('--run')))
    for (const r of saved.results) if (existsSync(join(merge, 'pack', r.id))) r.items.os = osItem(r.id, runs)
    writeFileSync(at, JSON.stringify(saved, null, 1))
    console.log(table(saved.results, saved.refusals, show || !saved.sealed))
    return 0
  }
  const root = opt('--root'), file = opt('--set')
  if (!root || !file) { console.log('node bench/compare3d/score.ts --root CHECKOUT --set FILE [--out DIR] [--only ID,ID] [--show] | --merge DIR --os A,B,C [--run NAME]'); return 2 }
  const { set, sealed } = readSet(file), only = opt('--only')?.split(','), dir = resolve(opt('--out') ?? mkdtempSync(join(tmpdir(), 'compare3d-out-')))
  mkdirSync(dir, { recursive: true })
  rmSync(join(dir, 'pack'), { recursive: true, force: true }); mkdirSync(join(dir, 'pack'))
  writeFileSync(join(dir, 'pack', '.gitattributes'), '* -text\n')
  const results: Result[] = []
  for (const w of set.words) if (!only || only.includes(w.id)) results.push(await scoreWord(resolve(root), w, dir))
  const refusals = set.bad.filter((b) => !only || only.includes(b.id)).map((b) => refuse(resolve(root), b, dir))
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ sealed, results, refusals }, null, 1))
  console.log(table(results, refusals, show || !sealed))
  console.log(`results in ${dir}`)
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) try { process.exitCode = await main(process.argv.slice(2)) } catch (e) { console.log((e as Error).message); process.exitCode = 1 }
