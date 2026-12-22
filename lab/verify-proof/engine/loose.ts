// How many promises made loose on purpose the sieve does not let pass. The ways are loosen.ts's,
// which was written before the sieve (branch claude/sentence-make) and is given by its path.
//   node lab/verify-proof/engine/loose.ts LOOSEN.ts [GAMEDIR...] [--list]
// Counted are the rows that are `shown` as they stand; one is caught when it is no longer
// `shown`. Of those that still are, how many notice fewer broken copies than the promise they were made from.
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verify } from './verify.ts';

const args = process.argv.slice(2).filter((a) => a !== '--list'), list = process.argv.includes('--list');
const { loosen, WAYS } = await import(pathToFileURL(resolve(args[0])).href) as { loosen(file: string, text: string): { check: number; way: string; file: string; what: string; put: string }[]; WAYS: Record<string, string> };
const all: { game: string; way: string; caught: boolean; fewer: boolean; what: string; check: number }[] = [];
for (const dir of args.slice(1)) {
  const right = await verify(dir, { budget: 60 }), shown = new Set(right.rows.filter((r) => r.v === 'shown').map((r) => r.n)), tmp = mkdtempSync(join(tmpdir(), 'kiln-loose-')), at = join(tmp, basename(dir));
  const was = new Map<number, number>();
  cpSync(dir, at, { recursive: true });
  for (const f of readdirSync(dir).filter((x) => /\.(kiln|input)$/.test(x)).sort()) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const l of loosen(f, text)) {
      if (!shown.has(l.check)) continue;
      writeFileSync(join(at, f), l.put);
      const r = (await verify(at, { budget: 60, row: l.check })).rows[0];
      // With the promise as it was at hand: does the new one notice fewer of the same broken copies?
      let fewer = false;
      if (r.v === 'shown') { const now = (await verify(at, { budget: 60, row: l.check, count: true })).rows[0].broke; if (!was.has(l.check)) was.set(l.check, (await verify(dir, { budget: 60, row: l.check, count: true })).rows[0].broke); fewer = now < was.get(l.check)!; }
      all.push({ game: basename(dir), way: l.way, caught: r.v !== 'shown', fewer, what: `${f}: ${l.what}`, check: l.check  });
    }
    writeFileSync(join(at, f), text);
  }
  rmSync(tmp, { recursive: true, force: true });
  const mine = all.filter((x) => x.game === basename(dir));
  console.log(`${basename(dir)}: ${shown.size} of ${right.rows.length} rows shown as they stand; made loose ${mine.length}, caught ${mine.filter((x) => x.caught).length}, and ${mine.filter((x) => x.fewer).length} more against the promise as it was`);
}
for (const w of Object.keys(WAYS)) { const m = all.filter((x) => x.way === w); if (m.length) console.log(`  ${w.padEnd(7)} ${m.filter((x) => x.caught).length} of ${m.length}, ${m.filter((x) => x.fewer).length} more against the promise as it was`); }
if (list) for (const x of all.filter((y) => !y.caught && !y.fewer)) console.log(`passed ${x.game} check ${x.check} ${x.way} ${x.what}`);
