// A pull request says, before the work, what makes it pass (CLAUDE.md "PR", 2026-12-18): its body
// has a "## Pass conditions" (or "## 통과 조건") section, and a PR that changes the site (website/)
// or a README lists a screenshot item and a link item in it. CI checks this, so a PR can be merged
// by the rule without anyone reading it first.
//
//   PR_BODY="..." node scripts/prbody.ts [--files FILE]   FILE: changed paths, one per line
//
// The body comes from the environment, never from the command line, so nothing in it runs.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HEADING = /^##\s+(pass conditions|통과 조건)\s*$/im;

/** The text of the pass-conditions section, or null when there is none. */
export function section(body: string): string | null {
  const m = HEADING.exec(body);
  if (!m) return null;
  const rest = body.slice(m.index + m[0].length);
  const next = /^##\s/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** Does the change touch what people see first: the site or a README? */
export const visible = (files: string[]): boolean => files.some((f) => f.startsWith('website/') || /^README(\.[a-z-]+)?\.md$/i.test(f));

/** What is missing from the body, given the changed files; empty when it passes. */
export function problems(body: string, files: string[]): string[] {
  const s = section(body ?? '');
  if (s === null) return ['E P001 the body has no "## Pass conditions" (or "## 통과 조건") section (hint: .github/pull_request_template.md)'];
  const items = s.split('\n').filter((l) => /^\s*[-*]\s/.test(l));
  if (!items.length) return ['E P002 the pass-conditions section has no items (hint: one "- " line per condition)'];
  if (!visible(files)) return [];
  const out: string[] = [];
  if (!items.some((l) => /screenshot|스크린숏|스크린샷/i.test(l))) out.push('E P003 the change touches website/ or a README: list a screenshot item (desktop and mobile) under Pass conditions');
  if (!items.some((l) => /\blink\b|링크/i.test(l))) out.push('E P004 the change touches website/ or a README: list a link item (where to see it) under Pass conditions');
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const f = argv.includes('--files') ? argv[argv.indexOf('--files') + 1] : undefined;
  const files = f && existsSync(f) ? readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const ps = problems(process.env.PR_BODY ?? '', files);
  for (const p of ps) console.log(p);
  console.log(ps.length ? `fail ${ps.length} problem(s)` : `ok pass conditions${visible(files) ? ' (with screenshot and link)' : ''}`);
  process.exitCode = ps.length ? 1 : 0;
}
