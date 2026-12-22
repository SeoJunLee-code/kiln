// The 2D counterpart of swap3d.ts: every 2D scene with rigid bodies (src/physics.ts `physicsOf` gives box2d once its
// world line names no backend), tracked or in bench/physbench/swap2d, played with its recorded input (NAME.input, if
// any) on Rapier and on Box2D (default; --to names another): does `kiln test` give the same verdict?
//   node bench/physbench/swap2d.ts [--to box2d] [--only SUBSTRING] [--all: also each scene's Rapier verdict]
// bench/physbench/swap2d holds the scenes this needs that no game in the repository has (2D rigid bodies, a hero that
// pushes, climbs and walks back, recorded input, expects): the tracked 2D scenes with rigid bodies are few and have no
// input (tests/fixtures/flat/room.kiln).
// Prints one line per scene that differs and a count; exit 0 either way (it measures, it does not judge).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { physicsOf } from '../../src/physics.ts';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
const to = opt('--to', 'box2d'), only = opt('--only', '');
const cli = join(repo, 'src/cli.ts');
const unnamed = (t: string): string => t.replace(/^(world\b.*?)\s+physics=\S+/m, '$1');

const files = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '*.kiln'], { cwd: repo, encoding: 'utf8' }).stdout.split('\n').filter((f) => {
  if (!f || !f.includes(only)) return false;
  const t = readFileSync(join(repo, f), 'utf8');
  return /^\s+rigid(\s|$)/m.test(t) && physicsOf(unnamed(t)) === 'box2d';
});

/** `kiln test` of scene `f` (repo path) with its folder's scenes on `backend`: its verdict and expect counts. */
function verdict(f: string, backend: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-swap2d-'));
  try {
    cpSync(join(repo, dirname(f)), dir, { recursive: true });
    for (const n of readdirSync(dir)) {
      if (n.endsWith('.kiln')) writeFileSync(join(dir, n), unnamed(readFileSync(join(dir, n), 'utf8')).replace(/^world\b.*$/m, (l) => `${l} physics=${backend}`));
    }
    const name = basename(f, '.kiln'), input = existsSync(join(dir, `${name}.input`)) ? ['--input', `${name}.input`] : [];
    const r = spawnSync(process.execPath, [cli, 'test', `${name}.kiln`, ...input], { cwd: dir, encoding: 'utf8', timeout: 300_000 });
    const last = (r.stdout + r.stderr).trim().split('\n').pop() ?? '';
    return [/^(ok|fail)\b/.exec(last)?.[1] ?? 'error', /passed=\d+ failed=\d+/.exec(last)?.[0] ?? ''].join(' ').trim();
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

let same = 0;
for (const f of files) {
  const a = verdict(f, 'rapier'), b = verdict(f, to);
  if (a === b) same++; else console.log(`${f}: rapier ${a} | ${to} ${b}`);
  if (args.includes('--all')) console.log(`  ${f}: ${a}`);
}
console.log(`scenes=${files.length} same=${same} differ=${files.length - same} (rapier vs ${to}, 2D, kiln test with NAME.input)`);
