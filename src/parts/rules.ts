// The `game` block of a sketch (src/sketch.ts): the rules of a small game in a few lines, made
// into an ordinary Kiln script and the entities it uses. Nothing here runs a game: it writes the
// text of one, which a person can read and change like any other scene and script.
//
//   game                                 the block; every line below is indented two spaces
//     var dist coins                     numbers of a run (0 at each start); var lives=3: another start
//     keep total                         a number no start resets
//     best best of dist                  when a run ends: best = the larger; newbest is 1 if it grew
//     start enter                        the key that leaves the title and the over screen (a new run)
//     pause p                            the key that stops and continues a run
//     each: dist += speed * dt           every tick of a run; actions joined with ,
//     hold space: hero.vel.y -= 60 * dt  every tick the key is held
//     press a: hero.vel.y = -9           the tick the key goes down
//     touch hero #coin: coins += 1, hide other     when the first starts to overlap the second
//     touch hero #bar: over              over: the run ends (best is kept)
//     when dist >= 500: emit far         the tick the condition becomes true
//     recycle #course behind cam by 400  what has passed 30 behind cam moves on by 400 (and shows again)
//     color bg floor(dist / 500) #123 #345 #567   a sprite's color picked by a number
//     hud top-left "{dist} m"            text on the screen during a run, the pause and the over screen
//     title "Thrust runner"              lines of the title screen; over ... and paused ...: the others
//     over "New best" if newbest         a line shown only while the condition holds
//
// Expressions: numbers, the vars, dt (one tick in seconds), t (seconds into the run), speed-like
// names you declare, ENTITY.comp.field (other: the second of a touch), + - * / %, ( ),
// min max abs floor, < <= > >= == !=, and or not. A hole (?3..6) stands for a number the search
// picks; it is written into the scene as a field of `knobs` on the entity `game`.
// Modes: title (when there are title lines), play, paused, over. Outside play nothing moves: what
// has a pos is held where it was. A start puts every entity back where it was at tick 0.
// Events a check can name: start, over, paused, resumed, and every emit.
import { fx, fmtFx, ONE } from '../fx.ts';
import { registry } from '../world.ts';
import { boardCode } from './board.ts';
import type { BoardDef } from './board.ts';

export class RuleError extends Error { line: number; constructor(line: number, msg: string) { super(msg); this.line = line; } }

/** A hole the rules hold: its text (?3..6) and the line it is on. The sketch decides its value. */
export interface RuleHole { text: string; line: number; knob: string }

export interface Rules {
  /** the script, `NAME.ts` beside the scene */
  script: string;
  /** entity lines to add to the scene (game, labels); knob values are filled by `scene(values)` */
  scene: (values: Record<string, number>) => string;
  holes: RuleHole[];
  keys: string[];
  start?: string;
  pause?: string;
  /** each line of a screen: its mode, the label that shows it, its text, and whether it always shows there */
  screens: { mode: string; label: string; text: string; plain: boolean }[];
}

const KEYS: Record<string, string> = { a: 'a', b: 'b', enter: 'enter', return: 'enter', left: 'left', right: 'right', up: 'up', down: 'down', '-': 'minus', '+': 'plus', esc: 'escape' };
/** A key as the engine names it: the actions (left right up down a b enter) and every other key by its name (space, z, p, escape, minus: w.on('space')). */
export const keyAction = (k: string): string => KEYS[k.toLowerCase()] ?? k.toLowerCase();

const WHERE = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
const ident = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ---- expressions ----
type Tok = { t: 'num' | 'name' | 'op' | 'hole' | 'str'; v: string };
function lex(s: string, line: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    let m: RegExpExecArray | null;
    const rest = s.slice(i);
    if ((m = /^\?[^\s,()]*/.exec(rest))) { out.push({ t: 'hole', v: m[0] }); i += m[0].length; continue; }
    if ((m = /^\d+(\.\d+)?/.exec(rest))) { out.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
    if ((m = /^#?[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*/.exec(rest))) { out.push({ t: 'name', v: m[0] }); i += m[0].length; continue; }
    if ((m = /^(<=|>=|==|!=|[-+*/%<>(),])/.exec(rest))) { out.push({ t: 'op', v: m[0] }); i += m[0].length; continue; }
    throw new RuleError(line, `cannot read '${rest.slice(0, 12)}' in an expression`);
  }
  return out;
}

interface Ctx {
  line: number; vars: Set<string>; holes: RuleHole[]; hz: number;
  boards: Map<string, BoardDef>; patterns: Map<string, string[]>;
  /** names of entities a rule refers to, so the script can find their ids once */
  ents: Set<string>;
  other: boolean;
}

/** An expression as TypeScript over fixed-point numbers. `bool`: the result is a condition. */
function expr(src: string, c: Ctx): { code: string; bool: boolean } {
  const toks = lex(src, c.line);
  let p = 0;
  const peek = () => toks[p], eat = (v?: string) => {
    const t = toks[p];
    if (!t || (v !== undefined && t.v !== v)) throw new RuleError(c.line, `expected ${v ?? 'more'} in '${src}'`);
    p++;
    return t;
  };
  type R = { code: string; bool: boolean };
  const num = (r: R): string => { if (r.bool) throw new RuleError(c.line, `a condition where a number belongs in '${src}'`); return r.code; };
  const cond = (r: R): string => (r.bool ? r.code : `(${r.code} !== 0)`);
  const or = (): R => { let a = and(); while (peek()?.v === 'or') { eat(); const b = and(); a = { code: `(${cond(a)} || ${cond(b)})`, bool: true }; } return a; };
  const and = (): R => { let a = not(); while (peek()?.v === 'and') { eat(); const b = not(); a = { code: `(${cond(a)} && ${cond(b)})`, bool: true }; } return a; };
  const not = (): R => { if (peek()?.v === 'not') { eat(); return { code: `!${cond(not())}`, bool: true }; } return cmp(); };
  const cmp = (): R => {
    const a = add(), op = peek();
    if (op && ['<', '<=', '>', '>=', '==', '!='].includes(op.v)) { eat(); const b = add(); return { code: `(${num(a)} ${op.v === '==' ? '===' : op.v === '!=' ? '!==' : op.v} ${num(b)})`, bool: true }; }
    return a;
  };
  const add = (): R => {
    let a = mulp();
    while (peek()?.v === '+' || peek()?.v === '-') { const op = eat().v; const b = mulp(); a = { code: `(${num(a)} ${op} ${num(b)})`, bool: false }; }
    return a;
  };
  const mulp = (): R => {
    let a = unary();
    while (['*', '/', '%'].includes(peek()?.v ?? '')) {
      const op = eat().v, b = unary();
      a = { code: op === '*' ? `k.mul(${num(a)}, ${num(b)})` : op === '/' ? `k.div(${num(a)}, ${num(b)} || 1)` : `mod(${num(a)}, ${num(b)})`, bool: false };
    }
    return a;
  };
  const unary = (): R => { if (peek()?.v === '-') { eat(); return { code: `(-${num(unary())})`, bool: false }; } return atom(); };
  const atom = (): R => {
    const t = eat();
    if (t.t === 'num') return { code: String(fx(+t.v)), bool: false };
    if (t.t === 'hole') {
      const knob = `k${c.holes.length + 1}`;
      c.holes.push({ text: t.v, line: c.line, knob });
      return { code: `K.${knob}`, bool: false };
    }
    if (t.v === '(') { const r = or(); eat(')'); return r; }
    if (t.t === 'name') {
      if (['min', 'max', 'abs', 'floor'].includes(t.v)) {
        eat('(');
        const args = [num(or())];
        while (peek()?.v !== ')') { eat(',' as string); args.push(num(or())); }
        eat(')');
        if (t.v === 'floor') return { code: `floor(${args[0]})`, bool: false };
        if (t.v === 'abs') return { code: `Math.abs(${args[0]})`, bool: false };
        return { code: `Math.${t.v}(${args.join(', ')})`, bool: false };
      }
      return { code: ref(t.v, c), bool: false };
    }
    throw new RuleError(c.line, `unexpected '${t.v}' in '${src}'`);
  };
  // commas only inside min/max: lex has no ',' token, so split them out first
  const r = or();
  if (p < toks.length) throw new RuleError(c.line, `unexpected '${toks[p].v}' in '${src}'`);
  return r;
}

/** A name in an expression, read as a fixed-point number. */
function ref(name: string, c: Ctx): string {
  if (name === 'dt') return String(Math.round(ONE / c.hz));
  if (name === 't' || c.vars.has(name)) return `V.${name}`;
  const parts = name.split('.');
  if (parts.length === 3) {
    const [e, comp, field] = parts;
    const type = fieldType(comp, field);
    const id = entId(e, c);
    const read = `w.get(${id}, '${comp}').${field}`;
    return type === 'int' ? `(${read} * ${ONE})` : read;
  }
  throw new RuleError(c.line, `'${name}' is not a var (declare it with var) nor ENTITY.comp.field`);
}
function entId(e: string, c: Ctx): string {
  if (e === 'other') { if (!c.other) throw new RuleError(c.line, `'other' only means something in a touch rule`); return 'o'; }
  if (e.startsWith('#')) throw new RuleError(c.line, `read one entity by name, not a #tag: '${e}'`);
  c.ents.add(e);
  return `id(w, '${e}')`;
}
const fieldType = (comp: string, field: string): string => registry.get(comp)?.fields.find((f) => f.name === field)?.type ?? 'fx';

/** Split on commas that are not inside parentheses. */
function splitTop(s: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** One action of a rule as statements. */
function action(a: string, c: Ctx): string {
  let m: RegExpExecArray | null;
  // ACTION if CONDITION: done only while the condition holds
  if ((m = /^(.+?)\s+if\s+(.+)$/.exec(a))) return `if (${cnd(`if ${m[2]}`, c)}) { ${action(m[1].trim(), c)} }`;
  if (a === 'over') return `toOver(w, V);`;
  if ((m = /^(step|flip|paint|clear|undo|fill|stamp)\s+(\S+)\s*(.*)$/.exec(a)) && c.boards.has(m[2])) {
    const [, op, b, arg] = m, id = entId(b, c);
    if (op === 'fill') { if (!arg) throw new RuleError(c.line, `fill BOARD FRACTION (fill ${b} 0.33)`); return `B.fill(w, ${id}, ${expr(arg, c).code});`; }
    if (op === 'stamp') {
      if (!arg) throw new RuleError(c.line, `stamp BOARD PATTERN (a pattern line names it), or stamp BOARD EXPR (the Nth pattern)`);
      const names = [...c.patterns.keys()];
      if (c.patterns.has(arg)) return `B.stamp(w, ${id}, ${JSON.stringify(c.patterns.get(arg))});`;
      if (/^[A-Za-z]\w*$/.test(arg) && !c.vars.has(arg)) throw new RuleError(c.line, `no pattern '${arg}' (there are: ${names.join(' ') || 'none; pattern NAME: .#. ..# ###'})`);
      return `B.stamp(w, ${id}, ${JSON.stringify(names.map((n) => c.patterns.get(n)))}[Math.trunc(${expr(arg, c).code} / ${ONE}) - 1]);`;
    }
    if (arg) throw new RuleError(c.line, `${op} ${b} takes nothing after it`);
    return `B.${op}(w, ${id});`;
  }
  if ((m = /^(next|prev)\s+(\w+)\s+of\s+((?:-?\d+(?:\.\d+)?\s*){2,})$/.exec(a))) {
    if (!c.vars.has(m[2])) throw new RuleError(c.line, `'${m[2]}' is not a var`);
    const list = m[3].trim().split(/\s+/).map((v) => fx(+v)).sort((x, y) => x - y);
    return m[1] === 'next' ? `{ const L = ${JSON.stringify(list)}, v = L.find((x) => x > V.${m[2]}); if (v !== undefined) V.${m[2]} = v; }`
      : `{ const L = ${JSON.stringify(list.slice().reverse())}, v = L.find((x) => x < V.${m[2]}); if (v !== undefined) V.${m[2]} = v; }`;
  }
  if ((m = /^emit\s+(\S+)$/.exec(a))) return `w.emit('${m[1]}', '', '');`;
  if ((m = /^hide\s+(\S+)$/.exec(a))) {
    if (m[1].startsWith('#')) return `for (const h of w.match('${m[1]}')) hide(w, h);`;
    return `hide(w, ${entId(m[1], c)});`;
  }
  if ((m = /^show\s+(\S+)$/.exec(a))) {
    if (m[1].startsWith('#')) return `for (const h of w.match('${m[1]}')) unhide(w, h);`;
    return `unhide(w, ${entId(m[1], c)});`;
  }
  if ((m = /^([#A-Za-z_][\w.]*)\s*(=|\+=|-=)\s*(.+)$/.exec(a))) {
    const [, target, op, rhs] = m;
    const r = expr(rhs, c);
    if (r.bool) throw new RuleError(c.line, `'${target}' is given a condition, not a number`);
    if (c.vars.has(target) || target === 't') return `V.${target} ${op} ${r.code};`;
    const parts = target.split('.');
    if (parts.length !== 3) throw new RuleError(c.line, `'${target}' is not a var (declare it with var) nor ENTITY.comp.field`);
    const [e, comp, field] = parts, type = fieldType(comp, field);
    const val = type === 'int' ? `Math.trunc((${r.code}) / ${ONE})` : r.code;
    if (e.startsWith('#')) return `for (const q of w.match('${e}')) w.get(q, '${comp}').${field} ${op} ${val};`;
    return `w.get(${entId(e, c)}, '${comp}').${field} ${op} ${val};`;
  }
  throw new RuleError(c.line, `cannot read the action '${a}' (forms: VAR = EXPR, VAR += EXPR, ENT.comp.field = EXPR, over, hide ENT, show ENT, emit NAME, next VAR of 1 2 5, prev VAR of 1 2 5, ACTION if CONDITION; on a board: step flip paint clear undo B, fill B FRACTION, stamp B PATTERN)`);
}
const actions = (s: string, c: Ctx): string => splitTop(s).map((a) => action(a, c)).join(' ');

/** Text with {expr} or {expr:1} in it, as a TypeScript expression of a label's text (_ for spaces). */
function text(s: string, c: Ctx): string {
  const parts: string[] = [];
  let i = 0;
  const lit = (x: string) => { if (x) parts.push(JSON.stringify(x.replace(/ /g, '_'))); };
  for (const m of s.matchAll(/\{([^}:]+)(?::(\d))?\}/g)) {
    lit(s.slice(i, m.index));
    const r = expr(m[1], c);
    parts.push(`num(${r.code}, ${m[2] ?? 0})`);
    i = m.index! + m[0].length;
  }
  lit(s.slice(i));
  return parts.length ? parts.join(' + ') : '"_"';
}

/** "Text" ["Text" if CONDITION]...: the text shown is the last whose condition holds (the plain one otherwise). */
function labelCode(src: string, c: Ctx, what: string): string {
  const items = [...src.matchAll(/"([^"]*)"\s*(?:if\s+([^"]+?))?\s*(?="|$)/g)];
  if (!items.length || items.map((x) => x[0]).join('').replace(/\s/g, '') !== src.replace(/\s/g, '')) throw new RuleError(c.line, `${what} "text" ["text" if CONDITION] ...: texts in double quotes, each may have if CONDITION after it`);
  let code = "'_'";
  for (const it of items) code = it[2] ? `(${cnd(`if ${it[2]}`, c)} ? ${text(it[1], c)} : ${code})` : text(it[1], c);
  return code;
}

/** Read a quoted text and what follows it. */
function quoted(s: string, line: number): { text: string; rest: string } {
  const m = /^"([^"]*)"\s*(.*)$/.exec(s.trim());
  if (!m) throw new RuleError(line, `expected a text in double quotes: ${s}`);
  return { text: m[1], rest: m[2] };
}

export interface GameLine { line: number; text: string }

export interface RuleParts { boards?: BoardDef[]; patterns?: Map<string, string[]>; camera?: boolean }

/** Compile the lines of a `game` block. `hz` is the world's; `parts` the boards and patterns of the sketch. */
export function compileRules(lines: GameLine[], hz = 60, parts: RuleParts = {}): Rules {
  const vars = new Set<string>(['t']), keep = new Set<string>(), inits = new Map<string, string>();
  const holes: RuleHole[] = [], ents = new Set<string>(), keys = new Set<string>();
  const pre: string[] = [], post: string[] = [], labels: { name: string; pin: string; code: string }[] = [];
  const bests: [string, string][] = [];
  const screens: Rules['screens'] = [];
  let start = '', pause = '';
  let titles = 0, overs = 0, pauses = 0, huds = 0;
  const boards = new Map((parts.boards ?? []).map((b) => [b.name, b])), patterns = parts.patterns ?? new Map<string, string[]>();
  const c = (line: number, other = false): Ctx => ({ line, vars, holes, hz, ents, other, boards, patterns });
  // the panel: buttons and texts, one under another, right of the first board (or at the left)
  const firstBoard = parts.boards?.[0];
  const panel = { x: firstBoard ? firstBoard.x + firstBoard.w + 1 : 0, y: firstBoard ? firstBoard.y : 0, w: 7, bottom: 0 };
  const buttons: { name: string; y: number; code: string; lit: string; key: string }[] = [], texts: { name: string; y: number; code: string }[] = [];
  let everies = 0;
  // RULE [if CONDITION]: the head of a rule may say when it holds
  const guard = (head: string, cx: Ctx): { head: string; cond: string } => {
    const m = /^(.*?)\s+if\s+(.+)$/.exec(head);
    return m ? { head: m[1], cond: cnd(`if ${m[2]}`, cx) } : { head, cond: 'true' };
  };
  const onEnt = (e: string, cx: Ctx): string => `on(w, ${entId(e, cx)})`;
  // vars first, so rules may name a var declared below them
  for (const { line, text: l } of lines) {
    const [w0, ...rest] = l.trim().split(/\s+/);
    if (w0 === 'var' || w0 === 'keep') {
      for (const v of rest) {
        const [name, init] = v.split('=');
        if (!ident.test(name) || ['t', 'dt', 'other', 'mode'].includes(name)) throw new RuleError(line, `'${name}' cannot be a var name`);
        vars.add(name);
        if (init !== undefined) inits.set(name, init);
        if (w0 === 'keep') keep.add(name);
      }
    } else if (w0 === 'best') {
      const m = /^best\s+(\w+)\s+of\s+(\w+)$/.exec(l.trim());
      if (!m) throw new RuleError(line, `best NAME of VAR (best best of dist)`);
      vars.add(m[1]); keep.add(m[1]); vars.add('newbest'); bests.push([m[1], m[2]]);
    }
  }
  for (const { line, text: l } of lines) {
    const s = l.trim();
    const [w0] = s.split(/\s+/);
    let m: RegExpExecArray | null;
    if (w0 === 'var' || w0 === 'keep' || w0 === 'best') continue;
    if ((m = /^start\s+(\S+)$/.exec(s))) { start = keyAction(m[1]); keys.add(m[1]); continue; }
    if ((m = /^pause\s+(\S+)$/.exec(s))) { pause = keyAction(m[1]); keys.add(m[1]); continue; }
    if ((m = /^each(?:\s+(?:if|while)\s+(.+?))?\s*:\s*(.+)$/.exec(s))) { const cx = c(line); pre.push(`if (V.mode === PLAY${m[1] ? ` && ${cnd(`if ${m[1]}`, cx)}` : ''}) { ${actions(m[2], cx)} }`); continue; }
    if ((m = /^(hold|press|click|drag)\s+(.+?)\s*:\s*([^"]+)$/.exec(s))) {
      const cx = c(line), g = guard(m[2], cx), what = g.head.trim();
      if (!/^\S+$/.test(what)) throw new RuleError(line, `${m[1]} ${m[1] === 'click' || m[1] === 'drag' ? 'ENTITY' : 'KEY'} [if CONDITION]: actions`);
      let when: string;
      if (m[1] === 'hold' || m[1] === 'press') { keys.add(what); when = m[1] === 'hold' ? `w.on('${keyAction(what)}')` : `pressed(w, V, '${keyAction(what)}')`; }
      else { keys.add('mouse'); when = `${m[1] === 'click' ? `pressed(w, V, 'mouse')` : `w.on('mouse')`} && ${onEnt(what, cx)}`; }
      pre.push(`if (V.mode === PLAY && ${when} && ${g.cond}) { ${actions(m[3], cx)} }`);
      continue;
    }
    if ((m = /^every\s+(.+?)(?:\s+(?:while|if)\s+(.+?))?\s*:\s*(.+)$/.exec(s))) {
      // every PERIOD seconds (an expression) while CONDITION: time counts only while it holds;
      // half a tick of slack, so 1/30 s at 60 Hz is every second tick and not every third.
      // A pause keeps the count (a run paused and resumed goes on as if never paused).
      const cx = c(line), n = ++everies, per = expr(m[1], cx).code, w2 = m[2] ? cnd(`if ${m[2]}`, cx) : 'true', dt = Math.round(ONE / hz);
      vars.add(`acc${n}`);
      pre.push(`if (V.mode === PLAY && ${w2}) { V.acc${n} += ${dt}; if (V.acc${n} + ${dt >> 1} >= ${per}) { V.acc${n} = Math.max(0, V.acc${n} - (${per})); ${actions(m[3], cx)} } } else if (V.mode !== PAUSED) V.acc${n} = 0;`);
      continue;
    }
    if ((m = /^button\s+(\w+)\s+(.+?)\s*:\s*([^"]+)$/.exec(s))) {
      // button NAME "Text" ["Text" if CONDITION]... [; key KEY] [; lit if CONDITION] [; if CONDITION]: actions
      const [, name, head, act] = m, cx = c(line), segs = head.split(';').map((x) => x.trim()).filter(Boolean);
      const label = labelCode(segs.shift() ?? '', cx, `button ${name}`);
      let key = '', lit = 'false', cond = 'true';
      for (const sg of segs) {
        let q: RegExpExecArray | null;
        if ((q = /^key\s+(\S+)$/.exec(sg))) { key = keyAction(q[1]); keys.add(q[1]); }
        else if ((q = /^lit\s+if\s+(.+)$/.exec(sg))) lit = cnd(`if ${q[1]}`, cx);
        else if ((q = /^if\s+(.+)$/.exec(sg))) cond = cnd(`if ${q[1]}`, cx);
        else throw new RuleError(line, `after a button's text: key KEY, lit if CONDITION, if CONDITION (with ; between), not '${sg}'`);
      }
      if (buttons.some((b) => b.name === name)) throw new RuleError(line, `two buttons named ${name}`);
      buttons.push({ name, y: panel.y + panel.bottom, code: label, lit, key });
      panel.bottom += 1.7;
      post.push(`if (V.mode === PLAY && heard(w, '${name}') && ${cond}) { ${actions(act, cx)} }`);
      continue;
    }
    if ((m = /^text\s+(".+)$/.exec(s))) {
      const cx = c(line);
      texts.push({ name: `text${texts.length + 1}`, y: panel.y + panel.bottom, code: labelCode(m[1], cx, 'text') });
      panel.bottom += 1.1;
      continue;
    }
    if ((m = /^touch\s+(\S+)\s+(\S+)\s*:\s*(.+)$/.exec(s))) {
      const [, a, b, act] = m, cx = c(line, true);
      const aId = a.startsWith('#') ? 'a' : entId(a, cx);
      const body = actions(act, cx);
      const loopA = a.startsWith('#') ? `for (const a of w.match('${a}'))` : `{ const a = ${aId};`;
      const endA = a.startsWith('#') ? '' : ' }';
      post.push(`if (V.mode === PLAY) ${loopA} { for (const o of w.match('${b}')) { if (o === a) continue; if (began(w, a, o)) { ${body} } } }${endA}`);
      continue;
    }
    if ((m = /^when\s+(.+?)\s*:\s*(.+)$/.exec(s))) {
      const n = post.length, r = expr(m[1], c(line));
      vars.add(`was${n}`);
      post.push(`if (V.mode === PLAY) { const now = ${r.bool ? r.code : `${r.code} !== 0`}; if (now && !V.was${n}) { ${actions(m[2], c(line))} } V.was${n} = now ? 1 : 0; }`);
      continue;
    }
    if ((m = /^recycle\s+((?:#\S+\s+)+)behind\s+(\S+)\s+by\s+(.+)$/.exec(s))) {
      const cx = c(line), by = expr(m[3], cx).code, who = entId(m[2], cx), tags = m[1].trim().split(/\s+/);
      pre.push(`if (V.mode === PLAY) { const cx = w.get(${who}, 'pos').x; for (const q of [${tags.map((t) => `...w.match('${t}')`).join(', ')}]) { const p = w.get(q, 'pos'), b = w.get(q, 'box'); if (p.x + (b ? b.w : 0) < cx - ${fx(30)}) { p.x += ${by}; unhide(w, q); } } }`);
      continue;
    }
    if ((m = /^color\s+(\S+)\s+(.+?)\s+((?:#?[\w]+\s*){2,})$/.exec(s))) {
      const cx = c(line), who = entId(m[1], cx), r = expr(m[2], cx);
      const colors = m[3].trim().split(/\s+/);
      post.push(`{ const cs = ${JSON.stringify(colors)}; const i = mod(${r.code}, ${fx(colors.length)}); w.get(${who}, 'sprite').color = cs[Math.trunc(i / ${ONE})]; }`);
      continue;
    }
    if ((m = /^hud\s+(\S+)\s+(.+)$/.exec(s))) {
      if (!WHERE.includes(m[1])) throw new RuleError(line, `hud WHERE "text": WHERE is one of ${WHERE.join(' ')}`);
      const q = quoted(m[2], line), cx = c(line), cond = q.rest ? cnd(q.rest, cx) : 'true';
      labels.push({ name: `hud${++huds}`, pin: `${m[1]} ${huds > 1 && sameWhere(labels, m[1]) ? `0 ${sameWhere(labels, m[1]) * 0.7}` : '0 0'}`, code: `(V.mode !== TITLE && ${cond}) ? ${text(q.text, cx)} : '_'` });
      continue;
    }
    if ((m = /^(title|over|paused)\s+(.+)$/.exec(s))) {
      // one or more texts, each with its own `if CONDITION`
      const items = [...m[2].matchAll(/"([^"]*)"\s*(?:if\s+([^"]+?))?\s*(?="|$)/g)];
      if (!items.length || items.map((x) => x[0]).join('').replace(/\s/g, '') !== m[2].replace(/\s/g, '')) throw new RuleError(line, `${m[1]} "text" ["text" if CONDITION] ...: texts in double quotes, each may have if CONDITION after it`);
      const mode = m[1] === 'title' ? 'TITLE' : m[1] === 'over' ? 'OVER' : 'PAUSED';
      for (const it of items) {
        const cx = c(line), cond = it[2] ? cnd(`if ${it[2]}`, cx) : 'true';
        const n = m[1] === 'title' ? ++titles : m[1] === 'over' ? ++overs : ++pauses;
        labels.push({ name: `${m[1]}${n}`, pin: `@${m[1]} ${n}`, code: `(V.mode === ${mode} && ${cond}) ? ${text(it[1], cx)} : '_'` });
        screens.push({ mode: m[1], label: `${m[1]}${n}`, text: it[1], plain: !it[2] });
      }
      continue;
    }
    throw new RuleError(line, `cannot read the game line '${s}' (see guide find)`);
  }
  // the lines of a screen sit in a block centred on the screen, closer together when there are many
  const counts: Record<string, number> = { title: titles, over: overs, paused: pauses };
  for (const l of labels) {
    const q = /^@(\w+) (\d+)$/.exec(l.pin);
    if (!q) continue;
    const count = counts[q[1]], gap = Math.min(1.2, 9 / Math.max(1, count));
    l.pin = `center 0 ${(((+q[2] - 1) - (count - 1) / 2) * gap).toFixed(2)}`;
  }
  for (const v of inits.values()) if (!/^-?\d+(\.\d+)?$/.test(v)) throw new RuleError(lines[0]?.line ?? 0, `a var starts at a number: '${v}'`);
  // over and paused screens repeat the order of the title's lines
  const knobs = holes.map((h) => h.knob);
  const varList = [...vars];
  const resetCode = varList.filter((v) => !keep.has(v)).map((v) => `V.${v} = ${fx(+(inits.get(v) ?? 0))};`).join(' ');
  const keyList = [...new Set([...keys].map(keyAction))];
  const script = `// Made by \`kiln find\` from the game block of a sketch: the rules, read each tick.
// Values the search picked are the fields of \`knobs\` on the entity \`game\` in the scene.
// Modes: ${titles ? '0 title, ' : ''}1 play, 2 paused, 3 over. Outside play every entity with a pos is held where it was.
const TITLE = 0, PLAY = 1, PAUSED = 2, OVER = 3;
export default (k) => {
  k.component('vars', 'the numbers of the game (fixed-point) and its mode', [
    { name: 'mode', type: 'int', def: 0 }, { name: 'ready', type: 'int', def: 0 },
${keyList.map((a) => `    { name: 'was_${a}', type: 'int', def: 0 },`).join('\n')}
${varList.map((v) => `    { name: '${v}', type: 'fx', def: ${fx(+(inits.get(v) ?? 0))} },`).join('\n')}
  ]);
  k.component('knobs', 'numbers the search picked', [${knobs.map((n) => `{ name: '${n}', type: 'fx', def: 0 }`).join(', ')}]);
  k.component('home', 'where an entity was at tick 0 (x..vz), where it is held outside play (hx..hvz), whether it is hidden', [
    { name: 'x', type: 'fx', def: 0 }, { name: 'y', type: 'fx', def: 0 }, { name: 'z', type: 'fx', def: 0 },
    { name: 'vx', type: 'fx', def: 0 }, { name: 'vy', type: 'fx', def: 0 }, { name: 'vz', type: 'fx', def: 0 },
    { name: 'hx', type: 'fx', def: 0 }, { name: 'hy', type: 'fx', def: 0 }, { name: 'hz', type: 'fx', def: 0 },
    { name: 'hvx', type: 'fx', def: 0 }, { name: 'hvy', type: 'fx', def: 0 }, { name: 'hvz', type: 'fx', def: 0 },
    { name: 'hid', type: 'int', def: 0 },
  ]);
  k.component('seen', 'what this entity overlapped on the tick before', [{ name: 'with', type: 'str', def: '' }]);
  const id = (w, name) => { const i = w.ids.get(name); if (i === undefined) throw new Error('find: no entity ' + name); return i; };
  const mod = (a, b) => { if (!b) return 0; const r = a % b; return r < 0 ? r + b : r; };
  const floor = (a) => Math.floor(a / ${ONE}) * ${ONE};
  const num = (v, places) => { if (!places) return String(Math.floor(v / ${ONE})); const s = k.fmtFx(Math.trunc(v * 10 ** places / ${ONE}) * Math.trunc(${ONE} / 10 ** places)); return s.includes('.') ? s : s + '.0'; };
  const pressed = (w, V, a) => w.on(a) && !V['was_' + a];
  // the pointer on an entity's box; an event (a button's) this tick
  const on = (w, e) => { const q = w.pointer, p = w.get(e, 'pos'), ${boards.size ? `d = w.get(e, 'board'), b = w.get(e, 'box') ?? (d && { w: d.w * ${ONE}, h: d.h * ${ONE} })` : `b = w.get(e, 'box')`}; return !!(q && p && b && q.x >= p.x && q.y >= p.y && q.x < p.x + b.w && q.y < p.y + b.h); };
  // Where this step's events begin, set as the rules' first system starts: what it emits (press, each, every) is
  // stamped with the tick before, since the step counts the tick on after it, yet it is this step's (as a tally hears it).
  let from = 0;
  const heard = (w, name) => { for (let i = from; i < w.events.length; i++) if (w.events[i].name === name) return true; return false; };
${boards.size ? boardCode(ONE) : ''}
  const overlap = (w, a, b) => {
    const p = w.get(a, 'pos'), q = w.get(b, 'pos'), s = w.get(a, 'box'), r = w.get(b, 'box');
    if (!p || !q || !s || !r) return false;
    if (w.get(a, 'home')?.hid || w.get(b, 'home')?.hid) return false;
    return p.x < q.x + r.w && q.x < p.x + s.w && p.y < q.y + r.h && q.y < p.y + s.h && p.z < q.z + r.d && q.z < p.z + s.d;
  };
  // the tick a overlaps b and did not on the tick before (kept on b: one text of a's ids)
  const began = (w, a, b) => {
    const now = overlap(w, a, b), s = w.get(b, 'seen'), tag = '.' + a + '.', was = s.with.includes(tag);
    if (now && !was) s.with += tag; else if (!now && was) s.with = s.with.replace(tag, '');
    return now && !was;
  };
  const hide = (w, e) => { const h = w.get(e, 'home'); if (!h || h.hid) return; h.hid = 1; const p = w.get(e, 'pos'); p.y -= ${fx(10000)}; };
  const unhide = (w, e) => { const h = w.get(e, 'home'); if (!h || !h.hid) return; h.hid = 0; const p = w.get(e, 'pos'); if (p.y < ${fx(-5000)}) p.y += ${fx(10000)}; };
  const hold = (w) => { for (const e of w.query('pos', 'home')) { const p = w.get(e, 'pos'), h = w.get(e, 'home'), v = w.get(e, 'vel'); h.hx = p.x; h.hy = p.y; h.hz = p.z; if (v) { h.hvx = v.x; h.hvy = v.y; h.hvz = v.z; } } };
  const toOver = (w, V) => {
    if (V.mode !== PLAY) return;
    V.mode = OVER;
${bests.map(([b, a]) => `    V.newbest = V.${a} > V.${b} ? ${ONE} : 0; if (V.${a} > V.${b}) V.${b} = V.${a};`).join('\n')}
    hold(w); w.emit('over', '', '');
  };
  const begin = (w, V) => {
    for (const e of w.query('pos', 'home')) {
      const p = w.get(e, 'pos'), h = w.get(e, 'home'), v = w.get(e, 'vel');
      p.x = h.x; p.y = h.y; p.z = h.z; h.hid = 0;
      if (v) { v.x = h.vx; v.y = h.vy; v.z = h.vz; }
    }
    for (const e of w.query('seen')) w.get(e, 'seen').with = '';
    ${resetCode}
    V.mode = PLAY; w.emit('start', '', '');
  };
  k.system((w) => {
    from = w.events.length;
    const g = id(w, 'game'), V = w.get(g, 'vars'), K = w.get(g, 'knobs');
    if (!V.ready) {
      for (const e of w.query('pos')) {
        const p = w.get(e, 'pos'), v = w.get(e, 'vel');
        w.add(e, 'home', { x: p.x, y: p.y, z: p.z, vx: v ? v.x : 0, vy: v ? v.y : 0, vz: v ? v.z : 0, hx: p.x, hy: p.y, hz: p.z, hvx: v ? v.x : 0, hvy: v ? v.y : 0, hvz: v ? v.z : 0, hid: 0 });
        if (w.has(e, 'box')) w.add(e, 'seen', { with: '' });
      }
      V.ready = 1;
      ${titles ? 'V.mode = TITLE;' : 'begin(w, V);'}
    }
${start ? `    if ((V.mode === TITLE || V.mode === OVER) && pressed(w, V, '${start}')) begin(w, V);` : ''}
${pause ? `    else if (V.mode === PLAY && pressed(w, V, '${pause}')) { V.mode = PAUSED; hold(w); w.emit('paused', '', ''); }
    else if (V.mode === PAUSED && pressed(w, V, '${pause}')) { V.mode = PLAY; w.emit('resumed', '', ''); }` : ''}
    if (V.mode === PLAY) V.t += ${Math.round(ONE / hz)};
${[...boards.keys()].map((b) => `    B.look(w, id(w, '${b}'));`).join('\n')}
${pre.map((l) => '    ' + l).join('\n')}
${keyList.map((a) => `    V.was_${a} = w.on('${a}') ? 1 : 0;`).join('\n')}
  });
  k.system((w) => {
    const g = id(w, 'game'), V = w.get(g, 'vars'), K = w.get(g, 'knobs');
${post.map((l) => '    ' + l).join('\n')}
    if (V.mode !== PLAY) for (const e of w.query('pos', 'home')) {
      const p = w.get(e, 'pos'), h = w.get(e, 'home'), v = w.get(e, 'vel');
      p.x = h.hx; p.y = h.hy; p.z = h.hz; if (v) { v.x = h.hvx; v.y = h.hvy; v.z = h.hvz; }
    }
    // what is hidden stays away even when a rule puts it somewhere (a ring that follows the hero)
    for (const e of w.query('home')) { const h = w.get(e, 'home'); if (h.hid) { const p = w.get(e, 'pos'); if (p.y > ${fx(-5000)}) p.y -= ${fx(10000)}; } }
${labels.map((l) => `    w.get(id(w, '${l.name}'), 'label').text = ${l.code};`).join('\n')}
${texts.map((l) => `    w.get(id(w, '${l.name}'), 'label').text = ${l.code};`).join('\n')}
${buttons.map((b) => `    { const e = id(w, '${b.name}'), lit = ${b.lit}, over = on(w, e); w.get(e, 'label').text = ${b.code}; w.get(e, 'sprite').color = lit ? (over ? '#e0a845' : '#b9832c') : over ? '#56688c' : '#2f3a4f'; }`).join('\n')}
  }, 'post');
};
`.replace(/\n\n+/g, '\n');
  const scene = (values: Record<string, number>): string => {
    const out = ['entity game', `  vars`];
    if (knobs.length) out.push(`  knobs ${knobs.map((n) => `${n}=${fmtFx(fx(values[n] ?? 0))}`).join(' ')}`);
    for (const l of labels) out.push('', `entity ${l.name}`, `  pin ${l.pin}`, `  label _`);
    // the panel: buttons (a click, or the key, emits the button's name), then texts
    for (const b of buttons) out.push('', `entity ${b.name}`, `  pos ${panel.x} ${+b.y.toFixed(2)}`, `  box ${panel.w} 1.4`, `  sprite color=#2f3a4f`, `  label _`, `  button ${b.name}${b.key ? ` key=${b.key}` : ''}`);
    // a label with no box is drawn centred on its x, its foot at its y: the middle of the panel, a line down
    for (const t of texts) out.push('', `entity ${t.name}`, `  pos ${panel.x + panel.w / 2} ${+(t.y + 1).toFixed(2)}`, `  label _`);
    // a board with no camera of the sketch's own: a view of the board and the panel
    if (firstBoard && !parts.camera) {
      const right = buttons.length || texts.length ? panel.x + panel.w : firstBoard.x + firstBoard.w, bottom = Math.max(firstBoard.y + firstBoard.h, panel.y + panel.bottom);
      const w = right - firstBoard.x + 2, h = bottom - firstBoard.y + 2;
      out.push('', 'entity view', `  pos ${+(firstBoard.x + w / 2 - 1).toFixed(2)} ${+(firstBoard.y + h / 2 - 1).toFixed(2)}`, `  camera ${+w.toFixed(2)} ${+h.toFixed(2)}`);
    }
    return out.join('\n') + '\n';
  };
  return { script, scene, holes, keys: [...keys], start, pause, screens };
}

const sameWhere = (labels: { pin: string }[], where: string): number => labels.filter((l) => l.pin.startsWith(where + ' ')).length;
function cnd(rest: string, c: Ctx): string {
  const m = /^if\s+(.+)$/.exec(rest.trim());
  if (!m) throw new RuleError(c.line, `after the text: if CONDITION, not '${rest}'`);
  const r = expr(m[1], c);
  return r.bool ? r.code : `(${r.code} !== 0)`;
}
