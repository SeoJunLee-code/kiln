// What a row of the promise is about, as far as that can be told without knowing what words mean:
// the names of the game that its cells use, and the numbers they say. From these come the demands:
// broken copies of which at least one must make the row's own expects fail. An expect that fails only
// on copies that have nothing to do with the row shows nothing of the row.
import type { Copy } from './copies.ts';

/** A number the row says and nothing has. `at`: a rule about the same thing with another number. */
export interface Lack { v: number; at?: Copy }
/** `any`: of all the copies one. `about`: of those that touch what the row names. `number`: of those that make a number it says one more, or one less. */
export interface Demand { n: number; kind: 'any' | 'about' | 'number'; copies: Copy[]; says: string }

const SMALL = new Set('a an the and or then to of in on at by is it its be as with from for into out off up down left right not no nor every each any all one more less than that this them they there here when while if so very go goes come comes get gets let press pressed hold held key keys button click move moves start starts end ends game play plays screen show shows shown see seen look text label new again other back first last next same time times seconds second'.split(' '));
/** Words of the format itself, not of a game. */
const FORMAT = new Set('trigger tally when button push race ctrl drive car solid timer bounce nav pace body impulse force rigid vel thing rule pos box sprite label pin tag color image emit then hit despawn self load reset anim freeze const let if else for return get set has add math min max floor'.split(' '));
export const stem = (w: string): string => { const x = w.toLowerCase().replace(/\d+$/, ''); return x.length > 4 && /ies$/.test(x) ? `${x.slice(0, -3)}y` : x.length > 4 && /(ing|ed)$/.test(x) ? x.replace(/(ing|ed)$/, '') : x.length > 3 && /[^s]s$/.test(x) ? x.slice(0, -1) : x; };
const words = (s: string): string[] => (s.match(/[A-Za-z]+|[가-힣]+/g) ?? []).map(stem).filter((w) => w.length > 1);

const COUNT: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, hundred: 100, twice: 2, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 서른: 30 };
/** The numbers a row says of the game, without those it quotes (a text on the screen), a list of them, and without one: "one more" is what counting is. `keys`: figures that are keys of the game. */
export function numbersIn(row: string, keys: Set<string> = new Set()): number[] {
  const s = row.replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, ' ').replace(/\d+(?:,\s*\d+)+/g, ' '), out = new Set<number>();
  for (const m of s.matchAll(/(?<![\w.,:x×-])(\d+)(?![\w.:x×]|,\d)/g)) if (!keys.has(m[1])) out.add(+m[1]);
  for (const m of s.matchAll(/[A-Za-z]+/g)) if (COUNT[m[0].toLowerCase()]) out.add(COUNT[m[0].toLowerCase()]);
  for (const m of s.matchAll(/(?<![가-힣])(두|둘|세|셋|네|넷|다섯|여섯|일곱|여덟|아홉|열|스무|서른)(?=\s*(번|개|마리|명|칸|초|판|바퀴|목숨|째|을|이|가|은|를|\s))/g)) out.add(COUNT[m[1]]);
  // "At the fifth, not at the fourth": the four only says that it is five.
  return [...out].filter((v) => v >= 2 && !out.has(v + 1));
}

/** The word or figure by which a row says a number, if it does. */
export function wordOf(row: string, v: number): string | undefined {
  const s = row.replace(/`[^`]*`/g, ' ');
  if (new RegExp(`(?<![\\d.])${v}(?![\\d.])`).test(s)) return String(v);
  for (const [w, n] of Object.entries(COUNT)) if (n === v && (/[a-z]/.test(w) ? new RegExp(`\\b${w}\\b`, 'i').test(s) : numbersIn(s).includes(v) && s.includes(w))) return w;
  return v === 1 ? /\bone\b|하나/i.exec(s)?.[0] : v === 0 ? /\bnone\b|\bzero\b|\bempty\b/i.exec(s)?.[0] : undefined;
}
/** What a copy is of: the thing its line belongs to, the event it gives or waits for, who it is about, the name of its number. */
export function touches(k: Copy): Set<string> {
  const l = k.was, own = [k.block ?? '', ...(/^ {2}trigger (\S+) ([\w-]+)/.exec(l)?.slice(1) ?? []), /^ {2}(?:tally|when|button) ([A-Za-z][\w-]*)/.exec(l)?.[1] ?? '', /^ {2}timer \S+ ([\w-]+)/.exec(l)?.[1] ?? '', ...[...l.matchAll(/\b(\w+)(?==\d)/g)].map((m) => m[1]).filter((w) => !FORMAT.has(w)), ...[...l.matchAll(/(?:emit:|then=)([\w-]+)/g)].map((m) => m[1])];
  // A condition of a script is about the names in it.
  if (k.file.endsWith('.ts')) own.push(...(l.replace(/\/\/.*$/, '').match(/[A-Za-z]{3,}/g) ?? []).filter((w) => !FORMAT.has(w)));
  return new Set(words(own.join(' ').replace(/[-_.#]/g, ' ')));
}

/**
 * What the expects of a row ask of: the things they name, the events, and the things whose lines give those events. That a
 * line gives an event about the same hero ties nothing: everything in a game is about the hero.
 */
function asked(all: string[], copies: Copy[], avoid: boolean): Set<string> {
  // That a thing did not come says nothing of what makes it come, but for a row that is about keeping clear of it.
  const asks = avoid ? all : all.filter((a) => !/^expect (?:count \S+ == 0|never) /.test(`${a} `));
  const out = new Set<string>(), events = new Set<string>(), put = (s: string): void => { for (const w of words(s.replace(/[-_.#]/g, ' '))) out.add(w); };
  for (const a of asks) {
    const at = /^expect at \d+ ([\w-]+)\.([\w-]+)\.\S+ \S+ (\S+)$/.exec(a), ev = /^expect (?:count|event) ([\w-]+)/.exec(a)?.[1], of = /^expect (?:gone|never|reach) (#?[\w-]+)(?: (#?[\w-]+))?/.exec(a);
    if (at) { put(at[1]); put(at[2]); if (!/^-?[\d.]+$/.test(at[3])) put(at[3]); }
    if (ev) { put(ev); events.add(ev); }
    if (of) { put(of[1]); if (of[2] && of[2] !== 'by') put(of[2]); }
  }
  for (const k of copies) if (k.kind === 'rule') {
    const l = k.was, gives = [/^ {2}trigger \S+ ([\w-]+)/, /^ {2}button ([\w-]+)/, /^ {2}timer \S+ ([\w-]+)/, /then=([\w-]+)/, /emit:([\w-]+)/].map((r) => r.exec(l)?.[1]).filter((x): x is string => !!x);
    if (gives.some((e) => events.has(e)) || (events.has('load') && l.includes('load:'))) { put(k.block ?? ''); for (const e of gives) put(e); const w = /^ {2}(?:tally|when) ([\w-]+)/.exec(l)?.[1]; if (w) put(w); }
  }
  return out;
}

/** `row`: its cells but for the number and the kind. `asks`: its expects. `plain`: it is of what is there to begin with (a thing, nothing done), not of a rule. `figures`: every number written anywhere in the game. `came`: when the events it asks of came, in seconds. */
export function demands(n: number, row: string, asks: string[], copies: Copy[], plain = false, came: number[] = [], keys: Set<string> = new Set(), figures: Set<number> = new Set()): { list: Demand[]; names: Set<string>; lacks: Lack[] } {
  const said = new Set(words(row.replace(/`[^`]*`/g, ' ')).filter((w) => !SMALL.has(w))), must = copies.filter((k) => k.kind !== 'script' && k.kind !== 'thing');
  const about = must.filter((k) => k.file.endsWith('.kiln') && [...touches(k)].some((w) => said.has(w))), names = new Set(about.flatMap((k) => [...touches(k)].filter((w) => said.has(w))));
  const list: Demand[] = [{ n, kind: 'any', copies, says: '' }];
  if (plain) return { list, names, lacks: [] };
  const by = asked(asks, copies, /avoid|dodge|stay clear|keep clear|without|피하|닿지 않|안 닿/i.test(row));
  if (about.length && ![...names].some((w) => by.has(w))) list.push({ n, kind: 'about', copies: about, says: [...names].map((x) => `'${x}'`).join(', ') });
  const lacks: Lack[] = [], values = asks.flatMap((a) => (/ (?:==|!=|<=?|>=?) (\S+)/.exec(a)?.[1] ?? '').match(/\d+(\.\d+)?/g) ?? []).map(Number);
  const timed = /\bseconds?\b|\bsec\b|초/i.test(row);
  for (const v of numbersIn(row, keys)) {
    // A number with a name that the row says (`laps=3`, "three laps") is the one meant, and no other of the same line.
    const all = must.filter((k) => k.kind === 'number' && (!k.key || !k.file.endsWith('.ts') || said.has(stem(k.key)))), named = all.filter((k) => k.key && said.has(stem(k.key))), numbers = named.length ? named : all, has = numbers.filter((k) => k.value === v), akin = numbers.filter((k) => k.file.endsWith('.kiln') && [...touches(k)].some((w) => said.has(w))), near = has.filter((k) => [...touches(k)].some((w) => said.has(w))), use = near.length ? near : names.size ? [] : has.filter((k) => k.file.endsWith('.kiln'));
    if (use.length) for (const by of [1, -1] as const) { const one = use.filter((k) => k.by === by); if (one.length) list.push({ n, kind: 'number', copies: one, says: String(v) }); }
    // The number is nowhere: neither a rule of the game nor what an expect asks for (a time is shown by when its event came).
    // Written somewhere else in the game (a price, a time in ticks), it may well be meant there: that cannot be told, and is not held against it.
    else if ((akin.length || !figures.has(v)) && !values.includes(v) && !(timed && came.some((t) => Math.abs(t - v) <= 0.1))) lacks.push({ v, at: akin.find((k) => k.value !== v) });
  }
  // "The count is 0 again", "from 3 to 0": a value that is told is one that is asked for.
  for (const m of row.replace(/`[^`]*`/g, ' ').matchAll(/\b(?:is|are|to|reads|shows) (\d+)\b(?![.:]\d)|(\d+)(?:이 된다|으로|로 돌아)/g)) { const v = +(m[1] ?? m[2]); if (v < 2 && asks.length && !values.includes(v)) lacks.push({ v }); }
  return { list, names, lacks };
}

/**
 * Things of one kind that do not do the same: ball1 and ball2, wall_left and wall_right, wallN and wallW, of which one
 * has a trigger or is solid and the other is not. One kind is a name up to its number, its last capital or its side.
 */
export function unlike(text: string): string[] {
  const kinds = new Map<string, { name: string; has: Set<string> }[]>(), blocks = [...text.matchAll(/^(entity|prefab) (\S+)\n((?: {2}.*\n?)*)/gm)];
  const compsOf = (body: string): string[] => [...body.matchAll(/^ {2}([a-z]\w*)(?: (\S+))?/gm)].flatMap((m) => (m[1] === 'like' ? compsOf(blocks.find((b) => b[2] === m[2])?.[3] ?? '') : ['trigger', 'solid', 'push', 'button', 'rigid'].includes(m[1]) ? [m[1]] : []));
  for (const b of blocks) { const k = /^([A-Za-z][a-z_-]*?)(?:[-_]?\d+|[NSEWLRTB]|[-_](?:left|right|top|bottom|north|south|east|west|up|down|[a-z]))$/.exec(b[2])?.[1]; if (b[1] === 'entity' && k && k.length > 2) (kinds.get(k) ?? kinds.set(k, []).get(k)!).push({ name: b[2], has: new Set(compsOf(b[3])) }); }
  return [...kinds].flatMap(([, xs]) => { const all = new Set(xs.flatMap((x) => [...x.has])); return xs.length < 2 ? [] : [...all].flatMap((c) => { const no = xs.filter((x) => !x.has.has(c)); return no.length && no.length <= xs.length / 2 ? [`${no.map((x) => x.name).join(', ')} has no '${c}', and ${xs.filter((x) => x.has.has(c)).map((x) => x.name).slice(0, 3).join(', ')} has`] : []; }); });
}
/** Words and numbers of a text on the screen, as they stand: `Caught 3  Missed 0` gives caught 3, missed 0. */
export const pairs = (text: string): [word: string, n: number][] => [...text.replace(/_/g, ' ').matchAll(/([A-Za-z가-힣]+)\W{1,3}(-?\d+)(?![\d.])/g)].map((m) => [stem(m[1]), +m[2]]);
export const saidWords = (s: string): Set<string> => new Set(words(s));
/** The clause of the request, else the row, that has a word in common with a line of the game. */
export function speaksOf(k: Copy, request: string, rows: Record<number, { text: string }>): string | undefined {
  const own = touches(k), has = (t: string): boolean => words(t.replace(/`[^`]*`/g, ' ')).some((w) => !SMALL.has(w) && own.has(w));
  const clause = request.split(/(?<=[,.;!?])\s+/).find(has), row = clause === undefined ? Object.entries(rows).find(([, r]) => has(r.text)) : undefined;
  return clause !== undefined ? `the request: "${clause.trim()}"` : row && `check ${row[0]}: "${row[1].text.trim()}"`;
}
