// Which games the three ways are asked for: well-known games by kind, one of each kind drawn by lot. The kinds and the names
// were committed before the draw, and the draw before any request was written (git log of this folder).
//   node bench/versus3/pool.ts            the draw, and the SHA-256 of each request that is written
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rng } from '../../scripts/ttvg.ts';

/** Where the requests, checks, right and broken games are: here, or in VERSUS3_GAMES, a folder outside the checkout with the same parts and a
 * games.json (the games of the finish exam, which are locked: bench/finish/pack.ts). */
export const AWAY = process.env.VERSUS3_GAMES ? resolve(process.env.VERSUS3_GAMES) : undefined, GAMES = AWAY ? pathToFileURL(`${AWAY}/`) : new URL('./', import.meta.url);
/** Whether a log names that folder (and not another whose name begins the same): who looked in there has seen what it may not. */
export const lookedIn = (log: string, dir = AWAY): boolean => !!dir && log.split(dir).slice(1).some((rest) => !/^[\w.-]/.test(rest));
/** The environment of an agent: it is not told where that folder is. */
export function apart(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv { const out = { ...env }; delete out.VERSUS3_GAMES; delete out.VERSUS3_PLUGS; return out; }
export const listOf = <T>(name: string, here: T[]): T[] => (!AWAY ? here : existsSync(new URL(name, GAMES)) ? JSON.parse(readFileSync(new URL(name, GAMES), 'utf8')) as T[] : []);

/** Three of each kind. Left out: what this repository was already measured on (an endless runner, a 3D lap race, a Life editor: S1, S2, S4). */
export const POOL: Record<string, string[]> = {
  '2d-action': ['invaders', 'asteroids', 'frogger'],
  '2d-physics': ['breakout', 'slingshot', 'pinball'],
  '2d-puzzle': ['sokoban', 'snake', 'falling-blocks'],
  menus: ['clicker-shop', 'memory-cards', 'quiz'],
  '3d-moving': ['3d-coins', 'first-person-maze', 'tunnel-flyer'],
  '3d-physics': ['bowling', 'roll-a-ball', 'block-tower'],
};
/** Not chosen here: the SHA-256 of the official Godot 4.8 for Linux, as bench/physversus/setup.sh has pinned it since before this folder. */
export const SEED = 'df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893';

/** One game of each kind, and the order in which a small run takes them. */
export function draw(seed = SEED): { kind: string; game: string }[] {
  if (AWAY) return listOf<{ kind: string; game: string }>('games.json', []);
  const next = rng(seed), left = Object.entries(POOL).map(([kind, games]) => ({ kind, game: games[Math.floor(next() * games.length)] })), out: typeof left = [];
  while (left.length) out.push(left.splice(Math.floor(next() * left.length), 1)[0]);
  return out;
}

export const requestFile = (game: string): string => fileURLToPath(new URL(`requests/${game}.md`, GAMES));
export const sha = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const { kind, game } of draw()) console.log(`${kind.padEnd(11)} ${game.padEnd(18)} ${existsSync(requestFile(game)) ? sha(readFileSync(requestFile(game), 'utf8')) : 'not written'}`);
