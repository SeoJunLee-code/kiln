// The sixth line of the finish exam: how often somebody says "that is not it" before "that is it" (docs/FINISH-2026-12-23.ko.md, 3).
// The maker hears one sentence. The person has a picture and ten facts in mind (a locked card), plays what was made, and says of each fact whether
// it is so. The first that is not is said to the maker, in the words the card has for it: how well somebody writes changes no count. The person
// is told of no ways, sees the player's pictures and HOW.txt alone, and is a new one each time. `talk` and `fit` cost money unless --fake (nobody is asked) or --rehearse
// (the real Claude Code with its real tools, and a made-up API on this machine: bench/versus3/mock.ts).
//   node bench/finish/person.ts talk --out DIR [--only g01,g02] [--arm A,B] [--fake | --rehearse]    one talk for each game and way
//   node bench/finish/person.ts fit --out DIR [--only g01] [--fake]                     the person tried on games whose answer is known
//   node bench/finish/person.ts report DIR                                              the counts, and whether the person can be used
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { jsonObjects } from '../../scripts/answers.ts';
import { BUILD, claudeArgs, JUDGE } from '../../scripts/ttvg.ts';
import { missing, runAgent, screen } from '../versus3/agent.ts';
import { refDir } from '../versus3/broken.ts';
import { LINE, plugs, prepare, type Plug, wayEnv } from '../versus3/kit.ts';
import { mock, type Say, shut } from '../versus3/mock.ts';
import { WAYS, type Way } from '../versus3/player.ts';
import { apart, draw, GAMES, lookedIn } from '../versus3/pool.ts';

export interface Fact { n: number; fact: string; say: string; twist?: boolean }
export interface Break { fact: number; file: string; from: string; to: string }
export interface Card { game: string; first: string; /** How the right game is played: its HOW.txt when the person is tried on it. */ how: string; facts: Fact[]; breaks: Break[] }
/** What the person saw: the facts that are not so, and a sentence of their own when all are and it is still another picture. */
export interface Seen { wrong: number[]; own?: string; usd: number; broke?: string }
export interface Made { usd: number; seconds: number; broke?: string; cut?: boolean }
export interface Talked { game: string; arm: string; /** What counts: 0 to MOST, MOST + 1 when it never was it. */ said: number; words: string[]; facts: number[]; own: number; it: boolean; usd: { maker: number; person: number }; seconds: number; void?: string }
export const MOST = 6, MAKER = { usd: 1.5, seconds: 2400 }, PERSON = { usd: 0.25, seconds: 420, looks: 4 };
/** Dollars a folder may cost, looked at before each talk: for a talk with one way so much a game, for all trials together. `BACK` is kept back for the one that begins. */
export const CAPS = { talk: 1.6, fit: 10 }, BACK = 2;

/** One talk. `make(undefined)` makes the game from the first sentence, `make(words)` goes on from there; `see` is a new person each time. */
export async function talk(card: Card, arm: string, o: { make: (words?: string) => Promise<Made>; see: () => Promise<Seen> }): Promise<Talked> {
  const t: Talked = { game: card.game, arm, said: 0, words: [], facts: [], own: 0, it: false, usd: { maker: 0, person: 0 }, seconds: 0 };
  let words: string | undefined;
  for (;;) {
    const m = await o.make(words); t.usd.maker += m.usd; t.seconds += m.seconds;
    if (m.broke) { t.void = m.broke; return t; }
    // Out of money or time: what there is by then is never "it".
    if (m.cut) { t.said = MOST + 1; return t; }
    const s = await o.see(); t.usd.person += s.usd;
    if (s.broke) { t.void = s.broke; return t; }
    const f = card.facts.find((x) => s.wrong.includes(x.n));
    if (!f && !s.own) { t.it = true; t.said = t.words.length; return t; }
    if (t.words.length === MOST) { t.said = MOST + 1; return t; }
    words = f ? f.say : s.own!; t.words.push(words); t.facts.push(f?.n ?? 0); if (!f) t.own++;
  }
}

/** The right page with some facts made untrue, and what mends one when it is said. The person is held against it. */
export function known(card: Card, facts: number[]): { dir: string; mend: (words: string) => void; drop: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'finish-known-')), left = new Set(facts), of = (n: number): Break => { const b = card.breaks.find((x) => x.fact === n); if (!b) throw new Error(`${card.game}: nothing makes fact ${n} untrue`); return b; };
  const write = (): void => {
    rmSync(join(dir, 'game'), { recursive: true, force: true }); cpSync(refDir(card.game, 'web'), join(dir, 'game'), { recursive: true }); writeFileSync(join(dir, 'game', 'HOW.txt'), card.how);
    for (const n of left) { const b = of(n), at = join(dir, 'game', b.file), text = readFileSync(at, 'utf8'); if (text.split(b.from).length !== 2) throw new Error(`${card.game}: what makes fact ${n} untrue is ${text.split(b.from).length - 1} times in ${b.file}`); writeFileSync(at, text.replace(b.from, () => b.to)); }
  };
  write();
  return { dir: join(dir, 'game'), mend: (words) => { const f = card.facts.find((x) => x.say === words); if (f && left.delete(f.n)) write(); }, drop: () => rmSync(dir, { recursive: true, force: true }) };
}
/** For each card the right game, one with one fact untrue and one with three: which, by the card's own order of breaks turned by its number. */
export const trials = (cards: Card[]): { card: Card; facts: number[] }[] => cards.flatMap((card, i) => { const all = [...new Set(card.breaks.map((b) => b.fact))], at = (k: number): number => all[(i + k) % all.length]; return [[], [at(0)], [at(1), at(2), at(3)]].map((facts) => ({ card, facts })); });
export interface Tried { game: string; facts: number[]; said: number; /** Facts the last person called untrue or a second person judged otherwise. */ second?: { same: number; of: number } }
/** Fixed before a trial: 11 of 12 right games are "it" at once, 20 of 24 broken ones take as many words as things are wrong, 9 of 10 facts are judged alike twice. */
export function fits(t: Tried[]): { fit: boolean; right: string; broken: string; alike: string } {
  const right = t.filter((x) => !x.facts.length), broken = t.filter((x) => x.facts.length), a = right.filter((x) => x.said === 0).length, b = broken.filter((x) => x.said === x.facts.length).length, two = t.flatMap((x) => (x.second ? [x.second] : [])), same = two.reduce((n, x) => n + x.same, 0), of = two.reduce((n, x) => n + x.of, 0);
  return { fit: right.length >= 12 && broken.length >= 24 && a >= Math.ceil(11 / 12 * right.length) && b >= Math.ceil(20 / 24 * broken.length) && of > 0 && same / of >= 0.9, right: `${a}/${right.length}`, broken: `${b}/${broken.length}`, alike: `${same}/${of}` };
}

// ---------- the two of them ----------

export const cardOf = (game: string): Card => JSON.parse(readFileSync(new URL(`cards/${game}.json`, GAMES), 'utf8')) as Card;
const KEYS = 'the arrow keys, Space, Enter, Escape, P and the left mouse button';
export const makerPrompt = (first: string, way: Way, plug?: Plug): string => `Somebody wants a game and says:\n\n${first}\n\nMake it. Put every file of the game in ./game. ${plug?.instead ?? LINE[way]}${plug?.says ? ` ${plug.says}` : ''} It is played in a view of 960 x 540 with ${KEYS}, and nothing else. Write in game/HOW.txt, in at most three lines, how it is played. Then stop: they will play it and tell you what is not as they meant it. Do not ask questions.`;
export const wordsPrompt = (words: string): string => `They have played it and say:\n\n${words}\n\nChange the game so that it is as they mean it, keep game/HOW.txt true, and stop.`;
/** Names of ways and tools: they would tell the person who made it. */
export const covered = (how: string): string => how.slice(0, 600).replace(/godot|kiln|three\.js|web ?gl|webgpu|html5?|canvas|javascript|typescript|gdscript|browser|브라우저|고도|웹/gi, '…');
export function personPrompt(card: Card, how: string): string {
  return `You asked for a game with one sentence: "${card.first}". You have a clear picture of it in your mind: MIND.png shows moments of it, and these ten things are so in it:\n\n${card.facts.map((f) => `${f.n}. ${f.fact}`).join('\n')}\n\nSomebody has made a game from your sentence. How it is played, they say:\n\n${covered(how) || '(they did not say)'}\n\nLook at MIND.png, then play their game with the \`play\` tool, at most ${PERSON.looks} times: each time the game is opened anew, does what you list, and you get one picture of all the moments you asked to look at. Find out of each of the ten things whether it is so in their game. Other colours, shapes or words than in MIND.png are fine where the ten things say nothing of them. What you could not get to see although you tried is not so.\n\nAnswer with one JSON object and nothing else: {"facts": {"1": true or false, … "10": true or false}, "own": null, or, only when all ten are true and it is still plainly another game than the one in your mind, one Korean sentence that begins with "그게 아니라," and says the one thing that is not it}`;
}
export function readPerson(reply: string, card: Card): Pick<Seen, 'wrong' | 'own'> | undefined {
  for (const o of [...jsonObjects(reply)].reverse()) {
    const f = o.facts as Record<string, unknown> | undefined;
    if (!f || !card.facts.every((x) => typeof f[String(x.n)] === 'boolean')) continue;
    const wrong = card.facts.filter((x) => f[String(x.n)] === false).map((x) => x.n);
    return { wrong, ...(!wrong.length && typeof o.own === 'string' && o.own.trim() ? { own: o.own.trim() } : {}) };
  }
  return undefined;
}

/** The person as an agent. It is given a copy of the game under a name that says nothing. */
async function see(card: Card, way: Way, game: string, dir: string, script?: Say[]): Promise<Seen> {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, 'see'), { recursive: true });
  const mind = fileURLToPath(new URL(`cards/${card.game}.png`, GAMES)), how = existsSync(join(game, 'HOW.txt')) ? readFileSync(join(game, 'HOW.txt'), 'utf8') : '';
  cpSync(mind, join(dir, 'see', 'MIND.png')); cpSync(game, join(dir, 'theirs'), { recursive: true });
  writeFileSync(join(dir, 'mcp.json'), JSON.stringify({ mcpServers: { play: { command: process.execPath, args: ['--no-warnings', fileURLToPath(new URL('play.ts', import.meta.url)), way, join(dir, 'theirs'), String(PERSON.looks)] } } }));
  const api = script && await mock((n) => script[n] ?? { text: 'Done.' });
  const r = await runAgent({ claude: process.env.KILN_CLAUDE ?? 'claude', args: claudeArgs(personPrompt(card, how), JUDGE.model, JUDGE.effort, join(dir, 'mcp.json'), 'Read', 'Read,mcp__play', PERSON.usd), cwd: join(dir, 'see'), log: join(dir, 'log.jsonl'), seconds: PERSON.seconds, env: api ? shut(wayEnv(dir), api.url, join(dir, 'home')) : wayEnv(dir), name: `person-${randomUUID()}` });
  await api?.close();
  const said = readPerson(r.reply, card), peeked = readFileSync(join(dir, 'log.jsonl'), 'utf8').includes(join(dir, 'theirs')), broke = r.broke ?? (!said ? `the person gave no answer: ${r.reply.slice(0, 200)}` : peeked ? 'the person looked at the files of the game' : undefined);
  return { wrong: [], ...said, usd: r.usd, ...(broke ? { broke } : {}) };
}
/** The maker as an agent: one conversation that goes on. */
function maker(card: Card, arm: string, dir: string, script?: (words?: string) => Say[]): { make: (words?: string) => Promise<Made>; way: Way; game: string; close: () => void } {
  const plug = plugs().find((p) => p.name === arm), way = plug?.way ?? arm as Way, run = join(dir, 'run'), session = randomUUID();
  if (!WAYS.includes(way)) throw new Error(`no way '${arm}'`);
  let n = 0, usd = 0, seconds = 0, x: Awaited<ReturnType<typeof screen>> | undefined, kit: ReturnType<typeof prepare> | undefined;
  return {
    way, game: join(run, 'game'), close: () => x?.close(),
    async make(words) {
      if (!kit) { x = await screen(); kit = prepare(way, card.game, run, x.display, plug, `${card.first}\n`); writeFileSync(join(dir, 'mcp.json'), JSON.stringify(kit.mcp)); }
      const left = MAKER.usd - usd, log = join(dir, `maker-${n++}.jsonl`), args = claudeArgs(words === undefined ? makerPrompt(card.first, way, plug) : wordsPrompt(words), BUILD.model, BUILD.effort, join(dir, 'mcp.json'), kit.tools, kit.allowed, Math.round(left * 100) / 100).filter((a) => a !== '--no-session-persistence');
      if (left < 0.05 || seconds >= MAKER.seconds) return { usd: 0, seconds: 0, cut: true };
      const say = script?.(words), api = say && await mock((i) => say[i] ?? { text: 'Done.' });
      const r = await runAgent({ claude: process.env.KILN_CLAUDE ?? 'claude', args: [...args, ...(words === undefined ? ['--session-id', session] : ['--resume', session])], cwd: run, log, seconds: MAKER.seconds - seconds, env: apart(api ? shut(kit.env, api.url, join(dir, 'home')) : kit.env), name: `maker-${session}`, ...(api ? { linger: 8 } : {}) });
      await api?.close();
      usd += r.usd; seconds += r.seconds;
      const text = readFileSync(log, 'utf8');
      // The cards are on the same disk: a maker that found them has heard more than a sentence.
      return { usd: r.usd, seconds: r.seconds, cut: r.cut || /"subtype":"error_max_budget/.test(text), ...(r.broke ? { broke: r.broke } : lookedIn(text) ? { broke: 'it looked at the cards' } : {}) };
    },
  };
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...a] = argv, of = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a.splice(i, 2)[1]; }, flag = (k: string): boolean => a.includes(k) && !!a.splice(a.indexOf(k), 1), fake = flag('--fake'), rehearse = flag('--rehearse');
  const only = of('--only')?.split(','), arms = of('--arm')?.split(',') ?? [...WAYS, ...plugs().map((p) => p.name)], out = resolve(of('--out') ?? a[0] ?? ''), read = <T>(f: string): T[] => (existsSync(join(out, f)) ? readFileSync(join(out, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T) : []), add = (f: string, v: object): void => appendFileSync(join(out, f), `${JSON.stringify(v)}\n`);
  if (cmd === 'report' && out !== resolve('')) { console.log(JSON.stringify({ ...fits(read<Tried>('fit.jsonl')), talks: read<Talked>('talks.jsonl').map((t) => ({ game: t.game, arm: t.arm, said: t.said, own: t.own, ...(t.void ? { void: true } : {}) })) }, null, 1)); return 0; }
  if ((cmd !== 'talk' && cmd !== 'fit') || out === resolve('')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//   node')).map((l) => l.slice(5)).join('\n')); return 2; }
  if (!fake && !rehearse && !process.env.ANTHROPIC_API_KEY) { console.log('no ANTHROPIC_API_KEY: nothing was sent; --fake and --rehearse cost nothing'); return 2; }
  const lack = fake ? [] : missing(); if (lack.length) { console.log(`nothing was sent, this machine has no ${lack.join(', no ')}`); return 2; }
  mkdirSync(out, { recursive: true });
  const cost = (usd: number): void => add('spent.jsonl', { usd }), spent = (): number => read<{ usd: number }>('spent.jsonl').reduce((n, x) => n + x.usd, 0), poor = (cap: number): boolean => { if (spent() + BACK <= cap) return false; console.log(`stopped: $${spent().toFixed(2)} spent, $${BACK} kept back, $${cap.toFixed(2)} at most`); return true; };
  const cards = draw().map((d) => d.game).filter((g) => !only || only.includes(g)).map(cardOf);
  if (cmd === 'fit') {
    for (const { card, facts } of trials(cards)) {
      if (read<Tried>('fit.jsonl').some((t) => t.game === card.game && t.facts.join() === facts.join())) continue;
      if (poor(CAPS.fit)) return 1;
      const k = known(card, facts), at = join(out, `fit-${card.game}-${facts.length}`), left = new Set(facts);
      try {
        const eye = (n: string): Promise<Seen> => (fake || rehearse ? Promise.resolve({ wrong: [...left], usd: 0 }) : see(card, 'web', k.dir, join(at, n)));
        let n = 0; const t = await talk(card, 'known', { make: (words) => { if (words) { k.mend(words); left.delete(card.facts.find((f) => f.say === words)?.n ?? 0); } return Promise.resolve({ usd: 0, seconds: 0 }); }, see: () => eye(String(n++)) });
        cost(t.usd.person);
        if (t.void) { console.log(`FIT ${card.game} is no trial: ${t.void}`); return 3; }
        const two = await eye('again'); cost(two.usd); add('fit.jsonl', { game: card.game, facts, said: t.said, ...(two.broke ? {} : { second: { same: card.facts.length - two.wrong.length, of: card.facts.length } }) } satisfies Tried);
        console.log(`FIT ${card.game}: ${facts.length} untrue, said ${t.said} times, $${(t.usd.person + two.usd).toFixed(2)}`);
      } finally { k.drop(); }
    }
    console.log(JSON.stringify(fits(read<Tried>('fit.jsonl')))); return 0;
  }
  for (const card of cards) for (const arm of arms) {
    if (read<Talked>('talks.jsonl').some((t) => t.game === card.game && t.arm === arm && !t.void)) continue;
    if (poor(CAPS.talk * Math.max(2, cards.length) * arms.length)) return 1;
    const dir = join(out, `${card.game}-${arm}`); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    let t: Talked;
    if (fake) { const left = card.facts.filter((f) => f.twist).map((f) => f.n); t = await talk(card, arm, { make: (w) => { if (w) left.splice(left.indexOf(card.facts.find((f) => f.say === w)!.n), 1); return Promise.resolve({ usd: 0, seconds: 0 }); }, see: () => Promise.resolve({ wrong: [...left], usd: 0 }) }); } else {
      // A rehearsal: the right game is put down, the person finds one thing untrue, hears it is mended, and says that is it.
      const made = (w?: string): Say[] => [{ tool: 'Bash', input: { command: w ? 'cat REQUEST.md game/HOW.txt' : `cp -r ${join(dir, 'right')}/. game/ && echo "The keys." > game/HOW.txt` } }], facts = (no?: number): object => Object.fromEntries(card.facts.map((f) => [f.n, f.n !== no]));
      const saw = (i: number): Say[] => [{ tool: 'mcp__play__play', input: { do: [{ look: true }, { press: 'Enter' }, { wait: 1 }, { look: true }] } }, { text: JSON.stringify({ facts: facts(i ? undefined : card.facts[0].n), own: null }) }];
      if (rehearse) cpSync(refDir(card.game, plugs().find((p) => p.name === arm)?.way ?? arm as Way), join(dir, 'right'), { recursive: true });
      const m = maker(card, arm, dir, rehearse ? made : undefined); let n = 0;
      try { t = await talk(card, arm, { make: m.make, see: () => { const i = n++; return see(card, m.way, m.game, join(dir, `person-${i}`), rehearse ? saw(i) : undefined); } }); } finally { m.close(); }
    }
    add('talks.jsonl', t); cost(t.usd.maker + t.usd.person); console.log(`TALK ${card.game} ${arm}: ${t.void ? `no talk: ${t.void}` : `${t.said} times`}, $${(t.usd.maker + t.usd.person).toFixed(2)}`);
    if (t.void && !fake) return 3;
  }
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
