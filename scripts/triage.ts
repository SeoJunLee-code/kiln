// Sorts a pull request when it opens or changes: labels by the folders it touches, a note for
// what a maintainer must read line by line, and what the template still lacks. One comment,
// edited on each push. It reads the pull request through the API; it never runs its code.
//   node scripts/triage.ts --pr N [--repo owner/name]
import { fileURLToPath } from 'node:url';
import { ensureLabel, gh, ghJson, ghList, printable, prFrom, repoFrom, stickyComment } from './ghlib.ts';

export const AREA = {
  'area/docs': 'Documentation only: markdown and docs/',
  'area/examples': 'Example scenes, inputs and hashes',
  'area/engine': 'The engine, the web player and the backends',
  'area/tests': 'Tests, benchmarks and scripts that check',
  'area/ci': 'Workflows and repository settings',
  'area/gallery': 'A game in the gallery',
} as const;
/** Paths that run in CI, at install time or as tools: read by a maintainer, never merged by a bot. */
const SENSITIVE = [/^\.github\//, /^\.claude\//, /^package(-lock)?\.json$/, /^backends\//, /^scripts\//, /^src\/launcher\.cjs$/, /^CODEOWNERS$/];

export interface TriageInput {
  files: string[];
  body: string;
  association: string;
}
export interface TriageOut {
  areas: string[];
  needsMaintainer: boolean;
  needsInfo: boolean;
  notes: string[];
  welcome: boolean;
}

export function areasOf(file: string): string[] {
  const a: string[] = [];
  if (/^gallery\//.test(file)) a.push('area/gallery');
  else if (/^\.github\//.test(file) || file === 'CODEOWNERS') a.push('area/ci');
  else if (/^(tests|bench|scripts)\//.test(file)) a.push('area/tests');
  else if (/^examples\//.test(file)) a.push('area/examples');
  else if (/^(src|web|backends)\//.test(file)) a.push('area/engine');
  else if (/\.md$/.test(file) || /^docs\//.test(file)) a.push('area/docs');
  return a;
}

/** The "What changed" section of the template is filled in. */
export function hasWhatChanged(body: string): boolean {
  const m = /##\s*What changed\s*\n([\s\S]*?)(?=\n##\s|$)/i.exec(body ?? '');
  if (!m) return false;
  return m[1].replace(/<!--[\s\S]*?-->/g, '').trim().length >= 10;
}

export function triage(input: TriageInput): TriageOut {
  const areas = [...new Set(input.files.flatMap(areasOf))].sort();
  const sensitive = input.files.filter((f) => SENSITIVE.some((r) => r.test(f)));
  const notes: string[] = [];
  const needsInfo = !hasWhatChanged(input.body);
  if (needsInfo) notes.push('The "What changed" part of the pull request template is empty: say in a sentence or two what is true now that was not before.');
  if (sensitive.length) {
    notes.push(
      `This changes files that run in CI, at install time or as tools (${sensitive.slice(0, 5).map((f) => `\`${printable(f)}\``).join(', ')}${sensitive.length > 5 ? ', ...' : ''}). A maintainer reads these line by line, so it can take longer.`,
    );
  }
  if (areas.includes('area/engine') && !areas.includes('area/tests')) {
    notes.push('The engine changed but no test did. A new or changed test that fails without your change is what lets this be merged: see CONTRIBUTING.md.');
  }
  if (input.files.includes('docs/PARITY.md') && !input.files.some((f) => f.startsWith('tests/'))) {
    notes.push('The scoreboard changed without a test. `tests/parity.test.ts` checks the counts: run it, and name the check a gated row relies on.');
  }
  if (input.files.length > 40) notes.push(`${input.files.length} files: one topic per pull request makes this faster to review. Consider splitting it.`);
  const welcome = ['FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER'].includes(input.association);
  return { areas, needsMaintainer: sensitive.length > 0, needsInfo, notes, welcome };
}

export function comment(t: TriageOut): string | null {
  if (!t.welcome && t.notes.length === 0) return null;
  const out: string[] = [];
  if (t.welcome) {
    out.push(
      'Thanks for your first pull request to Kiln.',
      '',
      'What happens next: CI will wait for a maintainer to approve its first run on a fork (a GitHub rule for new contributors), then runs the tests on Linux, macOS and Windows. You can run the same checks yourself: `npm test` and `node scripts/hashes.ts --check` (Node 24 or newer, and `CI=1` as root). `CONTRIBUTING.md` has the rest.',
      '',
    );
  }
  if (t.notes.length) out.push('A few things from the automatic check (it reads names and sizes only, not your code):', '', ...t.notes.map((n) => `- ${n}`), '');
  out.push('_This is an automatic note. A person reads every pull request that changes the engine._');
  return out.join('\n');
}

function main(): void {
  const args = process.argv.slice(2);
  const repo = repoFrom(args);
  const n = prFrom(args);
  const pr = ghJson<any>(['api', `repos/${repo}/pulls/${n}`]);
  const files = ghList<any>(`repos/${repo}/pulls/${n}/files`, 300).map((f) => f.filename as string);
  const t = triage({ files, body: pr.body ?? '', association: pr.author_association ?? '' });
  if (args.includes('--report')) {
    // Read-only mode for the `pull_request` workflow: print what would be labelled, write nothing.
    const labels = [...t.areas, ...(t.needsMaintainer ? ['needs-maintainer'] : []), ...(t.needsInfo ? ['needs-info'] : [])];
    console.log(`labels: ${labels.join(', ') || '(none)'}`);
    const text = comment(t);
    if (text) console.log(text);
    return;
  }

  const want = new Set<string>(t.areas);
  if (t.needsMaintainer) want.add('needs-maintainer');
  if (t.needsInfo) want.add('needs-info');
  for (const [name, why] of Object.entries(AREA)) ensureLabel(repo, name, '1d76db', why);
  ensureLabel(repo, 'needs-maintainer', 'b60205', 'Touches files that run in CI or at install time; read line by line');
  ensureLabel(repo, 'needs-info', 'fbca04', 'The pull request template is not filled in');
  const managed = new Set([...Object.keys(AREA), 'needs-maintainer', 'needs-info']);
  const have = new Set<string>((pr.labels ?? []).map((l: any) => l.name as string));
  for (const l of have) if (managed.has(l) && !want.has(l)) gh(['api', '-X', 'DELETE', `repos/${repo}/issues/${n}/labels/${encodeURIComponent(l)}`]);
  const add = [...want].filter((l) => !have.has(l));
  if (add.length) gh(['api', '-X', 'POST', `repos/${repo}/issues/${n}/labels`, ...add.flatMap((l) => ['-f', `labels[]=${l}`])]);

  const text = comment(t);
  if (text) stickyComment(repo, n, '<!-- kiln:triage -->', text);
  console.log(`labels: ${[...want].join(', ') || '(none)'}; comment: ${text ? 'yes' : 'no'}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
