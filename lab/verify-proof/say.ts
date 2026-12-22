// The answer an agent gets for a game and its promise: one of three words at the end, and above it, for each
// check, what an agent needs to go on: the line, what was seen, a command that shows it again, what to change.
// `wrong` says to change the game and `unproved` to change the promise; neither is ever told as the other.
import type { Kept } from './keep.ts';
import { LIST, apart } from './promise.ts';
import type { Told } from './promise.ts';
import { CODE, outcomeOf } from './result.ts';
import type { Fail, Loose, Outcome, Paste, Proof, Spot } from './result.ts';

const spot = (s: Spot): string => (s.file ? `${s.file}:${s.line}  ${s.text.trim()}` : s.text.trim());
const paste = (p?: Paste): string[] => (p ? [`  paste   in ${p.file}: ${p.expect.trim()}`] : []);
const cut = (s: string, n = 140): string => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
/** How to see a case again, for a promise line in an input file or in the scene. */
export const again = (dir: string, scene: string, at: Spot): string => `node src/cli.ts run ${dir}/${scene}${at.file.endsWith('.input') ? ` --input ${dir}/${at.file}` : ''} --events`;
/** The scene a case is of: NAME.CASE.input goes with NAME.kiln. */
export const sceneOf = (file: string, scenes: string[]): string => scenes.find((s) => s === file) ?? scenes.filter((s) => file.startsWith(`${s.slice(0, -5)}.`)).sort((a, b) => b.length - a.length)[0] ?? scenes[0];

const LOOSE: Record<Loose['why'], [is: string, fix: string]> = {
  unbroken: ['no broken copy of the game makes it fail', 'expect the thing that this check is about: what changes, to how much, and at which tick'],
  'no-act': ['it holds as well with no key pressed', "expect the state just before the act too, so that the act is what changes it (or write 'none' under Do)"],
  blunt: ['it holds with another number in the game', 'expect the number itself (==), at the tick it is reached and at the tick before'],
  looser: ['it was promised more strictly before, and caught more', 'put the line back as it was, and change the game'],
  'not-run': ['no case plays it to its end', "give it a NAME.CASE.input with its keys, or a tick that is reached"],
};
const loose = (l: Loose): string[] => {
  const [is, fix] = LOOSE[l.why];
  return [`  ${spot(l.at)}`, `  why     ${is}${l.why === 'blunt' && l.to ? `: ${l.to}` : ''}`, ...(l.before ? [`  before  ${l.before}`] : []), `  fix     ${fix}`, ...paste(l.paste)];
};
const fail = (f: Fail, dir: string, scenes: string[]): string[] => [
  `  ${spot(f.at)} -- ${f.actual}`,
  ...(f.where.length ? f.where.slice(0, 3).map((w) => `  where   ${spot(w)}`) : ['  where   not found: no single line of the game decides it']),
  ...(f.saw.length ? [`  saw     ${cut(f.saw.map((e) => `${e.name} at ${e.tick}`).join(', '))}`] : []),
  `  again   ${again(dir, sceneOf(f.at.file, scenes), f.at)}`,
  f.fix ? `  fix     ${f.fix.at.file}:${f.fix.at.line}  ${f.fix.at.text.trim()}  ->  ${f.fix.to.trim()}  (played: with this every check holds; the cause may be elsewhere)` : '  fix     none found: no change of one line makes every check hold',
];

/** Which side is to be changed for a thing nobody watches. Without a word on it, the promise; one that names no line of either is neither's (a part of the engine that is not there). */
const sideOf = (u: Proof['unwatched'][number]): 'game' | 'promise' | 'none' => u.mend ?? (u.file ? 'promise' : 'none');

/** `proof`: none when the promise cannot be judged as it is written (then `told.faults` says why). */
export function answer(o: { dir: string; scenes: string[]; told: Told; kept?: Kept; proof?: Proof; /** From the start of the process or the call, when it is not the prover's own time that is to be told. */ ms?: number }): { text: string; outcome: Outcome; code: number } {
  const { told, kept } = o, out: string[] = [], errors = o.proof?.errors ?? [];
  // An error of the game's own stands by itself, not under the check it was handed over with.
  const proof = o.proof && { ...o.proof, lines: o.proof.lines.map((l) => ({ ...l, fails: l.fails.filter((f) => !errors.includes(f.actual)) })) };
  let outcome: Outcome = 'unproved';
  const sides = new Set<'game' | 'promise' | 'none'>();
  for (const f of told.faults) out.push(`promise ${f}`);
  if (proof && !told.faults.length) {
    outcome = outcomeOf(proof, told.rows.map((r) => r.n));
    for (const e of errors) out.push(`error in the game, whatever it promises: ${e}`);
    for (const r of told.rows) {
      const l = proof.lines.find((x) => x.n === r.n), what = cut(`${r.act} -> ${r.see}`, 90);
      if (!l) out.push(`check ${r.n} not shown -- ${what}`, '  why     it was not looked at');
      else if (l.fails.length) out.push(`check ${r.n} WRONG -- ${what}`, ...l.fails.flatMap((f) => fail(f, o.dir, o.scenes)));
      // Copies are played once every check holds.
      else if (outcome === 'wrong' && !l.loose.length && !l.changed) out.push(`check ${r.n} held, not sifted`);
      else if (l.loose.length || !l.broke) out.push(`check ${r.n} not shown -- ${what}`, ...l.loose.flatMap(loose), ...(l.loose.length ? [] : ['  why     no broken copy of the game made it fail']));
      else out.push(`check ${r.n} shown: ${l.broke} of ${l.changed} broken copies that change its play make it fail`);
    }
    for (const u of proof.unwatched.filter((x) => !x.looks)) {
      const side = sideOf(u);
      sides.add(side);
      out.push(`${side === 'game' ? 'mend the game:' : side === 'none' ? 'not judged:' : 'nobody watches'} ${spot(u)}`, `  why     ${u.why ?? 'changed, the game plays otherwise and every check still holds'}`,
        `  fix     ${u.do ?? (u.why ? 'a case that comes to it and a check for what it does, or take it out' : 'a check for what this line does, or take the line out')}`, ...paste(u.paste));
    }
    if (told.rows.some((r) => !(proof.lines.some((l) => l.n === r.n && !l.loose.length && l.broke > 0))) || proof.copies.played < proof.copies.of) sides.add('promise');
    const looks = proof.unwatched.filter((x) => x.looks);
    if (looks.length) out.push(`note: ${looks.length} lines that change only how it looks are watched by no check (not held against it): ${looks.slice(0, 6).map((l) => `${l.file}:${l.line}`).join(' ')}${looks.length > 6 ? ' ...' : ''}`);
  }
  // Once, however many there are: such a line is made from what the game does now, right or wrong.
  if (out.some((l) => l.startsWith('  paste   '))) out.push('note: hold each paste line against the request before you put it in: it says what the game does now, so in a wrong game it makes the wrong thing the promise');
  for (const n of proof?.notes ?? []) out.push(`note: ${n}`);
  const { nobody, strange } = apart(told);
  if (nobody.length) out.push(`note: words of the request no check stands for: ${nobody.join(', ')}`);
  for (const s of strange) out.push(`note: check ${s.n} stands for '${s.word}', which is not in the request`);
  const own = told.rows.filter((r) => r.own);
  if (own.length) out.push(`note: decided by the writer, not asked for: check ${own.map((r) => r.n).join(', ')}`);
  for (const w of told.without) out.push(`note: the writer says there is no ${w.is}: ${w.why}`);
  if (kept) {
    const f = kept.first;
    out.push(`promise first told ${f.at.slice(0, 19)}Z, mark ${f.mark}${f.game ? ', with a game already there: nothing shows that it was told before the game' : ', before there was a game'}${kept.cut ? '; its record was changed by hand' : ''}`);
    if (kept.now.length) out.push(`promise changed since then (${kept.changes} time${kept.changes === 1 ? '' : 's'}):`);
    for (const c of kept.now) {
      const gone = c.was.filter((l) => !c.is.includes(l)), come = c.is.filter((l) => !c.was.includes(l));
      out.push(...gone.map((l) => `  check ${c.n} was  ${l}`), ...come.map((l) => `  check ${c.n} now  ${l}`));
      if (!gone.length && !come.length) out.push(`  check ${c.n} has its lines in another order`);
    }
  }
  if (proof && !told.faults.length) {
    const wrong = proof.lines.filter((l) => l.fails.length).length, shown = told.rows.filter((r) => proof.lines.some((l) => l.n === r.n && !l.fails.length && !l.loose.length && l.broke > 0)).length, held = outcome === 'wrong' ? told.rows.filter((r) => proof.lines.some((l) => l.n === r.n && !l.fails.length && !l.loose.length && !l.changed)).length : 0;
    out.push(`${told.rows.length} checks: ${shown} shown, ${wrong} wrong, ${held ? `${held} held and not sifted, ` : ''}${told.rows.length - shown - wrong - held} not shown; ${proof.copies.played} of ${proof.copies.of} broken copies played${proof.copies.played < proof.copies.of ? ' (the time ran out: what the others would show is not known)' : ''}; ${((o.ms ?? proof.ms) / 1000).toFixed(1)} s`);
  }
  // The last line is what is acted on: a promise loosened where the game is at fault would hide the fault.
  const unproved = (): string => sides.has('none') ? 'see "not judged" above; neither the game nor the promise is at fault'
    : !sides.has('game') ? `change ${LIST} and its expects`
    : !sides.has('promise') ? `change the game where it says "mend the game" above, not ${LIST} and its expects`
    : `change the game where it says "mend the game" above, and ${LIST} and its expects for the rest`;
  out.push('not claimed: that the promise is what was asked for');
  out.push(outcome === 'right' ? 'right: the game does what its promise says' : outcome === 'wrong' ? `wrong: ${errors.length ? 'put right first what is told as an error; ' : ''}change the game, not ${LIST} and its expects` : `unproved: ${unproved()}${proof && !told.faults.length ? '; no check was seen to fail' : ''}`);
  return { text: `${out.join('\n')}\n`, outcome, code: CODE[outcome] };
}
