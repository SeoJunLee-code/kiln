// Before the sieve was made fast: which way of doing less saves how much. A sample of the broken
// copies of a game is played in full, and for each play it is noted where it first differs from the
// right game's and where its first expect fails. From those: the ticks each way would have played.
//   node lab/verify-proof/engine/savings.ts GAMEDIR [SAMPLE]
import { mkdtempSync, copyFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../../../src/prove.ts';
import { loadMods } from '../../../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../../../src/physics.ts';
import { run } from '../../../src/run.ts';
import { hash } from '../../../src/sim.ts';
import { apply, copiesOf } from './copies.ts';
import { open } from './plays.ts';
import type { Case } from './plays.ts';

const dir = process.argv[2], want = +(process.argv[3] ?? 40), EVERY = 15, p = open(dir), all = copiesOf(p.files), by = Math.max(1, all.length / want), some = Array.from({ length: Math.min(want, all.length) }, (_, i) => all[Math.floor(i * by)]);
const tmp = mkdtempSync(join(tmpdir(), 'kiln-savings-'));
interface Played { ticks: number; hashes: string[]; fail: number | undefined; ms: number }
async function play(at: string, files: Map<string, string>, c: Case, hashes: boolean): Promise<Played> {
  const text = files.get(c.scene)!, file = join(at, c.scene), out: Played = { ticks: 0, hashes: [], fail: undefined, ms: 0 };
  let start = 0;
  try {
    await loadBackend(physicsOf(text), file, text);
    const mods = await loadMods(text, file), t0 = performance.now();
    const r = run(text, { input: c.input && files.get(c.input), inputFile: c.input, file, mods, ...(hashes ? { each: (w) => { if ((w.tick - start) % EVERY === 0) out.hashes.push(hash(w)); } } : {}) });
    out.ms = performance.now() - t0; out.ticks = r.world.tick;
    const mine = new Set(c.tags.map((t) => t.line));
    for (const e of r.expects) if (!e.ok && (!mine.size || mine.has(e.line))) out.fail = Math.min(out.fail ?? Infinity, e.kind === 'never' ? +(/tick (\d+)/.exec(e.note)?.[1] ?? out.ticks) : Math.min(e.by, out.ticks));
    if (r.world.physics) freeLink(r.world);
  } catch { out.fail = 0; }
  return out;
}
const right: Played[] = [];
let ms = 0;
for (const c of p.cases) { await play(dir, p.files, c, false); const q = await play(dir, p.files, c, false); ms += q.ms; right.push(await play(dir, p.files, c, true)); }
const T = right.reduce((s, r) => s + r.ticks, 0), sum = { all: 0, used: 0, fork: 0, first: 0, 'used+first': 0, 'used+fork': 0, 'fork+first': 0, 'all three': 0 };
let seen = 0, hidden = 0, same = 0;
for (const k of some) {
  const at = join(tmp, String(k.id)), files = new Map(p.files);
  files.set(k.file, apply(files.get(k.file)!, k));
  const { mkdirSync } = await import('node:fs');
  mkdirSync(at);
  for (const f of readdirSync(dir)) if (!p.files.has(f)) { try { copyFileSync(join(dir, f), join(at, f)); } catch { /* a folder */ } }
  for (const [f, t] of files) writeFileSync(join(at, f), t);
  let caught = false, changed = false, stopFirst = false, stopUsed = false, stopBoth = false;
  for (const [i, c] of p.cases.entries()) {
    const uses = c.scene === k.file || (k.file.endsWith('.ts') && p.files.get(c.scene)!.includes(`use ./${k.file}`)), r = uses ? await play(at, files, c, true) : right[i];
    const d = r.hashes.findIndex((h, j) => h !== right[i].hashes[j]), diff = r.fail === 0 && !r.hashes.length ? 0 : d >= 0 ? Math.max(0, (d - 1) * EVERY) : r.ticks !== right[i].ticks || r.fail !== undefined ? Math.max(0, Math.min(r.ticks, right[i].ticks) - EVERY) : undefined;
    const end = r.fail ?? r.ticks, last = r.ticks;
    if (diff !== undefined) changed = true;
    sum.all += last;
    if (uses && diff !== undefined) sum.used += last;
    if (diff !== undefined) { sum.fork += last - diff; sum['used+fork'] += last - diff; } else sum.fork += 0;
    if (!stopFirst) sum.first += end;
    if (!stopUsed && diff !== undefined) sum['used+first'] += end;
    if (!stopBoth && diff !== undefined) { sum['fork+first'] += Math.max(0, end - diff); sum['all three'] += Math.max(0, end - diff); }
    if (r.fail !== undefined) { caught = true; stopFirst = true; stopUsed = true; stopBoth = true; }
  }
  if (caught) seen++; else if (changed) hidden++; else same++;
  rmSync(at, { recursive: true, force: true });
}
rmSync(tmp, { recursive: true, force: true });
const n = some.length, est = (x: number): string => `${((x / n) * all.length * (ms / T) / 1000).toFixed(1)} s`;
console.log(`${dir.split('/').slice(-2).join('/')}: ${all.length} copies, ${n} played; the right game plays ${T} ticks in ${ms.toFixed(0)} ms`);
console.log(`  seen ${seen}, changed and unseen ${hidden}, no change ${same}`);
for (const [k, v] of Object.entries(sum)) console.log(`  ${k.padEnd(11)} ${(100 * v / sum.all).toFixed(0).padStart(3)}% of the ticks, ${est(v)} for all on one thread`);
