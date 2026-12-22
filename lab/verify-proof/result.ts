// What the prover hands to the answer. The prover (making broken copies, playing them, the 5 seconds, which line
// decides) fills a `Proof`; the promise's form, the hand-over, the words of the answer and its exit code are made
// from it here and in say.ts. Nothing in it is a sentence: a prover that has not looked at something leaves it
// out, and what is left out is never read as right.

/** A line of a file of the game: `text` is the line as it is. */
export interface Spot { file: string; line: number; text: string }

/** One `expect` that did not hold on the game as handed over. */
export interface Fail {
  /** The expect's own line, in a scene or a NAME.CASE.input. */
  at: Spot;
  /** What it saw instead (the note `kiln test` gives). */
  actual: string;
  /** Lines of the game whose change alone changes this expect's result; none: not found. */
  where: Spot[];
  /** What happened on the way: the events that matter, with their ticks. */
  saw: { tick: number; name: string }[];
  /** A change that was made and played, with every check of the promise passing on it. */
  fix?: { at: Spot; to: string };
}

/**
 * Why a check that holds is not shown.
 *   unbroken  no broken copy that changed the play of its cases made it fail
 *   no-act    it holds as well with the keys taken out, and its `Do` is not `none`
 *   blunt     a number of the game was changed and it still holds: `at` is that number's line
 *   looser    it was promised more strictly before: `before` is the line as it was, and it caught more
 *   not-run   no case played it to its end
 */
export type Why = 'unbroken' | 'no-act' | 'blunt' | 'looser' | 'not-run';
export interface Loose { why: Why; at: Spot; before?: string; to?: string; paste?: Paste }
/** A line of the promise that would show it: with the right value it fails on the copy that was missed. */
export interface Paste {
  file: string;
  /** Other questions: an answer to any one of them, or to the first, is enough. */
  or?: { expect: string; ask: string; from?: string }[];
  /** With a `?` where a value belongs: the prover does not say what the game does now, it asks what was asked for. */
  expect: string;
  /** The question the `?` stands for, to be answered from the request. */
  ask?: string;
  /** The word of the row that a value in it was taken from. */
  from?: string;
}

export interface Line { n: number; fails: Fail[]; loose: Loose[]; /** Copies that made it fail, of those that changed the play of its cases. */ broke: number; changed: number }

export interface Proof {
  lines: Line[];
  /** Lines whose change changed the play and made no check fail. `looks`: it changes only how things look (a size, a colour, a place on the screen): told, never held against the promise. */
  /**
   * `why`: when it is not that a change of the line goes unnoticed. `mend`: which side is to be changed, the game or the
   * promise (left out: the promise). `do`: what to do, in one line, to be told as it is.
   */
  unwatched: (Spot & { looks: boolean; why?: string; paste?: Paste; mend?: 'game' | 'promise'; do?: string })[];
  /** What is wrong with the game whatever it promises: a file that is not there, a play that comes out otherwise each time. */
  errors?: string[];
  /**
   * What the game does and CHECKS.md says nobody asked for (`> not asked: "line of the game": why`). Held against nothing,
   * but told in the first line of the answer with how many they are ("right, and 3 things nobody asked for"), at the same
   * weight. `said`: words of the request, or a row, that seem to speak of it all the same.
   */
  extra?: (Spot & { said?: string })[];
  /** Said of the game, held against nothing. */
  notes?: string[];
  copies: { played: number; of: number };
  ms: number;
}

/** wrong: a check of the promise does not hold, or the game has an error of its own, so the game is to be fixed. unproved: all hold, and something is not shown, so the promise is to be fixed. right: neither. */
export type Outcome = 'wrong' | 'unproved' | 'right';
export const CODE: Record<Outcome, number> = { right: 0, wrong: 1, unproved: 2 };

/** `numbers`: every check the promise lists. One the prover says nothing of is not shown. */
export function outcomeOf(p: Proof, numbers: number[]): Outcome {
  const by = new Map(p.lines.map((l) => [l.n, l]));
  if (p.errors?.length || p.lines.some((l) => l.fails.length)) return 'wrong';
  const shown = (n: number): boolean => { const l = by.get(n); return !!l && !l.loose.length && l.broke > 0; };
  if (!numbers.length || !numbers.every(shown) || p.unwatched.some((u) => !u.looks) || p.copies.played < p.copies.of || !p.copies.of) return 'unproved';
  return 'right';
}

/**
 * What judges a game. `dir` is only read. `still`: checks whose `Do` is `none`. `before`: checks that were promised
 * otherwise at first, with their lines then (`FILE: expect ...`). The whole answer is due `ms` after the call.
 */
export type Prover = (game: { dir: string; files: Record<string, string>; checks: number[]; still: number[]; before: { n: number; was: string[] }[] }, ms: number) => Promise<Proof>;
