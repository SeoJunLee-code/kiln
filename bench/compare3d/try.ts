// The specs of a set (practice.json, own.json) through scripts/make3d.ts, the first asking (a) and the changed one (b):
//   node bench/compare3d/try.ts [practice|own] [ID-PREFIX]     e.g. practice p2
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { make3d } from '../../scripts/make3d.ts';

const [set = 'practice', only = ''] = process.argv.slice(2);
const { words, bad = [] } = JSON.parse(readFileSync(fileURLToPath(new URL(`${set}.json`, import.meta.url)), 'utf8'));
let ok = 0, n = 0;
for (const w of words) for (const [t, spec] of [['a', w.spec], ['b', w.alt]]) {
  if (!spec || !w.id.startsWith(only)) continue;
  const dir = mkdtempSync(join(tmpdir(), 'make3d-')), t0 = performance.now(), r = await make3d(JSON.stringify(spec), dir);
  rmSync(dir, { recursive: true, force: true });
  n++; if (!r.code) ok++;
  console.log(`${r.code ? 'FAIL' : 'ok  '} ${w.id}${t} ${spec.name} ms=${Math.round(performance.now() - t0)}`);
  for (const l of r.lines) if (/^[EFW] /.test(l)) console.log(`     ${l}`);
}
let said = 0;
for (const b of bad) { const dir = mkdtempSync(join(tmpdir(), 'make3d-')), r = await make3d(JSON.stringify(b.spec), dir), right = r.code !== 0 && r.lines.some((l) => b.fields.some((f: string) => l.startsWith(`E ${f} `))); rmSync(dir, { recursive: true, force: true }); if (right) said++; console.log(`${right ? 'ok  ' : 'FAIL'} ${b.id} ${r.lines[0]}`); }
console.log(`${ok}/${n} made and right${bad.length ? `, ${said}/${bad.length} wrong specs told` : ''}`);
process.exitCode = ok === n && said === bad.length ? 0 : 1;
