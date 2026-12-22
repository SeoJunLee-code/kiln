// Each line of the meaning table, held to what was on the screen in the plays. A line is `ok` only
// when what it says was seen to happen and never seen to fail to. One never put to the test, and any
// part of the sentence that is in no line of the table, is `open`: not confirmed, and never a pass. A failure says where in the sentence, what was seen and
// when, the keys that show it again, and what to change if that is known.
import type { At, Do, Handed, Rule, Table, Thing, When } from './table.ts';
import type { Frame, Spot, Trace } from './play.ts';
import { VIEW } from './play.ts';

/**
 * The word for the whole game: `pass` only when every line is ok and every word of the sentence is in
 * a line. `open`: nothing was seen to be wrong, and something was not confirmed. A rule handed over by
 * a model or an agent (rules.json) that no line of this side's own table asks for changes nothing here:
 * it can neither close an open word nor make a pass.
 */
export function verdict(cs: Claim[]): 'pass' | 'open' | 'fail' {
  return cs.some((c) => c.v === 'fail') ? 'fail' : !cs.length || cs.some((c) => c.v === 'open') ? 'open' : 'pass';
}
/** Words that change what the words next to them mean: read only when what they say is in the table, wherever they stand. */
const TURNS: [RegExp, (t: Table) => boolean][] = [
  [/^(only|just)$|만$/i, (t) => t.things.some((x) => t.things.some((y) => y !== x && x.look?.color && y.look?.color && x.look.color !== y.look.color))],
  [/^(every|all|each)$|^(모두|전부|모든|다)$/i, (t) => t.rules.some((r) => r.when[0] === 'none' || r.when[0] === 'cover')],
  [/^(before|until|till)$|^(전에|때까지|까지)$/i, (t) => t.rules.some((r) => ['after', 'leave'].includes(r.when[0] as string) || (r.when[0] === 'count' && r.when[2] === '<=')) ],
  [/^first$|^먼저$/i, (t) => t.rules.some((r) => r.do.some((d) => d[0] === 'win' && d[1] === 1))],
  [/^(without|not|never|don't|no)$|^(안|못|말고|없이|않고)$/i, (t) => t.rules.some((r) => r.by === 'said' && r.do.some((d) => d[0] === 'lose' || (d[0] === 'add' && (d[2] as number) < 0)))],
  [/^(above|top)$|^(위|위에서|하늘에서|하늘)$/i, (t) => t.place.some((p) => p.kind === 'from-top') || t.things.some((x) => x.move === 'down')],
  [/^(both|sides?)$|^(양쪽|양쪽에서|양옆에서|사방에서)$/i, (t) => t.place.some((p) => p.kind === 'from-sides')],
  [/^(faster|quicker)$|^(빨라지|점점)/i, (t) => t.rules.some((r) => r.do.some((d) => d[0] === 'faster' || d[0] === 'grow'))],
  [/^back$/i, (t) => t.rules.some((r) => r.do.some((d) => d[0] === 'push') || r.when.includes('start') || !!r.if)],
  [/^(up|down)$/i, (t) => t.place.some((p) => p.kind === 'under') || t.things.some((x) => x.move === 'up' || x.move === 'down')],
  [/^(while|then)$/i, () => true],
  [/^(red|green|blue|yellow|white|black|purple|orange|pink|gold|golden|brown|gray|grey)$/i, (t) => t.things.some((x) => x.look?.color)],
  [/^(more|less|most|least|fewer|than|or|some|same|different)$|^(더|보다|가장|또는|같은|다른|번갈아)$/i, () => false],
];
/** What of the sentence is in no line of the table: words outside every clause that came to one, numbers that are nowhere in it, and words that turn a meaning which is not there. */
export function uncovered(table: Table, isFunction: (w: string) => boolean): Claim[] {
  const spans = [...table.things, ...table.place, ...table.counts, ...table.rules, ...table.feel, ...table.unread].map((x) => x.at).concat(table.covers ?? [], table.noLose ?? null).filter((x): x is At => !!x), out: Claim[] = [];
  const nums = new Set((JSON.stringify([table.things.map((x) => x.n), table.place.map((x) => x.n), table.counts.map((x) => x.start), table.rules.map((r) => [r.when, r.if, r.do])]).match(/\d+/g) ?? []).map(Number));
  for (const m of table.text.matchAll(/[^\s,.;:!?()"'—–]+(?:'[a-z]+)?/g)) {
    const at: At = [m.index, m.index + m[0].length], w = m[0], say = (why: string): void => void out.push({ id: 'read', v: 'open', at, why: `"${w}" ${why}`, fix: 'say it another way, or have a person look at that part' });
    const turn = TURNS.find(([re]) => re.test(w)), n = /^\d+/.exec(w)?.[0];
    if (turn) { if (!turn[1](table)) say('changes what is meant, and nothing in the table says so'); continue; }
    if (n && !nums.has(+n) && !nums.has(+n * 60)) { say('is a number that is nowhere in the table'); continue; }
    if (!isFunction(w.toLowerCase()) && !spans.some(([a, b]) => a < at[1] && at[0] < b)) say('is in no line of the table');
  }
  return out;
}

export interface Claim { id: string; v: 'ok' | 'fail' | 'open'; why: string; at?: At | null; play?: string; ms?: number; fix?: string;
  /** a rule that was seen to act: which line, in which play, at which frame (for the control play) */
  seen?: { rule: number; play: string; k: number } }
/** ms within which what a rule does is seen; ms after a lost life in which another need not follow; frames of firm contact that must have done something. */
const SOON = 250, SPARED = 2500, FIRM = 7;

const gap = (a: Spot, b: Spot): number => Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
/** How deep two boxes are in each other, as a share of the smaller side. */
const deep = (a: Spot, b: Spot): number => -gap(a, b) / Math.min(a.w, a.h, b.w, b.h);
const all = (f: Frame | undefined, t: unknown): Spot[] => f?.things.get(t as string) ?? [];
const cmp = (a: number, op: unknown, b: number): boolean => (op === '>=' ? a >= b : op === '<=' ? a <= b : op === '<' ? a < b : op === '>' ? a > b : a === b);

/** What the keys move, by the table: a view that follows it shows it standing still. */
let mine = new Set<string>();
/** How far the view moved between two frames: the step most of what is on both took. */
function shift(a: Frame, b: Frame): number {
  const steps: number[] = [];
  let others = 0;
  for (const [name, l] of a.things) {
    if (mine.has(name)) continue;
    others += l.length; const by = new Map(all(b, name).map((s) => [s.id, s])); for (const s of l) { const x = by.get(s.id); if (x) steps.push(Math.hypot(x.x - s.x, x.y - s.y)); } }
  // Two or more things and none of them left: another view, not two things taken in one tick.
  if (!steps.length) return others > 1 ? Infinity : 0;
  // One thing alone that jumps was put elsewhere; it does not say that the view moved.
  if (steps.length === 1 && steps[0] > 80) return 0;
  steps.sort((x, y) => x - y);
  // With few things in view one of them may be what moved: the largest step is then the view's, at worst.
  return steps.length < 4 ? steps.at(-1)! : steps[steps.length >> 1];
}
/** What a person would count: a number that changed, a thing that went (and by which edge, if by one). */
interface Seen { i: number; ms: number; kind: 'count' | 'gone'; of: string; by: number; spot?: Spot; edge?: string }
function events(t: Trace): Seen[] {
  const out: Seen[] = [];
  for (let i = 1; i < t.frames.length; i++) {
    const a = t.frames[i - 1], b = t.frames[i];
    if (a.end) break;
    for (const k in b.n) if (a.n[k] !== undefined && a.n[k] !== b.n[k]) out.push({ i, ms: b.ms, kind: 'count', of: k, by: b.n[k] - a.n[k] });
    // The view cut to another place (back to the start after a fall): what is out of it did not go.
    const step = shift(a, b);
    if (step > VIEW.width / 4) continue;
    for (const [name, l] of a.things) {
      const now = new Map(all(b, name).map((s) => [s.id, s]));
      // Gone, or put somewhere else in one step (an apple eaten here that comes up there): from here it went either way.
      for (const s of l) { const to = now.get(s.id); if (to && (mine.has(name) || Math.hypot(to.x - s.x, to.y - s.y) < step + 2.5 * Math.max(s.w, s.h))) continue;
        const m = step + 2 + Math.min(s.w, s.h) * 0.1, F = t.field, edge = s.y + s.h >= F.y + F.h - m ? 'bottom' : s.y <= F.y + m ? 'top' : s.x <= F.x + m ? 'left' : s.x + s.w >= F.x + F.w - m ? 'right' : undefined;
        out.push({ i, ms: b.ms, kind: 'gone', of: name, by: 0, spot: s, edge });
      }
    }
  }
  return out;
}

interface Play { t: Trace; ev: Seen[]; first: number }

export function claims(table: Table, h: Handed, traces: Trace[]): Claim[] {
  mine = new Set(table.things.filter((x) => x.who).map((x) => x.id));
  const out: Claim[] = [], plays: Play[] = traces.map((t) => ({ t, ev: events(t), first: t.frames.find((f) => Object.keys(f.n).length || f.things.size)?.ms ?? 0 }));
  for (const p of plays) for (const e of p.t.errors) out.push({ id: 'runs', v: 'fail', why: `the game threw: ${e}`, play: p.t.name });
  for (const u of table.unread) out.push({ id: 'read', v: 'open', at: u.at, why: `not understood: "${table.text.slice(...u.at)}" (${u.why})`, fix: 'say it another way, or add it to the reading' });
  for (const x of table.things) out.push(thing(x, h, plays));
  for (const x of table.place) out.push(place(x, table, plays));
  for (const c of table.counts) if (c.at && c.start !== null) {
    const first = plays[0]?.t.frames.find((f) => f.n[c.id] !== undefined)?.n[c.id], id = `count ${c.id}`;
    out.push(first === undefined ? { id, v: 'open', at: c.at, why: 'its number is not on the screen', fix: `says: ${c.id}` } : first === c.start ? { id, v: 'ok', at: c.at, why: `starts at ${first}` } : { id, v: 'fail', at: c.at, why: `${c.start} said, the screen starts at ${first}`, play: plays[0].t.name, fix: `the start of ${c.id}` });
  }
  table.rules.forEach((r, i) => out.push(rule(r, i, table, h, plays)));
  out.push(...ends(table, plays), ...unsaid(table, plays, (id) => typeof id === 'string' && !h.look.some((l) => l.id === id)));
  return out;
}

// ---------------------------------------------------------------- things

function thing(x: Thing, h: Handed, plays: Play[]): Claim {
  const id = `thing ${x.id}`, say = (v: Claim['v'], why: string, fix?: string): Claim => ({ id, v, why, at: x.at, fix });
  if (!h.look.some((l) => l.id === x.id)) return say('open', 'the maker does not say what it looks like', `look: add ${x.id}`);
  let most = 0;
  for (const { t } of plays) for (const f of t.frames) most = Math.max(most, all(f, x.id).length);
  if (!most) return x.id === 'shot' ? say('open', 'nothing was shot in the plays') : say('fail', 'never on the screen in any play', 'its place, its look, or the view');
  // Few enough to be on the screen together: "two ghosts" are two. So many to gather may come one after another.
  if (typeof x.n === 'number' && x.n > 1 && x.n <= 4 && x.who === 0 && x.by === 'said' && x.move !== 'down' && most !== x.n && x.at) return say('fail', `${x.n} said, at most ${most} seen at once`, 'how many of it the scene has');
  const way = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] }[x.move];
  if (way || x.move === 'across' || x.move === 'roam' || x.move === 'bounce' || x.move.startsWith('to:')) {
    let ok = 0, of = 0;
    for (const { t } of plays) for (let i = 12; i < t.frames.length; i += 12) {
      const a = t.frames[i - 12], b = t.frames[i];
      if (b.end || shift(a, b) > VIEW.width / 4) continue;
      const by = new Map(all(b, x.id).map((s) => [s.id, s]));
      for (const s of all(a, x.id)) { const y = by.get(s.id); if (!y) continue; of++; const dx = y.x - s.x, dy = y.y - s.y; if (way ? dx * way[0] + dy * way[1] > 1 && Math.abs(way[0] ? dy : dx) <= Math.hypot(dx, dy) * 0.9 : x.move === 'across' ? Math.abs(dx) > 1 && Math.abs(dx) > Math.abs(dy) : Math.hypot(dx, dy) > 1) ok++; }
    }
    if (!of) return say('open', `never followed long enough to see it move ${x.move}`);
    if (ok < of * (way || x.move === 'across' ? 0.6 : 0.3)) return say('fail', `${x.move} said, seen in ${ok} of ${of} looks`, 'its movement');
  }
  return say('ok', `seen, at most ${most} at once${x.move === 'still' || x.who ? '' : `, ${x.move}`}`);
}

/** Where things come from and the lanes they keep to. A kind of place that is not looked at yet is said to be open. */
function place(x: Table['place'][number], table: Table, plays: Play[]): Claim {
  const id = `place ${x.kind}${x.n ? ` ${x.n}` : ''}`, say = (v: Claim['v'], why: string, fix?: string): Claim => ({ id, v, why, at: x.at, fix });
  if (x.kind === 'lanes') {
    if (!x.n) return say('open', 'how many is not said, and lanes are only counted');
    // The rows (or columns) that what crosses keeps to.
    const rows: number[] = [], ids = table.things.filter((q) => q.move === 'across').map((q) => q.id);
    let size = 0;
    for (const { t } of plays) for (let i = 0; i < t.frames.length; i += 10) for (const q of ids) for (const s of all(t.frames[i], q)) { size = Math.max(size, s.h); const y = s.y + s.h / 2; if (!rows.some((r) => Math.abs(r - y) < s.h * 0.6)) rows.push(y); }
    return rows.length === x.n ? say('ok', `${x.n} rows are crossed`) : say('fail', `${x.n} said, ${rows.length} rows are crossed`, 'how many lanes there are');
  }
  if (x.kind === 'from-top' || x.kind === 'from-sides') {
    let ok = 0, of = 0;
    const sides = new Set<string>();
    for (const { t } of plays) {
      const F = t.field, known = new Set(all(t.frames[0], x.of).map((s) => s.id));
      let was = new Map(all(t.frames[0], x.of).map((s) => [s.id, s]));
      for (const f of t.frames) {
        for (const s of all(f, x.of)) {
          const o = was.get(s.id);
          if (known.has(s.id) && !(o && Math.hypot(o.x - s.x, o.y - s.y) > 2.5 * Math.max(s.w, s.h))) continue;
          known.add(s.id); of++;
          const l = s.x - F.x, r = F.x + F.w - s.x - s.w;
          if (x.kind === 'from-top' ? s.y - F.y < F.h * 0.25 : Math.min(l, r) < F.w * 0.2) { ok++; sides.add(l < r ? 'left' : 'right'); }
        }
        was = new Map(all(f, x.of).map((s) => [s.id, s]));
      }
    }
    if (!of) return say('open', 'none came in during the plays', 'hand over a longer play');
    if (ok < of) return say('fail', `${of - ok} of ${of} came in somewhere else`, 'where they come in');
    if (x.kind === 'from-sides' && sides.size < 2) return say('fail', 'all came from one side', 'where they come in');
    return say('ok', `all ${of} came in there`);
  }
  return say('open', `a ${x.kind} is not looked at yet`, 'have a person look at it');
}

// ---------------------------------------------------------------- rules

/** Does the count hold at this frame? undefined: the number is not on the screen. */
const holds = (w: When | undefined, f: Frame): boolean | undefined => {
  if (!w) return true;
  const n = f.n[w[1] as string];
  return n === undefined || w[3] === null ? undefined : cmp(n, w[2], w[3] as number);
};

function rule(r: Rule, i: number, table: Table, h: Handed, plays: Play[]): Claim {
  const id = `rule ${i + 1} ${r.when.join(' ')}${r.if ? ` if ${r.if.join(' ')}` : ''}`, what = r.do.map((d) => d.join(' ')).join(', ');
  const say = (v: Claim['v'], why: string, p?: Play, ms?: number, fix?: string): Claim => ({ id, v, why, at: r.at, play: p?.t.name, ms, fix });
  const [kind, A, B] = r.when;
  // A thing whose look is not told cannot be followed.
  const dark = [...r.when.slice(1), ...r.do.map((d) => d[1])].find((x) => typeof x === 'string' && /^(t\d+|me2?|shot|wall|soil|exit|start)$/.test(x) && !h.look.some((l) => l.id === x));
  if (dark) return say('open', `the maker does not say what ${dark} looks like`, undefined, undefined, `look: add ${dark}, with its id`);
  if (kind === 'every') return every(r, plays, say);
  let happened = 0, met = 0, first: { rule: number; play: string; k: number } | undefined;
  for (const p of plays) {
    const { t, ev } = p;
    let hit = -Infinity, firm = 0;
    for (let k = 1; k < t.frames.length; k++) {
      const a = t.frames[k - 1], b = t.frames[k];
      if (a.end) break;
      const cause = caused(r, p, k);
      if (!cause) { firm = 0; continue; }
      const iff = holds(r.if, a);
      if (iff === false) { firm = 0; continue; }
      met++;
      const done = r.do.map((d) => did(d, r, p, k));
      if (done.every(Boolean)) { if (b.ms - hit > SOON) happened++; first ??= { rule: i, play: t.name, k }; hit = b.ms; firm = 0; continue; }
      // One part of the rule acted and another did not: a coin that counts and stays.
      if (done.some(Boolean) && b.ms - hit > SOON && cause !== 'light' && shift(a, b) < VIEW.width / 4 && k < t.frames.length - 30) return say('fail', `${r.when.join(' ')} at ${(b.ms / 1000).toFixed(1)} s: ${r.do.filter((_, j) => done[j]).map((d) => d.join(' ')).join(', ')}, but not ${r.do.filter((_, j) => !done[j]).map((d) => d.join(' ')).join(', ')}`, p, b.ms, `the rule ${r.when.join(' ')} -> ${what}`);
      firm = cause === 'firm' ? firm + 1 : cause === 'once' ? FIRM : 0;
      if (firm >= FIRM && b.ms - hit > SPARED && k < t.frames.length - 30) return say('fail', `${kind === 'touch' ? `${A} and ${B} touched` : r.when.join(' ')} at ${(b.ms / 1000).toFixed(1)} s, and not: ${r.do.filter((d) => !did(d, r, p, k)).map((d) => d.join(' ')).join(', ')}`, p, b.ms, `the rule ${r.when.join(' ')} -> ${what}`);
    }
    void ev;
  }
  if (happened) return { ...say('ok', `seen ${happened} time${happened > 1 ? 's' : ''}`), seen: first };
  if (kind === 'after' && A === null) {
    const end = r.do.map((d) => d.slice(0, 2).join(' ')).find((d) => /^(win|lose)/.test(d)), p = plays.find((q) => q.t.end && q.t.end === end);
    const other = p && table.rules.some((q) => q !== r && q.do.some((d) => d.slice(0, 2).join(' ') === end) && Array.from({ length: 20 }, (_, j) => p.t.frames.findIndex((f) => f.end) - j).some((k) => k > 0 && caused(q, p, k)));
    if (p && !other) return say('ok', `time ended it at ${(p.t.endMs! / 1000).toFixed(1)} s`, p);
  }
  // The maker chose the number and shows it ("score {n}/10"): the end must come at the number shown.
  if (kind === 'count' && r.when[3] === null) {
    const shown = Object.entries(h.says.counts).find(([k]) => same(k, A)), goal = shown && /\{n\}\s*\/\s*(\d+)/.exec(shown[1])?.[1], side = r.do.map((d) => d.join(' ')).find((d) => /^(win|lose)/.test(d));
    const p = plays.find((q) => q.t.end === side), last = p?.t.frames.find((f) => f.end)?.n ?? {}, at = p && shown ? last[shown[0]] ?? p.t.frames.filter((f) => !f.end).at(-1)?.n[shown[0]] : undefined;
    if (goal && at !== undefined && side) return +goal === at ? say('ok', `the screen says ${goal}, and it ended at ${at}`, p) : say('fail', `the screen says ${goal}, and it ended at ${at}`, p, p!.t.endMs, 'the number shown, or the number the rule waits for');
  }
  if (r.by === 'open' && r.when.includes(null)) return say('ok', 'the maker chose the number; its end is looked at below');
  void h;
  return say('open', met ? `it came to it, and ${what} was not seen` : 'never came to it in the plays', undefined, undefined, met ? `the rule ${r.when.join(' ')} -> ${what}, or what the screen shows of it` : 'hand over an input that gets there');
}

/** Did the cause come about between frame k-1 and k? `firm`: it is still going on; `once`: it is over at once. */
function caused(r: Rule, p: Play, k: number): 'light' | 'firm' | 'once' | undefined {
  const [kind, A, B, C] = r.when, { t, ev } = p, a = t.frames[k - 1], b = t.frames[k];
  switch (kind) {
    case 'touch': {
      const as = all(a, A), bs = all(a, B), size = as.length ? Math.min(as[0].w, as[0].h) : 0;
      // What is pushed, blocked or opened is met at its side and never entered.
      if (r.do.some((d) => d[0] === 'push' || d[0] === 'block' || d[0] === 'open') && bs.some((s) => as.some((x) => gap(x, s) <= Math.max(2, size * 0.35)))) return bs.some((s) => as.some((x) => deep(x, s) > 0.25)) ? 'firm' : 'light';
      if (bs.some((s) => as.some((x) => deep(x, s) > 0.25))) return 'firm';
      // A rule acts in the tick they meet, so the frame before may not show them together yet: where each was going counts.
      const on = (l: Spot[], name: unknown): Spot[] => { const by = new Map(all(t.frames[k - 2], name).map((s) => [s.id, s])); return l.map((s) => { const o = by.get(s.id); return o ? { ...s, x: 2 * s.x - o.x, y: 2 * s.y - o.y } : s; }); };
      if (bs.some((s) => as.some((x) => deep(x, s) > 0)) || on(bs, B).some((s) => on(as, A).some((x) => deep(x, s) > 0)) || ev.some((e) => e.i === k && e.kind === 'gone' && ((e.of === B && as.some((x) => gap(x, e.spot!) < size / 2)) || (e.of === A && bs.some((x) => gap(x, e.spot!) < Math.min(e.spot!.w, e.spot!.h) / 2))))) return 'light';
      return undefined;
    }
    case 'touch-self': { const s = all(a, A); if (s.length < 4) return undefined; return s.slice(3).some((x) => deep(x, s[0]) > 0.5) || s.slice(0, -3).some((x) => deep(x, s.at(-1)!) > 0.5) ? 'firm' : undefined; }
    case 'leave': return ev.some((e) => e.i === k && e.kind === 'gone' && e.of === A && (B === 'any' ? e.edge : e.edge === B)) ? 'once' : undefined;
    case 'key': return t.keys.some((x) => x.down && x.ms > a.ms - 17 && x.ms <= a.ms && !/^Arrow/.test(x.key)) ? 'once' : undefined;
    case 'after': return typeof A === 'number' && a.ms - p.first < A * 1000 - 150 && b.ms - p.first >= A * 1000 - 150 ? 'once' : undefined;
    case 'count': { if (typeof C !== 'number') return undefined; const n = b.n[A as string], was = a.n[A as string]; return n !== undefined && cmp(n, B, C) && !(was !== undefined && cmp(was, B, C)) ? 'once' : undefined; }
    case 'none': return all(a, A).length && !all(b, A).length && ev.some((e) => e.i === k && e.of === A && !e.edge) ? 'once' : undefined;
    case 'cover': { const as = all(b, A), bs = all(b, B); return bs.length && bs.every((s) => as.some((x) => deep(x, s) > 0.6)) ? 'firm' : undefined; }
  }
  return undefined;
}

/** What is gathered may be shown as a score or as so many of it. */
const same = (a: string, b: unknown): boolean => a === b || (/^(score|have:.*)$/.test(a) && /^(score|have:.*)$/.test(b as string));
/** Was this seen to follow, from frame k on? */
function did(d: Do, r: Rule, p: Play, k: number): boolean {
  const [what, A, N] = d, { t, ev } = p, b = t.frames[k], until = b.ms + SOON, soon = ev.filter((e) => e.i >= k - 1 && e.ms <= until);
  switch (what) {
    case 'gone': return soon.some((e) => e.kind === 'gone' && e.of === A && !e.edge) || (r.when[0] === 'leave' && soon.some((e) => e.of === A));
    // Three misses counted up are three lives counted down: either is what a person sees.
    case 'add': return soon.some((e) => e.kind === 'count' && ((same(e.of, A) && e.by === N) || (A === 'miss' && e.of === 'life' && e.by === -(N as number)) || (A === 'life' && e.of === 'miss' && e.by === -(N as number))));
    case 'win': case 'lose': { const end = N === undefined && A !== undefined ? `${what} ${A}` : what as string; const at = t.frames.slice(k, k + 90).findIndex((f) => f.end === end && f.ms <= b.ms + 1200);
      // "Three misses" is the third, not the fourth soon after it: until the end nothing more is counted.
      return at >= 0 && (r.when[0] !== 'count' || !ev.some((e) => e.kind === 'count' && e.of === r.when[1] && e.i > k && e.i <= k + at)); }
    case 'make': { const was = new Set(all(t.frames[k - 1], A).map((s) => s.id)); return t.frames.slice(k, k + 15).some((f) => all(f, A).some((s) => !was.has(s.id))); }
    case 'push': {
      // What stood still moves; what was moving turns or changes its pace.
      const at = (i: number): Map<number, Spot> => new Map(all(t.frames[i], A).map((s) => [s.id, s])), p0 = at(k - 4), p1 = at(k - 1);
      for (const i of [k + 4, k + 10, k + 16]) { const q0 = at(i), q1 = at(i + 3); for (const [id, s] of p1) { const o = p0.get(id), x = q0.get(id), y = q1.get(id); if (!o || !x || !y) continue; if (Math.hypot(y.x - x.x - (s.x - o.x), y.y - x.y - (s.y - o.y)) > 1.5 || (Math.hypot(s.x - o.x, s.y - o.y) < 0.5 && Math.hypot(y.x - s.x, y.y - s.y) > Math.min(s.w, s.h) * 0.15)) return true; } }
      return false;
    }
    case 'block': { const who = r.when.find((x) => x !== 'touch' && x !== A); return !t.frames.slice(k, k + 15).some((f) => all(f, A).some((s) => all(f, who).some((x) => deep(x, s) > 0.4))); }
    case 'open': { const who = r.when.find((x) => typeof x === 'string' && x !== 'touch' && x !== 'cover' && x !== A); return soon.some((e) => e.kind === 'gone' && e.of === A) || t.frames.slice(k, k + 90).some((f) => all(f, A).some((s) => all(f, who).some((x) => deep(x, s) > 0.5))); }
    case 'grow': { const n = (f: Frame): number => all(f, A).reduce((s, x) => s + x.w * x.h, 0), was = n(t.frames[k - 1]); return t.frames.slice(k, k + 30).some((f) => n(f) > was * 1.02); }
    case 'back': { const s = all(t.frames[k - 1], A)[0]; return !!s && t.frames.slice(k, k + 15).some((f, i, l) => { const o = all(i ? l[i - 1] : t.frames[k - 1], A)[0], x = all(f, A)[0]; return !!o && !!x && Math.hypot(x.x - o.x, x.y - o.y) > 1.5 * Math.max(s.w, s.h); }) || shift(t.frames[k - 1], t.frames[Math.min(t.frames.length - 1, k + 3)]) > 40; }
    case 'faster': return quicker(p, A as string);
  }
  return false;
}
/** Is it quicker in the last third of a play than in the first? `river`: whatever moves of itself. */
function quicker(p: Play, id: string): boolean {
  const { frames } = p.t, third = Math.floor(frames.length / 3), speed = (from: number, to: number): number => {
    const v: number[] = [];
    for (let i = from + 1; i < to; i++) for (const [name, l] of frames[i].things) if (id === 'river' || id === 'all' || id === name) { const by = new Map(all(frames[i - 1], name).map((s) => [s.id, s])); for (const s of l) { const o = by.get(s.id); if (o) { const d = Math.hypot(s.x - o.x, s.y - o.y); if (d > 0.05 && d < 100) v.push(d); } } }
    return v.sort((a, b) => a - b)[v.length >> 1] ?? 0;
  };
  return third > 60 && speed(2 * third, frames.length) > speed(0, third) * 1.08;
}
function every(r: Rule, plays: Play[], say: (v: Claim['v'], why: string, p?: Play, ms?: number, fix?: string) => Claim): Claim {
  const [what, A, N] = r.do[0], long = plays.filter((p) => p.t.frames.length > 180);
  if (!long.length) return say('open', 'no play is long enough to see it');
  if (what === 'add') {
    const p = long.find((x) => x.ev.filter((e) => e.kind === 'count' && e.of === A && Math.sign(e.by) === Math.sign(N as number)).length >= 2);
    return p ? say('ok', `${A} goes ${(N as number) < 0 ? 'down' : 'up'} by itself`, p) : say('fail', `${A} does not go ${(N as number) < 0 ? 'down' : 'up'} by itself`, long[0], undefined, `a count of ${A} on the screen that changes with time`);
  }
  if (what === 'faster') return long.some((p) => quicker(p, A as string)) ? say('ok', 'quicker late in a play than early') : say('fail', `${A} is no quicker late in a play than early`, long[0], undefined, 'its speed over time');
  return long.some((p) => did(r.do[0], r, p, 1)) ? say('ok', 'seen') : say('open', 'not seen in the plays');
}

/**
 * The same play with the keys let go before the rule acted (`t`), looked at where it acted in the first.
 * `only`: neither the cause nor what follows came about, so the one goes with the other. `anyway`: no
 * cause, and it followed all the same: something else does it. `still`: the cause came about without
 * the keys too, so this play says nothing.
 */
export function against(r: Rule, t: Trace, k: number): 'only' | 'anyway' | 'still' {
  const p: Play = { t, ev: events(t), first: 0 }, near = (f: (i: number) => boolean): boolean => { for (let i = Math.max(1, k - 6); i <= Math.min(t.frames.length - 1, k + 6); i++) if (f(i)) return true; return false; };
  if (near((i) => !!caused(r, p, i))) return 'still';
  // What moves of itself turns at walls too: its turning is not held against the rule.
  if (r.do.some((d) => d[0] === 'push' && all(t.frames[k - 2], d[1]).some((s) => all(t.frames[k - 12], d[1]).some((o) => o.id === s.id && Math.hypot(o.x - s.x, o.y - s.y) > 2)))) return 'still';
  return t.frames.length > k && r.do.filter((d) => d[0] !== 'block' && d[0] !== 'faster').some((d) => near((i) => did(d, r, p, i))) ? 'anyway' : 'only';
}

// ---------------------------------------------------------------- ends, and what nobody said

function ends(table: Table, plays: Play[]): Claim[] {
  const out: Claim[] = [], two = table.rules.some((r) => r.do.some((d) => d[0] === 'win' && d[1] === 1));
  for (const side of two ? ['win 1', 'win 2'] : ['win', ...(table.noLose ? [] : ['lose'])]) {
    const p = plays.find((x) => x.t.name === side || (two && x.t.name === (side === 'win 1' ? 'win' : 'lose')));
    if (!p) out.push({ id: `end ${side}`, v: 'open', why: `the maker hands over no play that ends in ${side}`, fix: `${side}: an input that gets there` });
    else if (p.t.end !== side) out.push({ id: `end ${side}`, v: 'fail', why: p.t.end ? `the play handed over for ${side} ends in ${p.t.end}` : `the play handed over for ${side} does not end`, play: p.t.name, fix: 'the input, or the words shown at the end' });
    else out.push({ id: `end ${side}`, v: 'ok', why: `shown at ${(p.t.endMs! / 1000).toFixed(1)} s`, play: p.t.name });
  }
  if (table.noLose) { const bad = plays.find((p) => p.t.end === 'lose'); out.push({ id: 'no way to lose', at: table.noLose, v: bad ? 'fail' : 'ok', why: bad ? 'a play was lost' : 'no play was lost', play: bad?.t.name }); }
  return out;
}

/** Numbers that change and things that go with no line of the table to say why. */
function unsaid(table: Table, plays: Play[], dark: (id: unknown) => boolean): Claim[] {
  const out: Claim[] = [], me = new Set(table.things.filter((x) => x.who).map((x) => x.id));
  const told = (e: Seen, p: Play): boolean => table.rules.some((r) => r.do.some((d) => (e.kind === 'gone' ? (d[0] === 'gone' || d[0] === 'open') && d[1] === e.of : d[0] === 'add' && (same(e.of, d[1]) || (d[1] === 'miss' && e.of === 'life') || (d[1] === 'life' && e.of === 'miss')) && Math.sign(d[2] as number) === Math.sign(e.by) * (same(e.of, d[1]) ? 1 : -1))) && (r.when[0] !== 'touch' || r.when.slice(1).some(dark) || [-3, -2, -1, 0, 1].some((k) => e.i + k > 0 && e.i + k < p.t.frames.length && caused(r, p, e.i + k))));
  const seen = new Set<string>();
  for (const p of plays) for (const e of p.ev) {
    const k = `${e.kind} ${e.of}`;
    if (seen.has(k) || (e.kind === 'gone' && (e.edge || me.has(e.of) || e.of === 'shot')) || (e.kind === 'count' && e.of === 'time') || told(e, p)) continue;
    seen.add(k);
    out.push({ id: `unsaid ${k}`, v: 'fail', why: `${e.kind === 'gone' ? `${e.of} went` : `${e.of} changed by ${e.by}`} at ${(e.ms / 1000).toFixed(1)} s, and no line of the sentence says why`, play: p.t.name, ms: e.ms, fix: 'what else acts on it' });
  }
  return out;
}

// ---------------------------------------------------------------- keys

/** Every key handed over does something, to its own player's thing, the way it says. `held`: a play with that key down from `from` ms, against `idle` with none. */
export function keyClaims(table: Table, h: Handed, idle: Trace, held: Trace[], later: { idle: Trace; held: Trace[] }[] = []): Claim[] {
  const first = keyClaimsAt(table, h, idle, held);
  for (const l of later) { if (first.every((c) => c.v === 'ok')) break; keyClaimsAt(table, h, l.idle, l.held).forEach((c, i) => { if (first[i].v !== 'ok' && c.v === 'ok') first[i] = { ...c, why: `${c.why} (not where the game starts, but later)` }; }); }
  return first;
}
function keyClaimsAt(table: Table, h: Handed, idle: Trace, held: Trace[]): Claim[] {
  const out: Claim[] = [], who = (n: 1 | 2): string | undefined => table.things.find((x) => x.who === n)?.id;
  const mid = (f: Frame | undefined, id?: string): [number, number] | undefined => { const s = all(f, id)[0]; return s && [s.x + s.w / 2, s.y + s.h / 2]; };
  for (const k of h.keys) {
    const t = held.find((x) => x.name === `${k.key} held`), bad = (why: string): void => void out.push({ id: `key ${k.key}`, v: 'fail', why, play: t?.name, fix: `the key ${k.key}: ${k.does}` });
    if (!t) { out.push({ id: `key ${k.key}`, v: 'open', why: 'not tried' }); continue; }
    if (t.hash === idle.hash) { bad('it does nothing'); continue; }
    const mine = who(k.who), other = who(k.who === 1 ? 2 : 1), way = ({ left: [0, -1], right: [0, 1], up: [1, -1], down: [1, 1], jump: [1, -1] } as Record<string, [number, number]>)[k.does];
    if (way && mine) {
      // Against the idle play at the same moment; with a view that follows the player, against the rest of the picture.
      let best = 0, worst = 0;
      for (let i = 0; i < t.frames.length; i++) {
        const a = mid(idle.frames[i], mine), b = mid(t.frames[i], mine);
        if (!a || !b) continue;
        let d = b[way[0]] - a[way[0]];
        for (const [name, l] of idle.frames[i].things) if (name !== mine && name !== other) for (const s of l) { const x = all(t.frames[i], name).find((y) => y.id === s.id); if (x) { const back = (way[0] ? x.y - s.y : x.x - s.x); if (Math.abs(d - back) > Math.abs(d)) d -= back; break; } }
        best = Math.max(best, d * way[1]); worst = Math.min(worst, d * way[1]);
      }
      if (best < 2) { bad(worst < -2 ? `it goes the other way than ${k.does}` : `it does not go ${k.does}`); continue; }
    }
    if (other) { const a = mid(idle.frames.at(-1), other), b = mid(t.frames.at(-1), other); if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) > 2) { bad('it moves the other player too'); continue; } }
    out.push({ id: `key ${k.key}`, v: 'ok', why: k.does });
  }
  return out;
}
