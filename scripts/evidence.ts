// Writes one evidence record (ROADMAP N1) from what the checks of a CI job printed.
//   node scripts/evidence.ts --out evidence.json [--tests LOG] [--hashes LOG] [--images LOG] [--bench JSON] [--frames JSON] [--assets JSON] [--mutation JSON]
// A part not given is null in the record and its release check says "absent".
// Compare two records with `kiln evidence A B`.
//   node scripts/evidence.ts --same A.json B.json C.json
// The records of one commit on several OSes: fails (E K903) when a build manifest hash or a
// state hash differs between them (ROADMAP N4).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { platform } from 'node:os';
import { disagreements, make, problems, type Evidence } from '../src/evidence.ts';

const args = process.argv.slice(2);
const opt = (k: string) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const read = (k: string) => {
  const f = opt(k);
  return f ? readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : undefined;
};

if (args[0] === '--same') {
  const files = args.slice(1);
  const records = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Evidence);
  const bad = records.flatMap((r, i) => problems(r).map((p) => `${files[i]}: ${p}`));
  if (bad.length || records.length < 2) { console.log(`E K901 ${bad.join('; ') || 'needs two records or more'}`); process.exit(1); }
  const diffs = disagreements(records);
  for (const d of diffs) console.log(`E K903 ${d}`);
  if (diffs.length) process.exit(1);
  const m = records[0].build!.manifest!;
  const parts = records[0].assets ? Object.keys(records[0].assets.files).length : 0;
  console.log(`ok same build on ${records.map((r) => r.os).join(' ')}: ${Object.entries(m).map(([k, v]) => `${k}=${v.slice(0, 12)}`).join(' ')} assets=${parts ? `${parts} parts agree` : 'none'}`);
  process.exit(0);
}

let commit = process.env.GITHUB_SHA ?? '';
if (!commit) {
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) commit += '+changes';
  } catch { commit = 'unknown'; }
}

const e = make({ commit, os: platform(), tests: read('--tests'), hashes: read('--hashes'), images: read('--images'), bench: read('--bench'), frames: read('--frames'), assets: read('--assets'), mutation: read('--mutation') });
const bad = problems(e);
if (bad.length) { console.log(`E K901 evidence record malformed: ${bad.join('; ')}`); process.exit(1); }
const text = JSON.stringify(e, null, 2) + '\n';
const out = opt('--out');
if (out) writeFileSync(out, text);
else process.stdout.write(text);
if (out) for (const [g, c] of Object.entries(e.gates)) console.log(`${c.verdict.padEnd(8)} ${g.padEnd(11)} ${c.why}`);
