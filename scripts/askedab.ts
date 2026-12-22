// Does an agent that is told which lines of the request have no expect write more of them, and mend its own game? The
// same saved games go on twice, with the first line of `done` and without (docs/EXP-ASKED-2026-12-22.ko.md: the rules,
// written before a run). Every run costs money: `run` needs the workflow's key, and `--dry` sends nothing.
//   node scripts/askedab.ts plan                                the pairs and their order, by the seed below
//   node scripts/askedab.ts run --out DIR [--usd 0.25] [--cap 3.50] [--dry]
//   node scripts/askedab.ts score DIR                           what the games are at the end; costs nothing
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inputFor, pressesOf } from '../src/fuzz.ts';
import { loadMods } from '../src/load.ts';
import { expectsOf, starterOf } from '../src/new.ts';
import { apply } from '../src/proof/mends.ts';
import { copiesOf } from '../src/proof/lines.ts';
import { open, usesOf } from '../src/proof/plays.ts';
import { played as play } from '../src/owned.ts';
import { labelText } from '../src/sim.ts';
import { s1, s4 } from './blackbox.ts';
import { BUILD, claudeArgs, ledgerEntry, rng, runClaude, setup } from './ttvg.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), START = join(ROOT, 'proof', 'asked-ab', 'start');
export const SEED = 'asked-ab 2026-12-22', PLANTED = 20;
export const PROMPT = 'The game in ./game was built from SPEC.md. Finish it: everything SPEC.md says has to hold, with the same engine and tools. `kiln done` on the folder `game` says how far it is. Nobody will answer questions.';
/** The games of the effort trial (docs/EXP-EFFORT-2026-12-22.ko.md, Actions run 50997993706), first builds that nobody mended: 1 to 3 low, 4 to 6 medium. Those drawn are in proof/asked-ab/start. */
export const GAMES = ['S1', 'S4'].flatMap((s) => [1, 2, 3, 4, 5, 6].map((n) => `${s}-${n}`));
export interface Go { game: string; arm: 'on' | 'off' }

/** Three games of each spec, by lot, and for each pair which arm goes first. */
export function plan(seed = SEED, games = GAMES): Go[] {
  const r = rng(seed), pick = (of: string[]): string[] => { const left = [...of], out: string[] = []; while (out.length < 3 && left.length) out.push(left.splice(Math.floor(r() * left.length), 1)[0]); return out; };
  const some = [...pick(games.filter((g) => g.startsWith('S1'))), ...pick(games.filter((g) => g.startsWith('S4')))];
  return some.flatMap((game) => { const on = r() < 0.5; return [{ game, arm: on ? 'on' : 'off' }, { game, arm: on ? 'off' : 'on' }] as Go[]; });
}

/** The expects of a game folder: those of the starter it came from, word for word, and the rest. */
export function wrote(dir: string): { own: number; starter: number } {
  const checks = join(dir, 'CHECKS.md'), from = existsSync(checks) ? starterOf(readFileSync(checks, 'utf8')) : undefined;
  const all = readdirSync(dir).filter((f) => /\.(kiln|input)$/.test(f)).flatMap((f) => expectsOf(readFileSync(join(dir, f), 'utf8'))), starter = all.filter((e) => from?.expects.has(e)).length;
  return { own: all.length - starter, starter };
}

/** What a person could meet in eight random plays of each scene, as one number each; the keys are those of `keys`, the right game. */
async function meets(dir: string, keys: string): Promise<string> {
  const g = open(dir), k = open(keys), out: number[] = [];
  for (const f of [...g.files.keys()].filter((x) => x.endsWith('.kiln') && k.files.has(x))) {
    const text = g.files.get(f)!, file = join(dir, f);
    let mods;
    try { mods = await loadMods(text, file); } catch { out.push(-1); continue; }
    const presses = pressesOf(k.files.get(f)!, { file: join(keys, f), mods: await loadMods(k.files.get(f)!, join(keys, f)), scripts: usesOf(k.files.get(f)!).map((u) => k.files.get(u) ?? '').join('\n') });
    for (let i = 1; i <= 8; i++) {
      let h = 0;
      const add = (s: string): void => { for (let n = 0; n < s.length; n++) h = Math.imul(h ^ s.charCodeAt(n), 0x01000193); };
      try { const e = play(text, { input: inputFor(i, 1200, presses, 0, 1200), file, mods, ticks: 1200, each: (w) => { if (w.tick % 5 === 0) add(`${w.query('label').map((id) => labelText(w, id)).join('|')}${w.query('pos').map((id) => { const p = w.get(id, 'pos')!; return `${p.x},${p.y}`; }).join('|')}`); } }); add(e.load ?? ''); } catch { add('threw'); }
      out.push(h);
    }
  }
  return out.join();
}
/** The same in a process of its own: a condition turned round can make a script loop for ever, and that is met by whoever plays it. */
const met = (dir: string, keys: string): string => { const r = spawnSync(process.execPath, ['--no-warnings', fileURLToPath(import.meta.url), 'meets', dir, keys], { encoding: 'utf8', timeout: 60_000 }); return r.status === 0 ? r.stdout.trimEnd().split('\n').at(-1)! : 'hangs'; };
/** Of defects planted by lot, one line each, that random plays meet: how many a failing `test` notices. */
export async function caught(dir: string, seed: string, want = PLANTED): Promise<{ met: number; caught: number }> {
  const g = open(dir), all = copiesOf(g.files), r = rng(seed), right = met(dir, dir), n = { met: 0, caught: 0 };
  const test = (d: string): boolean => spawnSync(process.execPath, [join(ROOT, 'src', 'cli.ts'), 'test', d], { timeout: 60_000 }).status === 0;
  // A game whose own test fails notices nothing: every planted defect passes for the failure that was there.
  if (!test(dir)) return { met: want, caught: 0 };
  while (all.length && n.met < want) {
    const c = all.splice(Math.floor(r() * all.length), 1)[0], tmp = mkdtempSync(join(tmpdir(), 'kiln-askedab-'));
    try {
      cpSync(dir, tmp, { recursive: true });
      writeFileSync(join(tmp, c.file), apply(g.files.get(c.file)!, c));
      if (met(tmp, dir) === right) continue;
      n.met++;
      if (!test(tmp)) n.caught++;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  return n;
}

async function score(out: string): Promise<void> {
  const row = async (name: string, dir: string, more: object = {}): Promise<void> => {
    const spec = name.slice(0, 2), black = await (spec === 'S1' ? s1 : s4)(dir), done = spawnSync(process.execPath, [join(ROOT, 'src', 'cli.ts'), 'done', dir], { encoding: 'utf8', timeout: 300_000 });
    const of = (v: string): string[] => Object.entries(black).filter(([, x]) => x.v === v).map(([n]) => n);
    console.log(`ASKED ${JSON.stringify({ name, ...more, ...wrote(dir), ...await caught(dir, `${SEED} ${name}`), fails: of('fail'), unknown: of('none').length, done: done.status === 0 })}`);
  };
  for (const { game, arm } of plan()) {
    const at = join(out, `${game}-${arm}`), rec = join(at, 'run.json');
    if (existsSync(rec)) await row(game, join(at, 'run', 'game'), { arm, ...JSON.parse(readFileSync(rec, 'utf8')) }); else console.log(`ASKED ${JSON.stringify({ name: game, arm, ran: false })}`);
  }
  for (const game of [...new Set(plan().map((p) => p.game))]) await row(game, join(START, game, 'game'), { arm: 'start' });
}

async function runAll(o: { out: string; usd: number; cap: number; dry: boolean }): Promise<number> {
  const claude = process.env.KILN_CLAUDE ?? 'claude', s = setup('kiln', { kiln: ROOT, godot: '', gmr: '' });
  let spent = 0;
  for (const { game, arm } of plan()) {
    const dir = resolve(o.out, `${game}-${arm}`), work = join(dir, 'run'), mcp = join(dir, 'mcp.json');
    // The next run may cost all it is allowed to: it does not start when that would pass the cap.
    if (spent + o.usd > o.cap) { console.log(`stopped before ${game} ${arm}: $${spent.toFixed(2)} spent, $${o.usd} for one, $${o.cap} for all`); return 1; }
    const args = claudeArgs(PROMPT, BUILD.model, BUILD.effort, mcp, s.tools, s.allowed, o.usd), off = arm === 'off' ? { KILN_TRIAL_UNASKED: '1' } : {};
    // The tool server gets the variable by its own list: it need not be handed the caller's.
    const servers = s.mcp as { mcpServers: { kiln: object } }, config = { mcpServers: { kiln: { ...servers.mcpServers.kiln, env: off } } };
    if (o.dry) { console.log(`# ${game} ${arm}: a copy of proof/asked-ab/start/${game}\n# mcp.json: ${JSON.stringify(config)}\ntimeout ${BUILD.seconds} ${claude} ${args.map((a) => (/[\s*]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a)).join(' ')}`); spent += o.usd; continue; }
    mkdirSync(dir, { recursive: true });
    cpSync(join(START, game), work, { recursive: true });
    writeFileSync(mcp, JSON.stringify(config));
    const env: NodeJS.ProcessEnv = { ...process.env, ...off };
    delete env.MCP_TOOL_TIMEOUT;
    if (arm === 'on') delete env.KILN_TRIAL_UNASKED;
    const b = await runClaude(claude, args, work, join(dir, 'log.jsonl'), BUILD.seconds, env);
    spent += b.usd;
    writeFileSync(join(dir, 'run.json'), JSON.stringify({ usd: b.usd, seconds: b.seconds, turns: b.turns, cut: b.cut }));
    console.log(`ASKED-LEDGER ${ledgerEntry({ spec: game.slice(0, 2), setup: `kiln-asked-${arm}`, engine: 'kiln', model: BUILD.model, effort: BUILD.effort, usd: b.usd, turns: b.turns, seconds: b.seconds, failures: b.failures, note: `asked-ab ${game} ${arm}`, source: 'asked-ab', cut: b.cut })}`);
  }
  console.log(`${o.dry ? 'at most' : 'spent'} $${spent.toFixed(2)}`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...a] = process.argv.slice(2), of = (k: string): string | undefined => { const i = a.indexOf(k); return i < 0 ? undefined : a[i + 1]; };
  const usd = Number(of('--usd') ?? 0.25), cap = Number(of('--cap') ?? 3.5), out = of('--out');
  if (cmd === 'plan') for (const p of plan()) console.log(`${p.game} ${p.arm}`);
  else if (cmd === 'run' && out && usd > 0 && cap > 0) process.exitCode = await runAll({ out, usd, cap, dry: a.includes('--dry') });
  else if (cmd === 'score' && a[0]) await score(a[0]);
  else if (cmd === 'meets' && a[1]) { console.log(await meets(a[0], a[1])); process.exit(0); }
  else { console.log(`usage: node scripts/${basename(import.meta.url)} plan | run --out DIR [--usd N] [--cap N] [--dry] | score DIR`); process.exitCode = 2; }
}
