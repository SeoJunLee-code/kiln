// The meaning table (NEEDS.ko.md): what a reading of the sentence says, and what the maker hands
// over with the game. The proof's own reading fills Table; only Handed comes from the maker.
// Proposed 2026-12-22, not fixed yet.

/** Where in the sentence it is said: [start, end). Absent for what the maker added. */
export type At = [number, number];
export type Role = 'player' | 'foe' | 'item' | 'block' | 'goal' | 'shot' | 'ground';
export type Side = 'top' | 'bottom' | 'left' | 'right' | 'both-sides';
export type Then = 'gone' | 'score' | 'life' | 'grow' | 'open' | 'push-back' | 'win' | 'lose';
interface Row { id: string; at?: At; origin: 'said' | 'implied' | 'added' }
export interface Thing extends Row { row: 'thing'; role: Role; count?: number; from?: Side }
export interface Act extends Row { row: 'act'; player: 1 | 2; does: 'left-right' | 'four-way' | 'jump' | 'shoot' | 'push' | 'dig' | 'bounce' | 'steer' }
/** `n`: signed, for score and life. `after`: the rule that must have happened first. who, whom: ids of things. */
export interface Rule extends Row { row: 'rule'; who?: string; when: 'touch' | 'miss' | 'shoot' | 'cover' | 'reach' | 'time' | 'count' | 'all-gone'; whom?: string; then: Then[]; n?: number; after?: string }
export interface End extends Row { row: 'end'; side: 'win' | 'lose' | 'none'; by?: string; n?: number; unit?: 'times' | 'points' | 'seconds' }
export interface Trend extends Row { row: 'trend'; what: 'speed' | 'size' | 'number'; way: 'up' | 'down'; whom?: string }
export type Line = Thing | Act | Rule | End | Trend;
export interface Table { sentence: string; lines: Line[]; unread: At[] }

/** What a thing looks like on the screen: a picture file of the game, or a colour (and a shape). */
export interface Looks { thing: string; image?: string; color?: string; kind?: 'box' | 'round' | 'poly' }
/** Keys as a browser names them, by time since the program opened. */
export interface KeyAct { ms: number; key: string; down: boolean }
export interface Handed {
  look: Looks[];
  /** How the numbers read on the screen, {n} where the number is, and the words of the two ends. */
  says: { score?: string; lives?: string; time?: string; win: string; lose?: string };
  keys: { key: string; act: string; way?: 'left' | 'right' | 'up' | 'down' }[];
  /** A key that starts the game from its first screen, when it has one. */
  start?: string;
  added: Line[];
  witness: { win: KeyAct[]; lose?: KeyAct[] };
}
