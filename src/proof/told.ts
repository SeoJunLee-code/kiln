// Every expect holds. That is all that can be said: what no expect asks for can be wrong, and nothing here makes it
// right (lab/verify-proof/LIMIT.ko.md, PR #356: of 96 defects 17 were in what no expect looked at). So `done` tells what
// was found by playing the game some more, and stops for none of it:
//   what failed once and was changed      which lines could go and no expect would fail
//   the texts no expect asks for          what is another one, or never another one, when the game is played again
import { mkdtempSync, rmSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startScene } from '../gamemap.ts';
import { tapped } from './again.ts';
import type { Left } from './again.ts';
import type { Played } from './hand.ts';
import { Hands } from './hands.ts';
import { copiesOf } from './lines.ts';
import type { Copy } from './lines.ts';
import { bent } from './memory.ts';
import { open, usesOf } from './plays.ts';
import { pointed } from '../fuzz.ts';

const now = (): number => performance.timeOrigin + performance.now();
/** Characters for each kind of thing told, and of one line of the game. */
const ROOM = 300, WIDE = 80;
const cut = (s: string, n = WIDE): string => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
/** As many as there is room for, and how many more there are. */
function some(xs: string[], sep: string, room = ROOM): string {
  let out = '', n = 0;
  for (const x of xs) { if (n && out.length + x.length > room) break; out += (n++ ? sep : '') + x; }
  return n < xs.length ? `${out}${sep}and ${xs.length - n} more` : out;
}

export async function told(where: string, ms: number): Promise<string[]> {
  const until = now() + ms, dir = resolve(where), g = open(dir), tmp = mkdtempSync(join(tmpdir(), 'kiln-told-')), hands = new Hands(dir, tmp, Math.max(1, Math.min(4, availableParallelism()))), out: string[] = [];
  const textOf = (from: string): string[] => g.files.get(from)!.split('\n').map((l) => l.trim());
  try {
    for (const b of [bent(g)]) if (b.length) out.push(`failed once, and then changed or taken out: ${some(b.reverse().map((x) => `${x.from} \`${cut(x.was)}\`${x.note ? ` (${cut(x.note, 50)})` : ''}`), '; ')}`);

    const right = new Map<number, Played>(), ran = new Map<number, Record<string, Set<number>>>(), long = [...g.cases].sort((a, b) => (g.files.get(b.input ?? '')?.length ?? 0) - (g.files.get(a.input ?? '')?.length ?? 0));
    await Promise.all(long.map(async (c) => {
      const r = await hands.do({ what: 'right', cases: [c.id], until: Infinity }, 5000);
      if (!r || r.played[0].failed.length) return;
      right.set(c.id, r.played[0]); ran.set(c.id, Object.fromEntries(Object.entries(r.lines![c.id]).map(([f, l]) => [f, new Set(l)])));
    }));
    const cases = g.cases.filter((c) => right.has(c.id));

    // Played again, and played on.
    const left: Left[] = [], take = (xs?: Left[]): void => { for (const x of xs ?? []) if (!left.some((y) => y.key === x.key)) left.push(x); }, keeps = (f: string): boolean => /^ {2}keep /m.test(g.files.get(f)!), ways: number[][] = [], first = startScene(dir).scene;
    const go = (path: number[], at: string): void => {
      if (ways.length >= 6 || path.length > 6 || !g.files.has(at)) return;
      const next = [...new Map(cases.filter((c) => c.scene === at && right.get(c.id)!.opened).map((c) => [right.get(c.id)!.opened!, c] as const)).values()];
      if (path.some((p) => g.cases[p].scene === at)) { if (next[0] && keeps(at)) ways.push([...path, next[0].id]); return; }
      for (const c of next) go([...path, c.id], right.get(c.id)!.opened!);
    };
    if (first && [...g.files.keys()].some((f) => f.endsWith('.kiln') && keeps(f))) go([], first);
    const into = [...g.files.keys()].filter((f) => f.endsWith('.kiln') && keeps(f)).map((f) => ({ f, by: cases.filter((c) => c.scene !== f && right.get(c.id)!.opened === f).slice(0, 6).map((c) => c.id) })).filter((x) => x.by.length);
    const WON = /^(win|won|victory|cleared?)$/i, LOST = /^(lose|lost|dead|died|gameover|failed)$/i;
    // How far each scene is from the first: what is further on goes on with the game, what is nearer starts it anew.
    const depth = new Map<string, number>(first ? [[first, 0]] : []);
    for (const [at, d] of depth) for (const c of cases) { const to = right.get(c.id)!.opened; if (c.scene === at && to !== undefined && g.files.has(to) && !depth.has(to)) depth.set(to, d + 1); }
    const further = [...new Map(cases.flatMap((c) => { const to = right.get(c.id)!.opened; return to !== undefined && (depth.get(to) ?? 0) > (depth.get(c.scene) ?? Infinity) ? [[`${c.scene} ${to}`, { c, to }] as const] : []; })).values()].slice(0, 12);
    // Each key once in a scene, by the play that taps it first; the walls once a scene.
    const holds = new Map<number, string[]>(), taken = new Set<string>(), walled = [...g.files].filter(([f, t]) => f.endsWith('.kiln') && /^ {2}tiles\b/m.test(t) && /^ {2}ctrl\b/m.test(t)).flatMap(([f]) => cases.find((c) => c.scene === f)?.id ?? []);
    for (const c of cases) if (c.input) for (const k of tapped(g.files.get(c.input)!)) if (!taken.has(`${c.scene} ${k}`)) { taken.add(`${c.scene} ${k}`); (holds.get(c.id) ?? holds.set(c.id, []).get(c.id)!).push(k); }
    // A scene whose scripts read where the mouse is, and none of whose plays presses it.
    const undrawn = [...g.files].filter(([f, t]) => f.endsWith('.kiln') && pointed(usesOf(t).map((u) => g.files.get(u) ?? '').join('\n')) && !g.cases.some((c) => c.scene === f && /^\s*\d+\s+mouse\s+(down|tap)/m.test(g.files.get(c.input ?? '') ?? ''))).flatMap(([f]) => cases.find((c) => c.scene === f)?.id ?? []);
    // A scene that others open, and that opens nothing but itself.
    for (const [f, t] of g.files) {
      const to = [...t.matchAll(/\bload:([^+\s]+)/g)].map((m) => m[1]);
      if (f.endsWith('.kiln') && to.length && to.every((x) => x === f) && !/^use |^ {2}(ctrl|drive|car)\b/m.test(t) && [...g.files].some(([o, x]) => o !== f && x.includes(`load:${f}`))) left.push({ key: `${f} itself`, was: '', at: '', scene: f, text: `${f} opens nothing but itself: there is no way back from it` });
    }
    // The keys each scene's texts name, with the plays of the other scenes after its own; and a pause, where a scene has one.
    const all1 = [...g.files].filter(([f]) => /\.(kiln|ts)$/.test(f)).map(([, t]) => t).join('\n'), digits = /\bkey=[1-9]\b|['"`][1-9]['"`]/.test(all1), says = [...new Set(cases.map((c) => c.scene))].filter((f) => /^ {2}label\b/m.test(g.files.get(f)!)).map((f) => { const own = cases.filter((c) => c.scene === f).slice(0, 6).map((c) => c.id); return { own: own.length, by: [...own, ...cases.filter((c) => c.scene !== f).map((c) => c.id)] }; });
    const stops = [...new Set(cases.map((c) => c.scene))].filter((f) => [f, ...usesOf(g.files.get(f)!)].some((x) => /paus/i.test(g.files.get(x) ?? ''))).map((f) => cases.filter((c) => c.scene === f && c.input).slice(0, 3).map((c) => c.id)).filter((x) => x.length);
    const again = (o: { cases: number[] } & Record<string, unknown>) => () => hands.do({ what: 'again', until, lasts: o.cases.map((id) => right.get(id)!.ticks), ...o }, 5000);
    const jobs = [...says.map((x) => again({ cases: x.by, says: x.own, digits })), ...stops.map((x) => again({ cases: x, pause: true })), ...[...holds].map(([id, hold]) => again({ cases: [id], hold })), ...undrawn.map((id) => again({ cases: [id], drag: true })), ...walled.map((id) => again({ cases: [id], gaps: true })), ...into.map((x) => again({ cases: x.by, to: x.f })), ...further.map(({ c, to }) => again({ cases: [c.id, ...cases.filter((o) => o !== c && o.scene === c.scene).slice(0, 5).map((o) => o.id)], to, on: true })), ...ways.map((w) => again({ cases: [...w, ...cases.filter((o) => o.scene === g.cases[w.at(-1)!].scene && !w.includes(o.id)).slice(0, 5).map((o) => o.id)], legs: w.length })), ...cases.filter((c) => c.input).map((c) => () => {
      const p = right.get(c.id)!, own = p.events.find(([, n]) => WON.test(n) || LOST.test(n)), others = own && [...new Set([...g.files.values()].flatMap((t) => [...t.matchAll(/\b(\w+)\b/g)].map((m) => m[1])))].filter((n) => (WON.test(own[1]) ? LOST : WON).test(n));
      return hands.do({ what: 'again', cases: [c.id], until, ...(own && others!.length && !p.opened ? { ends: { over: own[0], others: others! } } : {}) }, 5000);
    })];
    // An event asked for by its name alone, that another thing gives with nothing pressed.
    const names = (c: (typeof cases)[number]): RegExpExecArray[] => textOf(c.from).map((l) => /^expect (?:event (\S+) by|count (\S+) (?:>=?|==) [1-9]\d* at) (\d+)$/.exec(l)).filter((m): m is RegExpExecArray => !!m && (m[1] ?? m[2]) !== 'load'), whose: string[] = [];
    const idle = cases.filter((c) => c.input && names(c).length).map((c) => async () => {
      const r = await hands.do({ what: 'still', cases: [c.id], until: Infinity }, 5000), p = r?.played[0];
      if (!p) return;
      for (const m of names(c)) {
        const e = m[1] ?? m[2], of = (q: Played): Set<string> => new Set(q.events.filter(([t, n]) => n === e && t <= +m[3]).map((x) => x[2])), here = of(right.get(c.id)!), there = of(p), line = textOf(c.from).indexOf(m[0]) + 1;
        const cars = e === 'lap' ? [...g.files.get(c.scene)!.matchAll(/^entity (\S+)\n(?: {2}.*\n)*? {2}car\b/gm)].map((x) => x[1]) : [], own = [...new Set([...here, ...cars])].filter((o) => !there.has(o));
        if (there.size && own.length && !p.failed.some((f) => f.line === line)) whose.push(`${c.from}:${line} \`${m[0]}\` holds with nothing pressed, by ${[...there].join(', ')}: ask for ${own[0]}'s own, as \`${m[0].replace(` ${e} `, ` ${e} of ${own[0]} `)}\``);
      }
    });
    await Promise.all([...jobs.map(async (j) => { if (now() < until) take((await j())?.left); }), ...idle.map(async (f) => { if (now() < until) await f(); })]);
    if (whose.length) out.push(`does not say whose: ${some(whose, '; ')}`);
    // Said once: that it shows 0 after every play is why it was looked at.
    for (const x of [...left]) if (x.lost && left.some((y) => y.text?.startsWith(`${x.scene} shows `) && y.text.includes(x.lost!))) left.splice(left.indexOf(x), 1);
    if (left.length) out.push(`played again or on: ${some(left.map((x) => x.text ?? `${x.key} was ${x.was} at the first start and is another one after ${x.at}`), '; ')}`);

    // Lines that could go, or be turned round, and nothing would fail.
    const uses = (k: Copy, c: (typeof cases)[number]): boolean => {
      if (k.file.endsWith('.ts')) return !!ran.get(c.id)![k.file]?.has(k.line);
      const e = /^ {2}(?:trigger \S+|when) ([\w-]+)/.exec(k.was)?.[1];
      return c.scene === k.file && (!e || right.get(c.id)!.events.some((x) => x[1] === e));
    };
    const all = copiesOf(g.files), sigs = Object.fromEntries([...right].map(([i, p]) => [i, p.sig!])), free: Copy[] = [], short = [...cases].sort((a, b) => right.get(a.id)!.ticks - right.get(b.id)!.ticks);
    let i = 0, looked = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      while (i < all.length && now() < until) {
        const k = all[i++], mine = short.filter((c) => uses(k, c)).map((c) => c.id);
        if (!mine.length) { looked++; continue; }
        const r = await hands.do({ what: 'copy', cases: mine, put: k, sigs, until });
        if (r?.late) continue;
        looked++;
        if (r?.changed && !r.noticed) free.push(k);
      }
    }));
    const lines = [...new Map(free.sort((a, b) => a.id - b.id).map((k) => [`${k.file}:${k.line}`, k])).values()];
    if (lines.length) out.push(`without it the game plays otherwise, and no expect fails: ${some(lines.map((k) => `${k.file}:${k.line} \`${cut(k.was.trim(), 60)}\`${k.now === '' ? '' : ` (${k.what})`}`), '; ')}`);
    if (looked < all.length) out.push(`(time for ${looked} of ${all.length} such lines and conditions)`);

    // Texts a person reads, that no expect asks for.
    const asked = new Set([...g.files].filter(([f]) => /\.(kiln|input)$/.test(f)).flatMap(([, t]) => [...t.matchAll(/^\s*expect at \d+ ([\w-]+)\.label\.text /gm)].map((m) => m[1])));
    const texts = [...g.files].filter(([f]) => f.endsWith('.kiln')).flatMap(([f, t]) => [...t.matchAll(/^(?:entity|prefab) (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap(([, name, body]) => { const l = /^ {2}label (\S+)/m.exec(body)?.[1]; return l && /\p{L}{2}/u.test(l.replace(/\{[^}]*\}/g, '')) && !asked.has(name) ? [{ f, l: `"${cut(l.replace(/_/g, ' ').trim(), 60)}"`, name, full: l }] : []; }));
    // How one is asked for, by the first that says the same all the time: as the scene has it, `_` for a space.
    const plain = texts.find((x) => !/[{%"']/.test(x.full) && x.full.length < 40), ask = plain && `; one is asked for as \`expect at 1 ${plain.name}.label.text == ${plain.full}\` in ${plain.f}`;
    if (texts.length) out.push(`read on the screen, asked for by no expect: ${some(texts.map((x, n) => (texts[n - 1]?.f === x.f ? x.l : `${x.f}: ${x.l}`)), ', ', 500)}${ask ?? ''}`);
    return out;
  } finally {
    await hands.close();
    rmSync(tmp, { recursive: true, force: true });
  }
}
