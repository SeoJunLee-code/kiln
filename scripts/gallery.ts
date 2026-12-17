// The gallery of games made with Kiln: one JSON file per game in gallery/entries/.
//   node scripts/gallery.ts --check                     validate every entry in the folder
//   node scripts/gallery.ts --pr N [--repo o/r] [--merge|--report]   decide if a pull request may be merged by the bot
//
// A pull request is merged by the bot only when it is nothing but entries (at most five files,
// added, or changed by the person whose entry it already was) and every entry passes `validateEntry`.
// An entry holds only plain text, one https link to a place the author can be named from, and a
// link to the source on the author's own GitHub account, so a stranger cannot put a link on the
// site under someone else's name. Anything else waits for a maintainer.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gh, ghJson, printable, repoFrom, prFrom, stickyComment } from './ghlib.ts';

export const ENTRY_DIR = 'gallery/entries/';
export const KEYS = ['title', 'github', 'repo', 'url', 'description', 'edition', 'added'] as const;
/** Hosts a game may be played on: places where the page belongs to an account. */
export const PLAY_HOSTS = [/(^|\.)github\.io$/, /(^|\.)itch\.io$/, /\.pages\.dev$/, /\.netlify\.app$/, /\.vercel\.app$/];
export const MAX_FILES = 5;
export const MAX_BYTES = 2000;

export interface Entry {
  title: string;
  github: string;
  repo: string;
  url: string;
  description: string;
  edition: 'lite' | 'standard';
  added: string;
}

const plain = (s: unknown, max: number): s is string =>
  typeof s === 'string' && s.trim() === s && s.length >= 1 && s.length <= max && !/[<>\u0000-\u001f\u007f]/.test(s);

/** Every reason this file is not a valid entry (empty list: valid). */
export function validateEntry(obj: unknown, file: string): string[] {
  const bad: string[] = [];
  if (!/^gallery\/entries\/[a-z0-9][a-z0-9-]{1,39}\.json$/.test(file)) bad.push(`${printable(file)}: the file name must be gallery/entries/<a-z0-9 and dashes, 2 to 40 characters>.json`);
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return [...bad, 'the file must hold one JSON object'];
  const e = obj as Record<string, unknown>;
  for (const k of Object.keys(e)) if (!(KEYS as readonly string[]).includes(k)) bad.push(`unknown key "${printable(k)}"`);
  for (const k of KEYS) if (!(k in e)) bad.push(`missing key "${k}"`);
  if (bad.length) return bad;
  if (!plain(e.title, 60)) bad.push('title: plain text, 1 to 60 characters, no < or >');
  if (!plain(e.description, 200)) bad.push('description: plain text, 1 to 200 characters, no < or >');
  if (typeof e.github !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(e.github)) bad.push('github: your GitHub user name');
  const repo = typeof e.repo === 'string' ? /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]{1,100})$/.exec(e.repo) : null;
  if (!repo) bad.push('repo: https://github.com/<you>/<repository>');
  else if (typeof e.github === 'string' && repo[1].toLowerCase() !== e.github.toLowerCase()) bad.push('repo: must be a repository of the GitHub user named in "github"');
  let u: URL | null = null;
  try {
    u = new URL(String(e.url));
  } catch {
    // reported below
  }
  if (!u || u.protocol !== 'https:' || u.username || u.password || u.port || !PLAY_HOSTS.some((h) => h.test(u!.hostname))) {
    bad.push('url: https link on github.io, itch.io, pages.dev, netlify.app or vercel.app');
  }
  if (e.edition !== 'lite' && e.edition !== 'standard') bad.push('edition: "lite" or "standard"');
  const d = typeof e.added === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.added) ? new Date(`${e.added}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== e.added) bad.push('added: a real date, YYYY-MM-DD');
  return bad;
}

export interface PrFile {
  filename: string;
  status: string;
}

/** May the bot merge this pull request? `read*` return a file's text at the head/base, or null. */
export function decide(input: {
  author: string;
  files: PrFile[];
  readHead: (path: string) => string | null;
  readBase: (path: string) => string | null;
}): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const { author, files } = input;
  if (files.length === 0) return { ok: false, reasons: ['no files'] };
  if (files.length > MAX_FILES) return { ok: false, reasons: [`more than ${MAX_FILES} files: the bot only merges entries, a few at a time`] };
  for (const f of files) {
    const name = printable(f.filename);
    if (!f.filename.startsWith(ENTRY_DIR) || !f.filename.endsWith('.json')) {
      reasons.push(`\`${name}\` is not a gallery entry`);
      continue;
    }
    if (f.status !== 'added' && f.status !== 'modified') {
      reasons.push(`\`${name}\`: ${printable(f.status)} is not an add or a change`);
      continue;
    }
    const text = input.readHead(f.filename);
    if (text === null) {
      reasons.push(`\`${name}\` could not be read`);
      continue;
    }
    if (text.length > MAX_BYTES) {
      reasons.push(`\`${name}\` is larger than ${MAX_BYTES} bytes`);
      continue;
    }
    let obj: unknown;
    try {
      obj = JSON.parse(text);
    } catch {
      reasons.push(`\`${name}\` is not valid JSON`);
      continue;
    }
    for (const r of validateEntry(obj, f.filename)) reasons.push(`\`${name}\`: ${r}`);
    const who = (obj as Entry)?.github;
    if (typeof who === 'string' && who.toLowerCase() !== author.toLowerCase()) {
      reasons.push(`\`${name}\`: "github" is ${printable(who)} but the pull request is from ${printable(author)}`);
    }
    if (f.status === 'modified') {
      let before: any = null;
      try {
        before = JSON.parse(input.readBase(f.filename) ?? 'null');
      } catch {
        // judged below
      }
      if (typeof before?.github !== 'string' || before.github.toLowerCase() !== author.toLowerCase()) {
        reasons.push(`\`${name}\`: you can only change an entry that is yours`);
      }
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/** The valid entries on disk, newest first. Invalid files are reported in `problems`. */
export function loadEntries(root = fileURLToPath(new URL('../', import.meta.url))): { entries: Entry[]; problems: string[] } {
  const dir = root + ENTRY_DIR;
  const entries: Entry[] = [];
  const problems: string[] = [];
  if (!existsSync(dir)) return { entries, problems };
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    try {
      const obj = JSON.parse(readFileSync(dir + f, 'utf8'));
      const errs = validateEntry(obj, ENTRY_DIR + f);
      if (errs.length) problems.push(`${f}: ${errs.join('; ')}`);
      else entries.push(obj as Entry);
    } catch (e) {
      problems.push(`${f}: ${(e as Error).message}`);
    }
  }
  entries.sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title));
  return { entries, problems };
}

/** What `review` reads from GitHub: JSON from an API path, and a file's text at a commit (null when it cannot). */
export interface GalleryIo {
  json: (path: string) => any;
  raw: (repo: string, path: string, ref: string) => string | null;
}

/**
 * What the bot does with pull request `pr` (as `repos/R/pulls/N` gives it) in repository `repo`:
 * skip it (closed or a draft), leave it to a maintainer and say why, or merge it. `comment`: the
 * reasons are the author's to fix, so the bot tells them on the pull request.
 */
export function review(repo: string, pr: any, io: GalleryIo): { action: 'skip' | 'manual' | 'eligible'; reasons: string[]; comment: boolean } {
  if (pr.state !== 'open' || pr.draft) return { action: 'skip', reasons: ['pull request is closed or a draft'], comment: false };
  // Only into the default branch: a branch the site is not built from is not the gallery.
  if (pr.base.ref !== pr.base.repo.default_branch) return { action: 'manual', reasons: ['the pull request does not target the default branch'], comment: false };
  // The files of exactly the commit that gets merged. `pulls/N/files` follows the branch, so a
  // push and a push back between two calls could show one set of files and merge another.
  const files: PrFile[] = io.json(`repos/${repo}/compare/${pr.base.sha}...${pr.head.sha}`).files ?? [];
  const headRepo: string = pr.head.repo?.full_name ?? repo;
  const verdict = decide({
    author: pr.user.login,
    files,
    readHead: (p) => io.raw(headRepo, p, pr.head.sha),
    readBase: (p) => io.raw(repo, p, pr.base.sha),
  });
  return verdict.ok ? { action: 'eligible', reasons: [], comment: false } : { action: 'manual', reasons: verdict.reasons, comment: true };
}

function main(): number {
  const args = process.argv.slice(2);
  if (args.includes('--check')) {
    const { entries, problems } = loadEntries();
    for (const p of problems) console.log(`bad ${p}`);
    console.log(`${entries.length} entries, ${problems.length} problems`);
    return problems.length ? 1 : 0;
  }
  if (args.includes('--pr')) {
    const repo = repoFrom(args);
    const n = prFrom(args);
    const pr = ghJson<any>(['api', `repos/${repo}/pulls/${n}`]);
    const verdict = review(repo, pr, {
      json: (path) => ghJson<any>(['api', path]),
      raw: (r, path, ref) => {
        try {
          return gh(['api', '-H', 'Accept: application/vnd.github.raw', `repos/${r}/contents/${encodeURI(path)}?ref=${encodeURIComponent(ref)}`]);
        } catch {
          return null;
        }
      },
    });
    if (verdict.action !== 'eligible') {
      console.log(`${verdict.action}: ${verdict.reasons.join(' | ')}`);
      if (!verdict.comment || args.includes('--report')) return 0;
      stickyComment(
        repo,
        n,
        '<!-- kiln:gallery -->',
        `The bot did not merge this on its own:\n\n${verdict.reasons.map((r) => `- ${r}`).join('\n')}\n\nFix the entry and push again, or wait: a maintainer will read it. See \`gallery/README.md\`.`,
      );
      return 0;
    }
    console.log('eligible');
    if (args.includes('--merge')) {
      stickyComment(repo, n, '<!-- kiln:gallery -->', 'The entry passes the gallery check. Merging it. Thank you for publishing a game made with Kiln.');
      gh(['pr', 'merge', String(n), '--repo', repo, '--squash', '--match-head-commit', pr.head.sha]);
      console.log('merged');
    }
    return 0;
  }
  console.error('usage: node scripts/gallery.ts --check | --pr N [--repo o/r] [--merge|--report]');
  return 2;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main());
