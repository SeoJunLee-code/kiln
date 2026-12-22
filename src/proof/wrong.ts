// An expect does not hold: which line of the game decides it, and what would mend it. No model and no guess: lines are
// changed one at a time, those nearest to the expect first (mends.ts), and the game is played with each. A line is told
// when a change of it makes the expect hold; a change is offered when with it every expect of the game holds. That a
// change passes does not make it the cause: what is wrong may be somewhere else, and the answer says so.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Hands } from './hands.ts';
import { absent, mends } from './mends.ts';
import type { Change, Mend } from './mends.ts';
import { open, touches } from './plays.ts';

const now = (): number => performance.timeOrigin + performance.now();
/** Lines told, and characters of one line of the game. */
const TOLD = 3, WIDE = 100;
/** More expects than this do not hold: the game is not written yet, and no one line is what is wrong with it. */
const MANY = 12;
const cut = (s: string): string => (s.length > WIDE ? `${s.slice(0, WIDE - 3)}...` : s);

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
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-wrong-')), hands = new Hands(dir, tmp, Math.max(1, Math.min(4, availableParallelism())));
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
    const said = textOf(c.from, one.line), input = c.input ? game.files.get(c.input)! : '', list = mends(game.files, c.scene, [said], input, lines.get(c.id));
    const got: { k: Mend; mends: boolean }[] = [];
    let i = 0;
    const enough = (): boolean => new Set(got.filter((g) => g.mends).map((g) => `${g.k.file}:${g.k.line}`)).size >= TOLD;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < list.length && now() < until && !enough()) {
        const k = list[i++], r = await hands.do({ what: 'mend', cases: game.cases.filter((x) => touches(game, x, k.file)).map((x) => x.id), put: k, first: { case: c.id, line: one.line }, until });
        if (r?.flips) got.push({ k, mends: !!r.mends });
      }
    }));
    // A change that mends first, one that takes a line out last of its kind, then the nearer line.
    got.sort((a, b) => +b.mends - +a.mends || +(a.k.now === '') - +(b.k.now === '') || a.k.near - b.k.near || a.k.id - b.k.id);
    const out = [`why ${c.from}:${one.line} ${said}`], fix = got.find((g) => g.mends);
    // Lines that only turn this one expect are worth telling where none mends the game.
    const places = got.filter((g, n) => (!fix || g.mends) && got.findIndex((h) => h.k.file === g.k.file && h.k.line === g.k.line) === n).slice(0, TOLD);
    // Of a rule or a thing that is not there, there is no line to point at: what waits for it is said.
    for (const x of absent(game.files, c.scene, bad.filter((b) => b.c.scene === c.scene).map((b) => textOf(b.c.from, b.line)), input).slice(0, 2)) out.push(`  missing ${x.text}`);
    for (const g of places) out.push(`  where ${g.k.file}:${g.k.line} ${cut(g.k.was.trim() || `(${g.k.what})`)}`);
    // `apply` compares the bytes of the file, which may have the line ends of Windows.
    const ends = (s: string): string => (fix && readFileSync(join(dir, fix.k.file), 'utf8').includes('\r\n') ? s.replace(/\n/g, '\r\n') : s), e = fix && edit(game.files.get(fix.k.file)!, fix.k);
    if (e) out.push(`  try {"edits":[${JSON.stringify({ ...e, old: ends(e.old), new: ends(e.new) })}]}  (played: with it every expect holds; the cause may be elsewhere)`);
    if (out.length === 1) return [`${out[0]}: ${i < list.length ? `none of the ${i} changes there was time for makes it hold, of ${list.length}` : `no one line changed makes it hold (${i} changes played)`}`];
    return out;
  } finally {
    await hands.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}
