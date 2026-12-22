// An expect does not hold: which line of the game decides it, and what would mend it. No model and no guess: lines are
// changed one at a time, those nearest to the expect first (mends.ts), and the game is played with each. A line is told
// only when with a change of it every expect of the game holds. Of 136 defects by agents that had not seen this, the
// line told first was the one at fault in 27 of 33 such cases, and in 8 of 47 where a change only made the one expect hold
// (2026-12-22): those are not told. An edit is offered only when every change found plays the game's own plays alike: when
// two that pass play differently, the expects do not settle which is right, and the answer names what holds instead. Of
// 165 bugs planted by machine in the repository's games the first change played as the right game does in 53 of 112; with
// this rule 46 edits are offered, 42 of them such (of the agents' defects: 27 of 32, and then 27 of 29).
// A change that passes need not be the cause, and the answer says so.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Hands } from './hands.ts';
import { absent, mends } from './mends.ts';
import type { Change, Mend } from './mends.ts';
import { open, partAt, touches } from './plays.ts';

const now = (): number => performance.timeOrigin + performance.now();
/** Lines told. */
const TOLD = 3;
/** More expects than this do not hold: the game is not written yet, and no one line is what is wrong with it. */
const MANY = 12;

/** Two changes that both pass: does a play that both took part in tell them apart? */
const apart = (a: Record<number, string>, b: Record<number, string>): boolean => Object.keys(a).some((c) => b[+c] !== undefined && a[+c] !== b[+c]);
/** What holds, in few words: `FILE:LINE '40' -> '20', '0' or '-40'`. */
function holding(kept: Mend[]): string {
  const at = new Map<string, Set<string>>();
  for (const k of kept) { const [from, to] = k.what.split(' -> '), key = `${k.file}:${k.line} ${to === undefined ? k.what : from}`; (at.get(key) ?? at.set(key, new Set()).get(key)!).add(to ?? ''); }
  const all = [...at].map(([key, to]) => { const v = [...to].filter(Boolean); return v.length ? `${key} -> ${v.slice(0, 4).join(' or ')}${v.length > 4 ? ' or ...' : ''}` : key; });
  return `${all.slice(0, 4).join('; ')}${all.length > 4 ? '; ...' : ''}`;
}

/** The edit `apply` takes: the line, with as many before it as make the text the only one of its kind. */
export function edit(text: string, c: Change): { path: string; old: string; new: string } {
  const l = text.split('\n'), i = c.line - 1;
  // A line that is taken out goes with its line end, one that is put in goes before the empty line it stands for.
  for (let from = i; from >= 0; from--) {
    const head = l.slice(from, i).map((x) => `${x}\n`).join(''), old = c.was === '' ? head : `${head}${c.was}`, put = c.was === '' ? `${head}${c.now}\n` : c.now === '' ? head.replace(/\n$/, '') : `${head}${c.now}`;
    if (old && text.split(old).length === 2 && (c.now !== '' || from < i)) return { path: c.file, old, new: put };
  }
  return { path: c.file, old: c.was, new: c.now };
}

/** What `test` adds when expects failed. `failed`: the files their expects are in, with the lines; `ms`: how long it may take. */
export async function whyWrong(where: string, failed: { from: string; lines: number[] }[], ms: number): Promise<string[]> {
  const until = now() + ms, dir = resolve(where), game = open(dir);
  if (failed.reduce((n, f) => n + f.lines.length, 0) > MANY) return [];
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-wrong-')), hands = new Hands(dir, tmp, Math.max(1, Math.min(4, availableParallelism())), Math.max(1, ms / 5000));
  try {
    const mine = game.cases.filter((c) => failed.some((f) => f.from === c.from)), lines = new Map<number, Record<string, Set<number>>>();
    const bad = (await Promise.all(mine.map(async (c) => {
      const r = await hands.do({ what: 'right', cases: [c.id], until: Infinity }, 5000);
      if (!r || r.played[0].error) return [];
      lines.set(c.id, Object.fromEntries(Object.entries(r.lines![c.id]).map(([f, l]) => [f, new Set(l)])));
      return r.played[0].failed.map((f) => ({ ...f, c }));
    }))).flat();
    if (!bad.length) return [];
    // The nearest cause first: the expect that failed the earliest.
    const one = bad.sort((a, b) => a.tick - b.tick || a.line - b.line)[0], { c } = one, textOf = (from: string, line: number): string => game.files.get(from)!.split('\n')[line - 1].trim();
    const said = textOf(c.from, one.line), { scene, input } = partAt(game, c, one.line), list = mends(game.files, scene, [said], input, lines.get(c.id));
    const got: Mend[] = [], sigs = new Map<Mend, Record<number, string>>();
    let i = 0;
    const places = (): string[] => [...new Set(got.map((k) => `${k.file}:${k.line}`))];
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < list.length && now() < until && places().length < TOLD) {
        const k = list[i++], r = await hands.do({ what: 'mend', cases: game.cases.filter((x) => touches(game, x, k.file)).map((x) => x.id), put: k, first: { case: c.id, line: one.line }, until });
        if (r?.mends) { got.push(k); sigs.set(k, r.sigs!); }
      }
    }));
    // The first few in the order they were tried, whichever thread came back first; one that takes a line out last.
    const nth = new Map(list.map((k, n) => [k.id, n])), told = new Set<string>();
    got.sort((a, b) => nth.get(a.id)! - nth.get(b.id)!);
    const kept = got.filter((k) => { const at = `${k.file}:${k.line}`; if (told.size < TOLD) told.add(at); return told.has(at); }).sort((a, b) => +(a.now === '') - +(b.now === '') || a.near - b.near || a.id - b.id);
    // Of a rule or a thing that is not there, there is no line to point at: what waits for it is said.
    const lack = absent(game.files, scene, bad.filter((b) => partAt(game, b.c, b.line).scene === scene).map((b) => textOf(b.c.from, b.line)), input).slice(0, 2).map((x) => `  missing ${x.text}`), head = `why ${c.from}:${one.line} ${said}`;
    if (!got.length) return lack.length ? [head, ...lack] : [`${head}: ${i < list.length ? `none of the ${i} one-line changes there was time for mends it, of ${list.length}` : `no one-line change of the game mends it (${i} played)`}`];
    const place = `${head}: ${[...new Set(kept.map((x) => `${x.file}:${x.line}`))].join(' or ')}`;
    if (kept.some((x) => apart(sigs.get(kept[0])!, sigs.get(x)!))) return [place, ...lack, `  each of these makes every expect hold, and they play differently, so no edit is offered (an expect that tells them apart would settle it; the cause may be elsewhere): ${holding(kept)}`];
    // `apply` compares the bytes of the file, which may have the line ends of Windows.
    const k = kept[0], ends = (s: string): string => (readFileSync(join(dir, k.file), 'utf8').includes('\r\n') ? s.replace(/\n/g, '\r\n') : s), e = edit(game.files.get(k.file)!, k);
    return [place, ...lack, `  try {"edits":[${JSON.stringify({ ...e, old: ends(e.old), new: ends(e.new) })}]}  (played: with it every expect holds; the cause may be elsewhere)`];
  } finally {
    await hands.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}
