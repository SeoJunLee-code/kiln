// One sentence, Korean or English, into the meaning table (TABLE.ko.md), without a model. Two steps:
// `ko` and `en` find who does what to whom (frames), each by the grammar of its language, and
// `mean` turns frames into things, places, counts and rules, the same for both. What no step
// could place is listed in `unread`; nothing is guessed from a whole sentence.
import functionWords from './function-words.json' with { type: 'json' };
import { longest, nounOf } from './nouns.ts';
import type { Noun } from './nouns.ts';
import { korean } from './table.ts';
import type { At, By, Count, Place, Rule, Table, Thing, When } from './table.ts';
import { TAKES, verbEn, verbKo } from './verbs.ts';
import type { Verb } from './verbs.ts';

type Role = 'subj' | 'obj' | 'to' | 'from' | 'with' | 'of' | '';
interface Tok { s: number; e: number; w: string; used?: boolean; stop?: boolean }
interface Num { n: number; unit: string; s: number; e: number; more?: boolean }
interface NP { s: number; e: number; word: string; noun?: Noun; num?: number; all?: boolean; only?: boolean; color?: string; size?: string; speed?: number; role: Role; pro?: 'you' | 'it' | 'one' | 'all' }
type Type = 'main' | 'cond' | 'goal' | 'before' | 'until' | 'while' | 'mod' | 'each';
interface Frame { v: Verb; s: number; e: number; type: Type; subj?: NP; obj?: NP; to?: NP; from?: NP; with?: NP; num?: Num; side?: string; all?: boolean; neg?: boolean; more?: boolean; back?: boolean; sent: number; within?: Num; speed?: number }
/** A word that is no thing, verb or number and still says something: it must come out in the table. */
interface Fact { k: 'all' | 'more' | 'back' | 'neg' | 'side' | 'dir' | 'first' | 'speed' | 'num'; s: number; e: number; n?: number }
interface Parsed { frames: Frame[]; nps: NP[]; toks: Tok[]; nums: Num[]; feel: [number, number][]; facts: Fact[] }

const COLOR: Record<string, string> = { 빨간: 'red', 빨강: 'red', 붉은: 'red', 초록: 'green', 초록색: 'green', 녹색: 'green', 파란: 'blue', 파랑: 'blue', 푸른: 'blue', 노란: 'yellow', 노랑: 'yellow', 하얀: 'white', 흰: 'white', 검은: 'black', 까만: 'black', 보라색: 'purple', 보라: 'purple', 주황색: 'orange', 주황: 'orange', 분홍: 'pink', 분홍색: 'pink', 황금: 'gold', 금색: 'gold', 갈색: 'brown', 회색: 'gray', 빨간색: 'red', 파란색: 'blue', 노란색: 'yellow',
  red: 'red', green: 'green', blue: 'blue', yellow: 'yellow', white: 'white', black: 'black', purple: 'purple', orange: 'orange', pink: 'pink', golden: 'gold', brown: 'brown', gray: 'gray', grey: 'gray' };
const SIZE: Record<string, string> = { 큰: 'big', 커다란: 'big', 거대한: 'big', 작은: 'small', 조그만: 'small', 꼬마: 'small', big: 'big', huge: 'big', giant: 'big', large: 'big', small: 'small', tiny: 'small', little: 'small' };
const SPEED: Record<string, number> = { 빠른: 1.5, 빠르게: 1.5, 빨리: 1.5, 느린: 0.6, 천천히: 0.6, 느리게: 0.6, fast: 1.5, quick: 1.5, quickly: 1.5, speedy: 1.5, slow: 0.6, slowly: 0.6 };
/** Words of mood: they say how it is, and no rule. */
const FEEL = /^(귀여운|무서운|어두운|캄캄한|신나는|재미있는|재밌는|조용한|평화로운|아늑한|으스스한|간단한|쉬운|어려운|깊은|깊고|배고픈|용감한|작고|외로운|추운|더운|cute|scary|dark|spooky|cozy|simple|easy|hard|hungry|brave|lonely|sleepy|funny|busy|quiet|cold|hot|deep|tense|relaxing|classic|old|lost|clumsy|greedy|angry)$/;

// ---------------------------------------------------------------- Korean
const KN: Record<string, number> = { 한: 1, 하나: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 스물: 20, 서른: 30, 마흔: 40, 쉰: 50, 백: 100, 십: 10, 이십: 20, 삼십: 30, 육십: 60 };
const UNIT = '초|분|점|권|벌|켤레|번|개|마리|명|사람|대|판|칸|줄|회|단계|층|송이|장|발|알|차선|목숨';
const KNUM = new RegExp(`^(\\d+|${Object.keys(KN).sort((a, b) => b.length - a.length).join('|')})(${UNIT})?(.*)$`);
const ROLE: [RegExp, Role][] = [[/^(이|가|은|는|도|께서|들이|들은|만|만이|이랑은)$/, 'subj'], [/^(을|를|들을|만을)$/, 'obj'], [/^(에|에게|한테|로|으로|들에게|까지)$/, 'to'], [/^(에서|부터|로부터)$/, 'from'], [/^(와|과|랑|이랑|하고|들과)$/, 'with'], [/^(의|들의)$/, 'of'], [/^(들|이나|나|마다|처럼|이라는|라는)?$/, '']];
const roleOf = (p: string): Role | undefined => ROLE.find(([re]) => re.test(p))?.[1];
const jong = (c: string): number => { const n = c.charCodeAt(0) - 0xac00; return n >= 0 && n < 11172 ? n % 28 : -1; };

function toks(text: string): Tok[] {
  const out: Tok[] = [], re = /[^\s,.;:!?()"“”‘’—–]+/g;
  for (let m: RegExpExecArray | null; (m = re.exec(text)); ) {
    // An apostrophe s, and a quote at an end, are not of the word.
    const w = m[0].replace(/('s|')$/, ''), s = m.index;
    out.push({ s, e: s + w.length, w, stop: /[,.;:!?—–]/.test(text.slice(s + w.length, s + m[0].length + 2)) });
  }
  return out;
}

/** The noun a Korean word (or the words from here on) names, and the ending after it. */
function koNoun(ts: Tok[], i: number): { noun: Noun; n: number; e: number; role: Role; only: boolean } | undefined {
  for (let n = Math.min(longest, ts.length - i); n > 0; n--) {
    const last = ts[i + n - 1].w, head = ts.slice(i, i + n - 1).map((t) => t.w).join(' ');
    for (let cut = last.length; cut > 0; cut--) {
      const role = roleOf(last.slice(cut));
      if (role === undefined) continue;
      const noun = nounOf(`${head}${head ? ' ' : ''}${last.slice(0, cut)}`);
      if (noun) return { noun, n, e: ts[i + n - 1].s + cut, role, only: /^만/.test(last.slice(cut)) };
    }
  }
  return undefined;
}
function koNum(ts: Tok[], i: number): (Num & { n2: number; role: Role | undefined; tail: string }) | undefined {
  const m = KNUM.exec(ts[i]?.w ?? '');
  if (!m) return undefined;
  const n = KN[m[1]] ?? +m[1];
  if (m[2]) { const r = roleOf(m[3].replace(/^(이상|만에|동안|안에|만|씩|짜리|간)/, '')); return r === undefined ? undefined : { n, unit: m[2], s: ts[i].s, e: ts[i].s + m[1].length + m[2].length, n2: 1, role: r, tail: m[3], more: /^이상/.test(m[3]) }; }
  if (!m[3]) {
    const u = new RegExp(`^(${UNIT})(.*)$`).exec(ts[i + 1]?.w ?? '');
    if (u && roleOf(u[2].replace(/^(이상|만에|동안|안에|만|씩|간)/, '')) !== undefined) return { n, unit: u[1], s: ts[i].s, e: ts[i + 1].s + u[1].length, n2: 2, role: roleOf(u[2].replace(/^(이상|만에|동안|안에|만|씩|간)/, '')), tail: u[2] };
  }
  const r = roleOf(m[3]);
  // 하나, 둘, 셋 stand alone; 한, 두, 세 only before what they count.
  return r === undefined ? undefined : { n, unit: '', s: ts[i].s, e: ts[i].s + m[1].length, n2: 1, role: r, tail: m[3] };
}

function ko(text: string): Parsed {
  const ts = toks(text), frames: Frame[] = [], nps: NP[] = [], nums: Num[] = [], feel: [number, number][] = [], facts: Fact[] = [], fact = (k: Fact['k'], i: number): void => void facts.push({ k, s: ts[i].s, e: ts[i].e });
  let pend: NP[] = [], adj: Partial<NP> = {}, adjs = -1, num: (Num & { tail: string }) | undefined, side: string | undefined, all = false, neg = false, more = false, back = false, pace: number | undefined, open: Frame | undefined, sent = 0, topic: NP | undefined;
  const use = (i: number, n = 1): void => { for (let k = i; k < i + n; k++) ts[k].used = true; };
  const np = (p: NP): void => {
    // A word that describes stands before what it describes: the gap in it is this noun.
    if (open) {
      const f = open, kind = p.noun?.kind;
      if (kind !== 'game' && kind !== 'place' && kind !== 'time') { 
        // 고양이가 떨어지는 생선을 받아: what falls is the fish, and the cat goes on to the next verb.
        if (!TAKES.has(f.v) && f.subj && f.subj !== p && !f.obj) { pend.push(f.subj); f.subj = p; }
        else if (!f.obj && TAKES.has(f.v) && f.subj) f.obj = p; else if (!f.subj) f.subj = p; }
      open = undefined;
    }
    nps.push(p); pend.push(p);
  };
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i], w = t.w, next = ts[i + 1]?.w ?? '';
    if (i && ts[i - 1].stop && /[.;!?]/.test(text.slice(ts[i - 1].e, t.s))) { sent++; pend = []; topic = undefined; }
    if (COLOR[w]) { adj.color = COLOR[w]; if (adjs < 0) adjs = t.s; use(i); continue; }
    const col = /^(.+?)(은|는|이|가|을|를)$/.exec(w);
    if (col && COLOR[col[1]]) { use(i); np({ s: t.s, e: t.s + col[1].length, word: col[1], color: COLOR[col[1]], role: roleOf(col[2])!, pro: 'one' }); continue; }
    if (SIZE[w]) { adj.size = SIZE[w]; if (adjs < 0) adjs = t.s; use(i); continue; }
    if (/^(빠르게|빨리|천천히|느리게)$/.test(w)) { pace = SPEED[w]; fact('speed', i); use(i); continue; }
    if (SPEED[w]) { adj.speed = SPEED[w]; use(i); continue; }
    if (FEEL.test(w)) { feel.push([t.s, t.e]); use(i); continue; }
    if (/^(모두|모든|다|전부|몽땅|싹)$/.test(w)) { all = true; fact('all', i); use(i); continue; }
    if (/^(점점|갈수록|점차|더|계속|차츰)$/.test(w)) { more = true; fact('more', i); use(i); continue; }
    if (/^(다시|도로)$/.test(w)) { back = true; fact('back', i); use(i); continue; }
    if (/^(안|못)$/.test(w)) { neg = true; fact('neg', i); use(i); continue; }
    // 얼음 위에서: where it is, not a thing in it.
    if (/^(위에서|위를|속에서|안에서|밑에서)$/.test(w) && pend.at(-1)?.role === '' && ts[i - 1].e === pend.at(-1)!.e) { const q = pend.pop()!; nps.splice(nps.indexOf(q), 1); feel.push([q.s, q.e]); use(i); continue; }
    if (/^(양쪽|양옆|양|사방|좌우)(에서|으로|에서도)?$/.test(w) || (/^(위|하늘|천장|아래|밑|왼쪽|오른쪽|옆)(에서|에서는|쪽에서)$/.test(w))) {
      side = /^(양|좌우|옆)/.test(w) ? 'sides' : /^사방/.test(w) ? 'any' : /^(위|하늘|천장)/.test(w) ? 'top' : /^(아래|밑)/.test(w) ? 'bottom' : /^왼/.test(w) ? 'left' : 'right';
      fact('side', i); use(i); if (/^쪽에서|^옆에서/.test(next)) use(++i); continue;
    }
    if (/^처음부터$/.test(w)) { const g = frames.filter((x) => x.type === 'cond' && x.sent === sent).at(-1); if (g) { frames.push({ v: 'restart', s: t.s, e: t.e, type: 'main', sent }); use(i); if (/^(다시|시작)/.test(next)) use(++i); continue; } }
    if (/^(위로|아래로|밖으로|밖에|앞으로|옆으로|좌우로|위에|안으로|속으로|속을|사이로|사이를|먼저|때|동안|안에|전에)$/.test(w)) {
      if (/^사이/.test(w)) { const o = pend.at(-1); if (o) { frames.push({ v: 'avoid', s: o.s, e: t.e, type: 'main', obj: o, sent }); pend.pop(); } }
      if (w === '안에' && num) { num.tail = '안에'; }
      if (/^(위로|아래로|밖으로|밖에|앞으로|옆으로|좌우로|위에|안으로|속으로|속을)$/.test(w)) fact('dir', i); else if (w === '먼저') fact('first', i);
      use(i); continue;
    }
    const n = koNum(ts, i);
    // A number with a unit, or one that stands for what was just named (유령 둘을).
    if (n && (n.unit || n.role || n.tail || (/^\d+$/.test(w) || nounOf(next) || koNoun(ts, i + 1) || /^(하나|둘|셋|넷|다섯)$/.test(w)))) {
      use(i, n.n2); for (let q = i; q < i + n.n2; q++) facts.push({ k: 'num', s: ts[q].s, e: ts[q].e, n: /^(초)$/.test(n.unit) ? n.n : n.unit === '분' ? n.n * 60 : n.n });
      const last = pend.at(-1);
      if (n.unit === '사람' || (n.unit === '명' && !last)) { np({ s: n.s, e: n.e, word: text.slice(n.s, n.e), num: n.n, role: n.role ?? 'subj', pro: 'you' }); }
      else if (/^(개|마리|대|명|송이|장|알|발|칸|줄)?$/.test(n.unit) && last && (last.role === '' || last.role === 'subj') && last.e <= n.s && !(koNoun(ts, i + n.n2) && !n.role && n.unit !== '개' && n.unit !== '마리')) { last.num = n.n; last.role = n.role || last.role; num ??= undefined; }
      else if (/^(개|마리|대|명|송이|장|알|발)?$/.test(n.unit) && (koNoun(ts, i + n.n2) || !n.unit)) adj.num = n.n;
      else { num = n; nums.push(n); if (n.unit === '초' || n.unit === '분') { num.n *= n.unit === '분' ? 60 : 1; num.unit = '초'; if (/^안에/.test(ts[i + n.n2]?.w ?? '')) { num.tail = '안에'; use(i + n.n2); i++; } else if (/^동안/.test(ts[i + n.n2]?.w ?? '')) { num.tail = '동안'; use(i + n.n2); i++; } } }
      // 별은 10점, : what it is worth, with no verb.
      const lastTok = ts[i + n.n2 - 1];
      if (n.unit === '점' && num && (lastTok.stop || i + n.n2 >= ts.length || /^감점/.test(ts[i + n.n2]?.w ?? '')) && pend.length && !/^점(을|이면)/.test(lastTok.w.replace(/^\d+/, ''))) {
        const cost = /^감점/.test(ts[i + n.n2]?.w ?? ''), g = pend.at(-1)!;
        frames.push({ v: cost ? 'cost' : 'score', s: n.s, e: n.e, type: 'main', obj: g, num, sent }); if (cost) { use(i + n.n2); frames.at(-1)!.e = ts[i + n.n2].e; i++; }
        pend = []; num = undefined;
      }
      i += n.n2 - 1; continue;
    }
    const kn = koNoun(ts, i), vk = verbKo(w);
    if (kn && !(vk && kn.n === 1 && vk.stem.length > kn.e - t.s) && !(w === '나는' && koNoun(ts, i + 1))) {
      use(i, kn.n);
      if (/^(때까지|까지)$/.test(ts[i + kn.n]?.w ?? '')) use(i + kn.n);
      const p: NP = { s: adjs >= 0 && adj.color ? adjs : t.s, e: kn.e, word: text.slice(t.s, kn.e), noun: kn.noun, role: kn.role, ...adj, all: all || undefined, only: kn.only || undefined };
      if (kn.noun.words[0] === '사람' && /^(나|내|주인공|플레이어)$/.test(p.word)) p.pro = 'you';
      adj = {}; adjs = -1; all = false;
      np(p);
      if (/^(은|는)$/.test(w.slice(-1)) && kn.role === 'subj') topic = p;
      if (kn.noun.kind === 'time' && /(까지|때까지)$/.test(ts[i + kn.n - 1].w + (ts[i + kn.n]?.used ? ts[i + kn.n].w : ''))) { frames.push({ v: 'be', s: p.s, e: p.e, type: 'until', subj: p, sent }); pend.pop(); }
      i += kn.n - 1 + (ts[i + kn.n]?.used ? 1 : 0); continue;
    }
    if (vk) {
      use(i);
      let word = w, j = i;
      // ~지 않다, ~지 말다, ~지 못하다: not.
      if (/지(는|도|를)?$/.test(w) && /^(않|말|못)/.test(next)) { neg = true; use(++j); fact('neg', j); word = ts[j].w; }
      // ~고 있는, ~아 버린, ~어야 한다: the last word has the ending.
      while (/^(있|버리|버린|보|봐|주|줘|줄|가는|가며|가면|한다|하는|하고|해야|합니다|된다|되는|되며|되고|됩니다|수)/.test(ts[j + 1]?.w ?? '') && /(고|아|어|여|야|서|워|해|려|게|을|를|ㄹ|며)$/.test(word) && !(koNoun(ts, j + 1)) && !(ts[j].stop)) { use(++j); word = ts[j].w; }
      let type: Type = 'main', mod = false;
      const nx = ts[j + 1]?.w ?? '', last = word.at(-1)!;
      if (/기$/.test(word) && /^전(에|까지)?/.test(nx)) { type = 'before'; use(++j); }
      else if (/^때까지/.test(nx)) { type = 'until'; use(++j); }
      else if (/^(때|때마다)$/.test(nx)) { type = nx === '때' ? 'cond' : 'each'; use(++j); }
      else if (/^동안/.test(nx)) { type = 'while'; use(++j); }
      else if (/수록$/.test(word)) type = 'each';
      else if (/(면|으면)$/.test(word) && word.length > 1) type = 'cond';
      else if (/(도록|려고|으러|러)$/.test(word)) type = 'goal';
      else if (/(고|며|면서|서|아|어|여|해|워|와|려|다가|지만|거나|게|다|요|라|자|기|음|임)$/.test(word)) type = 'main';
      else if (/(는|던|은)$/.test(word) || jong(last) === 4 || jong(last) === 8) { type = 'mod'; mod = true; }
      const f: Frame = { v: vk.v, s: t.s, e: t.s + Math.min(w.length, vk.stem.length + (/^(하|되)/.test(vk.rest) ? 1 : 0)), type, sent, neg: neg || undefined, more: more || undefined, all: all || undefined, side, back: back || undefined, speed: pace };
      pace = undefined;
      // 공기가 떨어지다: what runs out does not fall.
      const kept: NP[] = []; // of two subjects the nearer is this verb's: 잠수부가 산소가 떨어지기 전에 올라오는
      for (const p of pend) {
        if (p.role === 'subj') { if (f.subj) kept.push(f.subj); f.subj = p; } else if (p.role === 'obj') f.obj = p; else if (p.role === 'to') { f.to = p; } else if (p.role === 'from') f.from = p; else if (p.role === 'with') f.with = p;
        else if (p.role === '' && p.noun?.kind !== 'game' && p.noun?.kind !== 'place') { if (TAKES.has(f.v) && !f.obj) f.obj = p; else if (!f.subj) f.subj = p; }
      }
      if (num) { if (num.tail.startsWith('안에') || /^(만에)/.test(num.tail)) f.within = num; else f.num = num; }
      const prev = frames.at(-1);
      if ((f.v === 'be' || f.v === 'play') && !f.subj?.noun && prev && prev.sent === sent && !f.obj && !f.num) { if (prev.type === 'main') { prev.type = type; if (mod) open = prev; } }
      else {
        if (['fall', 'runout', 'cost', 'miss', 'lose'].includes(f.v) && f.subj?.noun?.kind === 'air') f.v = 'runout';
        if (f.v === 'runout' && !f.subj?.noun) f.v = 'runout';
        frames.push(f);
        open = mod ? f : undefined;
        // 불 켜진 칸: a light that is on describes the place, it is no thing.
        if (mod && f.v === 'light') { for (const q of pend) if (q.role === '' || q.role === 'subj') { nps.splice(nps.indexOf(q), 1); feel.push([q.s, q.e], [t.s, t.e]); f.subj = undefined; f.obj = undefined; } }
      }
      pend = kept;
      num = undefined; side = undefined; all = false; neg = false; more = false; back = false;
      i = j; continue;
    }
    // A name it does not know, by the ending that only a noun takes here.
    // An unknown word that ends as a verb does before a noun is no name.
    if (/[지리치키내오가되러누르]는$/.test(w)) continue;
    const un = /^(.{1,}?)(을|를|이|가|은|는|에게|에서|에|으로|로|와|과|의|들을|들이|들은)$/.exec(w);
    if (un && un[1].length >= 2 && !(functionWords.ko.words as string[]).includes(w) && !(functionWords.ko.words as string[]).includes(un[1])) {
      use(i); np({ s: t.s, e: t.s + un[1].length, word: un[1], role: roleOf(un[2]) ?? '', ...adj, all: all || undefined }); adj = {}; adjs = -1; all = false; continue;
    }
  }
  // Without a subject of its own a clause goes on with the one before it.
  for (let k = 1; k < frames.length; k++) { const f = frames[k], p = frames[k - 1]; if (!f.subj && p.subj && p.sent === f.sent && p.type !== 'mod' && !['win', 'lose', 'score', 'be'].includes(f.v)) f.subj = p.subj; }
  share(frames);
  return { frames, nps, toks: ts, nums, feel, facts };
}
/** 적을 쏘지 말고 피하는: a verb with no object of its own is done to the one of the verb before it. */
function share(frames: Frame[]): void {
  for (let k = 1; k < frames.length; k++) { const f = frames[k], p = frames[k - 1]; if (!f.obj && !f.to && p.obj && p.sent === f.sent && p.type !== 'mod' && ['avoid', 'destroy', 'catch', 'push', 'shoot'].includes(f.v) && ['avoid', 'destroy', 'catch', 'push', 'shoot', 'find'].includes(p.v) && !p.obj.pro) f.obj = p.obj; }
}

// ---------------------------------------------------------------- English
const ENUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, hundred: 100, single: 1 };
const DET = /^(a|an|the|your|my|his|her|its|their|our|this|that|these|those|some|any|another|other|more)$/, ALLW = /^(all|every|each|everything)$/;
const PREP = /^(to|from|in|on|at|with|by|of|for|into|onto|off|over|under|through|between|across|against|around|past|among|along|toward|towards|out|within|down|up|back|inside|below|above|behind|away)$/;
const STOPS = /^(and|or|but|then|so|if|when|whenever|once|until|till|before|after|while|as|who|which|that|where|without|must|can|should|will|cannot|can't|don't|do|not|never|only|just|also|too|be|is|are|was|gets|get|get|there|have|has)$/;

function en(text: string): Parsed {
  const ts = toks(text), low = ts.map((t) => t.w.toLowerCase()), frames: Frame[] = [], nps: NP[] = [], nums: Num[] = [], feel: [number, number][] = [];
  const facts: Fact[] = [], fact = (k: Fact['k'], i: number): void => void facts.push({ k, s: ts[i].s, e: ts[i].e });
  const use = (i: number, n = 1): void => { for (let k = i; k < i + n; k++) if (ts[k]) ts[k].used = true; };
  const count = (w: string | undefined): number | undefined => (w === undefined ? undefined : /^\d+$/.test(w) ? +w : ENUM[w]);
  let subj: NP | undefined, cur: Frame | undefined, type: Type = 'main', prep = '', neg = false, sent = 0, side: string | undefined, start = true, want = false, wayMore = false;

  /** A noun phrase from here: articles, numbers and describing words, then the noun. */
  const phrase = (i: number): { p: NP; n: number } | undefined => {
    let k = i; const a: Partial<NP> & { ving?: number } = {}; let s = -1, seen = false;
    for (; k < ts.length; k++) {
      const w = low[k], c = count(w);
      if (DET.test(w) || ALLW.test(w) || w === 'only' || w === 'both') { if (ALLW.test(w)) { a.all = true; if (w === 'everything') return { p: { s: ts[k].s, e: ts[k].e, word: ts[k].w, role: '', pro: 'all', all: true }, n: k - i + 1 }; } if (w === 'only') a.only = true; seen = true; if (low[k + 1] === 'of') k++; continue; }
      if (c !== undefined && w !== 'one') { a.num = c; if (!facts.some((q) => q.s === ts[k].s)) facts.push({ k: 'num', s: ts[k].s, e: ts[k].e, n: c }); seen = true; continue; }
      if (w === 'one' && !nounOf(low[k + 1] ?? '')) return { p: { s: s < 0 ? ts[k].s : s, e: ts[k].e, word: ts[k].w, role: '', pro: 'one', ...a }, n: k - i + 1 };
      if (w === 'one') { a.num = 1; continue; }
      if (COLOR[w] && !(w === 'orange' && !nounOf(low[k + 1] ?? ''))) { a.color = COLOR[w]; if (s < 0) s = ts[k].s; seen = true; if (!low[k + 1] || STOPS.test(low[k + 1]) || verbEn(low[k + 1]) && !nounOf(low[k + 1])) return { p: { s, e: ts[k].e, word: ts[k].w, role: '', pro: 'one', ...a }, n: k - i + 1 }; continue; }
      if (SIZE[w]) { a.size = SIZE[w]; seen = true; continue; }
      if (SPEED[w]) { a.speed = SPEED[w]; seen = true; continue; }
      if (FEEL.test(w)) { feel.push([ts[k].s, ts[k].e]); seen = true; continue; }
      if (/ing$/.test(w) && verbEn(w) && !nounOf(w) && !ts[k].stop && (nounOf(low[k + 1] ?? '') || nounOf(low[k + 2] ?? '')) && !DET.test(low[k + 1] ?? '') && (seen || k > i || prep || cur)) { a.ving = k; seen = true; continue; }
      if (ts[k - 1]?.stop && k > i) break;
      break;
    }
    if (k >= ts.length || (k > i && ts[k - 1].stop)) return a.num !== undefined ? { p: { s: ts[k - 1].s, e: ts[k - 1].e, word: ts[k - 1].w, role: '', num: a.num }, n: k - i } : undefined;
    for (let n = Math.min(longest, ts.length - k); n > 0; n--) {
      const noun = nounOf(low.slice(k, k + n).join(' '));
      if (!noun || ts.slice(k, k + n - 1).some((t) => t.stop)) continue;
      // Of two nouns the last is the thing (fire truck); a word that is also a verb only before one that is not.
      const after = !ts[k + n - 1].stop && k + n < ts.length ? nounOf(low[k + n]) : undefined;
      if (after && !verbEn(low[k + n]) && after.kind !== 'game' && noun.kind !== 'place') { const deep = phrase(k + n); if (deep) return { p: { ...deep.p, ...a, s: ts[k].s, word: text.slice(ts[k].s, deep.p.e) }, n: k - i + n + deep.n - 0 }; }
      return { p: { s: s < 0 ? ts[k].s : s, e: ts[k + n - 1].e, word: text.slice(ts[k].s, ts[k + n - 1].e), noun, role: '', ...a }, n: k - i + n };
    }
    const w = low[k];
    if (/^(you|player)$/.test(w)) return { p: { s: ts[k].s, e: ts[k].e, word: ts[k].w, role: '', pro: 'you', ...a }, n: k - i + 1 };
    if (/^(it|them|they|he|she|him)$/.test(w)) return { p: { s: ts[k].s, e: ts[k].e, word: ts[k].w, role: '', pro: 'it' }, n: k - i + 1 };
    if (a.num !== undefined && (STOPS.test(w) || PREP.test(w))) return { p: { s: ts[k - 1].s, e: ts[k - 1].e, word: ts[k - 1].w, role: '', num: a.num }, n: k - i };
    // A name it does not know, where only a noun can stand.
    if (seen && !(low[k + 1] && !ts[k].stop && (nounOf(low[k + 1]) || !(STOPS.test(low[k + 1]) || PREP.test(low[k + 1]) || verbEn(low[k + 1]) || (functionWords.en.words as string[]).includes(low[k + 1])))) && /^[a-z-]{3,}$/.test(w) && !STOPS.test(w) && !PREP.test(w) && !(functionWords.en.words as string[]).includes(w) && !/^(seconds?|minutes?|times?)$/.test(w)) return { p: { s: s < 0 ? ts[k].s : s, e: ts[k].e, word: ts[k].w, role: '', ...a }, n: k - i + 1 };
    return undefined;
  };
  /** falling rocks: what is said of the noun before it is a clause of its own. */
  const said = (p: NP & { ving?: number }): void => { if (p.ving === undefined) return; const k = p.ving; frames.push({ v: verbEn(low[k])!, s: ts[k].s, e: ts[k].e, type: 'mod', subj: p, sent }); };
  const make = (v: Verb, i: number, n = 1): Frame => { const f: Frame = { v, s: ts[i].s, e: ts[i + n - 1].e, type, subj, neg: neg || undefined, sent, side: undefined }; use(i, n); neg = false; frames.push(f); return f; };

  for (let i = 0; i < ts.length; i++) {
    const w = low[i], nx = low[i + 1] ?? '', before = i ? text.slice(ts[i - 1].e, ts[i].s) : '';
    if (/[.;!?:]/.test(before)) { sent++; subj = undefined; cur = undefined; type = 'main'; prep = ''; start = true; want = false; neg = false; }
    else if (/,/.test(before)) { cur = undefined; prep = ''; start = true; type = 'main'; }
    // ---- words that say how clauses hang together
    if (/^(if|when|whenever|once)$/.test(w)) { type = 'cond'; cur = undefined; subj = undefined; prep = ''; start = true; use(i); continue; }
    if (/^(until|till)$/.test(w)) { type = 'until'; cur = undefined; subj = undefined; prep = ''; start = true; use(i); continue; }
    if (w === 'before') { type = 'before'; cur = undefined; subj = undefined; prep = ''; start = true; use(i); continue; }
    if (w === 'while' || w === 'as') { type = 'while'; cur = undefined; subj = undefined; prep = ''; start = true; use(i); continue; }
    if (/^(and|or|but|then|so)$/.test(w)) { if (type !== 'cond' && type !== 'goal') type = 'main'; prep = ''; start = true; want = true; use(i); if (cur && !verbEn(nx) && phrase(i + 1) && !verbEn(low[i + 1 + (phrase(i + 1)?.n ?? 1)] ?? '') && !ts[i + (phrase(i + 1)?.n ?? 1)]?.stop) { /* a second object */ } continue; }
    if (/^(that|who|which)$/.test(w) && nps.length && (verbEn(nx) || /^(must|can|is|are)$/.test(nx))) { use(i); subj = nps.at(-1); cur = undefined; want = true; prep = ''; continue; }
    if (w === 'first' && nx === 'to') { use(i); continue; }
    if (/^(must|can|should|will|do|just|also|always|too|who|which|there)$/.test(w)) { use(i); want = true; continue; }
    if (/^(don't|not|never|cannot|can't|no|without)$/.test(w)) { neg = true; want = true; fact('neg', i); use(i); if (w === 'without') { cur = undefined; prep = ''; } continue; }
    if (/^(is|are|was|be|being|gets|get|getting|got|keeps?)$/.test(w) && nx) {
      // are hit by, gets faster
      const cmp = /^(faster|quicker|slower|longer|bigger|larger|harder|taller|more|hit|caught|touched|eaten|bitten|crushed|squashed)$/.exec(nx);
      if (cmp || /^(faster|slower|longer|bigger)$/.test(nx)) { use(i); want = true; continue; }
      if (w !== 'get' && w !== 'gets' && w !== 'getting' && w !== 'got' && !/^keep/.test(w)) { use(i); want = true; continue; }
      if (/^keep/.test(w) && nx === 'away') { cur = make('avoid', i, 2); i++; start = false; continue; }
    }
    if (/^(faster|quicker|slower|longer|bigger|larger|taller)$/.test(w)) {
      let n = 1; if (nx === 'and' && low[i + 2] === w) n = 3;
      const f = make(/^(faster|quicker)$/.test(w) ? 'faster' : w === 'slower' ? 'slower' : 'grow', i, n);
      f.more = true; cur = f; i += n - 1; start = false; want = false; continue;
    }
    if (w === 'more' && nx === 'and' && low[i + 2] === 'more') { wayMore = true; fact('more', i); use(i, 3); i += 2; continue; }
    // ---- times and counts: 60 seconds, 3 times, 10 points
    const c = count(w);
    if (c !== undefined && /^(seconds?|secs?|minutes?|times?)$/.test(nx)) {
      const n: Num = { n: c * (/^min/.test(nx) ? 60 : 1), unit: /^time/.test(nx) ? '번' : '초', s: ts[i].s, e: ts[i + 1].e };
      use(i, 2); nums.push(n);
      const lim = prep === 'within' || prep === 'in' || prep === 'under';
      if (cur) { if (lim && n.unit === '초') cur.within = n; else cur.num = n; } else if (frames.length && frames.at(-1)!.sent === sent) { const f = frames.at(-1)!; if (lim) f.within = n; else f.num = n; }
      prep = ''; i++; continue;
    }
    // ---- caught by the cat, hit by a car: something touches the player
    if (/^(caught|hit|eaten|touched|bitten|killed|crushed|squashed|spotted|seen|run)$/.test(w) && (nx === 'by' || (w === 'run' && nx === 'over'))) { const f = make('touch', i); cur = f; start = false; want = false; if (nx === 'over') { use(i + 1); i++; } continue; }
    // ---- verbs, where a verb can stand
    const v = verbEn(w), isNoun = !!nounOf(w);
    if (w === 'run' || w === 'runs' || w === 'running' || w === 'ran') if (nx === 'out') { const f = make('runout', i, 2); cur = f; i++; start = false; continue; }
    if ((w === 'speed' || w === 'speeds') && nx === 'up') { cur = make('faster', i, 2); cur.more = true; i++; start = false; continue; }
    if (w === 'to' && verbEn(nx) && !(DET.test(low[i + 1]))) { type = 'goal'; if (cur || frames.length) subj ??= frames.at(-1)?.subj; cur = undefined; prep = ''; want = true; start = true; use(i); continue; }
    if (/^(falling|flying|rolling|bouncing|moving|chasing|incoming|jumping|floating|swimming|roaming|rising)$/.test(w) && !cur?.obj && phrase(i + 1) && (DET.test(low[i - 1] ?? '') || cur || !start || prep)) {
      // falling rocks: said of the noun after it
      const q = phrase(i + 1)!, f = make(verbEn(w)!, i); f.type = 'mod'; f.subj = q.p; void f; continue;
    }
    if (v && (!isNoun || start || want || (subj && !cur)) && !prep.match(/^(of|with|from|into|onto|between|against)$/) && !(DET.test(low[i - 1] ?? '') && !(low[i - 1] === 'that' && subj)) && !(isNoun && subj === undefined && !start && !want)) {
      if (!(isNoun && start && !want && (verbEn(nx) && !DET.test(nx)) && !nounOf(nx))) {
        if (v === 'be') { use(i); continue; }
        if (cur && !start && !want && w.endsWith('ing')) { const q = cur.obj ?? cur.subj; const f = make(v, i); f.type = 'mod'; f.subj = q; cur = f; start = false; want = false; continue; }
        const f = make(v, i); if (wayMore) { f.more = true; wayMore = false; }
        cur = f; prep = ''; start = false; want = false;
        // climb back up, push them back, pick up: the little words go with the verb
        while (/^(up|down|back|away|off|out|around|over)$/.test(low[i + 1] ?? '') && !ts[i].stop) { i++; if (low[i] === 'back') f.back = true; if (low[i] === 'down' && v === 'dig') f.side = 'bottom'; if (low[i] === 'up' && v === 'climb') f.side = 'top'; if (low[i] === 'over' && v === 'jump') { prep = 'over'; } if (/^(up|down)$/.test(low[i])) fact('dir', i); else if (low[i] === 'back') fact('back', i); use(i); }
        continue;
      }
    }
    if (w === 'by' && /ing$/.test(nx) && verbEn(nx)) { use(i); subj = undefined; cur = undefined; type = 'main'; want = true; start = true; prep = ''; continue; }
    if (PREP.test(w)) {
      prep = w; use(i);
      if (/^(up|down)$/.test(w) && !DET.test(nx)) fact('dir', i); else if (w === 'back') fact('back', i);
      if (w === 'back' && cur) cur.back = true;
      if (/^(both|every|all) (sides?|directions?)/.test(`${low[i + 1]} ${low[i + 2]}`)) { side = low[i + 1] === 'both' ? 'sides' : 'any'; fact('side', i + 1); fact('side', i + 2); use(i + 1, 2); i += 2; if (cur) cur.side = side; prep = ''; continue; }
      if (/^the (left|right|top|sky|bottom|sides|ceiling)$/.test(`${low[i + 1]} ${low[i + 2]}`) && w === 'from') { const d = low[i + 2]; side = d === 'sky' || d === 'ceiling' ? 'top' : d; fact('side', i + 2); use(i + 1, 2); i += 2; if (cur) cur.side = side; prep = ''; continue; }
      if (/^(above|below)$/.test(nx) && w === 'from') { if (cur) cur.side = nx === 'above' ? 'top' : 'bottom'; fact('side', i + 1); use(i + 1); i++; prep = ''; continue; }
      continue;
    }
    if (w === 'above') { if (cur) cur.side = 'top'; fact('side', i); use(i); continue; }
    // ---- things
    const q = phrase(i);
    if (q) {
      const p = q.p; use(i, q.n); said(p);
      if (p.noun?.kind === 'life' && p.num !== undefined) { nps.push(p); i += q.n - 1; prep = ''; continue; }
      if (p.num !== undefined && !p.noun && !p.pro && (p.word === '' || /^\d+$/.test(p.word) || ENUM[p.word.toLowerCase()] !== undefined)) { const n: Num = { n: p.num, unit: '', s: p.s, e: p.e }; nums.push(n); if (cur) cur.num = n; i += q.n - 1; prep = ''; continue; }
      if (p.noun?.kind === 'score') { if (p.num !== undefined || cur) { const n: Num = { n: p.num ?? 1, unit: '점', s: p.s, e: p.e }; nums.push(n); if (cur) { cur.num = n; if (cur.v === 'lose') cur.v = 'cost'; } else frames.push({ v: 'score', s: p.s, e: p.e, type: 'main', num: n, sent }); } i += q.n - 1; prep = ''; continue; }
      nps.push(p);
      if (prep === 'of' && nps.length > 1) { const o = nps.at(-2)!; if (o.noun?.kind === 'place') { if (cur && cur.obj === o) cur.obj = p; else if (subj === o) subj = p; } else p.role = 'of'; }
      else if (cur?.v === 'runout' && prep === 'of') cur.obj = p;
      else if (prep === 'between' || prep === 'past' || prep === 'around' || prep === 'among') { if (p.noun?.kind !== 'place' && cur) frames.push({ v: 'avoid', s: p.s, e: p.e, type: 'main', obj: p, subj: cur?.obj ?? cur?.subj ?? subj, sent }); }
      else if (prep === 'through' && p.noun?.kind !== 'place' && p.noun?.kind !== 'door') { frames.push({ v: 'avoid', s: p.s, e: p.e, type: 'main', obj: p, subj: cur?.subj, sent }); }
      else if (cur && prep) { p.role = prep === 'from' ? 'from' : prep === 'with' || prep === 'off' || prep === 'by' ? 'with' : 'to'; if (p.role === 'from') cur.from = p; else if (p.role === 'with') cur.with = p; else if (prep === 'for' && !cur.obj && cur.v !== 'survive') cur.obj = p; else if (!cur.to) cur.to = p; if (prep === 'over' && cur.v === 'jump') { cur.obj = p; } }
      else if (prep && !cur) { /* at the edge of the screen: a place */ }
      else if (cur && !cur.obj && !start) { p.role = 'obj'; cur.obj = p; }
      else if (start && want && cur === undefined && frames.length && !verbEn(low[i + q.n] ?? '') && frames.at(-1)!.obj && !/^(is|are|will|can|must|gets?|that|who)$/.test(low[i + q.n] ?? '')) { frames.push({ ...frames.at(-1)!, obj: p, num: undefined }); }
      else if (want && cur && cur.obj && (!verbEn(low[i + q.n] ?? '') || (/ing$/.test(text.slice(cur.s, cur.e)) && ['win', 'lose'].includes(verbEn(low[i + q.n] ?? '')!)))) { frames.push({ ...cur, obj: p, num: undefined }); }
      else { p.role = 'subj'; subj = p; cur = undefined; if (low[i + q.n] === 'that' || low[i + q.n] === 'who') use(i + q.n); want = true; }
      prep = ''; start = false; i += q.n - 1; continue;
    }
    if (FEEL.test(w)) { feel.push([ts[i].s, ts[i].e]); use(i); continue; }
    if ((functionWords.en.words as string[]).includes(w) || w === 'only') { use(i); continue; }
  }
  share(frames);
  return { frames, nps, toks: ts, nums, feel, facts };
}

// ---------------------------------------------------------------- frames to table
/** What the one who plays does; its subject is who the keys move. */
const ACTS = new Set<Verb>(['catch', 'miss', 'shoot', 'destroy', 'avoid', 'survive', 'push', 'pull', 'carry', 'cover', 'open', 'find', 'escape', 'reach', 'cross', 'dig', 'climb', 'jump', 'guard', 'fly', 'throw', 'light', 'win']);
const HARM = new Set(['foe', 'rock', 'car']);

export function read(raw: string): Table {
  const text = raw.normalize('NFC').trim(), isKo = /[가-힣]/.test(text), p = isKo ? ko(text) : en(text), { frames, nps, toks: ts } = p;
  const t: Table = { v: 1, text, ok: true, things: [], place: [], counts: [], rules: [], feel: p.feel.map((at) => ({ at })), unread: [] };
  const words = (isKo ? functionWords.ko : functionWords.en).words as string[];

  // ---- things
  const key = (n: NP): string => `${n.noun ? n.noun.words[0] : n.word.toLowerCase()} ${n.color ?? ''}`, ids = new Map<string, Thing>(), nouns = new Map<Thing, NP>();
  const solid = (n: NP): boolean => !n.pro && !(n.noun && ['place', 'time', 'air', 'life', 'score', 'shot', 'floor', 'body', 'edge', 'game', 'mood'].includes(n.noun.kind));
  let lastNoun: NP | undefined;
  const add = (n: NP): Thing => {
    const x: Thing = { id: '', at: [n.s, n.e], by: 'said', n: n.num ?? (isMany(n) ? 'many' : 1), who: 0, move: 'still' };
    if (n.color || n.size) x.look = { ...(n.color ? { color: n.color } : {}), ...(n.size ? { size: n.size } : {}) };
    if (n.speed) x.speed = n.speed;
    ids.set(key(n), x); nouns.set(x, n); t.things.push(x);
    return x;
  };
  /** More than one: an English plural, `every`, or, in Korean where a noun does not say, what comes again and again. */
  function isMany(n: NP): boolean {
    if (n.all) return true;
    if (!isKo) return /([^s]s|ice|fish|cacti|traffic|money|gold|treasure|fruit|honey|rain|sheep|ore|snow|loot|garbage|trash|junk|money)$/i.test(n.word) || /ies$/.test(n.word);
    if (/들$/.test(n.word)) return true;
    const k = n.noun?.kind;
    if (k === 'key' || k === 'door' || k === 'goal' || k === 'ward' || k === 'hero' || k === 'ball' || k === 'paddle') return k === 'hero' ? frames.some((f) => f.obj === n && (f.v === 'catch' || f.v === 'avoid')) : false;
    return true;
  }
  for (const n of nps) {
    if (n.pro === 'one' && lastNoun && n.color) { n.noun = lastNoun.noun; if (!n.noun) n.word = lastNoun.word; if (!ids.has(key(n))) { const x = add(n); x.n = ids.get(key(lastNoun))?.n ?? 'many'; } continue; }
    if (!solid(n)) continue;
    // The same noun without a colour is the one with it, when there is only one.
    const same = [...ids.entries()].filter(([k]) => k.split(' ')[0] === key(n).split(' ')[0]);
    if (!ids.has(key(n))) { if (!n.color && same.length === 1) { ids.set(key(n), same[0][1]); if (n.all) same[0][1].n = 'many'; } else add(n); }
    lastNoun = n;
  }
  // 성에서 탈출하는, escape the castle: where it plays, no thing in it.
  for (const f of frames) if (f.v === 'escape') for (const q of [f.from, isKo ? undefined : f.obj]) { const x = q && ids.get(key(q)); if (x && ['ward', 'goal'].includes(q!.noun?.kind ?? '') && !/exit|출구/.test(q!.word)) { t.things.splice(t.things.indexOf(x), 1); ids.delete(key(q!)); t.feel.push({ at: [q!.s, q!.e] }); } }
  const kindOf = (x: Thing | undefined): string => (x && nouns.get(x)?.noun?.kind) ?? '';
  const thing = (n: NP | undefined): Thing | undefined => {
    if (!n) return undefined;
    if (n.pro === 'you') return me;
    if (n.pro === 'it') { const i = nps.indexOf(n); for (let k = i - 1; k >= 0; k--) if (solid(nps[k]) && ids.get(key(nps[k])) !== me) return ids.get(key(nps[k])); return undefined; }
    return ids.get(key(n));
  };

  // ---- who the keys move
  const twoNP = nps.find((n) => (n.pro === 'you' && (n.num ?? 1) === 2) || (/^(players?|사람|아이|친구|people)$/.test(n.word.toLowerCase()) && n.num === 2)), ball = t.things.find((x) => kindOf(x) === 'ball');
  let me: Thing | undefined;
  const votes = new Map<Thing, number>(), vote = (x: Thing | undefined, n: number): void => { if (x) votes.set(x, (votes.get(x) ?? 0) + n); };
  for (const f of frames) {
    const s = f.subj && !f.subj.pro ? ids.get(key(f.subj)) : undefined, o = f.obj && !f.obj.pro ? ids.get(key(f.obj)) : undefined;
    if (f.v === 'steer') { vote(o ?? s, 6); continue; }
    if (s && ACTS.has(f.v) && !f.neg && !HARM.has(kindOf(s)) && !['item', 'brick', 'ball', 'box', 'ward', 'mark', 'key', 'door', 'goal'].includes(kindOf(s))) vote(s, 3);
    if (s && kindOf(s) === 'hero') vote(s, 2);
    if (o && ['catch', 'avoid', 'shoot', 'destroy', 'guard', 'carry', 'find'].includes(f.v)) vote(o, -6);
    if (o && ['chase', 'touch'].includes(f.v)) vote(o, 1);
    if (s && ['chase', 'fall'].includes(f.v)) vote(s, -5);
  }
  for (const x of t.things) { if (kindOf(x) === 'paddle') vote(x, 8); if (kindOf(x) === 'hero') vote(x, 1); }
  const you = nps.find((n) => n.pro === 'you');
  if (twoNP) {
    const w = t.things.find((x) => nouns.get(x) === twoNP), at: At = [twoNP.s, twoNP.e];
    if (w) t.things.splice(t.things.indexOf(w), 1);
    const pad = t.things.find((x) => kindOf(x) === 'paddle' || (kindOf(x) === 'hero' && x !== w));
    if (pad) t.things.splice(t.things.indexOf(pad), 1);
    me = { id: '', at: pad?.at ?? at, by: 'said', n: 1, who: 1, move: '' };
    t.things.unshift(me, { id: '', at: pad?.at ?? at, by: 'said', n: 1, who: 2, move: '' });
  } else {
    me = [...votes].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!me) { me = { id: 'me', at: you ? [you.s, you.e] : null, by: you ? 'said' : 'implied', n: 1, who: 1, move: '' }; if (you) me.id = ''; t.things.push(me); }
    me.who = 1; me.n = 1;
  }
  const two = !!twoNP;

  // ---- ids by the order of their first mention
  t.things.sort((a, b) => (a.at?.[0] ?? -1) - (b.at?.[0] ?? -1) || a.who - b.who);
  let nth = 0;
  for (const x of t.things) if (x.id === '') x.id = `t${++nth}`;
  const M = me.id;

  // ---- places
  for (const n of nps) if (n.noun?.kind === 'place' && n.noun.form && n.noun.form !== 'open' && !t.place.some((q) => q.form === n.noun!.form)) t.place.push({ form: n.noun.form, at: [n.s, n.e], by: 'said', ...(n.num ? { n: n.num } : {}) });
  for (const n of nps) if (n.noun?.form === 'lanes' && n.num) t.place.find((q) => q.form === 'lanes')!.n = n.num;
  const has = (form: string): boolean => t.place.some((q) => q.form === form), uses = (v: Verb): Frame[] => frames.filter((f) => f.v === v);

  // ---- rules
  const span = (...x: ({ s: number; e: number } | undefined)[]): At => { const l = x.filter(Boolean) as { s: number; e: number }[]; return l.length ? [Math.min(...l.map((o) => o.s)), Math.max(...l.map((o) => o.e))] : null; };
  const same = (a: When, b: When): boolean => a.join(':') === b.join(':');
  let done = 0; // how much the frames have put into the table
  const rule = (when: When, what: (string | number)[][], at: At, by: By = 'said', cond?: When): Rule => {
    done++;
    let r = t.rules.find((q) => same(q.when, when) && same(q.if ?? [], cond ?? []));
    if (!r) t.rules.push(r = { when, ...(cond ? { if: cond } : {}), do: [], at, by });
    for (const d of what) if (!r.do.some((e) => e[0] === d[0] && e[1] === d[1])) r.do.push(d);
    return r;
  };
  const counter = (id: string, start: number | null = 0): void => { if (!t.counts.some((c) => c.id === id)) t.counts.push({ id, start }); };
  const unsaid = (f: { s: number; e: number }, why: 'rule' | 'word' | 'conflict' = 'rule'): void => { if (!t.unread.some((u) => u.at?.[0] === f.s)) t.unread.push({ at: [f.s, f.e], why }); };
  const lifeNP = nps.find((n) => n.noun?.kind === 'life'), lifeNum = lifeNP ? lifeNP.num ?? p.nums.find((n) => n.unit === '목숨' || (n.unit === '개' && Math.abs(n.s - lifeNP.e) < 4))?.n : undefined;
  /** What harm does: a life where there are lives, else the end. */
  const harm = (x?: string): (string | number)[][] => { if (lifeNP) { counter('life', lifeNum ?? 3); return [['add', 'life', -1], ...(x ? [['back', M]] : [])]; } return [['lose']]; };
  const outcome = new Map<Frame, 'win' | 'lose'>(), needs = new Map<string, number>();
  // A condition goes with the end next to it: 놓치면 끝나는, reach 10 to win, lose if.
  frames.forEach((f, i) => {
    if (f.v !== 'win' && f.v !== 'lose') return;
    if (f.v === 'lose' && f.obj && solid(f.obj)) return;
    const near = (g: Frame | undefined): boolean => !!g && g.sent === f.sent && g.v !== 'win' && g.v !== 'lose' && !outcome.has(g);
    if (f.v === 'lose' && f.obj && f.obj.noun?.kind === 'game') f.obj = undefined;
    let got = false;
    for (let k = i - 1; k >= 0 && near(frames[k]); k--) { const g = frames[k]; if (g.type === 'cond' || (k === i - 1 && (f.type === 'goal' || isKo || g.v === 'score' || /ing$/i.test(text.slice(g.s, g.e)) || (f.subj?.pro === 'you' && f.type === 'main' && g.num)) && g.type !== 'mod')) { outcome.set(g, f.v); got = true; for (let j = k - 1; j >= 0 && frames[j].s === g.s; j--) outcome.set(frames[j], f.v); } else if (g.type === 'mod') continue; else break; }
    if (!got) for (let k = i + 1; k < frames.length && near(frames[k]); k++) { const g = frames[k]; if (g.type === 'cond' || g.type === 'goal' || (g.type === 'main' && k === i + 1)) { outcome.set(g, f.v); got = true; break; } }
    if (!got && f.type === 'before') outcome.set(f, 'lose');
  });
  const ballOut = (): void => { if (ball && !t.rules.some((r) => r.when[0] === 'leave' && r.when[1] === ball.id)) rule(['leave', ball.id, 'bottom'], harm(), ball.at, 'implied'); };
  const seconds = (f: Frame): Num | undefined => [f.num, f.within].find((n) => n?.unit === '초');
  const timeOf = (n: NP | undefined): boolean => n?.noun?.kind === 'time';

  for (const f of frames) if (f.speed) { const x = f.subj ? thing(f.subj) : me; if (x) x.speed = f.speed; }
  /** Not to do a thing the player would not do anyway needs no rule; not to do these is a rule of its own. */
  const NEG = new Set<Verb>(['catch', 'touch', 'miss', 'avoid']);
  const idle = new Set<Frame>();
  for (const f of frames) {
    const was = `${done} ${JSON.stringify(t.things)} ${t.place.length}`;
    if (f.neg && !NEG.has(f.v)) { if (['shoot', 'throw', 'push', 'destroy'].includes(f.v)) continue; unsaid(f); continue; }
    if (f.neg && f.v === 'avoid') { unsaid(f); continue; }
    apply(f);
    if (was === `${done} ${JSON.stringify(t.things)} ${t.place.length}` && !['be', 'play', 'win', 'lose'].includes(f.v)) idle.add(f);
  }
  function apply(f: Frame): void {
    const s = thing(f.subj), o = thing(f.obj), at = span(f, f.obj, f.num), end = outcome.get(f), num = f.num && f.num.unit !== '초' ? f.num.n : undefined, all = !!(f.all || f.obj?.all), x = o && o !== me ? o : s && s !== me ? s : undefined;
    const byMe = !s || s === me || (s.who > 0);
    if (f.within) rule(['after', f.within.n], [['lose']], [f.within.s, f.within.e]);
    switch (f.v) {
      case 'fall': if (s && s !== me) { s.move = 'down'; if (!t.place.some((q) => q.of === s.id)) t.place.push({ form: 'from-top', at, by: 'said', of: s.id }); if (s.n === 1 && !isKo) s.n = 'many'; } else if (s === me && end) rule(['leave', M, 'bottom'], [[end]], at); else unsaid(f); break;
      case 'rise': if (s && s !== me) s.move = 'up'; else unsaid(f); break;
      case 'come': case 'roam': case 'chase': {
        if (f.v === 'come' && (!s || s === me) && !o && frames.some((g) => g.v === 'avoid' && g.sent === f.sent)) { done++; break; }
        const who = s && s !== me ? s : !s && o && o !== me && f.v !== 'chase' ? o : undefined;
        if (!who) { if (f.v === 'come' && isKo && (s === me || !s) && uses('catch').length) { rule(['touch', M, 'exit'], [['win']], at); } else if (f.v === 'chase' && o && s === me) { rule(['touch', M, o.id], [['gone', o.id], ['add', 'score', 1]], at); counter('score'); o.move = 'roam'; } else if (f.v !== 'come' || !s) { if (f.v !== 'roam') unsaid(f); } break; }
        const side = f.side, ward = t.things.find((q) => q !== who && kindOf(q) === 'ward');
        if (f.v === 'roam') who.move = 'roam';
        else if (ward && f.v !== 'fall' && HARM.has(kindOf(who))) who.move = `to:${ward.id}`;
        else if (side === 'top' && f.v === 'come') who.move = 'down';
        else if (side === 'bottom' && f.v === 'come') who.move = 'up';
        else if (side === 'left' || side === 'right') who.move = side === 'left' ? 'right' : 'left';
        else who.move = has('lanes') || (kindOf(who) === 'car' && f.v === 'come') ? 'across' : `to:${(f.v === 'chase' && o && o !== who ? o : ward ?? (o && o !== who ? o : me)).id}`;
        if (side && !t.place.some((q) => q.of === who.id)) t.place.push({ form: `from-${side}`, at: [f.s, f.e], by: 'said', of: who.id });
        if (f.v === 'chase' && who.n === 1 && !isKo && nouns.get(who)?.num === undefined && !/^(a|an|the)\s/i.test(text.slice(Math.max(0, who.at![0] - 4), who.at![0]))) who.n = 'many';
        break;
      }
      case 'faster': case 'slower': case 'more': {
        const who = s && s !== me ? s.id : 'all';
        rule(['every', 5], [['faster', who, ...(f.v === 'slower' ? [0.9] : [])]], span(f.subj, f)).when[1] = null;
        break;
      }
      case 'grow': {
        const who = s ?? me!, by = frames.find((g) => g !== f && g.v === 'catch' && g.sent === f.sent), food = by && thing(by.obj);
        if (food && food !== me) rule(['touch', M, food.id], [['gone', food.id], ['grow', who.id], ['add', 'score', 1]], span(by, by.obj, f)); else rule(['every', null], [['grow', who.id]], at);
        break;
      }
      case 'catch': case 'find': case 'miss': case 'carry': {
        if (f.v === 'catch' && f.neg) { if (o && o !== me) rule(['touch', M, o.id], harm(M), at); else unsaid(f); break; }
        if (f.v === 'miss') {
          const got = frames.find((g) => g !== f && g.v === 'catch' && thing(g.obj)), lost = (o !== me ? o : undefined) ?? t.things.find((q) => q !== me && (q.move === 'down' || q.move === 'up')) ?? ball ?? (got && thing(got.obj));
          if (!lost) { unsaid(f); break; }
          if (lost !== ball && lost.move !== 'up') lost.move = 'down'; // what can be missed goes by
          const edge = lost.move === 'up' ? 'top' : 'bottom';
          if (num !== undefined) { counter('miss'); rule(['leave', lost.id, edge], [['add', 'miss', 1]], at); rule(['count', 'miss', '>=', num], [[end ?? 'lose']], at); }
          else rule(['leave', lost.id, edge], end || !lifeNP ? [[end ?? 'lose']] : harm(), at);
          break;
        }
        if (!o || o === me) { if (num !== undefined && end) { counter('score'); rule(['count', 'score', '>=', num], [[end]], at); } else if (f.type === 'mod' || (isKo && !f.obj)) { for (const q of t.things) if (q !== me && q.move === 'still' && ['item', 'foe'].includes(kindOf(q))) q.move = 'down'; } else if (!(f.obj && f.obj.noun)) { if (!frames.some((g) => g !== f && g.v === 'catch' && g.obj)) unsaid(f); } break; }
        if (s && s !== me && !s.who && kindOf(s) !== 'hero') { rule(['touch', s.id, o.id], [['gone', o.id]], at); break; }
        if (kindOf(o) === 'goal') { rule(['touch', M, o.id], [['win']], at); break; }
        const keep = kindOf(o) === 'key', name = keep || has('under') || t.things.some((q) => q !== o && q !== me && ['key'].includes(kindOf(q))) ? `have:${o.id}` : 'score', only = nouns.get(o)?.num ?? undefined;
        counter(name); rule(['touch', M, o.id], [['gone', o.id], ['add', name, 1]], at);
        const need = num ?? only;
        if (all || (end && need === undefined && f.type !== 'each')) { if (end === 'lose') rule(['touch', M, o.id], [['lose']], at); else rule(['none', o.id], [['win']], at); }
        else if (need !== undefined && !keep) { needs.set(name, need); if (only !== undefined && num === undefined && kindOf(o) !== 'hero' && o.move === 'still') o.n = only; if (!frames.some((g) => ['escape', 'reach', 'climb'].includes(g.v) && g.sent === f.sent)) rule(['count', name, '>=', need], [[end ?? 'win']], at); }
        break;
      }
      case 'shoot': case 'throw': case 'destroy': {
        const hits = f.v === 'destroy' && /^hit/i.test(text.slice(f.s, f.e)) ? f.obj?.noun?.kind : undefined;
        if (hits === 'body') { rule(['touch-self', M], [[end ?? 'lose']], at); break; }
        if (hits === 'edge') { rule(['leave', M, 'any'], [[end ?? 'lose']], at); break; }
        if (o && o !== me && (hits === 'rock' || hits === 'car') && !uses('shoot').length) { rule(['touch', M, o.id], end ? [[end]] : harm(M), at); break; }
        let aim = o && o !== me ? o : undefined;
        if (aim && [f.obj, f.to].some((q) => q && ['edge', 'body'].includes(q.noun?.kind ?? ''))) aim = undefined;
        // Thrown is what flies; so is an arrow or a laser that is shot. What it is for is the target.
        const target = [thing(f.to), thing(f.with)].find((q) => q && q !== me && q !== aim);
        if (aim && f.v !== 'destroy' && (f.v === 'throw' || target || (/^(화살|arrow|레이저|laser|불덩이|fireball|눈덩이|snowball|번개|lightning)/i.test(text.slice(...aim.at!)) && t.things.some((q) => q !== aim && q !== me && HARM.has(kindOf(q)))))) { const was = aim.id; t.rules = t.rules.filter((r) => !r.when.includes(was)); aim.id = 'shot'; aim.move = 'shot'; aim.n = 'many'; aim = target; }
        if (f.v === 'destroy' && ball && !uses('shoot').length) {
          const b = aim ?? t.things.find((q) => kindOf(q) === 'brick');
          if (!b || b === ball) { unsaid(f); break; }
          rule(['touch', ball.id, b.id], [['gone', b.id]], at);
          if (all || end || f.type === 'goal' || kindOf(b) === 'brick') rule(['none', b.id], [['win']], at);
          break;
        }
        if (!byMe && s) { unsaid(f); break; }
        if (!aim) { if (f.v !== 'destroy') rule(['key', 'shoot'], [['make', 'shot']], at); else if (!frames.some((g) => g.v === 'shoot' && g.obj)) unsaid(f); break; }
        if (kindOf(aim) === 'shot') break;
        rule(['key', 'shoot'], [['make', 'shot']], at, f.v === 'destroy' && !uses('shoot').length ? 'implied' : 'said');
        const r = rule(['touch', 'shot', aim.id], [['gone', aim.id], ['gone', 'shot']], at);
        if (all) rule(['none', aim.id], [['win']], at);
        else if (num !== undefined || end === 'win' || nouns.get(aim)?.num) { if (num === undefined && !nouns.get(aim)?.num) { rule(['none', aim.id], [['win']], at); break; } counter('score'); r.do.push(['add', 'score', 1]); rule(['count', 'score', '>=', num ?? nouns.get(aim)!.num!], [[end ?? 'win']], at); }
        break;
      }
      case 'avoid': case 'touch': {
        if (f.obj?.noun?.kind === 'body' || f.to?.noun?.kind === 'body' || f.with?.noun?.kind === 'body') { rule(['touch-self', (s ?? me!).id], [[end ?? 'lose']], span(f, f.obj, f.to, f.with)); break; }
        const edge = [f.obj, f.to, f.with].find((n) => n?.noun?.kind === 'edge');
        if (edge) { rule(['leave', M, 'any'], end || !lifeNP ? [[end ?? 'lose']] : harm(M), span(f, edge)); break; }
        const w = [o, thing(f.to), thing(f.with), s].find((q) => q && q !== me);
        if (!w) { if (num !== undefined && end) { counter('life', num); rule(['count', 'life', '<=', 0], [['lose']], at); } else if (!frames.some((g) => g !== f && g.v === f.v)) unsaid(f); break; }
        // Of two others that meet, neither is the player: zombies that reach the fire.
        const other = s && s !== me && s !== w ? s : undefined;
        if (f.v === 'touch' && kindOf(w) === 'goal') { rule(['touch', M, w.id], [[end ?? 'win']], at); break; }
        if (num !== undefined && end === 'lose') { counter('life', num); rule(['touch', M, w.id], [['add', 'life', -1], ['back', M]], at); rule(['count', 'life', '<=', 0], [['lose']], at); break; }
        rule(['touch', other?.id ?? M, w.id], f.v === 'touch' && end ? [[end]] : harm(M), at, 'said');
        break;
      }
      case 'survive': { const n = seconds(f); if (n && n !== f.within) rule(['after', n.n], [['win']], span(f, n)); else if (!frames.some((g) => g.type === 'until')) rule(['after', null], [['win']], [f.s, f.e]); break; }
      case 'push': {
        const o2 = o && o !== me ? o : s && s !== me ? s : undefined;
        if (!o2) { unsaid(f); break; }
        rule(['touch', M, o2.id], [['push', o2.id]], at);
        const mark = thing(f.to);
        if (mark && mark !== o2 && mark !== me && kindOf(o2) !== 'foe') { rule(['cover', o2.id, mark.id], [['win']], span(f, f.obj, f.to)); }
        break;
      }
      case 'cover': case 'light': {
        if (f.v === 'light' && f.type === 'mod') break;
        const box = t.things.find((q) => q !== me && kindOf(q) === 'box') ?? thing(f.with) ?? (o && thing(f.to) ? o : undefined), mark = thing(f.to) ?? (o !== box ? o : undefined) ?? t.things.find((q) => kindOf(q) === 'mark');
        if (box && mark && box !== mark) { rule(['touch', M, box.id], [['push', box.id]], at, 'implied'); rule(['cover', box.id, mark.id], [[end ?? 'win']], at); }
        else if (mark) { rule(['touch', M, mark.id], [['gone', mark.id]], at); rule(['none', mark.id], [['win']], at); }
        else unsaid(f);
        break;
      }
      case 'open': {
        const door = o && o !== me ? o : t.things.find((q) => kindOf(q) === 'door'), k = t.things.find((q) => kindOf(q) === 'key');
        if (!door) { unsaid(f); break; }
        if (k && k !== door) { counter(`have:${k.id}`); rule(['touch', M, k.id], [['gone', k.id], ['add', `have:${k.id}`, 1]], span(nouns.get(k))); }
        rule(['touch', M, door.id], [['open', door.id]], at, 'said', k && k !== door ? ['count', `have:${k.id}`, '>=', 1] : undefined);
        break;
      }
      case 'escape': case 'reach': case 'cross': case 'climb': {
        if (num !== undefined && !f.obj?.noun && !f.to?.noun) { counter('score'); rule(['count', 'score', '>=', num], [[end ?? 'win']], at); break; }
        // What comes to a thing that is guarded is the danger; what the player comes to is the goal.
        const goal = [thing(f.to), o].find((q) => q && q !== me && !HARM.has(kindOf(q)));
        // Before they reach the ground: past the bottom.
        if (!byMe && s && !goal) { if (['still', 'roam', 'down'].includes(s.move)) s.move = 'down'; rule(['leave', s.id, 'bottom'], [[end ?? 'lose']], at); break; }
        if (!byMe && s) { if (goal) { s.move = `to:${goal.id}`; rule(['touch', s.id, goal.id], [[end ?? 'lose']], at); } break; }
        if (f.v === 'cross' && !goal) { if (t.things.some((q) => kindOf(q) === 'goal') || uses('reach').length) { done++; break; } if (f.obj?.noun?.kind === 'place' || has('lanes') || has('river')) { rule(['touch', M, 'exit'], [['win']], at); } else unsaid(f); break; }
        const got = frames.slice(0, frames.indexOf(f)).find((g) => g.sent === f.sent && ['catch', 'find', 'carry'].includes(g.v) && thing(g.obj) && kindOf(thing(g.obj)) !== 'key'), box = got && t.counts.find((c) => t.rules.some((r) => r.when[2] === thing(got.obj)!.id && r.do.some((d) => d[1] === c.id)));
        const bring: When | undefined = box && f.type !== 'before' ? ['count', box.id, '>=', needs.get(box.id) ?? null] : undefined;
        if (goal && f.v === 'cross') { rule(['touch', M, goal.id], [['win']], at); break; }
        if (goal && f.type !== 'mod') { rule(['touch', M, goal.id], [[end ?? 'win']], at, 'said', bring); break; }
        if (goal) { rule(['touch', M, goal.id], [['win']], at, 'said', bring); break; }
        if (has('under') || f.back || (f.v === 'climb' && bring)) rule(['touch', M, 'start'], [['win']], at, 'said', bring ?? undefined);
        else if (f.v === 'climb' && !end && !has('maze')) unsaid(f);
        else rule(['touch', M, 'exit'], [['win']], at, 'said', bring);
        break;
      }
      case 'guard': {
        const w = o && o !== me ? o : t.things.find((q) => kindOf(q) === 'ward');
        if (!w) { if (f.type !== 'mod') unsaid(f); break; }
        for (const q of t.things) if (q !== w && q !== me && (HARM.has(kindOf(q)) || q.move === `to:${M}` || q.move === `to:${w.id}`)) { if (q.move === 'still' || q.move === `to:${M}`) q.move = `to:${w.id}`; rule(['touch', q.id, w.id], harm(), at); }
        break;
      }
      case 'dig': {
        rule(['touch', M, 'soil'], [['gone', 'soil']], [f.s, f.e]);
        if (!has('under')) t.place.push({ form: 'under', at: [f.s, f.e], by: 'said' });
        const g = (o && o !== me ? o : undefined) ?? t.things.find((q) => q !== me && kindOf(q) === 'item');
        if (g) { counter(`have:${g.id}`); rule(['touch', M, g.id], [['gone', g.id], ['add', `have:${g.id}`, 1]], span(nouns.get(g))); }
        break;
      }
      case 'bounce': { if (ball) { ball.move = 'bounce'; done++; } else unsaid(f); break; }
      case 'jump': case 'fly': { if (o && o !== me) rule(['touch', M, o.id], harm(M), at, 'implied'); break; }
      case 'score': {
        if (num === undefined) break;
        if (end || f.type === 'cond' || f.type === 'goal') { if (two) for (const w of [1, 2]) { counter(`score@${w}`); rule(['count', `score@${w}`, '>=', num], [['win', w]], at); } else { counter('score'); rule(['count', 'score', '>=', num], [[end ?? 'win']], at); } }
        else if (x) { counter('score'); const r = rule(['touch', M, x.id], [['gone', x.id]], at); r.do = r.do.filter((d) => d[0] !== 'add').concat([['add', 'score', num]]); }
        else unsaid(f);
        break;
      }
      case 'cost': {
        const n = f.num?.n ?? 1, w = x ?? thing(f.subj);
        if (!w) { unsaid(f); break; }
        if ([f.subj, f.obj].some((q) => q?.noun?.kind === 'life')) { counter('life', lifeNum ?? 3); rule(['touch', M, w.id], [['add', 'life', -1]], at); break; }
        counter('score'); rule(['touch', M, w.id], [['gone', w.id], ['add', 'score', -n]], at);
        break;
      }
      case 'runout': {
        const a = [f.subj, f.obj].find((n) => n?.noun?.kind === 'air'), tm = [f.subj, f.obj].some(timeOf);
        if (a) { counter('air', null); rule(['every', 1], [['add', 'air', -1]], [a.s, a.e], 'implied'); rule(['count', 'air', '<=', 0], [['lose']], at); }
        else if (tm) rule(['after', null], [['lose']], at);
        else if (lifeNP) harm(); else if (x) rule(['none', x.id], [[end ?? 'win']], at); else unsaid(f);
        break;
      }
      case 'win': case 'lose': {
        if (f.type === 'before') { const q = f.subj; if (timeOf(q)) rule(['after', null], [['lose']], at); break; }
        if (f.v === 'lose' && o && o !== me) { rule(['none', o.id], [['lose']], at); break; }
        if (f.num?.unit === '점') { counter('score'); rule(['count', 'score', '>=', f.num.n], [[f.v]], at); }
        else if (f.num?.unit === '초') rule(['after', f.num.n], [[f.v]], at);
        break;
      }
      case 'be': {
        // 해 뜰 때까지, until sunrise
        if (f.type === 'until' && timeOf(f.subj)) rule(['after', null], [['win']], at);
        break;
      }
      case 'steer': { if (o === me || s === me) done++; const g = thing(f.to); if (g && g !== me) rule(['touch', M, g.id], [['win']], at); break; }
      case 'restart': { const g = frames.slice(0, frames.indexOf(f)).filter((q) => q.type === 'cond').at(-1), w = g && [thing(g.obj), thing(g.to), thing(g.with), thing(g.subj)].find((q) => q && q !== me); const r = w && t.rules.find((q) => q.when[0] === 'touch' && q.when.includes(w.id)); if (r) { r.do = [['back', M]]; done++; } else unsaid(f); break; }
      case 'pull': unsaid(f); break;
    }
  }
  // until sunrise, before sunset: a time with no verb of its own
  for (const n of nps) if (timeOf(n) && !t.rules.some((r) => r.when[0] === 'after')) {
    const head = text.slice(0, n.s).toLowerCase();
    if (/^밤새/.test(n.word) || /(until|till)\s+(the\s+)?$/.test(head) || /까지/.test(text.slice(n.e, n.e + 3))) rule(['after', null], [['win']], [n.s, n.e]);
    else if (/before\s+(the\s+)?$/.test(head) || /전에/.test(text.slice(n.e, n.e + 4))) rule(['after', null], [['lose']], [n.s, n.e]);
  }
  for (const n of p.nums) if (n.unit === '초' && !t.rules.some((r) => r.when[0] === 'after')) rule(['after', n.n], [[/(안에|within|in\s)/.test(text.slice(Math.max(0, n.s - 8), n.e + 4)) ? 'lose' : 'win']], [n.s, n.e]);
  if (lifeNP) { counter('life', lifeNum ?? 3); rule(['count', 'life', '<=', 0], [['lose']], [lifeNP.s, lifeNP.e]); }

  // ---- what the words mean without saying it
  const mean = (r: string, id: string): boolean => t.rules.some((q) => q.when[0] === r && q.when.slice(1).includes(id));
  if (two && ball) { if (t.things.some((x) => x.id === M)) { for (const [side, w] of [['right', 1], ['left', 2]] as const) { counter(`score@${w}`); rule(['leave', ball.id, side], [['add', `score@${w}`, 1]], ball.at, 'implied'); } if (!t.rules.some((r) => r.do.some((d) => d[0] === 'win'))) for (const w of [1, 2]) rule(['count', `score@${w}`, '>=', null], [['win', w]], null, 'open'); } }
  else if (ball && ball !== me) ballOut();
  if (ball && ball !== me) ball.move = 'bounce';
  for (const x of t.things) {
    if (x === me || x.who || x === ball) continue;
    const k = kindOf(x), hit = mean('touch', x.id);
    if (HARM.has(k) || x.move.startsWith('to:')) {
      const meets = t.rules.some((q) => q.when[0] === 'touch' && q.when.includes(x.id) && (q.when.includes(M) || t.rules.some((z) => z.when.includes('shot') && z.when.includes(x.id)) && false));
      if (!meets && !t.things.some((q) => kindOf(q) === 'ward')) rule(['touch', M, x.id], harm(M), x.at, 'implied');
    } else if (!hit && !mean('cover', x.id) && !mean('none', x.id)) {
      if (k === 'goal') rule(['touch', M, x.id], [['win']], x.at, 'implied');
      else if (k === 'item' || k === 'key') { counter('score'); rule(['touch', M, x.id], [['gone', x.id], ['add', 'score', 1]], x.at, 'implied'); }
      else if (k === 'box' || k === 'mark') { const b = t.things.find((q) => kindOf(q) === 'box'), m = t.things.find((q) => kindOf(q) === 'mark'); if (b && m) { rule(['touch', M, b.id], [['push', b.id]], b.at, 'implied'); rule(['cover', b.id, m.id], [['win']], m.at, 'implied'); } }
      else if (k === 'brick' && ball) { rule(['touch', ball.id, x.id], [['gone', x.id]], x.at, 'implied'); rule(['none', x.id], [['win']], x.at, 'implied'); }
    }
  }
  if (uses('dig').length && !t.rules.some((r) => r.when.includes('start'))) { /* it may stay below */ }
  // Going back up counts once something was brought from below.
  for (const r of t.rules) if (r.when[0] === 'touch' && r.when[2] === 'start') { const h = t.counts.find((c) => c.id.startsWith('have:')); if (h && !r.if) r.if = ['count', h.id, '>=', needs.get(h.id) ?? null]; }

  // What is shot is meant for what does harm, when nothing else is named.
  if (t.rules.some((r) => r.when[0] === 'key') && !t.rules.some((r) => r.when[1] === 'shot')) for (const x of t.things) if (!x.who && x.id !== 'shot' && HARM.has(kindOf(x))) rule(['touch', 'shot', x.id], [['gone', x.id], ['gone', 'shot']], x.at, 'implied');

  // ---- how each moves, where the sentence does not say
  const covers = t.rules.some((r) => r.when[0] === 'cover'), falls = t.things.some((x) => !x.who && x.move === 'down'), rises = t.things.some((x) => !x.who && x.move === 'up');
  const grows = t.rules.some((r) => r.do.some((d) => d[0] === 'grow' && d[1] === M));
  if (has('river') && !t.things.some((x) => !x.who && x.move !== 'still')) for (const x of t.things) if (!x.who && (HARM.has(kindOf(x)) || kindOf(x) === 'item')) x.move = 'down';
  for (const x of t.things) if (!x.who && x.move === 'still') {
    const k = kindOf(x);
    if (k === 'car' || (has('lanes') && HARM.has(k))) x.move = 'across';
    else if (k === 'foe') x.move = t.rules.some((r) => r.when[0] === 'touch' && r.when.includes('shot') && r.when.includes(x.id)) && !has('maze') ? 'down' : 'roam';
    else if (k === 'hero') { if (!t.rules.some((r) => r.when[0] === 'touch' && r.when.includes(x.id) && r.do.some((d) => d[0] === 'win'))) x.move = 'roam'; }
    else if (k === 'rock' && (falls || (!has('maze') && !covers && !has('under') && !has('lanes') && t.rules.some((r) => r.when[0] === 'after' || r.when[0] === 'every')))) x.move = 'down';
    if (x.move !== 'still' && x.n === 1 && nouns.get(x)?.num === undefined && !isKo && /s$/.test(nouns.get(x)?.word ?? '')) x.n = 'many';
  }
  // What does harm and is not said to stand still goes about.
  for (const x of t.things) if (!x.who && x.move === 'still' && !['rock', 'item', 'ward'].includes(kindOf(x)) && nouns.get(x)?.noun?.kind !== 'mark' && t.rules.some((r) => r.when[0] === 'touch' && r.when.includes(M) && r.when.includes(x.id) && r.do.some((d) => d[0] === 'lose' || (d[1] === 'life')))) x.move = 'roam';
  const crossed = uses('cross').length > 0;
  if (crossed && has('river')) for (const x of t.things) if (!x.who && ['down', 'roam'].includes(x.move)) x.move = 'across';
  const moving = t.things.some((x) => !x.who && x.move === 'down') || (has('river') && !crossed);
  for (const x of t.things) if (x.who) x.move = grows ? 'keys-turn' : covers ? 'keys-step' : two && ball ? 'keys-y' : ball || ((moving || falls || rises) && !has('lanes') && !has('maze') && !has('under') && !crossed) ? 'keys-x' : 'keys-xy';

  // Who only goes from side to side is met by what comes down.
  if (me.move === 'keys-x' && !ball) for (const x of t.things) if (!x.who && (x.move === 'still' || x.move === 'roam') && t.rules.some((r) => r.when[0] === 'touch' && r.when.includes(M) && r.when.includes(x.id) && !r.do.some((d) => d[0] === 'win'))) { x.move = 'down'; if (nouns.get(x)?.num !== undefined) x.n = 'many'; }

  // ---- an end the sentence leaves open
  const ends = (w: string): boolean => t.rules.some((r) => r.do.some((d) => d[0] === w));
  if (!ends('win')) {
    const c = t.counts.find((q) => q.id === 'score') ?? t.counts.find((q) => q.id.startsWith('have:') && kindOf(t.things.find((x) => `have:${x.id}` === q.id)) !== 'key'), shot = t.rules.find((r) => r.when[0] === 'touch' && r.when[1] === 'shot');
    if (!c && t.rules.some((r) => r.do.some((d) => d[0] === 'open'))) rule(['touch', M, 'exit'], [['win']], null, 'open');
    else if (c) rule(['count', c.id, '>=', null], [['win']], null, 'open');
    else if (shot) { counter('score'); shot.do.push(['add', 'score', 1]); rule(['count', 'score', '>=', null], [['win']], null, 'open'); }
    else if (!t.rules.some((r) => r.when[0] === 'after')) rule(['after', null], [['win']], null, 'open');
  }
  if (!ends('lose') && !two) rule(['after', null], [['lose']], null, 'open');
  // Two rules that end it by the clock, one each way, cannot both be meant.
  const clock = t.rules.filter((r) => r.when[0] === 'after');
  if (clock.length > 1) { const said = clock.find((r) => r.by !== 'open') ?? clock[0]; t.rules = t.rules.filter((r) => r.when[0] !== 'after' || r === said); }

  // A thing no rule has a use for is not understood: it would only stand there. (Of what comes in the sentence, not
  // of who the keys move.) What it was takes its place among the unread, and with it the rule of a verb about it.
  for (const x of [...t.things]) if (!x.who && x.at && !t.rules.some((r) => r.when.includes(x.id) || r.do.some((d) => d.includes(x.id))) && !t.things.some((q) => q.move === `to:${x.id}`)) {
    t.things.splice(t.things.indexOf(x), 1); t.place = t.place.filter((q) => q.of !== x.id); t.unread.push({ at: x.at, why: nouns.get(x)?.noun ? 'rule' : 'word' });
  }

  // ---- what was not understood
  audit();
  t.unread.sort((a, b) => a.at![0] - b.at![0]);
  const all = counted(text), miss = all.filter((k) => t.unread.some((u) => u.at![0] < k.e && u.at![1] > k.s));
  const said = t.rules.filter((r) => r.by === 'said').length;
  if (!said || !all.length || miss.length * 2 > all.length || !t.things.some((x) => x.who)) return { v: 1, text, ok: false, things: [], place: [], counts: [], rules: [], feel: [], unread: all.map((k) => ({ at: [k.s, k.e], why: 'word' })) };
  return t;

  /**
   * Every word must have come to something. A word that was read and is in no cell of the table (a number, a
   * `not`, a place, a verb that changed nothing) is as little understood as one that was never read.
   */
  function audit(): void {
    const cells = JSON.stringify([t.rules.map((r) => [r.when, r.if, r.do]), t.counts, t.place.map((q) => q.n), t.things.map((q) => q.n)]), number = (n: number): boolean => new RegExp(`[\\[,:]-?${n}[\\],}]`).test(cells);
    const does = (d: string, x?: string): boolean => t.rules.some((r) => r.do.some((e) => e[0] === d && (x === undefined || e[1] === x))), when = (w: string): boolean => t.rules.some((r) => r.when[0] === w), said = (d: string): boolean => t.rules.some((r) => r.by !== 'open' && r.do.some((e) => e[0] === d));
    const NEUTRAL = /^(게임|놀이|퍼즐|대결|시합|키보드|game|puzzle|match|duel|keyboard)$/i;
    const has = (n: NP): boolean => {
      if (n.num !== undefined && n.num !== 1 && !number(n.num)) return false;
      if (n === twoNP) return true;
      if (n.pro) return n.pro !== 'it' || !!thing(n);
      switch (n.noun?.kind) {
        case 'game': return NEUTRAL.test(n.word);
        case 'place': if (n.noun.form === 'open') { if (!t.feel.some((q) => q.at![0] === n.s)) t.feel.push({ at: [n.s, n.e] }); return true; } return t.place.some((q) => q.form === n.noun!.form);
        case 'time': return when('after');
        case 'air': return t.counts.some((c) => c.id === 'air');
        case 'life': return t.counts.some((c) => c.id === 'life');
        case 'score': return t.counts.some((c) => c.id.startsWith('score'));
        case 'shot': return when('key');
        case 'floor': return t.rules.some((r) => r.when[2] === 'soil' || (r.when[0] === 'leave' && r.when[2] === 'bottom'));
        case 'body': return when('touch-self');
        case 'edge': return when('leave');
      }
      const x = ids.get(key(n));
      return !!x && t.things.includes(x);
    };
    const fits = (k: Fact): boolean => {
      switch (k.k) {
        case 'all': return when('none') || when('cover');
        case 'more': return does('faster') || does('grow');
        case 'back': return does('back') || does('push') || t.rules.some((r) => r.when.includes('start'));
        case 'neg': return !frames.some((f) => f.neg && t.unread.some((u) => u.at![0] === f.s));
        case 'num': return k.n === 1 || number(k.n!);
        case 'side': return t.place.some((q) => q.form.startsWith('from-'));
        case 'first': return two || t.rules.some((r) => r.if);
        case 'speed': return t.things.some((q) => q.speed !== undefined);
        case 'dir': return frames.some((f) => ['climb', 'dig', 'fall', 'rise', 'push', 'escape', 'reach', 'cover'].includes(f.v) && !idle.has(f));
      }
    };
    const GLUE = /^(때|때까지|때마다|동안|안에|전에|전까지|까지|쪽에서|옆에서|위에서|위를|속에서|안에서|밑에서|사이로|사이를|시작.*|if|when|whenever|once|until|till|before|while|then|also|just|always|too|there|out|off|over|away|around|across|into|onto|from|between|through|against|under|up|down|back|both|every|each|all|only|not|without|don't|no|never|first|gets?|getting|got|keeps?|being|within|seconds?|cannot|can't|along|inside|past|sides?|directions?|또는|or|own)$/i;
    for (const k of ts) {
      if (words.includes(k.w.toLowerCase()) || (isKo && words.includes(bare(k.w)))) continue;
      if (t.unread.some((u) => u.at![0] < k.e && u.at![1] > k.s)) continue;
      const on = (x: { s: number; e: number }): boolean => x.s < k.e && x.e > k.s, fs = frames.filter(on), ns = nps.filter(on), ms = p.nums.filter(on), as = p.facts.filter(on), feels = t.feel.some((q) => q.at![0] < k.e && q.at![1] > k.s);
      if (!k.used) { t.unread.push({ at: [k.s, k.e], why: 'word' }); continue; }
      if (feels) continue;
      const bad = as.some((x) => !fits(x)) || ms.some((x) => !number(x.n)) || ns.some((x) => !has(x)) || (fs.length > 0 && fs.every((f) => idle.has(f) || (f.v === 'win' && !said('win')) || (f.v === 'lose' && !said('lose'))));
      if (bad || (!fs.length && !ns.length && !ms.length && !as.length && !feels && !(COLOR[k.w.toLowerCase()] ?? SIZE[k.w.toLowerCase()] ?? SPEED[k.w.toLowerCase()]) && !GLUE.test(k.w))) t.unread.push({ at: [k.s, k.e], why: 'rule' });
    }
  }
}

const bare = (w: string): string => { for (const p of functionWords.ko.particles as string[]) if (w.length - p.length >= 1 && w.endsWith(p)) return w.slice(0, -p.length); return w; };
/** The words of a sentence that count: all but the function words. */
export function counted(text: string): { s: number; e: number; w: string }[] {
  const isKo = /[가-힣]/.test(text), words = (isKo ? functionWords.ko : functionWords.en).words as string[];
  return toks(text.normalize('NFC').trim()).filter((k) => !words.includes(k.w.toLowerCase()) && !(isKo && words.includes(bare(k.w))));
}
export const missed = (t: Table): { of: number; n: number } => { const all = counted(t.text); return { of: all.length, n: all.filter((k) => t.unread.some((u) => u.at![0] < k.e && u.at![1] > k.s)).length }; };
export { korean };
