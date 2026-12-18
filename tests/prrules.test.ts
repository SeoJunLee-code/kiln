// scripts/prbody.ts (pass conditions in a PR body) and scripts/reverts.ts (share of merges reverted).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { problems, section, visible } from '../scripts/prbody.ts';
import { rate } from '../scripts/reverts.ts';

const ok = '## What changed\n\nx\n\n## Pass conditions\n\n- `npm test` passes\n- hashes match\n\n## Why\n\ny';

test('a body without the section fails; with items it passes; Korean heading counts', () => {
  assert.match(problems('## What changed\n\nx', [])[0], /E P001/);
  assert.match(problems('## Pass conditions\n\nnone\n', [])[0], /E P002/);
  assert.deepEqual(problems(ok, ['src/x.ts']), []);
  assert.deepEqual(problems('## 통과 조건\n- 시험 통과\n', []), []);
  assert.equal(section(ok)?.includes('## Why'), false);
});

test('a site or README change needs a screenshot item and a link item', () => {
  assert.equal(visible(['website/index.html']), true);
  assert.equal(visible(['README.ko.md']), true);
  assert.equal(visible(['docs/README.md', 'src/a.ts']), false);
  const ps = problems(ok, ['website/style.css']);
  assert.deepEqual(ps.map((p) => p.slice(0, 6)), ['E P003', 'E P004']);
  assert.deepEqual(problems('## Pass conditions\n- desktop and mobile screenshot in the body\n- link: /kiln/about/\n', ['README.md']), []);
  assert.deepEqual(problems('## 통과 조건\n- 데스크톱·모바일 스크린숏\n- 링크 /kiln/about/\n', ['website/index.html']), []);
});

test('the body is read from the environment, so shell text in it does nothing', () => {
  const body = '## Pass conditions\n- $(touch /tmp/pwned) `rm -rf /`\n';
  const r = spawnSync(process.execPath, ['scripts/prbody.ts'], { encoding: 'utf8', env: { ...process.env, PR_BODY: body } });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^ok pass conditions/m);
  const bad = spawnSync(process.execPath, ['scripts/prbody.ts'], { encoding: 'utf8', env: { ...process.env, PR_BODY: '' } });
  assert.equal(bad.status, 1);
});

test('reverts: a squash merge reverted by its subject or its number is counted once', () => {
  const r = rate([
    'Revert "ui: wrap long lines (#263)" (#270)',
    'site: numbers (#267)',
    'Revert "engine: faster solve" (#271)',
    'engine: faster solve (#241)',
    'ui: wrap long lines (#263)',
    'a direct commit without a PR',
  ]);
  assert.equal(r.merges, 3);
  assert.deepEqual(r.reverted.sort(), ['engine: faster solve (#241)', 'ui: wrap long lines (#263)']);
  assert.equal(rate([]).rate, 0);
});
