import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { entries, insert, numbers } from '../scripts/changelog.ts';

test('changelog: the section of a body as items; none, empty and missing are told apart', () => {
  assert.deepEqual(entries('## Why\n\nx\n\n## CHANGELOG\n\n- **a** does b,\n  and c\n* d\n\n## What moved\n\n- no\n'), ['**a** does b, and c', 'd']);
  assert.deepEqual(entries('## Changelog\r\nplain words\r\n'), ['plain words']);
  assert.deepEqual(entries('## CHANGELOG\n\nnone\n\n🤖 Generated'), []);
  assert.deepEqual(entries('## CHANGELOG\n\n- 없음\n'), []);
  assert.equal(entries('## CHANGELOG\n\n<!-- one line -->\n\n- \n'), undefined);
  assert.equal(entries('no section, though CHANGELOG is named'), undefined);
});

test('changelog: a body is only copied: no heading, tag, comment or @name of it gets through', () => {
  const got = entries('## CHANGELOG\n- a <script>x</script> @octocat, mail a@b.c `npm i @types/node` <!-- hidden\n- more --> \u202eback\n### v9.9.9\n- not this\n')!;
  assert.deepEqual(got, ['a &lt;script>x&lt;/script> octocat, mail a@b.c `npm i @types/node` back']);
  const file = insert('# Changelog\n\n## Unreleased\n\n- old\n\n## v0.1.0\n\nfirst\n', [{ number: 7, lines: got }, { number: 5, lines: ['b (#5)', 'c'] }]);
  assert.equal(file, `# Changelog\n\n## Unreleased\n\n- ${got[0]} (#7)\n- b (#5)\n- c (#5)\n- old\n\n## v0.1.0\n\nfirst\n`);
  assert.throws(() => insert('# Changelog\n', []), /no "## Unreleased"/);
});

test('changelog: merged pull requests by subject; the template asks for the section, empty as it comes', () => {
  assert.deepEqual(numbers(['A (#12)', 'Revert "A (#12)" (#13)', 'no number', 'B (#9) again', 'A (#12)']), [12, 13]);
  const template = readFileSync(new URL('../.github/pull_request_template.md', import.meta.url), 'utf8');
  assert.match(template, /^## CHANGELOG\r?$/m);
  assert.equal(entries(template), undefined);
});
