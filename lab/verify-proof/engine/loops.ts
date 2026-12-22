// A broken copy of a script may loop for ever. Waiting for a clock to say so costs a second for each, and says another
// thing on another machine; so the loops of a copy count: past so many turns within one tick it is ended.
/** More turns in one tick than any game has time for at sixty a second. */
export const TURNS = 1_000_000;

/** The end of the bracket that opens at `i`, strings, comments and patterns apart. */
function close(s: string, i: number): number {
  for (let d = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < s.length && s[i] !== c; i++) if (s[i] === '\\') i++; } else if (c === '/' && s[i + 1] === '/') i = s.indexOf('\n', i); else if (c === '/' && s[i + 1] === '*') i = s.indexOf('*/', i) + 1;
    else if (c === '(' || c === '[' || c === '{') d++; else if (c === ')' || c === ']' || c === '}') { if (--d === 0) return i; }
    if (i < 0) return -1;
  }
  return -1;
}

/** Every `while` and `for` counts its turns, that over a list too: the list may grow as it is gone through. Line for line the same text otherwise. */
export function counted(text: string): string {
  const put: [number, string][] = [];
  for (const m of text.matchAll(/(?<![\w.$'"`])(while|for)\s*\(/g)) {
    // One in a comment stays as it is.
    if (/\/\/|^\s*\*/.test(text.slice(text.lastIndexOf('\n', m.index) + 1, m.index))) continue;
    const from = m.index + m[0].length - 1, to = close(text, from);
    if (to < 0) continue;
    if (m[1] === 'while') { put.push([from + 1, 'globalThis.kilnTurn() && ('], [to, ')']); continue; }
    const of = /^\s*(?:const|let|var)\s+(?:[\w$]+|\[[^\]]*\]|\{[^}]*\})\s+of\s/.exec(text.slice(from + 1, to));
    if (of) { put.push([from + 1 + of[0].length, 'globalThis.kilnEach('], [to, ')']); continue; }
    // The two semicolons at the top of the bracket.
    const semis: number[] = [];
    for (let i = from + 1; i < to; i++) { if ('([{'.includes(text[i])) i = close(text, i); else if ("'\"`".includes(text[i])) { const q = text[i]; for (i++; i < to && text[i] !== q; i++) if (text[i] === '\\') i++; } else if (text[i] === ';') semis.push(i); if (i < 0) break; }
    if (semis.length !== 2) continue;
    if (text.slice(semis[0] + 1, semis[1]).trim()) put.push([semis[0] + 1, ' globalThis.kilnTurn() && ('], [semis[1], ')']); else put.push([semis[1], ' globalThis.kilnTurn()']);
  }
  let out = text;
  for (const [i, x] of put.sort((a, b) => b[0] - a[0])) out = out.slice(0, i) + x + out.slice(i);
  return out;
}

let turns = 0;
export const LOOPS = 'it loops for ever';
const turn = (): true => { if (++turns > TURNS) throw new Error(LOOPS); return true; };
Object.assign(globalThis, { kilnTurn: turn, kilnEach: function* <T>(of: Iterable<T>) { for (const x of of) { turn(); yield x; } } });
/** A new tick, a new count. */
export const tick = (): void => { turns = 0; };
