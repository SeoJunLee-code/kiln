// The planted bugs of proof/mutation through the proof: how many it calls wrong, and of those a
// promise caught, how often it points at the line that was changed and gives back the right game.
//   node lab/verify-proof/engine/planted.ts [--seeds 1,2] [--per 8] [--list]
// `caught` is as proof/mutation counts it: something is said that is not said of the right game.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS, games, mutants } from '../../../proof/mutation/mutants.ts';
import type { Game, Mutant } from '../../../proof/mutation/mutants.ts';
import { verify } from './verify.ts';
import type { Verdict } from './verify.ts';

const args = process.argv.slice(2), opt = (k: string, d: string): string => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const ROOT = fileURLToPath(new URL('../../../', import.meta.url)), all = games(ROOT), tmp = mkdtempSync(join(tmpdir(), 'kiln-planted-'));
let n = 0;
async function prove(g: Game, put: Mutant['put'] = {}): Promise<Verdict> {
  const dir = join(tmp, String(n++));
  mkdirSync(dir);
  for (const f of g.files) if (put[f] === undefined) copyFileSync(join(g.from, f), join(dir, f));
  for (const [f, text] of Object.entries({ ...g.add, ...put })) if (text !== null) writeFileSync(join(dir, f), text);
  try { return await verify(dir, { sieve: false }); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const said = (v: Verdict): string[] => [...v.failed.map((f) => `${f.from} ${f.text}`), ...(v.look?.errors ?? ['no answer']), ...(v.look?.unseen ?? []), ...(v.look?.notes ?? []), ...v.twice];
const text = (g: Game, f: string): string => { try { return readFileSync(join(g.from, f), 'utf8').replace(/\r\n/g, '\n'); } catch { return g.add?.[f] ?? ''; } };

/** What was planted: the line changed, or the place (a block) where one is gone or one more is. */
function planted(m: Mutant): { file: string; line?: number; was?: string; block?: string; names?: string[]; keys?: boolean } | undefined {
  const [f, now] = Object.entries(m.put)[0];
  if (typeof now !== 'string' || !/\.(kiln|ts)$/.test(f)) return undefined;
  const a = text(m.game, f).split('\n'), b = now.split('\n'), i = a.findIndex((l, k) => l !== b[k]), blockAt = (ls: string[], k: number): string | undefined => { for (let j = Math.min(k, ls.length - 1); j >= 0; j--) { const h = /^(?:entity|prefab) (\S+)/.exec(ls[j]); if (h) return h[1]; } return undefined; };
  if (a.length === b.length) return { file: f, line: i + 1, was: a[i], block: blockAt(b, i) };
  // The names in what is gone, but for the engine's own words.
  const lost = b.length < a.length ? a.slice(i, i + a.length - b.length).join(' ') : '';
  return { file: f, block: b.length < a.length ? blockAt(a, i) : 'shut', names: [...lost.matchAll(/^\s*(?:entity|prefab) (\S+)|trigger \S+ (\S+)|button (\S+)|key=(\S+)|tag (\S+)/gm)].flatMap((m) => m.slice(1).filter(Boolean)), keys: /^\s*(ctrl|drive|car)\b/.test(lost) };
}
const blockOf = (m: Mutant, f: string, line: number): string | undefined => { const ls = String(m.put[f] ?? text(m.game, f)).split('\n'); for (let j = line - 1; j >= 0; j--) { const h = /^(?:entity|prefab) (\S+)/.exec(ls[j] ?? ''); if (h) return h[1]; } return undefined; };

const base = new Map<Game, Set<string>>(), t0 = performance.now(), slow: [string, number][] = [];
const pct = (a: number, b: number): string => `${a}/${b}${b ? ` (${Math.round((100 * a) / b)}%)` : ''}`;
for (const seed of opt('--seeds', '1').split(',').map(Number)) {
  const rows: { m: Mutant; v: Verdict; fresh: string[]; promise: boolean; line?: boolean; first?: boolean; any?: boolean; fixed?: boolean; back?: boolean; gone?: boolean; lack?: boolean }[] = [];
  for (const m of mutants(all, seed, +opt('--per', '8'))) {
    if (!base.has(m.game)) base.set(m.game, new Set(said(await prove(m.game))));
    const v = await prove(m.game, m.put), fresh = said(v).filter((s) => !base.get(m.game)!.has(s)), p = planted(m), w = v.mend?.where ?? [];
    slow.push([`${m.id} ${m.game.name}`, v.ms.all]);
    const at = (x: { file: string; line: number }): boolean => !!p && x.file === p.file && (p.line !== undefined ? x.line === p.line : blockOf(m, x.file, x.line) === p.block);
    rows.push({ m, v, fresh, promise: v.failed.length > 0, line: p && p.line !== undefined, gone: p && p.line === undefined, first: !!w[0] && at(w[0]), any: w.slice(0, 5).some(at), fixed: !!v.mend?.fix.length, lack: !!p && p.line === undefined && ((v.mend?.absent ?? []).some((x) => p.names?.includes(x.name) || (p.keys && /by the arrows/.test(x.text))) || v.failed.some((f) => /matches no entity/.test(f.note) && [...(p.names ?? []), p.block].some((n) => n && new RegExp(`'#?${n}'`).test(f.note))) || (v.look?.unseen ?? []).some((x) => p.block === 'shut' && /is shut inside shut/.test(x))), back: !!p?.was && !!v.mend?.fix.slice(0, 3).some((f) => f.file === p.file && f.line === p.line && f.now === p.was!.trim()) });
  }
  const pr = rows.filter((r) => r.promise), l = pr.filter((r) => r.line), g = pr.filter((r) => r.gone);
  console.log(`seed ${seed}: caught ${pct(rows.filter((r) => r.fresh.length).length, rows.length)}; called wrong ${rows.filter((r) => r.v.answer === 'wrong').length}, a promise broken ${pr.length}`);
  console.log(`  a line changed (${l.length}): it is the first told ${pct(l.filter((r) => r.first).length, l.length)}, among the five told ${pct(l.filter((r) => r.any).length, l.length)}; a change that mends it found ${pct(l.filter((r) => r.fixed).length, l.length)}, the very line back ${pct(l.filter((r) => r.back).length, l.length)}`);
  console.log(`  a line or a thing gone, or one too many (${g.length}): something of the same entity told ${pct(g.filter((r) => r.any).length, g.length)}, what is missing told by its name ${pct(g.filter((r) => r.lack).length, g.length)}, either ${pct(g.filter((r) => r.any || r.lack).length, g.length)}; a change that mends it found ${pct(g.filter((r) => r.fixed).length, g.length)}`);
  if (args.includes('--list')) for (const r of rows) console.log(`${r.fresh.length ? r.promise ? 'promise' : 'engine ' : 'MISSED '} ${r.first ? 'first' : r.any ? 'told ' : r.lack ? 'lack ' : '-    '} ${r.back ? 'back ' : r.fixed ? 'mends' : '-    '} ${String(r.v.ms.all).padStart(5)} ${r.m.id} ${r.m.game.name}: ${r.m.what.slice(0, 130)}${r.v.mend?.where[0] ? ` => ${r.v.mend.where[0].file}:${r.v.mend.where[0].line} ${r.v.mend.where[0].what.slice(0, 60)}` : ''}`);
}
rmSync(tmp, { recursive: true, force: true });
slow.sort((a, b) => b[1] - a[1]);
console.log(`${Object.keys(KINDS).length} kinds, ${((performance.now() - t0) / 1000).toFixed(0)} s in all; slowest ${slow.slice(0, 3).map(([k, x]) => `${k} ${(x / 1000).toFixed(1)} s`).join(', ')}`);
