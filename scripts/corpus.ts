// The regression corpus (tests/corpusgen.ts): print what each case does, count it, or rewrite
// the record that tests/corpus.test.ts compares with.
//   node scripts/corpus.ts            print every case's line, then the counts and the time
//   node scripts/corpus.ts --write    rewrite tests/corpus.record
//   node scripts/corpus.ts --check    compare with tests/corpus.record (exit 1 on a difference)
//   node scripts/corpus.ts --show NAME   print the case's scene and input
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CHANGES, GENRES, corpus } from '../tests/corpusgen.ts';
import { RAPIER, evaluate, inputsOf } from '../tests/corpusrun.ts';

const file = fileURLToPath(new URL('../tests/corpus.record', import.meta.url));
const mode = process.argv[2], cases = corpus(), inputs = inputsOf(cases);

if (mode === '--show') {
  const c = cases.find((x) => x.name === process.argv[3]);
  if (!c) { console.log(`E K002 no case ${process.argv[3]}`); process.exit(2); }
  process.stdout.write(`${c.scene}\n# input\n${inputs.get(c.name)}`);
  process.exit(0);
}
if (!RAPIER) { console.log('E K002 the rapier backend is not installed (npm ci --prefix backends/rapier): its cases cannot be recorded'); process.exit(2); }
const t0 = performance.now(), lines: string[] = [], slow: [number, string][] = [];
for (const c of cases) {
  const t = performance.now();
  lines.push((await evaluate(c, inputs.get(c.name))).line);
  slow.push([performance.now() - t, c.name]);
  if (!mode) console.log(lines.at(-1));
}
const now = lines.join('\n') + '\n';
if (mode === '--write') writeFileSync(file, now);
if (mode === '--check') {
  const want = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const diff = lines.filter((l, i) => l !== want[i]);
  if (diff.length) { console.log(`E K900 ${diff.length} lines differ from tests/corpus.record, first:\n${diff.slice(0, 10).join('\n')}`); process.exitCode = 1; }
  else console.log('ok corpus matches its record');
}
const count = (f: (c: typeof cases[number]) => boolean): number => cases.filter(f).length;
console.log(`cases=${cases.length} made=${count((c) => !c.base)} changed=${count((c) => !!c.base)} solved=${count((c) => !!c.solve)} ms=${Math.round(performance.now() - t0)}`);
console.log(`kinds: ${GENRES.map((g) => `${g}=${count((c) => c.genre === g)}`).join(' ')}`);
console.log(`changes: ${CHANGES.map((k) => `${k}=${count((c) => c.change === k)}`).join(' ')}`);
const feats = new Map<string, number>();
for (const c of cases) if (!c.base) for (const f of c.features) feats.set(f, (feats.get(f) ?? 0) + 1);
console.log(`features: ${[...feats].sort().map(([f, n]) => `${f}=${n}`).join(' ')}`);
console.log(`slowest: ${slow.sort((a, b) => b[0] - a[0]).slice(0, 5).map(([ms, n]) => `${n} ${Math.round(ms)}ms`).join(', ')}`);
