// Does the fast way say the same as the plain one? Every copy in every play to its end, by the
// engine's own `run`, with nothing left out and no order; then the rows and what became of each copy
// are set against what verify.ts says (given all the time it wants).
//   node lab/verify-proof/engine/slow.ts GAMEDIR...
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { loadMods } from '../../../src/load.ts';
import { freeLink, loadBackend, physicsOf } from '../../../src/physics.ts';
import { run } from '../../../src/run.ts';
import type { RunResult } from '../../../src/run.ts';
import { labelText } from '../../../src/sim.ts';
import { apply, copiesOf } from './copies.ts';
import { open } from './plays.ts';
import { verify } from './verify.ts';

type Plain = { state: string; broke: number[] };
/** Longer than any play here takes; a loop that never ends is stopped by it. */
const LONG = 15_000;

if (isMainThread) for (const dir of process.argv.slice(2)) {
  const game = open(dir), copies = copiesOf(game.files), tmp = mkdtempSync(join(tmpdir(), 'kiln-slow-')), broke = new Map<number, number>(), state = new Map<number, string>(), odd: string[] = [];
  const v = await verify(dir, { budget: 600 });
  let at = 0;
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    const start = (): Worker => new Worker(new URL(import.meta.url), { workerData: { dir, tmp, lane: `${lane}-${at}` }, execArgv: ['--no-warnings'] });
    let w = start();
    while (at < copies.length) {
      const id = at++, r = await new Promise<Plain>((ok) => {
        const t = setTimeout(() => { void w.terminate(); w = start(); ok({ state: 'hung', broke: [] }); }, LONG * 2);
        w.once('message', (x: Plain) => { clearTimeout(t); ok(x); });
        w.postMessage(id);
      });
      state.set(id, r.state);
      for (const n of r.broke) broke.set(n, (broke.get(n) ?? 0) + 1);
    }
    await w.terminate();
  }));
  rmSync(tmp, { recursive: true, force: true });
  // One that hangs after a promise has failed is seen by the fast way, which stops there.
  for (const [id, s] of v.copyStates!) { const mine = state.get(id)!, his = s === 'idle' ? 'same' : s; if (mine !== his && !(mine === 'hung' && his === 'seen')) odd.push(`copy ${copies[id].file}:${copies[id].line} ${copies[id].what}: fast ${s}, plain ${mine}`); }
  for (const r of v.rows) if (r.v !== 'person' && r.v !== 'none' && (r.broke > 0) !== broke.has(r.n)) odd.push(`check ${r.n}: fast ${r.broke}, plain ${broke.get(r.n) ?? 0}`);
  console.log(`${basename(dir)}: ${copies.length} copies, ${v.rows.length} rows, ${odd.length} said otherwise${odd.map((o) => `\n  ${o}`).join('')}`);
} else {
  const { dir, tmp, lane } = workerData as { dir: string; tmp: string; lane: string }, game = open(dir), copies = copiesOf(game.files);
  let n = 0;
  const end = (r: RunResult): string => { const w = r.world; return `${r.tick} ${w.events.map((e) => `${e.tick} ${e.name} ${e.a} ${e.b}`).join('|')} ${w.names.map((name, id) => { const p = w.get(id, 'pos'), b = w.get(id, 'box'), s = w.get(id, 'sprite'); return name == null ? '' : `${name} ${p?.x} ${p?.y} ${p?.z} ${b?.w} ${b?.h} ${s?.color} ${s?.image} ${s?.glyph} ${w.has(id, 'label') ? labelText(w, id) : ''} ${w.get(id, 'tiles')?.rows ?? ''}`; }).join('|')}`; };
  const play = async (files: Map<string, string>, i: number): Promise<{ r: RunResult; end: string } | undefined> => {
    const c = game.cases[i], at = join(tmp, `${lane}-${n++}`);
    mkdirSync(at);
    for (const [f, t] of files) if (f.endsWith('.ts')) writeFileSync(join(at, f), t);
    const text = files.get(c.scene)!, file = join(dir, c.scene);
    try {
      await loadBackend(physicsOf(text), file, text, async (p) => new Uint8Array(readFileSync(join(dir, p))));
      const r = run(text, { input: c.input && files.get(c.input), inputFile: c.input, file, mods: await loadMods(text, join(at, c.scene)) }), e = end(r);
      if (r.world.physics) freeLink(r.world);
      return { r, end: e };
    } catch { return undefined; }
  };
  const right: string[] = [];
  parentPort!.on('message', async (id: number) => {
    for (const c of game.cases) right[c.id] ??= (await play(game.files, c.id))!.end;
    const k = copies[id], files = new Map(game.files).set(k.file, apply(game.files.get(k.file)!, k)), broke = new Set<number>();
    let hit = false, changed = false;
    for (const c of game.cases) {
      const got = await play(files, c.id);
      if (!got) { hit = true; continue; }
      for (const e of got.r.expects) if (e.ok === false && (!c.tags.length || c.tags.some((t) => t.line === e.line))) { hit = true; for (const t of c.tags) if (t.line === e.line) broke.add(t.n); }
      if (got.end !== right[c.id]) changed = true;
    }
    parentPort!.postMessage({ state: hit ? 'seen' : changed ? 'changed' : 'same', broke: [...broke] } satisfies Plain);
  });
}
