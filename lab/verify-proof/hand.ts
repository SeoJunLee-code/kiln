// The hand-over: a folder with a game and its promise goes in, the answer comes out. Two steps, the same for the
// command (cli.ts) and for MCP (mcp.ts): `promise` before the game is written, `prove` each time it was changed.
import { existsSync } from 'node:fs';
import { keep } from './keep.ts';
import { filesOf, told } from './promise.ts';
import { CODE } from './result.ts';
import type { Outcome, Prover } from './result.ts';
import { answer } from './say.ts';

export const LIMIT = 5000;
export interface Out { text: string; outcome?: Outcome; code: number }
/** The prover, once there is one (prove.ts, made apart from this). */
const theirs = async (): Promise<Prover | undefined> => {
  const at = new URL('prove.ts', import.meta.url);
  return existsSync(at) ? ((await import(at.href)) as { prove: Prover }).prove : undefined;
};

/** Keeps the promise as it is now, and says what stands in the way of judging it. The game need not be there. */
export function promise(dir: string): Out {
  const files = filesOf(dir), t = told(files), k = keep(dir, files);
  // Before the game there are no expects: those faults come with `prove`.
  const faults = t.faults.filter((f) => k.first.game || k.changes || !/ has no expect /.test(f));
  return { text: [...faults.map((f) => `promise ${f}`), `${t.rows.length} checks told; mark ${k.first.mark}${k.changes ? `, changed ${k.changes} time${k.changes === 1 ? '' : 's'} since` : ''}`, faults.length ? 'not yet: the promise cannot be read whole' : 'told', ''].join('\n'), code: faults.length ? 2 : 0 };
}

/** `since`: when the time began, by performance.now(): 0 is the start of the process. */
export async function prove(dir: string, by?: Prover, since = performance.now(), ms = LIMIT): Promise<Out> {
  const files = filesOf(dir), t = told(files), kept = keep(dir, files), scenes = Object.keys(files).filter((f) => f.endsWith('.kiln'));
  if (!scenes.length) return { text: `${dir}: no .kiln here, so no game to prove\nunproved: write the game first\n`, outcome: 'unproved', code: CODE.unproved };
  const prover = by ?? (await theirs());
  if (!t.faults.length && !prover) return { text: 'no prover here yet (lab/verify-proof/prove.ts)\nunproved\n', outcome: 'unproved', code: CODE.unproved };
  const proof = t.faults.length ? undefined : await prover!({ dir, files, checks: t.rows.map((r) => r.n), still: t.rows.filter((r) => /^none$/i.test(r.act)).map((r) => r.n), before: kept.now.map(({ n, was }) => ({ n, was })) }, ms - (performance.now() - since));
  return answer({ dir, scenes, told: t, kept, proof, ms: performance.now() - since });
}

/** The form, for an agent that has not seen it. */
export const HOW = `Two steps. The engine judges your game against your own promise, without a model, in 5 seconds.

1. Before the game, write CHECKS.md in its folder and tell it (promise DIR):

> request: the request, word for word
| # | Is | Do | See | Words |
|---|---|---|---|---|
| 1 | control | press left, right | the cat goes that way | the cat |
| 2 | rule | touch a fish | the fish is gone and the score is one more | catches falling fish |
| 3 | lose | miss three fish | it ends at the third, not at the second | miss three and it ends |
| 4 | win | catch ten | it is won | (decided) |

Is: control, rule, thing, win or lose. A control row must be there, and a win and a lose row; a game that has
none says '> no win: why' or '> no lose: why'. Do: 'none' when nothing is pressed. Words: the words of the
request the row stands for, or (decided) when the request did not say it.

2. Write the game: SCENE.kiln, its scripts, and for each check an input that shows it, SCENE.CASE.input:

# check 3
expect count lose == 0 at 379
expect count lose == 1 at 380
1 right down
40 right up

Then prove DIR. The last line is one of three:
right      every check holds, and each one fails on a copy of the game that was broken where it matters
wrong      a check does not hold: change the game, at the line it names
unproved   a check holds but would hold for a broken game too, or a rule of the game has no check: change the promise
The first promise is kept outside the folder. A changed promise is told with what it was.
`;
