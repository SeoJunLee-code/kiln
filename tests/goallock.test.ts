// The two locks on docs/GOAL.ko.md, the one goal document: its fixed SHA-256, and the hook that puts a
// change to the owner before it is made (.claude/hooks/goal-lock.cjs). Commands here are only text
// handed to the hook; nothing is run or written.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SHA256 = '8607baf679f5332902302777e7ea46550a49dbe1ac7c3055ebde27ee27cbd98b';

const { asks } = createRequire(import.meta.url)('../.claude/hooks/goal-lock.cjs');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const G = 'docs/GOAL.ko.md', HOOK = '.claude/hooks/goal-lock.cjs', SELF = 'tests/goallock.test.ts';
const read = (f: string): string => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const call = (tool_name: string, tool_input: object, cwd = ROOT): string | null => asks({ tool_name, tool_input, cwd });
const bash = (command: string, cwd = ROOT, tool = 'Bash'): string | null => call(tool, { command }, cwd);

test('the goal document is the one the owner approved', () => {
  assert.equal(createHash('sha256').update(read(G)).digest('hex'), SHA256,
    `${G}가 바뀌었다. 고치려면 서준의 승인이 필요하다. 승인 없이 바뀌었으면 되돌리고(git checkout origin/main -- ${G}), 이 고정 값을 맞춰 바꾸지 않는다.`);
});

test('every other goal paper says it is kept aside, and the entry points name the one document', () => {
  for (const f of ['CHARTER-2026-12-09', 'GOALS-2026-12-22', 'GOAL-2027-01-16', 'MISSIONS-2026-12-22', 'PHYSICS-GOAL-2026-12-22', 'SENTENCE-2026-12-22', 'STRUCTURE-2026-12-22', 'AMBITION-2026-12-08'])
    assert.match(read(`docs/${f}.ko.md`).split('\n')[0], /^> \*\*보관: 목표는 .*GOAL\.ko\.md.* 하나다\(2026-12-23\)/, f);
  assert.match(read('docs/STATE.md'), /^## 목표\n\n> \*\*보관: 목표는 .*GOAL\.ko\.md/m);
  for (const f of ['CLAUDE.md', 'README.md', 'README.ko.md', 'ROADMAP.md', 'docs/HUB.ko.md', 'docs/PARITY.md', 'docs/EDITIONS.md']) assert.match(read(f), /GOAL\.ko\.md/, f);
});

test('edits: the document, the hook and this test are asked about, also from another folder; other files are not', () => {
  for (const t of ['Edit', 'Write', 'MultiEdit']) for (const f of [G, HOOK, SELF]) assert.ok(call(t, { file_path: join(ROOT, f) }), `${t} ${f}`);
  assert.ok(call('Edit', { file_path: 'GOAL.ko.md' }, join(ROOT, 'docs')));
  assert.ok(call('Edit', { file_path: './docs/../docs/goal.ko.md' }), 'a disk that does not tell case apart');
  assert.ok(call('Write', { file_path: '/tmp/another-worktree/docs/GOAL.ko.md' }));
  for (const f of ['docs/PROGRESS.ko.md', 'docs/GOALS-2026-12-22.ko.md', 'HANDOFF.md', 'tests/route.test.ts']) assert.equal(call('Edit', { file_path: join(ROOT, f) }), null, f);
  for (const t of ['Read', 'Grep', 'Glob']) assert.equal(call(t, { file_path: join(ROOT, G), path: G }), null, t);
});

test('settings: taking the hook out is asked about, any other change is not', () => {
  const file_path = join(ROOT, '.claude/settings.json');
  assert.ok(call('Edit', { file_path, old_string: 'x goal-lock.cjs y', new_string: '' }));
  assert.ok(call('Write', { file_path, content: '{}' }));
  assert.equal(call('Edit', { file_path, old_string: 'a', new_string: 'b' }), null);
});

test('shell: what would change a locked file is asked about', () => {
  for (const c of [
    `echo x > ${G}`, `echo x >> ./${G}`, `echo x >| ${G}`, `cat > ${G} <<'EOF'\nnew goal\nEOF`, `cat /tmp/a | tee ${G}`, `tee -a ${G} < /tmp/a`, `cd docs && echo x > GOAL.ko.md`,
    `sed -i s/a/b/ ${G}`, `sed -i.bak s/a/b/ docs/*.md`, `sed --in-place s/a/b/ docs/GOAL*`, `perl -pi -e s/a/b/ ${G}`, `truncate -s 0 ${G}`, `dd if=/tmp/a of=${G}`, `sort -o ${G} ${G}`,
    `rm ${G}`, `rm -rf docs`, `mv ${G} /tmp`, `mv /tmp/a ${G}`, `mv docs old`, `cp /tmp/a ${G}`, `cp /tmp/GOAL.ko.md docs/`, `cp -t docs /tmp/GOAL.ko.md`, `ln -sf /tmp/a ${G}`, `curl -o ${G} https://example.com`,
    `git rm ${G}`, `git mv ${G} docs/OLD.md`, `git checkout HEAD~3 -- ${G}`, `git checkout main docs`, `git restore --source=HEAD~1 ${G}`,
    `f=${G}; sed -i s/a/b/ "$f"`, `for f in docs/*.md; do sed -i s/a/b/ $f; done`, `ls docs/*.md | xargs sed -i s/a/b/`, `find docs -name '*.md' -exec sed -i s/a/b/ {} +`, `find . -name 'GOAL*' -delete`, `find docs -name '*.md' | xargs rm`,
    `bash -c 'echo x > ${G}'`, `eval "rm ${G}"`, `echo "$(rm ${G})"`, `bash <<'EOF'\nrm ${G}\nEOF`,
    `node -e "require('fs').writeFileSync('${G}', '')"`, `python3 - <<'EOF'\nopen('${G}', 'w').write('')\nEOF`, `python3 -c "import pathlib; pathlib.Path('${G}').write_text('')"`, `node /tmp/edit.mjs ${G}`,
    `gh api -X PUT repos/o/r/contents/${G} -f message=m`, `true && sudo rm ${G}`,
    `echo x > ${HOOK}`, `rm -r .claude/hooks`, `sed -i s/a/b/ ${SELF}`, `rm tests/*.test.ts`,
  ]) assert.ok(bash(c), c);
  assert.ok(bash('rm GOAL.ko.md', join(ROOT, 'docs')));
  assert.ok(bash('Set-Content docs\\GOAL.ko.md x', ROOT, 'PowerShell'));
  assert.ok(bash(`echo x > ${G}`, ROOT, 'Monitor'));
});

test('shell: reading, naming, committing and work on other files are not asked about', () => {
  for (const c of [
    `cat ${G}`, `sed -n 1,5p ${G}`, `head -3 ${G} 2>/dev/null`, `grep -n 목적 ${G}`, `rg x docs`, `wc -l docs/*.md`, `sha256sum ${G}`, `diff ${G} /tmp/a`, `cp ${G} /tmp/a`, `cp -r docs /tmp/d`, `cat ${G} > /tmp/a`, `cat docs/*.md | head`,
    `ls docs/*.md | xargs grep -l x`, `find docs -name '*.md' -exec grep x {} +`, `for f in docs/*.md; do wc -l $f; done`, `awk '{print}' ${G}`,
    `git add ${G}`, `git add -A docs`, `git diff main -- ${G}`, `git log -p -- ${G}`, `git show main:${G}`, `git checkout -- ${G}`, `git restore ${G}`, `git commit -m "lock ${G}"`, `git commit -F - <<'EOF'\nrm ${G}\nEOF`, 'git checkout main', 'git pull', 'git stash',
    `node --test ${SELF}`, `node --check ${HOOK}`, `node scripts/repomap.ts --task ${SELF}`, `node -e "console.log(require('fs').readFileSync('${G}', 'utf8'))"`, `gh api repos/o/r/contents/${G}`, `gh pr create --body-file ${G}`,
    `echo "rm ${G}"`, `cat > docs/PROGRESS.ko.md <<'EOF'\n[GOAL.ko.md](GOAL.ko.md)\nEOF`, 'sed -i s/a/b/ docs/PROGRESS.ko.md docs/GOALS-*.md', 'cp /tmp/a.md docs/', 'mv docs/a.md docs/b.md', 'rm -rf node_modules dist', 'rm tests/tmp-*.ts', 'npm test', '', 'echo "unclosed',
  ]) assert.equal(bash(c), null, c);
});

// What words cannot show. These pass today; the test keeps the list true, it is not a goal. After any of
// them the fixed SHA-256 above still fails, unless that is changed the same way.
test('known ways around, not asked about', () => {
  for (const c of [
    'node /tmp/edit.mjs', `cat > /tmp/edit.mjs <<'EOF'\nwriteFileSync('${G}', '')\nEOF`, // a script that names the file by itself
    'a=GOA; b=L.ko.md; echo x > docs/$(echo $a)$b', // a path put together at run time
    'git apply /tmp/a.patch', 'patch -p1 < /tmp/a.patch', // a patch
    'git checkout other-branch', 'git merge other-branch', 'git reset --hard other-branch', // a branch on which it was changed
    "git grep -l x | xargs sed -i s/x/y/", 'tar xf /tmp/a.tar', // a list or an archive that happens to hold it
    "sed -i '/goal-lock/d' .claude/settings.json", // the shell taking the hook out of the settings; the last test here fails
  ]) assert.equal(bash(c), null, c);
});

test('as a hook: "ask" with the reason, silence otherwise, and it is switched on', () => {
  const run = (tool_name: string): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [join(ROOT, HOOK)], { input: JSON.stringify({ tool_name, tool_input: { file_path: join(ROOT, G) }, cwd: ROOT }), encoding: 'utf8' });
  const edit = run('Edit'), out = JSON.parse(String(edit.stdout)).hookSpecificOutput;
  assert.equal(edit.status, 0);
  assert.deepEqual([out.hookEventName, out.permissionDecision], ['PreToolUse', 'ask']);
  assert.match(out.permissionDecisionReason, /서준의 승인이 필요하다/);
  const look = run('Read');
  assert.deepEqual([look.status, String(look.stdout)], [0, '']);
  const settings = JSON.parse(read('.claude/settings.json'));
  const on = settings.hooks.PreToolUse.find((h: { hooks: { command: string }[] }) => h.hooks[0].command.includes('goal-lock.cjs'));
  assert.ok(on, 'the hook is not in .claude/settings.json');
  for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'Monitor']) assert.ok(on.matcher.split('|').includes(t), t);
});
