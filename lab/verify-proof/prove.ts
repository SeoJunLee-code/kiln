// The prover of result.ts: is the game what its promise says, and does the promise say anything. No
// model and no judge; the work is in engine/ (verify.ts says how). Here only the shape is made.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tagsIn } from '../../src/speccheck.ts';
import { asked } from './engine/ask.ts';
import type { Ask } from './engine/ask.ts';
import type { Copy } from './engine/copies.ts';
import { remember } from './engine/memory.ts';
import { open } from './engine/plays.ts';
import { before, verify } from './engine/verify.ts';
import type { Place, Verdict } from './engine/verify.ts';
import type { Fail, Line, Loose, Paste, Proof, Prover, Spot } from './result.ts';

/** Reasons result.ts has no word for: told among the unwatched, with their own. */
const APART = new Set<string>(['blind', 'off', 'number', 'seen']);
/** The first line of a check, as it is now. */
const own = (v: Verdict, n: number, line: (f: string, n: number) => Spot): Spot => { const at = v.first?.[n]; return at ? line(at.from, at.line) : { file: '', line: 0, text: '' }; };

/**
 * Sieve 5: the check as it was (`FILE: expect ...`), put in the place of what it is now, in a copy of the game as it is
 * now. When more broken copies broke it then, it has been loosened: the lines as they were. One that
 * does not hold of the game as it is now says nothing here: a tick is often put right once the game is there (what was
 * changed is told beside the answer all the same).
 */
async function looser(dir: string, w: { n: number; was: string[] }): Promise<string | undefined> {
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-before-')), at = join(tmp, 'game');
  try {
    cpSync(dir, at, { recursive: true });
    const by = new Map<string, string[]>();
    for (const l of w.was) { const m = /^(\S+?):\s*(expect .*)$/.exec(l); if (m) (by.get(m[1]) ?? by.set(m[1], []).get(m[1])!).push(m[2]); }
    if (!by.size) return undefined;
    for (const f of readdirSync(at).filter((x) => /\.(kiln|input)$/.test(x))) {
      const text = readFileSync(join(at, f), 'utf8'), gone = new Set(tagsIn(text, f).filter((t) => t.kind === 'check' && t.n === w.n).flatMap((t) => t.expects)), old = by.get(f);
      if (gone.size || old) writeFileSync(join(at, f), `${text.split(/\r?\n/).filter((_, i) => !gone.has(i + 1)).join('\n').trimEnd()}\n${old ? `\n# check ${w.n}\n${old.join('\n')}\n` : ''}`);
    }
    const o = { budget: 5, row: w.n, count: true }, then = await verify(at, o), now = await verify(dir, o);
    return !then.failed.length && (then.rows[0]?.broke ?? 0) > (now.rows[0]?.broke ?? 0) ? w.was.filter((l) => /: expect /.test(l)).join('; ') : undefined;
  } catch { return undefined; } finally { rmSync(tmp, { recursive: true, force: true }); }
}

export const prove: Prover = async ({ dir, files, checks, still, before: was }, ms): Promise<Proof> => {
  const t0 = performance.now(), line = (file: string, n: number): Spot => ({ file, line: n, text: (files[file] ?? (existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '')).split(/\r?\n/)[n - 1] ?? '' });
  const v = await verify(dir, { budget: ms / 1000, began: performance.timeOrigin + t0, still }), spot = (k: Copy | Place): Spot => line(k.file, k.line);
  // What a line would be is asked, not told (engine/ask.ts).
  const game = open(dir), paste = (file: string, expect: string, or: string[] = [], n?: number): Paste => { const ask = (l: string): Ask => asked(l, n === undefined ? '' : game.rows[n]?.text ?? '', v.bases?.[file], files['CHECKS.md']); return { file, ...ask(expect), ...(or.length ? { or: or.map(ask) } : {}) }; };
  const best = v.mend?.fix[0], fix = best && { at: spot(best), to: best.now ?? '' };
  const lines: Line[] = checks.map((n) => {
    const r = v.rows.find((x) => x.n === n), fails: Fail[] = v.failed.filter((f) => f.check.includes(n)).map((f) => ({ at: line(f.from, f.line), actual: f.note, where: (v.mend?.of1[`${f.case} ${f.line}`] ?? []).slice(0, 5).map(spot), saw: before(f), ...(fix ? { fix } : {}) }));
    const loose: Loose[] = (r?.loose ?? []).filter((l) => !APART.has(l.why)).map((l) => ({ why: l.why as Loose['why'], at: line(l.from, l.line), ...(l.to ? { to: /say by/.test(l.to) ? 'say a tick nearer to when it is to come' : 'say with == which one it is to be, by the request' } : {}), ...(l.add ? { paste: paste(l.from, l.add, l.or, n) } : {}) }));
    return { n, fails, loose, broke: r?.broke ?? 0, changed: r?.changed ?? 0 };
  });
  // A line that is not there cannot be pointed at: what waits for it is said, with the first promise that failed.
  const f0 = v.mend && lines.flatMap((l) => l.fails).find((f) => f.at.file === v.mend!.of.from && f.at.line === v.mend!.of.line);
  if (f0 && v.mend!.absent.length) f0.actual += `; missing: ${v.mend!.absent.map((x) => x.text).join('; ')}`;
  // An expect under no check is a promise all the same: it stands with the first.
  lines[0]?.fails.push(...v.failed.filter((f) => !f.check.length).map((f) => ({ at: line(f.from, f.line), actual: f.note, where: (v.mend?.of1[`${f.case} ${f.line}`] ?? []).slice(0, 5).map(spot), saw: before(f), ...(fix ? { fix } : {}) })));
  // What failed once and is not there any more (engine/memory.ts).
  const all = game.cases.flatMap((c) => c.tags.map((t) => ({ n: t.n, line: `${c.from}: ${line(c.from, t.line).text}` })));
  const { bent, cut } = v.cannot ? { bent: [], cut: false } : remember(dir, all, v.failed.filter((f) => f.line && !/^E K/.test(f.note)).flatMap((f) => f.check.map((n) => ({ n, line: `${f.from}: ${line(f.from, f.line).text}`, actual: f.note }))), files['CHECKS.md'] ?? '');
  // Loosened since it was first told? Only of a check that holds, and only when its lines are others than they were.
  if (v.answer !== 'wrong') for (const w of was) {
    const l = lines.find((x) => x.n === w.n), old = l && (await looser(dir, w));
    if (l && old) l.loose.push({ why: 'looser', at: l.loose[0]?.at ?? own(v, w.n, line), before: old });
  }
  const rest = { played: v.copies.played - v.copies.must + v.copies.late, of: v.answer === 'wrong' ? 0 : v.copies.all - v.copies.must, told: (v.rest ?? []).filter((k, i, xs) => xs.findIndex((x) => x.file === k.file && x.line === k.line) === i) };
  const seen = new Set<string>(), once = <T extends Spot>(xs: T[]): T[] => xs.filter((x) => { const k = `${x.file}:${x.line} ${x.text}`; return !seen.has(k) && seen.add(k); });
  return {
    lines,
    unwatched: once([
      ...bent.filter((b) => !b.words).map((b) => ({ file: '', line: 0, text: `check ${b.n} failed as \`${b.was}\` (${b.actual}), and now it ${b.now.length ? `says \`${b.now.slice(0, 3).join('; ')}\`` : 'is taken out'}`, looks: false, why: 'the promise was changed to fit the game', mend: 'game' as const, do: `put the line back and change the game; or, if the line was wrong, say in CHECKS.md, above or under the table, which words of the request it went against: > changed ${b.n}: "words of the request"` })),
      ...(v.cannot ?? []).map((x) => ({ file: '', line: 0, text: x, looks: false, why: 'the engine lacks a part of its own on this machine, so nothing was judged', do: 'install it (npm ci --prefix backends/rapier) and prove again: neither the game nor the promise is at fault' })),
      ...v.unpromised.map((k) => { const a = v.adds?.find((x) => x.of.includes(k.was.trim())); return { ...spot(k), looks: false, do: `say in a row of CHECKS.md what this is to do, by the request, and answer the question under a check of it; or, when the request does not ask for it, write above or under the table: > not asked: "${k.was.trim()}": why it is there`, ...(a ? { paste: paste(a.to, a.line, a.or) } : {}) }; }),
      ...v.rows.flatMap((r) => (r.loose ?? []).filter((l) => APART.has(l.why)).map((l) => ({ ...line(l.from, l.line), looks: false, why: `check ${r.n}: ${l.text ?? 'it speaks of what is to be seen, and its expects ask of nothing that is on the screen'}`, ...(l.mend ? { mend: l.mend } : {}), ...(l.do ? { do: l.do } : l.why === 'blind' ? { do: 'expect what is on the screen: NAME.label.text, a thing gone, a scene that opens' } : l.add ? {} : { do: 'expect the thing itself that the row speaks of: what changes, to how much, and at which tick' }), ...(l.add ? { paste: paste(l.from, l.add, l.or, r.n) } : {}) }))),
      ...v.untouched.map((k) => ({ ...spot(k), looks: false, why: 'no play of the promise comes to it', mend: 'promise' as const, do: `a case (NAME.CASE.input) that comes to it, and a check for what it does; or take the line out of the game; or, when the request does not ask for it, write above or under the table: > not asked: "${k.was.trim()}": why it is there` })),
      ...(v.look?.unseen ?? []).map((x) => ({ file: '', line: 0, text: x, looks: false, why: 'a person playing meets this', mend: 'game' as const, do: /: ./.test(x) ? x.slice(x.indexOf(': ') + 2) : 'put it where it can be seen, or make it do what it says' })),
      ...(v.left ?? []).map((x) => ({ file: x.scene, line: 0, text: x.key, looks: false, why: x.text ?? `played again (${x.at}) it is not what it was at the first start (${x.was})`, mend: 'game' as const, do: `${x.text ? 'mend it; or, when it is to be so,' : 'start it anew; or, when it is to stay,'} write above or under the table: > kept: "${x.key}": why it stays` })),
      ...(v.unlike ?? []).map((x) => ({ file: '', line: 0, text: x, looks: false, why: 'things of one kind by their names, and they do not do the same', mend: 'game' as const, do: 'give it what the others have, or a name of its own' })),
      ...(v.hidden ?? []).map((h) => ({ ...line(h.from, h.line), looks: false, why: `check ${h.n} names '${h.name}', and on the screen it is ${h.how === 'covered' ? 'behind something' : h.how === 'blends' ? 'of the colour of what is around it' : h.how === 'clear' ? 'transparent' : 'outside of what is shown'} then`, mend: 'game' as const, do: h.hint ?? 'put it where it can be seen then, or give it a colour of its own' })),
      ...(v.self ?? []).map((f) => ({ ...line(f.from, f.line), looks: false, why: `it does not hold (${f.note}), but the player draws an edge on a control under the pointer by itself, so the state does not say what a person sees`, do: 'expect what the control does, not its colour, or give it a theme' })),
      ...(v.looks ?? []).map((k) => ({ ...spot(k), looks: true })),
    ]),
    copies: { played: v.copies.must - v.copies.late, of: v.copies.must },
    ...(v.extra?.length ? { extra: v.extra.map((k) => ({ ...line(k.file, k.line), ...(k.said ? { said: k.said } : {}) })) } : {}),
    errors: [...(v.look?.errors ?? []), ...v.twice],
    notes: [
      ...bent.filter((b) => b.words).map((b) => `check ${b.n} was changed after it failed: \`${b.was}\` (${b.actual})${b.now.length ? ` -> \`${b.now.slice(0, 3).join('; ')}\`` : ', taken out'}; by "${b.words}" of the request`),
      ...(cut ? ['the record of what failed before was changed by hand'] : []),
      ...(v.look?.notes ?? []),
      ...(v.wide ?? []),
      ...(v.unsaid ?? []).map((k) => `no expect can say what ${k.file}:${k.line} '${k.was.trim()}' does (the engine fills it in as it draws): a person has to look`),
      ...(v.untested?.length ? [`no play tells ${v.untested.length} condition${v.untested.length > 1 ? 's' : ''} from the opposite: ${v.untested.slice(0, 4).map((k) => `${k.file}:${k.line} ${k.what}`).join('; ')}`] : []),
      ...(rest.of ? [`${rest.played} of ${rest.of} more copies, each with one sum or number of a script another one, played as time allowed; no part of the verdict${rest.told.length ? `. Changed and noticed by no check: ${rest.told.slice(0, 5).map((k) => `${k.file}:${k.line}`).join(' ')}${rest.told.length > 5 ? ` and ${rest.told.length - 5} more` : ''}` : ''}`] : []),
    ],
    ms: Math.round(performance.now() - t0),
  };
};
