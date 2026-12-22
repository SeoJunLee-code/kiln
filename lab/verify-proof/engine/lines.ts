// How far the lines that the answer offers go: they are put into a copy of the game's promise as they
// are, and it is proved again, until it is right or nothing more is offered. Says how many it took.
//   node lab/verify-proof/engine/lines.ts GAMEDIR... [--show]
// This only counts. Whoever does it to a real game reads each line first: it says what the game does,
// not what was asked for.
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checksFile } from '../../../src/speccheck.ts';
import { open as read } from './plays.ts';
import { verify } from './verify.ts';
import type { Verdict } from './verify.ts';

/** Puts the offered lines into the promise at `at`, round by round. `deny`: says of every rule nobody promises that nobody asked for it. Gives what was put, each answer on the way, and the last. */
export async function complete(at: string, deny = false): Promise<{ put: string[]; told: string[]; v: Verdict }> {
  const put: string[] = [], text = (f: string): string => readFileSync(join(at, f), 'utf8'), told: string[] = [];
  let v = await verify(at, { budget: 1 }), round = 0;
  told.push(v.answer);
  while (v.answer === 'not proved' && round++ < 6) {
    const was = put.length, list = join(at, 'CHECKS.md');
    // From the end of a file up, so that no line moves before it is used.
    for (const x of v.rows.flatMap((r) => (r.loose ?? []).map((l) => ({ ...l, n: r.n }))).sort((a, b) => b.line - a.line)) {
      const ls = text(x.from).split('\n'), l = ls[x.line - 1], say = /say == (\S+)$/.exec(x.to ?? '')?.[1], by = /say by (\d+)$/.exec(x.to ?? '')?.[1];
      if (say) ls[x.line - 1] = l.replace(/ (>=|<=|>|<|!=) \S+/, ` == ${say}`); else if (by) ls[x.line - 1] = l.replace(/ by \d+$/, ` by ${by}`); else if (x.add) ls.splice(x.line, 0, x.add); else continue;
      put.push(`${x.from} check ${x.n}: ${x.add ?? ls[x.line - 1]}`);
      writeFileSync(join(at, x.from), ls.join('\n'));
    }
    const stay = (v.left ?? []).map((x) => `> kept: "${x.key}": it stays`);
    if (stay.length) { writeFileSync(list, `${text('CHECKS.md').trimEnd()}\n${stay.join('\n')}\n`); put.push(...stay); }
    if (deny) { const free = [...new Set([...v.unpromised, ...v.untouched].map((k) => `> not asked: "${k.was.trim()}": nobody asked for it`))]; if (free.length) writeFileSync(list, `${text('CHECKS.md').trimEnd()}\n${free.join('\n')}\n`); put.push(...free); }
    else for (const a of v.adds ?? []) {
      const rows = text('CHECKS.md').trimEnd().split('\n'), last = rows.findLastIndex((l) => /^\|\s*\d+\s*\|/.test(l)), n = Math.max(...rows.map((l) => +(/^\|\s*(\d+)\s*\|/.exec(l)?.[1] ?? 0))) + 1, wide = /\|\s*Is\s*\|/i.test(text('CHECKS.md'));
      rows.splice(last + 1, 0, wide ? `| ${n} | rule | none | ${a.file}:${a.at} does its part | (decided) |` : `| ${n} | none | ${a.file}:${a.at} does its part |`);
      writeFileSync(list, `${rows.join('\n')}\n`);
      writeFileSync(join(at, a.to), `${text(a.to).trimEnd()}\n\n# check ${n}\n${a.line}\n`);
      put.push(`${a.to} new check ${n}: ${a.line}`);
    }
    if (put.length === was) break;
    v = await verify(at, { budget: 1 });
    told.push(v.answer);
  }
  return { put, told, v };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const dir of process.argv.slice(2).filter((a) => a !== '--show')) {
  const show = process.argv.includes('--show'), tmp = mkdtempSync(join(tmpdir(), 'kiln-lines-')), at = join(tmp, basename(dir));
  cpSync(dir, at, { recursive: true });
  // The rows may stand in a spec beside the folder, or only as tags: the copy gets a list of its own.
  const spec = checksFile(dir), tags = [...new Set(read(dir).cases.flatMap((c) => c.tags.map((t) => t.n)))].sort((a, b) => a - b);
  if (!existsSync(join(at, 'CHECKS.md'))) writeFileSync(join(at, 'CHECKS.md'), spec ? readFileSync(spec, 'utf8') : `| # | Do | See |\n|---|---|---|\n${tags.map((n) => `| ${n} | | |`).join('\n')}\n`);
  const { put, told, v } = await complete(at);
  const open = [...v.rows.filter((r) => r.v !== 'shown' && r.v !== 'person').map((r) => `check ${r.n}: ${r.why[0]}`), ...v.untouched.map((k) => `no play comes to ${k.file}:${k.line} ${k.was.trim()}`), ...v.unpromised.map((k) => `nobody promises ${k.file}:${k.line}`), ...(v.look?.unseen ?? []).map((x) => `screen: ${x}`), ...(v.hidden ?? []).map((h) => `check ${h.n}: ${h.name} is ${h.how} on the screen`), ...v.failed.map((f) => `FAIL ${f.from}:${f.line} ${f.text} -- ${f.note}`)];
  console.log(`${basename(dir)}: ${told.join(' > ')}; ${put.length} lines${v.answer === 'right by its promise' ? '' : `; still open: ${open.slice(0, 5).join(' | ')}${open.length > 5 ? ` | and ${open.length - 5} more` : ''}`}`);
  if (show) for (const p of put) console.log(`  ${p}`);
  rmSync(tmp, { recursive: true, force: true });
}
