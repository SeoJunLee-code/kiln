// How often a merged pull request is taken back: of the squash merges on main (a subject that ends
// in "(#N)"), the share that a later commit reverts (subject `Revert "..."` quoting its subject, with or
// without its PR number). A check on the automatic-merge rule (CLAUDE.md "PR"): if this rate climbs, the
// pass conditions are not catching what they should.
//
//   node scripts/reverts.ts [--ref origin/main] [--since 2026-12-18] [--json]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export interface Rate { merges: number; reverted: string[]; rate: number }

/** Subjects newest first or in any order; reverts are matched by the quoted subject or by (#N). */
export function rate(subjects: string[]): Rate {
  const merges = subjects.filter((s) => /\(#\d+\)\s*$/.test(s) && !/^Revert\b/i.test(s));
  const reverts = subjects.filter((s) => /^Revert\b/i.test(s));
  const quoted = new Set(reverts.map((r) => /^Revert\s+"(.*)"/i.exec(r)?.[1]).filter((x): x is string => !!x));
  // A revert's own (#N) is the revert PR's number; only the subject or number inside the quotes names the reverted one.
  const quotedNumbers = new Set([...quoted].flatMap((q) => [...q.matchAll(/\(#(\d+)\)/g)].map((m) => m[1])));
  const reverted = merges.filter((m) => quoted.has(m) || quoted.has(m.replace(/\s*\(#\d+\)\s*$/, '')) || quotedNumbers.has(/\(#(\d+)\)\s*$/.exec(m)![1]));
  return { merges: merges.length, reverted, rate: merges.length ? reverted.length / merges.length : 0 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const flag = (k: string): string | undefined => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const args = ['log', flag('--ref') ?? 'origin/main', '--first-parent', '--format=%s'];
  if (flag('--since')) args.push(`--since=${flag('--since')}`);
  const log = spawnSync('git', args, { encoding: 'utf8' });
  if (log.status !== 0) { console.log(`E R001 git log failed: ${log.stderr.trim()} (hint: git fetch origin main)`); process.exit(2); }
  const r = rate(log.stdout.split('\n').filter(Boolean));
  if (argv.includes('--json')) console.log(JSON.stringify(r));
  else {
    for (const s of r.reverted) console.log(`reverted: ${s}`);
    if (spawnSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).stdout.trim() === 'true') console.log('W R002 shallow clone: only the history fetched is counted (hint: git fetch --unshallow origin main)');
    console.log(`ok ${r.reverted.length} of ${r.merges} squash merges reverted (${(100 * r.rate).toFixed(1)}%)`);
  }
}
