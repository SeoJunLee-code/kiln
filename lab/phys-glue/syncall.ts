// argv: root listfile ticks. Every scene on every backend: synctest (save every tick, back 5) and single rewinds at spread ticks.
import { readFileSync, existsSync } from 'node:fs'; import { join, basename } from 'node:path';
const [R, list, T] = process.argv.slice(2), N = +T;
const { synctest } = await import(`${R}/src/synctest.ts`), { loadMods } = await import(`${R}/src/load.ts`), { parseScene } = await import(`${R}/src/scene.ts`), { parseInput, step, hash } = await import(`${R}/src/sim.ts`), { loadBackend, freeLink, physicsHash } = await import(`${R}/src/physics.ts`), net = await import(`${R}/src/net.ts`); await import(`${R}/src/round.ts`);
for (const b of ['rapier', 'box2d', 'box3d']) await loadBackend(b);
const tot: Record<string, number[]> = {};
for (const f of readFileSync(list, 'utf8').trim().split('\n')) for (const b of ['rapier', 'box2d', 'box3d']) {
  const file = join(R, f); let text = readFileSync(file, 'utf8');
  text = /^world\b.*physics=/m.test(text) ? text.replace(/(^world\b.*physics=)\w+/m, `$1${b}`) : /^world\b/m.test(text) ? text.replace(/^world\b/m, `world physics=${b}`) : `world physics=${b}\n${text}`;
  const inp = file.replace(/\.kiln$/, '.input'), input = existsSync(inp) ? readFileSync(inp, 'utf8') : undefined;
  let line = '';
  try {
    const script = input ? parseInput(input) : new Map();
    const r = await synctest({ text, file, script, ticks: N, rewind: 5, mods: () => loadMods(text, file), input });
    line = r.code === 0 ? 'ok' : r.lines.find((l: string) => /^E /.test(l))!.slice(0, 110);
    // single rewinds
    const mods = await loadMods(text, file), go = (): any => { const w = parseScene(text, file).world; w.pre = mods.pre; w.post = mods.post; return w; };
    const end = Math.min(N, 120), a = go(); for (let i = 0; i < end; i++) step(a, script); const want = hash(a) + physicsHash(a); freeLink(a);
    let bad = 0, n = 0; for (let t = 3; t < end - 6; t += 4) { n++; const w = go(); while (w.tick < t) step(w, script); const s = net.save(w); for (let i = 0; i < 5; i++) step(w, script); net.restore(w, s); while (w.tick < end) step(w, script); if (hash(w) + physicsHash(w) !== want) bad++; freeLink(w); }
    line += `  single ${bad}/${n}`;
    const c = (tot[b] ??= [0, 0, 0]); c[0]++; if (r.code) c[1]++; if (bad) c[2]++;
  } catch (e) { const m = (e as Error).message.split('\n')[0]; if (/2D only|not loaded/.test(m)) continue; line = 'THROWS ' + m.slice(0, 110); }
  console.log(b.padEnd(7), f.replace(/^proof\//, '').slice(-60).padEnd(60), line);
}
console.log('scenes, synctest fails, single rewinds fail:', JSON.stringify(tot)); process.exit(0);
