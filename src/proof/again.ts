// Played again, is it as it was the first time? This is asked of every game by playing it, and nothing is read of its words:
//   across  a scene that is opened again (title > space > lost > space), against the first time it was opened on that way
//   lost    a number that plays of a scene change and the next scene shows as well: whatever it was, does it start anew there?
//   after   an end, and then the other end, with nothing more pressed
//   drag    the mouse held and drawn over the same way at one go and step by step: a hand is as often quick as slow
//   shown   a scene shows a value it keeps from the scene before, and in every play that comes to it that is what it is at the start
//   held    a key the play only taps, held down: an event that then comes again and again
//   gaps    a map walled all round but for a gap where nothing stands, and the player's thing can walk to it
//   within  a key after which most of what a play had changed is back as at the start: what is not back with it
// What is another one is told, and is not called a fault: a best score stays on purpose. (First made and measured in
// lab/verify-proof, PR #356.)
import { run } from '../run.ts';
import type { Mods } from '../run.ts';
import type { World } from '../world.ts';
import { labelText, tileRows } from '../sim.ts';
import { fmtFx } from '../fx.ts';
import { registry } from '../world.ts';

/** What is not said of a game by its numbers: how it is made, and what the engine keeps for itself. */
const NOT = new Set(['box', 'vel', 'solid', 'tag', 'trigger', 'when', 'button', 'push', 'ctrl', 'pin', 'camera', 'eye', 'sound', 'parent', 'body', 'keep', 'font', 'wrap', 'theme', 'menu', 'focus', 'friction', 'bounce', 'rot', 'quat', 'rigid', 'pace', 'nav', 'light', 'tiles', 'like', 'round', 'poly', 'anim', 'timer']);
const MANY = 400;

export function fields(w: World): Record<string, string> {
  const out: Record<string, string> = {}, many = w.names.length > MANY;
  for (const [comp, table] of w.comps) {
    if (NOT.has(comp) || !table.size || (many && table.size > MANY)) continue;
    const def = registry.get(comp);
    if (!def) continue;
    const fs = def.fields.filter((f) => !f.hide && (comp !== 'label' || f.name === 'text') && (comp !== 'tally' || f.name === 'n') && (comp !== 'sprite' || f.name === 'color' || f.name === 'image'));
    for (const id of w.query(comp)) {
      const name = w.names[id], c = w.get(id, comp)!;
      if (name == null || /[.\s]/.test(name)) continue;
      for (const f of fs) { const v = c[f.name], s = typeof v === 'number' ? (f.type === 'fx' ? fmtFx(v) : String(v)) : String(v ?? ''); if (s && s.length < 60 && !/\s/.test(s) && (f.type === 'str' || (f.type === 'fx' ? /^-?\d+(\.\d+)?$/ : /^\d+$/).test(s))) out[`${name}.${comp}.${f.name}`] = s; }
    }
  }
  return out;
}

/** `key`: `NAME.comp.field`. `was`: at the first start. `at`: where it was seen: the scenes that were played, or the key and its tick. */
export interface Left { key: string; was: string; at: string; scene: string; /** said in its own words */ text?: string; /** the number that is not handed on */ lost?: string }
export interface Leg { scene: string; text: string; input?: string; mods: Mods; file: string; /** how long the play is, by its expects */ lasts?: number; /** for `drag`: what is drawn on the screen, x, y, w, h in units */ spots?: number[][] }
/** Where a thing stands, how it is drawn and what a text says follow from the rest, and a clock runs on. */
const FOLLOWS = /\.(pos|sprite|label|meter|timer|shape|text)\./;

/** What a person meets of a play: what came, what was read, and where things were, now and then. */
const met = (w: World, out: string[]): void => { if (w.tick % 20 === 0) out.push(w.query('label').map((id) => labelText(w, id)).join('|'), w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x} ${p.y}`; }).join('|')); };
/** Sets one field of a world to what it was in another; the values are the engine's own. */
const put = (w: World, key: string, v: unknown): void => { const [name, comp, field] = key.split('.'), c = w.ids.has(name) ? w.get(w.ids.get(name)!, comp) : undefined; if (c) c[field] = (v ?? '') as never; };
const raw = (w: World, key: string): unknown => { const [name, comp, field] = key.split('.'); return w.ids.has(name) ? w.get(w.ids.get(name)!, comp)?.[field] : undefined; };

/** The fields that a play of these changes. */
function changes(plays: Leg[], on: () => void): Set<string> {
  const lives = new Set<string>();
  for (const l of plays) {
    let a: Record<string, string> | undefined;
    run(l.text, { input: l.input, inputFile: l.scene.replace(/\.kiln$/, '.input'), file: l.file, mods: l.mods, ticks: Math.max(l.lasts ?? 0, ...[...(l.input ?? '').matchAll(/^\s*(\d+)\s/gm)].map((m) => +m[1] + 300)), each: (w) => { on(); a ??= fields(w); if (w.tick % 10 === 0) { const z = fields(w); for (const k of Object.keys(z)) if (a[k] !== undefined && z[k] !== a[k]) lives.add(k); } } });
  }
  return lives;
}

/** `legs`: the plays one after another from the first scene of the game on, the last of them a scene that is among them already. */
export function across(legs: Leg[], on: () => void, others: Leg[] = []): Left[] {
  let kept: string | undefined, end: ReturnType<typeof run> | undefined, before: string | undefined;
  const t = legs.at(-1)!, ofT = new Set([...t.text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap((m) => (/^ {2}keep (\S+)/m.exec(m[2])?.[1] ?? '').split(',').filter(Boolean).map((c) => `${m[1]}.${c}`)));
  // A number the play left as it was is made another one as the scene ends, if another play of the scene changes it: most plays go on unhurt.
  const lives = others.length ? changes(others, on) : new Set<string>(), made: string[] = [];
  let begun: Record<string, string> | undefined;
  for (const l of legs.slice(0, -1)) {
    on();
    if (l.scene === t.scene) before = kept;
    end = run(l.text, { input: l.input, inputFile: l.input === undefined ? undefined : l.scene.replace(/\.kiln$/, '.input'), file: l.file, mods: l.mods, kept, each: (w) => {
      on();
      if (l.scene !== t.scene || made.length) return;
      begun ??= fields(w);
      if (!w.events.some((x) => x.name === 'load')) return;
      const f = fields(w);
      for (const k of Object.keys(f)) if (lives.has(k) && ofT.has(k.split('.').slice(0, 2).join('.')) && !FOLLOWS.test(k) && /^-?\d+$/.test(f[k]) && f[k] === begun[k]) { made.push(k); put(w, k, (raw(w, k) as number) + (+f[k] > 1 ? -1 : 1)); }
    }, ticks: 100_000 });
    if (end.load === undefined) return [];
    kept = end.kept;
  }
  const start = (k?: string): Record<string, string>[] => { const by: Record<string, string>[] = []; run(t.text, { file: t.file, mods: t.mods, kept: k, ticks: 3, each: (w) => { by.push(fields(w)); } }); return by; };
  // The same way once more, with one thing of it as it was the first time: does anybody meet the difference?
  const goes = (key?: string, v?: unknown): string => { const out: string[] = []; on(); const e = run(t.text, { input: t.input, inputFile: t.scene.replace(/\.kiln$/, '.input'), file: t.file, mods: t.mods, kept, ticks: 100_000, each: (w) => { on(); if (key !== undefined && w.tick === 2) put(w, key, v); met(w, out); } }); return `${out.join('\n')}\n${e.world.events.map((x) => `${x.tick} ${x.name}`).join(' ')}`; };
  const values = new Map<string, unknown>();
  const first = start(before), again = start(kept), last = again.at(-1) ?? {}, at = legs.map((l) => l.scene).join(' > ');
  const keeps = new Set([...t.text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap((m) => (/^ {2}keep (\S+)/m.exec(m[2])?.[1] ?? '').split(',').filter(Boolean).map((c) => `${m[1]}.${c}`)));
  const other = Object.entries(last).filter(([k, v]) => keeps.has(k.split('.').slice(0, 2).join('.')) && !FOLLOWS.test(k) && !first.some((f) => f[k] === v)).map(([key]) => key);
  if (!other.length) return [];
  run(t.text, { file: t.file, mods: t.mods, kept: before, ticks: 3, each: (w) => { if (w.tick === 2) for (const k of other) values.set(k, raw(w, k)); } });
  const as = goes();
  return other.filter((k) => goes(k, values.get(k)) !== as).map((key) => ({ key, was: first.at(-1)![key] ?? 'nothing', at, scene: t.scene }));
}

/** The values a scene shows that it takes from the scene before (`keep`): `{NAME.comp.field}` in a label, `%` beside a tally. */
const shows = (text: string): string[] => {
  const kept = new Set<string>(), keys: string[] = [], blocks = [...text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)];
  for (const [, name, body] of blocks) for (const c of (/^ {2}keep (\S+)/m.exec(body)?.[1] ?? '').split(',').filter(Boolean)) kept.add(`${name}.${c}`);
  for (const [, name, body] of blocks) { const l = /^ {2}label (\S+)/m.exec(body)?.[1] ?? ''; for (const m of l.matchAll(/\{([\w-]+\.\w+\.\w+)/g)) keys.push(m[1]); if (l.includes('%') && /^ {2}tally\b/m.test(body)) keys.push(`${name}.tally.n`); }
  return [...new Set(keys)].filter((k) => kept.has(k.split('.').slice(0, 2).join('.')));
};
/** `from`: every play that opens the scene `to`. */
export function shown(from: Leg[], to: Leg, on: () => void): Left[] {
  const keys = shows(to.text);
  if (!keys.length || !from.length) return [];
  const at = (kept?: string): Record<string, string> => { let f: Record<string, string> = {}; on(); run(to.text, { file: to.file, mods: to.mods, kept, ticks: 2, each: (w) => { f = Object.fromEntries(keys.map((k) => [k, String(raw(w, k))])); } }); return f; };
  // Only from a play that did something to what is kept: a title hands on what it was given.
  const first = at(), came: Record<string, string>[] = [], of = (w: World): string => [...new Set(keys.map((k) => k.split('.').slice(0, 2).join('.')))].map((k) => { const [n, c] = k.split('.'); return JSON.stringify(w.ids.has(n) ? w.get(w.ids.get(n)!, c) ?? '' : ''); }).join();
  for (const l of from) {
    on();
    let was: string | undefined;
    const e = run(l.text, { input: l.input, inputFile: l.scene.replace(/\.kiln$/, '.input'), file: l.file, mods: l.mods, each: (w) => { on(); was ??= of(w); }, ticks: 100_000 });
    if (e.load === to.scene && of(e.world) !== was) came.push(at(e.kept));
  }
  const same = came.length ? keys.filter((k) => /^(0|)$/.test(first[k] ?? '') && came.every((c) => c[k] === first[k])) : [];
  return same.length ? [{ key: `${to.scene} ${same.join(' ')}`, was: '', at: '', scene: to.scene, text: `${to.scene} shows ${same.join(', ')}: ${same.every((k) => first[k] === '0') ? '0' : 'nothing'} after ${came.length === 1 ? 'the one play that leads' : `each of the ${came.length} plays that lead`} there, as if nothing had been played` }] : [];
}

/** From `from` on into a scene further on: a number of a thing that is in both, that a play of `from` (one of `others`, too) changes, and that is not handed on. */
export function lost(from: Leg, others: Leg[], to: Leg, on: () => void): Left[] {
  const own = [...to.text.matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)].flatMap(([, name, body]) => [...body.matchAll(/^ {2}(\w+)/gm)].map((m) => `${name}.${m[1]}`)), labels = [...to.text.matchAll(/^ {2}label (\S+)/gm)].map((m) => m[1]).join(' ');
  // Only what a person reads in the next scene: `{NAME.comp.field}`, or `%` beside the tally.
  const read = (key: string): boolean => labels.includes(`{${key}`) || (/\.tally\.n$/.test(key) && new RegExp(`^entity ${key.split('.')[0]}\\n(?: {2}.*\\n)*? {2}label \\S*%`, 'm').test(to.text));
  // A number the play did not change is made another one as the scene ends: most plays go on unhurt.
  let start: Record<string, string> | undefined, end: Record<string, string> = {}, made: string[] = [];
  const whole = (v: string | undefined): boolean => /^-?\d+$/.test(v ?? ''), mine = (k: string): boolean => own.includes(k.split('.').slice(0, 2).join('.')) && !FOLLOWS.test(k);
  const e = run(from.text, { input: from.input, inputFile: from.scene.replace(/\.kiln$/, '.input'), file: from.file, mods: from.mods, ticks: 100_000, each: (w) => {
    on(); start ??= fields(w);
    if (made.length || !w.events.some((x) => x.name === 'load')) return;
    end = fields(w);
    made = Object.keys(end).filter((k) => mine(k) && whole(end[k]) && end[k] === start![k]);
    for (const k of made) put(w, k, (raw(w, k) as number) + (+end[k] > 1 ? -1 : 1));
    end = fields(w);
  } });
  if (e.load !== to.scene || !start) return [];
  // What no play of the scene changes is not of the game there: a title that shows the last score.
  const lives = new Set(Object.keys(end).filter((k) => !made.includes(k) && end[k] !== start![k]));
  if (made.length) for (const k of changes(others, on)) if (made.includes(k)) lives.add(k);
  if (!lives.size) return [];
  let next: Record<string, string> = {};
  run(to.text, { file: to.file, mods: to.mods, kept: e.kept, ticks: 1, each: (w) => { on(); next = fields(w); } });
  const keys = Object.keys(end).filter((k) => lives.has(k) && mine(k) && whole(end[k]) && end[k] !== start![k] && next[k] !== undefined && next[k] !== end[k] && next[k] === start![k]);
  // A person reads it in a text, or sees it drawn (hearts): with it as it was the next scene looks another one.
  const looks = (k?: string): string => { const out: string[] = []; run(to.text, { file: to.file, mods: to.mods, kept: e.kept, ticks: 20, each: (w) => { on(); if (k && w.tick === 1) put(w, k, +end[k]); if (w.tick > 1) out.push(w.query('sprite').map((id) => { const s = w.get(id, 'sprite')!; return `${s.color}${s.image}${s.alpha}`; }).join('|')); } }); return out.join('\n'); };
  const plain = keys.some((k) => !read(k)) ? looks() : '';
  return keys.filter((k) => read(k) || looks(k) !== plain).map((k) => ({ key: `${to.scene} ${k} lost`, was: '', at: '', scene: to.scene, lost: k, text: `${k} is ${next[k]} in ${to.scene} whatever it was when ${from.scene} opened it` }));
}

/** From the tick at which a play was won (or lost) on, for ten seconds with nothing more pressed. `others`: the events that mean the opposite. */
export function after(l: Leg, end: number, others: string[], on: () => void): Left[] {
  const input = l.input?.split('\n').filter((x) => { const m = /^\s*(\d+)\s/.exec(x); return !m || +m[1] <= end; }).join('\n');
  let came: { tick: number; name: string } | undefined, own = false;
  run(l.text, { input, inputFile: l.scene.replace(/\.kiln$/, '.input'), file: l.file, mods: l.mods, ticks: end + 600, each: (w) => { on(); if (w.tick === end) own = w.events.some((e) => others.includes(e.name)); if (w.tick > end && !came) came = w.events.find((e) => e.tick > end && others.includes(e.name)); } });
  return came && !own ? [{ key: `${came.name} after the end`, was: '', at: '', scene: l.scene, text: `the play ends at tick ${end}, and with nothing more pressed '${came.name}' comes at ${came.tick}, which is the other end` }] : [];
}

/** What is drawn, and where: what is hidden is left out. */
const drawn = (w: World): string => w.query('sprite').flatMap((id) => { const s = w.get(id, 'sprite')!, p = w.get(id, 'pos'); return s.alpha === 0 || s.color === 'transparent' ? [] : [`${s.color} ${s.image} ${p?.x} ${p?.y}`]; }).join('|') + w.query('label').map((id) => labelText(w, id)).join('|') + w.query('tiles').map((id) => tileRows(w.get(id, 'tiles')!).join('/')).join('|');

/** From where the mouse is first pressed, drawn six units on and held: in one step, and in ten, over the same time. How often an event came is not held against it: a sound for each cell or one for all. */
export function drag(l: Leg, on: () => void): Left[] {
  // In a game that reads the mouse and has no play with it: on something drawn, from which there is something six units on both ways.
  if (l.spots) {
    const on1 = (x: number, y: number): boolean => l.spots!.some(([a, b, w, h]) => x >= a && x < a + w && y >= b && y < b + h);
    const from = l.spots.map(([a, b, w, h]) => ({ x: a + Math.min(w, 1) / 2, y: b + Math.min(h, 1) / 2 })).find(({ x, y }) => on1(x + 6, y) && on1(x, y + 6));
    return from ? drag({ ...l, spots: undefined, input: `8 pointer ${+from.x.toFixed(3)} ${+from.y.toFixed(3)}\n10 mouse down` }, on) : [];
  }
  const lines = (l.input ?? '').split('\n'), down = lines.findIndex((x) => /^\s*\d+\s+mouse\s+(down|tap)/.test(x));
  if (down < 0) return [];
  const t = +/\d+/.exec(lines[down])![0], at = lines.flatMap((x) => { const m = /^\s*(\d+)\s+pointer\s+(\S+)\s+(\S+)/.exec(x); return m && +m[1] <= t ? [{ x: +m[2], y: +m[3] }] : []; }).at(-1);
  if (!at) return [];
  const before = lines.filter((x) => { const m = /^\s*(\d+)\s/.exec(x); return !m || +m[1] < t || (+m[1] === t && /pointer/.test(x)); }), n = (v: number): string => String(+v.toFixed(3));
  const go = (dx: number, dy: number, steps: number): string => {
    const out: string[] = [], moves = Array.from({ length: steps }, (_, i) => `${t + 14 - steps + i + 1} pointer ${n(at.x + (dx * (i + 1)) / steps)} ${n(at.y + (dy * (i + 1)) / steps)}`);
    try { const e = run(l.text, { input: [...before, `${t} mouse down`, ...moves, `${t + 16} mouse up`].join('\n'), file: l.file, mods: l.mods, ticks: t + 40, each: (w) => { on(); if (w.tick > t + 17) out.push(drawn(w)); } }); return `${out.join('\n')} ${[...new Set(e.world.events.map((x) => x.name))].sort().join(' ')}`; } catch { return ''; }
  };
  for (const [dx, dy] of [[6, 0], [0, 6]]) { const quick = go(dx, dy, 1), slow = go(dx, dy, 10); if (quick && slow && quick !== slow) return [{ key: 'a quick drag', was: '', at: '', scene: l.scene, text: `the mouse held and drawn from ${n(at.x)} ${n(at.y)} to ${n(at.x + dx)} ${n(at.y + dy)} does one thing in one step and another in ten` }]; }
  return [];
}

/** The keys a play presses three times or more and never holds for longer than a tap. */
export function tapped(input: string): string[] {
  const by = new Map<string, { n: number; from: number; long: boolean }>();
  for (const [, t, key, how] of input.matchAll(/^\s*(\d+)\s+(\S+)\s+(down|up)\s*$/gm)) {
    const k = by.get(key) ?? by.set(key, { n: 0, from: -1, long: false }).get(key)!;
    if (how === 'down') k.from = +t;
    else if (k.from >= 0) { k.n++; if (+t - k.from > 8) k.long = true; k.from = -1; }
  }
  return [...by].filter(([, k]) => k.n >= 3 && !k.long).map(([key]) => key);
}
/** The first press of `key`, held for 80 ticks, against the same press let go: what comes three times more often. */
export function held(l: Leg, key: string, on: () => void): Left[] {
  const lines = (l.input ?? '').split('\n'), at = (how: string, from: number): number => { for (const x of lines) { const m = /^\s*(\d+)\s+(\S+)\s+(down|up)\s*$/.exec(x); if (m && m[2] === key && m[3] === how && +m[1] >= from) return +m[1]; } return -1; };
  const down = at('down', 0), up = at('up', down), before = lines.filter((x) => { const m = /^\s*(\d+)\s/.exec(x); return m && +m[1] <= down; });
  const come = (to: number): Map<string, number> => { const n = new Map<string, number>(); for (const e of run(l.text, { input: [...before, `${to} ${key} up`].join('\n'), file: l.file, mods: l.mods, ticks: down + 90, each: on }).world.events) if (e.tick >= down) n.set(e.name, (n.get(e.name) ?? 0) + 1); return n; };
  const tap = come(up), hold = come(down + 80), more = [...hold].filter(([e, n]) => n >= (tap.get(e) ?? 0) + 3);
  return more.length ? [{ key: `${l.scene} ${key} held`, was: '', at: '', scene: l.scene, text: `${l.scene}: '${key}' is only tapped in the plays, and held down for 80 ticks it gives ${more.map(([e, n]) => `'${e}' ${n} times (tapped once: ${tap.get(e) ?? 0})`).join(', ')}` }] : [];
}

/** Of a map whose edge is all but closed: the open cells of the edge that what the player moves can walk to, and where nothing (a door, an exit) stands. */
export function gaps(l: Leg, on: () => void): Left[] {
  let w: World | undefined;
  run(l.text, { file: l.file, mods: l.mods, ticks: 1, each: (x) => { on(); w = x; } });
  for (const id of w!.query('tiles', 'pos')) {
    const m = w!.get(id, 'tiles')!, p = w!.get(id, 'pos')!, rows = tileRows(m), wide = Math.max(...rows.map((r) => r.length)), flat = m.plane === 'xz', down = flat ? 'z' : 'y', tall = flat ? 'd' : 'h', size = m.size as number, solid = m.solid as string;
    const shut = (x: number, y: number): boolean => solid.includes(rows[y][x] ?? ' '), edge = (x: number, y: number): boolean => !x || !y || x === wide - 1 || y === rows.length - 1;
    let all = 0, wall = 0;
    rows.forEach((_, y) => { for (let x = 0; x < wide; x++) if (edge(x, y)) { all++; if (shut(x, y)) wall++; } });
    if (!solid || wall === all || wall < all * 0.8) continue;
    const left = (x: number): number => (p.x as number) + x * size, top = (y: number): number => (p[down] as number) + y * size;
    const box = (e: number): number[] => { const a = w!.get(e, 'pos')!, b = w!.get(e, 'box'); return [a.x as number, a[down] as number, (b?.w as number) ?? 0, (b?.[tall] as number) ?? 0]; };
    const stands = (x: number, y: number): boolean => w!.query('box', 'pos').some((e) => { const [a, c, bw, bh] = box(e); return ['trigger', 'solid', 'button'].some((n) => w!.has(e, n)) && a < left(x + 1) && a + bw > left(x) && c < top(y + 1) && c + bh > top(y); });
    for (const h of w!.query('ctrl', 'pos')) {
      const [a, c, bw, bh] = box(h), x0 = Math.floor((a + bw / 2 - left(0)) / size), y0 = Math.floor((c + bh / 2 - top(0)) / size);
      if (x0 < 0 || y0 < 0 || x0 >= wide || y0 >= rows.length) continue;
      const seen = new Set([y0 * wide + x0]), next = [[x0, y0]], open: string[] = [];
      while (next.length) {
        const [x, y] = next.pop()!;
        if (edge(x, y) && !stands(x, y)) open.push(`row ${y + 1}, column ${x + 1}`);
        for (const [a, c] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (a >= 0 && c >= 0 && a < wide && c < rows.length && !shut(a, c) && !seen.has(c * wide + a)) { seen.add(c * wide + a); next.push([a, c]); }
      }
      if (open.length) return [{ key: `${l.scene} gap`, was: '', at: '', scene: l.scene, text: `${l.scene}: the walls of '${w!.names[id]}' are open at ${open.slice(0, 2).join(' and at ')}${open.length > 2 ? ` and ${open.length - 2} more` : ''}, where nothing stands, and '${w!.names[h]}' can walk there` }];
    }
  }
  return [];
}

/** One play, watched at its key presses. `seed`: at this tick the dice are as at the start, to see what is only another throw. */
export function within(l: Leg, end: number, on: () => void): Left[] {
  const downs = [...(l.input ?? '').matchAll(/^\s*(\d+)\s+(\S+)\s+(?:down|tap)\s*$/gm)].map((m) => ({ t: +m[1], key: m[2] })).filter((d) => d.t + 3 < end), often = new Map<string, number>();
  for (const d of downs) often.set(d.key, (often.get(d.key) ?? 0) + 1);
  // A key that starts anew is pressed seldom.
  const look = downs.filter((d) => d.t > 5).sort((a, b) => often.get(a.key)! - often.get(b.key)! || a.t - b.t).slice(0, 12), marks = new Set(look.flatMap((d) => [d.t, d.t + 3]));
  if (!look.length) return [];
  const began = Math.min(...downs.map((d) => d.t));
  const play = (dice?: number, keys = true, set?: { t: number; key: string }): { met: string; first: Record<string, Set<string>>; at: Map<number, Record<string, string>> } => {
    const first: Record<string, Set<string>> = {}, at = new Map<number, Record<string, string>>();
    let seed = 0, n = 0;
    const out: string[] = [], start = new Map<string, unknown>(), e = run(l.text, { ...(keys ? { input: l.input, inputFile: l.scene.replace(/\.kiln$/, '.input') } : {}), file: l.file, mods: l.mods, ticks: set ? end : Math.min(end, Math.max(...marks) + 1), each: (w: World) => {
      on();
      if (n++ === 0) { seed = w.seed; if (set) start.set(set.key, raw(w, set.key)); }
      if (set) { if (w.tick === set.t && set.key) put(w, set.key, start.get(set.key)); met(w, out); return; }
      // At the start, and just after the first key: a title that waits for one is no start of the play.
      if (w.tick <= 4 || (w.tick > began && w.tick <= began + 4)) for (const [k, v] of Object.entries(fields(w))) (first[k] ??= new Set()).add(v);
      if (marks.has(w.tick)) at.set(w.tick, fields(w));
      if (w.tick === dice) w.seed = seed;
    } });
    return { first, at, met: `${out.join('\n')}\n${e.world.events.map((x) => `${x.tick} ${x.name}`).join(' ')}` };
  };
  const { first, at } = play(), out: Left[] = [];
  let idle: Record<string, string>[] | undefined;
  const near = (k: string, v: string | undefined): boolean => first[k]?.has(v ?? '') || (v !== undefined && /^-?\d+(\.\d+)?$/.test(v) && /\.timer\./.test(k) && [...(first[k] ?? [])].some((x) => Math.abs(+x - +v) <= 6));
  for (const d of look) {
    const a = at.get(d.t), b = at.get(d.t + 3);
    if (!a || !b) continue;
    // What was not there at the start (a thing that came, a word that was empty) is back when it is not there again.
    const as = (k: string, f: Record<string, string>): boolean => (first[k] ? near(k, f[k]) : f[k] === undefined), changed = [...new Set([...Object.keys(first), ...Object.keys(a)])].filter((k) => !as(k, a)), back = changed.filter((k) => as(k, b));
    if (back.length < 4 || back.length * 4 < changed.length * 3) continue;
    let left = changed.filter((k) => !back.includes(k) && b[k] !== undefined && !FOLLOWS.test(k));
    if (left.length) { const other = play(d.t).at.get(d.t + 3) ?? {}; left = left.filter((k) => !as(k, other)); }
    // What it comes to by itself, with nothing pressed, is as at the start too (a count of three that runs down).
    if (left.length) { idle ??= [...play(undefined, false).at.values()]; left = left.filter((k) => !idle!.some((f) => f[k] === b[k])); }
    // A game that starts anew leaves little; where much is left it goes on. And what nobody would meet is not asked about.
    if (left.length > 2) continue;
    if (left.length) { const now = play(undefined, true, { t: d.t + 3, key: '' }).met; left = left.filter((key) => play(undefined, true, { t: d.t + 3, key }).met !== now); }
    for (const key of left) if (!out.some((o) => o.key === key)) out.push({ key, was: [...(first[key] ?? ['nothing'])][0], at: `'${d.key}' at tick ${d.t}`, scene: l.scene });
  }
  return out;
}
