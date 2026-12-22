// What someone else read: the caller (an AI agent, or later a model behind the window) hands over
// the part of a sentence the reader did not understand, as cells of the table or as one short
// script. The engine judges it: the words, the names, what a script may touch; then the game must
// again be won and lost by an input that replays. Only then does it take the place of the old one.
import type { Count, Place, Rule, Table, Thing } from './table.ts';

/**
 * read: the places in the sentence this speaks for. things, place, counts, rules: cells to add (a thing with an id that is
 * there replaces it). drop: rules to take out, by their `when`. code: a part, `export default (k) => { ... }`.
 * win, lose: inputs (TICK KEY down|up lines) for rules only the code knows; they are played, not believed.
 */
export interface Given { read?: [number, number][]; things?: Partial<Thing>[]; place?: Partial<Place>[]; counts?: Count[]; rules?: Partial<Rule>[]; drop?: string[]; code?: string; win?: string; lose?: string }

const MOVES = /^(keys-(x|y|xy|step|turn)|down|up|left|right|across|bounce|roam|still|shot|to:[\w-]+)$/, FORMS = /^(maze|lanes|river|under|from-(top|bottom|left|right|sides|any))$/, COUNTS = /^(score|miss|life|air|time|have:[\w-]+)(@[12])?$/;
const WHEN: Record<string, number> = { touch: 2, 'touch-self': 1, leave: 2, key: 1, every: 1, after: 1, count: 3, none: 1, cover: 2 }, DO: Record<string, [least: number, most: number]> = { gone: [1, 1], make: [1, 1], add: [2, 2], push: [1, 1], block: [1, 1], open: [1, 1], grow: [1, 1], faster: [1, 2], back: [1, 1], win: [0, 1], lose: [0, 0] };
const PLAIN = ['me', 'shot', 'wall', 'soil', 'exit', 'start', 'all'];
/** What a part may not reach for: anything outside the world it is given, and anything that differs from run to run. */
const REACH = /\b(import|require|globalThis|window|document|self|process|eval|Function|fetch|XMLHttpRequest|WebSocket|Worker|localStorage|indexedDB|crypto|WebAssembly|Atomics|SharedArrayBuffer|navigator|setImmediate|queueMicrotask|Date|performance|setTimeout|setInterval|constructor|__proto__)\b|Math\s*\.\s*random|Math\s*\[/;

export const HOW = `given = { read: ["words"], things: [{id, at, n, who, move}], place: [{form, of?, n?}], counts: [{id, start}], rules: [{when, if?, do, at}], drop: ["touch me t3"], code, win, lose }
move  keys-x keys-y keys-xy keys-step keys-turn down up left right across bounce roam still to:ID        who: 1 or 2 (whose keys), 0
place maze lanes river under from-top from-bottom from-left from-right from-sides from-any       count score miss life air have:ID
when  touch A B | touch-self A | leave A top|bottom|left|right|any | key shoot | every S | after S | count NAME >= N | none A | cover A B      if: count NAME >= N
do    gone A | make A | add NAME N | push A | block A | open A | grow A | faster A [BY] | back A | win | lose      (arrays: ["touch","t1","t2"], [["gone","t2"],["add","score",1]])
names me shot wall soil exit start, or a thing's id
code  export default (k) => { k.system((w) => { ... }, 'post') }   (kiln guide script); a thing's entities: w.match('#t1');
      its field on: 1 in play; to end: const F = w.get(w.ids.get('game'), 'arena'); F.end = 1 (won) or 2 (lost); w.emit('win', '', '')
win, lose  the inputs, when only the code knows how it ends
at, read  words of the sentence as they stand there, or [from, to]`;

/** The table with what was given in it, or why it cannot be. */
export function take(old: Table, g: Given): { table?: Table; errors: string[] } {
  // A place may be given as the words themselves: "the jaguar" for [79, 89].
  const at = <T extends { at?: unknown }>(x: T): T => (typeof x?.at === 'string' ? { ...x, at: place(x.at) } : x), place = (w: string): unknown => { const i = old.text.toLowerCase().indexOf(w.trim().toLowerCase()); return i < 0 || !w.trim() ? w : [i, i + w.trim().length]; };
  if (typeof g !== 'object' || g === null || Array.isArray(g)) return { errors: ['given is not an object'] };
  for (const k of ['read', 'things', 'place', 'counts', 'rules', 'drop'] as const) if (g[k] !== undefined && !Array.isArray(g[k])) return { errors: [`${k} is not a list`] };
  g = { ...g, read: g.read?.map((a) => (typeof a === 'string' ? place(a) : a)) as Given['read'], things: g.things?.map(at), place: g.place?.map(at), rules: g.rules?.map(at) };
  const errors: string[] = [], t: Table = structuredClone(old), err = (m: string): void => void errors.push(m), span = (a: unknown): a is [number, number] => Array.isArray(a) && a.length === 2 && a.every(Number.isInteger) && a[0] >= 0 && a[1] > a[0] && a[1] <= t.text.length;
  for (const k of Object.keys(g)) if (!['read', 'things', 'place', 'counts', 'rules', 'drop', 'code', 'win', 'lose'].includes(k)) err(`given has no '${k}'`);
  for (const a of g.read ?? []) if (!span(a)) err(`read ${JSON.stringify(a)}: words of the sentence, or [from, to] inside it (0 to ${t.text.length})`);
  for (const d of g.drop ?? []) { const n = t.rules.length; t.rules = t.rules.filter((r) => r.when.map((v) => v ?? '?').join(' ') !== d); if (n === t.rules.length) err(`drop '${d}': no such rule`); }
  for (const x of g.things ?? []) {
    if (typeof x.id !== 'string' || !/^[A-Za-z][\w-]*$/.test(x.id)) { err(`thing ${JSON.stringify(x.id)}: an id of letters and digits`); continue; }
    if (!MOVES.test(x.move ?? 'still')) err(`thing ${x.id}: no move '${x.move}'`);
    if (x.n !== undefined && x.n !== 'many' && !(Number.isInteger(x.n) && x.n > 0 && x.n <= 60)) err(`thing ${x.id}: n is 1 to 60, or "many"`);
    if (x.at && !span(x.at)) err(`thing ${x.id}: at ${JSON.stringify(x.at)} is not in the sentence`);
    // What stands at the same words is the same thing, whatever the reader called it: the new one takes its name everywhere.
    const was = span(x.at) ? t.things.find((o) => o.id !== x.id && o.at && o.at[0] < (x.at as [number, number])[1] && o.at[1] > (x.at as [number, number])[0]) : undefined;
    if (was) { const to = (v: string | number | null): string | number | null => (v === was.id ? x.id! : v); t.rules = t.rules.map((r) => ({ ...r, when: r.when.map(to), do: r.do.map((d) => d.map(to) as (string | number)[]) })); t.place = t.place.map((p) => (p.of === was.id ? { ...p, of: x.id } : p)); for (const o of t.things) if (o.move === `to:${was.id}`) o.move = `to:${x.id}`; t.things = t.things.filter((o) => o !== was); }
    t.things = t.things.filter((o) => o.id !== x.id); t.things.push({ id: x.id, at: x.at ?? null, by: 'given', n: x.n ?? 1, who: x.who ?? 0, move: x.move ?? 'still', ...(x.look ? { look: x.look } : {}), ...(x.speed ? { speed: x.speed } : {}) });
  }
  const ids = new Set([...t.things.map((x) => x.id), ...PLAIN]), ref = (v: unknown, where: string): void => { if (!ids.has(String(v))) err(`${where}: no thing '${v}' (there are: ${t.things.map((x) => x.id).join(' ') || 'none'}; ${PLAIN.join(' ')})`); };
  for (const x of t.things) if (x.move.startsWith('to:')) ref(x.move.slice(3), `thing ${x.id}`);
  for (const p of g.place ?? []) { if (!FORMS.test(p.form ?? '')) err(`place: no '${p.form}'`); else { if (p.of) ref(p.of, 'place'); t.place.push({ form: p.form!, at: p.at ?? null, by: 'given', ...(p.n ? { n: p.n } : {}), ...(p.of ? { of: p.of } : {}) }); } }
  for (const c of g.counts ?? []) { if (!COUNTS.test(c.id ?? '')) err(`count: no '${c.id}'`); else if (c.start !== null && !Number.isFinite(c.start)) err(`count ${c.id}: start is a number or null`); else { t.counts = t.counts.filter((o) => o.id !== c.id); t.counts.push({ id: c.id, start: c.start }); } }
  const numbers = (c: unknown[], w: string): void => { if (!t.counts.some((q) => q.id === c[1])) err(`${w}: no count '${c[1]}' (add it to counts)`); if (!['>=', '<=', '==', '>', '<'].includes(String(c[2]))) err(`${w}: compare with >= <= == > <`); if (c[3] !== null && !Number.isFinite(c[3])) err(`${w}: a number, or null for the maker to choose`); };
  for (const r of g.rules ?? []) {
    const w = r.when ?? [], name = `rule ${w.join(' ')}`;
    if (!(String(w[0]) in WHEN)) { err(`${name}: no when '${w[0]}'`); continue; }
    if (w.length !== WHEN[String(w[0])] + 1) { err(`${name}: ${w[0]} takes ${WHEN[String(w[0])]}`); continue; }
    if (['touch', 'cover'].includes(String(w[0]))) { ref(w[1], name); ref(w[2], name); } else if (['touch-self', 'leave', 'none'].includes(String(w[0]))) ref(w[1], name); else if (w[0] === 'count') numbers(w, name);
    if (r.if) { if (r.if[0] !== 'count' || r.if.length !== 4) err(`${name}: if is ["count", NAME, ">=", N]`); else numbers(r.if, name); }
    if (!r.do?.length) err(`${name}: it does nothing`);
    for (const d of r.do ?? []) {
      const n = DO[String(d[0])];
      if (!n) { err(`${name}: no do '${d[0]}'`); continue; }
      if (d.length - 1 < n[0] || d.length - 1 > n[1]) { err(`${name}: '${d.join(' ')}' takes ${n[0]}${n[1] > n[0] ? ` to ${n[1]}` : ''}`); continue; }
      if (d[0] === 'add') { if (!t.counts.some((q) => q.id === d[1])) err(`${name}: no count '${d[1]}' (add it to counts)`); if (!Number.isFinite(d[2])) err(`${name}: add NAME NUMBER`); } else if (!['win', 'lose'].includes(String(d[0]))) ref(d[1], name);
    }
    // One clock ends it one way: a time that was given stands for the one the reader left open.
    if (w[0] === 'after') t.rules = t.rules.filter((o) => !(o.when[0] === 'after' && o.by !== 'given' && r.do?.some((d) => o.do.some((e) => e[0] === d[0]))));
    t.rules = t.rules.filter((o) => o.when.join() !== w.join() || JSON.stringify(o.if) !== JSON.stringify(r.if)); t.rules.push({ when: w, ...(r.if ? { if: r.if } : {}), do: r.do ?? [], at: r.at ?? null, by: 'given' });
  }
  if (g.code !== undefined) { const bad = REACH.exec(g.code); if (bad) err(`code: '${bad[0]}' is not for a part, nor in a comment of it (only k and w)`); if (!/export\s+default/.test(g.code)) err('code: no export default (k) => { ... }'); }
  if (!t.things.some((x) => x.who)) err('nobody has the keys: a thing with who: 1');
  const ends = (d: string): boolean => t.rules.some((r) => r.do.some((q) => q[0] === d)) || !!g.code;
  if (!ends('win')) err('nothing wins: a rule with ["win"]'); if (!ends('lose') && !t.things.some((x) => x.who === 2)) err('nothing loses: a rule with ["lose"]');
  if (errors.length) return { errors };
  // The words it speaks for are understood by whoever gave it: they are counted apart from what the reader read.
  const spans = [...(g.read ?? []), ...[...(g.things ?? []), ...(g.place ?? []), ...(g.rules ?? [])].map((x) => x.at).filter((a): a is [number, number] => !!a)];
  t.given = spans; t.unread = t.unread.filter((u) => !spans.some((a) => a[0] < u.at![1] && a[1] > u.at![0])); t.ok = true;
  return { table: t, errors };
}
