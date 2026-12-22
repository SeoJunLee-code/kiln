// The meaning table (TABLE.ko.md) as types, and the numbers a table leaves open.
export type By = 'said' | 'implied' | 'open' | 'given';
export type At = [number, number] | null;
export interface Thing { id: string; at: At; by: By; n: number | 'many'; who: 0 | 1 | 2; move: string; look?: { color?: string; size?: string }; speed?: number }
export interface Place { form: string; at: At; by: By; n?: number; of?: string }
export interface Count { id: string; start: number | null }
export type When = (string | number | null)[];
export interface Rule { when: When; if?: When; do: (string | number)[][]; at: At; by: By }
export interface Table {
  v: 1; text: string; ok: boolean;
  things: Thing[]; place: Place[]; counts: Count[]; rules: Rule[];
  feel: { at: At }[]; unread: { at: At; why: 'word' | 'rule' | 'conflict' }[]; noLose?: At;
  /** The places in the sentence someone else read (given.ts). */
  given?: [number, number][];
}
export const korean = (t: Table): boolean => /[가-힣]/.test(t.text);
/** What the sentence calls a thing; a thing it does not name gets a plain word. */
export function wordOf(t: Table, id: string): string {
  const x = t.things.find((o) => o.id === id), ko = korean(t);
  if (x?.at && x.by === 'said') return t.text.slice(...x.at);
  const plain: Record<string, [string, string]> = { me: ['나', 'you'], shot: ['총알', 'shot'], wall: ['벽', 'wall'], soil: ['흙', 'soil'], exit: ['나가는 곳', 'way out'], start: ['돌아올 곳', 'the top'], all: ['모두', 'everything'] };
  return (plain[id] ?? [id, id])[ko ? 0 : 1];
}
