// The changelog lines of the pull requests merged since the last release, put into CHANGELOG.md. Pull requests do
// not touch that file themselves (every open one conflicted on it, and each conflict ran CI from the start again):
// they write their lines under "## Changelog" in the body, and this gathers them before a release.
//
//   node scripts/changelog.ts [--since REF] [--to REF] [--write]
//
// --since: the last tag v*, unless given. --to: origin/main. Without --write it prints what it would add. A pull
// request already named "(#N)" in CHANGELOG.md is passed over, so it can be run again. Those with no such section
// are listed: someone has to look at them ("none" in the section says there is nothing to tell).
//
// A body is text that anyone may have written. It is only ever copied, line by line, as list items: nothing in it
// is run, no heading or HTML of it reaches the file, and an @name in it calls nobody.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The lines under "## Changelog" of a body as list items, [] for "none", or undefined when there is no such section or it is empty. */
export function entries(body: string): string[] | undefined {
  const text = body.replace(/\r\n?/g, '\n').replace(/<!--[^]*?(?:-->|$)/g, '');
  const m = /^##[ \t]+changelog[ \t]*$/im.exec(text);
  if (!m) return undefined;
  const lines = text.slice(m.index + m[0].length).split(/^#{1,6}\s/m)[0].split(/^🤖|^---\s*$/m)[0].split('\n');
  const out: string[] = [];
  for (const raw of lines) {
    // Control characters out; outside `code`, tags are shown and not made and nobody is called.
    const line = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '')
      .split(/(`[^`]+`)/).map((s, i) => (i % 2 ? s : s.replace(/<(?=[a-z/!])/gi, '&lt;').replace(/(^|[^\w/.])@(?=[a-z\d])/gi, '$1'))).join('').replace(/ {2,}/g, ' ').trim();
    if (!line) continue;
    const item = /^[-*]\s+(.*)$/.exec(line);
    // A line that is no item goes on with the one before it.
    if (item || !out.length) out.push(item ? item[1] : line);
    else out[out.length - 1] += ` ${line}`;
  }
  const said = out.filter((l) => l !== '-' && l !== '');
  if (!said.length) return undefined;
  return said.length === 1 && /^(none|n\/a|없음)\.?$/i.test(said[0]) ? [] : said;
}

/** The numbers of the squash-merged pull requests in a list of commit subjects, in its order. */
export const numbers = (subjects: string[]): number[] => [...new Set(subjects.map((s) => /\(#(\d+)\)$/.exec(s.trim())?.[1]).filter((n) => n !== undefined).map(Number))];

/** The changelog with the items at the top of "## Unreleased", each ending in its pull request's number. */
export function insert(changelog: string, items: { number: number; lines: string[] }[]): string {
  const at = /^## Unreleased[ \t]*\n+/m.exec(changelog);
  if (!at) throw new Error('CHANGELOG.md has no "## Unreleased"');
  const text = items.flatMap((p) => p.lines.map((l) => `- ${l.includes(`(#${p.number})`) ? l : `${l} (#${p.number})`}\n`)).join('');
  return changelog.slice(0, at.index) + '## Unreleased\n\n' + text + changelog.slice(at.index + at[0].length);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), flag = (n: string): string | undefined => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
  const sh = (cmd: string, ...a: string[]): string => execFileSync(cmd, a, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const file = fileURLToPath(new URL('../CHANGELOG.md', import.meta.url)), to = flag('--to') ?? 'origin/main';
  let since = flag('--since');
  if (!since) try { since = sh('git', 'describe', '--tags', '--abbrev=0', '--match', 'v*', to); } catch { console.log('E changelog: no tag v* yet (hint: --since COMMIT, the last one whose lines are in CHANGELOG.md)'); process.exit(2); }
  // Oldest merge last, as the file reads: the newest on top.
  const merged = numbers(sh('git', 'log', '--first-parent', '--format=%s', `${since}..${to}`).split('\n'));
  const now = readFileSync(file, 'utf8').replaceAll('\r\n', '\n'), items: { number: number; lines: string[] }[] = [], silent: string[] = [];
  let nothing = 0, there = 0;
  for (const n of merged) {
    if (now.includes(`(#${n})`)) { there++; continue; }
    const pr = JSON.parse(sh('gh', 'api', `repos/${process.env.GITHUB_REPOSITORY ?? 'SeoJunLee-code/kiln'}/pulls/${n}`)) as { title: string; body: string | null };
    const lines = entries(pr.body ?? '');
    if (!lines) silent.push(`#${n} ${pr.title.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 100)}`);
    else if (lines.length) items.push({ number: n, lines });
    else nothing++;
  }
  if (argv.includes('--write') && items.length) writeFileSync(file, insert(now, items));
  for (const i of items) for (const l of i.lines) console.log(`+ #${i.number} ${l.slice(0, 140)}`);
  for (const s of silent) console.log(`W no "## Changelog" in ${s}`);
  console.log(`ok changelog ${since}..${to}: merged=${merged.length} added=${items.length} nothing-to-tell=${nothing} already-there=${there} without-section=${silent.length}${argv.includes('--write') ? '' : ' (not written: --write)'}`);
}
