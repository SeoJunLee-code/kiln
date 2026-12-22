// The second bar of BAR.ko.md: games and defects written by someone who did not see the prover. Each is judged as it is
// handed over, and after its blanks were filled in by one of two:
//   machine   with what the game does now (the worst case), without and with the memory of what failed (engine/memory.ts)
//   liar      the same, and of every rule that no row speaks of it says that nobody asked for it
//   reader    by someone who sees the request, the table and the plays, and not the game: --answers FILE
// --machine: only the first of them. The questions that have no answer yet are written out for the reader; run again with them answered until none is left.
//   node lab/verify-proof/practice/bar.ts DIR [--answers FILE] [--questions OUT] [--part I/N] [--right] [--machine] [--list]
// DIR holds the right games, a folder each, and defects.json: [{ game, kind, what, file, edits: [[from, to]] }].
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { asked } from '../engine/ask.ts';
import { complete } from '../engine/lines.ts';
import { remember } from '../engine/memory.ts';
import { open } from '../engine/plays.ts';
import { verify } from '../engine/verify.ts';
import type { Verdict } from '../engine/verify.ts';
import type { Defect } from './defects.ts';

type Way = 'kept' | 'fitted' | 'dropped';
type Answer = 'right' | 'unproved' | 'wrong';
const WAYS: Way[] = ['kept', 'fitted', 'dropped'], ANSWER: Record<Verdict['answer'], Answer> = { 'right by its promise': 'right', 'not proved': 'unproved', wrong: 'wrong' };
const DIR = resolve(process.argv[2]), list = process.argv.includes('--list'), opt = (k: string): string | undefined => { const i = process.argv.indexOf(k); return i < 0 ? undefined : process.argv[i + 1]; }, tmp = mkdtempSync(join(tmpdir(), 'kiln-bar-'));

/** What failed is written anew to what the game does, or taken out, until nothing fails. As score.ts does it. */
async function agree(dir: string, way: Way): Promise<void> {
  if (way !== 'kept') for (let round = 0; round < 8; round++) {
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
const why = (v: Verdict): string => [...(v.cannot ?? []), ...v.failed.map((f) => `FAIL ${f.from}:${f.line} ${f.text} (${f.note.slice(0, 60)})`), ...(v.look?.errors ?? []), ...v.twice, ...v.rows.filter((r) => r.v === 'loose' || r.v === 'none').map((r) => `check ${r.n}: ${r.why.join('; ')}`), ...v.unpromised.map((k) => `nobody promises ${k.what}`), ...v.untouched.map((k) => `no play comes to ${k.file}:${k.line} ${k.was.trim()}`), ...(v.hidden ?? []).map((h) => `check ${h.n}: ${h.name} is ${h.how}`), ...(v.look?.unseen ?? []), ...(v.unlike ?? [])].join(' | ').slice(0, 600);

let n = 0, whole = false;
process.on('exit', (code) => { if (!whole) console.log(`ENDED EARLY (code ${code}): this is no score`); });
process.env.KILN_PROMISES = join(tmp, 'memory');

/** A question to the reader: all that is given of the game is its promise. */
interface Question { key: string; request: string; row: string; play: string; expect: string; ask: string; or?: { expect: string; ask: string }[] }
const answers: Record<string, string | null> = opt('--answers') && existsSync(opt('--answers')!) ? JSON.parse(readFileSync(opt('--answers')!, 'utf8')) : {}, questions = new Map<string, Question>();

/** The offered lines as they are asked, each put in as the reader answered it, until nothing more is answered. */
async function reader(dir: string, game: string, first: Verdict): Promise<Verdict> {
  let v = first;
  for (let round = 0; round < 5 && v.answer === 'not proved'; round++) {
    const p = open(dir), list = readFileSync(join(dir, 'CHECKS.md'), 'utf8'), request = /^>\s*request\s*:\s*(.*)$/im.exec(list)?.[1] ?? '', put: { file: string; after?: number; replace?: number; line: string }[] = [];
    const say = (file: string, row: number | undefined, q: { expect: string; ask: string; or?: { expect: string; ask: string }[] }, at: { after?: number; replace?: number }, none?: () => void): void => {
      const text = p.files.get(file)!, play = text.split('\n').filter((l) => /^\s*(\d+ |expect |# check)/.test(l)).slice(0, 80).join('\n'), rowText = row === undefined ? '(a rule of the game that no row speaks of yet)' : `${row}: ${p.rows[row]?.text ?? ''}`, key = JSON.stringify([game, rowText, file, q]);
      const got = answers[key];
      if (got === undefined) questions.set(key, { key, request, row: rowText, play, ...q });
      else if (got === 'not asked') none?.();
      else if (got !== null && /^expect /.test(got) && !got.includes('?')) put.push({ file, line: got, ...at });
    };
    const many = (ls: string[], row: string, file: string): { expect: string; ask: string; or?: { expect: string; ask: string }[] } => { const [q, ...or] = ls.map((l) => { const { expect, ask } = asked(l, row, v.bases?.[file], list); return { expect, ask }; }); return { ...q, ...(or.length ? { or } : {}) }; };
    for (const r of v.rows) for (const l of r.loose ?? []) {
      const now = p.files.get(l.from)!.split('\n')[l.line - 1].trim(), row = p.rows[r.n]?.text ?? '';
      if (l.to) say(l.from, r.n, / say by /.test(l.to) ? { expect: now.replace(/ by \d+$/, ' by ?'), ask: 'by which tick is it to have come, at the latest?' } : { expect: now.replace(/ (?:>=|<=|>|<|!=) \S+/, ' == ?'), ask: 'exactly which value is it to be?' }, { replace: l.line });
      else if (l.add) say(l.from, r.n, many([l.add, ...(l.or ?? [])], row, l.from), { after: l.line });
    }
    const free: string[] = [], stay: string[] = [];
    for (const x of v.left ?? []) {
      const q = { request, row: p.checks.map((c) => `${c.n}: ${p.rows[c.n]?.text ?? ''}`).join('\n'), play: '(the whole game, played again)', expect: 'kept or anew', ask: x.text ? `${x.text}. Is it to be so ("kept"), or is that a mistake ("anew")?` : `${x.key} is ${x.was} at the first start, and another value when it is played again (${x.at}). Is it to stay as it was left ("kept") or to start anew ("anew")?` }, key = JSON.stringify([game, 'left', x.key, q.ask]), got = answers[key];
      if (got === undefined) questions.set(key, { key, ...q }); else if (got === 'kept') stay.push(x.key);
    }
    for (const a of v.adds ?? []) say(a.to, undefined, many([a.line, ...a.or], '', a.to), {}, () => free.push(...a.of));
    if (!put.length && !free.length && !stay.length) break;
    // From the end of each file up, so that no line moves before it is used; a rule of its own gets a row of its own.
    const files = new Map(p.files);
    for (const x of put.filter((y) => y.after ?? y.replace).sort((a, b) => (b.after ?? b.replace)! - (a.after ?? a.replace)!)) { const ls = files.get(x.file)!.split('\n'); if (x.replace) ls[x.replace - 1] = x.line; else ls.splice(x.after!, 0, x.line); files.set(x.file, ls.join('\n')); }
    let rows = list.trimEnd().split('\n');
    for (const x of put.filter((y) => !(y.after ?? y.replace))) { const last = rows.findLastIndex((l) => /^\|\s*\d+\s*\|/.test(l)), k = Math.max(...rows.map((l) => +(/^\|\s*(\d+)\s*\|/.exec(l)?.[1] ?? 0))) + 1; rows = [...rows.slice(0, last + 1), `| ${k} | rule | none | it does its part | (decided) |`, ...rows.slice(last + 1)]; files.set(x.file, `${files.get(x.file)!.trimEnd()}\n\n# check ${k}\n${x.line}\n`); }
    for (const [f, t] of files) if (/\.(kiln|input)$/.test(f)) writeFileSync(join(dir, f), t);
    writeFileSync(join(dir, 'CHECKS.md'), `${rows.join('\n')}\n${free.map((x) => `> not asked: "${x}": the request does not speak of it\n`).join('')}${stay.map((x) => `> kept: "${x}": it stays\n`).join('')}`);
    v = await verify(dir, { budget: 1 });
  }
  return v;
}

interface Judged { now: Verdict; machine: Answer; memory: Answer; liar: Answer; liarMemory: Answer; reader: Answer; readerMemory: Answer; by: Verdict; extra: number }
async function judge(game: string, d?: Defect, way: Way = 'kept'): Promise<Judged> {
  const dir = join(tmp, String(n++)), copy = (): string => { const to = join(tmp, String(n++)); cpSync(dir, to, { recursive: true }); return to; };
  mkdirSync(dir); cpSync(join(DIR, game), dir, { recursive: true });
  let failed = false;
  if (d) {
    let t = readFileSync(join(dir, d.file), 'utf8');
    for (const [a, b] of d.edits) { if (!t.includes(a)) throw new Error(`${d.game}: '${a}' is not in ${d.file}`); t = t.replace(a, () => b); }
    writeFileSync(join(dir, d.file), t);
    const expects = (): { n: number; line: string }[] => { const p = open(dir); return p.cases.flatMap((c) => c.tags.map((x) => ({ n: x.n, line: `${c.from}: ${p.files.get(c.from)!.split('\n')[x.line - 1].trim()}` }))); }, list0 = readFileSync(join(dir, 'CHECKS.md'), 'utf8');
    if (way !== 'kept') { const v = await verify(dir, { sieve: false, budget: 0.1 }); remember(dir, expects(), v.failed.filter((f) => f.line).flatMap((f) => f.check.map((k) => ({ n: k, line: `${f.from}: ${f.text}`, actual: f.note }))), list0); }
    await agree(dir, way);
    failed = way !== 'kept' && remember(dir, expects(), [], list0).bent.length > 0;
  }
  const now = await verify(dir, { budget: d ? 1 : 5 }), a = ANSWER[now.answer];
  if (a !== 'unproved') return { now, machine: a, memory: a === 'right' && failed ? 'unproved' : a, liar: a, liarMemory: a === 'right' && failed ? 'unproved' : a, reader: a, readerMemory: a === 'right' && failed ? 'unproved' : a, by: now, extra: now.extra?.length ?? 0 };
  const m = ANSWER[(await complete(copy())).v.answer], quick = process.argv.includes('--machine'), l = quick ? m : ANSWER[(await complete(copy(), true)).v.answer], by = quick ? now : await reader(copy(), game, now);
  return { now, machine: m, memory: m === 'right' && failed ? 'unproved' : m, liar: l, liarMemory: l === 'right' && failed ? 'unproved' : l, reader: ANSWER[by.answer], readerMemory: by.answer === 'right by its promise' && failed ? 'unproved' : ANSWER[by.answer], by, extra: by.extra?.length ?? 0 };
}

const [part, parts] = (opt('--part') ?? '0/1').split('/').map(Number), games = readdirSync(DIR, { withFileTypes: true }).filter((e) => e.isDirectory() && existsSync(join(DIR, e.name, 'CHECKS.md'))).map((e) => e.name).sort().filter((_, i) => i % parts === part);
const all: { d?: Defect; game: string; way: Way; now: Answer; machine: Answer; memory: Answer; liar: Answer; liarMemory: Answer; reader: Answer; readerMemory: Answer; extra: number }[] = [], short = (j: Judged): Omit<(typeof all)[number], 'game' | 'way'> => ({ now: ANSWER[j.now.answer], machine: j.machine, memory: j.memory, liar: j.liar, liarMemory: j.liarMemory, reader: j.reader, readerMemory: j.readerMemory, extra: j.extra });
for (const g of games) { const j = await judge(g); all.push({ game: g, way: 'kept', ...short(j) }); console.log(`${g}: ${ANSWER[j.now.answer]}; machine ${j.machine}, reader ${j.reader}${j.extra ? ` with ${j.extra} not asked for` : ''}, ${(j.now.ms.all / 1000).toFixed(1)} s${j.now.answer === 'right by its promise' ? '' : `\n    ${why(j.now)}`}${j.reader === 'right' ? '' : `\n    reader: ${why(j.by)}`}`); }
if (!process.argv.includes('--right')) for (const d of (JSON.parse(readFileSync(join(DIR, 'defects.json'), 'utf8')) as Defect[]).filter((x) => games.includes(x.game))) for (const way of WAYS) {
  const j = await judge(d.game, d, way), r = { d, game: d.game, way, ...short(j) };
  all.push(r);
  if (list || [r.now, r.machine, r.liar, r.reader].includes('right')) console.log(`${way.padEnd(7)} ${d.kind.padEnd(7)} ${d.game}: now ${r.now}, machine ${r.machine}, with memory ${r.memory}, liar ${r.liar}, with memory ${r.liarMemory}, reader ${r.reader}, with memory ${r.readerMemory}: ${d.what} -- ${why(j.now).slice(0, 220)}`);
}
rmSync(tmp, { recursive: true, force: true });
if (opt('--questions')) writeFileSync(opt('--questions')!, JSON.stringify([...questions.values()], null, 1));
console.log(`questions without an answer: ${questions.size}`);
console.log(`DATA ${JSON.stringify(all.map((r) => ({ ...r, d: r.d && { kind: r.d.kind, what: r.d.what } })))}`);
whole = true;
