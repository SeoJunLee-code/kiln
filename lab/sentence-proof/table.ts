// The meaning table v1 as fixed by the hub (docs/SENTENCE-2026-12-22.ko.md "고정한 약속" and
// lab/sentence-make/TABLE.ko.md), and what the maker hands over with the game.
export type At = [number, number];
export type By = 'said' | 'implied' | 'open';
export interface Thing { id: string; at: At | null; by: By; n: number | 'many'; who: 0 | 1 | 2; move: string; look?: { color?: string }; speed?: number; word?: string }
export interface Place { kind: string; at: At | null; by: By; n?: number; of?: string }
export interface Count { id: string; start: number | null; at?: At | null; by?: By }
export type When = (string | number | null)[];
export type Do = (string | number | null)[];
export interface Rule { when: When; if?: When; do: Do[]; at: At | null; by: By }
export interface Table { v: 1; text: string; ok: boolean; things: Thing[]; place: Place[]; counts: Count[]; rules: Rule[]; feel: { at: At }[]; unread: { at: At; why: 'word' | 'rule' | 'conflict' }[]; noLose?: At;
  /** This side's reading only: the stretch of the sentence each clause that came to a line was read from. */
  covers?: At[] }

/** Keys as a browser names them, by time since the program opened. */
export interface KeyAct { ms: number; key: string; down: boolean }
/**
 * What the proof takes from the maker with the game (NEEDS.ko.md; the shape is this side's proposal).
 * `id`: the thing of the proof's own table that this is; a caller matches the two tables by where in
 * the sentence each is said, never by name.
 */
export interface Handed {
  look: { id: string; word?: string; image?: string; color?: string; kind?: 'box' | 'round' | 'poly' }[];
  /** how each count reads on the screen, {n} where the number is; the words of each end: win, lose, `win 1`, `win 2` */
  says: { counts: Record<string, string>; ends: Record<string, string> };
  /** `does`: left right up down shoot push jump dig */
  keys: { key: string; does: string; who: 1 | 2 }[];
  win: KeyAct[];
  lose?: KeyAct[];
}
