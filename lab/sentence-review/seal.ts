// Seals the review's sentences: one text a sentence with its own salt, and only the SHA-256 of each in the repository.
//   node lab/sentence-review/seal.ts seal SOURCE.json SALT.txt    writes sealed.json here (hashes and counts, no words)
//   node lab/sentence-review/seal.ts check SOURCE.json SALT.txt   the words are the ones that were sealed (exit 1 if not)
// The salt keeps anyone from finding a short sentence by trying likely ones against its hash. Both files stay outside
// the repository until the measurement is over, and are then published with it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [mode, source, salt] = process.argv.slice(2), sha = (s: string): string => createHash('sha256').update(s).digest('hex');
if (!salt || !['seal', 'check'].includes(mode)) { console.error('usage: seal.ts seal|check SOURCE.json SALT.txt'); process.exit(2); }
const rows = JSON.parse(readFileSync(source, 'utf8')) as any[], key = readFileSync(salt, 'utf8').trim();
const real = rows.filter((r) => !r.nonsense), count = (f: (r: any) => boolean, of = real): number => of.filter(f).length;
const made = {
  how: 'sha256(sha256(salt + ":" + id) + "\\n" + JSON.stringify(entry))',
  source: sha(readFileSync(source, 'utf8') + key),
  counts: {
    sentences: real.length, ko: count((r) => r.lang === 'ko'), en: count((r) => r.lang === 'en'), nonsense: rows.length - real.length,
    fitOneOfTheFourTemplates: count((r) => r.template), fitNone: count((r) => !r.template), twoGenres: count((r) => r.mix), withNumbers: count((r) => r.numbers), noWayToLose: count((r) => r.noLose),
    differentGenres: new Set(real.map((r) => r.genre)).size, must: real.reduce((n, r) => n + r.must.length, 0), edits: count((r) => r.edit), twins: count((r) => r.twin),
  },
  hashes: Object.fromEntries(rows.map((r, i) => [`s${String(i + 1).padStart(2, '0')}`, sha(`${sha(`${key}:${r.id}`)}\n${JSON.stringify(r)}`)])),
};
const file = new URL('./sealed.json', import.meta.url), text = JSON.stringify(made, null, 1) + '\n';
if (mode === 'seal') writeFileSync(file, text);
const same = readFileSync(file, 'utf8') === text;
console.log(same ? `ok ${rows.length} sealed` : 'NOT the words that were sealed');
process.exit(same ? 0 : 1);
