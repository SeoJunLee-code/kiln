// Every tracked scene that names physics=rapier and has rigid bodies, played with its recorded input (NAME.input, if
// any) on Rapier and again with its folder's scenes switched to another backend (default box3d): does `kiln test` give
// the same verdict? The regression comparison of #285 and #290 (moving a game off Rapier).
//   node bench/physbench/swap3d.ts [--to box3d] [--only SUBSTRING]
// Prints one line per scene that differs and a count; exit 0 either way (it measures, it does not judge).
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string, def: string): string => { const i = args.indexOf(name); return i >= 0 ? args[i + 1]! : def; };
const to = opt('--to', 'box3d'), only = opt('--only', '');
const cli = join(repo, 'src/cli.ts');

const files = spawnSync('git', ['ls-files', '*.kiln'], { cwd: repo, encoding: 'utf8' }).stdout.split('\n').filter((f) => {
  if (!f || !f.includes(only)) return false;
  const t = readFileSync(join(repo, f), 'utf8');
  return /^world\b.*\sphysics=rapier/m.test(t) && /^\s+rigid(\s|$)/m.test(t);
});

/** `kiln test` of scene `f` (repo path) with its folder's scenes on `backend`: its verdict and expect counts. */
function verdict(f: string, backend: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-swap3d-'));
  try {
    cpSync(join(repo, dirname(f)), dir, { recursive: true });
    if (backend !== 'rapier') for (const n of readdirSync(dir)) {
      if (n.endsWith('.kiln')) writeFileSync(join(dir, n), readFileSync(join(dir, n), 'utf8').replace(/physics=rapier/g, `physics=${backend}`));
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
}
console.log(`scenes=${files.length} same=${same} differ=${files.length - same} (rapier vs ${to}, kiln test with NAME.input)`);
