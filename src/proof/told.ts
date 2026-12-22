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
import type { Job, Played } from './hand.ts';
import { Hands } from './hands.ts';
import { copiesOf } from './lines.ts';
import type { Copy } from './lines.ts';
import { bent } from './memory.ts';
import { firstInput, open, scenesOf, usesOf } from './plays.ts';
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
  const until = now() + ms, dir = resolve(where), g = open(dir), tmp = mkdtempSync(join(tmpdir(), 'kiln-told-')), hands = new Hands(dir, tmp, Math.max(1, Math.min(4, availableParallelism())), Math.max(1, ms / 5000)), out: string[] = [];
  const textOf = (from: string): string[] => g.files.get(from)!.split('\n').map((l) => l.trim());
  try {
    for (const b of [bent(g)]) if (b.length) out.push(`failed once, and then changed or taken out: ${some(b.reverse().map((x) => `${x.from} \`${cut(x.was)}\`${x.note ? ` (${cut(x.note, 50)})` : ''}`), '; ')}`);

    // What there was no time for, or did not answer: it is said, for a silence would read as nothing found.
    let dropped = 0, total = g.cases.length;
    const right = new Map<number, Played>(), ran = new Map<number, Record<string, Set<number>>>(), long = [...g.cases].sort((a, b) => (g.files.get(b.input ?? '')?.length ?? 0) - (g.files.get(a.input ?? '')?.length ?? 0));
    await Promise.all(long.map(async (c) => {
      const r = await hands.do({ what: 'right', cases: [c.id], until: Infinity }, 5000);
      if (!r) dropped++;
      if (!r || r.played[0].failed.length) return;
      right.set(c.id, r.played[0]); ran.set(c.id, Object.fromEntries(Object.entries(r.lines![c.id]).map(([f, l]) => [f, new Set(l)])));
    }));
    // A play through several scenes is played as the others are when a line is tried (`every`). Where a scene is looked at by itself, by the plays of it alone if it has any.
    const every = g.cases.filter((c) => right.has(c.id)), cases = every.filter((c) => !c.parts || !every.some((o) => o.scene === c.scene && !o.parts));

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
    for (const c of cases) if (c.input) for (const k of tapped(firstInput(g, c)!)) if (!taken.has(`${c.scene} ${k}`)) { taken.add(`${c.scene} ${k}`); (holds.get(c.id) ?? holds.set(c.id, []).get(c.id)!).push(k); }
    // A scene whose scripts read where the mouse is, and none of whose plays presses it.
    const undrawn = [...g.files].filter(([f, t]) => f.endsWith('.kiln') && pointed(usesOf(t).map((u) => g.files.get(u) ?? '').join('\n')) && !g.cases.some((c) => c.scene === f && /^\s*\d+\s+mouse\s+(down|tap)/m.test(g.files.get(c.input ?? '') ?? ''))).flatMap(([f]) => cases.find((c) => c.scene === f)?.id ?? []);
    // A scene that others open, and that opens nothing but itself.
    for (const [f, t] of g.files) {
      const to = [...t.matchAll(/\bload:([^+\s]+)/g)].map((m) => m[1]);
      if (f.endsWith('.kiln') && to.length && to.every((x) => x === f) && !/^use |^ {2}(ctrl|drive|car)\b/m.test(t) && [...g.files].some(([o, x]) => o !== f && x.includes(`load:${f}`))) left.push({ key: `${f} itself`, was: '', at: '', scene: f, text: `${f} opens nothing but itself: there is no way back from it` });
    }
    // Two loads one after another, each pair of them once: the second shows what the first scene handed on. Not where a play over scenes asks something of the scene that is opened.
    const plays = cases.filter((c) => !c.parts), asks = new Set(every.flatMap((c) => (c.parts ?? []).flatMap((p, i, all) => (i && /^\s*expect\s/m.test(p.text) ? [`${all[i - 1].scene} ${p.scene}`] : [])))), loads = [...new Map(plays.flatMap((c) => { const to = right.get(c.id)!.opened; return to !== undefined && g.files.has(to) ? [[`${c.scene} ${to}`, { c, to }] as const] : []; })).values()];
    // The ways out that no play takes: a button is tapped, to see where it leads; of any other the line is told.
    const went = new Set([...loads.map((a) => `${a.c.scene} ${a.to}`), ...every.flatMap((c) => (c.parts ?? []).flatMap((p, i, all) => (i ? [`${all[i - 1].scene} ${p.scene}`] : [])))]), outs: { by: number[]; to: string; press: { scene: string; name: string } }[] = [], shut: string[] = [];
    for (const scene of [...g.files.keys()].filter((f) => f.endsWith('.kiln'))) {
      let block = '';
      g.files.get(scene)!.split('\n').forEach((l, i) => {
        block = /^entity (\S+)/.exec(l)?.[1] ?? (/^\S/.test(l) ? '' : block);
        const to = /^ {2}\w.*\bload:([^+\s]+)/.exec(l)?.[1];
        if (to === undefined || !g.files.has(to) || went.has(`${scene} ${to}`)) return;
        const pre = loads.find((a) => a.to === scene);
        if (block && /^ {2}button\b/.test(l) && (pre || scene === first)) outs.push({ by: pre ? [pre.c.id] : [], to, press: { scene, name: block } }); else shut.push(`${scene}:${i + 1} \`${cut(l.trim(), 50)}\``);
      });
    }
    // Each way starts where the game does: a scene opened by itself has none of what it is handed.
    const wayTo = (scene: string): number[] | undefined => { const ids: number[] = []; let at = scene; for (let n = 0; at !== first; n++) { const a = loads.find((x) => x.to === at && (depth.get(x.c.scene) ?? Infinity) < (depth.get(at) ?? -1)); if (!a || n > 8) return undefined; ids.unshift(a.c.id); at = a.c.scene; } return ids; };
    const beyond: Left[][] = [], walks: { scene: string; by: number[]; to: string; press?: { scene: string; name: string } }[] = [
      ...loads.flatMap((a) => { const on = loads.filter((b) => b.c.scene === a.to); return on.length ? on.map((b) => ({ scene: a.c.scene, by: [a.c.id, b.c.id], to: b.to })) : [{ scene: a.c.scene, by: [a.c.id], to: a.to }]; }).slice(0, 12),
      ...outs.slice(0, 8).map((o) => ({ scene: o.by.length ? g.cases[o.by[0]].scene : o.press.scene, ...o })),
    ];
    const pairs = walks.map((x, i) => async () => {
      const way = wayTo(x.scene), ids = [...(way ?? []), ...x.by], more = x.by.length ? plays.filter((o) => o.id !== x.by[0] && o.scene === x.scene).slice(0, 4).map((o) => o.id) : [], all = [...ids, ...more];
      const r = await hands.do({ what: 'again', cases: all, lasts: all.map((id) => right.get(id)!.ticks), past: ids.length, from: way?.length ?? 0, loose: !way, press: x.press, to: x.to, until }, 5000);
      beyond[i] = r?.left ?? [];
      return !!r;
    });
    const again = (o: { cases: number[] } & Omit<Job, 'id' | 'what' | 'until' | 'cases'>) => () => hands.do({ what: 'again', until, strict: true, lasts: o.cases.map((id) => right.get(id)?.ticks ?? 0), ...o }, 5000);
    // The keys each scene's texts name, with the plays of the other scenes after its own; a pause, where a scene speaks of one; and each scene for itself.
    const scenes = [...new Set(cases.map((c) => c.scene))], of = (f: string, n: number): number[] => cases.filter((c) => c.scene === f).slice(0, n).map((c) => c.id), digits = [...g.files].some(([f, x]) => /\.(kiln|ts)$/.test(f) && /\bkey=[1-9]\b|['"`][1-9]['"`]/.test(x));
    // A scene that nothing opens is a scrap somebody left behind: no one gets to its screen.
    const opened = (f: string): boolean => f === first || [...g.files].some(([o, x]) => o !== f && /\.(kiln|ts)$/.test(o) && x.includes(f));
    const rules = [
      ...scenes.filter(opened).map((f) => again({ cases: of(f, 4), plain: true })),
      ...scenes.filter((f) => /^ {2}label\b/m.test(g.files.get(f)!)).map((f) => { const own = of(f, 6); return again({ cases: [...own, ...cases.filter((c) => c.scene !== f).map((c) => c.id)], says: own.length, digits }); }),
      ...scenes.filter((f) => [f, ...usesOf(g.files.get(f)!)].some((x) => /paus/i.test(g.files.get(x) ?? ''))).map((f) => again({ cases: of(f, 3), pause: true })),
      // Round once and into the same scene again: the shortest way back by the plays there are, or by a button that none of them taps.
      ...[...new Map(loads.map((a) => [a.c.scene, a] as const)).values()].slice(0, 6).flatMap((a) => {
        const way = wayTo(a.c.scene), back = new Map<string, number[]>([[a.to, []]]);
        for (const [f, ids] of back) if (f !== a.c.scene && ids.length < 6) {
          for (const b of loads) if (b.c.scene === f && !back.has(b.to)) back.set(b.to, [...ids, b.c.id]);
          outs.forEach((b, i) => { if (b.press.scene === f && !back.has(b.to)) back.set(b.to, [...ids, -1 - i]); });
        }
        const round = back.get(a.c.scene);
        return way && round ? [again({ cases: [...way, a.c.id, ...round, a.c.id], second: way.length, taps: outs.map((x) => x.press) })] : [];
      }),
    ];
    // First what is told most often of a game that is wrong: a panel that shows nothing of the play before it.
    const jobs = [...into.map((x) => () => hands.do({ what: 'again', cases: x.by, to: x.f, until }, 5000)), ...pairs, ...[...holds].map(([id, hold]) => () => hands.do({ what: 'again', cases: [id], hold, until }, 5000)), ...undrawn.map((id) => () => hands.do({ what: 'again', cases: [id], drag: true, until }, 5000)), ...walled.map((id) => () => hands.do({ what: 'again', cases: [id], gaps: true, until }, 5000)), ...further.map(({ c, to }) => () => hands.do({ what: 'again', cases: [c.id, ...cases.filter((o) => o !== c && o.scene === c.scene).slice(0, 5).map((o) => o.id)], to, on: true, until }, 5000)), ...ways.map((w) => () => hands.do({ what: 'again', cases: w, until }, 5000)), ...cases.filter((c) => c.input).map((c) => () => {
      const p = right.get(c.id)!, own = p.events.find(([, n]) => WON.test(n) || LOST.test(n)), others = own && [...new Set([...g.files.values()].flatMap((t) => [...t.matchAll(/\b(\w+)\b/g)].map((m) => m[1])))].filter((n) => (WON.test(own[1]) ? LOST : WON).test(n));
      return hands.do({ what: 'again', cases: [c.id], until, ...(own && others!.length && !p.opened && !c.parts ? { ends: { over: own[0], others: others! } } : {}) }, 5000);
    })];
    // An event asked for by its name alone, that another thing gives with nothing pressed.
    const names = (c: (typeof cases)[number]): RegExpExecArray[] => textOf(c.from).map((l) => /^expect (?:event (\S+) by|count (\S+) (?:>=?|==) [1-9]\d* at) (\d+)$/.exec(l)).filter((m): m is RegExpExecArray => !!m && (m[1] ?? m[2]) !== 'load'), whose: string[] = [];
    const idle = cases.filter((c) => c.input && !c.parts && names(c).length).map((c) => async () => {
      const r = await hands.do({ what: 'still', cases: [c.id], until: Infinity }, 5000), p = r?.played[0];
      if (!p) return false;
      for (const m of names(c)) {
        const e = m[1] ?? m[2], of = (q: Played): Set<string> => new Set(q.events.filter(([t, n]) => n === e && t <= +m[3]).map((x) => x[2])), here = of(right.get(c.id)!), there = of(p), line = textOf(c.from).indexOf(m[0]) + 1;
        const cars = e === 'lap' ? [...g.files.get(c.scene)!.matchAll(/^entity (\S+)\n(?: {2}.*\n)*? {2}car\b/gm)].map((x) => x[1]) : [], own = [...new Set([...here, ...cars])].filter((o) => !there.has(o));
        if (there.size && own.length && !p.failed.some((f) => f.line === line)) whose.push(`${c.from}:${line} \`${m[0]}\` holds with nothing pressed, by ${[...there].join(', ')}: ask for ${own[0]}'s own, as \`${m[0].replace(` ${e} `, ` ${e} of ${own[0]} `)}\``);
      }
      return true;
    });
    const playedAll = async (js: (() => Promise<boolean | Awaited<ReturnType<Hands['do']>>>)[]): Promise<void> => { total += js.length; await Promise.all(js.map(async (j) => { const r = now() < until ? await j() : false; if (typeof r === 'object' && !r.late) take(r.left); else if (r !== true) dropped++; })); };
    await playedAll([...jobs, ...idle]);
    // Lines that could go, or be turned round, and nothing would fail.
    const uses = (k: Copy, c: (typeof cases)[number]): boolean => {
      if (k.file.endsWith('.ts')) return !!ran.get(c.id)![k.file]?.has(k.line);
      const e = /^ {2}(?:trigger \S+|when) ([\w-]+)/.exec(k.was)?.[1];
      return scenesOf(c).includes(k.file) && (!e || right.get(c.id)!.events.some((x) => x[1] === e));
    };
    const all = copiesOf(g.files), sigs = Object.fromEntries([...right].map(([i, p]) => [i, p.sig!])), free: Copy[] = [], short = [...every].sort((a, b) => right.get(a.id)!.ticks - right.get(b.id)!.ticks);
    const next = all.slice();
    let looked = 0;
    const copies = (to: number): Promise<unknown> => Promise.all(Array.from({ length: 4 }, async () => {
      while (next.length && now() < to) {
        const k = next.shift()!, mine = short.filter((c) => uses(k, c)).map((c) => c.id);
        if (!mine.length) { looked++; continue; }
        const r = await hands.do({ what: 'copy', cases: mine, put: k, sigs, until: to });
        if (r?.late) { next.push(k); continue; }
        looked++;
        if (r?.changed && !r.noticed) free.push(k);
      }
    }));
    // A quarter of what is left is kept for the rules, which come last: what was told before them is told all the same.
    await copies(until - (until - now()) / 4);
    await playedAll(rules);
    await copies(until);
    if (whose.length) out.push(`does not say whose: ${some(whose, '; ')}`);
    // Said once: that it shows 0 after every play is why it was looked at.
    for (const x of [...left]) if (x.lost && left.some((y) => y.text?.startsWith(`${x.scene} shows `) && y.text.includes(x.lost!))) left.splice(left.indexOf(x), 1);
    // Each load once, with a number handed on if there is one. What reads alike is said once, with the ways to it: first where a number was handed on, then what goes back in the game.
    const seen = new Map<string, { ways: string[]; rank: number }>(), found = new Map<string, Left>();
    const worth = (x: Left): number => (x.past!.ended ? 2 : 0) + (x.past!.loose ? 0 : 1);
    for (const x of beyond.flat()) { const load = x.key.split(' ').slice(1, 3).join(' '); if (!asks.has(load) && (!found.has(load) || worth(x) > worth(found.get(load)!))) found.set(load, x); }
    for (const [load, x] of found) {
      const [from, to] = load.split(' '), rank = x.past!.ended ? 0 : (depth.get(to) ?? 0) <= (depth.get(from) ?? 0) ? 1 : 2, s = seen.get(x.past!.to) ?? seen.set(x.past!.to, { ways: [], rank }).get(x.past!.to)!;
      s.ways.push(x.past!.way); s.rank = Math.min(s.rank, rank);
    }
    const wrong = left.filter((x) => x.plain);
    if (wrong.length) out.push(`wrong whatever was asked for: ${some(wrong.map((x) => x.text!), '; ')}`);
    for (const x of wrong) left.splice(left.indexOf(x), 1);
    if (left.length) out.push(`played again or on: ${some(left.map((x) => x.text ?? `${x.key} was ${x.was} at the first start and is another one after ${x.at}`), '; ')}`);
    const there = [...seen].sort((a, b) => a[1].rank - b[1].rank).map(([to, s]) => `${s.ways.slice(0, 2).join(' or ')} > ${to}`);
    if (there.length) out.push(`past a load, where no expect looks (this is what is there, not that it is right; a NAME.CASE.input asks there after a line scene OTHER.kiln): ${some(there, '; ', 400)}`);

    if (shut.length) out.push(`a way out that no play takes: ${some(shut, '; ', 200)}`);

    const lines = [...new Map(free.sort((a, b) => a.id - b.id).map((k) => [`${k.file}:${k.line}`, k])).values()];
    if (lines.length) out.push(`without it the game plays otherwise, and no expect fails: ${some(lines.map((k) => `${k.file}:${k.line} \`${cut(k.was.trim(), 60)}\`${k.now === '' ? '' : ` (${k.what})`}`), '; ')}`);
    if (looked < all.length) out.push(`(time for ${looked} of ${all.length} such lines and conditions)`);
    if (dropped) out.push(`not all was looked at: ${dropped} of ${total} plays of the game found no time, so what is not said here may not have been looked for (done --budget 60 takes the time)`);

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
