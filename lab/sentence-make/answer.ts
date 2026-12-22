// What an agent is told: text, one fact a line. The game is written as a folder it can test and change.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Worker } from 'node:worker_threads';
import { HOW, take } from './given.ts';
import type { Given } from './given.ts';
import { REFUSED, files, make, prove, unreadLines } from './make.ts';
import type { Made, Proof } from './make.ts';
import type { Game } from './place.ts';
import { counted } from './read.ts';

const PARTS = readFileSync(new URL('./parts.ts', import.meta.url), 'utf8');
let nth = 0;
export interface Answer { ok: boolean; text: string; dir?: string }
const ms = (v: number): string => `${v.toFixed(1)} ms`, NEXT = 'next: call again with the same sentence and `given`: the rules for the unread words (given: "how" says the form)';
/** Makes the game of a sentence into `out` (a new folder under the system's temporary one when not said). */
export function answer(sentence: string, out?: string): Answer {
  const t0 = performance.now(), m = make(sentence), t = m.table;
  if (!m.game) {
    return { ok: false, text: `${[`fail ${REFUSED(t)}: no game was made`, ...unreadLines(t).map((u) => `unread ${u}`), NEXT].join('\n')}\n` };
  }
  const { game, proof } = prove(t);
  return told(m, game, proof, t0, out);
}

/** The same with what the caller read. Nothing is written unless the engine finds it whole: a game that was there stays. */
export async function answerGiven(sentence: string, given: Given | 'how', out?: string): Promise<Answer> {
  if (given === 'how') return { ok: true, text: `${HOW}\n` };
  const t0 = performance.now(), m = make(sentence), { table, errors } = take(m.table, given), no = (l: string[]): Answer => ({ ok: false, text: `${[...l.map((e) => `E ${e}`), `fail ${l.length} wrong with what was given; nothing was written`].join('\n')}\n` });
  if (!table) return no(errors);
  const got = await new Promise<{ game: Game; proof: Proof } | { error: string }>((done) => {
    const w = new Worker(new URL('./givenwork.ts', import.meta.url), { workerData: { table, code: given.code, win: given.win, lose: given.lose }, execArgv: ['--no-warnings'], resourceLimits: { maxOldGenerationSizeMb: 512 } });
    const late = setTimeout(() => { void w.terminate(); done({ error: 'it did not end in 5 s (a loop without end, or a game no input ends)' }); }, 5000), say = (r: { game: Game; proof: Proof } | { error: string }): void => { clearTimeout(late); void w.terminate(); done(r); };
    w.on('message', say); w.on('error', (e) => say({ error: e.message }));
  });
  if ('error' in got) return no([got.error]);
  const { game, proof } = got;
  if (!proof.win || !proof.lose || !proof.replayed) return no([!proof.replayed ? 'the same input does not end the same way twice' : `no input that ${!proof.win ? 'wins' : 'loses'} was found${given.code ? ': give it as `win` and `lose` (TICK KEY down|up lines)' : ''}`]);
  const lost = Object.entries(proof.rules).filter(([, x]) => !x).map(([r]) => r);
  if (lost.length) return no([`no input comes to ${lost.map((r) => `${r} (${/when=\S+/.exec(game.scene.split(`entity ${r}\n`)[1])![0]})`).join(', ')}: a rule that never happens is not shown`]);
  return told({ ...m, table, game }, game, proof, t0, out, given.code);
}

function told(m: Made, game: Game, proof: Proof, t0: number, out?: string, code?: string): Answer {
  const t = m.table, unread = unreadLines(t), L: string[] = [], given = (t.given ?? []).length ? counted(t.text).filter((k) => t.given!.some((a) => a[0] < k.e && a[1] > k.s)).length : 0, left = counted(t.text).filter((k) => t.unread.some((u) => u.at![0] < k.e && u.at![1] > k.s)).length;
  const dir = out ? resolve(out) : join(tmpdir(), `kiln-sentence-${process.pid}-${++nth}`);
  mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files(m, game, proof, PARTS, code))) writeFileSync(join(dir, f), text);
  L.push(`game ${dir}`, ...game.keys.map((k) => `key ${k.who > 1 ? '2: ' : ''}${k.key}: ${k.does}`), ...game.lines.map((l) => `rule ${l}`));
  for (const c of t.things) L.push(`thing ${c.id} ${c.at ? `${c.at[0]}-${c.at[1]} "${t.text.slice(...c.at)}"` : '(not in the sentence)'} x${c.n} ${c.who ? `player ${c.who} ` : ''}${c.move} -> ${game.bind[c.id] ?? '-'}`);
  for (const r of t.rules) L.push(`table ${r.by} ${r.when.map((v) => v ?? '?').join(' ')}${r.if ? ` if ${r.if.map((v) => v ?? '?').join(' ')}` : ''} > ${r.do.map((d) => d.join(' ')).join(', ')}`);
  for (const c of game.chosen) L.push(`chosen ${c.what} = ${c.value} (the sentence does not say)`);
  L.push(...unread.map((u) => `unread ${u}`));
  L.push(`win ${proof.win ? `game.win.input, tick ${proof.win.tick}` : 'NO INPUT FOUND'}`, `lose ${proof.lose ? `game.lose.input, tick ${proof.lose.tick}` : 'NO INPUT FOUND'}`);
  L.push(unread.length ? NEXT : `next: node src/cli.ts test ${dir}; to change it, change a rule or thing line of game.kiln`);
  // Two things, never one: that the game does what its rules say, and that its rules say what the sentence does.
  const names = Object.entries(proof.rules), lost = names.filter(([, x]) => !x).map(([r]) => r), rules = !!proof.win && !!proof.lose && proof.replayed && !lost.length;
  L.push(`understood: ${[...game.keys.map((k) => `${k.key}: ${k.does}`), ...game.lines].join('; ')}`);
  L.push(`rules ${rules ? 'ok' : 'not shown'}: ${names.length - lost.length} of ${names.length} come to by an input${lost.length ? ` (none found for ${lost.join(' ')})` : ''}, ${proof.win ? 'won' : 'NOT WON'}, ${proof.lose ? 'lost' : 'NOT LOST'}`);
  L.push(`sentence ${unread.length ? `open: ${left} of ${m.missed.of} words not understood` : given ? `not claimed: ${given} of ${m.missed.of} words were read by whoever gave them` : `as read: all ${m.missed.of} words are in the rules (a second reader has not looked)`}`);
  const full = rules && !unread.length, is = !rules ? 'fail' : unread.length ? 'part' : given ? 'given' : 'ok';
  L.push(`${is} read ${ms(m.readMs)}, made ${ms(m.composeMs)}, proved ${ms(proof.ms)}, all ${ms(performance.now() - t0)}`);
  return { ok: full, text: `${L.join('\n')}\n`, dir };
}
