// The tables of docs/GODOT-DEMOS.ko.md, made from the document's own rows ("데모마다"): how many of
// Godot's official demos are possible, blocked, not known or not meant for Kiln, and in what order to
// build what is missing (each time what newly opens the most demos).
//
//   node scripts/godotdemos.ts            say whether the tables are what the rows give (exit 1 if not)
//   node scripts/godotdemos.ts --write    write them
//   ... --demos FOLDER                    also: every project of a godot-demo-projects checkout has one row
//
// To change a table, change a row. A row is | `path` | what it is | state | ground, features or question |.
// The features of a blocked row are split at ', ', so one feature's name holds none (a note goes in ( ) at
// the row's end, after what is missing). The cost beside a feature is written by hand in the order table and
// kept: a feature new to it gets "?", which a person or an agent then fills in.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOC = join(dirname(fileURLToPath(import.meta.url)), '../docs/GODOT-DEMOS.ko.md');
export const STATES = ['가능', '막힘', '모름', '대상 아님'] as const;
/** Cannot be checked without the device, so it is last whatever it opens. */
const LAST = 'XR';

export interface Row { kind: string; name: string; what: string; state: string; why: string }
export interface Step { feature: string; wanted: number; alone: number; opens: number; total: number }

/** The rows under "데모마다", with the heading each stands under. */
export function rowsOf(doc: string): Row[] {
  return doc.slice(doc.indexOf('\n## 데모마다')).split(/^### /m).slice(1).flatMap((part) => part.split('\n').filter((l) => l.startsWith('| `')).map((l) => {
    const [name, what, state, ...why] = l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    return { kind: part.split('\n')[0].trim(), name: name.replaceAll('`', ''), what, state, why: why.join('|') };
  }));
}

/** What a blocked row lacks (without the note in brackets at its end). */
export const lacks = (r: Row): string[] => (r.state === '막힘' ? r.why.replace(/ \([^()]*\)$/, '').split(', ') : []);

/** What to build, each time what newly opens the most demos; as many: what the most demos still wait for, then by name. */
export function order(rows: Row[]): Step[] {
  let left = rows.filter((r) => r.state === '막힘').map((r) => new Set(lacks(r)));
  const all = [...left], names = new Set(left.flatMap((s) => [...s])), built = new Set<string>(), steps: Step[] = [];
  const opened = (s: Set<string>, f: string): boolean => s.has(f) && [...s].every((x) => x === f || built.has(x));
  for (let total = 0; names.size;) {
    const pick = [...names].filter((f) => f !== LAST || names.size === 1).map((f) => ({ f, opens: left.filter((s) => opened(s, f)).length, wait: left.filter((s) => s.has(f)).length }))
      .sort((a, b) => b.opens - a.opens || b.wait - a.wait || (a.f < b.f ? -1 : 1))[0];
    total += pick.opens;
    steps.push({ feature: pick.f, wanted: all.filter((s) => s.has(pick.f)).length, alone: all.filter((s) => s.size === 1 && s.has(pick.f)).length, opens: pick.opens, total });
    left = left.filter((s) => !opened(s, pick.f));
    built.add(pick.f);
    names.delete(pick.f);
  }
  return steps;
}

/** The document with its tables and counts as its rows give them. */
export function rewrite(doc: string): string {
  const rows = rowsOf(doc), count = (rs: Row[]): number[] => [...STATES.map((s) => rs.filter((r) => r.state === s).length), rs.length];
  const line = (name: string, rs: Row[]): string => `| ${name} | ${count(rs).join(' | ')} |`;
  const sums = [`| 종류 | ${STATES.join(' | ')} | 데모 |`, `|---|${'---|'.repeat(STATES.length + 1)}`, ...[...new Set(rows.map((r) => r.kind))].map((k) => line(k, rows.filter((r) => r.kind === k))), line('모두', rows)];
  const steps = order(rows), head = '## 다음 하나를 하면';
  const costs = new Map([...section(doc, head).matchAll(/^\| (?:\d+|끝) \| (.+?) \|.*\| ([^|]*) \|$/gm)].map((m) => [m[1], m[2]]));
  const many = steps.filter((s) => s.wanted > 1);
  const top = ['| 순서 | 기능 | 걸린 데모 | 이것만 하면 열림 | 이 순서로 하면 새로 열림 | 누계 | 비용(어림) |', '|---|---|---|---|---|---|---|',
    ...many.map((s, i) => `| ${s.feature === LAST ? '끝' : i + 1} | ${s.feature} | ${s.wanted} | ${s.alone} | ${s.opens} | ${s.total} | ${costs.get(s.feature) ?? '?'} |`)];
  const [can, blocked, unknown, not] = count(rows), made = rows.filter((r) => r.state === '가능' && r.why.startsWith('지음')).length;
  let out = table(table(doc, '## 종류별', sums), head, top);
  out = out.replace(/^데모 하나에만 걸린 기능: .*$/m, () => `데모 하나에만 걸린 기능: ${steps.filter((s) => s.wanted === 1).map((s) => s.feature).join(', ')}.`);
  return out.replace(/^\*\*가능 .*$/m, () => `**가능 ${can}, 막힘 ${blocked}, 모름 ${unknown}, 대상 아님 ${not}.** 가능 가운데 ${made}개는 다시 만들어 본 것이고, **${can - made}개는 스크립트를 읽고 내린 판단이다**(그 가운데 ${rows.filter((r) => r.state === '가능' && r.why.includes('돌려 봄')).length}개는 막힐 만한 곳을 작은 장면으로 돌려 봤다).`);
}

/** From a heading that starts with `head` to the next one. */
function section(doc: string, head: string): string {
  const at = doc.indexOf(`\n${head}`), to = doc.indexOf('\n## ', at + 1);
  if (at < 0) throw new Error(`no heading '${head}' in the document`);
  return doc.slice(at, to < 0 ? undefined : to);
}

/** The document with the first table under a heading replaced. */
function table(doc: string, head: string, lines: string[]): string {
  const was = section(doc, head);
  if (!/^\|.*\n(?:\|.*\n?)+/m.test(was)) throw new Error(`no table under '${head}'`);
  return doc.replace(was, () => was.replace(/^\|.*\n(?:\|.*\n?)+/m, () => `${lines.join('\n')}\n`));
}

/** What is wrong with the rows themselves. */
export function faults(rows: Row[]): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const r of rows) {
    if (seen.has(r.name)) out.push(`${r.name}: listed twice`);
    seen.add(r.name);
    if (!(STATES as readonly string[]).includes(r.state)) out.push(`${r.name}: '${r.state}' is none of ${STATES.join(', ')}`);
    if (!r.why) out.push(`${r.name}: nothing in the last column`);
    else if (r.state === '가능' && !/^(지음|읽음|GDScript판을 읽음)/.test(r.why)) out.push(`${r.name}: possible on what ground? (지음, 읽음)`);
  }
  return out;
}

/** The folders of a checkout that hold a project.godot. */
const projects = (root: string): string[] => readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.name === 'project.godot').map((f) => relative(root, f.parentPath).replaceAll('\\', '/'));

if (import.meta.main) {
  const args = process.argv.slice(2), at = args.indexOf('--demos');
  const file = readFileSync(DOC, 'utf8'), doc = file.replace(/\r\n/g, '\n'), rows = rowsOf(doc), bad = faults(rows), now = rewrite(doc);
  if (at >= 0) {
    const have = projects(args[at + 1]), names = new Set(rows.map((r) => r.name));
    if (!have.length) bad.push(`${args[at + 1]}: no project.godot under it`);
    for (const d of have) if (!names.has(d)) bad.push(`${d}: a demo without a row`);
    for (const n of names) if (!have.includes(n)) bad.push(`${n}: a row without a demo`);
  }
  if (args.includes('--write') && now !== doc) writeFileSync(DOC, now);
  else if (now !== doc) bad.push('the tables are not what the rows give: node scripts/godotdemos.ts --write');
  for (const b of bad) console.log(b);
  console.log(`${bad.length ? 'fail' : 'ok'} demos=${rows.length} ${STATES.map((s) => `${s}=${rows.filter((r) => r.state === s).length}`).join(' ')}`);
  process.exitCode = bad.length ? 1 : 0;
}
