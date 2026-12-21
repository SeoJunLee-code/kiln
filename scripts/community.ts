// Counts what the project is judged by: people from outside who open issues and pull requests,
// pull requests of theirs that were merged, how long a person took to answer, and games in the
// gallery, and the ladder each outside person climbs: tried it, wrote in, sent a change, had one merged,
// came back. Numbers come from the GitHub API only; nothing is estimated.
//   node scripts/community.ts [--repo owner/name] [--out community.json]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ghJson, ghList, repoFrom } from './ghlib.ts';
import { loadEntries } from './gallery.ts';

export interface Community {
  repo: string;
  generated: string;
  stars: number;
  forks: number;
  people: number;
  issues: number;
  prs: number;
  prsMerged: number;
  prsOpen: number;
  gamesPublished: number;
  /** Median hours from an outside item's opening to a person's first answer; null: none answered yet. */
  firstAnswerHours: number | null;
  answered: number;
  /** People from outside at each step, counted once each; a step counts everyone who reached it or a later one. */
  ladder: Ladder;
  error?: string;
}

export interface Ladder {
  /** Forked the repository, or opened an issue or pull request. Clones are not readable with the
   *  token the page is built with, so this is a lower bound of the people who ran Kiln. */
  tried: number;
  /** Opened an issue or a pull request. */
  wrote: number;
  /** Opened a pull request. */
  sent: number;
  /** Had a pull request merged. */
  merged: number;
  /** Opened an issue or pull request after their first merged one. */
  returned: number;
}

export const LADDER_STEPS: { key: keyof Ladder; label: string }[] = [
  { key: 'tried', label: 'tried it (forked, or wrote in)' },
  { key: 'wrote', label: 'opened an issue or pull request' },
  { key: 'sent', label: 'sent a pull request' },
  { key: 'merged', label: 'had a pull request merged' },
  { key: 'returned', label: 'came back after a merge' },
];

const login = (u: any) => String(u?.login ?? '').toLowerCase();

/** Pure: outside items (issues and pull requests) and the logins of fork owners other than the repo's owner. */
export function ladder(outside: any[], forkOwners: string[]): Ladder {
  const wrote = new Set(outside.map((i) => login(i.user)));
  const sent = new Set(outside.filter((i) => i.pull_request).map((i) => login(i.user)));
  const firstMerge = new Map<string, number>();
  for (const i of outside) {
    const at = i.pull_request?.merged_at ? Date.parse(i.pull_request.merged_at) : NaN;
    if (Number.isNaN(at)) continue;
    const who = login(i.user);
    if (!firstMerge.has(who) || at < firstMerge.get(who)!) firstMerge.set(who, at);
  }
  const returned = new Set(outside.filter((i) => firstMerge.has(login(i.user)) && Date.parse(i.created_at) > firstMerge.get(login(i.user))!).map((i) => login(i.user)));
  const tried = new Set([...wrote, ...forkOwners.map((f) => f.toLowerCase())]);
  return { tried: tried.size, wrote: wrote.size, sent: sent.size, merged: firstMerge.size, returned: returned.size };
}

const INSIDE = ['OWNER', 'MEMBER', 'COLLABORATOR'];
const isBot = (u: any) => u?.type === 'Bot' || /\[bot\]$/.test(u?.login ?? '');
export const isOutside = (item: any) => !INSIDE.includes(item.author_association) && !isBot(item.user);

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Pure part: items from `repos/R/issues?state=all` (pull requests included), plus answer times. */
export function summarize(
  repo: string,
  items: any[],
  info: { stargazers_count?: number; forks_count?: number },
  answerHours: number[],
  gamesPublished: number,
  generated = new Date().toISOString(),
  forkOwners: string[] = [],
): Community {
  const outside = items.filter(isOutside);
  const prs = outside.filter((i) => i.pull_request);
  const people = new Set(outside.map((i) => String(i.user.login).toLowerCase()));
  const hours = median(answerHours);
  return {
    repo,
    generated,
    stars: info.stargazers_count ?? 0,
    forks: info.forks_count ?? 0,
    people: people.size,
    issues: outside.length - prs.length,
    prs: prs.length,
    prsMerged: prs.filter((i) => i.pull_request.merged_at).length,
    prsOpen: prs.filter((i) => i.state === 'open').length,
    gamesPublished,
    firstAnswerHours: hours === null ? null : Math.round(hours * 10) / 10,
    answered: answerHours.length,
    ladder: ladder(outside, forkOwners),
  };
}

function collect(repo: string): Community {
  const info = ghJson<any>(['api', `repos/${repo}`]);
  const items = ghList<any>(`repos/${repo}/issues?state=all`, 2000);
  const hours: number[] = [];
  for (const it of items.filter(isOutside).slice(0, 60)) {
    if (it.comments === 0) continue;
    const comments = ghList<any>(`repos/${repo}/issues/${it.number}/comments`, 30);
    const first = comments.find((c) => INSIDE.includes(c.author_association) && !isBot(c.user) && c.user.login !== it.user.login);
    if (first) hours.push((Date.parse(first.created_at) - Date.parse(it.created_at)) / 3600000);
  }
  const owner = login(info.owner);
  const forks = ghList<any>(`repos/${repo}/forks`, 1000)
    .map((f) => f.owner)
    .filter((u) => !isBot(u) && login(u) !== owner)
    .map(login);
  return summarize(repo, items, info, hours, loadEntries().entries.length, undefined, forks);
}

function main(): void {
  const args = process.argv.slice(2);
  const repo = repoFrom(args);
  let data: Community;
  try {
    data = collect(repo);
  } catch (e) {
    // the page still builds: it says the numbers could not be read
    data = { repo, generated: new Date().toISOString(), stars: 0, forks: 0, people: 0, issues: 0, prs: 0, prsMerged: 0, prsOpen: 0, gamesPublished: 0, firstAnswerHours: null, answered: 0, ladder: { tried: 0, wrote: 0, sent: 0, merged: 0, returned: 0 }, error: (e as Error).message.split('\n')[0] };
  }
  const text = `${JSON.stringify(data, null, 2)}\n`;
  const at = args.indexOf('--out');
  if (at >= 0) writeFileSync(args[at + 1], text);
  else process.stdout.write(text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
