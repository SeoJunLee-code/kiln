// A sentence cut into frames: who, does what, to what, with what following from it. Two front ends,
// one shape; read.ts makes the table of it.
import { AIR, COLOR, GENRE, MOOD, NUM, RIDE, RIVER, SETTING, SPEED, UNIT, nounEn, verbEn, verbKo } from './words.ts';
import type { V } from './words.ts';
import type { At } from '../table.ts';

export interface NP { word: string; at: At; n?: number; unit?: string; color?: string; speed?: number; only?: boolean; every?: boolean; one?: boolean }
export interface Frame {
  v: V; at: At; subj?: NP; obj: NP[]; to?: NP; off?: NP; from?: string; n?: NP;
  /** how it hangs on the next: a condition for what follows, a time it lasts until, a limit it must come before, or just said */
  how: 'said' | 'if' | 'until' | 'before' | 'more' | 'rel' | 'after';
  not?: boolean; first?: boolean; back?: boolean; bad?: boolean; among?: string; prep?: string;
  /** what follows from it, when it is a condition (win, lose, cost, gain, ...) */
  then?: Frame;
}
export interface Parsed { lang: 'ko' | 'en'; frames: Frame[]; loose: NP[]; genre: { word: string; at: At }[]; head?: NP; feel: At[]; words: Word[]; used: Set<number>; players?: At }
export interface Word { s: number; e: number; raw: string; low: string; stop: boolean }

export function wordsOf(text: string): Word[] {
  const out: Word[] = [];
  for (const m of text.matchAll(/[^\s,.;:!?()"'—–]+(?:'[a-z]+)?/g)) {
    const after = text.slice(m.index + m[0].length).match(/^\s*([,.;:!?—–])/);
    // "60초", "5점": the number and what it counts are two words.
    const d = /^(\d+)(\D+)$/.exec(m[0]);
    if (d) { out.push({ s: m.index, e: m.index + d[1].length, raw: d[1], low: d[1], stop: false }, { s: m.index + d[1].length, e: m.index + m[0].length, raw: d[2], low: d[2].toLowerCase(), stop: !!after }); continue; }
    out.push({ s: m.index, e: m.index + m[0].length, raw: m[0], low: m[0].toLowerCase(), stop: !!after });
  }
  return out;
}
export const parse = (text: string): Parsed => (/[가-힣]/.test(text) ? korean(text) : english(text));

// ---------------------------------------------------------------- Korean: things gather until their verb

const JOSA = /(으로|에서|에게|한테|까지|부터|마다|처럼|이랑|하고|만큼|[이가을를은는의에로와과도만랑])$/;
/** A word and its particle; the particle only when a noun is left. */
function josa(w: string): [string, string] {
  if (w in NUM || w in COLOR || w in SPEED || MOOD.has(w)) return [w, ''];
  // 고양이, 거북이: the last letter is the noun's own when nothing marks it and it is known that way.
  const m = JOSA.exec(w);
  if (!m || w.length - m[1].length < 1) return [w, ''];
  const stem = w.slice(0, -m[1].length);
  if (m[1] === '이' && !batchim(stem)) return [w, ''];
  if (m[1] === '가' && batchim(stem)) return [w, ''];
  if ((m[1] === '은' || m[1] === '을' || m[1] === '과') && !batchim(stem)) return [w, ''];
  if ((m[1] === '는' || m[1] === '를' || m[1] === '와') && batchim(stem)) return [w, ''];
  // 양이 in 고양이: a two-letter stem with a final consonant before 이 may be the noun itself; the sentence's other mention, or a second particle, tells.
  const [again, second] = m[1] === '만' || m[1] === '도' || m[1] === '의' ? josa(stem) : [stem, ''];
  return second ? [again, second + m[1]] : [stem, m[1]];
}
const batchim = (w: string): boolean => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 > 0; };
const ANIMAL = /^(고양이|거북이|원숭이|호랑이|병아리|어린이|아이|종이|먹이|팽이|달팽이|지팡이|덩어리|개구리|나비|사이|올챙이|구렁이|송충이|부엉이|개미|거미|나이|놀이|차이|오이)/;

function korean(text: string): Parsed {
  const words = wordsOf(text), used = new Set<number>(), frames: Frame[] = [], feel: At[] = [], genre: Parsed['genre'] = [], loose: NP[] = [];
  let players: At | undefined, topic: NP | undefined, doer: NP | undefined;
  let bag: { np: NP; j: string; i: number }[] = [], adj: Partial<NP> = {}, num: { n: number; at: At; i: number } | undefined, from: string | undefined, first = false, pendingRel: Frame | undefined, not = false, back = false;
  const FN = new Set(['게임', '놀이', '것', '거', '그', '이', '저', '그리고', '그런', '이런', '하는', '한다', '해서', '하며', '하면서', '되는', '된다', '있는', '있다', '좀', '막', '만들어줘', '만들어', '주세요', '줘', '하기', '모두', '전부', '모든', '점점', '더', '점차', '계속', '수']);
  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1]?.low ?? '';
    if (/^(키보드|자판|화면)/.test(w.low)) { used.add(i); num = undefined; adj = {}; continue; }
    const [stem, j] = ANIMAL.test(w.low) && ANIMAL.exec(w.low)![0] === w.low ? [w.low, ''] : ANIMAL.test(w.low) ? [ANIMAL.exec(w.low)![0], w.low.slice(ANIMAL.exec(w.low)![0].length)] : josa(w.low);
    const use = (): void => void used.add(i);
    if (/^(먼저|제일 먼저)$/.test(w.low)) { first = true; use(); continue; }
    if (/^(안|못)$/.test(w.low)) { not = true; use(); continue; }
    if (/^(때까지|까지)$/.test(w.low) && frames.length) { frames.at(-1)!.how = 'until'; use(); continue; }
    if (/^(전에|전까지)$/.test(w.low) && frames.length) { const f = frames.at(-1)!; f.how = 'before'; f.bad = true; if (f.v === 'fall' && f.subj && AIR.has(f.subj.word)) f.v = 'runout'; use(); continue; }
    if (/^(때|경우)/.test(stem) && frames.length) { frames.at(-1)!.how = 'if'; use(); continue; }
    if (/^(때마다)$/.test(w.low) && frames.length) { frames.at(-1)!.how = 'more'; use(); continue; }
    if (/^(모두|전부|모든|다)$/.test(stem) && !/^다$/.test(j)) { adj.every = true; const b = bag.at(-1); if (b && !pendingRel) b.np.every = true; use(); continue; }
    if (/^(점점|점차|갈수록|계속)$/.test(w.low)) { use(); continue; }
    if (w.low in COLOR || stem in COLOR) { adj.color = COLOR[w.low] ?? COLOR[stem]; use(); if (!j || w.low in COLOR) continue; }
    if (w.low in SPEED) { adj.speed = SPEED[w.low]; use(); continue; }
    if (MOOD.has(w.low)) { feel.push([w.s, w.e]); use(); continue; }
    if (/^(위|속|안)$/.test(stem) && i && SETTING.has(words[i - 1].low)) { feel.push([w.s, w.s + stem.length]); use(); continue; }
    if (/^(위|아래|왼쪽|오른쪽|양쪽|양옆|사방|하늘|땅속)$/.test(stem)) {
      if (/에서|에|으로|로/.test(j) || !j) { from = { 위: 'top', 하늘: 'top', 아래: 'bottom', 왼쪽: 'left', 오른쪽: 'right', 양쪽: 'sides', 양옆: 'sides', 사방: 'sides', 땅속: 'under' }[stem]; if (/^(위|꼭대기)$/.test(stem) && /로/.test(j)) back = true; use(); continue; }
    }
    if (/^(같은|다른|번갈아|거꾸로|높이|멀리|오래)$/.test(w.low)) { continue; }
    if (/^(서로|쪽|사람|플레이어|시간)$/.test(stem) && j) { use(); continue; }
    if (/^(안|이내)$/.test(stem) && /^(에)?$/.test(j) && bag.at(-1)?.np.unit === 'second') { const b = bag.pop()!; b.np.at = [b.np.at[0], w.e]; frames.push({ v: 'start', at: b.np.at, obj: [], how: 'before', bad: true, n: b.np }); use(); continue; }
    if (/^(동안|동안에|서로|함께|같이|스스로|한참|곧|바로|다시|또|또는)$/.test(w.low)) { if (w.low !== '또는') use(); continue; }
    // 얼음 위를, 물 속에서: where, said of the picture.
    if (/^(위|속|안|옆|앞|사이|가운데)$/.test(stem) && bag.length && !bag.at(-1)!.j) { const b = bag.pop()!; if (SETTING.has(b.np.word.split(' ').at(-1)!)) feel.push([b.np.at[0], w.s + stem.length]); else bag.push({ np: b.np, j: '에', i }); use(); continue; }
    if (SETTING.has(stem) && (/^(에서|의|속|에)?$/.test(j) || /을|를/.test(j) && verbKo(next) === 'move')) { feel.push([w.s, w.s + stem.length]); use(); if (stem === '하늘' && j === '에서') from = 'top'; continue; }
    // Numbers: 세 번, 60초, 유령 둘, 두 사람, 다섯 마리
    const nn = /^\d+$/.test(w.low) ? +w.low : NUM[stem] !== undefined && (j || NUM[w.low] !== undefined) ? NUM[stem] : undefined;
    if (nn !== undefined && !(w.low === '이')) {
      const u = josa(next)[0], unit = UNIT[next] ?? UNIT[u];
      if (/^(사람|명|플레이어)/.test(next) && nn === 2 && (/^사람|^플레이어/.test(next) || !bag.length)) { players = [w.s, words[i + 1].e]; use(); used.add(i + 1); i++; continue; }
      if (unit && unit !== 'piece') {
        const uj = UNIT[next] ? '' : josa(next)[1];
        const np: NP = { word: unit === 'minute' ? 'second' : unit, unit: unit === 'minute' ? 'second' : unit, n: unit === 'minute' ? nn * 60 : nn, at: [w.s, words[i + 1].s + u.length] };
        use(); used.add(i + 1); i++;
        if (/까지/.test(uj)) { loose.push(np); continue; }
        bag.push({ np, j: uj || '을', i }); continue;
      }
      if (unit === 'piece') { const b = bag.at(-1); const uj = josa(next)[1]; use(); used.add(i + 1); i++; if (b && b.np.n === undefined && !b.np.unit) { b.np.n = nn; if (uj) b.j = uj; } else num = { n: nn, at: [w.s, w.e], i }; continue; }
      const b = bag.at(-1);
      // 유령 둘을: the count after its noun takes the particle.
      if (b && b.np.n === undefined && !b.j && !b.np.unit) { b.np.n = nn; b.j = j; use(); continue; }
      num = { n: nn, at: [w.s, w.e], i }; use(); continue;
    }
    // Two-word verbs: 받아 먹고, 피해 나가는, 쏘아 부수며, 밀어 내고
    const v = verbKo(w.low), nounFirst = v && j && /^[을를]$/.test(j) && !/(기|는)$/.test(stem) && !/^(먹을|덮을|찾을|잡을|얻을|닿을|쏠)$/.test(w.low);
    if (v && !nounFirst && !(v === 'move' && /^(나는)$/.test(w.low) && j)) {
      let vv: V = v;
      const at: At = [w.s, w.e], serial = /(아|어|여|해|워|려|쳐|켜|터|져|와|춰|러|겨|라|내)$/.test(w.low) || w.low === '막아' || w.low === '밟아', nv = verbKo(next);
      use();
      const f: Frame = { v: vv, at, obj: [], how: 'said', first, not, back };
      const end = w.low;
      if (/(수록)$/.test(end)) f.how = 'more';
      else if (/(면|으면)$/.test(end)) f.how = 'if';
      else if (/(지|기) ?$/.test(end) && /^(않|못|말)/.test(next)) { f.not = true; used.add(i + 1); const nx = words[i + 1].low; if (/면$/.test(nx)) f.how = 'if'; i++; }
      else if (/까지$/.test(end)) f.how = 'until';
      else if (/(ㄹ|을|할|날|질|칠|낼|둘|울|를|뜰|될)$/.test(end)) f.how = 'rel';
      else if (/(는|은|ㄴ|운|린|진|온|난|친|간|른|한|된|인|던|긴|킨|른)$/.test(end) && !/(는데|은데)$/.test(end)) f.how = 'rel';
      const take = bag; bag = [];
      for (const b of take) {
        if (/[을를]/.test(b.j) || (b.j === '만' && !f.obj.length)) { if (b.np.unit) f.n = b.np; else f.obj.push(b.np); }
        else if (/^(이|가|은|는|도|만)$/.test(b.j)) { if (b.np.unit) f.n = b.np; else f.subj = b.np; if (/은|는/.test(b.j)) topic = b.np; }
        else if (/^(로|으로)$/.test(b.j) && !['reach', 'exit', 'move', 'climb', 'cross'].includes(vv)) { if (RIDE.has(b.np.word) && !f.subj && !/^(공)$/.test(b.np.word)) f.subj = b.np; else f.off = b.np; }
        else if (/^(로|으로)$/.test(b.j) && vv === 'move' && RIDE.has(b.np.word) && !f.subj) f.subj = b.np;
        else if (/^(에|에게|한테|까지|와|과|랑|로|으로)$/.test(b.j)) { if (b.np.unit) f.n = b.np; else if ((b.j === '와' || b.j === '과' || b.j === '랑') && vv !== 'touch') f.obj.push(b.np); else f.to = b.np; }
        else if (b.np.unit) f.n = b.np;
        else if (!b.j && !f.obj.length && !['fall', 'come', 'end', 'win', 'lose', 'grow', 'faster', 'lit'].includes(vv)) f.obj.push(b.np);
        else if (!f.subj) f.subj = b.np; else f.obj.push(b.np);
      }
      // 버섯은 먹고: the topic is what is done to, when the verb has nothing else and the topic is no doer.
      const tb = take.find((b) => /^(은|는|만)$/.test(b.j) && b.np === f.subj);
      if (tb && !f.obj.length && !f.to && ['take', 'avoid', 'shoot', 'break', 'push'].includes(vv) && (tb.np.color || !RIDE.has(tb.np.word))) { f.obj.push(tb.np); f.subj = undefined; }
      if (num) { f.n = { word: '', n: num.n, at: num.at }; num = undefined; }
      if (from) { f.from = from; from = undefined; }
      first = false; not = false; back = false; adj = {};
      if (!f.subj && f.how !== 'rel' && doer) f.subj = doer; else if (f.subj && !['fall', 'come', 'chase', 'lit', 'open', 'faster', 'grow'].includes(vv)) doer = f.subj;
      if (vv === 'fall' && f.subj && AIR.has(f.subj.word)) f.v = 'runout';
      frames.push(f);
      if (serial && nv && next && f.how !== 'if') {
        // The second of two verbs in a row says what comes of the first: same who, same what.
        const g = frames.length; void g; f.how = 'said';
        const carry = f; (f as Frame & { serial?: boolean }).serial = true;
        pendingRel = undefined;
        // the next word is read as its own frame and takes these
        carried = carry;
      } else pendingRel = f.how === 'rel' ? f : undefined;
      if (carried && carried !== f) { if (!f.obj.length) f.obj = carried.obj; f.subj ??= carried.subj; f.to ??= carried.to; f.n ??= carried.n; carried = undefined; }
      continue;
    }
    if (FN.has(w.low) || FN.has(stem)) { if (pendingRel && /게임|놀이/.test(stem)) pendingRel = undefined; use(); if (/게임|놀이/.test(stem)) genre.push({ word: '게임', at: [w.s, w.e] }); continue; }
    if (stem in GENRE || w.low in GENRE) { genre.push({ word: stem in GENRE ? stem : w.low, at: [w.s, w.s + (stem in GENRE ? stem.length : w.low.length)] }); pendingRel = undefined; use(); continue; }
    if (UNIT[stem] && !bag.length && UNIT[stem] !== 'piece') { bag.push({ np: { word: stem, unit: UNIT[stem], at: [w.s, w.s + stem.length] }, j, i }); use(); continue; }
    // The shape of a verb, and none that is known: said so, not taken for a noun.
    if (!j && /(으면|면|으며|며|지만|는데|도록|려고|았다|었다|ㄴ다|한다|된다|진다|린다|른다|든다|야)$/.test(w.low) && w.low.length > 2 || /(하고|하는|하면|하며|해서|시키는|지는|리는|치는|우는|이는)$/.test(w.low)) { bag = []; num = undefined; adj = {}; pendingRel = undefined; continue; }
    // Where it happens: 빙판에서, 바다에서.
    if (j === '에서') { feel.push([w.s, w.s + stem.length]); use(); continue; }
    // A noun. 자기 몸, 불 켜진 칸: what owns it or is said of it goes with it.
    const np: NP = { word: stem, at: [w.s, w.s + stem.length], ...adj };
    adj = {};
    if (num) { np.n = num.n; np.at = [w.s, w.s + stem.length]; num = undefined; }
    if (/^(자기|자신)$/.test(stem)) { np.word = 'self'; }
    const prev = bag.at(-1);
    use();
    if (prev && prev.np.word === 'self') { prev.np.at = [prev.np.at[0], np.at[1]]; prev.j = j; continue; }
    if (prev && !prev.j && !prev.np.unit && prev.np.n === undefined && !words[i - 1]?.stop) { prev.np.word += ` ${np.word}`; prev.np.at = [prev.np.at[0], np.at[1]]; prev.j = j; continue; }
    if (j.endsWith('만')) np.only = true;
    if (pendingRel) {
      const r = pendingRel; pendingRel = undefined;
      // 떨어지는 생선: the noun after the verb does it, unless the verb already has who, and wants a what.
      const own = ['fall', 'come', 'roam', 'chase', 'lit', 'grow', 'faster', 'slower', 'move', 'climb'].includes(r.v);
      if (own && r.subj && r.v !== 'lit') { bag.push({ np: r.subj, j: '이', i: i - 1 }); r.subj = np; }
      else if (r.v === 'lit') { r.subj = np; r.obj = []; }
      else if (!r.subj) r.subj = np; else if (!r.obj.length) r.obj.push(np);
      // 커지는 상어, …: a name set off by a comma is who the rest is about.
      if (w.stop && !j) { doer = np; loose.push(np); continue; }
    }
    bag.push({ np, j, i });
  }
  const head = bag.at(-1)?.np;
  for (const b of bag) loose.push(b.np);
  void topic;
  carried = undefined;
  chain(frames);
  return { lang: 'ko', frames, loose, genre, head: head && !head.unit ? head : undefined, feel, words, used, players };
}
let carried: Frame | undefined;

/** A condition takes the next frame as what follows from it, when that is an outcome. */
function chain(frames: Frame[]): void {
  const OUT: V[] = ['win', 'lose', 'end', 'cost', 'gain', 'grow', 'faster', 'slower', 'open'];
  for (let i = 0; i < frames.length - 1; i++) {
    const f = frames[i], g = frames[i + 1];
    if ((f.how === 'if' || f.how === 'more' || (f.how === 'rel' && f.n?.unit === 'time' && f.v === 'touch')) && !f.then && OUT.includes(g.v)) f.then = g;
  }
}

// ---------------------------------------------------------------- English: a verb, the noun before it and those after

const DET = new Set('a an the some his her its their your my our this that these those another'.split(' '));
const PREP = new Set('of to in on at by for with off from into through across between over under past around against toward towards up down back out inside along above below onto behind near'.split(' '));
const SKIP = new Set('and or but so then while as which who that is are be was were it they them you i we he she can must should will do does have has please make game there here where when if until till before after to not no never only just all every each both more less than faster slower first away again without'.split(' '));

function english(text: string): Parsed {
  const words = wordsOf(text), used = new Set<number>(), frames: Frame[] = [], feel: At[] = [], genre: Parsed['genre'] = [], loose: NP[] = [];
  let players: At | undefined;
  const low = words.map((w) => w.low), n = words.length;
  const isNum = (i: number): number | undefined => (i < n ? (/^\d+$/.test(low[i]) ? +low[i] : NUM[low[i]]) : undefined);
  // Which words are verbs here: known as one, and not standing where only a noun can.
  const verbAt = (i: number): V | undefined => {
    const w = low[i];
    if (!w || DET.has(w) || PREP.has(w)) return undefined;
    if (w === 'get' || w === 'gets' || w === 'getting') return /^(faster|quicker|harder)$/.test(low[i + 1] ?? '') ? 'faster' : /^(slower)$/.test(low[i + 1] ?? '') ? 'slower' : /^(longer|bigger|larger)$/.test(low[i + 1] ?? '') ? 'grow' : /^(to|home|back)$/.test(low[i + 1] ?? '') ? 'reach' : /^(hit|caught|touched|eaten)$/.test(low[i + 1] ?? '') ? 'touch' : 'take';
    if (/^turn(s|ing)?$/.test(w) && /^(off|on)$/.test(low[i + 1] ?? '')) return 'take';
    if (/^pick(s|ing)?$/.test(w) && low[i + 1] === 'up') return 'take';
    if (/^(speeds?|speeding)$/.test(w) && low[i + 1] === 'up') return 'faster';
    if (/^(runs?|running)$/.test(w) && low[i + 1] === 'out') return 'runout';
    if (/^(runs?|running)$/.test(w) && low[i + 1] === 'into') return 'touch';
    if (/^(runs?|running)$/.test(w) && low[i + 1] === 'away') return 'avoid';
    if (/^(go|goes|going|come|comes)$/.test(w) && low[i + 1] === 'back') return 'reach';
    const v = verbEn(w);
    if (!v) return undefined;
    const before = low[i - 1] ?? '';
    // After a word that only a noun follows, it is a noun: "the drop", "falling rocks" is taken below as said of the noun.
    if (DET.has(before) && !/ing$/.test(w)) return undefined;
    if (((isNum(i - 1) !== undefined && !(before === 'one' && (DET.has(low[i - 2] ?? '') || (low[i - 2] ?? '') in COLOR))) || before in COLOR) && !/ing$/.test(w)) return undefined;
    // "last three", "over", "store": left alone unless something can do it.
    if (w === 'over' || w === 'last' && !/^(for|\d|a)/.test(low[i + 1] ?? '') && isNum(i + 1) === undefined) return undefined;
    return v;
  };
  /** A noun phrase from i on: [phrase, next index]. */
  const np = (i: number): [NP | undefined, number] => {
    const p: Partial<NP> = {}, start = i;
    let rel: Frame | undefined;
    for (; i < n; i++) {
      const w = low[i], k = isNum(i);
      if (i > start && words[i - 1].stop) break;
      if (DET.has(w)) { used.add(i); continue; }
      if (w === 'only' || w === 'just') { p.only = true; used.add(i); continue; }
      if (w === 'every' || w === 'all' || w === 'each') { p.every = true; used.add(i); continue; }
      if (w === 'both') { p.n = 2; used.add(i); continue; }
      if (k !== undefined && w !== 'one') { p.n = k; p.at = [words[i].s, words[i].e]; used.add(i); continue; }
      if (w === 'one' && (p.color || DET.has(low[i - 1] ?? ''))) { p.one = true; used.add(i); i++; return [{ word: 'one', at: [words[i - 1].s, words[i - 1].e], ...p } as NP, i]; }
      if (k !== undefined) { p.n = k; p.at = [words[i].s, words[i].e]; used.add(i); continue; }
      if (w in COLOR && i + 1 < n && !words[i].stop && !PREP.has(low[i + 1])) { p.color = COLOR[w]; used.add(i); continue; }
      if (w in SPEED) { p.speed = SPEED[w]; used.add(i); continue; }
      if (MOOD.has(w)) { feel.push([words[i].s, words[i].e]); used.add(i); continue; }
      // "falling rocks", "bouncing ball": said of the noun that follows.
      if (/ing$/.test(w) && verbEn(w) && i + 1 < n && !words[i].stop && !DET.has(low[i + 1]) && !PREP.has(low[i + 1]) && !SKIP.has(low[i + 1])) { rel = { v: verbEn(w)!, at: [words[i].s, words[i].e], obj: [], how: 'rel' }; used.add(i); continue; }
      if (/^(own|other)$/.test(w)) { if (w === 'own') p.word = 'self'; used.add(i); continue; }
      break;
    }
    if (i >= n || (i > start && words[i - 1].stop)) return p.n !== undefined ? [{ word: '', at: p.at!, ...p } as NP, i] : [undefined, start];
    const w = low[i];
    if (SKIP.has(w) || PREP.has(w) || (verbAt(i) && !(DET.has(low[i - 1] ?? '') || p.n !== undefined || p.color || p.every || p.only || rel))) return p.n !== undefined ? [{ word: '', at: p.at!, ...p } as NP, i] : [undefined, start];
    // The noun, and the noun after it when they are one name ("space ship", "ice cubes").
    let e = i;
    while (e + 1 < n && !words[e].stop && !SKIP.has(low[e + 1]) && !PREP.has(low[e + 1]) && !DET.has(low[e + 1]) && isNum(e + 1) === undefined && !verbAt(e + 1) && !(low[e + 1] in GENRE) && low[e + 1] !== 'home' && !SETTING.has(low[e])) e++;
    // "an owl swoops": one of it, and a word in -s after it, is a verb the reading does not know.
    if (e > i && /^(a|an|the|each|every|one)$/.test(low[i - 1] ?? '') && /[^s]s$/.test(low[e]) && !/s$/.test(low[e - 1])) { e--; }
    for (let k = i; k <= e; k++) used.add(k);
    const noun = nounEn(low[e]), unit = UNIT[noun], q: NP = { ...p, word: p.word === 'self' ? 'self' : noun, at: [words[i].s, words[e].e] };
    if (noun in GENRE) { genre.push({ word: noun, at: q.at }); return [undefined, e + 1]; }
    if (SETTING.has(noun) && PREP.has(low[start - 1] ?? '') && q.n === undefined) { feel.push(q.at); return [undefined, e + 1]; }
    if (unit) { q.unit = unit; if (noun === 'minute') q.n = (q.n ?? 1) * 60; if (unit === 'minute') q.unit = 'second'; if (p.at) q.at = [p.at[0], words[e].e]; }
    if (rel) { rel.subj = q; frames.push(rel); (q as NP & { rel?: Frame }).rel = rel; }
    return [q, e + 1];
  };

  let met: NP | undefined, subj: NP | undefined, how: Frame['how'] = 'said', not = false, first = false, last: Frame | undefined, i = 0;
  const OUTCOME = (f: Frame): boolean => f.v === 'win' || (f.v === 'open' && last?.v !== undefined && ['push', 'press', 'cover'].includes(last.v) && !!f.obj.length) || f.v === 'lose' || f.v === 'end' || f.v === 'cost' || f.v === 'gain';
  while (i < n) {
    const w = low[i];
    const use = (): void => void used.add(i);
    if (w === 'until' || w === 'till') { how = 'until'; use(); i++; continue; }
    if (w === 'before') { how = 'before'; use(); i++; continue; }
    if (w === 'after') { how = 'after'; use(); i++; continue; }
    if (w === 'if' || w === 'when' || w === 'once') { how = 'if'; subj = undefined; use(); i++; continue; }
    // Until or before something the reading has no verb for: an event all the same.
    if (how === 'until' || how === 'before') {
      let e = i, known = false;
      while (e < n) { if (verbAt(e) && !DET.has(low[e])) known = true; if (words[e].stop || /^(and|but)$/.test(low[e + 1] ?? '')) break; e++; }
      if (!known && e < n || !known && e === n) { e = Math.min(e, n - 1); for (let k = i; k <= e; k++) used.add(k); frames.push({ v: 'start', at: [words[i].s, words[e].e], obj: [], how, bad: how === 'before' }); how = 'said'; subj = undefined; i = e + 1; continue; }
    }
    // Keep it up, in the air, off the ground.
    if (/^keep(s|ing)?$/.test(w)) {
      const [q, j] = np(i + 1), rest = low.slice(j, j + 4).join(' ');
      const m = /^(up|in the air|off the (ground|floor)|from (falling|touching the ground))/.exec(rest);
      if (q && m) { use(); const k = j + m[0].split(' ').length; for (let x = j; x < k; x++) used.add(x); frames.push(last = { v: 'bounce', at: [words[i].s, words[k - 1].e], obj: [q], how: 'said' }); met = q; i = k; continue; }
    }
    // Three hits and it is over; five misses end it.
    const cnt = isNum(i);
    if (cnt !== undefined && /^(hits?|strikes?|miss(es)?|touches|crashes|mistakes?|bumps?|drops?)$/.test(low[i + 1] ?? '')) { use(); used.add(i + 1); const f: Frame = { v: /^(miss|drop)/.test(low[i + 1]) ? 'miss' : 'touch', at: [words[i].s, words[i + 1].e], obj: [], how: 'if', n: { word: 'time', unit: 'time', n: cnt, at: [words[i].s, words[i].e] } }; let e = i + 2; while (e < n && !words[e].stop) e++; e = Math.min(e, n - 1); f.then = { v: 'lose', at: [words[i + 2]?.s ?? words[i].s, words[e].e], obj: [], how: 'said' }; for (let k = i + 2; k <= e; k++) used.add(k); frames.push(f, f.then); last = undefined; i = e + 1; continue; }
    if (w === 'without') { not = true; use(); i++; continue; }
    if ((w === 'never' || w === 'not') && last && !verbAt(i + 1) && ['take', 'break', 'shoot', 'touch'].includes(last.v)) { const [q, j] = np(i + 1); if (q) { use(); frames.push({ v: 'touch', at: q.at, obj: [q], how: 'said', not: true }); i = j; continue; } }
    if (w === 'not' || w === 'never' || w === 'no' || w === "don't") { not = true; use(); i++; continue; }
    if (w === 'first') { first = true; use(); i++; if (low[i] === 'to') { used.add(i); i++; const k = isNum(i); if (k !== undefined) { const [q, j] = np(i); if (q) { frames.push(last = { v: 'gain', at: q.at, obj: [], how: 'if', first: true, n: { ...q, unit: 'point' } }); i = j; } } } continue; }
    if (w === 'on' && low[i + 1] === 'one' && /keyboard|key/.test(low[i + 2] ?? '')) { for (let k = i; k < i + 3; k++) used.add(k); i += 3; continue; }
    if (/^(you|i|we)$/.test(w)) { subj = undefined; use(); i++; continue; }
    if (/^(it|they|he|she)$/.test(w) && met) { subj = met; use(); i++; continue; }
    const v = verbAt(i);
    if (v) {
      const f: Frame = { v, at: [words[i].s, words[i].e], subj, obj: [], how, not, first };
      if (how === 'before') f.bad = true;
      use(); i++;
      if (/^(up|out|off|on|into|away|faster|slower|longer|bigger|larger|quicker|harder|over)$/.test(low[i] ?? '') && !words[i - 1].stop && ['faster', 'slower', 'runout', 'touch', 'avoid', 'grow', 'end', 'take', 'fall'].includes(v)) { f.at = [f.at[0], words[i].e]; used.add(i); i++; while (/^(and|faster|slower|longer|bigger)$/.test(low[i] ?? '') && (low[i] !== 'and' || /^(faster|slower|longer|bigger)$/.test(low[i + 1] ?? ''))) { used.add(i); i++; } }
      not = false; first = false; how = 'said';
      // What comes after it: things, and places by their word.
      let ended = words[i - 1].stop;
      while (i < n && !ended) {
        const p = low[i];
        if (/^(back|down|up|out|away|home|together)$/.test(p)) { if (p === 'back') f.back = true; else if (p === 'up') f.from ??= 'up'; else if (p === 'down') f.from ??= 'down'; used.add(i); ended = words[i].stop; i++; if (p === 'home') f.to = { word: 'home', at: [words[i - 1].s, words[i - 1].e] }; continue; }
        if (p === 'and' && (/^(the|a|an|\d)/.test(low[i + 1] ?? '') || !verbAt(i + 1)) && f.obj.length) { const [q, j] = np(i + 1); const nextVerb = verbAt(j); if (q && !nextVerb) { used.add(i); f.obj.push(q); ended = words[j - 1].stop; i = j; continue; } break; }
        if (PREP.has(p) && !(p === 'to' && verbAt(i + 1))) {
          const [q, j] = np(i + 1);
          if (p === 'from' && /^(above|top|sky)$/.test(low[i + 1] === 'the' ? low[i + 2] ?? '' : low[i + 1] ?? '')) { f.from = 'top'; const k = low[i + 1] === 'the' ? i + 2 : i + 1; for (let m = i; m <= k; m++) used.add(m); ended = words[k].stop; i = k + 1; continue; }
          if (p === 'from' && low[i + 1] === 'below') { f.from = 'bottom'; used.add(i); used.add(i + 1); ended = words[i + 1].stop; i += 2; continue; }
          if (!q) { used.add(i); ended = words[j > i + 1 ? j - 1 : i].stop; i = Math.max(j, i + 1); continue; }
          used.add(i);
          if (/^(side|left|right|top|sky|bottom)$/.test(q.word) || (p === 'from' && /side|left|right/.test(q.word))) f.from = q.word === 'side' ? 'sides' : q.word === 'sky' ? 'top' : q.word;
          else if (q.unit === 'second' || (q.unit && p === 'for')) f.n = q;
          // "every light in the house": where, not what.
          else if (/^(in|inside|at|around|along)$/.test(p) && f.obj.length && q.n === undefined && !['push', 'cover', 'drop', 'reach', 'move'].includes(v)) feel.push(q.at);
          else if (p === 'off' || p === 'with') f.off = q; else if (q.word === '' || q.unit) f.n = q; else { f.to = q; f.prep = p; if (p === 'of') f.obj.push(q); if (p === 'between' || p === 'through' || p === 'past' || p === 'around') f.among = p; }
          ended = words[j - 1].stop; i = j; continue;
        }
        if (/^(them|it|him|her|those)$/.test(p) && met) { used.add(i); f.obj.push(met); ended = words[i].stop; i++; continue; }
        const [q, j] = np(i);
        if (!q) break;
        // A new noun with its own verb starts another frame.
        if (verbAt(j) && !words[j - 1].stop && (f.obj.length || f.n)) { break; }
        if (q.word === '' || q.unit) f.n = q; else f.obj.push(q);
        ended = words[j - 1].stop; i = j;
      }
      frames.push(f);
      met = f.obj.at(-1) ?? f.subj ?? met;
      // "reach 10 to win", "touch a wall and you lose": what an outcome follows from.
      if (OUTCOME(f) && last && last !== f && last.how !== 'until' && !last.then && !OUTCOME(last) && !(f.v === 'cost')) { if (last.how === 'said') last.how = 'if'; last.then = f; }
      last = f;
      if (i > 0 && words[i - 1].stop) subj = undefined;
      else if (f.how !== 'said') subj = undefined;
      continue;
    }
    const [q, j] = np(i);
    if (q && j > i) {
      const cut = words[j - 1].stop;
      if (q.n === 2 && (/^(player|person|friend)$/.test(q.word) || RIDE.has(q.word) && !!verbAt(j) && how === 'said')) { players = q.at; q.n = undefined; met = q; subj = undefined; i = j; continue; }
      // "… for a minute", standing by itself: how long the last thing said goes on.
      if (q.unit === 'second' && last && !last.n) { last.n = q; i = j; continue; }
      if (how === 'until') { frames.push({ v: 'end', at: q.at, subj: q, obj: [], how }); how = 'said'; i = j; continue; }
      if (verbAt(j) === undefined && !(['is', 'are', 'can', 'must', 'that', 'who', 'which', 'have', 'has', 'should', 'will', 'only'].includes(low[j] ?? '') && !cut) ) { loose.push(q); }
      met = q; subj = q; if (cut) subj = undefined;
      i = j; continue;
    }
    if (w in GENRE) { genre.push({ word: w, at: [words[i].s, words[i].e] }); used.add(i); }
    else if (SKIP.has(w) || DET.has(w) || PREP.has(w)) { if (!/^(more|less|than)$/.test(w)) used.add(i); }
    if (words[i].stop) subj = undefined;
    i++;
  }
  // A frame said of a noun ("falling rocks") is not who did what comes next.
  const kind = loose.filter((l) => l.word in GENRE);
  for (const l of kind) genre.push({ word: l.word, at: l.at });
  void RIVER; void AIR;
  chain(frames);
  return { lang: 'en', frames, loose: loose.filter((l) => !(l.word in GENRE)), genre, feel, words, used, players };
}
