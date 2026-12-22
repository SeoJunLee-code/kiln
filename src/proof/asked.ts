// The lines of the request that no expect speaks of. A game made by an agent has a line or two of expects (of 50 such
// games 42 had nine or fewer), and `ok` says nothing of what they do not ask. So `done` says it first, and stops for none
// of it. The lines are the numbered rows of CHECKS.md, else of SPEC.md; an expect speaks of row N under `# check N`
// (src/speccheck.ts). Whether it says what the row says is not known here: only whether there is one that can fail.
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadMods } from '../load.ts';
import { expectsOf, rowsOf, starterOf } from '../new.ts';
import { freeLink, loadBackend, physicsOf } from '../physics.ts';
import { ONE } from '../fx.ts';
import { run } from '../run.ts';
import type { Mods } from '../run.ts';
import { labelText } from '../sim.ts';
import { checksIn, ofList, specOf, tagsOf } from '../speccheck.ts';
import type { SpecCheck } from '../speccheck.ts';
import { registry } from '../world.ts';
import type { World } from '../world.ts';
import { firstInput, open } from './plays.ts';
import type { Case, Game } from './plays.ts';

const HOW = 'one row for each thing asked for, | # | Do | See |, and "# check N" above the expects that show row N (guide checks)';
/** Characters of the first line's rows, and how many rows get a hint. */
const ROOM = 200, HINTS = 3;
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

/** Events the engine's own parts give: they are not written in the game. */
const OWN = new Set(['load', 'go', 'lap', 'finish']);
/** An expect that holds whatever the game does: a count of nothing or more, or none of an event that nothing in the game gives. */
export function empty(line: string, g: Game): boolean {
  const m = /^\s*expect\s+count\s+(\S+)(?:\s+of\s+\S+)?\s+(\S+)\s+(-?[\d.]+)\s+at\s/.exec(line);
  if (!m) return false;
  const [, name, op, v] = m, val = +v;
  if ((op === '>=' && val <= 0) || (op === '>' && val < 0) || (op === '!=' && val < 0)) return true;
  if (!((op === '==' && val === 0) || op === '<' || op === '<=') || OWN.has(name)) return false;
  const word = new RegExp(`(?<![\\w-])${name.replace(/\W/g, '\\$&')}(?![\\w-])`);
  // A name put together by a script (`emit('hit' + n)`) cannot be looked for.
  return ![...g.files].some(([f, t]) => !f.endsWith('.input') && (t.split('\n').some((l) => !/^\s*(expect\s|#|\/\/)/.test(l) && word.test(l)) || (f.endsWith('.ts') && /emit\(\s*[^'"`\s]|emit\([^,)]*\+/.test(t))));
}
/** `at N WHO.comp.field OP value`, where OP leaves room: true from the first tick to the last, and not at the edge of it, it says nothing of what was done. */
const loose = (line: string): { key: string; op: string; val: string; by: number } | undefined => { const m = /^\s*expect\s+at\s+(\d+)\s+(\S+\.\w+\.\w+)\s+(<=?|>=?|!=)\s+(-?[\d.]+)\s*$/.exec(line); return m ? { by: +m[1], key: m[2], op: m[3], val: m[4] } : undefined; };

/** Plays a case to `ticks`, without its expects. */
async function play(g: Game, c: Case, ticks: number, each: (w: World) => void): Promise<void> {
  const text = g.files.get(c.scene)!, file = join(g.dir, c.scene);
  let w: World | undefined;
  try {
    await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(g.dir, p))));
    const mods: Mods = await loadMods(text, file), input = firstInput(g, c)?.split('\n').filter((l) => /^\s*\d+\s/.test(l)).join('\n');
    run(text, { input, file, mods, ticks, each: (x) => { w = x; each(x); } });
  } catch { /* what does not run is said by the test */ }
  if (w?.physics) freeLink(w);
}
const OPS: Record<string, (a: number, b: number) => boolean> = { '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b, '!=': (a, b) => a !== b };
const isFx = (key: string): boolean => { const [, c, f] = key.split('.'); return registry.get(c)?.fields.find((x) => x.name === f)?.type === 'fx'; };
const valueOf = (w: World, key: string): number | undefined => { const [n, c, f] = key.split('.'), id = w.ids.get(n), v = id === undefined ? undefined : w.get(id, c)?.[f]; return typeof v === 'number' ? v : undefined; };
/** Is each of these lines true at every tick of its play, the first too, without coming to its edge? */
async function always(g: Game, c: Case, ls: { key: string; op: string; val: string; by: number }[]): Promise<boolean> {
  let all = true, n = 0;
  await play(g, c, Math.min(6000, Math.max(...ls.map((l) => l.by)) + 60), (w) => {
    n++;
    for (const l of ls) { const v = valueOf(w, l.key), b = +l.val * (isFx(l.key) ? ONE : 1); if (v === undefined || !OPS[l.op](v, b) || (w.tick === l.by && Math.abs(v - b) < 1)) all = false; }
  });
  return all && n > 0;
}

/** The words of a text that could name something: `Score`, `점수`. */
const words = (s: string): string[] => [...new Set((s.toLowerCase().match(/[a-z]{3,}|\p{Script=Hangul}{2,}/gu) ?? []).filter((w) => !COMMON.has(w)))];
const COMMON = new Set('the and for with are its one two that this then from into while when until each every any all not but has have can only same shows show shown press hold let key keys button click screen game after before down left right over starts start stays goes 화면 나온다 누른다 보인다'.split(' '));
interface Shown { scene: string; path: string; says: string; words: string[]; /** it is another text at another time, or has a number */ moves: boolean }
/** What each scene writes on the screen, and the field to ask for it by. */
async function written(g: Game): Promise<Shown[]> {
  const out: Shown[] = [];
  for (const scene of [...g.files.keys()].filter((f) => f.endsWith('.kiln'))) {
    const c = g.cases.find((x) => x.scene === scene)!, text = g.files.get(scene)!, last = Math.max(0, ...[...(firstInput(g, c) ?? '').matchAll(/^\s*(\d+)\s/gm)].map((m) => +m[1])), by = new Map<string, Shown>();
    await play(g, c, Math.min(1200, last + 30), (w) => {
      if (w.tick % 10 && w.tick > 2) return;
      for (const id of w.query('label')) {
        const name = w.names[id], says = labelText(w, id).replace(/\s+/g, ' ').trim();
        if (!name || !/[\p{L}\d]/u.test(says)) continue;
        const raw = new RegExp(`^entity ${name.replace(/\W/g, '\\$&')}\\n(?: {2}.*\\n)*? {2}label (\\S+)`, 'm').exec(text)?.[1] ?? '', fields = [...raw.matchAll(/([^{}]*)\{([\w-]+\.\w+\.\w+)[^}]*\}/g)].map((m) => ({ path: m[2], of: m[1] }));
        if (!fields.length) fields.push({ path: raw.includes('%') && w.has(id, 'tally') ? `${name}.tally.n` : `${name}.label.text`, of: says });
        for (const { path, of } of fields) { const old = by.get(path); by.set(path, { scene, path, says, words: words(`${of} ${name} ${path.split('.')[2]}`), moves: /\d/.test(says) || old?.moves === true || (old !== undefined && old.says !== says) }); }
      }
    });
    out.push(...by.values());
  }
  return out;
}

export interface Asked { first: string; more: string[] }
/** What to say first, and what of the screen the rows seem to speak of; nothing when every row has an expect or is left to a person. */
export async function asked(dir: string): Promise<Asked | undefined> {
  const mine = join(dir, 'CHECKS.md'), own = existsSync(mine) ? readFileSync(mine, 'utf8') : '', from = own ? starterOf(own) : undefined, came = (n: number): boolean => !!from && rowsOf(own).some((r) => +r.slice(1).split('|')[0] === n && from.rows.has(r));
  // The rows a starter came with, word for word, are not the request's.
  const left = checksIn(own).filter((c) => !came(c.n)), file = left.length ? mine : specOf(dir) ?? (own ? mine : undefined), checks: SpecCheck[] = file === undefined ? [] : file === mine ? left : checksIn(readFileSync(file, 'utf8'));
  if (from && file === mine && !left.length) return { first: `CHECKS.md has only the rows the starter '${from.name}' came with, so nothing says what of the request is not tested: write the request into it, ${HOW}`, more: [] };
  if (file === undefined || !checks.length) return { first: `the request is written nowhere, so nothing says what is not tested: write it into CHECKS.md, ${HOW}`, more: [] };
  const g = open(dir), tags = ofList(tagsOf(dir, [...g.files.keys()]), checks, file === mine ? checks : checksIn(own))[0], played = new Set(g.cases.map((c) => c.from));
  const missing: SpecCheck[] = [], judged: number[] = [];
  for (const c of checks) {
    const its = tags.filter((t) => t.n === c.n), said = its.filter((t) => t.kind === 'check' && played.has(t.file)).flatMap((t) => t.expects.map((l) => ({ from: t.file, text: g.files.get(t.file)!.split('\n')[l - 1] }))).filter((e) => !empty(e.text, g) && !from?.expects.has(expectsOf(e.text)[0]));
    if (said.length && said.every((e) => loose(e.text))) {
      let none = true;
      for (const f of new Set(said.map((e) => e.from))) if (none) none = await always(g, g.cases.find((x) => x.from === f)!, said.filter((e) => e.from === f).map((e) => loose(e.text)!));
      if (none) said.length = 0;
    }
    if (said.length) continue;
    if (its.some((t) => t.kind === 'judge')) judged.push(c.n); else missing.push(c);
  }
  if (!missing.length) return undefined;
  let list = '', n = 0;
  for (const c of missing) { const one = `${c.n} "${cut(c.text.replace(/\s+/g, ' '), 48)}"`; if (n && list.length + one.length > ROOM) break; list += (n++ ? ', ' : '') + one; }
  if (n < missing.length) list += `, and ${missing.slice(n).map((c) => c.n).join(' ')}`;
  const first = `${missing.length} of ${checks.length} lines of the request (${basename(file)}) have no expect under a "# check N" that can fail: ${list}${judged.length ? ` (${judged.length} more left to a person by # judge)` : ''}${from ? file === mine ? `. Rows and expects still as the starter '${from.name}' had them are not counted` : `. CHECKS.md and its "# check" comments are the starter '${from.name}''s: write the request's rows into it, and number them anew` : ''}`;
  const all = await written(g), often = new Map<string, number>(), more: string[] = [];
  for (const s of all) for (const w of s.words) often.set(w, (often.get(w) ?? 0) + 1);
  for (const c of missing) {
    if (more.length >= HINTS) break;
    const its = words(c.text), near = all.filter((s) => s.moves || c.text.toLowerCase().includes(s.says.toLowerCase())).map((s) => ({ s, n: s.words.filter((w) => its.includes(w)).reduce((a, w) => a + 1 / often.get(w)!, 0) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).filter((x, i, l) => l.findIndex((y) => y.s.path === x.s.path) === i).slice(0, 2);
    if (near.length) more.push(`${c.n}: "# check ${c.n}", then ${near.map(({ s }) => `\`expect at N ${s.path} == ?\` (now "${cut(s.says, 24)}", ${s.scene})`).join(', ')}`);
  }
  if (more.length) more.unshift('put for ? what the request says, not what is there now: a wrong game would pass that too. A NAME.CASE.input presses keys, and after a line `scene OTHER.kiln` goes on in the scene that is loaded, with what it is handed');
  return { first, more };
}
