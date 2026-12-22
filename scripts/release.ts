// The steps of .github/workflows/release.yml: a draft release with a zip for each OS.
//
//   node scripts/release.ts plan --version V --commit SHA [--dry]   may this commit be released as V? (stops if not)
//   node scripts/release.ts sum DIR --out FILE                      SHA-256 of every zip in DIR, as `sha256sum` writes it
//   node scripts/release.ts texts --version V --commit SHA --sums DIR --out DIR   SHA256SUMS.txt and notes.md
//   node scripts/release.ts draft --version V --commit SHA --dir DIR --texts DIR  the draft on GitHub
//
// `draft` is the only one that writes to GitHub. It reads back every file it sent and compares
// the SHA-256; when anything goes wrong it deletes the draft it made. It never publishes, never
// touches a release or a draft that was there before, and pushes no tag (GitHub makes the tag
// when a person publishes the draft).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The runners' own platforms: ubuntu-latest, macos-latest, windows-latest. Only what a runner started is released. */
export const RELEASE_PLATFORMS = ['linux-x64', 'darwin-arm64', 'win32-x64'];

/** The zips of a release, in the order of its table. */
export const releaseZips = (version: string): string[] => RELEASE_PLATFORMS.flatMap((p) => [`kiln-${version}-${p}.zip`, `kiln-${version}-${p}-engine.zip`]);

/** A `## ` section of the changelog (its heading starts with `name`), without the heading. */
export function changelogSection(text: string, name: string): string | undefined {
  const parts = text.replace(/\r\n/g, '\n').split(/^## /m).slice(1);
  const part = parts.find((p) => { const head = p.split('\n', 1)[0].trim(); return head === name || head.startsWith(`${name} `); });
  return part === undefined ? undefined : part.slice(part.split('\n', 1)[0].length).trim();
}

/** Links to files of the repository, made to work on the release page: at the released commit. */
export const absoluteLinks = (md: string, repo: string, commit: string): string =>
  md.replace(/\]\((?![a-z][a-z0-9+.-]*:|#)(?:\.\/)?([^)\s]+)\)/gi, (_, path) => `](https://github.com/${repo}/blob/${commit}/${path})`);

/** `sha256sum` lines as a map from file name to hash; anything else in the text stops it. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/).filter(Boolean)) {
    const m = /^([0-9a-f]{64}) [ *]([\w.-]+)$/.exec(line);
    if (!m) throw new Error(`not a SHA-256 line: ${line}`);
    if (out.has(m[2])) throw new Error(`${m[2]} is listed twice`);
    out.set(m[2], m[1]);
  }
  return out;
}

/** Exactly the zips of this version: one missing or one too many stops the release. */
export function sameZips(names: Iterable<string>, version: string): void {
  const have = [...names].sort(), want = releaseZips(version).sort();
  const missing = want.filter((n) => !have.includes(n)), extra = have.filter((n) => !want.includes(n));
  if (missing.length || extra.length) throw new Error(`the zips are not the release's:${missing.length ? ` missing ${missing.join(' ')}` : ''}${extra.length ? ` unexpected ${extra.join(' ')}` : ''}`);
}

/** The text of the release: which zip, that nothing is signed, and the changelog as of the commit. */
export function notes(changelog: string, version: string, repo: string, commit: string): string {
  const section = changelogSection(changelog, `v${version}`);
  if (!section) throw new Error(`CHANGELOG.md has no "## v${version}" section`);
  // What was written after that section is in these zips too, so it is said.
  const later = changelogSection(changelog, 'Unreleased');
  const os: Record<string, string> = { 'linux-x64': 'Linux (x64)', 'darwin-arm64': 'macOS (Apple silicon)', 'win32-x64': 'Windows (x64)' };
  return [
    'Unzip and run: Node is inside, nothing else to install. The `-engine` zips also carry Electron, so `kiln look` and `kiln trial` draw without Chrome or Edge.',
    '',
    '| | Kiln and Node | with the drawing engine |',
    '|---|---|---|',
    ...RELEASE_PLATFORMS.map((p) => `| ${os[p]} | \`kiln-${version}-${p}.zip\` | \`kiln-${version}-${p}-engine.zip\` |`),
    '',
    '**Kiln is not signed.** The first start may be stopped by macOS or Windows; `README.txt` in each zip says how to go on. `SHA256SUMS.txt` has the SHA-256 of every zip. The licences of everything inside are listed in `lib/THIRD-PARTY.md`.',
    '',
    `Built from ${commit}. Each zip was unpacked and run on its own OS before it was attached.`,
    '',
    ...(later ? [`## Written after the v${version} entry (in this release; newer where the two differ)`, '', absoluteLinks(later, repo, commit), ''] : []),
    `## v${version}`, '', absoluteLinks(section, repo, commit), '',
  ].join('\n');
}

const API = { api: process.env.GITHUB_API_URL ?? 'https://api.github.com', token: process.env.GH_TOKEN ?? '' };
type Api = typeof API;

async function call(api: Api, method: string, url: string, body?: unknown, raw?: Buffer): Promise<{ status: number; json: any }> {
  const res = await fetch(url.startsWith('http') ? url : api.api + url, {
    method,
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', authorization: `Bearer ${api.token}`, ...(raw ? { 'content-type': 'application/octet-stream' } : {}) },
    body: raw ? new Uint8Array(raw) : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = { message: text.slice(0, 300) }; }
  return { status: res.status, json };
}

/** Stops when `tag` is already a release, a draft (seen only by a token that may write) or a git tag. */
export async function unused(api: Api, repo: string, tag: string): Promise<void> {
  // Not found is the one good answer; no access or a failing server must not read as "free".
  for (const [what, path] of [['release', `releases/tags/${tag}`], ['git tag', `git/ref/tags/${tag}`]]) {
    const r = await call(api, 'GET', `/repos/${repo}/${path}`);
    if (r.status === 200) throw new Error(`there is already a ${what} ${tag}; it is not overwritten`);
    if (r.status !== 404) throw new Error(`asking for the ${what} ${tag}: ${r.status} ${r.json?.message ?? ''}`);
  }
  for (let page = 1; ; page++) {
    const r = await call(api, 'GET', `/repos/${repo}/releases?per_page=100&page=${page}`);
    if (r.status !== 200) throw new Error(`listing the releases: ${r.status} ${r.json?.message ?? ''}`);
    const old = r.json.find((x: any) => x.tag_name === tag);
    if (old) throw new Error(`there is already a ${old.draft ? 'draft' : 'release'} ${tag} (${old.html_url}); ${old.draft ? 'delete it first to make a new one' : 'it is not overwritten'}`);
    if (r.json.length < 100) return;
  }
}

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** Make the draft and attach every file; on any failure the draft it made is deleted. */
export async function draft(api: Api, repo: string, r: { version: string; commit: string; dir: string; texts: string }): Promise<string> {
  const tag = `v${r.version}`;
  const sums = parseSums(readFileSync(join(r.texts, 'SHA256SUMS.txt'), 'utf8'));
  sameZips(sums.keys(), r.version);
  sameZips(readdirSync(r.dir), r.version);
  for (const [name, want] of sums) {
    const got = sha256(readFileSync(join(r.dir, name)));
    if (got !== want) throw new Error(`${name} is not the zip that was checked: SHA-256 ${got}, checked ${want}`);
  }
  await unused(api, repo, tag);
  const made = await call(api, 'POST', `/repos/${repo}/releases`, { tag_name: tag, target_commitish: r.commit, name: `Kiln ${tag}`, body: readFileSync(join(r.texts, 'notes.md'), 'utf8'), draft: true, prerelease: false });
  if (made.status !== 201) throw new Error(`making the draft: ${made.status} ${made.json?.message ?? ''}`);
  const { id, html_url: page, upload_url: upload } = made.json;
  try {
    for (const name of [...releaseZips(r.version), 'SHA256SUMS.txt']) {
      const bytes = readFileSync(join(name.endsWith('.zip') ? r.dir : r.texts, name));
      const up = await call(api, 'POST', `${upload.replace(/\{.*$/, '')}?name=${encodeURIComponent(name)}`, undefined, bytes);
      if (up.status !== 201) throw new Error(`attaching ${name}: ${up.status} ${up.json?.message ?? ''}`);
      // Read back what GitHub holds: those bytes are what a person downloads.
      const back = await fetch(up.json.url, { headers: { accept: 'application/octet-stream', authorization: `Bearer ${api.token}` } });
      if (!back.ok) throw new Error(`reading ${name} back: ${back.status}`);
      const got = sha256(new Uint8Array(await back.arrayBuffer())), want = sha256(bytes);
      if (got !== want) throw new Error(`${name} came back different: SHA-256 ${got}, sent ${want}`);
      console.log(`ok attached ${name} bytes=${bytes.length} sha256=${got}`);
    }
  } catch (e) {
    const gone = await call(api, 'DELETE', `/repos/${repo}/releases/${id}`).catch((x) => ({ status: String(x) }));
    throw new Error(`${(e as Error).message} (the draft was ${gone.status === 204 ? 'deleted' : `NOT deleted: ${gone.status}, delete it by hand: ${page}`})`);
  }
  return page;
}

async function main(argv: string[]): Promise<void> {
  const flag = (n: string): string => { const v = argv[argv.indexOf(n) + 1]; if (!argv.includes(n) || !v || v.startsWith('--')) throw new Error(`${argv[0]} needs ${n}`); return v; };
  const repo = process.env.GITHUB_REPOSITORY ?? 'SeoJunLee-code/kiln';
  const git = (...a: string[]): string => execFileSync('git', a, { encoding: 'utf8' }).trim();
  if (argv[0] === 'plan') {
    const version = flag('--version'), commit = flag('--commit'), dry = argv.includes('--dry');
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`'${version}' is not a version like 0.1.0 (no leading v)`);
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`'${commit}' is not a full commit id (40 hex digits)`);
    if (git('rev-parse', 'HEAD') !== commit) throw new Error(`the checkout is not at ${commit}`);
    const own = JSON.parse(readFileSync('package.json', 'utf8')).version;
    if (own !== version) throw new Error(`package.json at ${commit} says ${own}, not ${version}`);
    let onMain = true;
    try { git('merge-base', '--is-ancestor', commit, 'origin/main'); } catch { onMain = false; }
    if (!onMain && !dry) throw new Error(`${commit} is not on main`);
    notes(readFileSync('CHANGELOG.md', 'utf8'), version, repo, commit);
    await unused(API, repo, `v${version}`);
    console.log(`ok plan v${version} at ${commit}${onMain ? '' : ' (not on main: dry run only)'}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `commit=${commit}\nversion=${version}\n`);
  } else if (argv[0] === 'sum') {
    const names = readdirSync(argv[1]).filter((n) => n.endsWith('.zip')).sort();
    if (!names.length) throw new Error(`no zip in ${argv[1]}`);
    const text = names.map((n) => `${sha256(readFileSync(join(argv[1], n)))}  ${n}\n`).join('');
    writeFileSync(flag('--out'), text);
    process.stdout.write(text);
  } else if (argv[0] === 'texts') {
    const version = flag('--version'), dir = flag('--sums'), out = flag('--out');
    const all = parseSums(readdirSync(dir).sort().map((n) => readFileSync(join(dir, n), 'utf8')).join(''));
    sameZips(all.keys(), version);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'SHA256SUMS.txt'), releaseZips(version).map((n) => `${all.get(n)}  ${n}\n`).join(''));
    writeFileSync(join(out, 'notes.md'), notes(readFileSync('CHANGELOG.md', 'utf8'), version, repo, flag('--commit')));
    console.log(`ok texts zips=${all.size}`);
  } else if (argv[0] === 'draft') {
    console.log(`ok draft ${await draft(API, repo, { version: flag('--version'), commit: flag('--commit'), dir: flag('--dir'), texts: flag('--texts') })}`);
  } else throw new Error('usage: node scripts/release.ts plan | sum | texts | draft (see the top of the file)');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.log(`E release: ${e.message}`); process.exitCode = 1; });
}
