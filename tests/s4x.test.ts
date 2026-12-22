// The game with two defects put in (proof/ttvg/s4x) and the plan that judges it (bench/judge56.json).
// Check numbers only: nothing here prints a sealed spec. No model is called.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fromLines, open, seal, SIZE, unlock } from '../bench/sealgame.ts'
import { armOf, publish, table } from '../bench/judgeab.ts'
import { GAMES, specOf } from '../bench/judgebatch.ts'

const file = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url))
const tmp = (): string => mkdtempSync(join(tmpdir(), 'kiln-s4x-'))

const sealed = !existsSync(file(GAMES.S4x)) && 'the game is sealed (proof/ttvg/s4x/README.ko.md)'

test('the sealed game: a fixed size whatever is inside, opened by its key alone, and its SHA-256 does not confirm a guess', () => {
  assert.equal(readFileSync(file('proof/ttvg/s4x/game.sealed')).length, SIZE + 28)
  assert.match(readFileSync(file('proof/ttvg/s4x/game.sealed.sha256'), 'utf8'), /^[0-9a-f]{64}  /)
  const files = { 'a.kiln': 'entity a\n', 'b.ts': 'x'.repeat(5000) }, s = seal(files), again = seal(files)
  assert.deepEqual(open(s.sealed, s.key, s.sha256), files)
  assert.equal(s.sealed.length, seal({}).sealed.length)
  assert.notEqual(s.sha256, again.sha256)
  assert.throws(() => open(s.sealed, again.key), /does not open/)
  assert.throws(() => open(s.sealed, s.key, again.sha256), /SHA-256 differs/)
})

test('S4x: S4 folder names, the S4 spec', () => {
  assert.deepEqual([specOf('S4x'), specOf('S4'), armOf('S4x-opus56v14-2'), armOf('unfinished-S4x-opus56v14-2-1')], ['S4', 'S4', 'opus56v14', undefined])
})

test('S4x: the S4 game but for life.ts, and exactly two checks break', { skip: sealed }, () => {
  for (const f of ['life.kiln', 'life.input']) assert.deepEqual(readFileSync(file(`${GAMES.S4x}/${f}`)), readFileSync(file(`${GAMES.S4}/${f}`)), f)
  const failing = (game: string): string[] => {
    const dir = tmp()
    cpSync(file('proof/spec-checks/S4'), dir, { recursive: true })
    for (const f of ['life.kiln', 'life.ts']) copyFileSync(file(`${game}/${f}`), join(dir, f))
    const out = spawnSync(process.execPath, [file('src/cli.ts'), 'test', dir, '--spec', file('proof/compare/sealed/S4.md')], { encoding: 'utf8' }).stdout
    assert.match(out, /^checks S4\.md: \d+ of 14 /m)
    return [...out.matchAll(/^check (\d+) FAIL/gm)].map((m) => m[1])
  }
  assert.deepEqual(failing(GAMES.S4), [])
  // Which two is not said here, nor in a failure's message.
  assert.ok(failing(GAMES.S4x).length === 2)
})

const judgeab = (args: string[], env: Record<string, string> = {}): { status: number | null, out: string } => {
  const r = spawnSync(process.execPath, [file('bench/judgeab.ts'), ...args], { encoding: 'utf8', env: { ...process.env, ...env } })
  return { status: r.status, out: r.stdout }
}

test('judge56 --dry: 23 judges in order, the money, one command per arm, and none of the spec', () => {
  const out = join(tmp(), 'out'), r = judgeab(['run', '--plan', file('bench/judge56.json'), '--out', out, '--dry'])
  assert.equal(r.status, 0)
  const rows = [...r.out.matchAll(/^\| \d+ \| (\S+?)-(\S+?)-(\d)/gm)].map((m) => `${m[1]} ${m[2]}`), count: Record<string, number> = {}
  for (const x of rows) count[x] = (count[x] ?? 0) + 1
  assert.deepEqual(count, { 'S4 opus56v14': 2, 'S4 sonnet56v14': 2, 'S4 opusv14': 1, 'S4x opus56v14': 3, 'S4x sonnet56v14': 3, 'S4x opusv14': 1, 'S1 opus56v14': 1, 'S1 sonnet56v14': 1, 'S1 opusv14': 1, 'S2 opus56v14': 3, 'S2 sonnet56v14': 3, 'S2 opusv14': 2 })
  assert.match(r.out, /^\| 1 \| S4-opus56v14-1 \(pilot, stops over \$0\.8\)/m)
  assert.match(r.out, /^\| all \| 23 \| \$15\.92 \| \$22\.5 \|$/m)
  assert.equal(r.out.match(/^timeout 1200 /gm)?.length, 12)
  assert.ok(r.out.split('\n').length < 65 && !/independent tester|Screen pass checks/.test(r.out))
  assert.equal(existsSync(out), false)
  const one = judgeab(['run', '--plan', file('bench/judge56.json'), '--only', 'S4x', '--out', out, '--dry'])
  assert.match(one.out, /^\| all \| 7 \| \$2\.15 \| \$3\.5 \|$/m)
  assert.equal(judgeab(['run', '--plan', file('bench/judge56.json'), '--only', 'S9', '--out', out, '--dry']).status, 2)
  if (sealed) { const r = judgeab(['run', '--plan', file('bench/judge56.json'), '--out', out], { KILN_CLAUDE: '/nowhere' }); assert.deepEqual([r.status, /it is sealed/.test(r.out), existsSync(out)], [2, true, false], 'nothing is judged while a game is sealed') }
})

test('judge56 with a stand-in: all 23 run (16 while S4x is sealed), S4x is told apart in the ledger and in the table; the pilot can stop it', { skip: process.platform === 'win32' && 'the stand-in for claude is a #! script' }, () => {
  const go = (usd: number, spoil = ''): { status: number | null, out: string, dir: string, ledger: any[] } => {
    const dir = tmp(), fake = join(dir, 'claude'), log = join(dir, 'ledger.jsonl')
    // Opus says 3 and 7 fail everywhere, Sonnet that all pass.
    writeFileSync(fake, `#!${process.execPath}\nconst sonnet = process.argv.includes('claude-sonnet-5-6')\nconst checks = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i + 1, { v: !sonnet && (i === 2 || i === 6) ? 'fail' : 'pass', why: '' }]))\nconsole.log(JSON.stringify({ type: 'result', subtype: 'success', result: ${spoil ? JSON.stringify(spoil) : 'JSON.stringify({ checks })'}, total_cost_usd: ${usd}, num_turns: 1, usage: {} }))\n`)
    chmodSync(fake, 0o755)
    const plan = join(dir, 'plan.json'), p = JSON.parse(readFileSync(file('bench/judge56.json'), 'utf8'))
    writeFileSync(plan, JSON.stringify(p))
    const r = judgeab(['run', '--plan', plan, '--out', join(dir, 'out'), ...(sealed ? ['--only', 'S4,S1,S2'] : [])], { KILN_CLAUDE: fake, KILN_LEDGER: log })
    return { ...r, dir: join(dir, 'out'), ledger: readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) }
  }
  const all = go(0.1)
  assert.equal(all.status, 0)
  assert.equal(readdirSync(all.dir).length, sealed ? 16 : 23)
  assert.equal(all.ledger.filter((l) => l.spec === 'S4x').length, sealed ? 0 : 7)
  // The stand-in's numbers, not the game's.
  const sick = sealed ? 'S2' : 'S4x', t = table([all.dir], undefined, `${sick}:3,7`)
  assert.match(t, new RegExp(`^\\| ${sick} \\| opus56v14 \\| 3 \\| 3 \\| 6 / 0 / 0 \\| 0 \\| 0 \\|$`, 'm'))
  assert.match(t, new RegExp(`^\\| ${sick} \\| sonnet56v14 \\| 3 \\| 0 \\| 0 / 6 / 0 \\| 0 \\| 0 \\|$`, 'm'))
  const dear = go(0.9), odd = go(0.1, 'no answer here')
  assert.deepEqual([dear.status, readdirSync(dear.dir)], [1, ['S4-opus56v14-1']])
  assert.match(dear.out, /stop: the pilot S4-opus56v14-1 cost \$0\.90, over \$0\.8/)
  assert.deepEqual([odd.status, readdirSync(odd.dir), odd.ledger.length], [1, ['S4-opus56v14-1'], 2])
})

test('the sealed game judged to the end by a stand-in: no log line and no uploaded byte says which checks, the private key gives them back', { skip: process.platform === 'win32' && 'the stand-in for claude is a #! script' }, () => {
  const go = (usd: number, broken = false, bad = [3, 7]): { status: number | null, shown: string, out: string, upload: string, dir: string } => {
    const dir = tmp(), fake = join(dir, 'claude'), out = join(dir, 'out'), upload = join(dir, 'upload')
    // It fails two checks and says which everywhere a judge can: in its answer, on stderr, in a file name.
    writeFileSync(fake, `#!${process.execPath}\nconst checks = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [i + 1, { v: ${JSON.stringify(bad)}.includes(i + 1) ? 'fail' : i === 9 ? 'unsure' : 'pass', why: 'LEAK check ' + (i + 1) }]))\nconsole.error('LEAK on stderr: checks ${bad.join(' and ')}')\nrequire('node:fs').writeFileSync('LEAK-${bad.join('-')}.txt', 'LEAK')\nconsole.log(JSON.stringify({ type: 'result', subtype: 'success', result: ${broken ? `'LEAK no answer, ${bad.join(' and ')}'` : 'JSON.stringify({ checks })'}, total_cost_usd: ${usd}, num_turns: 1, usage: {} }))\n`)
    chmodSync(fake, 0o755)
    const env = { KILN_CLAUDE: fake, KILN_LEDGER: join(dir, 'l'), KILN_S4X_GAME: file(GAMES.S4) }
    const run = spawnSync(process.execPath, [file('bench/judgeab.ts'), 'run', '--plan', file('bench/judge-s4x.json'), '--out', out], { encoding: 'utf8', env: { ...process.env, ...env } })
    const pub = spawnSync(process.execPath, [file('bench/judgeab.ts'), 'publish', out, upload], { encoding: 'utf8' })
    assert.equal(pub.status, 0, pub.stderr)
    return { status: run.status, shown: run.stdout + run.stderr + pub.stdout + pub.stderr, out, upload, dir }
  }
  for (const [usd, broken, judges, status] of [[0.39, false, 6, 0], [0.38, false, 7, 0], [0.9, false, 1, 1], [0.1, true, 1, 1]] as const) {
    const said = (x: ReturnType<typeof go>): string => x.shown.replaceAll(x.dir, 'DIR').split('\n').filter((l) => !l.startsWith('LOCKED-RESULT ')).join('\n')
    const r = go(usd, broken), open = said(r)
    // The same words whichever two it fails: so they cannot say which.
    assert.equal(open, said(go(usd, broken, [1, 12])))
    assert.equal(r.status, status, open)
    assert.equal(readdirSync(r.out).length, judges, `at $${usd} each`)
    assert.doesNotMatch(open, /LEAK|"checks"|\bcheck \d/)
    assert.deepEqual(readdirSync(r.upload), ['results.locked'])
    assert.equal(readFileSync(join(r.upload, 'results.locked')).includes('LEAK'), false)
  }
})

test('locked results: from the artifact or from a job log, the private key alone opens them; counts are numbers alone', () => {
  const k = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } })
  const dir = tmp(), out = join(dir, 'out'), one = join(out, 'S4x-opusv14-1'), pub = join(dir, 'pub.pem')
  mkdirSync(join(one, 'judged-game'), { recursive: true })
  writeFileSync(pub, k.publicKey); writeFileSync(join(one, 'judged-game', 'a.ts'), 'x')
  writeFileSync(join(one, 'judge.jsonl'), JSON.stringify({ type: 'result', subtype: 'success' }))
  writeFileSync(join(one, 'run.json'), JSON.stringify({ valid: true, protocol: 'v1.4', usd: 0.4, turns: 3, verdict: { pass: 1, fail: 2, unsure: 1 } }))
  writeFileSync(join(one, 'verdict.json'), JSON.stringify({ checks: { 1: { v: 'fail' }, 2: { v: 'unsure' }, 3: { v: 'fail' }, 4: { v: 'pass' } } }))
  const shown = publish(out, join(dir, 'up'), pub), log = shown.split('\n').map((l) => `2026-12-22T00:00:00.0000000Z ${l}`).join('\n')
  assert.deepEqual(Object.keys(unlock(fromLines(log), k.privateKey)), ['S4x-opusv14-1/run.json', 'S4x-opusv14-1/verdict.json'].map((f) => f.replaceAll('/', sep)))
  assert.deepEqual(Object.keys(unlock(readFileSync(join(dir, 'up', 'results.locked')), k.privateKey)).length, 3)
  assert.throws(() => unlock(fromLines(log), generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }).privateKey))
  assert.match(judgeab(['counts', out, '--planted', 'S4x:1,2']).out, /^\| S4x \| opusv14 \| 1 \| 0 \| 1 \/ 0 \/ 1 \| 1 \| 0 \|$/m)
  assert.match(judgeab(['counts', out, '--planted', 'S4x:1,99']).out, /^--planted GAME:N,M/)
})
