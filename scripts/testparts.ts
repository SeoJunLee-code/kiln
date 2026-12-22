// The test files in parts, so that several runners share them (ci.yml, Windows), and the check that
// together the parts ran every file once.
//
//   node scripts/testparts.ts --part K --of N       the files of part K (1..N), one a line
//   node scripts/testparts.ts --join RECORDS PARTS --oses A,B  ci.yml's last job, for the OSes the run must have: PARTS/tests-OS-K/{files.txt,tests.log} against
//                                                   the files in tests/, their counts put into RECORDS/evidence-OS/evidence.json
//   node scripts/testparts.ts --times FILES...      tests/times.json again, from the lines of scripts/filetimes.mjs
//
// tests/times.json only balances the parts. Its times are macOS's, whose tests a train waits for: with Windows's, macOS's two
// parts took 623 and 919 s of tests, and Windows and Ubuntu come out even enough with either (2026-12-22). A file it does not know is taken as an average one and
// is still in a part; a file it knows that is gone is ignored: the list is always what is in tests/.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gatesOf, parseTests, type Evidence } from '../src/evidence.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
export const testFiles = (root = ROOT): string[] => readdirSync(join(root, 'tests')).filter((f) => f.endsWith('.test.ts')).map((f) => `tests/${f}`).sort();

/** The files shared out in `n` parts: the longest first, each to the part with the least so far. The same on every machine. */
export function parts(files: string[], times: Record<string, number>, n: number): string[][] {
  const known = files.map((f) => times[f]).filter((t) => t !== undefined), usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const out = Array.from({ length: n }, () => ({ sum: 0, files: [] as string[] }));
  // Half a second to start each file is not in its own time; 33 files take less than 0.1 s.
  const cost = (f: string): number => (times[f] ?? usual) + 0.5;
  for (const f of [...files].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const least = out.reduce((a, b) => (b.sum < a.sum ? b : a));
    least.files.push(f); least.sum += cost(f);
  }
  return out.map((p) => p.files.sort());
}

/** What is wrong with the lists the parts of one OS ran, against every test file; empty when each ran once. */
export function uncovered(ran: string[][], files: string[]): string[] {
  const seen = new Map<string, number>();
  for (const f of ran.flat()) seen.set(f, (seen.get(f) ?? 0) + 1);
  return [
    ...files.filter((f) => !seen.has(f)).map((f) => `${f} ran in no part`),
    ...[...seen].filter(([f, n]) => n > 1 || !files.includes(f)).map(([f, n]) => (n > 1 ? `${f} ran in ${n} parts` : `${f} is not in tests/`)),
  ];
}

function joinParts(records: string, dir: string, oses: string[]): number {
  const files = testFiles(), byOs = new Map<string, string[]>();
  for (const d of readdirSync(dir).sort()) { const m = /^tests-(.+)-\d+$/.exec(d); if (m) byOs.set(m[1], [...(byOs.get(m[1]) ?? []), d]); }
  let bad = 0;
  const say = (s: string): void => { console.log(s); bad++; };
  for (const d of readdirSync(records)) { const os = d.replace(/^evidence-/, ''); if (!byOs.has(os)) say(`E K904 ${os}: a record but no tests`); }
  for (const [os, ds] of byOs) {
    const wrong = uncovered(ds.map((d) => readFileSync(join(dir, d, 'files.txt'), 'utf8').split(/\r?\n/).filter(Boolean)), files);
    for (const w of wrong) say(`E K904 ${os}: ${w}`);
    const total = { tests: 0, pass: 0, fail: 0, skipped: 0 };
    for (const d of ds) {
      const t = parseTests(readFileSync(join(dir, d, 'tests.log'), 'utf8').replace(/\r\n/g, '\n'));
      if (!t) { say(`E K904 ${os}: ${d} has no summary, its tests did not end`); continue; }
      for (const k of ['tests', 'pass', 'fail', 'skipped'] as const) total[k] += t[k];
    }
    const at = join(records, `evidence-${os}`, 'evidence.json');
    let e: Evidence;
    try { e = JSON.parse(readFileSync(at, 'utf8')) as Evidence; } catch { say(`E K904 ${os}: no evidence record`); continue; }
    e.tests = total; e.gates = gatesOf(e);
    writeFileSync(at, JSON.stringify(e, null, 2) + '\n');
    console.log(`${wrong.length ? 'E' : 'ok'} ${os}: ${files.length} test files in ${ds.length} part(s), ${total.pass}/${total.tests} passed, ${total.skipped} skipped`);
  }
  for (const os of oses) if (!byOs.has(os)) say(`E K904 ${os}: no tests-${os}-K folder in ${dir}, the run must have this OS`);
  if (!oses.length) say('E K904 --oses names no OS');
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2), num = (k: string): number => Number(argv[argv.indexOf(k) + 1]);
  if (argv[0] === '--join') process.exitCode = joinParts(argv[1], argv[2], argv.includes('--oses') ? (argv[argv.indexOf('--oses') + 1] ?? '').split(',').filter(Boolean) : []) ? 1 : 0;
  else if (argv[0] === '--times') {
    const t: Record<string, number> = {};
    for (const f of argv.slice(1)) for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) { const x = JSON.parse(l); t[x.file] = Math.round(x.ms / 100) / 10; }
    writeFileSync(join(ROOT, 'tests/times.json'), JSON.stringify(Object.fromEntries(Object.entries(t).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0).replaceAll(',', ',\n').replace('{', '{\n').replace('}', '\n}') + '\n');
    console.log(`ok times files=${Object.keys(t).length}`);
  } else {
    const k = num('--part'), n = num('--of');
    if (!(k >= 1 && k <= n)) { console.log('E usage: --part K --of N | --join RECORDS PARTS --oses A,B | --times FILES'); process.exit(2); }
    console.log(parts(testFiles(), JSON.parse(readFileSync(join(ROOT, 'tests/times.json'), 'utf8')), n)[k - 1].join('\n'));
  }
}
