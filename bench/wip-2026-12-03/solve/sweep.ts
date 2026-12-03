// Solve every example scene that has goals with solve() itself (not the command, which is being
// worked on), then play the answer as `test` does, to the last expect, and say whether all pass.
// usage: node sweep.ts SOLVE_MODULE OUT.json [budgetSeconds] [rounds] [scene names...]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { loadMods } from '/home/user/kiln/src/load.ts';
import { freeLink, loadBackend, physicsOf } from '/home/user/kiln/src/physics.ts';
import { run } from '/home/user/kiln/src/run.ts';
import { parseScene } from '/home/user/kiln/src/scene.ts';

const [mod, out, b = '20', r = '0', ...only] = process.argv.slice(2);
const { solve } = await import(mod);
const dirs = ['/home/user/kiln/examples'];
const rows: Record<string, unknown>[] = [];
let total = 0;
for (const dir of dirs) for (const f of readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort()) {
  if (only.length && !only.includes(f.replace('.kiln', ''))) continue;
  const file = join(dir, f), text = readFileSync(file, 'utf8');
  if (!/^expect\s+(reach|gone|event)/m.test(text)) continue;
  const mods = await loadMods(text, file);
  await loadBackend(physicsOf(text), file);
  const scripts = parseScene(text, file).uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
  const t0 = performance.now();
  const s = solve(text, { file, mods, scripts, budgetMs: +b * 1000, rounds: +r || undefined });
  const ms = Math.round(performance.now() - t0);
  total += ms;
  let test = '-';
  if (s.ok) {
    const g = run(text, { input: s.input, file, mods });
    if (g.world.physics) freeLink(g.world);
    const broke = g.expects.find((e) => !e.ok);
    test = broke ? `FAIL ${broke.text} -- ${broke.note}` : 'pass';
  }
  const row = { scene: f.replace('.kiln', ''), ok: s.ok, tick: s.tick, states: s.states, ms, answer: createHash('sha1').update(s.input).digest('hex').slice(0, 10), test, note: s.note.slice(0, 200) };
  rows.push(row);
  console.log(`${row.scene.padEnd(12)} ${s.ok ? 'ok  ' : 'FAIL'} tick=${String(s.tick).padStart(4)} states=${String(s.states).padStart(6)} ${String(ms).padStart(6)}ms ${row.answer} test=${test}${s.ok ? '' : ' :: ' + row.note}`);
}
console.log(`total ${total} ms, solved ${rows.filter((x) => x.ok).length}/${rows.length}, test passes ${rows.filter((x) => x.test === 'pass').length}`);
writeFileSync(out, JSON.stringify(rows, null, 1));
