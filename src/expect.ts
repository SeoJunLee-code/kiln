import { fmtFx, parseFx } from './fx.ts';
import { KilnFail, expectWords/*play*/, meant/*/play*/ } from './scene.ts';
import type { Diag, RawExpect } from './scene.ts';
import { labelText, meets } from './sim.ts';
/*play*/import { changes } from './store.ts';
import type { Table } from './store.ts';/*/play*/
import { registry } from './world.ts';
import type { World } from './world.ts';

export interface Expect {
  line: number;
  text: string;
  kind: 'reach' | 'never' | 'at' | 'event' | 'gone' | 'count';
  a: string;
  /** reach, never: what `a` meets. event, count: whose event it must be (`of WHO`), or '' for anyone's. */
  b: string;
  /** deadline tick; Infinity = whole run */
  by: number;
  path: string[];
  op: string;
  val: number | string;
  /*play*/
  /** at: values added up, when the line has more than one (`a.pos.x - b.pos.x == 8`, `a.pos.x < b.pos.x + 8`): each with its sign and what one of it is in fx. `path` is the first, `val` what the numbers of the line come to. */
  sum?: [sign: number, path: string[], one: number][];
  /*/play*/
  /** undefined while undecided */
  ok?: boolean;
  note: string;
  best: number;
  /*play*/
  /**
   * The note `closest gap` the tools leave unwritten (a search would write it for every gap that is nearer): the tick
   * (-1: none, `note` is what it says), and where the first of `a` with a pos was then (x NaN: none had one). `noteOf` writes it.
   */
  nt?: number; nx?: number; ny?: number; nz?: number;
  /*/play*/
}

const OPS: Record<string, (a: number | string, b: number | string) => boolean> = {
  '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b,
  '==': (a, b) => a === b, '!=': (a, b) => a !== b,
};
/*play*/ const USAGE = `forms: reach A B by N | never A B | gone A by N | event NAME [of WHO] by N | count NAME [of WHO] OP VALUE at N | at N A.comp.field [- B.comp.field] OP VALUE`; /*/play*/

/** What a word says: a quoted one with a space in it without its marks, any other as it is (`"GO"` is four characters). */
const said = (word: string): string => (/\s/.test(word) ? word.slice(1, -1) : word);

/*play*/
// (A built game leaves out the lines that compare two values: they were judged when it was built, and it is smaller.)
/** The field a word names, when it is one that holds a number: ENTITY.component.field. */
const numeric = (word: string): string | undefined => {
  const p = word.split('.'), type = p.length === 3 ? registry.get(p[1])?.fields.find((f) => f.name === p[2])?.type : undefined;
  return type === 'str' ? undefined : type;
};

/** `a.pos.x - b.pos.x + 2` as signed values and one number, added into `e`; false when it is not that. */
function add(e: Expect, words: string[], side: number): boolean {
  return words.length % 2 === 1 && words.every((word, i) => {
    if (i % 2) return word === '+' || word === '-';
    const sign = words[i - 1] === '-' ? -side : side, v = parseFx(word), type = v === null ? numeric(word) : '';
    if (v !== null) e.val = (e.val as number) - sign * v;
    else if (type) e.sum!.push([sign, word.split('.'), type === 'fx' ? 1 : 65536]);
    return type !== undefined;
  });
}

/*/play*/

/** What an `at` line reads now: a number or a text; undefined when one of its entities or components is not there. */
export function reading(w: World, e: Expect): number | string | undefined {
  const get = ([name, comp, field]: string[]): number | string | undefined => { const id = w.match(name)[0]; return id === undefined ? undefined : w.get(id, comp)?.[field]; };
  /*play*/
  if (e.sum) {
    const n = e.sum.reduce((all, [sign, path, one]) => all + sign * one * ((get(path) as number | undefined) ?? NaN), 0);
    return n === n ? n : undefined;
  }
  /*/play*/
  return get(e.path);
}

/**
 * Whether a label shows the text a line asks for. Asked of the screen, not of the scene line: `_` is the space it is
 * drawn as, `{who.comp.field}` and `%` are the values in them, and the quotes around a word are the line's own.
 */
function shows(w: World, name: string, v: string, val: string): boolean {
  const seen = labelText(w, w.match(name)[0]), as = (s: string): boolean => s.replace(/%20|_/g, ' ') === seen;
  return v === val || as(val) || (/^".*"$/.test(val) && as(val.slice(1, -1)));
}

/*play*/
/** A text as an expect line asks for it. */
const asked = (v: string): string => (/\s/.test(v) ? `"${v}"` : v);
const bare = (v: string): string => /^(["']).*\1$/.exec(v) ? v.slice(1, -1) : v;

/** `event lap by player by 900`: `of` is the word that was meant. `event lap player by 900` can be a name with a space too: both are said, no edit. */
function whose(t: string[], w: World): { hint: string; fix?: Diag['fix'] } | undefined {
  const end = t[0] === 'event' && t[t.length - 2] === 'by' ? t.length - 2 : t[0] === 'count' && t[t.length - 2] === 'at' ? t.length - 4 : 0;
  if ((end !== 3 && end !== 4) || !w.ids.has(t[end - 1])) return undefined;
  const to = `${t[1]} of ${t[end - 1]}`;
  const line = (what: string): string => `expect ${t[0]} ${what} ${t.slice(end).join(' ')}`;
  if (end === 3) return { hint: `whose event it is: ${line(to)}; one name with a space: ${line(`"${t[1]} ${t[2]}"`)}` };
  return { hint: `whose event it is: ${line(to)}`, fix: { from: t.slice(1, end).join(' '), to } };
}

/**
 * The entity whose `lap` a line should ask for, when it asks for anyone's: the first car the player drives, where the
 * computer drives another. A rival's lap passed `expect event lap by N` with no key pressed (docs/SOLVE-RACE-2026-12-22.ko.md).
 */
export function lapOf(w: World, e: Pick<Expect, 'kind' | 'a' | 'b' | 'op' | 'val'>): string | undefined {
  if (e.a !== 'lap' || e.b || (e.kind !== 'event' && !(e.kind === 'count' && (e.op === '>' || (e.val as number) > 0) && e.op[0] !== '<'))) return undefined;
  if (!w.query('race').length) return undefined;
  const cars = w.query('car'), mine = cars.find((id) => !w.get(id, 'car')!.path);
  return mine !== undefined && cars.some((id) => w.get(id, 'car')!.path) ? w.names[mine]! : undefined;
}

/** A text or event name with spaces and no quotes (or not the right ones) around it: the line that was meant, and the edit. */
function spaced(t: string[]): { hint: string; fix: Diag['fix'] } | undefined {
  const n = t.length, tail = t[0] === 'event' && t[n - 2] === 'by' ? n - 2 : t[0] === 'count' && t[n - 2] === 'at' ? n - 4 : 0;
  const [a, b] = t[0] === 'at' ? [4, n] : [1, t[tail - 2] === 'of' ? tail - 2 : tail];
  if (b - a < 2) return undefined;
  if (t[0] === 'at' && (!OPS[t[3]] || registry.get(t[2].split('.')[1])?.fields.find((f) => f.name === t[2].split('.')[2])?.type !== 'str')) return undefined;
  const from = t.slice(a, b).join(' '), text = from.replace(/^["']|["']$/g, ''), to = asked(text);
  if (text.includes('"')) return undefined;
  return { hint: `text with a space goes in quotes: expect ${[...t.slice(0, a), to, ...t.slice(b)].join(' ')}`, fix: { from, to } };
}

/**
 * What to write when a text was compared with what only looks like it: the quotes of a word without a space are part
 * of the word, and a scene line writes a space as %20. The verdict stays. A label is asked for as it is drawn (`shows`),
 * so of one only the quote that does not close is worth a word.
 */
function meantText(e: Expect, v: string, label: boolean): string {
  const val = e.val as string, open = /^"[^"]*$/.test(val) ? `; the quote does not close on the line (a # before a space starts a comment)` : '';
  if (v === val || label) return v === val ? '' : open;
  const line = `write expect at ${e.by} ${e.path.join('.')} ${e.op} ${asked(v)}`;
  const plain = (s: string): string => bare(s).replace(/%20|_/g, ' ');
  if (v !== '' && !/[\n\r]|"/.test(v) && plain(v) === plain(val)) return `; ${line}`;
  if (val === '""') return `; "" is two quote marks here, not empty text: ask for the text itself`;
  return open;
}
/*/play*/

/*play*/
/** `at N` with several values on either side of OP, read into `e`; false when the line is not that. */
function two(e: Expect, t: string[]): boolean {
  const o = t.findIndex((x) => OPS[x]);
  e.sum = []; e.val = 0;
  if (o < 3 || !add(e, t.slice(2, o), 1) || !add(e, t.slice(o + 1), -1) || !e.sum.length) { e.sum = undefined; return false; }
  e.kind = 'at'; e.by = /^\d+$/.test(t[1]) ? +t[1] : NaN; e.op = t[o]; e.path = e.sum[0][1]; e.a = e.path[0];
  return true;
}
/*/play*/

/**
 * Expectation forms (A/B are entity names or #tags):
 *   reach A B by N      A overlaps B at some tick <= N
 *   never A B           A never overlaps B during the run
 *   gone A by N         A has been despawned by tick N
 *   event NAME by N     a trigger emitted NAME by tick N
 *   event NAME of WHO by N   ... and it was WHO's: the one that gave it, or touched the trigger that did (also after count NAME)
 *   count NAME OP V at N   the number of NAME events emitted up to tick N compares true
 *   at N A.comp.field OP VALUE
 *   at N A.comp.field - B.comp.field OP VALUE, at N A.comp.field OP B.comp.field + VALUE   numbers of two (or more) compared
 * The text of a label is compared with what it shows on the screen.
 * A text value or event name with a space in it goes in quotes: at 60 over.label.text == "Game Over".
 */
export function parseExpects(raw: RawExpect[], w: World, file = 'scene'): Expect[] {
  const diags: Diag[] = [];
  const out: Expect[] = [];
  for (const r of raw) {
    const err = (code: string, msg: string, hint?: string, fix?: Diag['fix']) => diags.push(fix ? { code, file, line: r.line, msg, hint, fix } : { code, file, line: r.line, msg, hint });
    const t = expectWords(r.text);
    const e: Expect = { line: r.line, text: r.text, kind: 'reach', a: '', b: '', by: Infinity, path: [], op: '', val: 0, note: '', best: Infinity/*play*/, nt: -1, nx: 0, ny: 0, nz: 0/*/play*/ };
    const int = (s: string | undefined): number => (/^\d+$/.test(s ?? '') ? +s! : NaN);
    const ref = (s: string): string => {
      if (w.match(s).length) return s;
      if (s.startsWith('#')) err('K110', `'${s}' matches no entity`/*play*/, 'no entity has that tag'/*/play*/);
      else { /*play*/const m = meant(s, w.ids.keys());/*/play*/ err('K110', `'${s}' matches no entity`/*play*/, m.hint, m.fix/*/play*/); }
      return s;
    };
    // Whose event: `of WHO` goes out of the words and into `b`. (A line with it was one word too many or two before.)
    if (t[2] === 'of' && ((t[0] === 'event' && t.length === 6) || (t[0] === 'count' && t.length === 8))) {
      e.b = t[3];
      /*play*/ if (e.b[0] === '#') err('K111', `'of ${e.b}': an event is of one entity`, 'name it: expect event lap of player by 900'); else /*/play*/ref(e.b);
      t.splice(2, 2);
    }
    if (t[0] === 'reach' && t.length === 5 && t[3] === 'by') { e.a = ref(t[1]); e.b = ref(t[2]); e.by = int(t[4]); }
    else if (t[0] === 'never' && t.length === 3) { e.kind = 'never'; e.a = ref(t[1]); e.b = ref(t[2]); }
    else if (t[0] === 'gone' && t.length === 4 && t[2] === 'by') { e.kind = 'gone'; e.a = ref(t[1]); e.by = int(t[3]); }
    else if (t[0] === 'event' && t.length === 4 && t[2] === 'by') { e.kind = 'event'; e.a = said(t[1]); e.by = int(t[3]); }
    else if (t[0] === 'count' && t.length === 6 && t[4] === 'at') {
      e.kind = 'count'; e.a = said(t[1]); e.op = t[2]; e.by = int(t[5]);
      e.val = int(t[3]);
      if (Number.isNaN(e.val)) err('K104', `'${t[3]}' is not a valid count`);
      if (!OPS[e.op]) err('K111', `unknown operator '${e.op}'`/*play*/, 'valid: < <= > >= == !='/*/play*/);
    }
    /*play*/
    else if (t[0] === 'at' && t.length > 4 && (t.length > 5 || (numeric(t[2]) && numeric(t[4]))) && two(e, t)) {
      for (const [, path] of e.sum!) ref(path[0]);
    }
    /*/play*/
    else if (t[0] === 'at' && t.length === 5) {
      e.kind = 'at'; e.by = int(t[1]); e.path = t[2].split('.'); e.op = t[3];
      if (!OPS[e.op]) err('K111', `unknown operator '${e.op}'`/*play*/, 'valid: < <= > >= == !='/*/play*/);
      const [name, comp, field] = e.path;
      const fd = registry.get(comp)?.fields.find((x) => x.name === field);
      if (e.path.length !== 3) err('K111', `'${t[2]}' must be ENTITY.component.field`);
      else {
        e.a = ref(name);
        if (!fd) {
          // The component or, when that is right, the field: whichever is misspelt, said and fixed by name.
          /*play*/ const def = registry.get(comp), having = [...registry.values()].filter((d) => d.fields.some((x) => x.name === field)).map((d) => d.name);
          // (Of the components, those that have such a field: `poss.x` is pos, not pass.)
          const m = def ? meant(field, def.fields.map((x) => x.name)) : meant(comp, having.length ? having : registry.keys());
          const fix = m.fix && { from: t[2], to: def ? `${name}.${comp}.${m.fix.to}` : `${name}.${m.fix.to}.${field}` };
          err('K111', `unknown field '${comp}.${field}'`, m.hint, fix); /*/play*/
          if (!diags.length) err('K111', t[2]);   // a built game's
        }
        else {
          const v = fd.type === 'str' ? said(t[4]) : fd.type === 'fx' ? parseFx(t[4]) : int(t[4]);
          if (v === null || Number.isNaN(v)) { /*play*/ err('K104', `'${t[4]}' is not a valid value for ${comp}.${field}`); /*/play*/ continue; }
          else e.val = v;
          /*blocked*/if (comp === 'blocked' && (v === 'none' || v === '""')) e.val = '';/*/blocked*/
        }
      }
    } else {
      // A built game's expects were checked when it was built: what helps to write one is left out of it, as in scene.ts.
      /*play*/ const m = whose(t, w) ?? spaced(t); err('K111', `cannot parse 'expect ${r.text}'`, m?.hint ?? USAGE, m?.fix); /*/play*/
      continue;
    }
    if (Number.isNaN(e.by)) err('K104', `tick must be a non-negative integer`);
    out.push(e);
  }
  if (diags.length) throw new KilnFail(diags);
  return out;
}

/** Is `x` an event this line is about: by its name and, with `of WHO`, by the one that gave it or touched what did. */
export const heard = (e: Expect, x: { name: string; a: string; b: string }): boolean => x.name === e.a && (!e.b || x.a === e.b || x.b === e.b);

/** Last tick the run must reach to decide every expectation. */
export const lastTick = (es: Expect[]): number => es.reduce((m, e) => (Number.isFinite(e.by) ? Math.max(m, e.by) : m), 0);

/*play*/
// The tables `gap` reads, and whether anything has a rot or quat, kept while the world and who is in each of its tables
// stay the same (src/store.ts `changes`, as sim.ts `find` keeps an answer): the tools ask it of every pair on every tick.
const GT = { w: undefined as World | undefined, n: -1, v: -1, pos: undefined as Table | undefined, box: undefined as Table | undefined, poly: undefined as Table | undefined, turns: 0 };
/*/play*/

/** Free distance between two boxes summed over the axes; -1 when they overlap, null when either has no pos+box. */
export function gap(w: World, a: number, b: number): number | null {
  /*play*/
  if (GT.w !== w || GT.n !== changes.n || GT.v !== w.version) {
    const c = w.comps;
    GT.w = w; GT.n = changes.n; GT.v = w.version; GT.pos = c.get('pos'); GT.box = c.get('box'); GT.poly = c.get('poly'); GT.turns = c.get('rot')?.size || c.get('quat')?.size || 0;
  }
  /*/play*/
  // By columns (src/store.ts): a search asks this of every world it makes, and makes no object for it.
  const pt = /*play*/GT.pos ?? /*/play*/w.comps.get('pos'), bt = /*play*/GT.box ?? /*/play*/w.comps.get('box');
  const ar = pt ? pt.at(a) : -1, br = pt ? pt.at(b) : -1, as = bt ? bt.at(a) : -1, bs = bt ? bt.at(b) : -1;
  if (ar < 0 || br < 0 || as < 0 || bs < 0) return null;
  const P = pt!.cols, B = bt!.cols, polys = /*play*/GT.poly ?? /*/play*/w.comps.get('poly');
  const ax = P[0][ar] as number, ay = P[1][ar] as number, az = P[2][ar] as number, bx = P[0][br] as number, by = P[1][br] as number, bz = P[2][br] as number;
  const aw = B[0][as] as number, ah = B[1][as] as number, ad = B[2][as] as number, bw = B[0][bs] as number, bh = B[1][bs] as number, bd = B[2][bs] as number;
  // One that stands turned (poly turned, or a box a rot or quat turns) can reach out of its box as written: ask its outline first.
  // (The tools first see whether the two are too far apart for that: a search asks this of every pair on every tick.)
  if (((polys && polys.size && (polys.get(a)?.pts === 'turned' || polys.get(b)?.pts === 'turned')) || /*play*/GT.turns || /*/play*/w.comps.get('rot')?.size || w.comps.get('quat')?.size)/*play*/ && (polys?.has(a) || polys?.has(b) || !far(ax, aw, bx, bw, ay, ah, by, bh, az, ad, bz, bd))/*/play*/ && meets(w, a, b)) return -1;
  // Boxes that overlap around circles that do not are as near as can be without touching.
  if (ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by && az < bz + bd && az + ad > bz) return meets(w, a, b) ? -1 : 1;
  // Summed over x, y and z.
  return Math.max(0, ax - bx - bw, bx - ax - aw) + Math.max(0, ay - by - bh, by - ay - ah) + Math.max(0, az - bz - bd, bz - az - ad);
}

/*play*/
/**
 * Whether two boxes (corner and size along x, y and z) lie too far apart to meet however a rot or quat turns either.
 * A box, a capsule or `poly turned`, turned about its middle any way, stays within its middle and the sum of its sides
 * (doubled, as here; the box that holds it, turnbox.ts `grow`, is a unit or two more): two whose middles lie further
 * apart along some axis than both sums and 8 units do not meet. Not for a polygon by its corners, which may reach
 * further. What is not a number answers false. Only ever "no" where `meets` says no, so `gap` answers the same.
 */
function far(ax: number, aw: number, bx: number, bw: number, ay: number, ah: number, by: number, bh: number, az: number, ad: number, bz: number, bd: number): boolean {
  const r = 8 + Math.abs(aw) + Math.abs(ah) + Math.abs(ad) + Math.abs(bw) + Math.abs(bh) + Math.abs(bd);
  return Math.abs(2 * ax + aw - 2 * bx - bw) > r || Math.abs(2 * ay + ah - 2 * by - bh) > r || Math.abs(2 * az + ad - 2 * bz - bd) > r;
}
/*/play*/

const where = (w: World, ref: string): string => {
  const p = w.match(ref).map((id) => w.get(id, 'pos')).find(Boolean);
  return p ? `${ref} at ${fmtFx(p.x as number)},${fmtFx(p.y as number)}${p.z ? `,${fmtFx(p.z as number)}` : ''}` : `${ref} has no pos`;
};

/*play*/
/** Keeps what the note of a nearer gap says, to be written when it is read (`noteOf`): the tick, and where `where` would say. */
function later(w: World, e: Expect): void {
  e.nt = w.tick; e.nx = NaN;
  for (const id of w.match(e.a)) {
    const p = w.get(id, 'pos');
    if (p) { e.nx = p.x as number; e.ny = p.y as number; e.nz = p.z as number; break; }
  }
}

/** What an expect's note says, in the tools: `note`, or the note of its closest gap that evalTick left unwritten. */
export function noteOf(e: Expect): string {
  if (!(e.nt! >= 0)) return e.note;
  const at = e.nx !== e.nx ? `${e.a} has no pos` : `${e.a} at ${fmtFx(e.nx!)},${fmtFx(e.ny!)}${e.nz ? `,${fmtFx(e.nz)}` : ''}`;
  return `closest gap ${fmtFx(e.best)} at tick ${e.nt}, ${at}`;
}

/** Writes that note, as it is now, into `note` (an expect that is decided, or finished, keeps it). */
function written(e: Expect): void {
  e.note = noteOf(e);
  e.nt = -1;
}
/*/play*/

/*play*/
/** Whose the event was, when it was not the one's a line asks for. */
function others(w: World, e: Expect): string {
  const who = [...new Set(w.events.filter((x) => x.name === e.a).map((x) => x.a).filter(Boolean))];
  return who.length ? `; ${e.a} was ${who.slice(0, 4).join(', ')}'s, not ${e.b}'s` : '';
}
/*/play*/

/** Evaluate after every step (and once before the first). */
export function evalTick(w: World, es: Expect[]): void {
  for (const e of es) {
    if (e.ok !== undefined) continue;
    if (e.kind === 'reach' || e.kind === 'never') {
      let touching = false;
      for (const a of w.match(e.a)) for (const b of w.match(e.b)) {
        const g = a === b ? null : gap(w, a, b);
        if (g === null) continue;
        if (g < 0) touching = true;
        else if (g < e.best) { e.best = g; /*play*/later(w, e); continue;/*/play*/ e.note = `closest gap ${fmtFx(g)} at tick ${w.tick}, ${where(w, e.a)}`; }
      }
      // A trigger that removes what it touches leaves nothing to measure: the contact still happened.
      const is = (ref: string, name: string, tag: string): boolean => (ref.startsWith('#') ? ref.slice(1) === tag : ref === name);
      if (!touching) touching = w.met.some((m) => (is(e.a, m.a, m.at) && is(e.b, m.b, m.bt)) || (is(e.a, m.b, m.bt) && is(e.b, m.a, m.at)));
      if (touching) { e.ok = e.kind === 'reach'; e.note = `tick ${w.tick}`/*play*/, e.nt = -1/*/play*/; }
      else if (w.tick >= e.by) e.ok = false/*play*/, written(e)/*/play*/;
    } else if (e.kind === 'gone') {
      if (!w.match(e.a).length) { e.ok = true; e.note = `tick ${w.tick}`; }
      else if (w.tick >= e.by) { e.ok = false; e.note = `still alive, ${where(w, e.a)}`; }
    } else if (e.kind === 'event') {
      const ev = w.events.find((x) => heard(e, x));
      if (ev) {
        e.ok = true; e.note = `tick ${ev.tick}`;
        /*play*/ const mine = lapOf(w, e); if (mine && ev.a !== mine) e.note += `, by ${ev.a}: for ${mine}'s own write expect event lap of ${mine} by ${e.by}`; /*/play*/
      }
      else if (w.tick >= e.by) { e.ok = false; e.note = `events so far: ${[...new Set(w.events.map((x) => x.name))].join(' ') || 'none'}`/*play*/ + (e.b ? others(w, e) : '')/*/play*/; }
    } else if (e.kind === 'count') {
      if (w.tick !== e.by) continue;
      const n = w.events.filter((x) => heard(e, x)).length;
      e.ok = OPS[e.op](n, e.val);
      e.note = `actual ${n}`;
      /*play*/ const mine = lapOf(w, e); if (mine) e.note += `, any car's: for ${mine}'s own write expect count lap of ${mine} ${e.op} ${e.val} at ${e.by}`; /*/play*/
    } else if (w.tick === e.by) {
      const [name, comp, field] = e.path, v = reading(w, e);
      if (v === undefined) {
        const [n, c] = /*play*/e.sum?.map((x) => x[1]).find((p) => reading(w, { ...e, sum: undefined, path: p }) === undefined) ?? /*/play*/e.path;
        e.ok = false; e.note = `${n} has no '${c}' at tick ${w.tick}`; continue;
      }
      /*play*/
      if (e.sum) {
        e.ok = OPS[e.op](v, e.val);
        // The line with what each of its fields reads: `actual 8.08 - 0.08 == 8`.
        const now = new Map(e.sum.map(([, p, one]) => [p.join('.'), fmtFx(one * (w.get(w.match(p[0])[0], p[1])![p[2]] as number))]));
        e.note = `actual ${e.text.split(/\s+/).slice(2).map((x) => now.get(x) ?? x).join(' ')}`;
        continue;
      }
      /*/play*/
      const label = comp === 'label' && field === 'text' && /[!=]=/.test(e.op);
      e.ok = label ? shows(w, name, v as string, e.val as string) === (e.op === '==') : OPS[e.op](v, e.val);
      e.note = `actual ${typeof v === 'number' && registry.get(comp)!.fields.find((x) => x.name === field)!.type === 'fx' ? fmtFx(v) : v/*blocked*/ || (comp === 'blocked' ? 'none' : v)/*/blocked*/}`;
      /*play*/
      if (typeof v === 'string' && typeof e.val === 'string') e.note += meantText(e, v, label);
      if (label && !e.ok && /[{%]/.test(v as string)) e.note += `; the screen shows ${labelText(w, w.match(name)[0])}`;
      /*/play*/
    }
  }
}

/*play*/
/**
 * Resolve whatever is still open at the end of the run. `load` names the scene this one
 * loaded, which ended it: nothing more can happen in it, so its event counts are final,
 * while a field that was to be read at a later tick has no value.
 */
export function finish(es: Expect[], w?: World, load?: string): void {
  for (const e of es) {
    if (e.ok !== undefined) continue;
    written(e);
    e.ok = e.kind === 'never';
    if (e.kind === 'count' && w && load !== undefined) {
      const n = w.events.filter((x) => heard(e, x)).length;
      e.ok = OPS[e.op](n, e.val);
      e.note = `actual ${n}, scene ended at tick ${w.tick} (load ${load})`;
    } else if (e.kind === 'at' || e.kind === 'count') e.note = w && load !== undefined ? `scene ended at tick ${w.tick} (load ${load}), before tick ${e.by}` : `run ended before tick ${e.by}`;
    else if (e.kind !== 'never' && w && load !== undefined && !e.note.includes('scene ended')) e.note = `${e.note ? e.note + '; ' : ''}scene ended at tick ${w.tick} (load ${load})`;
  }
}
/*/play*/
