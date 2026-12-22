// A sentence to a game that can be played, with an input that wins it and one that loses it. The same
// code runs in the page (page.ts), in the command (cli.ts) and in the MCP server (mcp.ts); no model.
import * as parts from './parts.ts';
import { pilot, replay } from './pilot.ts';
import type { Played } from './pilot.ts';
import { compose } from './place.ts';
import type { Game } from './place.ts';
import { missed, read } from './read.ts';
import { korean } from './table.ts';
import type { Table } from './table.ts';

export interface Made { table: Table; game?: Game; readMs: number; composeMs: number; missed: { of: number; n: number } }
export interface Proof { win?: Played; lose?: Played; replayed: boolean; seed: number; ms: number; tried: number }

/** The table and, when the sentence is one of a game, the game. */
export function make(sentence: string, seed = 1): Made {
  const t0 = performance.now(), table = read(sentence), t1 = performance.now();
  if (!table.ok) return { table, readMs: t1 - t0, composeMs: 0, missed: missed(table) };
  const game = compose(table, seed);
  return { table, game, readMs: t1 - t0, composeMs: performance.now() - t1, missed: missed(table) };
}

/** Plays it to both ends. A layout that cannot be won or lost by the pilot is not kept: the next seed is tried (`tried`). */
export function prove(table: Table, seed = 1, most = 6): { game: Game; proof: Proof } {
  const t0 = performance.now();
  let last: { game: Game; proof: Proof } | undefined;
  for (let i = 0; i < most; i++) {
    const game = compose(table, seed + i), two = game.keys.some((k) => k.who === 2);
    const win = pilot(game, parts, 'win'), lose = pilot(game, parts, 'lose'), won = win.end === 1, lost = lose.end === 2 || (two && lose.end === 1);
    const replayed = replay(game, parts, win) && replay(game, parts, lose);
    last = { game, proof: { win: won ? win : undefined, lose: lost ? lose : undefined, replayed, seed: seed + i, ms: performance.now() - t0, tried: i + 1 } };
    if (won && lost && replayed) break;
  }
  return last!;
}

/** The files of the game: an ordinary Kiln folder, its two inputs with what each must come to. */
export function files(m: Made, game: Game, proof: Proof, partsText: string): Record<string, string> {
  const two = game.keys.some((k) => k.who === 2), out: Record<string, string> = {
    'game.kiln': `${game.scene}\nexpect count win == 0 at 0\n`, 'parts.ts': partsText, 'kiln.json': '{"start": "game.kiln"}\n',
    'table.json': `${JSON.stringify(m.table, null, 1)}\n`,
    'about.json': `${JSON.stringify({ look: game.look, says: game.says, keys: game.keys, rules: game.lines, chosen: game.chosen, bind: game.bind, seed: proof.seed }, null, 1)}\n`,
  };
  if (proof.win) out['game.win.input'] = `# Wins it.\n${proof.win.input}\nexpect event win by ${proof.win.tick}\n`;
  if (proof.lose) out['game.lose.input'] = `# ${two ? 'The other one wins.' : 'Loses it.'}\n${proof.lose.input}\nexpect event ${two && proof.lose.end === 1 ? 'win' : 'lose'} by ${proof.lose.tick}\n`;
  return out;
}

const WHY: Record<string, [string, string]> = { word: ['모르는 말', 'a word it does not know'], rule: ['말은 알지만 규칙으로 못 옮긴 말', 'known, but no rule for it'], conflict: ['서로 어긋나는 말', 'at odds with another'] };
/** What was not understood, where and why. */
export const unreadLines = (t: Table): string[] => t.unread.map((u) => `${u.at![0]}-${u.at![1]} "${t.text.slice(...u.at!)}": ${WHY[u.why][korean(t) ? 0 : 1]}`);
export const REFUSED = (t: Table): string => (korean(t) ? '못 알아들었다' : 'Not understood');
export { parts };
