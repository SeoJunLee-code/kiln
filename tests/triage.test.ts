// The triage bot labels a pull request and writes one note from its file names and its
// template. The pure parts are checked here; nothing calls `gh` or the network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AREA, areasOf, comment, hasWhatChanged, triage } from '../scripts/triage.ts';

const template = readFileSync(fileURLToPath(new URL('../.github/pull_request_template.md', import.meta.url)), 'utf8');
const filled = template.replace(
  /(## What changed\s*\n)/,
  '$1\nThe camera follows the player in the platformer example, and a test checks it.\n',
);

test('areasOf: each folder maps to one area', () => {
  const cases: [string, string[]][] = [
    ['gallery/entries/dodge.json', ['area/gallery']],
    ['gallery/README.md', ['area/gallery']],
    ['.github/workflows/ci.yml', ['area/ci']],
    ['CODEOWNERS', ['area/ci']],
    ['tests/gallery.test.ts', ['area/tests']],
    ['bench/kilnbench.ts', ['area/tests']],
    ['scripts/triage.ts', ['area/tests']],
    ['examples/pong.kiln', ['area/examples']],
    ['src/core.ts', ['area/engine']],
    ['web/player.js', ['area/engine']],
    ['backends/rapier/index.ts', ['area/engine']],
    ['README.md', ['area/docs']],
    ['docs/PARITY.md', ['area/docs']],
    ['docs/diagram.svg', ['area/docs']],
    ['package.json', []],
    ['LICENSE', []],
  ];
  for (const [file, want] of cases) assert.deepEqual(areasOf(file), want, file);
  for (const [file] of cases) for (const a of areasOf(file)) assert.ok(a in AREA, `${a} has a label description`);
});

test('hasWhatChanged: the bare template is empty, a sentence fills it', () => {
  assert.equal(hasWhatChanged(template), false, 'only the HTML comment');
  assert.equal(hasWhatChanged(filled), true);
  assert.equal(hasWhatChanged(''), false);
  assert.equal(hasWhatChanged('Fixes the camera.'), false, 'no section heading');
  assert.equal(hasWhatChanged('## What changed\n\nok\n\n## Why\n\nA long reason that is not in the section.'), false, 'too short; the next section does not count');
  assert.equal(hasWhatChanged('## what changed\nThe camera follows the player now.'), true, 'heading case and end of body');
  assert.equal(hasWhatChanged(undefined as unknown as string), false);
});

test('triage: files that run in CI, at install or as tools need a maintainer', () => {
  for (const f of ['.github/workflows/ci.yml', 'package.json', 'package-lock.json', 'scripts/hashes.ts', 'backends/rapier/index.ts', '.claude/settings.json', 'src/launcher.cjs', 'CODEOWNERS']) {
    const t = triage({ files: [f, 'tests/x.test.ts'], body: filled, association: 'CONTRIBUTOR' });
    assert.equal(t.needsMaintainer, true, f);
    assert.match(t.notes.join('\n'), /run in CI, at install time or as tools/, f);
  }
  const plain = triage({ files: ['src/core.ts', 'tests/core.test.ts', 'README.md'], body: filled, association: 'CONTRIBUTOR' });
  assert.equal(plain.needsMaintainer, false);
  assert.deepEqual(plain.areas, ['area/docs', 'area/engine', 'area/tests']);
  assert.deepEqual(plain.notes, []);
  assert.equal(plain.needsInfo, false);
});

test('triage: the sensitive note lists at most five files', () => {
  const files = Array.from({ length: 7 }, (_, i) => `scripts/s${i}.ts`);
  const note = triage({ files, body: filled, association: 'NONE' }).notes.find((n) => n.includes('run in CI'))!;
  assert.match(note, /s4\.ts`, \.\.\./);
  assert.ok(!note.includes('s5.ts'), note);
});

test('triage: an engine change without a test gets a note', () => {
  const t = triage({ files: ['src/physics.ts'], body: filled, association: 'NONE' });
  assert.match(t.notes.join('\n'), /The engine changed but no test did/);
  const withTest = triage({ files: ['src/physics.ts', 'tests/physics.test.ts'], body: filled, association: 'NONE' });
  assert.ok(!withTest.notes.join('\n').includes('no test did'));
});

test('triage: the scoreboard changed without a test gets a note', () => {
  const t = triage({ files: ['docs/PARITY.md'], body: filled, association: 'NONE' });
  assert.match(t.notes.join('\n'), /The scoreboard changed without a test/);
  const withTest = triage({ files: ['docs/PARITY.md', 'tests/parity.test.ts'], body: filled, association: 'NONE' });
  assert.ok(!withTest.notes.join('\n').includes('scoreboard changed'));
});

test('triage: an empty template needs info, and many files get a note', () => {
  const t = triage({ files: ['README.md'], body: template, association: 'NONE' });
  assert.equal(t.needsInfo, true);
  assert.match(t.notes.join('\n'), /"What changed" part of the pull request template is empty/);
  const many = triage({ files: Array.from({ length: 41 }, (_, i) => `docs/d${i}.md`), body: filled, association: 'NONE' });
  assert.match(many.notes.join('\n'), /41 files/);
});

test('triage: the welcome is only for a first pull request', () => {
  for (const association of ['FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER']) assert.equal(triage({ files: ['README.md'], body: filled, association }).welcome, true, association);
  for (const association of ['CONTRIBUTOR', 'NONE', 'OWNER', 'MEMBER', 'COLLABORATOR', '']) assert.equal(triage({ files: ['README.md'], body: filled, association }).welcome, false, association);
});

test('comment: nothing to say gives null; otherwise the welcome and the notes', () => {
  const quiet = triage({ files: ['README.md'], body: filled, association: 'CONTRIBUTOR' });
  assert.equal(comment(quiet), null);

  const first = comment(triage({ files: ['README.md'], body: filled, association: 'FIRST_TIME_CONTRIBUTOR' }));
  assert.ok(first);
  assert.match(first, /Thanks for your first pull request/);
  assert.ok(!first.includes('automatic check'), 'no notes, no notes list');

  const noted = comment(triage({ files: ['src/core.ts'], body: template, association: 'NONE' }));
  assert.ok(noted);
  assert.ok(!noted.includes('Thanks for your first'));
  assert.match(noted, /^- The "What changed"/m);
  assert.match(noted, /^- The engine changed/m);
});

test('triage: file names in the notes are made safe to print', () => {
  const evil = 'scripts/`x` @everyone <img src=x> [link](http://e.com)\n.ts';
  const t = triage({ files: [evil, '.github/workflows/@octocat`.yml'], body: filled, association: 'NONE' });
  const text = comment(t)!;
  assert.ok(text);
  for (const raw of ['@everyone', '@octocat', '<img', '](', '\n.ts', '`x`']) assert.ok(!text.includes(raw), `${JSON.stringify(raw)} in:\n${text}`);
  // each name sits in exactly one pair of backticks
  const note = t.notes.find((n) => n.includes('run in CI'))!;
  assert.equal((note.match(/`/g) ?? []).length, 4, note);
});
