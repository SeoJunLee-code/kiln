// The second reading of the sentence: the meaning table the proof judges by. Written without
// having seen the maker's reader (lab/sentence-make): the two share the table's form and the list
// of function words (function-words.json, lab/sentence-make, taken on 2026-12-22), nothing else.
import { readFileSync } from 'node:fs';
import { parse } from './frames.ts';
import type { Frame, NP, Parsed } from './frames.ts';
import { AIR, FOE, GENRE, GOAL, MOOD, RIDE, RIVER, SETTING, SHOT } from './words.ts';
import type { At, By, Do, Rule, Table, Thing, When } from '../table.ts';

const FW = JSON.parse(readFileSync(new URL('./function-words.json', import.meta.url), 'utf8')) as { ko: { particles: string[]; words: string[] }; en: { words: string[] } };

const CALM = /지는 (일|것|법)이? ?없는?|질 수 없는?|패배 ?없는?|\b(where |and )?(there is )?(you |nobody )?(no way to lose|no losing|no game over|(can't|cannot|can not|never) (lose|die)s?)\b/i;
export function read(sentence: string): Table {
  const text = sentence.normalize('NFC').trim(), calm = CALM.exec(text);
  // "You cannot lose" is said of the whole game: taken out, so that nothing else is read from its words.
  const p = parse(calm ? text.slice(0, calm.index) + ' '.repeat(calm[0].length) + text.slice(calm.index + calm[0].length) : text), b = new Build(text, p);
  if (calm) b.t.noLose = [calm.index, calm.index + calm[0].length];
  return b.table();
}

class Build {
  t: Table;
  p: Parsed;
  private by = new Map<string, Thing>();
  private me: Thing | undefined;
  private foes = new Set<string>();
  constructor(text: string, p: Parsed) { this.p = p; this.t = { v: 1, text, ok: true, things: [], place: [], counts: [], rules: [], feel: p.feel.map((at) => ({ at })), unread: [] }; }

  // ---- things

  private last: Thing | undefined;
  private thing(n: NP, by: By = 'said'): Thing {
    if (n.word === 'self') return this.me!;
    if (n.one && this.last) { const like = this.last.word!; const k = `${n.color} ${like}`; return this.by.get(k) ?? this.make(k, { ...n, word: like }, by); }
    const k = `${n.color ?? ''} ${n.word}`.trim(), same = this.by.get(k) ?? (n.color ? undefined : [...this.by].find(([key]) => key.endsWith(` ${n.word}`))?.[1]);
    if (same) { if (typeof n.n === 'number') same.n = n.n; return same; }
    return this.make(k, n, by);
  }
  private make(k: string, n: NP, by: By): Thing {
    const t: Thing = { id: `t${this.by.size + 1}`, at: n.at, by, n: n.n ?? (plural(this.t.text, n, this.p.lang) ? 'many' : 1), who: 0, move: 'still', word: n.word };
    if (n.color) t.look = { color: n.color };
    if (n.speed) t.speed = n.speed;
    this.by.set(k, t);
    this.t.things.push(t);
    this.last = t;
    return t;
  }
  private fixed(id: string, move = 'still', who: 0 | 1 | 2 = 0, by: By = 'implied'): Thing {
    const was = this.t.things.find((x) => x.id === id);
    if (was) return was;
    const t: Thing = { id, at: null, by, n: 1, who, move };
    this.t.things.push(t);
    return t;
  }
  private count(id: string, start: number | null = 0, at: At | null = null, by: By = 'implied'): string {
    const c = this.t.counts.find((x) => x.id === id);
    if (!c) this.t.counts.push({ id, start, at, by }); else if (at) { c.start = start; c.at = at; c.by = by; }
    return id;
  }
  /** The verbs that came to something in the table. */
  private told = new Set<Frame>();
  private now: Frame | undefined;
  private rule(when: When, d: Do[], at: At | null, by: By = 'said', iff?: When): Rule {
    if (this.now) this.told.add(this.now);
    const k = JSON.stringify([when, iff ?? null]), same = by === 'open' ? undefined : this.t.rules.find((r) => JSON.stringify([r.when, r.if ?? null]) === k);
    if (same) { for (const x of d) if (!same.do.some((y) => JSON.stringify(y) === JSON.stringify(x))) same.do.push(x); if (by === 'said' && same.by !== 'said') { same.by = by; same.at = at; } return same; }
    const r: Rule = { when, ...(iff ? { if: iff } : {}), do: d, at, by };
    this.t.rules.push(r);
    return r;
  }

  // ---- the sentence

  table(): Table {
    const { p, t } = this, fs = p.frames, life = [...p.loose, ...fs.flatMap((f) => [...f.obj, f.n, f.subj])].find((x): x is NP => !!x && x.unit === 'life' && x.n !== undefined);
    if (life) this.count('life', life.n!, life.at, 'said');
    const hits = fs.find((f) => f.v === 'touch' && f.how === 'if' && f.n?.unit === 'time' && f.then && (f.then.v === 'lose' || f.then.v === 'end') && !f.first);
    if (!life && hits) { this.count('life', hits.n!.n!, hits.n!.at, 'said'); this.told.add(hits); }
    this.player(fs);
    const me = this.me!;
    for (const g of p.genre) { const k = GENRE[g.word]; if (k === 'maze') t.place.push({ kind: 'maze', at: g.at, by: 'said' }); if (k === 'maze' && me.move === 'still') me.move = 'keys-xy'; if (k === 'jump') me.move = 'keys-jump'; }
    // Things in the order of the sentence, before what is done with them.
    const nps = fs.filter((f) => !f.bad || !f.subj || fs.some((g) => g !== f && !g.bad && [...g.obj, g.subj].includes(f.subj))).flatMap((f) => [f.subj, ...f.obj, f.to, f.off]).filter((x): x is NP => !!x && !!x.word && !x.unit && !AIR.has(x.word) && x.word !== 'self' && !(x.word in GENRE));
    for (const x of nps.sort((a, b) => a.at[0] - b.at[0])) if (!this.skip(x)) this.thing(x);
    for (const x of p.loose) if (x.word && !x.unit && !AIR.has(x.word) && !(x.word in GENRE) && x.word !== 'self' && !this.skip(x)) this.thing(x);
    const foe = (x: Thing): boolean => !!x.word && (FOE.has(x.word) || x.word.split(' ').some((w) => FOE.has(w))) && x !== me;
    for (const f of fs) { this.now = f; this.frame(f, foe); }
    this.now = undefined;
    this.implied(foe, fs);
    this.ends();
    this.moves();
    this.unread();
    // Which words each clause that came to something was made of: from its first part to its last.
    t.covers = fs.filter((f) => this.told.has(f) || ['fall', 'come', 'chase', 'roam', 'move', 'lit', 'bounce'].includes(f.v)).map((f) => {
      const parts = [f, f.subj, ...f.obj, f.to, f.off, f.n, f.then, f.then?.n, ...(f.then?.obj ?? [])].filter((x): x is Frame | NP => !!x).map((x) => x.at);
      return [Math.min(...parts.map((a) => a[0])), Math.max(...parts.map((a) => a[1]))] as At;
    });
    for (const g of p.genre) t.feel.push({ at: g.at });
    if (p.players) t.covers.push(p.players);
    // No rule said, nothing to move, or most of it not understood: not a game.
    const said = t.rules.some((r) => r.by === 'said'), n = this.p.words.filter((w) => !this.isFunction(w.low)).length;
    if (!said || (t.unread.length && t.unread.length / Math.max(1, n) > 0.5)) return { ...t, ok: false, things: [], place: [], counts: [], rules: [], feel: [] };
    t.things.sort((a, b) => (a.at?.[0] ?? 1e9) - (b.at?.[0] ?? 1e9));
    // Named in the order they are first said.
    const name = new Map<string, string>();
    let k = 0;
    for (const x of t.things) if (/^t\d/.test(x.id)) name.set(x.id, `t${++k}`);
    const re = (s: string | number | null): string | number | null => (typeof s === 'string' ? name.get(s) ?? s.replace(/(have:|to:)(t\d+)/, (_, a, b) => a + (name.get(b) ?? b)) : s);
    for (const x of t.things) { x.id = name.get(x.id) ?? x.id; x.move = re(x.move) as string; }
    for (const r of t.rules) { r.when = r.when.map(re); if (r.if) r.if = r.if.map(re); r.do = r.do.map((d) => d.map(re)); }
    for (const c of t.counts) c.id = re(c.id) as string;
    for (const x of t.place) if (x.of) x.of = re(x.of) as string;
    return t;
  }
  /** Words that name where it is, not a thing on the screen that acts. */
  private skip(x: NP): boolean {
    const last = x.word.split(' ').at(-1)!;
    if (RIVER.has(last)) { if (!this.t.place.some((q) => q.kind === 'river')) this.t.place.push({ kind: 'river', at: x.at, by: 'said' }); return true; }
    if (/^(player|person)$/.test(last) && this.p.players) return true;
    return /^(sunrise|dawn|morning|night|screen|sky|air|way|side|key|keyboard|end|bottom|top|ground|floor|space|해|아침|밤|새벽|하늘|화면|바닥|땅|끝|키|방향키|자기|몸|불)$/.test(last) && !(last === 'key' || last === '불' && FOE.has(x.word) && this.p.frames.some((f) => f.v === 'avoid' && f.obj.includes(x)));
  }

  /** Who the keys move: who does what a hand does; else what is steered; else nobody named (`me`). */
  private player(fs: Frame[]): void {
    const DOES = new Set(['take', 'shoot', 'break', 'push', 'repel', 'cover', 'avoid', 'cross', 'exit', 'open', 'survive', 'dig', 'climb', 'jump', 'guard', 'reach', 'miss']);
    const ok = (x?: NP): x is NP => !!x && !!x.word && !x.unit && !this.skip(x) && !AIR.has(x.word) && x.word !== 'self' && !(x.word in GENRE) && !RIVER.has(x.word);
    let pick: NP | undefined;
    for (const f of fs) if (!pick && f.v === 'move' && f.obj[0] && ok(f.obj[0]) && !/^(차선|lane)$/.test(f.obj[0].word)) pick = f.obj[0];
    for (const f of fs) if (!pick && f.v === 'bounce' && ok(f.off)) pick = f.off;
    for (const f of fs) if (!pick && f.v === 'chase' && ok(f.subj) && fs.some((g) => g !== f && g.v === 'chase' && g.obj.some((o) => o.word === f.subj!.word))) pick = f.subj;
    for (const f of fs) if (!pick && DOES.has(f.v) && !f.bad && ok(f.subj) && !(f.v === 'reach' && fs.some((g) => g.v === 'guard')) && !fs.some((g) => (g.v === 'come' || g.v === 'fall' || g.v === 'chase') && g.subj && g.subj.word === f.subj!.word)) pick = f.subj;
    if (!pick && this.p.head && ok(this.p.head) && !this.skip(this.p.head)) pick = this.p.head;
    if (!pick) for (const f of fs) if (!pick && (f.v === 'move' || f.v === 'grow' || f.v === 'roam') && !f.bad && ok(f.subj) && RIDE.has(f.subj.word)) pick = f.subj;
    if (!pick) pick = this.p.loose.find((x) => ok(x) && RIDE.has(x.word));
    if (pick) { this.me = this.thing(pick); this.me.who = 1; if (this.me.n === 'many') this.me.n = 1; } else this.me = this.fixed('me', 'still', 1);
    if (this.p.players) { const x = this.fixed('me2', 'still', 2); x.by = 'said'; x.at = this.p.players; if (!this.me.at) { this.me.at = this.p.players; this.me.by = 'said'; } }
  }

  /** What stops a sentence's clause from being a rule of its own: a time or an event it must come before. */
  private frame(f: Frame, foe: (x: Thing) => boolean): void {
    if (f.bad) return this.limit(f);
    const me = this.me!, at = f.at, o = f.obj.filter((x) => x.word && !x.unit && !AIR.has(x.word) && !(x.word in GENRE) && !this.skip(x)).map((x) => ({ np: x, t: this.thing(x) }));
    const s = f.subj && f.subj.word && !f.subj.unit && !AIR.has(f.subj.word) && !this.skip(f.subj) ? this.thing(f.subj) : undefined, two = !!this.p.players;
    const hurt = (): Do[] => (this.t.counts.some((c) => c.id === 'life') ? [['add', 'life', -1]] : [['lose']]);
    const out = (g?: Frame): Do[] | undefined => {
      if (!g) return undefined;
      this.told.add(g);
      if (g.v === 'win') return [two ? ['win', 1] : ['win']];
      if (g.v === 'lose') { if (g.n?.unit === 'life') { this.count('life', null); return [['add', 'life', -(g.n.n ?? 1)]]; } if (g.n?.unit === 'point') return [['add', this.count('score'), -(g.n.n ?? 1)]]; return [['lose']]; }
      if (g.v === 'end') return [['lose']];
      if (g.v === 'cost') return [['add', g.n?.unit === 'life' ? this.count('life', null) : this.count('score'), -(g.n?.n ?? 1)]];
      if (g.v === 'gain') return [['add', this.count('score'), g.n?.n ?? 1]];
      if (g.v === 'grow') return [['grow', (g.subj ? this.thing(g.subj) : me).id]];
      if (g.v === 'faster') return [['faster', (g.subj && !this.skip(g.subj) ? this.thing(g.subj) : me).id]];
      if (g.v === 'open' && g.obj[0]) return [['open', this.thing(g.obj[0]).id]];
      return undefined;
    };
    const then = out(f.then), ends = then?.find((d) => d[0] === 'win' || d[0] === 'lose');
    const all = f.obj.some((x) => x.every) || f.subj?.every;
    // A number and an end: so many caught, missed, seconds, points.
    const n = f.n?.n ?? f.obj.find((x) => x.unit)?.n;
    switch (f.v) {
      case 'fall': const into = f.to ?? f.obj[0]; if (then && f.how === 'if' && !into && (!s || s === me)) { this.rule(['leave', me.id, 'bottom'], then, at); break; } if ((f.not || f.how === 'if') && into && !this.skip(into) && (!s || s === me)) { this.rule(['touch', me.id, this.thing(into).id], then ?? hurt(), at); break; } if (s && s !== me) { s.move = 'down'; if (s.n === 1) s.n = 'many'; if (!this.t.place.some((q) => q.kind === 'from-top' && q.of === s.id)) this.t.place.push({ kind: 'from-top', at, by: 'said', of: s.id }); if (f.how === 'if' && then) this.rule(['leave', s.id, 'bottom'], then, at); } break;
      case 'drop': if (f.to && !this.skip(f.to) && this.p.frames.some((g) => g.v === 'take')) { this.rule(['touch', me.id, this.thing(f.to).id], then ?? [['win']], at, 'said', this.enough(f)); break; } if (s && s !== me) { for (const x of o) { x.t.move = 'down'; x.t.n = 'many'; } } else for (const x of o) if (then) this.rule(['leave', x.t.id, 'bottom'], then, at); break;
      case 'come': case 'chase': if (f.v === 'chase' && s === me) { for (const x of o) this.rule(['touch', me.id, x.t.id], [['gone', x.t.id], ['add', this.count('score'), 1]], at); break; } if (s && s !== me) {
        const guarded = this.p.frames.find((g) => g.v === 'guard')?.obj[0], to = f.to && !this.skip(f.to) ? this.thing(f.to) : guarded ? this.thing(guarded) : me;
        s.move = f.from === 'top' ? 'down' : f.from === 'bottom' ? 'up' : `to:${to.id}`; if (s.n === 1) s.n = 'many';
        if (f.from === 'sides' || f.from === 'top') this.t.place.push({ kind: `from-${f.from}`, at, by: 'said', of: s.id });
        this.foes.add(s.id);
      } break;
      case 'roam': if (s && s !== me) s.move = 'roam'; break;
      case 'lit': break;
      case 'take': {
        if (f.not) { for (const x of o) this.rule(['touch', me.id, x.t.id], hurt(), at); break; }
        if (n !== undefined && o.length && f.how === 'if') { this.rule(['touch', me.id, o[0].t.id], [['gone', o[0].t.id], ['add', this.count('score'), 1]], at); this.rule(['count', 'score', '>=', n], then ?? [['win']], at); break; }
        const by = s && s !== me && !foe(s) ? s : me;
        if (!o.length && f.n?.unit === 'point' && n !== undefined) { this.rule(['count', this.count('score'), '>=', n], then ?? [['win']], f.n.at); break; }
        // "find the exit", "get to the flag": a place is reached, not taken.
        if (o.length === 1 && GOAL.has(o[0].t.word!) && !/^(treasure|보물|flag|깃발)$/.test(o[0].t.word!)) { this.rule(['touch', me.id, o[0].t.id], then ?? [['win']], at, 'said', this.enough(f)); break; }
        // "pollen from ten flowers": what is touched is where it comes from.
        if (f.to && f.prep === 'from' && o.length && !this.skip(f.to)) { const src = this.thing(f.to); this.rule(['touch', me.id, src.id], [['add', this.count('score'), 1]], at); t2drop(this.t, o[0].t); break; }
        for (const x of o) {
          if (s && s !== me && foe(s)) { this.rule(['touch', s.id, x.t.id], then ?? hurt(), at); continue; }
          const key = /^(key|열쇠)$/.test(x.t.word!.split(' ').at(-1)!);
          const bad = then?.some((d) => d[0] === 'lose'), got: Do[] = bad ? [] : [['gone', x.t.id], ['add', key ? this.count(`have:${x.t.id}`) : this.count('score'), 1]];
          if (!bad) this.rule(['touch', by.id, x.t.id], then && !ends ? [...got, ...then] : got, at);
          const num = typeof x.t.n === 'number' && x.t.n > 1 ? x.t.n : undefined;
          const tally = key ? `have:${x.t.id}` : 'score', more = this.p.frames.slice(this.p.frames.indexOf(f) + 1).some((g) => ['reach', 'exit', 'open', 'climb', 'move'].includes(g.v) && !g.bad || g.v === 'take' && g.obj.some((y) => GOAL.has(y.word)));
          if (ends) this.rule(num ? ['count', tally, '>=', num] : all ? ['none', x.t.id] : ['touch', by.id, x.t.id], num || all || !foe(x.t) ? then! : then!, f.then!.at);
          else if (x.np.every && !more) this.rule(['none', x.t.id], [['win']], at);
          else if (num && !more && !this.p.frames.some((g) => g.v === 'win' || g.v === 'survive')) this.rule(['count', tally, '>=', num], [['win']], at, 'implied');
        }
        if (!o.length && then && n !== undefined) this.rule(['count', this.count('score'), '>=', n], then, at);
        break;
      }
      case 'shoot': {
        this.fixed('shot', 'up').n = 'many';
        this.rule(['key', 'shoot'], [['make', 'shot']], at);
        // 총을 쏴서, throw snowballs: what is shot is the shot itself.
        const arms = o.filter((x) => SHOT.has(x.t.word!) && !foe(x.t) || /^(총|gun|총알|화살|arrow|bullet)$/.test(x.t.word!));
        for (const x of arms) { const sh = this.t.things.find((q) => q.id === 'shot')!; sh.at = x.t.at; sh.by = 'said'; this.t.things = this.t.things.filter((q) => q !== x.t); }
        if (two && !o.some((x) => !arms.includes(x))) { this.rule(['touch', 'shot', 'me2'], [['gone', 'shot'], ['add', this.count('score@1'), 1]], at, 'implied'); this.rule(['touch', 'shot', me.id], [['gone', 'shot'], ['add', this.count('score@2'), 1]], at, 'implied'); }
        else if (!o.some((x) => !arms.includes(x))) for (const x of this.t.things) if (x !== me && (foe(x) || this.foes.has(x.id))) this.rule(['touch', 'shot', x.id], [['gone', 'shot'], ['gone', x.id]], at, 'implied');
        for (const x of o) if (!arms.includes(x)) { this.rule(['touch', 'shot', x.t.id], [['gone', 'shot'], ['gone', x.t.id], ...(then && !ends ? then : [])], at); if (all) this.rule(['none', x.t.id], then ?? [['win']], at); if (x.t.move === 'still' && foe(x.t)) this.foes.add(x.t.id); }
        break;
      }
      case 'break': {
        const shot = this.t.things.find((x) => x.id === 'shot'), ball = this.t.things.find((x) => /^(ball|공|puck|퍽)$/.test(x.word ?? '')), tool = f.off && !this.skip(f.off) ? this.thing(f.off) : ball ?? shot ?? (s && s !== me ? s : me);
        if (tool !== me && tool.id !== 'shot' && /^(ball|공)$/.test(tool.word ?? '') && tool.move === 'still') { tool.move = 'bounce'; tool.n = 1; this.rule(['touch', tool.id, me.id], [['push', tool.id]], tool.at, 'implied'); }
        for (const x of o) if (x.t !== tool) { if (all) x.t.n = 'many'; this.rule(['touch', tool.id, x.t.id], [...(tool.id === 'shot' ? [['gone', 'shot'] as Do] : []), ['gone', x.t.id]], at); if (all || ends) this.rule(['none', x.t.id], then ?? [['win']], at); }
        break;
      }
      case 'push': case 'repel': {
        if (two && o.length === 1 && /^(puck|ball|퍽|공)$/.test(o[0].t.word!)) { o[0].t.move = 'bounce'; for (const q of [me.id, 'me2']) this.rule(['touch', q, o[0].t.id], [['push', o[0].t.id]], at); break; }
        const to = this.t.things.find((x) => x.word && this.p.frames.some((g) => g.v === 'cover' || g.v === 'push') && x !== me && GOAL.has(x.word));
        for (const x of o.length ? o.map((y) => y.t) : s && s !== me ? [s] : []) { this.rule(['touch', me.id, x.id], [['push', x.id]], at); if (x.n === 1 && f.v === 'repel') x.n = 'many'; if (f.v === 'push' && f.to && !this.skip(f.to)) this.rule(['cover', x.id, this.thing(f.to).id], then ?? [['win']], at); else if (then && to) this.rule(['cover', x.id, to.id], then, at); }
        break;
      }
      case 'cover': {
        const box = this.p.frames.filter((g) => g.v === 'push').flatMap((g) => g.obj)[0], a = box ? this.thing(box) : s && s !== me ? s : me;
        for (const x of o) if (x.t !== a) { if (x.t.n === 1 && all) x.t.n = 'many'; if (a.n === 1 && x.t.n !== 1) a.n = 'many'; this.rule(['cover', a.id, x.t.id], then ?? [['win']], at); }
        break;
      }
      case 'press': {
        const box = this.p.frames.filter((g) => g.v === 'push').flatMap((g) => g.obj)[0];
        const opened = this.p.frames.find((g) => g.v === 'open'), what = opened && (opened.subj ?? opened.obj[0]);
        for (const x of o) this.rule(box ? ['cover', this.thing(box).id, x.t.id] : ['touch', me.id, x.t.id], then && f.then!.v !== 'open' ? then : what && !this.skip(what) ? [['open', this.thing(what).id]] : [['win']], at);
        if (opened) this.told.add(opened);
        break;
      }
      case 'avoid': if (f.n?.unit === 'second') { this.spent.add(f.n); this.rule(['after', f.n.n!], then ?? [['win']], f.n.at); } for (const x of o.length ? o.map((y) => y.t) : f.to ? [this.thing(f.to)] : []) if (x !== me) { this.foes.add(x.id); this.rule(['touch', me.id, x.id], hurt(), at); } break;
      case 'touch': {
        if (hitsLife(f) && this.t.counts.some((c) => c.id === 'life')) { for (const x of this.t.things) if (x !== me && (foe(x) || this.foes.has(x.id))) { const r = this.t.rules.find((q) => q.when[0] === 'touch' && q.when.includes(x.id) && q.when.includes(me.id)); if (r) r.do = [['add', 'life', -1]]; else this.rule(['touch', me.id, x.id], [['add', 'life', -1]], at); } if (!this.t.rules.some((q) => q.do.some((d) => d[0] === 'add' && d[1] === 'life'))) for (const x of this.t.things) if (x !== me && x.who === 0 && !['still', 'bounce'].includes(x.move) && !this.t.rules.some((q) => q.when.includes(x.id))) { this.foes.add(x.id); this.rule(['touch', me.id, x.id], [['add', 'life', -1]], at); } if (!f.to && !o.length) break; }
        if (two && f.n && then && !o.length) { this.rule(['count', this.count('score@1'), '>=', n!], [['win', 1]], at); this.rule(['count', this.count('score@2'), '>=', n!], [['win', 2]], at); break; }
        const a = s ?? me, list = o.length ? o.map((x) => x.t) : f.to ? [f.to.word === 'self' ? me : this.thing(f.to)] : [];
        for (const x of list) {
          if (x === a && x === me) { this.rule(['touch-self', me.id], then ?? hurt(), at); continue; }
          if (f.not) { this.rule(['touch', a.id, x.id], hurt(), at); continue; }
          const mine = x === me ? [me.id, a.id] : [a.id, x.id];
          if (then && hitsLife(f)) { this.rule(['touch', ...mine], [['add', 'life', -1]], at); continue; }
          if (then) this.rule(n !== undefined && f.n!.unit === 'time' ? ['count', this.count('miss'), '>=', n] : ['touch', ...mine], n !== undefined && f.n!.unit === 'time' ? then : then, at);
          if (n !== undefined && f.n!.unit === 'time' && !hitsLife(f)) this.rule(['touch', ...mine], [['add', 'miss', 1]], at);
          if (!then && (foe(x) || foe(a))) this.rule(['touch', ...mine], hurt(), at);
        }
        if (!list.length && s && s !== me && then) this.rule(['touch', me.id, s.id], then, at);
        break;
      }
      case 'reach': case 'exit': case 'cross': case 'climb': {
        if (f.v === 'cross') {
          const lanes = f.n?.unit === 'lane' ? f.n : undefined, cars = f.obj.concat(f.to ? [f.to] : []).filter((x) => x.word && !x.unit);
          if (lanes) this.t.place.push({ kind: 'lanes', at: lanes.at, by: 'said', n: lanes.n });
          for (const x of cars) if (!this.skip(x)) { const c = this.thing(x); if (/^(road|street|highway|도로|길|찻길|차도)$/.test(c.word!)) continue; c.move = 'across'; c.n = 'many'; this.foes.add(c.id); }
          break;
        }
        if (n !== undefined && !o.length && !(f.to && f.to.word)) { if (f.n!.unit === 'second') this.rule(['after', n], then ?? [['win']], at); else this.rule(['count', this.count(two ? 'score@1' : 'score'), '>=', n], then ?? [['win']], at); break; }
        if (f.subj && s && s !== me && !f.to && !o.length) break;
        // Up a tree, through a door that is no goal: a way it goes, not an end.
        if (f.v === 'climb' && o.length && !then && !GOAL.has(o[0].t.word!)) { this.t.feel.push({ at: o[0].t.at! }); t2drop(this.t, o[0].t); this.told.add(f); me.move = 'keys-xy'; break; }
        const goal = o[0]?.t ?? (f.to && f.to.word && !this.skip(f.to) ? this.thing(f.to) : undefined);
        if (f.v === 'exit' && goal && this.foes.has(goal.id)) { this.fixed('exit'); this.rule(['touch', me.id, 'exit'], then ?? [['win']], at); }
        else if (goal && goal !== me) { if (s && s !== me) { this.rule(['touch', s.id, goal.id], then ?? hurt(), at); } else this.rule(['touch', me.id, goal.id], then ?? [['win']], at, 'said', this.enough(f)); }
        else if (!(f.v === 'climb' && !f.back)) { this.fixed(f.v === 'climb' ? 'start' : 'exit'); const gems = this.p.frames.some((g) => (g.v === 'dig' || g.v === 'take') && (g.to || g.obj.length)); this.rule(['touch', me.id, f.v === 'climb' ? 'start' : 'exit'], then ?? [['win']], at, 'said', f.back && gems ? ['count', 'score', '>=', 1] : undefined); }
        break;
      }
      case 'open': if (this.told.has(f) || this.p.frames.some((g) => g.then === f && g.v !== 'take')) break; if (!o.length && s && s !== me) o.push({ np: f.subj!, t: s }); for (const x of o) {
        const key = this.t.things.find((q) => /(key|열쇠)$/.test(q.word ?? ''));
        if (key) { this.count(`have:${key.id}`); this.rule(['touch', me.id, x.t.id], [['open', x.t.id]], at, 'said', ['count', `have:${key.id}`, '>=', 1]); } else this.rule(['touch', me.id, x.t.id], then ?? [['open', x.t.id]], at);
      } break;
      case 'survive': this.rule(['after', n ?? null], then && then[0][0] === 'win' ? then : [['win']], at, n === undefined ? 'said' : 'said'); break;
      case 'miss': {
        const what = o[0]?.t ?? this.t.things.find((x) => x.move === 'down' || x.move === 'up' && x.id !== 'shot') ?? this.t.things.find((x) => x !== me);
        if (!what) break;
        const lives = this.t.counts.some((c) => c.id === 'life');
        this.rule(['leave', what.id, what.move === 'up' ? 'top' : 'bottom'], n === undefined && ends ? then! : lives ? [['add', 'life', -1]] : [['add', this.count('miss'), 1]], at);
        if (n !== undefined && then && !lives) this.rule(['count', 'miss', '>=', n], then, f.n ? [f.n.at[0], f.then!.at[1]] : at);
        break;
      }
      case 'grow': case 'faster': case 'slower': {
        const x = s ?? (f.v === 'faster' ? undefined : me), river = f.subj && this.skip(f.subj);
        if (this.p.frames.some((g) => g.then === f)) break;
        if (f.v !== 'slower') this.rule(['every', f.n?.unit === 'second' ? f.n.n! : null], [[f.v, x ? x.id : river ? 'river' : me.id]], at);
        break;
      }
      case 'bounce': {
        if (f.n?.unit === 'second') this.rule(['after', f.n.n!], [['win']], f.n.at);
        const ball = o[0]?.t ?? (s !== me ? s : undefined);
        if (ball) { ball.move = 'bounce'; if (me !== ball) this.rule(['touch', ball.id, me.id], [['push', ball.id]], at); if (two) this.rule(['touch', ball.id, 'me2'], [['push', ball.id]], at); }
        break;
      }
      case 'dig': this.fixed('soil').n = 'many'; this.rule(['touch', me.id, 'soil'], [['gone', 'soil']], at); this.t.place.push({ kind: 'under', at, by: 'implied' }); for (const x of [...o.map((y) => y.t), ...(f.to && !this.skip(f.to) ? [this.thing(f.to)] : [])]) if (x !== me) this.rule(['touch', me.id, x.id], [['gone', x.id], ['add', this.count('score'), 1]], at); break;
      case 'guard': if (this.p.frames.some((g) => g.v === 'push' && g.obj.length) && !this.p.frames.some((g) => g.v === 'come') && o.length) { const box = this.thing(this.p.frames.find((g) => g.v === 'push')!.obj[0] ?? o[0].np); for (const x of o) if (x.t !== box) { if (all) { x.t.n = 'many'; box.n = 'many'; } this.rule(['cover', box.id, x.t.id], then ?? [['win']], at); } break; }
        for (const x of [...o]) if (foe(x.t) || SHOT.has(x.t.word!)) { this.rule(['touch', me.id, x.t.id], [['gone', x.t.id]], at); o.splice(o.indexOf(x), 1); }
        if (f.n?.unit === 'second') this.rule(['after', f.n.n!], [['win']], f.n.at);
        for (const x of o) {
        for (const g of this.t.things) if (g !== me && g !== x.t && (g.move.startsWith('to:') || this.foes.has(g.id)) && !this.p.frames.some((q) => q.v === 'come' && q.subj?.word === g.word)) this.rule(['touch', g.id, x.t.id], hurt(), at, 'implied'); x.t.move = 'still'; for (const g of this.p.frames) if ((g.v === 'come' || g.v === 'push' || g.v === 'repel') && g.subj && !this.skip(g.subj)) this.rule(['touch', this.thing(g.subj).id, x.t.id], hurt(), at, 'implied'); } break;
      case 'cost': if (s && s !== me) this.rule(['touch', me.id, s.id], [['gone', s.id], ['add', f.n?.unit === 'life' ? this.count('life', null) : this.count('score'), -(f.n?.n ?? 1)]], at); else if (f.n?.unit === 'life') for (const x of o) this.rule(['touch', me.id, x.t.id], [['add', this.count('life', null), -1]], at); break;
      case 'gain': if (f.first && n !== undefined && !two && !then) { this.rule(['count', this.count('score'), '>=', n], [['win']], at); break; } if (n !== undefined && !ends && this.p.frames.some((g) => g.v === 'win')) { this.rule(['count', this.count(two ? 'score@1' : 'score'), '>=', n], [two ? ['win', 1] : ['win']], at); if (two) this.rule(['count', this.count('score@2'), '>=', n], [['win', 2]], at); break; } if (n !== undefined && ends) this.rule(['count', this.count(two ? 'score@1' : 'score'), '>=', n], then!, at); if (n !== undefined && ends && two) this.rule(['count', this.count('score@2'), '>=', n], [['win', 2]], at); break;
      case 'win': if (n !== undefined && !this.p.frames.some((g) => g.then === f)) { this.rule(['count', this.count(two ? 'score@1' : 'score'), '>=', n], [two ? ['win', 1] : ['win']], at); if (two) this.rule(['count', this.count('score@2'), '>=', n], [['win', 2]], at); } break;
      case 'runout': if (f.subj && AIR.has(f.subj.word)) { this.count('air', null, f.subj.at, 'said'); this.rule(['every', null], [['add', 'air', -1]], f.subj.at); this.rule(['count', 'air', '<=', 0], [['lose']], at); } break;
      case 'end': if (f.how === 'until') this.rule(['after', null], [['win']], f.subj?.at ?? at); break;
      case 'jump': me.move = 'keys-jump'; if (/^(between|onto|on|from|across)$/.test(f.prep ?? '')) break; for (const x of [...o, ...(f.to && !this.skip(f.to) ? [{ np: f.to, t: this.thing(f.to) }] : [])]) if (x.t !== me) { this.foes.add(x.t.id); this.rule(['touch', me.id, x.t.id], hurt(), at, 'implied'); } break;
      case 'start': if (f.how === 'until') this.rule(['after', null], [['win']], at); break;
      case 'move': case 'be': {
        for (const x of [...o.map((y) => y.t), ...(f.to && !this.skip(f.to) ? [this.thing(f.to)] : [])]) {
          if (x === me) continue;
          if (/^(차선|lane)$/.test(x.word!)) { this.t.place.push({ kind: 'lanes', at: x.at, by: 'said' }); this.t.things = this.t.things.filter((q) => q !== x); this.told.add(f); continue; }
          if (f.among === 'between' || f.among === 'past' || f.among === 'around') { this.foes.add(x.id); this.told.add(f); }
          else if (f.among === 'through') this.rule(['touch', me.id, x.id], [['add', this.count('score'), 1]], at);
          else if (two && (GOAL.has(x.word!) || /line|finish/.test(x.word!))) { this.rule(['touch', me.id, x.id], [['win', 1]], at); this.rule(['touch', 'me2', x.id], [['win', 2]], at); }
          else if (f.back || f.to?.word === 'home' || GOAL.has(x.word!)) this.rule(['touch', me.id, x.id], then ?? [['win']], at, 'said', this.enough(f));
        }
        break;
      }
      case 'lose': if (n !== undefined && f.n!.unit === 'life' && s && s !== me) this.rule(['touch', me.id, s.id], [['add', this.count('life', null), -1]], at); break;
    }
  }

  private spent = new Set<NP>();
  /** What had to be gathered first: so many, when a number was said before. */
  private enough(f: Frame): When | undefined {
    const g = this.p.frames.slice(0, this.p.frames.indexOf(f)).reverse().find((x) => x.v === 'take' && (x.obj.some((o) => (o.n ?? 0) > 1 || o.every) || (x.to?.n ?? 0) > 1)) ?? this.p.frames.slice(0, this.p.frames.indexOf(f)).reverse().find((x) => x.v === 'take' && x.how === 'said' && x.obj.length && !x.not && !x.obj.some((o) => GOAL.has(o.word) && !/^(treasure|보물)$/.test(o.word)));
    if (!g) return undefined;
    const x = g.obj.find((o) => (o.n ?? 0) > 1 || o.every) ?? g.obj[0] ?? g.to!, t = this.thing(x), have = this.t.counts.find((c) => c.id === `have:${t.id}`);
    return ['count', have ? have.id : this.count('score'), '>=', x.n ?? 1];
  }
  /** "before the rain starts", "before they reach the ground": time's end, or a thing getting where it must not. */
  private limit(f: Frame): void {
    const lives = this.t.counts.some((c) => c.id === 'life'), hurt: Do[] = lives ? [['add', 'life', -1]] : [['lose']];
    if (f.v === 'runout' && f.subj && AIR.has(f.subj.word)) { this.count('air', null, f.subj.at, 'said'); this.rule(['every', null], [['add', 'air', -1]], f.subj.at); this.rule(['count', 'air', '<=', 0], [['lose']], f.at); return; }
    const s = f.subj && !this.skip(f.subj) ? this.t.things.find((x) => x.word === f.subj!.word) : undefined;
    if (s && s !== this.me && (this.p.frames.some((g) => g !== f && [...g.obj, g.subj].includes(f.subj)))) {
      const to = f.obj[0] ?? f.to;
      if (to && !this.skip(to) && to.word !== f.subj!.word) this.rule(['touch', s.id, this.thing(to).id], hurt, f.at);
      else { if (s.move === 'still') s.move = f.v === 'roam' || f.from === 'up' ? 'up' : 'down'; const counted = this.p.frames.some((g) => g.v === 'miss' && g.n); this.rule(['leave', s.id, s.move === 'up' ? 'top' : 'bottom'], counted ? [['add', this.count('miss'), 1]] : hurt, f.at); }
      return;
    }
    if (f.n?.unit === 'second') { this.rule(['after', f.n.n!], [['lose']], f.n.at); return; }
    this.rule(['after', null], [['lose']], f.subj ? [f.subj.at[0], Math.max(f.at[1], f.subj.at[1])] : f.at);
  }

  // ---- what the words bring with them

  private implied(foe: (x: Thing) => boolean, fs: Frame[]): void {
    const { t } = this, me = this.me!, two = !!this.p.players, lives = t.counts.find((c) => c.id === 'life');
    const hit = (a: string, x: string): Rule | undefined => t.rules.find((r) => r.when[0] === 'touch' && ((r.when[1] === a && r.when[2] === x) || (r.when[1] === x && r.when[2] === a)));
    const hurts: Do[] = lives ? [['add', 'life', -1]] : [['lose']];
    for (const x of t.things) if (x !== me && x.who === 0 && (foe(x) || this.foes.has(x.id)) && !hit(me.id, x.id) && !t.rules.some((r) => r.when[0] === 'touch' && r.do.some((d) => d[0] === 'push' && d[1] === x.id)) && !fs.some((f) => f.v === 'take' && f.obj.some((o) => o.word === x.word))) this.rule(['touch', me.id, x.id], hurts, x.at, 'implied');
    if (lives) this.rule(['count', 'life', '<=', 0], [['lose']], lives.at ?? null, 'implied');
    const ball = t.things.find((x) => x.move === 'bounce');
    if (ball && two) { this.count('score@1'); this.count('score@2'); this.rule(['leave', ball.id, 'left'], [['add', 'score@2', 1]], ball.at, 'implied'); this.rule(['leave', ball.id, 'right'], [['add', 'score@1', 1]], ball.at, 'implied'); }
    else if (ball && me !== ball && !t.rules.some((r) => r.when[0] === 'leave')) this.rule(['leave', ball.id, 'bottom'], hurts, ball.at, 'implied');
    for (const r of [...t.rules]) for (const d of r.do) if (d[0] === 'open') { const has = t.rules.find((x) => x.when[0] === 'touch' && x.when[2] === d[1] && !x.if); if (!has && r.if) this.rule(['touch', me.id, d[1]], [['block', d[1]]], r.at, 'implied', [r.if[0], r.if[1], '<', r.if[3]]); }
    if (two && !t.rules.some((r) => r.do.some((d) => d[0] === 'win' && d[1] === 2))) for (const r of [...t.rules]) if (r.when[0] === 'count' && r.when[1] === 'score@1') this.rule(['count', 'score@2', ...r.when.slice(2)], [['win', 2]], r.at, r.by);
  }
  private ends(): void {
    const { t } = this, has = (k: string): boolean => t.rules.some((r) => r.do.some((d) => d[0] === k)), two = !!this.p.players;
    if (!has('win')) this.rule(['count', this.count('score'), '>=', null], [['win']], null, 'open');
    if (!has('lose') && !two && !t.noLose) this.rule(['after', null], [['lose']], null, 'open');
  }
  /** How each moves, from what the rules ask of it. */
  private moves(): void {
    const { t } = this, me = this.me!, f = (v: string): boolean => this.p.frames.some((x) => x.v === v);
    if (me.move === 'still') me.move = t.place.some((q) => q.kind === 'maze') || f('dig') || f('cross') || f('guard') || f('avoid') || f('open') ? 'keys-xy' : f('push') && f('cover') ? 'keys-step' : t.rules.some((r) => r.when[0] === 'touch-self') ? 'keys-turn' : t.things.some((x) => x.move === 'down' || x.move === 'bounce') || t.place.some((q) => q.kind === 'river') ? 'keys-x' : 'keys-xy';
    if (this.p.players) { me.move = 'keys-y'; const o = t.things.find((x) => x.id === 'me2'); if (o) o.move = 'keys-y'; }
    if (t.rules.some((r) => r.when[0] === 'touch-self')) me.move = 'keys-turn';
  }

  // ---- what was not understood

  private isFunction(w: string): boolean {
    if (this.p.lang === 'en') return FW.en.words.includes(w);
    if (FW.ko.words.includes(w)) return true;
    let x = w;
    for (;;) { const j = FW.ko.particles.filter((k) => x.endsWith(k) && x.length - k.length >= 2).sort((a, b) => b.length - a.length)[0]; if (!j) break; x = x.slice(0, -j.length); if (FW.ko.words.includes(x)) return true; }
    return false;
  }
  private unread(): void {
    const { p, t } = this, spans = [...t.things, ...t.place, ...t.counts, ...t.rules].map((x) => x.at).filter((x): x is At => !!x);
    p.words.forEach((w, i) => { if (!p.used.has(i) && !this.isFunction(w.low) && !MOOD.has(w.low) && !spans.some(([a, b]) => a < w.e && w.s < b)) t.unread.push({ at: [w.s, w.e], why: 'word' }); });
    // A verb that was heard and made no rule, movement or place: known, and not written down.
    for (const f of p.frames) {
      if (['be', 'move', 'lit', 'win', 'lose', 'end', 'grow', 'cost', 'gain', 'faster', 'climb', 'roam', 'jump', 'dig'].includes(f.v)) continue;
      const told = this.told.has(f) || f.v === 'cross' || spans.some(([a, b]) => a < f.at[1] && f.at[0] < b) || (f.v === 'take' && f.obj.length) || (f.v === 'come' && f.subj) || (f.v === 'chase' && f.subj) || f.v === 'fall';
      if (!told) t.unread.push({ at: f.at, why: 'rule' });
    }
    // "If … then …" that made no rule: the half that says what follows must not be lost quietly.
    for (const f of p.frames) if (f.then && !this.told.has(f) && !t.unread.some((u) => u.at[0] < f.at[1] && f.at[0] < u.at[1])) t.unread.push({ at: f.at, why: 'rule' });
    if (p.frames.some((f) => f.v === 'slower')) for (const f of p.frames) if (f.v === 'slower') t.unread.push({ at: f.at, why: 'rule' });
    // A thing that does nothing and that nothing is done to; a number that came to nothing.
    const at = (a: At, why: 'rule'): void => { if (!t.unread.some((u) => u.at[0] < a[1] && a[0] < u.at[1])) t.unread.push({ at: a, why }); };
    const inRules = JSON.stringify(t.rules.map((r) => [r.when, r.if, r.do])) + JSON.stringify(t.place.map((q) => q.of)) + JSON.stringify(t.things.map((x) => x.move));
    for (const x of t.things) if (x.at && x !== this.me && x.who === 0 && !inRules.includes(`${x.id}"`)) at(x.at, 'rule');
    const nums = JSON.stringify([t.rules, t.things.map((x) => x.n), t.place, t.counts.map((c) => c.start)]);
    for (const f of p.frames) for (const q of [f.n, ...f.obj, f.to]) if (q?.n !== undefined && q.n > 1 && !new RegExp(`[^0-9@]-?${q.n}[^0-9]`).test(nums)) at(q.at, 'rule');
    for (const q of p.loose) if (q.n !== undefined && q.n > 1 && !new RegExp(`[^0-9@]-?${q.n}[^0-9]`).test(nums)) at(q.at, 'rule');
    for (const q of p.loose) if (q.word && !q.unit && q.word !== 'self' && !t.things.some((x) => x.word === q.word) && !(q.word in GENRE) && !RIVER.has(q.word) && !SETTING.has(q.word)) at(q.at, 'rule');
    t.unread.sort((a, b) => a.at[0] - b.at[0]);
  }
}
const t2drop = (t: Table, x: Thing): void => { t.things = t.things.filter((q) => q !== x); };
const hitsLife = (f: Frame): boolean => f.v === 'touch' && f.how === 'if' && f.n?.unit === 'time' && !!f.then && (f.then.v === 'lose' || f.then.v === 'end');
/** More than one: an English plural; Korean says it by 들 or not at all. */
function plural(text: string, n: NP, lang: 'ko' | 'en'): boolean {
  const w = text.slice(n.at[0], n.at[1]).toLowerCase().split(' ').at(-1)!;
  if (n.every) return true;
  if (lang === 'ko') return /들/.test(text.slice(n.at[0], n.at[1] + 1));
  return /^(traffic|sheep|fish|people|men|mice)$/.test(w) || (/s$/.test(w) && !/(ss|us|is)$/.test(w));
}

/** The table as lines a person or an agent can read. */
export function show(t: Table): string {
  const at = (a: At | null | undefined): string => (a ? `"${t.text.slice(a[0], a[1])}"` : '-'), out: string[] = [];
  if (!t.ok) return `not a game: ${t.unread.map((u) => at(u.at)).join(' ')}`;
  for (const x of t.things) out.push(`  ${x.id.padEnd(5)} ${at(x.at)} n=${x.n} who=${x.who} ${x.move}${x.look ? ` ${x.look.color}` : ''}${x.speed ? ` x${x.speed}` : ''} (${x.by})`);
  if (t.place.length) out.push(`  place ${t.place.map((p) => `${p.kind}${p.n ? ` ${p.n}` : ''}${p.of ? ` of ${p.of}` : ''}`).join(', ')}`);
  if (t.counts.length) out.push(`  counts ${t.counts.map((c) => `${c.id}=${c.start}`).join(' ')}`);
  for (const r of t.rules) out.push(`  ${r.when.join(' ')}${r.if ? ` if ${r.if.join(' ')}` : ''} -> ${r.do.map((d) => d.join(' ')).join(', ')}  ${at(r.at)} (${r.by})`);
  if (t.unread.length) out.push(`  UNREAD ${t.unread.map((u) => `${at(u.at)}:${u.why}`).join(' ')}`);
  return out.join('\n');
}
if (process.argv[1]?.endsWith('read.ts')) for (const l of readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean)) console.log(`${l}\n${show(read(l))}\n`);
