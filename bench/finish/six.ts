// The six lines of the finish exam (docs/FINISH-2026-12-23.ko.md, fixed before any run) as sums over what was measured. No model, no money.
// A line is `met` or `not met` by the user's own words: half is half, 90% is 90%. How far chance reaches is said beside it, and is no condition. `cannot tell`:
// runs are missing, or there is too little of what is counted; it does not count as won.
import { rng } from '../../scripts/ttvg.ts';

export type Says = 'met' | 'not met' | 'cannot tell';
export interface Run { game: string; rep: number; arm: string; usd: number; seconds: number; /** Ended by a cap: it keeps nothing whole. */ cut?: boolean; /** It looked at the checkers: no run. */ void?: boolean; starts: boolean; kept: number; of: number; verify: 'ok' | 'wrong' | 'none'; planted?: { planted: number; caught: number } }
/** One covered question: the arm it chose, or none. Each pair is asked both ways round. */
export interface Asked { game: string; rep: number; a: string; b: string; chose?: string }
/** One talk of the sixth line: how often "that is not it" was said before "that is it". */
export interface Talk { game: string; arm: string; said: number }
export interface Line { line: 1 | 2 | 3 | 4 | 5 | 6; against?: string; says: Says; value: string; note?: string }
export interface Exam { runs: Run[]; asked?: Asked[]; talks?: Talk[]; /** Whether the ruler of the sixth line was right on games with known answers. */ personFit?: boolean; rivals?: string[]; /** Games and repetitions a whole exam has. */ games?: number; reps?: number; /** How many ways are tried against the rivals: the chance of error is shared among them. */ candidates?: number }
export const RIVALS = ['web', 'godot'], HALF = 0.5, CAUGHT = 0.9, FEW = 10, GAMES_PLANTED = 8, LUCK = 'met, but it may be chance';

// ---------- chance ----------

/** The value a t distribution stays below with probability 1 - `alpha`. */
export function tEdge(alpha: number, df: number): number {
  // Simpson's rule on t = tan(u) * sqrt(df), where the density is cos(u)^(df-1).
  const area = (to: number): number => { const n = 2000, h = to / n; let s = 0; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * Math.cos(i * h) ** (df - 1); return s * h / 3; };
  const half = area(Math.PI / 2);
  let lo = 0, hi = Math.PI / 2;
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (0.5 + area(m) / half / 2 < 1 - alpha) lo = m; else hi = m; }
  return Math.tan(lo) * Math.sqrt(df);
}
/** The chance of `k` or fewer of `n` when each comes with probability `p`. */
export function atMost(k: number, n: number, p: number): number { let c = (1 - p) ** n, s = 0; for (let i = 0; i <= k; i++) { s += c; c = c * (n - i) / (i + 1) * p / (1 - p); } return Math.min(1, s); }
/** Of every way to turn the signs of the differences round, the share whose sum is as low as the one seen, or lower. */
export function flips(d: number[]): number { const seen = d.reduce((a, b) => a + b, 0); let n = 0; for (let m = 0; m < 2 ** d.length; m++) { let s = 0; for (let i = 0; i < d.length; i++) s += m >> i & 1 ? -d[i] : d[i]; if (s <= seen + 1e-9) n++; } return n / 2 ** d.length; }

const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const alphaOf = (e: Exam): number => 0.05 / (e.candidates ?? 1);
const gamesOf = (e: Exam): string[] => [...new Set(e.runs.map((r) => r.game))].sort();
const runsOf = (e: Exam, arm: string, game?: string): Run[] => e.runs.filter((r) => r.arm === arm && !r.void && (game === undefined || r.game === game));
const whole = (r: Run): boolean => !r.cut && r.starts && r.kept === r.of;
/** Whether every game has all its repetitions on this side: a line is never met on part of the exam. */
const complete = (e: Exam, arm: string): boolean => { const g = gamesOf(e); return g.length >= (e.games ?? 12) && g.every((x) => runsOf(e, arm, x).length >= (e.reps ?? 3)); };

// ---------- lines 1 and 2: half the money, half the time ----------

export interface Ratio { ratio: number; low: number; high: number; games: number }
/** The arm over the rival: game by game the mean of its runs, then the geometric mean of the games, and how far chance reaches either way. */
export function ratio(e: Exam, arm: string, rival: string, of: (r: Run) => number): Ratio | undefined {
  const l = gamesOf(e).map((g) => [runsOf(e, arm, g), runsOf(e, rival, g)]).filter(([a, b]) => a.length && b.length).map(([a, b]) => Math.log(mean(a.map(of)) / mean(b.map(of))));
  if (l.length < 2) return undefined;
  const m = mean(l), by = tEdge(alphaOf(e), l.length - 1) * Math.sqrt(sum(l.map((x) => (x - m) ** 2)) / (l.length - 1) / l.length);
  return { ratio: Math.exp(m), low: Math.exp(m - by), high: Math.exp(m + by), games: l.length };
}
function half(e: Exam, line: 1 | 2, arm: string, rival: string): Line {
  const r = ratio(e, arm, rival, line === 1 ? (x) => x.usd : (x) => x.seconds);
  if (!r) return { line, against: rival, says: 'cannot tell', value: 'no games of both' };
  const all = complete(e, arm) && complete(e, rival), note = [...(r.ratio <= HALF && r.high > HALF ? [LUCK] : []), ...(all ? [] : ['not all runs are there'])].join('; ');
  return { line, against: rival, says: r.ratio > HALF ? 'not met' : all ? 'met' : 'cannot tell', value: `${r.ratio.toFixed(2)} of the rival's (${r.low.toFixed(2)} to ${r.high.toFixed(2)})`, ...(note ? { note } : {}) };
}

// ---------- line 3: whole requests ----------

function request(e: Exam, arm: string, rival: string): Line {
  const a = runsOf(e, arm), b = runsOf(e, rival), x = a.filter(whole).length, y = b.filter(whole).length, all = complete(e, arm) && complete(e, rival), up = x / (a.length || 1) >= y / (b.length || 1);
  // How likely the count is reached by a way that keeps a tenth less of its games than the rival does.
  const worse = Math.max(0, y / (b.length || 1) - 0.1), luck = a.length ? 1 - atMost(y - 1, a.length, Math.max(1e-9, Math.min(1 - 1e-9, worse))) : 1;
  return { line: 3, against: rival, says: !up ? 'not met' : all ? 'met' : 'cannot tell', value: `${x} of ${a.length} kept whole, the rival ${y} of ${b.length}`, note: `a way that keeps a tenth less would reach the rival's count ${pct(luck)} of the time${all ? '' : '; not all runs are there'}` };
}

// ---------- line 4: wrong games found ----------

export interface Caught { planted: number; caught: number; games: number; low: number; high: number; own: number; ownCaught: number; right: number; falseAlarms: number }
export function caught(e: Exam, arm: string): Caught {
  const runs = runsOf(e, arm), right = runs.filter(whole), own = runs.filter((r) => !r.cut && !whole(r)), alarms = right.filter((r) => r.verify === 'wrong');
  // A check that calls the right game wrong, or is not there, has found nothing.
  const by = gamesOf(e).map((g) => right.filter((r) => r.game === g && r.planted?.planted).map((r) => [r.planted!.planted, r.verify === 'ok' ? r.planted!.caught : 0])).filter((l) => l.length).map((l) => [sum(l.map((x) => x[0])), sum(l.map((x) => x[1]))]);
  const next = rng(`finish line 4 ${arm}`), shares: number[] = [];
  for (let i = 0; by.length && i < 10000; i++) { let n = 0, k = 0; for (let j = 0; j < by.length; j++) { const [p, c] = by[Math.floor(next() * by.length)]; n += p; k += c; } shares.push(k / n); }
  shares.sort((a, b) => a - b);
  const at = (q: number): number => shares[Math.min(shares.length - 1, Math.max(0, Math.floor(q * shares.length)))] ?? 0, alpha = alphaOf(e);
  return { planted: sum(by.map((x) => x[0])), caught: sum(by.map((x) => x[1])), games: by.length, low: at(alpha), high: at(1 - alpha), own: own.length, ownCaught: own.filter((r) => r.verify === 'wrong').length, right: right.length, falseAlarms: alarms.length };
}
/** So many planted defects must be there that finding all of them says more than 90%: 29 at 5%, 36 at 2.5%. */
export const enough = (alpha: number): number => Math.ceil(Math.log(alpha) / Math.log(CAUGHT));
function checking(e: Exam, arm: string): Line {
  const c = caught(e, arm), alpha = alphaOf(e), all = complete(e, arm), share = c.planted ? c.caught / c.planted : 0, value = `${c.caught} of ${c.planted} planted (${pct(c.low)} to ${pct(c.high)}), ${c.ownCaught} of ${c.own} of its own wrong games; ${c.falseAlarms} of ${c.right} right games called wrong`;
  const few = c.own < FEW ? [`${c.own} wrong games of its own are too few to say anything of them`] : [], say = (says: Says, ...why: string[]): Line => { const note = [...why, ...few, ...(all ? [] : ['not all runs are there'])].join('; '); return { line: 4, says, value, ...(note ? { note } : {}) }; };
  // Its own mistakes can only take the line away: they are too few to win it.
  if (c.own && c.ownCaught / c.own < CAUGHT && atMost(c.ownCaught, c.own, CAUGHT) < alpha) return say('not met', 'it let its own mistakes pass');
  if (c.planted && share < CAUGHT) return say('not met');
  if (c.planted < enough(alpha) || c.games < GAMES_PLANTED) return say('cannot tell', 'too few planted');
  if (c.own && c.ownCaught / c.own < CAUGHT) return say('cannot tell', 'it let some of its own mistakes pass');
  return say(all ? 'met' : 'cannot tell', ...(c.low < CAUGHT ? [LUCK] : []));
}

// ---------- line 5: the covered look ----------

export function looks(e: Exam, arm: string, rival: string): { won: number; lost: number; even: number; missing: number } {
  const out = { won: 0, lost: 0, even: 0, missing: 0 };
  for (const r of runsOf(e, arm)) {
    const o = runsOf(e, rival, r.game).find((x) => x.rep === r.rep);
    if (!o) continue;
    // A game that does not start has nothing to show, and has lost.
    if (r.starts !== o.starts) { if (r.starts) out.won++; else out.lost++; continue; }
    if (!r.starts) { out.even++; continue; }
    const l = (e.asked ?? []).filter((x) => x.game === r.game && x.rep === r.rep && [x.a, x.b].includes(arm) && [x.a, x.b].includes(rival)), one = l.find((x) => x.a === arm), two = l.find((x) => x.a === rival);
    if (!one || !two) out.missing++; else if (one.chose && one.chose === two.chose) { if (one.chose === arm) out.won++; else out.lost++; } else out.even++;
  }
  return out;
}
function picture(e: Exam, arm: string, rival: string): Line {
  const l = looks(e, arm, rival), all = complete(e, arm) && complete(e, rival) && !l.missing;
  return { line: 5, against: rival, says: l.won < l.lost ? 'not met' : all ? 'met' : 'cannot tell', value: `chosen ${l.won} times, the rival ${l.lost}, neither ${l.even}`, ...(all ? {} : { note: `${l.missing} pairs not asked, or not all runs are there` }) };
}

// ---------- line 6: "that is not it" ----------

function saying(e: Exam, arm: string, rival: string): Line {
  const t = e.talks ?? [], of = (a: string, g: string): number | undefined => t.find((x) => x.arm === a && x.game === g)?.said, games = [...new Set(t.map((x) => x.game))].sort().filter((g) => of(arm, g) !== undefined && of(rival, g) !== undefined), d = games.map((g) => of(arm, g)! - of(rival, g)!);
  if (!games.length) return { line: 6, against: rival, says: 'cannot tell', value: 'no talks' };
  const s = sum(d), p = flips(d), value = `${sum(games.map((g) => of(arm, g)!))} times in ${games.length} games, the rival ${sum(games.map((g) => of(rival, g)!))} (by chance ${pct(p)})`;
  // A person nobody has tried on games with known answers says nothing, for or against.
  if (!e.personFit) return { line: 6, against: rival, says: 'cannot tell', value, note: 'the ruler was not right on the games with known answers' };
  return { line: 6, against: rival, says: s >= 0 ? 'not met' : p <= alphaOf(e) && games.length >= (e.games ?? 12) ? 'met' : 'cannot tell', value };
}

// ---------- all of them ----------

/** Every line of one arm, against each rival: "the better of the two" is met by beating both. */
export function lines(e: Exam, arm: string): Line[] {
  const rivals = e.rivals ?? RIVALS;
  return [...rivals.map((r) => half(e, 1, arm, r)), ...rivals.map((r) => half(e, 2, arm, r)), ...rivals.map((r) => request(e, arm, r)), checking(e, arm), ...rivals.map((r) => picture(e, arm, r)), ...rivals.map((r) => saying(e, arm, r))];
}
/** One answer a line: the worst of its rivals'. */
export function answers(e: Exam, arm: string): Says[] {
  const all = lines(e, arm);
  return [1, 2, 3, 4, 5, 6].map((n) => { const s = all.filter((l) => l.line === n).map((l) => l.says); return s.includes('not met') ? 'not met' : s.includes('cannot tell') ? 'cannot tell' : 'met'; });
}
/** Why an arm need not be run any further: line 1 or 4 is lost beyond chance. Nothing is ever won early, so looking after each step gives chance nothing. */
export function over(e: Exam, arm: string): string | undefined {
  for (const r of e.rivals ?? RIVALS) { const x = ratio(e, arm, r, (y) => y.usd); if (x && x.games >= 6 && x.low > HALF) return `it costs ${x.ratio.toFixed(2)} of ${r}, ${x.low.toFixed(2)} at the least`; }
  const c = caught(e, arm), alpha = alphaOf(e);
  if (c.own && atMost(c.ownCaught, c.own, CAUGHT) < alpha) return `it saw ${c.ownCaught} of ${c.own} of its own wrong games`;
  if (c.planted >= enough(alpha) && c.games >= 6 && c.high < CAUGHT) return `it finds ${pct(c.caught / c.planted)} of what is planted, ${pct(c.high)} at the most`;
  return undefined;
}
export function table(e: Exam, arms: string[]): string {
  const l = ['| way | line | against | | measured | note |', '|---|---|---|---|---|---|'];
  for (const a of arms) for (const x of lines(e, a)) l.push(`| ${a} | ${x.line} | ${x.against ?? '90%'} | ${x.says} | ${x.value} | ${x.note ?? ''} |`);
  l.push('', '| way | 1 money | 2 time | 3 request | 4 checking | 5 picture | 6 "not it" | goes on |', '|---|---|---|---|---|---|---|---|');
  for (const a of arms) l.push(`| ${a} | ${answers(e, a).join(' | ')} | ${over(e, a) ?? 'yes'} |`);
  return l.join('\n');
}
