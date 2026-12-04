// Small helpers over the `gh` CLI for the scripts that run in GitHub Actions (triage, gallery,
// aireview, community). They read pull requests through the API only: nothing here checks out,
// installs or runs code from a pull request. Text from a pull request is data: it is compared
// and counted, never put in a command line or run.
import { execFileSync } from 'node:child_process';

export function gh(args: string[], input?: string): string {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, input, stdio: ['pipe', 'pipe', 'pipe'] });
}

export function ghJson<T = any>(args: string[]): T {
  return JSON.parse(gh(args)) as T;
}

/** All pages of a list endpoint, as one array (100 per page, at most `max` items). */
export function ghList<T = any>(path: string, max = 1000): T[] {
  const out: T[] = [];
  for (let page = 1; out.length < max; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const rows = ghJson<T[]>(['api', `${path}${sep}per_page=100&page=${page}`]);
    out.push(...rows);
    if (rows.length < 100) break;
  }
  return out.slice(0, max);
}

/** The repository the script works on: `--repo owner/name`, else $GITHUB_REPOSITORY. */
export function repoFrom(args: string[]): string {
  const at = args.indexOf('--repo');
  const repo = at >= 0 ? args[at + 1] : process.env.GITHUB_REPOSITORY;
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('give --repo owner/name or set GITHUB_REPOSITORY');
  return repo;
}

/** The pull request number after `--pr`. */
export function prFrom(args: string[]): number {
  const at = args.indexOf('--pr');
  const n = Number(at >= 0 ? args[at + 1] : '');
  if (!Number.isInteger(n) || n <= 0) throw new Error('give --pr <number>');
  return n;
}

/** One comment per marker on an issue or pull request: made the first time, edited after. */
export function stickyComment(repo: string, number: number, marker: string, body: string): void {
  const text = `${marker}\n${body}`;
  const mine = ghList<any>(`repos/${repo}/issues/${number}/comments`, 500).find(
    (c) => typeof c.body === 'string' && c.body.startsWith(marker) && c.user?.type === 'Bot',
  );
  if (mine) gh(['api', '-X', 'PATCH', `repos/${repo}/issues/comments/${mine.id}`, '-F', 'body=@-'], text);
  else gh(['api', '-X', 'POST', `repos/${repo}/issues/${number}/comments`, '-F', 'body=@-'], text);
}

/** Make sure a label exists (idempotent). */
export function ensureLabel(repo: string, name: string, color: string, description: string): void {
  try {
    gh(['api', '-X', 'POST', `repos/${repo}/labels`, '-f', `name=${name}`, '-f', `color=${color}`, '-f', `description=${description}`]);
  } catch {
    // already there (422) or not allowed: either way the label call after this decides
  }
}

/** A file name from a pull request, made safe to print inside backticks in a comment. */
export function printable(name: string): string {
  return name.replace(/[^\w./-]/g, '?').slice(0, 120);
}
