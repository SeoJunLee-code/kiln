// The gallery bot merges a pull request nobody has read, so its two gates are checked here:
// `validateEntry` (what one entry may hold) and `decide` (what a pull request may touch).
// Nothing here calls `gh` or the network: `decide` reads files through the functions it is given.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decide, loadEntries, MAX_BYTES, review, validateEntry, type GalleryIo, type PrFile } from '../scripts/gallery.ts';

const FILE = 'gallery/entries/dodge.json';
const good = () => ({
  title: 'Dodge the Creeps',
  github: 'alice',
  repo: 'https://github.com/alice/dodge',
  url: 'https://alice.github.io/dodge/',
  description: 'A one-button dodging game.',
  edition: 'lite',
  added: '2026-12-04',
});
const bad = (patch: Record<string, unknown>, file = FILE) => validateEntry({ ...good(), ...patch }, file);

test('validateEntry: a good entry has no problems', () => {
  assert.deepEqual(validateEntry(good(), FILE), []);
  assert.deepEqual(bad({ edition: 'standard', url: 'https://alice.itch.io/dodge' }), []);
  for (const url of ['https://dodge.pages.dev/', 'https://dodge.netlify.app/', 'https://dodge.vercel.app/']) assert.deepEqual(bad({ url }), [], url);
  assert.deepEqual(bad({ github: 'Alice' }), [], 'the owner match ignores case');
});

test('validateEntry: keys must be exactly the seven', () => {
  assert.match(bad({ extra: 'x' }).join('\n'), /unknown key "extra"/);
  const missing: Record<string, unknown> = good();
  delete missing.description;
  assert.match(validateEntry(missing, FILE).join('\n'), /missing key "description"/);
  assert.notDeepEqual(validateEntry([good()], FILE), []);
  assert.notDeepEqual(validateEntry(null, FILE), []);
  assert.notDeepEqual(validateEntry('text', FILE), []);
});

test('validateEntry: plain text only', () => {
  assert.match(bad({ title: '<b>Dodge</b>' }).join('\n'), /^title:/m);
  assert.match(bad({ title: 'a > b' }).join('\n'), /^title:/m);
  assert.match(bad({ description: 'line\nbreak' }).join('\n'), /^description:/m);
  assert.match(bad({ title: '' }).join('\n'), /^title:/m);
  assert.match(bad({ title: ' padded' }).join('\n'), /^title:/m);
  assert.match(bad({ title: 'x'.repeat(61) }).join('\n'), /^title:/m);
  assert.match(bad({ description: 'x'.repeat(201) }).join('\n'), /^description:/m);
  assert.match(bad({ title: 7 }).join('\n'), /^title:/m);
});

test('validateEntry: the repository belongs to the named GitHub user', () => {
  assert.match(bad({ repo: 'https://github.com/mallory/dodge' }).join('\n'), /^repo: must be a repository of the GitHub user/m);
  assert.match(bad({ repo: 'http://github.com/alice/dodge' }).join('\n'), /^repo:/m);
  assert.match(bad({ repo: 'https://gitlab.com/alice/dodge' }).join('\n'), /^repo:/m);
  assert.match(bad({ repo: 'https://github.com/alice/dodge/tree/main' }).join('\n'), /^repo:/m);
  assert.match(bad({ github: 'not a name' }).join('\n'), /^github:/m);
});

test('validateEntry: the play link is https on an allowed host, no credentials, no port', () => {
  const urls = [
    'https://example.com/dodge', // host not allowed
    'https://alice.github.io.evil.com/', // allowed name as a prefix only
    'https://evilgithub.io/', // not a subdomain
    'http://alice.github.io/dodge/', // not https
    'https://alice:secret@alice.github.io/', // credentials
    'https://alice@alice.github.io/', // user name only
    'https://alice.github.io:8443/dodge/', // port
    'javascript:alert(1)',
    'not a url',
  ];
  for (const url of urls) assert.match(bad({ url }).join('\n'), /^url:/m, url);
});

test('validateEntry: edition and date', () => {
  for (const edition of ['ultra', 'Lite', '', 1]) assert.match(bad({ edition }).join('\n'), /^edition:/m, String(edition));
  for (const added of ['2026-02-30', '2026-13-01', '2026-1-01', '04-12-2026', '2026-12-04T00:00:00Z', 20261204]) {
    assert.match(bad({ added }).join('\n'), /^added:/m, String(added));
  }
  assert.deepEqual(bad({ added: '2024-02-29' }), [], 'a leap day is a real date');
});

test('validateEntry: the file name', () => {
  for (const file of ['gallery/entries/Dodge.json', 'gallery/entries/-dodge.json', 'gallery/entries/d.json', 'gallery/entries/dodge.JSON', 'gallery/entries/a/b.json', 'gallery/entries/dodge game.json', 'gallery/dodge.json', `gallery/entries/${'a'.repeat(41)}.json`]) {
    assert.match(bad({}, file).join('\n'), /file name/, file);
  }
  assert.deepEqual(bad({}, 'gallery/entries/my-game-2.json'), []);
});

// ---- decide: what a pull request may touch ----

const json = (patch: Record<string, unknown> = {}) => JSON.stringify({ ...good(), ...patch }, null, 2);
const run = (files: PrFile[], head: Record<string, string>, base: Record<string, string> = {}, author = 'alice') =>
  decide({ author, files, readHead: (p) => head[p] ?? null, readBase: (p) => base[p] ?? null });

test('decide: a valid entry added by its author is merged', () => {
  const v = run([{ filename: FILE, status: 'added' }], { [FILE]: json() });
  assert.deepEqual(v, { ok: true, reasons: [] });
  const two = run(
    [
      { filename: FILE, status: 'added' },
      { filename: 'gallery/entries/maze.json', status: 'added' },
    ],
    { [FILE]: json(), 'gallery/entries/maze.json': json({ title: 'Maze' }) },
  );
  assert.equal(two.ok, true, two.reasons.join('; '));
  assert.equal(run([{ filename: FILE, status: 'added' }], { [FILE]: json() }, {}, 'ALICE').ok, true, 'author compared without case');
});

test('decide: an entry naming someone else is not merged', () => {
  const v = run([{ filename: FILE, status: 'added' }], { [FILE]: json() }, {}, 'mallory');
  assert.equal(v.ok, false);
  assert.match(v.reasons.join('\n'), /"github" is alice but the pull request is from mallory/);
});

test('decide: more than five files, or nothing, waits for a maintainer', () => {
  const files = Array.from({ length: 6 }, (_, i) => ({ filename: `gallery/entries/game-${i}.json`, status: 'added' }));
  const head = Object.fromEntries(files.map((f) => [f.filename, json()]));
  const v = run(files, head);
  assert.equal(v.ok, false);
  assert.match(v.reasons.join('\n'), /more than 5 files/);
  assert.equal(run([], {}).ok, false);
});

test('decide: a file outside the entries is not merged, even next to a good entry', () => {
  for (const filename of ['.github/workflows/x.yml', 'package.json', 'gallery/README.md', 'gallery/entries/x.js', 'scripts/gallery.ts']) {
    const v = run(
      [
        { filename: FILE, status: 'added' },
        { filename, status: 'added' },
      ],
      { [FILE]: json(), [filename]: '{}' },
    );
    assert.equal(v.ok, false, filename);
    assert.match(v.reasons.join('\n'), /is not a gallery entry/, filename);
  }
});

test('decide: removed and renamed files are not merged', () => {
  for (const status of ['removed', 'renamed', 'copied', 'changed']) {
    const v = run([{ filename: FILE, status }], { [FILE]: json() }, { [FILE]: json() });
    assert.equal(v.ok, false, status);
    assert.match(v.reasons.join('\n'), /is not an add or a change/, status);
  }
});

test('decide: unreadable, invalid JSON, oversize or invalid entries are not merged', () => {
  const add = [{ filename: FILE, status: 'added' }];
  assert.match(run(add, {}).reasons.join('\n'), /could not be read/);
  assert.match(run(add, { [FILE]: '{"title": ' }).reasons.join('\n'), /is not valid JSON/);
  const big = json({ description: 'x'.repeat(200) }) + ' '.repeat(MAX_BYTES);
  assert.match(run(add, { [FILE]: big }).reasons.join('\n'), /larger than 2000 bytes/);
  const v = run(add, { [FILE]: json({ url: 'http://alice.github.io/' }) });
  assert.equal(v.ok, false);
  assert.match(v.reasons.join('\n'), /url:/);
});

test('decide: a change is merged only to an entry that was already the author’s', () => {
  const mod = [{ filename: FILE, status: 'modified' }];
  const own = run(mod, { [FILE]: json({ title: 'Dodge 2' }) }, { [FILE]: json() });
  assert.deepEqual(own, { ok: true, reasons: [] });

  // mallory rewrites bob's entry to name herself: the head is valid and hers, the base is not.
  const bobs = json({ github: 'bob', repo: 'https://github.com/bob/dodge' });
  const theft = run(mod, { [FILE]: json({ github: 'mallory', repo: 'https://github.com/mallory/dodge' }) }, { [FILE]: bobs }, 'mallory');
  assert.equal(theft.ok, false);
  assert.match(theft.reasons.join('\n'), /you can only change an entry that is yours/);

  // a base that cannot be read or parsed is not taken as the author's
  assert.equal(run(mod, { [FILE]: json() }, {}).ok, false);
  assert.equal(run(mod, { [FILE]: json() }, { [FILE]: 'not json' }).ok, false);
});

test('decide: file names in the reasons are made printable', () => {
  const v = run([{ filename: 'docs/`@everyone` x.md', status: 'added' }], {});
  assert.equal(v.ok, false);
  const text = v.reasons.join('\n');
  assert.ok(!text.includes('@everyone'), text);
  assert.equal((text.match(/`/g) ?? []).length, 2, text);
});

// ---- loadEntries: what the site shows ----

test('loadEntries: the gallery folder in the repository has no problems', () => {
  const { entries, problems } = loadEntries();
  assert.deepEqual(problems, []);
  for (const e of entries) assert.deepEqual(validateEntry(e, 'gallery/entries/x-check.json'), []);
});

test('loadEntries: valid entries newest first, bad files reported and left out', () => {
  const root = mkdtempSync(join(tmpdir(), 'kiln-gallery-'));
  try {
    const dir = join(root, 'gallery/entries');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'old.json'), json({ title: 'Old', added: '2026-01-01' }));
    writeFileSync(join(dir, 'new.json'), json({ title: 'New', added: '2026-12-01' }));
    writeFileSync(join(dir, 'broken.json'), '{');
    writeFileSync(join(dir, 'evil.json'), json({ title: '<script>' }));
    writeFileSync(join(dir, 'notes.txt'), 'ignored');
    const { entries, problems } = loadEntries(root + '/');
    assert.deepEqual(
      entries.map((e) => e.title),
      ['New', 'Old'],
    );
    assert.equal(problems.length, 2);
    assert.match(problems.join('\n'), /^broken\.json:/m);
    assert.match(problems.join('\n'), /^evil\.json: title:/m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// `review`: what the bot does with a pull request as GitHub describes it. The reads are fakes that
// keep a log, so that the test sees which commit the files were taken from.
const REPO = 'owner/kiln';
const prOf = (patch: Record<string, unknown> = {}): any => ({
  state: 'open', draft: false, user: { login: 'alice' },
  base: { ref: 'main', sha: 'base1', repo: { default_branch: 'main' } },
  head: { sha: 'head1', repo: { full_name: 'alice/kiln' } },
  ...patch,
});
function ioOf(files: PrFile[], head: Record<string, string>): GalleryIo & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    json: (path) => {
      asked.push(path);
      // Anything but the comparison of the two commits would be the wrong list of files.
      if (path !== `repos/${REPO}/compare/base1...head1`) return { files: [{ filename: 'scripts/gallery.ts', status: 'modified' }] };
      return { files };
    },
    raw: (repo, path, ref) => {
      asked.push(`${repo} ${path} @${ref}`);
      return repo === 'alice/kiln' && ref === 'head1' ? head[path] ?? null : null;
    },
  };
}

test('review: the files are those of the comparison of the two commits, read at the head commit', () => {
  const io = ioOf([{ filename: FILE, status: 'added' }], { [FILE]: JSON.stringify(good()) });
  const v = review(REPO, prOf(), io);
  assert.deepEqual([v.action, v.comment], ['eligible', false], v.reasons.join('; '));
  assert.deepEqual(io.asked, [`repos/${REPO}/compare/base1...head1`, `alice/kiln ${FILE} @head1`]);
});

test('review: a pull request into another branch is left to a maintainer, without reading its files or commenting', () => {
  const io = ioOf([{ filename: FILE, status: 'added' }], { [FILE]: JSON.stringify(good()) });
  const v = review(REPO, prOf({ base: { ref: 'gh-pages', sha: 'base1', repo: { default_branch: 'main' } } }), io);
  assert.deepEqual([v.action, v.comment], ['manual', false]);
  assert.match(v.reasons.join('\n'), /does not target the default branch/);
  assert.deepEqual(io.asked, []);
});

test('review: closed and draft pull requests are skipped; a bad entry is commented on', () => {
  const io = ioOf([{ filename: FILE, status: 'added' }], { [FILE]: JSON.stringify(good()) });
  assert.equal(review(REPO, prOf({ state: 'closed' }), io).action, 'skip');
  assert.equal(review(REPO, prOf({ draft: true }), io).action, 'skip');
  assert.deepEqual(io.asked, []);
  const v = review(REPO, prOf({ user: { login: 'mallory' } }), io);
  assert.deepEqual([v.action, v.comment], ['manual', true]);
  assert.match(v.reasons.join('\n'), /pull request is from mallory/);
});
