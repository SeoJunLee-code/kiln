// The questions of bar.ts for who fills in the blanks, and the answers back. Who answers sees the request, the row, the
// presses and expects of the play and the question: not the game, not its name, and not that some of the games are wrong.
// The same question about two versions of a game goes to two readers, so that nobody can compare them.
//   node lab/verify-proof/practice/reader.ts out OUTDIR READERS QUESTIONS.json...    writes OUTDIR/reader-N.json
//   node lab/verify-proof/practice/reader.ts in ANSWERS.json OUTDIR                  adds OUTDIR/answers-N.json to ANSWERS.json
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
interface Question { key: string; request: string; row: string; play: string; expect: string; ask: string; or?: { expect: string; ask: string }[] }
const [what, a, b, ...files] = process.argv.slice(2), json = (f: string): any => JSON.parse(readFileSync(f, 'utf8'));
if (what === 'out') {
  const all = new Map((files.flatMap(json) as Question[]).map((q) => [q.key, q])), hands: Question[][] = Array.from({ length: +b }, () => []), seen = new Map<string, number>();
  // One after another for each request, so that versions of one game are spread as far as they go.
  for (const q of all.values()) { const n = seen.get(q.request) ?? 0; seen.set(q.request, n + 1); hands[n % +b].push(q); }
  mkdirSync(a, { recursive: true });
  hands.forEach((qs, i) => { writeFileSync(join(a, `keys-${i}.json`), JSON.stringify(qs.map((q) => q.key))); writeFileSync(join(a, `reader-${i}.json`), JSON.stringify(qs.map(({ key: _, ...q }, id) => ({ id, ...q, play: q.play.split('\n') })), null, 1)); });
  console.log(`${all.size} questions: ${hands.map((h) => h.length).join(', ')}`);
} else {
  const into: Record<string, string | null> = existsSync(a) ? json(a) : {};
  let blank = 0, none = 0, again = 0, filled = 0, bad = 0;
  for (const f of readdirSync(b).filter((x) => /^answers-\d+\.json$/.test(x))) {
    const keys = json(join(b, f.replace('answers', 'keys'))) as string[], got = json(join(b, f)) as Record<string, string | null>;
    keys.forEach((k, i) => { const x = got[i] ?? null; into[k] = x; if (x === null) blank++; else if (x === 'not asked') none++; else if (x === 'kept' || x === 'anew') again++; else if (/^expect [^?]+$/.test(x)) filled++; else { bad++; into[k] = null; } });
  }
  writeFileSync(a, JSON.stringify(into, null, 1));
  console.log(`filled in ${filled}, not asked ${none}, kept or anew ${again}, left blank ${blank}, not a line ${bad}`);
}
