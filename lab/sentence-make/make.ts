// A sentence to a game that can be played, with an input that wins it and one that loses it. The same
// code runs in the page (page.ts), in the command (cli.ts) and in the MCP server (mcp.ts); no model.
import * as parts from './parts.ts';
import { pilot, played, replay } from './pilot.ts';
import type { Played, Scripts } from './pilot.ts';
import { compose } from './place.ts';
import type { Game } from './place.ts';
import { missed, read } from './read.ts';
import { korean } from './table.ts';
import type { Table } from './table.ts';

const now = performance.now.bind(performance);
export interface Made { table: Table; game?: Game; readMs: number; composeMs: number; missed: { of: number; n: number } }
export interface Proof { win?: Played; lose?: Played; replayed: boolean; seed: number; ms: number; tried: number; /** For each rule an input that comes to it, and the tick; null: none was found. */ rules: Record<string, { input: 'win' | 'lose' | 'own'; tick: number; played?: Played } | null> }

/** The table and, when the sentence is one of a game, the game. */
export function make(sentence: string, seed = 1): Made {
  const t0 = now(), table = read(sentence), t1 = now();
  if (!table.ok) return { table, readMs: t1 - t0, composeMs: 0, missed: missed(table) };
  const game = compose(table, seed);
  return { table, game, readMs: t1 - t0, composeMs: now() - t1, missed: missed(table) };
}

/** Plays it to both ends. A layout that cannot be won or lost by the pilot is not kept: the next seed is tried (`tried`). */
export function prove(table: Table, seed = 1, most = 6, scripts: Scripts = parts, inputs: { win?: string; lose?: string } = {}): { game: Game; proof: Proof } {
  const t0 = now();
  let last: { game: Game; proof: Proof } | undefined;
  for (let i = 0; i < most; i++) {
    const game = compose(table, seed + i), two = game.keys.some((k) => k.who === 2);
    const win = inputs.win !== undefined ? played(game, scripts, inputs.win) : pilot(game, scripts, 'win'), lose = inputs.lose !== undefined ? played(game, scripts, inputs.lose) : pilot(game, scripts, 'lose'), won = win.end === 1, lost = lose.end === 2 || (two && lose.end === 1);
    const replayed = replay(game, scripts, win) && replay(game, scripts, lose);
    last = { game, proof: { win: won ? win : undefined, lose: lost ? lose : undefined, replayed, seed: seed + i, ms: now() - t0, tried: i + 1, rules: {} } };
    if (won && lost && replayed) break;
  }
  // Each rule is shown by an input that comes to it: one of the two, or one of its own.
  const { game, proof } = last!, names = [...game.scene.matchAll(/^entity (r\d+)$/gm)].map((m) => m[1]);
  for (const r of names) {
    const by = (['win', 'lose'] as const).find((k) => proof[k]?.fired[r] !== undefined);
    if (by) { proof.rules[r] = { input: by, tick: proof[by]!.fired[r] }; continue; }
    const p = pilot(game, scripts, r as `r${number}`, { ticks: 60 * 60 });
    proof.rules[r] = p.fired[r] === undefined || !replay(game, scripts, p) ? null : { input: 'own', tick: p.fired[r], played: p };
  }
  proof.ms = now() - t0;
  return last!;
}

/** The files of the game: an ordinary Kiln folder, its two inputs with what each must come to. */
export function files(m: Made, game: Game, proof: Proof, partsText: string, code?: string): Record<string, string> {
  const two = game.keys.some((k) => k.who === 2), out: Record<string, string> = {
    'game.kiln': `${game.scene}\nexpect count win == 0 at 0\n`, 'parts.ts': partsText, 'kiln.json': '{"start": "game.kiln"}\n',
    'table.json': `${JSON.stringify(m.table, null, 1)}\n`,
    'about.json': `${JSON.stringify({ look: game.look, says: game.says, keys: game.keys, rules: game.lines, chosen: game.chosen, bind: game.bind, seed: proof.seed, reached: Object.fromEntries(Object.entries(proof.rules).map(([r, x]) => [r, x && { input: x.input === 'own' ? `game.${r}.input` : `game.${x.input}.input`, tick: x.tick }])) }, null, 1)}\n`,
  };
  if (code !== undefined) { out['given.ts'] = code; out['game.kiln'] = out['game.kiln'].replace('use ./parts.ts', 'use ./parts.ts\nuse ./given.ts'); }
  if (proof.win) out['game.win.input'] = `# Wins it.\n${proof.win.input}\nexpect event win by ${proof.win.tick}\n`;
  if (proof.lose) out['game.lose.input'] = `# ${two ? 'The other one wins.' : 'Loses it.'}\n${proof.lose.input}\nexpect event ${two && proof.lose.end === 1 ? 'win' : 'lose'} by ${proof.lose.tick}\n`;
  for (const [r, x] of Object.entries(proof.rules)) if (x?.played) out[`game.${r}.input`] = `# Comes to rule ${r}.\n${x.played.input}\nexpect event ${r} by ${x.tick}\n`;
  return out;
}

const WHY: Record<string, [string, string]> = { word: ['모르는 말', 'a word it does not know'], rule: ['말은 알지만 규칙으로 못 옮긴 말', 'known, but no rule for it'], conflict: ['서로 어긋나는 말', 'at odds with another'] };
/** What was not understood, where and why. */
export const unreadLines = (t: Table): string[] => t.unread.map((u) => `${u.at![0]}-${u.at![1]} "${t.text.slice(...u.at!)}": ${WHY[u.why][korean(t) ? 0 : 1]}`);
export const REFUSED = (t: Table): string => (korean(t) ? '못 알아들었다' : 'Not understood');
export { parts };
