// Each line of the meaning table, held to what was seen in the plays. A line is `ok` only when the
// thing it says was seen to happen and never seen to fail to; one never put to the test is
// `unknown`, which counts as a failure.
import type { Act, End, Handed, Line, Rule, Table, Thing, Trend } from './table.ts';
import type { Frame, Spot, Trace } from './play.ts';
import { VIEW } from './play.ts';

export interface Claim { id: string; line?: Line; v: 'ok' | 'fail' | 'unknown'; why: string }
/** Seconds within which what a rule does is seen; seconds after a lost life in which another is not taken. */
const SOON = 0.25, SPARED = 2.5;

const gap = (a: Spot, b: Spot): number => Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
/** How deep two boxes are in each other, as a share of the smaller side. */
const deep = (a: Spot, b: Spot): number => -gap(a, b) / Math.min(a.w, a.h, b.w, b.h);
const all = (f: Frame, t?: string): Spot[] => (t === undefined ? [] : f.things.get(t) ?? []);
const near = (as: Spot[], b: Spot, reach: number): boolean => as.some((a) => gap(a, b) <= reach);

/** What happened between two frames, as a person counts it. */
interface Seen { i: number; ms: number; kind: 'gone' | 'score' | 'life'; thing?: string; spot?: Spot; by: number; edge?: boolean }
export function events(t: Trace, r: { goneOf: Set<string> }): Seen[] {
  const out: Seen[] = [];
  for (let i = 1; i < t.frames.length; i++) {
    const a = t.frames[i - 1], b = t.frames[i];
    if (b.end) break;
    if (a.score !== undefined && b.score !== undefined && a.score !== b.score) out.push({ i, ms: b.ms, kind: 'score', by: b.score - a.score });
    if (a.lives !== undefined && b.lives !== undefined && a.lives !== b.lives) out.push({ i, ms: b.ms, kind: 'life', by: b.lives - a.lives });
    // The view cut to another place (back to the start after a fall): what is out of it did not go.
    const step = shift(a, b);
    if (step > VIEW.width / 4) continue;
    for (const name of r.goneOf) {
      const now = new Set(all(b, name).map((s) => s.id));
      for (const s of all(a, name)) if (!now.has(s.id)) out.push({ i, ms: b.ms, kind: 'gone', thing: name, spot: s, by: 0, edge: left(s, step + 2) });
    }
  }
  return out;
}
/** How far the view moved between two frames: the step most of what is on both took. */
function shift(a: Frame, b: Frame): number {
  const steps: number[] = [];
  for (const [name, l] of a.things) { const now = b.things.get(name); if (!now) continue; const by = new Map(now.map((s) => [s.id, s])); for (const s of l) { const x = by.get(s.id); if (x) steps.push(Math.hypot(x.x - s.x, x.y - s.y)); } }
  if (!steps.length) return a.things.size ? Infinity : 0;
  return steps.sort((x, y) => x - y)[steps.length >> 1];
}
/** Left the screen at an edge, not taken from the middle of it. */
const left = (s: Spot, m: number): boolean => s.x <= m || s.y <= m || s.x + s.w >= VIEW.width - m || s.y + s.h >= VIEW.height - m;

export function claims(table: Table, h: Handed, plays: { name: string; t: Trace }[]): Claim[] {
  const lines = [...table.lines, ...h.added], out: Claim[] = [], things = new Set(lines.filter((l): l is Thing => l.row === 'thing').map((l) => l.id));
  const seen = plays.map((p) => ({ ...p, ev: events(p.t, { goneOf: things }) }));
  const add = (l: Line, v: Claim['v'], why: string): void => void out.push({ id: `${l.row} ${l.id}`, line: l, v, why });
  const win = plays.find((p) => p.name === 'win')?.t, lose = plays.find((p) => p.name === 'lose')?.t;
  for (const p of plays) for (const e of p.t.errors) out.push({ id: `error ${p.name}`, v: 'fail', why: e });

  for (const l of lines) {
    if (l.row === 'thing') thing(l);
    else if (l.row === 'rule') rule(l);
    else if (l.row === 'end') end(l);
    else if (l.row === 'trend') trend(l);
  }

  function thing(l: Thing): void {
    if (!h.look.some((x) => x.thing === l.id)) return add(l, 'unknown', 'the maker does not say what it looks like');
    let most = 0, shown = 0;
    for (const { t } of seen) for (const f of t.frames) { const n = all(f, l.id).length; most = Math.max(most, n); if (n) shown++; }
    if (!shown) return add(l, 'fail', 'never on the screen in any play');
    if (l.count !== undefined && l.role !== 'player') { if (most !== l.count) return add(l, 'fail', `${l.count} said, at most ${most} at once`); }
    if (l.from) {
      // Where each new one is first seen: at that side of the screen.
      let ok = 0, of = 0;
      const sides = new Set<string>();
      for (const { t } of seen) {
        const known = new Set(all(t.frames[0] ?? { ms: 0, things: new Map() }, l.id).map((s) => s.id));
        for (const f of t.frames) for (const s of all(f, l.id)) if (!known.has(s.id)) {
          known.add(s.id); of++;
          const x = (s.x + s.w / 2) / VIEW.width, y = (s.y + s.h / 2) / VIEW.height, side = { left: x, right: 1 - x, top: y, bottom: 1 - y };
          if (x < 0.5) sides.add('left'); else sides.add('right');
          if (l.from === 'both-sides' ? Math.min(side.left, side.right) < 0.2 : side[l.from!] < 0.25) ok++;
        }
      }
      if (!of) return add(l, 'unknown', `none came in during the plays, ${l.from} said`);
      if (ok < of) return add(l, 'fail', `${of - ok} of ${of} did not come from the ${l.from}`);
      if (l.from === 'both-sides' && sides.size < 2) return add(l, 'fail', 'all came from one side');
    }
    add(l, 'ok', `seen${l.count !== undefined ? `, ${most} at once` : ''}${l.from ? `, from the ${l.from}` : ''}`);
  }

  function rule(l: Rule): void {
    if (l.when !== 'touch' && l.when !== 'reach' && l.when !== 'miss') return add(l, 'unknown', `no way to see '${l.when}' yet`);
    const wants = l.then.filter((x) => x !== 'win' && x !== 'lose'), ends = l.then.find((x) => x === 'win' || x === 'lose') as 'win' | 'lose' | undefined;
    let happened = 0;
    for (const { t, ev, name } of seen) {
      let hit = -Infinity, deepSince = 0;
      for (let i = 1; i < t.frames.length; i++) {
        const a = t.frames[i - 1], b = t.frames[i];
        if (a.end) break;
        const who = all(a, l.who), size = who.length ? Math.min(who[0].w, who[0].h) : 0;
        // The cause: the two are in each other (a touch), or it left by an edge untouched (a miss).
        const touching = l.when !== 'miss' && all(a, l.whom).some((s) => who.some((x) => deep(x, s) > 0));
        const firm = l.when !== 'miss' && all(a, l.whom).some((s) => who.some((x) => deep(x, s) > 0.25));
        const gone = ev.filter((e) => e.i === i && e.kind === 'gone' && e.thing === l.whom);
        const cause = l.when === 'miss' ? gone.some((e) => e.edge && !near(who, e.spot!, 0)) : touching || gone.some((e) => near(who, e.spot!, size * 0.5));
        if (!cause) { deepSince = 0; continue; }
        const until = b.ms + SOON * 1000, soon = ev.filter((e) => e.i >= i - 1 && e.ms <= until);
        const did = wants.every((w) => (w === 'gone' ? soon.some((e) => e.kind === 'gone' && e.thing === l.whom) : w === 'score' ? soon.some((e) => e.kind === 'score' && (l.n === undefined ? e.by > 0 : e.by === l.n)) : w === 'life' ? soon.some((e) => e.kind === 'life' && e.by === (l.n ?? -1)) : false))
          && (!ends || t.frames.some((f) => f.end === ends && f.ms >= b.ms && f.ms <= b.ms + 1200));
        if (did) { if (b.ms - hit > SOON * 1000) happened++; hit = b.ms; deepSince = 0; continue; }
        // Firmly in each other for a tenth of a second and nothing: the rule did not act.
        deepSince = firm ? deepSince + 1 : 0;
        const last = i > t.frames.length - 30;
        if (!last && b.ms - hit > SPARED * 1000 && (l.when === 'miss' || deepSince > 6)) {
          return add(l, 'fail', `${name} at ${(b.ms / 1000).toFixed(1)} s: ${l.who ?? ''} ${l.when} ${l.whom}, and not ${l.then.join(' + ')}${l.n !== undefined ? ` ${l.n}` : ''}`);
        }
      }
    }
    add(l, happened ? 'ok' : 'unknown', happened ? `seen ${happened} time${happened > 1 ? 's' : ''}` : 'never happened in the plays');
  }

  function end(l: End): void {
    if (l.side === 'none') return add(l, lose?.ended === 'lose' ? 'fail' : 'ok', 'no such end said');
    const t = l.side === 'win' ? win : lose;
    if (!t) return add(l, 'unknown', `the maker gives no ${l.side} to play`);
    if (t.ended !== l.side) return add(l, 'fail', `the ${l.side} handed over ${t.ended ? `ends in a ${t.ended}` : 'does not end the game'}`);
    if (l.n !== undefined) {
      const frames = t.frames.filter((f) => !f.end), last = frames.at(-1), first = frames.find((f) => f.lives !== undefined || f.score !== undefined || f.time !== undefined);
      if (l.unit === 'times') {
        const lost = first?.lives;
        if (lost === undefined) return add(l, 'unknown', 'no count of lives on the screen');
        if (lost !== l.n) return add(l, 'fail', `${l.n} times said, the screen starts at ${lost}`);
      } else if (l.unit === 'points') {
        const top = Math.max(...t.frames.map((f) => f.score ?? -Infinity));
        if (top !== l.n) return add(l, 'fail', `${l.n} points said, it ended at ${top}`);
      } else if (l.unit === 'seconds') {
        const from = first?.ms ?? 0, took = ((last?.ms ?? 0) - from) / 1000;
        if (Math.abs(took - l.n) > 1.5) return add(l, 'fail', `${l.n} s said, it ended after ${took.toFixed(1)} s`);
      }
    }
    add(l, 'ok', `shown at ${(t.endMs! / 1000).toFixed(1)} s`);
  }

  function trend(l: Trend): void { add(l, 'unknown', 'not looked at yet'); }
  return out;
}

/** Changes on the screen that no line of the table or the maker's added rules accounts for. */
export function unsaid(table: Table, h: Handed, plays: { name: string; t: Trace }[]): Claim[] {
  const lines = [...table.lines, ...h.added], rules = lines.filter((l): l is Rule => l.row === 'rule'), out: Claim[] = [];
  const things = new Set(lines.filter((l) => l.row === 'thing').map((l) => l.id));
  for (const { name, t } of plays) for (const e of events(t, { goneOf: things })) {
    if (e.kind === 'gone' && (e.edge || lines.some((l) => l.row === 'thing' && l.id === e.thing && l.role === 'player'))) continue;
    const f = t.frames[e.i - 1];
    const why = rules.some((r) => {
      if (e.kind === 'gone' ? r.whom !== e.thing || !r.then.includes('gone') : e.kind === 'score' ? !r.then.includes('score') : !r.then.includes('life')) return false;
      if (r.when === 'time' || r.when === 'count' || r.when === 'all-gone' || r.when === 'miss') return true;
      const who = all(f, r.who), size = who.length ? Math.min(who[0].w, who[0].h) : 0;
      return e.spot ? near(who, e.spot, size) : t.frames.slice(Math.max(0, e.i - 4), e.i + 1).some((x) => all(x, r.whom).some((s) => near(all(x, r.who), s, size)));
    });
    if (!why) { out.push({ id: `unsaid ${e.kind}`, v: 'fail', why: `${name} at ${(e.ms / 1000).toFixed(1)} s: ${e.kind === 'gone' ? `${e.thing} went` : `${e.kind} changed by ${e.by}`}, and nothing says why` }); break; }
  }
  return out;
}

/** The keys: each does what its line says, to that player's thing and no other's. */
export function keyClaims(table: Table, h: Handed, idle: Trace, held: { key: string; t: Trace }[]): Claim[] {
  const lines = [...table.lines, ...h.added], out: Claim[] = [], players = lines.filter((l): l is Thing => l.row === 'thing' && l.role === 'player');
  const mid = (t: Trace, id: string): [number, number] | undefined => { const s = t.frames.at(-1)?.things.get(id)?.[0]; return s && [s.x + s.w / 2, s.y + s.h / 2]; };
  for (const l of lines.filter((x): x is Act => x.row === 'act')) {
    const mine = h.keys.filter((k) => k.act === l.id), who = players[l.player - 1] ?? players[0], bad: string[] = [];
    if (!mine.length) { out.push({ id: `act ${l.id}`, line: l, v: 'fail', why: 'no key is given for it' }); continue; }
    for (const k of mine) {
      const t = held.find((x) => x.key === k.key)?.t;
      if (!t || !who) { bad.push(`${k.key} was not tried`); continue; }
      const a = mid(idle, who.id), b = mid(t, who.id);
      if (t.hash === idle.hash) { bad.push(`${k.key} does nothing`); continue; }
      if (k.way && a && b) {
        const d = k.way === 'left' || k.way === 'right' ? b[0] - a[0] : b[1] - a[1], sign = k.way === 'right' || k.way === 'down' ? 1 : -1;
        const others = seenOthers(idle, t, who.id);
        if (d * sign < 1 && !others) bad.push(`${k.key} does not move it ${k.way}`);
      }
      for (const o of players) if (o !== who) { const x = mid(idle, o.id), y = mid(t, o.id); if (x && y && Math.hypot(x[0] - y[0], x[1] - y[1]) > 1) bad.push(`${k.key} moves the other player too`); }
    }
    out.push({ id: `act ${l.id}`, line: l, v: bad.length ? 'fail' : 'ok', why: bad.join('; ') || `${mine.map((k) => k.key).join(', ')} ${mine.length > 1 ? 'do' : 'does'} it` });
  }
  return out;
}
/** With a view that follows the player, it stays put and everything else goes the other way. */
function seenOthers(idle: Trace, t: Trace, id: string): boolean {
  const a = idle.frames.at(-1), b = t.frames.at(-1);
  if (!a || !b) return false;
  for (const [name, l] of a.things) if (name !== id) for (const s of l) { const x = b.things.get(name)?.find((y) => y.id === s.id); if (x && Math.hypot(x.x - s.x, x.y - s.y) > 2) return true; }
  return false;
}
