// Does the fast way say the same as the plain one? Every copy in every play to its end, by the
// engine's own `run`, with nothing left out and no order; then the rows and the rules nobody promises
// are set against what verify.ts says (given all the time it wants).
//   node lab/verify-proof/engine/slow.ts GAMEDIR...
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { loadMods } from '../../../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../../../src/physics.ts';
import { run } from '../../../src/run.ts';
import type { RunResult } from '../../../src/run.ts';
import { labelText } from '../../../src/sim.ts';
import { apply, copiesOf } from './copies.ts';
import { open } from './plays.ts';
import { verify } from './verify.ts';

for (const dir of process.argv.slice(2)) {
  const game = open(dir), copies = copiesOf(game.files), tmp = mkdtempSync(join(tmpdir(), 'kiln-slow-')), broke = new Map<number, number>(), state = new Map<number, string>();
  let n = 0;
  const end = (r: RunResult): string => `${r.tick} ${r.world.events.map((e) => `${e.tick} ${e.name} ${e.a} ${e.b}`).join('|')} ${r.world.names.map((name, id) => { const w = r.world, p = w.get(id, 'pos'), b = w.get(id, 'box'), s = w.get(id, 'sprite'); return name == null ? '' : `${name} ${p?.x} ${p?.y} ${p?.z} ${b?.w} ${b?.h} ${s?.color} ${s?.image} ${s?.glyph} ${w.has(id, 'label') ? labelText(w, id) : ''} ${w.get(id, 'tiles')?.rows ?? ''}`; }).join('|')}`;
  const play = async (files: Map<string, string>, i: number): Promise<RunResult | undefined> => {
    const c = game.cases[i], at = join(tmp, String(n++));
    mkdirSync(at);
    for (const [f, t] of files) if (f.endsWith('.ts')) writeFileSync(join(at, f), t);
    const text = files.get(c.scene)!, file = join(dir, c.scene);
    try {
      await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
      const r = run(text, { input: c.input && files.get(c.input), inputFile: c.input, file, mods: await loadMods(text, join(at, c.scene)) });
      if (r.world.physics) freeLink(r.world);
      return r;
    } catch { return undefined; }
  };
  const right = await Promise.all(game.cases.map((c) => play(game.files, c.id)));
  const v = await verify(dir, { budget: 600 }), odd: string[] = [], hung = new Set(v.copyStates!.filter((s) => s[1] === 'hung').map((s) => s[0]));
  for (const k of copies) {
    // A loop that never ends would never end here either.
    if (hung.has(k.id)) { state.set(k.id, 'hung'); continue; }
    const files = new Map(game.files).set(k.file, apply(game.files.get(k.file)!, k));
    let hit = false, changed = false;
    for (const c of game.cases) {
      const r = await play(files, c.id);
      if (!r) { if (right[c.id]) hit = true; continue; }
      for (const e of r.expects) if (e.ok === false && (!c.tags.length || c.tags.some((t) => t.line === e.line))) { hit = true; for (const t of c.tags) if (t.line === e.line) broke.set(t.n, (broke.get(t.n) ?? 0) + 1); }
      // A label that is no text any more cannot be drawn: the game falls over.
      try { if (end(r) !== end(right[c.id]!)) changed = true; } catch { hit = true; }
    }
    state.set(k.id, hit ? 'seen' : changed ? 'changed' : 'same');
  }
  rmSync(tmp, { recursive: true, force: true });
  for (const [id, s] of v.copyStates!) { const mine = state.get(id)!, his = s === 'idle' ? 'same' : s; if (mine !== his) odd.push(`copy ${copies[id].file}:${copies[id].line} ${copies[id].what}: fast ${s}, plain ${mine}`); }
  for (const r of v.rows) if (r.v !== 'person' && r.v !== 'none' && (r.broke > 0) !== broke.has(r.n)) odd.push(`check ${r.n}: fast ${r.broke}, plain ${broke.get(r.n) ?? 0}`);
  console.log(`${basename(dir)}: ${copies.length} copies, ${v.rows.length} rows, ${odd.length} said otherwise${odd.map((o) => `\n  ${o}`).join('')}`);
}
