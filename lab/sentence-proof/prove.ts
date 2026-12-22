// A sentence and the game made from it, to two words that are never mixed:
//   by the rules       every rule handed over was seen on the screen, the game can be won and lost
//   by the sentence    this side's own reading left no word out, and each line of it was seen too
// Each is pass, open or fail. A game that is only "by the rules" has not been shown to be what was asked.
//   node lab/sentence-proof/prove.ts GAMEDIR ["the sentence"]
// GAMEDIR holds the game, about.json (look, says, keys), table.json (the rules as handed over) and
// STEM.win.input, STEM.lose.input.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game } from '../../src/prove.ts';
import { against, claims, keyClaims, uncovered, verdict } from './claims.ts';
import type { Claim } from './claims.ts';
import { film, trace } from './play.ts';
import type { Film, Trace } from './play.ts';
import { read } from './reading/read.ts';
import type { At, Handed, KeyAct, Rule, Table, Thing } from './table.ts';
import { isFunction } from './words.ts';

interface About { look: { id?: string; at: At | null; word: string; color?: string; shape?: string; image?: string }[]; says: { counts: Record<string, string>; win?: string; lose?: string; [k: string]: unknown }; keys: { who: 1 | 2; key: string; does: string }[] }
const BROWSER: Record<string, string> = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', a: ' ', space: ' ', b: 'x', enter: 'Enter', escape: 'Escape' };

/** A recorded input, as the keys a person would press. */
function keysOf(file: string, hz = 60): KeyAct[] {
  const out: KeyAct[] = [];
  if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) { const m = /^(\d+) (\S+) (down|up)/.exec(l); if (m) out.push({ ms: (+m[1] * 1000) / hz, key: BROWSER[m[2]] ?? m[2], down: m[3] === 'down' }); }
  return out;
}
const meet = (a?: At | null, b?: At | null): boolean => !!a && !!b && a[0] < b[1] && b[0] < a[1];

/** The maker's hand-over in the names of `t`: things are the same when they are said at the same place in the sentence. */
function handed(a: About, t: Table, win: KeyAct[], lose: KeyAct[]): Handed {
  const nameless = t.things.filter((x) => !x.at), rest = a.look.filter((l) => !l.at), look: Handed['look'] = [];
  const put = (x: Thing, l: About['look'][number]): void => void look.push({ id: x.id, word: l.word, ...(l.image ? { image: l.image } : { color: l.color, ...(l.shape === 'box' || l.shape === 'round' ? { kind: l.shape as 'box' } : {}) }) });
  for (const x of t.things) if (x.at) { const l = a.look.find((q) => meet(q.at, x.at)); if (l) put(x, l); }
  // Whoever the keys move is the player, by whatever word: that the two sides call it by another is told apart below.
  for (const x of t.things) if (x.who && !look.some((l) => l.id === x.id)) { const l = rest.shift() ?? a.look.find((q) => q.at && !t.things.some((y) => y !== x && meet(y.at, q.at)) && !look.some((o) => o.word === q.word)); if (l) put(x, l); }
  // Not in the sentence on either side, and no id with the look: matched only when there is one of each, never by guessing. Asked of the maker: `id` in look.
  for (const x of nameless) { const l = a.look.find((q) => q.id === x.id); if (l && !look.some((o) => o.id === x.id)) { put(x, l); if (rest.includes(l)) rest.splice(rest.indexOf(l), 1); } }
  // Not in the sentence on either side: the one the keys move is the first of them.
  const left = nameless.filter((x) => !look.some((l) => l.id === x.id));
  if (left.length === 1 && rest.length === 1) put(left[0], rest[0]);
  const ends: Record<string, string> = {};
  for (const [k, v] of Object.entries(a.says)) if (/^(win|lose)/.test(k) && typeof v === 'string') ends[k] = v;
  const keys = a.keys.flatMap((k) => k.key.split(/\s+/).map((one) => ({ key: BROWSER[one] ?? one, does: ['left', 'right', 'up', 'down'].includes(one) ? one : k.does, who: k.who })));
  return { look, says: { counts: a.says.counts ?? {}, ends }, keys, win, lose };
}

/** What a table says, in one line, with the sentence's own words. */
export function understood(t: Table): string {
  const ko = /[가-힣]/.test(t.text), word = (id: unknown): string => { const x = t.things.find((y) => y.id === id); return x?.at ? t.text.slice(...x.at) : x?.who ? (ko ? '나' : 'you') : String(id); };
  const when = (r: Rule): string => { const [k, a, b, c] = r.when; return k === 'touch' ? (ko ? `${word(a)}+${word(b)} 닿음` : `${word(a)} meets ${word(b)}`) : k === 'after' ? (a === null ? (ko ? '시간이 다 됨' : 'time is up') : `${a}${ko ? '초' : ' s'}`) : k === 'count' ? `${a} ${b} ${c ?? '?'}` : `${k} ${[a, b].filter((x) => x !== undefined).map(word).join(' ')}`; };
  const does = (r: Rule): string => r.do.map((d) => (d[0] === 'win' ? (ko ? '이김' : 'win') : d[0] === 'lose' ? (ko ? '짐' : 'lose') : d[0] === 'add' ? `${d[1]} ${(d[2] as number) > 0 ? '+' : ''}${d[2]}` : `${word(d[1])} ${d[0]}`)).join(', ');
  return t.rules.map((r) => `${when(r)} → ${does(r)}`).join(ko ? ' / ' : ' / ');
}

export interface Proof { rules: ReturnType<typeof verdict>; sentence: ReturnType<typeof verdict>; ruleClaims: Claim[]; sentenceClaims: Claim[]; unread: string[]; understood: string; ms: Record<string, number>; plays: number }

export async function prove(dir: string, sentence?: string): Promise<Proof> {
  const ms: Record<string, number> = {};
  let t0 = performance.now(), n = 0;
  const lap = (k: string): void => { ms[k] = (ms[k] ?? 0) + performance.now() - t0; t0 = performance.now(); };
  const game = await Game.open(dir), about = JSON.parse(readFileSync(join(dir, 'about.json'), 'utf8')) as About, given = JSON.parse(readFileSync(join(dir, 'table.json'), 'utf8')) as Table;
  const stem = join(dir, game.entry.replace(/\.kiln$/, '')), win = keysOf(`${stem}.win.input`), lose = keysOf(`${stem}.lose.input`);
  lap('open');
  const own = read(sentence ?? given.text);
  lap('read');
  // The same keys give the same play: each is played once, and both tables read it.
  const films = new Map<string, Film>();
  const one = (h: Handed, name: string, keys: KeyAct[], most: number): Trace => {
    const id = `${name}|${most}|${keys.map((k) => `${k.ms}${k.key}${k.down}`).join()}`;
    let f = films.get(id);
    if (!f) { n++; films.set(id, (f = film(game, h, name, keys, most))); }
    return trace(f, h);
  };
  const long = (k: KeyAct[]): number => Math.min(120, (k.at(-1)?.ms ?? 0) / 1000 + 95);

  const side = (t: Table): Claim[] => {
    if (!t.ok) return [{ id: 'read', v: 'open', why: 'the sentence was not understood' }];
    const h = handed(about, t, win, lose), plays = [one(h, 'win', win, long(win)), one(h, 'lose', lose, long(lose))];
    const idle = one(h, 'idle', [], 0.6), held = h.keys.map((k) => one(h, `${k.key} held`, [{ ms: 100, key: k.key, down: true }], 0.6));
    // Against a wall, or going the way it already goes, a key says nothing: tried again on the way to the win.
    const later = (): { idle: Trace; held: Trace[] }[] => [0.25, 0.5, 0.75].map((f) => {
      const at = Math.min(plays[0].endMs ?? 4000, 20000) * f, kept = win.filter((x) => x.ms < at), down = new Set<string>();
      for (const x of kept) if (x.down) down.add(x.key); else down.delete(x.key);
      const up = [...kept, ...[...down].map((key) => ({ ms: at, key, down: false }))];
      return { idle: one(h, 'idle', up, at / 1000 + 0.5), held: h.keys.map((k) => one(h, `${k.key} held`, [...up, { ms: at + 17, key: k.key, down: true }], at / 1000 + 0.5)) };
    });
    let kc = keyClaims(t, h, idle, held);
    if (kc.some((c) => c.v !== 'ok')) kc = keyClaims(t, h, idle, held, later());
    const cs = [...claims(t, h, plays), ...kc];
    // Every rule that was seen to act, once more with the keys let go before it.
    for (const c of cs) if (c.seen && ['touch', 'cover', 'touch-self', 'none'].includes(t.rules[c.seen.rule].when[0] as string)) {
      const { rule, play: name, k } = c.seen, keys = name === 'win' ? win : lose, at = plays.find((p) => p.name === name)!.frames[k].ms;
      let said: ReturnType<typeof against> = 'still';
      for (const back of [300, 700, 1500, 1e9]) {
        const until = at - back, kept = keys.filter((x) => x.ms < until), down = new Set<string>();
        for (const x of kept) if (x.down) down.add(x.key); else down.delete(x.key);
        said = against(t.rules[rule], one(h, `${name} without the keys`, [...kept, ...[...down].map((key) => ({ ms: Math.max(0, until), key, down: false }))], at / 1000 + 1.4), k);
        if (said !== 'still' || until < 0) break;
      }
      if (said === 'only') c.why += '; with the keys let go before, neither';
      else if (said === 'anyway') { c.v = 'fail'; c.why = `${c.why}, but the same follows with the keys let go and nothing touched`; c.fix = 'something else does it'; }
      else c.why += '; it comes about without the keys too, so nothing to hold it against';
    }
    return cs;
  };
  const ruleClaims = side(given);
  lap('rules');
  const missed = own.ok ? uncovered(own, isFunction) : [], sentenceClaims = [...side(own), ...missed];
  lap('sentence');
  const unread = [...own.unread.map((x) => own.text.slice(...x.at)), ...missed.map((c) => own.text.slice(...c.at!))];
  unread.push(...(given.unread ?? []).map((x) => given.text.slice(...x.at)));
  // What the maker says it did not read is not read, whatever this side made of it.
  for (const x of given.unread ?? []) sentenceClaims.push({ id: 'read', v: 'open', at: x.at, why: `the maker did not read "${given.text.slice(...x.at)}"` });
  // `read` lines of the given table are about the sentence, not about the rules.
  const rc = ruleClaims.filter((c) => c.id !== 'read');
  return { rules: verdict(rc), sentence: verdict(sentenceClaims), ruleClaims: rc, sentenceClaims, unread: [...new Set(unread)], understood: own.ok ? understood(own) : '', ms, plays: n };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2], p = await prove(dir, process.argv[3]);
  const tell = (cs: Claim[], text: string): void => { for (const c of cs) console.log(`  ${c.v.padEnd(4)} ${c.id}: ${c.why}${c.at && c.v !== 'ok' ? ` ["${text.slice(...c.at)}" at ${c.at.join('-')}]` : ''}${c.play && c.v !== 'ok' ? ` (play ${c.play}${c.ms ? ` at ${(c.ms / 1000).toFixed(1)} s` : ''})` : ''}${c.v !== 'ok' ? ` | to change: ${c.fix ?? 'not known'}` : ''}`); };
  const text = (process.argv[3] ?? JSON.parse(readFileSync(join(dir, 'table.json'), 'utf8')).text) as string;
  console.log(`by the rules: ${p.rules}`); tell(p.ruleClaims, text);
  console.log(`by the sentence: ${p.sentence}`); tell(p.sentenceClaims, text);
  console.log(`not read: ${p.unread.join(', ') || 'none'}\nunderstood as: ${p.understood || 'nothing'}`);
  console.log(`${p.plays} plays, ${Object.entries(p.ms).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ')} ms`);
}
