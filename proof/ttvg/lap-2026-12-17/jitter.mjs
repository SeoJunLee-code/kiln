// node jitter.mjs GAMEDIR AMP RUNS  -> how many jittered copies of race.input still finish lap 1 (player)
// Each key event's tick moves by a random integer in [-AMP, AMP] (seeded, deterministic); a down/up pair keeps order.
// Keys before tick 180 (the countdown) are not moved. The jittered inputs go to a temporary folder.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const CLI = fileURLToPath(new URL('../../../src/cli.ts', import.meta.url));
const [dir, amp, runs] = [process.argv[2], +process.argv[3], +process.argv[4]];
const lines = readFileSync(`${dir}/race.input`, 'utf8').split('\n').filter((l) => /^\d+ /.test(l));
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const tmp = mkdtempSync(join(tmpdir(), 'jit-'));
let ok = 0; const laps = [];
for (let r = 0; r < runs; r++) {
  const ev = lines.map((l, i) => { const [t, k, d] = l.split(' '); const j = Math.round((rnd() * 2 - 1) * amp); return { t: Math.max(0, +t + (+t >= 180 ? j : 0)), k, d, i }; });
  ev.sort((a, b) => a.t - b.t || a.i - b.i);
  const f = join(tmp, `${amp}-${r}.input`);
  writeFileSync(f, ev.map((e) => `${e.t} ${e.k} ${e.d}`).join('\n') + '\n');
  const out = execFileSync('node', [CLI, 'run', `${dir}/race.kiln`, '--input', f, '--events', '--ticks', '2600'], { encoding: 'utf8' });
  const m = /event (\d+) lap player/.exec(out);
  if (m) { ok++; laps.push(+m[1]); }
}
console.log(`${dir} jitter ±${amp} ticks: ${ok}/${runs} copies complete lap 1${laps.length ? ` (at ticks ${laps.join(',')})` : ''}`);
