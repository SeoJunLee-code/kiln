// The proof on a game of this repository, with its table written by hand (there is no reading yet).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Game } from '../../src/prove.ts';
import { claims, keyClaims, unsaid } from './claims.ts';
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
export const table: Table = { sentence: 'Walk and jump, grab the coins, bats and the pit take one of three lives, reach the flag to win.', unread: [], lines: [
  { row: 'thing', id: 'hero', role: 'player', origin: 'implied' }, { row: 'thing', id: 'coin', role: 'item', origin: 'said' }, { row: 'thing', id: 'bat', role: 'foe', origin: 'said' }, { row: 'thing', id: 'flag', role: 'goal', count: 1, origin: 'said' },
  { row: 'act', id: 'walk', player: 1, does: 'left-right', origin: 'said' }, { row: 'act', id: 'jump', player: 1, does: 'jump', origin: 'said' },
  { row: 'rule', id: 'grab', who: 'hero', when: 'touch', whom: 'coin', then: ['gone', 'score'], n: 1, origin: 'said' },
  { row: 'rule', id: 'bite', who: 'hero', when: 'touch', whom: 'bat', then: ['life'], n: -1, origin: 'said' },
  { row: 'rule', id: 'fall', who: 'hero', when: 'touch', whom: 'pit', then: ['life'], n: -1, origin: 'said' },
  { row: 'rule', id: 'home', who: 'hero', when: 'reach', whom: 'flag', then: ['win'], origin: 'said' },
  { row: 'thing', id: 'pit', role: 'ground', origin: 'said' },
  { row: 'end', id: 'won', side: 'win', origin: 'said' }, { row: 'end', id: 'lost', side: 'lose', n: 3, unit: 'times', origin: 'said' },
] };
export const handed: Handed = {
  look: [{ thing: 'hero', image: 'hero.svg' }, { thing: 'coin', image: 'coin.svg' }, { thing: 'bat', image: 'bat.svg' }, { thing: 'flag', image: 'flag.svg' }, { thing: 'pit', color: '#2a6fb0' }],
  says: { score: 'Coins: {n}', lives: 'Lives: {n}', win: 'You made it', lose: 'Game over' },
  keys: [{ key: 'ArrowLeft', act: 'walk', way: 'left' }, { key: 'ArrowRight', act: 'walk', way: 'right' }, { key: 'ArrowUp', act: 'jump', way: 'up' }],
  start: 'Enter', added: [], witness: { win: keysOf('level.input'), lose: keysOf('level.over.input') },
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t0 = performance.now(), g = await Game.open(process.argv[2] ?? dir), t1 = performance.now();
  const plays = [{ name: 'win', t: play(g, handed, handed.witness.win, 40) }, { name: 'lose', t: play(g, handed, handed.witness.lose!, 40) }];
  const go: KeyAct[] = handed.witness.win.slice(0, 2), at = 1400, idle = play(g, handed, go, 1.75), held = handed.keys.map((k) => ({ key: k.key, t: play(g, handed, [...go, { ms: at, key: k.key, down: true }], 1.75) }));
  const cs = [...claims(table, handed, plays), ...keyClaims(table, handed, idle, held), ...unsaid(table, handed, plays)];
  if (process.env.SHOW) console.log('level opens', plays[0].t.frames.find((f) => f.things.has('hero'))?.ms);
  for (const c of cs) console.log(c.v.padEnd(8), c.id.padEnd(14), c.why);
  console.log(`open ${(t1 - t0).toFixed(0)} ms, plays and claims ${(performance.now() - t1).toFixed(0)} ms, frames ${plays.map((p) => p.t.frames.length).join(' ')}`);
}
