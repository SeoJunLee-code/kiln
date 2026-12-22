// The hook that keeps sealed specs closed (.claude/hooks/sealed-specs.cjs). Everything here is a
// path or a command handed to the hook as text: no spec is read and none of a spec's text is printed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { refuse } = createRequire(import.meta.url)('../.claude/hooks/sealed-specs.cjs')
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const D = 'proof/compare/sealed', S = `${D}/S1.md`
const bash = (command: string, cwd = ROOT, tool = 'Bash'): string | null => refuse({ tool_name: tool, tool_input: { command }, cwd })
const call = (tool_name: string, tool_input: object, cwd = ROOT): string | null => refuse({ tool_name, tool_input, cwd })

test('Read: a spec is refused, its README, hash list and everything else are not', () => {
  for (const p of [join(ROOT, S), S, './proof/compare/../compare/sealed/S6.md']) assert.ok(call('Read', { file_path: p }), p)
  assert.ok(call('Read', { file_path: 'S3.md' }, join(ROOT, D)))
  for (const p of [`${D}/README.md`, `${D}/SEAL.sha256`, 'proof/compare/H1.md', 'docs/HUB.ko.md', 'proof/prove/checks/S1.ts'])
    assert.equal(call('Read', { file_path: join(ROOT, p) }), null, p)
})

test('Grep: text of a spec is refused, file names, counts and searches .ignore covers are not', () => {
  const grep = (o: object): string | null => call('Grep', { pattern: 'x', output_mode: 'content', ...o })
  assert.ok(grep({ path: S }))
  assert.ok(grep({ glob: '*.md' }), 'a glob switches .ignore off')
  assert.ok(grep({ path: 'proof', glob: '**/*.{md,txt}' }))
  assert.ok(grep({ path: D, glob: 'S*.md' }))
  for (const o of [{}, { path: 'proof' }, { path: D }, { glob: '*.ts' }, { path: 'docs', glob: '*.md' }, { glob: '*.md !S[0-9].md' }, { path: S, output_mode: 'files_with_matches' }, { glob: '*.md', output_mode: undefined }])
    assert.equal(grep(o), null, JSON.stringify(o))
  assert.match(readFileSync(join(ROOT, '.ignore'), 'utf8'), /^proof\/compare\/sealed\/S\*\.md$/m)
})

test('shell: what would show a spec is refused', () => {
  for (const c of [
    `cat ${S}`, `head -5 ./${S}`, `sed -n 1,5p ${ROOT.replaceAll("\\", "/")}${S}`, `cat ${D}/*`, `cat proof/compare/*/S?.md`, `cat ${D}/S{1,2}.md`, `cat ${D}/S[12].md`,
    `cd ${D} && cat S1.md`, `cd proof/compare; tail sealed/S2.md`, `cat < ${S}`, `echo "$(cat ${S})"`, `echo $(< ${S})`, 'echo `cat ' + S + '`',
    `x=$(cat ${S}); echo "$x"`, `D=${D}; cat $D/S1.md`, `bash -c 'cat ${S}'`, `eval "cat ${S}"`, `bash <<'EOF'\ncat ${S}\nEOF`,
    `cp ${S} /tmp/a.md`, `git show HEAD:${S}`, `git diff HEAD~9 -- ${D}`, `git log -p -- ${S}`, `git cat-file -p HEAD:${S}`, `git blame ${S}`,
    `grep -n x ${S}`, `grep -rn x proof`, `grep -rn x .`, `grep -rn x . --include=*.md`, `rg x ${S}`, `rg -g '*.md' x`, `rg -uu x proof`, `git grep x`, `git grep x -- '*.md'`,
    `for f in ${D}/S*.md; do cat "$f"; done`, `ls ${D}/S*.md | xargs cat`, `find proof -name 'S*.md' -exec cat {} +`, `find . -name '*.md' | xargs grep x`, `find . -type f | xargs grep x`,
    `find . -path '*sealed*' | xargs cat`, `git ls-files | xargs grep x`, `git ls-files '*.md' | xargs cat`, `ls ${D}/S1.md | while read f; do cat $f; done`, `cat $(ls ${D}/S*.md)`,
    `node -e "console.log(require('fs').readFileSync('${S}','utf8'))"`, `python3 -c "print(open('${S}').read())"`, `python3 - <<'EOF'\nimport os\nprint(open(os.path.join('proof','compare','sealed','S1.md')).read())\nEOF`,
    `node src/cli.ts test game --spec ${S}`, `node scripts/ttvg.ts judge --spec S1 --engine kiln --game g --out o --name n --cap 1 --dry`,
    `gh api repos/o/r/contents/${S}`, `curl https://raw.githubusercontent.com/o/r/main/${S}`,
  ]) assert.ok(bash(c), c)
  assert.ok(bash(`Get-Content proof\\compare\\sealed\\S1.md`, ROOT, 'PowerShell'))
  assert.ok(bash('cat S1.md', join(ROOT, D)))
})

test('shell: the runners, the hash check, listing, naming and ordinary work are not refused', () => {
  for (const c of [
    'node scripts/ttvg.ts series --spec S1 --engine kiln --rep 1 --out /tmp/o', 'node scripts/ttvg.ts judge --spec S1 --engine kiln --game g --out o --name n --cap 5',
    'node scripts/ttvg.ts series --spec S1 --engine kiln --rep 1 --out /tmp/o --dry', 'node scripts/ttvg.ts judge --spec S1 --engine kiln --game g --out o --name n --cap 1 --dry 2>&1 | head -1',
    'node scripts/c1pilot.ts prep --commit abc --engine /tmp/e --out /tmp/r', `node scripts/agentrun.ts --spec ${S} --out /tmp/r --dry`, 'node proof/spec-checks/measure.ts',
    'node --test tests/sealed.test.ts', 'npm test', `cd ${D} && sha256sum -c SEAL.sha256`, `sha256sum ${D}/S*.md`,
    `ls -la ${D}`, `wc -c ${S}`, `test -f ${S} && echo yes`, `find ${D} -name 'S*.md'`, `cat ${D}/README.md`, `git log --oneline -- ${S}`, `git diff --stat main -- ${D}`, `git ls-files ${D}`,
    `git commit -m "keep ${S} closed"`, `git commit -q -F - <<'EOF'\nno session opens ${S}\ncat ${S}\nEOF`, `gh api repos/o/r/pulls -f body="see ${S}"`, `echo "cat ${S}"`, `cat > /tmp/n.md <<'EOF'\n${S}\nEOF`,
    `grep -rn "${D}" scripts tests`, `grep -n "sealed/S1.md" HANDOFF.md`, 'grep -rln x .', 'grep -rn x . --include=*.ts', 'grep -rn x . --exclude-dir=sealed', 'grep -rn x src docs', 'git status | grep x',
    'rg x', "rg -g '*.ts' x", "rg -g '*.md' -g '!S[0-9].md' x", "git grep x -- '*.ts'", "git grep x -- ':!proof/compare/sealed'", 'git grep -l x',
    "find . -name '*.ts' | xargs grep x", "find src -type f -exec grep x {} +", "find . -name '*.md' -not -path '*/sealed/*' | xargs grep x", "git ls-files | grep '^src/' | xargs grep x",
    'cat proof/prove/checks/S1.ts', 'cat bench/find/sealed/S3-1.verdict-2026-12-10.md', 'git show HEAD', 'git diff', "sed -n '1,5p' docs/HUB.ko.md", 'cat *.md', 'grep x proof/compare/*', '', 'echo "unclosed',
  ]) assert.equal(bash(c), null, c)
})

// What words cannot show. These pass today; the test is here so the list stays true, not as a goal.
test('known ways around, not refused', () => {
  for (const c of [
    'node /tmp/any-script.mjs', // a script file that opens a spec by itself
    'a=proof/compare/sea; b=led/S1.md; cat $a$b', // a path put together at run time
    `cat > /tmp/r.mjs <<'EOF'\nreadFileSync('${S}')\nEOF`, // writing such a script
    'cp -r proof /tmp/p', 'tar cf /tmp/p.tar .', // a copy of a folder above (the copy's own path is refused if it still ends in compare/sealed)
    'cat proof/ttvg/v12/S1-kiln-1/run/SPEC.md', // S1, S2 and S4 as old runs were given them
    'git log -p', 'git show 0000000', // the commit that first added the specs
  ]) assert.equal(bash(c), null, c)
})

test('as a hook: exit 2 with the reason, exit 0 otherwise', () => {
  const run = (tool_input: object): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [join(ROOT, '.claude/hooks/sealed-specs.cjs')], { input: JSON.stringify({ tool_name: 'Read', tool_input, cwd: ROOT }), encoding: 'utf8' })
  const no = run({ file_path: join(ROOT, S) })
  assert.equal(no.status, 2)
  assert.match(String(no.stderr), /^sealed-specs: refused, Read of a sealed spec/)
  assert.equal(run({ file_path: join(ROOT, 'README.md') }).status, 0)
  const settings = JSON.parse(readFileSync(join(ROOT, '.claude/settings.json'), 'utf8'))
  const on = settings.hooks.PreToolUse.find((h: { hooks: { command: string }[] }) => h.hooks[0].command.includes('sealed-specs.cjs'))
  for (const t of ['Read', 'Grep', 'Bash', 'PowerShell', 'Monitor']) assert.ok(on.matcher.split('|').includes(t), t)
})
