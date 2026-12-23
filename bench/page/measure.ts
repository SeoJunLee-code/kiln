// The games of bench/page against the checkers of bench/versus3, which do not know them: what each keeps of its request, and how many of the
// defects planted by versus3's rule (plant.ts) the game's own `verify` finds. No model, no money.
//   node bench/page/measure.ts score GAME          the request's checks
//   node bench/page/measure.ts plant GAME [--n 5]  planted defects that break the request, and those that verify finds
//   node bench/page/measure.ts tokens              letters of each game and of its checks, beside the web's of the first comparison when given --web DIR
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ready } from '../../src/page/words.ts';
import { plant } from '../versus3/plant.ts';
import { SEED } from '../versus3/pool.ts';
import { checksOf, score } from '../versus3/score.ts';

const [cmd, game] = process.argv.slice(2), flag = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i < 0 ? undefined : process.argv[i + 1]; }, here = import.meta.dirname;
/** The letters of the game and those of its checks. */
export function parts(src: string): { game: number; checks: number } { const r = ready(src, false), c = r.shape.checks[0]; const at = c ? r.words[c[0]].at : src.length; return { game: at, checks: src.length - at }; }

if (cmd === 'score') {
  const r = await score(game, 'kiln', join(here, game), { jobs: Number(flag('--jobs') ?? 2) });
  for (const c of r.checks) if (c.v !== 'pass') console.log(`${c.v} ${c.n} ${c.says} -- ${c.why}`); console.log(`${game} ${r.kept} of ${r.of}`);
} else if (cmd === 'plant') {
  const { spawnSync } = await import('node:child_process'), cli = join(here, '../../src/cli.ts'), kept = (await checksOf(game)).map((_, i) => i + 1);
  const p = await plant(game, 'kiln', join(here, game), kept, (dir) => spawnSync(process.execPath, [cli, 'go', dir, '--verify'], { encoding: 'utf8', env: { ...process.env, KILN_CHROME: '/nowhere' } }).status !== 0, { seed: `${SEED} ${game}-kiln-${flag('--rep') ?? 1}`, want: Number(flag('--n') ?? 5), minutes: Number(flag('--minutes') ?? 10) });
  console.log(`${game} planted ${p.planted} caught ${p.caught} tried ${p.tried}`); for (const x of p.all) if (!x.caught) console.log(`  missed (breaks ${x.breaks}) ${x.from.trim().slice(0, 90)} => ${x.to.trim().slice(0, 90)}`);
} else {
  for (const g of readdirSync(here, { withFileTypes: true }).filter((d) => d.isDirectory())) { try { const s = parts(readFileSync(join(here, g.name, 'game.js'), 'utf8')); console.log(`${g.name} game ${s.game} checks ${s.checks}`); } catch { /* another way's folder */ } }
}
