// What was measured before any code (PROMISE.ko.md 2): how many checks of the games there are fail on broken
// copies, and which still pass with no key pressed.   S=$(mktemp -d) node lab/verify-proof/before.ts [GAME] [PER]
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const R = new URL('../../', import.meta.url).pathname, { run, splitInput } = await import(R + 'src/run.ts'), { loadMods } = await import(R + 'src/load.ts'), { tagsIn } = await import(R + 'src/speccheck.ts'), { loadBackend, physicsOf } = await import(R + 'src/physics.ts'), { mutants } = await import(R + 'proof/mutation/mutants.ts');
const only = process.argv[2], per = +(process.argv[3] ?? 5), tmp = mkdtempSync(join(process.env.S!, 'loose-'));
const dirs = [['proof/spec-checks/S1', 'S1'], ['proof/spec-checks/S2', 'S2'], ['proof/spec-checks/S4', 'S4'], ...['platformer', 'runner', 'race', 'editor'].map((t) => ['templates/' + t, 'templates/' + t])];
for (const [d, name] of dirs) {
  if (only && !name.includes(only)) continue;
  const from = R + d, files = readdirSync(from).sort(), scenes = files.filter((f) => f.endsWith('.kiln'));
  const cases = scenes.flatMap((s) => { const st = s.slice(0, -5); return [files.includes(st + '.input') ? st + '.input' : '', ...files.filter((x) => x.startsWith(st + '.') && x.endsWith('.input') && x !== st + '.input')].map((i) => ({ s, i })); });
  let trace = ''; const play = async (dir: string, keys = true): Promise<Map<number, boolean>> => {
    const ok = new Map<number, boolean>(); trace = '';
    for (const { s, i } of cases) {
      let r: any, src = '', tags: any[] = [];
      const text = readFileSync(join(dir, s), 'utf8'), input = i ? readFileSync(join(dir, i), 'utf8') : undefined, own = input !== undefined && splitInput(input).expects.length > 0;
      src = own ? input! : text; tags = tagsIn(src, i || s).filter((t: any) => t.kind === 'check' && t.expects.length);
      if (!tags.length) continue;
      try { const file = join(dir, s), mods = await loadMods(text, file); await loadBackend(physicsOf(text), file, text); const inp = input === undefined ? undefined : keys ? input : input.split('\n').map((l) => (/^\s*(expect|#)/.test(l) ? l : '')).join('\n'); r = run(text, { input: inp, inputFile: i || undefined, file, mods }); } catch { r = undefined; } trace += r ? r.hash + r.world.tick + r.world.events.length : 'x';
      for (const t of tags) { const fine = !!r && t.expects.every((l: number) => r.expects.find((e: any) => e.line === l)?.ok); ok.set(t.n, (ok.get(t.n) ?? true) && fine); }
    }
    return ok;
  };
  const g = { name, from, files: files.filter((f) => !/CHECKS|\.md$/.test(f)), main: scenes[0] }, copy = (put: Record<string, any>, k: number | string): string => { const dir = join(tmp, name.replace('/', '-') + '-' + k); mkdirSync(dir, { recursive: true }); for (const f of g.files) if (put[f] === undefined) copyFileSync(join(from, f), join(dir, f)); for (const [f, v] of Object.entries(put)) if (v !== null) writeFileSync(join(dir, f), v); return dir; };
  g.main = scenes.map((s) => [s, readFileSync(join(from, s), 'utf8').length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const base = copy({}, 'base'); await play(base); const t0 = performance.now(); const right = await play(base), one = performance.now() - t0, same = trace, still = await play(base, false);
  const all: any[] = mutants([{ ...g, name: 'templates/' + name } as any], 1, per).filter((m: any) => !/asset|mesh|look|nondet/.test(m.kind)), kills = new Map<number, number>([...right.keys()].map((n) => [n, 0])); let seen = 0, hidden = 0; const ex: string[] = [];
  const t1 = performance.now(); let k = 0;
  for (const m of all) { const r = await play(copy(m.put, k++)); let any = false; for (const [n, fine] of r) if (!fine) { kills.set(n, kills.get(n)! + 1); any = true; } if (any) seen++; else if (trace !== same) { hidden++; if (hidden <= 3) ex.push(m.what.slice(0, 90)); } }
  const ms = performance.now() - t1, z = [...kills].filter(([, v]) => !v).map(([n]) => n);
  console.log(`${name}: checks ${right.size}, right game passes ${[...right.values()].filter(Boolean).length}, still pass with no key [${[...still].filter(([, v]) => v).map(([n]) => n)}], broken copies ${all.length}, seen ${seen}, changed the play and unseen ${hidden} {${ex.join(' ;; ')}}, checks no copy broke [${z}], one play of all ${one.toFixed(0)} ms, copies ${(ms / 1000).toFixed(1)} s on one thread`);
}
