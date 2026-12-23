/**
 * Take out of a JavaScript module what only a reader needs: comments, indentation,
 * blank lines, the runs of spaces that stripped types leave behind, and a space that
 * has punctuation on one side (`x = f(a, b) => {`: `x=f(a,b)=>{`), except where taking it out
 * would join two tokens into another (`a - -b`, `a + ++b`, a `/` that is not a division, a `.` after a number). A line break
 * stays where a semicolon may stand for it (so not after `;`, `,`, `(` or `{`), and nothing
 * inside a string, a template literal or a regular expression is touched.
 *
 * A template literal just after the block comment `shader` (WGSL or GLSL, where indentation means nothing) also
 * loses the spaces and tabs that start each of its lines.
 *
 * This is not a minifier: names are not shortened and no token is moved, so a built
 * file still reads like its source and a stack trace still names the same functions.
 */

// After one of these words a `/` starts a regular expression, not a division.
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'else', 'void', 'delete', 'throw', 'new', 'do', 'yield', 'await', 'instanceof']);
const WORD = /[A-Za-z0-9_$]/;
/**
 * Whether the space between `a` (the last character written) and `b` (the next) can go: not
 * between two word characters, never next to `/` (a comment, a regular expression) or `.` (a
 * number, `...`), and not between two of `+` and `-`, `<` and `!`, `-` and `>`.
 */
const joins = (a: string, b: string): boolean =>
  !(WORD.test(a) && WORD.test(b)) && !'/.'.includes(a) && !'/.'.includes(b) && !(a === b && '+-'.includes(a)) && a + b !== '<!' && a + b !== '->' && !/[\s\\#@]/.test(a + b);

export function squeeze(code: string): string {
  const out: string[] = [];
  // One entry per template literal we are inside the `${ }` of: the depth of `{` opened there.
  const braces: number[] = [];
  // For each of those, whether that template is a marked shader; `marked`: the next template is.
  const shaders: boolean[] = [];
  let marked = false;
  // Where in `out` the last `/` that divides was written.
  let divided = -1;
  const n = code.length;
  let i = 0;

  const last = (): string => out.length ? out[out.length - 1] : '\n';
  const space = (): void => { if (last() !== ' ' && last() !== '\n') out.push(' '); };
  const line = (): void => {
    if (last() === ' ') out.pop();
    // After one of these the next line goes on as well on this one, whatever it starts with.
    if (out.length && !'\n;,({'.includes(last())) out.push('\n');
  };
  /** Would a `/` here start a regular expression? Decided by what was written just before it. */
  const regexHere = (): boolean => {
    let j = out.length - 1;
    while (j >= 0 && (out[j] === ' ' || out[j] === '\n')) j--;
    if (j < 0) return true;
    const c = out[j];
    if (WORD.test(c)) {
      let k = j;
      while (k >= 0 && WORD.test(out[k])) k--;
      return BEFORE_REGEX.has(out.slice(k + 1, j + 1).join(''));
    }
    return c !== ')' && c !== ']';
  };
  /** Whether the space written last, before a `.`, can go. */
  const dotJoins = (): boolean => {
    let j = out.length - 2;
    if (',([{:;=)]'.includes(out[j])) return true;
    while (j >= 0 && WORD.test(out[j])) j--;
    return j < out.length - 2 && !/[0-9]/.test(out[j + 1]);
  };
  /** Copy a quoted string starting at `i` as it is. */
  const quoted = (q: string): void => {
    out.push(code[i++]);
    while (i < n && code[i] !== q) {
      if (code[i] === '\\') out.push(code[i++]);
      out.push(code[i++]);
    }
    out.push(code[i++]);
  };
  /** Copy template text from `i` up to its closing backtick, or to a `${` (then code follows). `shader`: without the indentation of its lines. */
  const template = (shader: boolean): void => {
    while (i < n) {
      const c = code[i];
      if (c === '\\') { out.push(c, code[i + 1]); i += 2; continue; }
      if (c === '`') { out.push(c); i++; return; }
      if (c === '$' && code[i + 1] === '{') { out.push('$', '{'); i += 2; braces.push(0); shaders.push(shader); return; }
      out.push(c);
      i++;
      if (shader && c === '\n') while (code[i] === ' ' || code[i] === '\t') i++;
    }
  };

  while (i < n) {
    const c = code[i], d = code[i + 1];
    if (c === '\n' || c === '\r') { line(); i++; continue; }
    if (c === ' ' || c === '\t') { space(); i++; continue; }
    if (c === '/' && d === '/') { while (i < n && code[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      const end = code.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      if (code.slice(i, stop).includes('\n')) line(); else space();
      marked = code.slice(i, stop) === '/*shader*/';
      i = stop;
      continue;
    }
    if (c !== '`') marked = false;
    // A space before this character that no token needs. Before a `.`: after a name (not a
    // number: `1 .x`), a bracket, or what starts an expression (`[a, ...b]`), as a stripped `!` leaves it (`a! .b`).
    if (last() === ' ' && out.length > 1 && (joins(out[out.length - 2], c) || c === '.' && dotJoins() || out.length - 2 === divided && !'/*'.includes(c))) out.pop();
    if (c === "'" || c === '"') { quoted(c); continue; }
    if (c === '`') { out.push(c); i++; template(marked); marked = false; continue; }
    if (c === '/' && regexHere()) {
      out.push(code[i++]);
      let cls = false;
      while (i < n && (cls || code[i] !== '/')) {
        if (code[i] === '\\') out.push(code[i++]);
        else if (code[i] === '[') cls = true;
        else if (code[i] === ']') cls = false;
        out.push(code[i++]);
      }
      out.push(code[i++]);
      continue;
    }
    // A division: the spaces on its sides go, unless a `/` or `*` there would make a comment of it.
    if (c === '/') {
      if (last() === ' ' && !'/*'.includes(out[out.length - 2])) out.pop();
      divided = out.length;
    }
    if (braces.length) {
      if (c === '{') braces[braces.length - 1]++;
      else if (c === '}') {
        if (braces[braces.length - 1] === 0) { braces.pop(); out.push(c); i++; template(shaders.pop()!); continue; }
        braces[braces.length - 1]--;
      }
    }
    // A stripped type leaves a space before what followed it (`a , b`, `f(x )`, `let n ;`): no token needs it, even after a `.` or `/`.
    if ((c === ',' || c === ')' || c === ';') && last() === ' ') out.pop();
    out.push(c);
    i++;
  }
  line();
  return out.join('');
}
