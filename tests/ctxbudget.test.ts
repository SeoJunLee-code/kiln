import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUDGET, measure, problems } from '../scripts/ctxbudget.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string): string => readFileSync(join(root, f), 'utf8');
const session = (date: string, body = 'short'): string => `## ${date} session\n${body}\n`;

test('context budget: the repo CLAUDE.md, HANDOFF.md and docs/HUB.ko.md are inside budget', () => {
  assert.deepEqual(problems(measure(read('CLAUDE.md'), read('HANDOFF.md'), read('docs/HUB.ko.md'))), []);
});

test('context budget: each limit is flagged with the file or section it is about', () => {
  const ok = '# HANDOFF\n' + session('2026-12-03');
  assert.deepEqual(problems(measure('# CLAUDE\n', ok)), []);

  const longHandoff = problems(measure('', ok + '## 다음 일\n' + 'x'.repeat(BUDGET.handoff + 1)));
  assert.equal(longHandoff.length, 1);
  assert.match(longHandoff[0], /^HANDOFF\.md \d+ chars > 8000/);

  const longSession = problems(measure('', '# HANDOFF\n' + session('2026-12-03', 'x'.repeat(BUDGET.newestSession + 1))));
  assert.equal(longSession.length, 1);
  assert.match(longSession[0], /^newest session section \d+ chars > 2000/);

  const twoSessions = problems(measure('', '# HANDOFF\n' + session('2026-12-03') + session('2026-12-02')));
  assert.equal(twoSessions.length, 1);
  assert.match(twoSessions[0], /^HANDOFF\.md has 2 session sections/);

  const longClaude = problems(measure('x'.repeat(BUDGET.claude + 1), ok));
  assert.equal(longClaude.length, 1);
  assert.match(longClaude[0], /^CLAUDE\.md 3501 chars > 3500/);

  assert.deepEqual(problems(measure('', ok, '가'.repeat(BUDGET.hub))), []);
  const longHub = problems(measure('', ok, '가'.repeat(BUDGET.hub + 1)));
  assert.equal(longHub.length, 1);
  assert.match(longHub[0], /^docs\/HUB\.ko\.md 8001 chars > 8000/);
});

test('context budget: characters not bytes, and only dated sections are sessions', () => {
  const m = measure('가나다', '# 인계\n## 다음 일\n할 일\n');
  assert.equal(m.claude, 3);
  assert.equal(m.handoff, '# 인계\n## 다음 일\n할 일\n'.length);
  assert.equal(m.sessions, 0);
  assert.equal(m.newestSession, 0);

  const first = session('2026-12-03', '한글');
  const m2 = measure('', '# 인계\n' + first + '## 다음 일\n' + 'x'.repeat(50) + '\n' + session('2026-12-01'));
  assert.equal(m2.sessions, 2);
  assert.equal(m2.newestSession, first.length);
});

test('context budget: --check exits 0 on the repo', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/ctxbudget.ts'), '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /CLAUDE\.md +\d+ chars/);
});
