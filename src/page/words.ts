// A game of one file (game.js), read as words: enough of JavaScript to run the file again from its top for every new game, to stop a loop that
// never ends, to know which part of the game a check went through, and to break one word of it on purpose (src/page/judge.ts). It knows no
// grammar beyond brackets and statements; what it cannot make sense of it leaves as it is, and JavaScript itself says what is wrong with it.

export interface Word { /** n name, d digits, s string or template, r regular expression, p sign */ k: 'n' | 'd' | 's' | 'r' | 'p'; t: string; at: number; end: number; line: number; /** How many brackets it stands in. */ deep: number; /** For a bracket: the number of the other one. */ pair: number }

const SIGNS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '**'];
/** Words after which a slash begins a regular expression and a minus is a sign. */
const BEFORE = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof']);
const NAME = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy, DIGITS = /0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y;

/** True when what comes next begins a value: nothing before it, or a sign that is no closing bracket. */
export const opens = (w: Word | undefined): boolean => !w || (w.k === 'p' && !/^(\)|\]|\}|\+\+|--)$/.test(w.t)) || (w.k === 'n' && BEFORE.has(w.t));

export function words(src: string): Word[] {
  const out: Word[] = [], open: number[] = [];
  let i = 0, line = 1;
  const put = (k: Word['k'], end: number): void => { const t = src.slice(i, end); out.push({ k, t, at: i, end, line, deep: open.length, pair: -1 }); for (const c of t) if (c === '\n') line++; i = end; };
  const template = (from: number): number => {
    let j = from + 1;
    while (j < src.length && src[j] !== '`') {
      if (src[j] === '\\') j++;
      else if (src[j] === '$' && src[j + 1] === '{') { let n = 1; j += 2; while (j < src.length && n) { const c = src[j]; if (c === '`') { j = template(j); continue; } if (c === '\'' || c === '"') { j = quoted(j); continue; } if (c === '{') n++; if (c === '}') n--; j++; } continue; }
      j++;
    }
    return j + 1;
  };
  const quoted = (from: number): number => { let j = from + 1; while (j < src.length && src[j] !== src[from] && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1; return j + 1; };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2), to = e < 0 ? src.length : e + 2; for (; i < to; i++) if (src[i] === '\n') line++; continue; }
    if (c === '\'' || c === '"') { put('s', quoted(i)); continue; }
    if (c === '`') { put('s', template(i)); continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) { DIGITS.lastIndex = i; put('d', i + (DIGITS.exec(src)?.[0].length ?? 1)); continue; }
    NAME.lastIndex = i;
    const n = NAME.exec(src);
    if (n) { put('n', i + n[0].length); continue; }
    if (c === '/' && opens(out.at(-1))) { let j = i + 1, set = false; while (j < src.length && src[j] !== '\n' && (set || src[j] !== '/')) { if (src[j] === '\\') j++; else if (src[j] === '[') set = true; else if (src[j] === ']') set = false; j++; } j++; while (/[a-z]/.test(src[j] ?? '')) j++; put('r', j); continue; }
    if ('([{'.includes(c)) { put('p', i + 1); open.push(out.length - 1); continue; }
    if (')]}'.includes(c)) { const o = open.pop(); put('p', i + 1); if (o !== undefined) { out[o].pair = out.length - 1; out.at(-1)!.pair = o; } continue; }
    put('p', i + (SIGNS.find((s) => src.startsWith(s, i))?.length ?? 1));
  }
  return out;
}

/** A sign after which a line goes on. */
const goesOn = (a: Word, b: Word): boolean => (a.k === 'p' && !/^(\)|\]|\}|\+\+|--|;)$/.test(a.t)) || (b.k === 'p' && !/^(\{|\+\+|--|!|~|\})$/.test(b.t)) || (a.k === 'n' && BEFORE.has(a.t) && a.t !== 'return') || (b.k === 'n' && /^(in|of|instanceof)$/.test(b.t));

/** The statements between two words of the same depth: the numbers of their first and last word. */
export function statements(w: Word[], from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let i = from;
  while (i <= to) {
    if (w[i].t === ';') { i++; continue; }
    const first = i, head = w[i].t, block = /^(function|class|if|for|while|do|switch|try|async)$/.test(head);
    let j = i;
    for (;;) {
      if (w[j].pair > j) j = w[j].pair;
      const n = w[j + 1];
      if (j >= to || !n || w[j].t === ';') break;
      if (block && w[j].t === '}' && !/^(else|catch|finally|while)$/.test(n.t)) { if (!(head === 'do' && n.t === 'while')) break; }
      if (n.line > w[j].line + (w[j].t.match(/\n/g)?.length ?? 0) && !goesOn(w[j], n) && !(block && ((w[j].t === ')' && w[j].pair > 0 && /^(if|for|while|catch)$/.test(w[w[j].pair - 1].t)) || w[j].t === 'else' || /^(else|catch|finally)$/.test(n.t)))) break;
      j++;
    }
    out.push([first, j]);
    i = j + 1;
  }
  return out;
}

/** The first word of the value that ends before word `i`: a name, number or bracket with what is taken or called of it. */
function leftOf(w: Word[], i: number): number {
  let j = i - 1;
  for (;;) {
    if (/^[)\]}]$/.test(w[j]?.t ?? '')) { j = w[j].pair; if (j < 0) return -1; const f = w[j - 1]; if (w[j].t !== '{' && f && !opens(f) && !(f.k === 'n' && /^(if|while|for|await|yield)$/.test(f.t)) && f.t !== '++' && f.t !== '--') { j--; continue; } }
    if (/^(\.|\?\.)$/.test(w[j - 1]?.t ?? '')) { j -= 2; continue; }
    return w[j - 1]?.t === 'new' ? j - 1 : j;
  }
}
/** The last word of the value that begins after word `i`, with the powers after it. */
function rightOf(w: Word[], i: number): number {
  let j = i + 1; while (/^([-+!~]|\+\+|--|typeof|void|await)$/.test(w[j]?.t ?? '')) j++;
  if (w[j]?.t === 'new') j++;
  for (;;) { if (!w[j]) return j; if (w[j].pair > j) j = w[j].pair; const n = w[j + 1]; if (n?.t === '.' || n?.t === '?.') { j += /^[([]$/.test(w[j + 2]?.t ?? '') ? 1 : 2; if (/^[([]$/.test(w[j].t)) continue; if (w[j].t === '?.') j++; continue; } if ((n?.t === '(' || n?.t === '[') && w[j].t !== '**') { j++; continue; } return n?.t === '**' ? rightOf(w, j + 1) : j; }
}

export interface Shape { /** Names of the functions at the top of the file. */ functions: string[]; /** Its other names: the state of a game. */ state: string[]; /** For each statement at the top, whether it is a check. */ checks: [number, number][] }

/** The file made ready to run: what it is (`shape`) and the text of a function body that takes the kit's names from outside. */
export interface Ready { shape: Shape; body: string; /** Lines before the file's first in `body`, and the lines of the file: it stands there twice. */ lines: number; /** Which block of the file (by the word it opens with) each count of `__at` is. */ blocks: number[]; words: Word[] }

/** `count`: note which blocks run. */
export function ready(src: string, count: boolean): Ready {
  const w = words(src), shape: Shape = { functions: [], state: [], checks: [] }, blocks: number[] = [];
  const top = w.length ? statements(w, 0, w.length - 1) : [];
  const put: [number, number, string][] = [];           // from, to, instead: in both copies
  const apart: [number, number][] = [], once: [number, number, string][] = [];   // functions; what the copy that runs has instead
  for (const [a, b] of top) {
    const h = w[a].t, f = h === 'async' ? a + 1 : a;
    if (w[f].t === 'function' || h === 'class') { const n = w[f + 1].t === '*' ? f + 2 : f + 1; (h === 'class' ? shape.state : shape.functions).push(w[n].t); apart.push([w[a].at, w[b].end]); continue; }
    if (h === 'check' && w[a + 1]?.t === '(') shape.checks.push([a, b]);
    if (/^(let|const|var)$/.test(h) && w[a].k === 'n') {
      let i = a + 1;
      once.push([w[a].at, w[a].end, ';' + (/^[[{]/.test(w[i]?.t ?? '') ? '(' : '')]);
      const wrapped = /^[[{]/.test(w[i]?.t ?? '');
      while (i <= b) {
        if (w[i].pair > i) { for (let j = i + 1; j < w[i].pair; j++) if (w[j].k === 'n' && w[j + 1].t !== ':' && !(w[j - 1].t === '=')) shape.state.push(w[j].t); i = w[i].pair; } else if (w[i].k === 'n') { shape.state.push(w[i].t); if (w[i + 1]?.t !== '=' || i + 1 > b) once.push([w[i].end, w[i].end, '=undefined']); }
        while (i <= b && w[i].t !== ',') { if (w[i].pair > i) i = w[i].pair; i++; }
        i++;
      }
      if (wrapped) once.push([w[b].t === ';' ? w[b].at : w[b].end, w[b].t === ';' ? w[b].at : w[b].end, ')']);
    }
  }
  const inCheck = (i: number): boolean => shape.checks.some(([a, b]) => i > a && i <= b), ends = (a: Word, b: Word | undefined): boolean => !b || b.t === ';' || b.t === '}' || (b.line > a.line && !goesOn(a, b));
  for (let i = 0; i < w.length; i++) {
    const { t, k, pair, at } = w[i], was = w[i - 1];
    // `p.says('10');` standing alone is meant to be asked, not to be thrown away.
    if (t === 'says' && was?.t === '.' && w[i + 1]?.t === '(' && w[i + 1].pair > 0 && inCheck(i)) { const b = w[i - 3], z = w[i + 1].pair; if ((/^[;{}]$/.test(b.t) || b.t === 'else' || (b.t === ')' && b.pair > 0 && /^(if|for|while)$/.test(w[b.pair - 1].t)) || (b.line < w[i - 2].line && !goesOn(b, w[i - 2]))) && ends(w[z], w[z + 1])) put.push([w[i].end, w[i].end, '_']); }
    if (k === 'n' && t === 'while' && w[i + 1]?.t === '(' && was?.t !== '.') { put.push([w[i + 1].end, w[i + 1].end, '__go()&&(']); put.push([w[w[i + 1].pair]?.at ?? at, w[w[i + 1].pair]?.at ?? at, ')']); }
    if (k === 'n' && t === 'for' && w[i + 1]?.t === '(' && w[i + 1].pair > 0) {
      const inside = w.slice(i + 2, w[i + 1].pair).filter((x) => x.t === ';' && x.deep === w[i + 1].deep + 1);
      if (inside.length === 2) { const empty = w[w.indexOf(inside[0]) + 1] === inside[1]; put.push([inside[0].end, inside[0].end, empty ? '__go()' : '__go()&&(']); if (!empty) put.push([inside[1].at, inside[1].at, ')']); }
    }
    // `a ** b` is worked out by each browser in its own way, the last bits too: it is the game's own power instead.
    if (t === '**') { const [a, b] = [leftOf(w, i), rightOf(w, i)]; if (a >= 0 && b < w.length) put.push([w[a].at, w[a].at, '__pow('], [at, w[i].end, ','], [w[b].end, w[b].end, ')']); }
    if (count && t === '{' && pair > 0 && was) {
      const body = was.t === '=>' || (was.k === 'n' && /^(else|do|try|finally)$/.test(was.t)) || (was.t === ')' && was.pair > 0 && w[was.pair - 1]?.t !== 'switch');
      if (body) { put.push([w[i].end, w[i].end, `__at[${blocks.length}]=1;`]); blocks.push(i); }
    }
  }
  const copy = (skip: (at: number, end: number) => boolean, more: [number, number, string][]): string => {
    let out = '', at = 0;
    const all = [...put, ...more].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const blank = (from: number, to: number): string => src.slice(from, to).replace(/[^\n]/g, ' ');
    const text = (from: number, to: number): string => {
      let o = '', p = from;
      for (const [a, b] of apart) { if (b <= from || a >= to) continue; const s = Math.max(a, from), e = Math.min(b, to); o += skip(p, s) ? blank(p, s) : src.slice(p, s); o += skip(s, e) ? blank(s, e) : src.slice(s, e); p = e; }
      return o + (skip(p, to) ? blank(p, to) : src.slice(p, to));
    };
    for (const [a, b, s] of all) { out += text(at, a); if (!skip(a, Math.max(b, a + 1))) out += s; else if (b > a) out += blank(a, b); at = b; }
    return out + text(at, src.length);
  };
  const inFunction = (at: number, end: number): boolean => apart.some(([a, b]) => at >= a && end <= b && end > at);
  // Twice: once with its functions alone, which every game shares, once with the rest, which runs for each new game.
  const functions = copy((a, e) => !inFunction(a, e), []), rest = copy(inFunction, once), names = [...new Set(shape.state.filter((n) => !w.some((x, i) => x.t === 'class' && x.deep === 0 && w[i + 1]?.t === n)))];
  shape.state = names;
  const tops = [...new Set(shape.functions)];
  const body = `'use strict';${names.length ? `let ${names.join(',')};` : ''}\n${functions}\nconst __new=()=>{${''}\n${rest}\n};return{new:__new,fn:{${tops.join(',')}},get:()=>({${names.join(',')}})}`;
  return { shape, body, lines: src.split('\n').length, blocks, words: w };
}

/** One word of the game broken on purpose: how a slip looks. */
export interface Slip { at: number; end: number; to: string; line: number; word: number; how: string }
const FLIP: Record<string, string> = { '<': '>=', '<=': '>', '>': '<=', '>=': '<', '===': '!==', '!==': '===', '==': '!=', '!=': '==', '&&': '||', '||': '&&', '+=': '-=', '-=': '+=', '++': '--', '--': '++' };
/** Every such slip outside the checks. */
export function slips(src: string, r: Ready): Slip[] {
  const w = r.words, out: Slip[] = [], inCheck = (i: number): boolean => r.shape.checks.some(([a, b]) => i >= a && i <= b);
  const say = (s: string): string => { const t = s.replace(/\s+/g, ' '); return t.length > 46 ? `${t.slice(0, 44)}..` : t; };
  for (let i = 0; i < w.length; i++) {
    if (inCheck(i)) continue;
    const x = w[i], was = w[i - 1];
    const add = (to: string, how: string, at = x.at, end = x.end): void => { out.push({ at, end, to, line: x.line, word: i, how }); };
    if (x.k === 'd' && !/n$/.test(x.t)) { const v = Number(x.t.replace(/_/g, '')); add(v ? String(v * 2) : '1', `${x.t} as ${v ? v * 2 : 1}`); } else if (x.k === 'p' && FLIP[x.t]) add(FLIP[x.t], `${x.t} as ${FLIP[x.t]}`);
    else if (x.t === '!' && w[i + 1]?.t !== '!') add(' ', 'without its !');
    else if ((x.t === '+' || x.t === '-') && x.k === 'p' && !opens(was)) add(x.t === '+' ? '-' : '+', `${x.t} as ${x.t === '+' ? '-' : '+'}`);
  }
  // A statement left out: any that is not a declaration, at any depth.
  const blocks: [number, number][] = w.length ? [[0, w.length - 1]] : [];
  for (const i of r.blocks) if (w[i].pair > i + 1) blocks.push([i + 1, w[i].pair - 1]);
  for (const [from, to] of blocks) for (const [a, b] of statements(w, from, to)) {
    if (inCheck(a) || /^(let|const|var|function|class|async|for|while|do|switch|try|case|default|break|continue|if|else)$/.test(w[a].t)) continue;
    out.push({ at: w[a].at, end: w[b].end, to: ';', line: w[a].line, word: a, how: `without: ${say(src.slice(w[a].at, w[b].end))}` });
  }
  return out;
}
