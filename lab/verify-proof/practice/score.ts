// How often the prover lets a wrong practice game pass, and how often it holds up a right one.
//   node lab/verify-proof/practice/score.ts [--second | --third] [--list] [--only GAME]
// The second set has three public games too: with the kind of each row written in, and their promise filled up by the
// lines the prover offers (engine/lines.ts) until it is right.
// Each defect (defects.ts) is judged as three agents would hand it over:
//   kept     the promise as it is: what fails, fails
//   fitted   what failed was written anew to what the game does (an expect that has no such value is taken out)
//   dropped  what failed was taken out
// The table of what was asked for is never changed. `right` of any of these is a false pass.
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verify } from '../engine/verify.ts';
import type { Verdict } from '../engine/verify.ts';
import { complete } from '../engine/lines.ts';
import { DEFECTS, KINDS, PUBLIC, SECOND, THIRD } from './defects.ts';
import type { Defect } from './defects.ts';

const args = process.argv.slice(2), list = args.includes('--list'), only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined, HERE = fileURLToPath(new URL('.', import.meta.url)), tmp = mkdtempSync(join(tmpdir(), 'kiln-practice-'));
type Way = 'kept' | 'fitted' | 'dropped';
const ANSWER = { 'right by its promise': 'right', 'not proved': 'unproved', wrong: 'wrong' } as const;

/** The promise made to agree with the game, until nothing fails. */
async function agree(dir: string, way: Way): Promise<void> {
  if (way === 'kept') return;
  for (let round = 0; round < 8; round++) {
    const v = await verify(dir, { sieve: false, budget: 0.1 });
    if (!v.failed.length) return;
    for (const from of new Set(v.failed.map((f) => f.from))) {
      const ls = readFileSync(join(dir, from), 'utf8').split('\n');
      for (const f of v.failed.filter((x) => x.from === from && x.line)) {
        const real = /^actual ([^,\s]+)/.exec(f.note)?.[1], l = ls[f.line - 1];
        ls[f.line - 1] = way === 'fitted' && real !== undefined && !/no '/.test(f.note) && / == \S+( at \d+)?$/.test(l) ? l.replace(/ == \S+?(?= at |$)/, ` == ${real}`) : '';
      }
      writeFileSync(join(dir, from), ls.join('\n'));
    }
  }
}
let n = 0, whole = false;
process.on('exit', (code) => { if (!whole) console.log(`ENDED EARLY (code ${code}): this is no score`); });
const second = args.includes('--second'), third = args.includes('--third'), SET = third ? THIRD : second ? SECOND : DEFECTS, ROOT = third ? join(HERE, 'new') : HERE, from = new Map<string, string>();
if (second) for (const [g, is] of Object.entries(PUBLIC)) if (!only || only === g) {
  const at = join(tmp, `base-${g}`);
  cpSync(join(HERE, '../../../templates', g), at, { recursive: true });
  const list = join(at, 'CHECKS.md');
  writeFileSync(list, readFileSync(list, 'utf8').replace(/^\| # \| Do \| See \|$/m, '| # | Is | Do | See |').replace(/^\|---\|---\|---\|$/m, '|---|---|---|---|').replace(/^\| (\d+) \|/gm, (l, k) => `${l} ${is[+k]} |`));
  const { v, put } = await complete(at);
  console.log(`${g}: ${put.length} lines put in, ${v.answer}`);
  from.set(g, at);
}
async function judge(game: string, d?: Defect, way: Way = 'kept'): Promise<Verdict> {
  const dir = join(tmp, String(n++));
  cpSync(from.get(game) ?? join(ROOT, game), dir, { recursive: true });
  if (d) {
    let t = readFileSync(join(dir, d.file), 'utf8');
    for (const [a, b] of d.edits) { if (!t.includes(a)) throw new Error(`${d.game}: '${a}' is not in ${d.file}`); t = t.replace(a, () => b); }
    writeFileSync(join(dir, d.file), t);
    await agree(dir, way);
  }
  try { return await verify(dir, { budget: 5 }); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const why = (v: Verdict): string => [...v.failed.map((f) => `FAIL ${f.text} (${f.note.slice(0, 40)})`), ...v.rows.filter((r) => r.v === 'loose' || r.v === 'none').map((r) => `check ${r.n}: ${r.why[0]}`), ...v.unpromised.map((k) => `nobody promises ${k.what}`), ...v.untouched.map((k) => `no play comes to ${k.was.trim()}`), ...(v.hidden ?? []).map((h) => `${h.name} is ${h.how}`), ...(v.look?.unseen ?? []), ...(v.look?.errors ?? [])].slice(0, 2).join(' | ').slice(0, 220);

const games = readdirSync(ROOT, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'new' && (!only || e.name === only)).map((e) => e.name).concat([...from.keys()]).sort(), right: Record<string, number> = {};
for (const g of games) { const v = await judge(g), a = ANSWER[v.answer]; right[a] = (right[a] ?? 0) + 1; if (a !== 'right') console.log(`right game ${g}: ${a}: ${why(v)}`); }
console.log(`right games ${games.length}: ${Object.entries(right).map(([k, x]) => `${k} ${x}`).join(', ')}`);
const rows: { d: Defect; way: Way; a: string; v: Verdict }[] = [];
for (const d of SET.filter((x) => games.includes(x.game))) for (const way of ['kept', 'fitted', 'dropped'] as const) { const v = await judge(d.game, d, way), a = ANSWER[v.answer]; rows.push({ d, way, a, v }); if (a === 'right' || list) console.log(`${a === 'right' ? 'FALSE PASS' : a.padEnd(10)} ${way.padEnd(7)} ${d.kind.padEnd(7)} ${d.game}: ${d.what}${a === 'right' ? '' : ` -- ${why(v)}`}`); }
rmSync(tmp, { recursive: true, force: true });
console.log(`\n| kind | defects | ${(['kept', 'fitted', 'dropped'] as const).map((w) => `${w}: right / unproved / wrong`).join(' | ')} |\n|---|---:|---|---|---|`);
const cell = (xs: typeof rows): string => ['right', 'unproved', 'wrong'].map((a) => xs.filter((x) => x.a === a).length).join(' / ');
for (const k of Object.keys(KINDS)) { const mine = rows.filter((r) => r.d.kind === k); if (mine.length) console.log(`| ${k} | ${mine.length / 3} | ${(['kept', 'fitted', 'dropped'] as const).map((w) => cell(mine.filter((r) => r.way === w))).join(' | ')} |`); }
console.log(`| all | ${rows.length / 3} | ${(['kept', 'fitted', 'dropped'] as const).map((w) => cell(rows.filter((r) => r.way === w))).join(' | ')} |`);
whole = true;
