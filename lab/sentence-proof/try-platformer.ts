// The proof on a game of this repository, with its table written by hand (there is no reading yet).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game } from '../../src/prove.ts';
import { claims, keyClaims, verdict } from './claims.ts';
import { play } from './play.ts';
import type { Handed, KeyAct, Table } from './table.ts';

/** When the level's first tick is on the screen (asked of a play below). */
const OPENS = +(process.env.OPENS ?? 833.33);
export const dir = fileURLToPath(new URL('../../templates/platformer/', import.meta.url));
const KEY: Record<string, string> = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
/** A recorded input of the level, as keys: the title is left with Enter at 0.2 s, and the level opens 0.6 s later. */
function keysOf(file: string): KeyAct[] {
  const out: KeyAct[] = [{ ms: 200, key: 'Enter', down: true }, { ms: 300, key: 'Enter', down: false }], open = OPENS;
  for (const l of readFileSync(dir + file, 'utf8').split('\n')) { const m = /^(\d+) (\w+) (down|up)/.exec(l); if (m && KEY[m[2]]) out.push({ ms: open + (+m[1] * 1000) / 60, key: KEY[m[2]], down: m[3] === 'down' }); }
  return out;
}
const said = 'said' as const, S = 'Walk and jump, grab the coins; bats and the pit cost one of three lives; reach the flag to win.';
const at = (w: string): [number, number] => [S.indexOf(w), S.indexOf(w) + w.length];
export const table: Table = { v: 1, text: S, ok: true, place: [], feel: [], unread: [], counts: [{ id: 'score', start: 0 }, { id: 'life', start: 3, at: at('three lives'), by: said }], things: [
  { id: 'me', at: null, by: 'implied', n: 1, who: 1, move: 'keys-jump' }, { id: 't1', at: at('coins'), by: said, n: 'many', who: 0, move: 'still' }, { id: 't2', at: at('bats'), by: said, n: 'many', who: 0, move: 'still' },
  { id: 't3', at: at('pit'), by: said, n: 1, who: 0, move: 'still' }, { id: 't4', at: at('flag'), by: said, n: 1, who: 0, move: 'still' }], rules: [
  { when: ['touch', 'me', 't1'], do: [['gone', 't1'], ['add', 'score', 1]], at: at('grab the coins'), by: said },
  { when: ['touch', 'me', 't2'], do: [['add', 'life', -1]], at: at('bats'), by: said },
  { when: ['touch', 'me', 't3'], do: [['add', 'life', -1]], at: at('pit'), by: said },
  { when: ['touch', 'me', 't4'], do: [['win']], at: at('reach the flag'), by: said },
  { when: ['count', 'life', '<=', 0], do: [['lose']], at: at('three lives'), by: said }] };
export const handed: Handed = {
  look: [{ id: 'me', image: 'hero.svg' }, { id: 't1', image: 'coin.svg' }, { id: 't2', image: 'bat.svg' }, { id: 't4', image: 'flag.svg' }, { id: 't3', color: '#2a6fb0' }],
  says: { counts: { score: 'Coins: {n}', life: 'Lives: {n}' }, ends: { win: 'You made it', lose: 'Game over' } },
  keys: [{ key: 'ArrowLeft', does: 'left', who: 1 }, { key: 'ArrowRight', does: 'right', who: 1 }, { key: 'ArrowUp', does: 'jump', who: 1 }],
  win: keysOf('level.input'), lose: keysOf('level.over.input'),
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = performance.now(), g = await Game.open(process.argv[2] ?? dir), t1 = performance.now();
  const plays = [play(g, handed, 'win', handed.win, 40), play(g, handed, 'lose', handed.lose!, 40)];
  const go = handed.win.slice(0, 2), idle = play(g, handed, 'idle', go, 1.75), held = handed.keys.map((k) => play(g, handed, `${k.key} held`, [...go, { ms: 1400, key: k.key, down: true }], 1.75));
  const all = [...claims(table, handed, plays), ...keyClaims(table, handed, idle, held)];
  for (const c of all) console.log(c.v.padEnd(8), c.id.padEnd(30), c.why, c.at && c.v !== 'ok' ? `["${table.text.slice(...c.at)}"]` : '', c.v !== 'ok' && c.fix ? `fix: ${c.fix}` : '');
  console.log(verdict(all));
  console.log(`open ${(t1 - t0).toFixed(0)} ms, plays and claims ${(performance.now() - t1).toFixed(0)} ms, frames ${plays.map((p) => p.frames.length).join(' ')}`);
}
