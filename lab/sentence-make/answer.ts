// What an agent is told: text, one fact a line. The game is written as a folder it can test and change.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REFUSED, files, make, prove, unreadLines } from './make.ts';

const PARTS = readFileSync(new URL('./parts.ts', import.meta.url), 'utf8');
let nth = 0;
/** Makes the game of a sentence into `out` (a new folder under the system's temporary one when not said). */
export function answer(sentence: string, out?: string): { ok: boolean; text: string; dir?: string } {
  const t0 = performance.now(), m = make(sentence), t = m.table, ms = (v: number): string => `${v.toFixed(1)} ms`, L: string[] = [];
  const unread = unreadLines(t);
  if (!m.game) {
    L.push(`fail ${REFUSED(t)}: no game was made`, ...unread.map((u) => `unread ${u}`), 'next: say who the player is, what is done to what, and how it is won or lost (a cat catches falling fish; miss three and it ends)');
    return { ok: false, text: `${L.join('\n')}\n` };
  }
  const { game, proof } = prove(t), dir = out ? resolve(out) : join(tmpdir(), `kiln-sentence-${process.pid}-${++nth}`);
  mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files(m, game, proof, PARTS))) writeFileSync(join(dir, f), text);
  L.push(`game ${dir}`, ...game.keys.map((k) => `key ${k.who > 1 ? '2: ' : ''}${k.key}: ${k.does}`), ...game.lines.map((l) => `rule ${l}`));
  for (const c of t.things) L.push(`thing ${c.id} ${c.at ? `${c.at[0]}-${c.at[1]} "${t.text.slice(...c.at)}"` : '(not in the sentence)'} x${c.n} ${c.who ? `player ${c.who} ` : ''}${c.move} -> ${game.bind[c.id] ?? '-'}`);
  for (const r of t.rules) L.push(`table ${r.by} ${r.when.map((v) => v ?? '?').join(' ')}${r.if ? ` if ${r.if.map((v) => v ?? '?').join(' ')}` : ''} > ${r.do.map((d) => d.join(' ')).join(', ')}`);
  for (const c of game.chosen) L.push(`chosen ${c.what} = ${c.value} (the sentence does not say)`);
  L.push(...unread.map((u) => `unread ${u}`));
  L.push(`win ${proof.win ? `game.win.input, tick ${proof.win.tick}` : 'NO INPUT FOUND'}`, `lose ${proof.lose ? `game.lose.input, tick ${proof.lose.tick}` : 'NO INPUT FOUND'}`);
  L.push(unread.length ? 'next: say the unread words another way, or add their rule to game.kiln (a `rule` line; parts.ts lists the words)' : `next: node src/cli.ts test ${dir}; to change it, change a rule or thing line of game.kiln`);
  // ok: every word came to something in the game, and it is won and lost. Anything less says so.
  const full = !unread.length && !!proof.win && !!proof.lose;
  L.push(`${full ? 'ok' : !proof.win || !proof.lose ? 'fail no input that ends it both ways;' : 'part the game leaves out the unread words;'} read ${ms(m.readMs)}, made ${ms(m.composeMs)}, proved ${ms(proof.ms)}, all ${ms(performance.now() - t0)}; unread ${m.missed.n} of ${m.missed.of} words`);
  return { ok: full, text: `${L.join('\n')}\n`, dir };
}
