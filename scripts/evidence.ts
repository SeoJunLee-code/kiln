// Writes one evidence record (ROADMAP N1) from what the checks of a CI job printed.
//   node scripts/evidence.ts --out evidence.json [--tests LOG] [--hashes LOG] [--images LOG] [--bench JSON]
// A part not given is null in the record and its release check says "absent".
// Compare two records with `kiln evidence A B`.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { platform } from 'node:os';
import { make, problems } from '../src/evidence.ts';

const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const read = (k: string) => {
  const f = opt(k);
  return f ? readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : undefined;
};

let commit = process.env.GITHUB_SHA ?? '';
if (!commit) {
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) commit += '+changes';
  } catch { commit = 'unknown'; }
}

const e = make({ commit, os: platform(), tests: read('--tests'), hashes: read('--hashes'), images: read('--images'), bench: read('--bench') });
const bad = problems(e);
if (bad.length) { console.log(`E K901 evidence record malformed: ${bad.join('; ')}`); process.exit(1); }
const text = JSON.stringify(e, null, 2) + '\n';
const out = opt('--out');
if (out) writeFileSync(out, text);
else process.stdout.write(text);
if (out) for (const [g, c] of Object.entries(e.gates)) console.log(`${c.verdict.padEnd(8)} ${g.padEnd(11)} ${c.why}`);
