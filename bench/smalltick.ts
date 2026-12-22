// Small game scenes with rigid bodies: how long a tick takes, and how many ticks one core gets through, as a proof runs
// them (headless, the scene played for 600 ticks and started again, its recorded input given).
//   node bench/smalltick.ts [--runs 3] [--out FILE.jsonl]
// Every run is a new process held to one core (Linux `taskset`; elsewhere not held, and the table says so).
// `ticks in 5 s`: from the start of the process, so with Node, the engine and the backend loading and V8 warming up.
// `per second`: from the third second on. Only `step` and starting the scene again are counted: no expect is checked.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), LEN = 600;
const pct = (xs: number[], p: number): number => { const a = xs.slice().sort((x, y) => x - y); return a[Math.max(0, Math.ceil(p * a.length) - 1)]; };

if (process.argv[2] === 'one') {
  const [, , , which, backend] = process.argv;
  const { parseScene } = await import('../src/scene.ts');
  const { hash, parseInput, step } = await import('../src/sim.ts');
  const { freeLink, loadBackend } = await import('../src/physics.ts');
  let text: string, input = '', file = 'pile';
  if (which.startsWith('pile')) {
    const { scene, scene2 } = await import('./bodies.ts');
    text = (backend === 'box2d' ? scene2 : scene)(+which.slice(4), backend);
  } else {
    file = root + which;
    text = readFileSync(file, 'utf8');
    text = /^world\b.*physics=/m.test(text) ? text.replace(/^(world\b.*physics=)\w+/m, `$1${backend}`) : text.replace(/^world\b/m, `world physics=${backend}`);
    try { input = readFileSync(file.replace(/\.kiln$/, '.input'), 'utf8').split(/\r?\n/).filter((l) => !/^\s*expect\b/.test(l)).join('\n'); } catch { /* none */ }
  }
  await loadBackend(backend, file, text);
  if (/^\s*(timer|when)\b|reset:/m.test(text)) await import('../src/rules.ts');
  if (/^\s*(round|poly|rot|quat)\b/m.test(text)) await import('../src/round.ts');
  const script = parseInput(input), ready = performance.now(), ticks: number[] = [];
  let n = 0, at5 = 0, warm = 0, from = 0, h = '', bodies = 0, awake = 0;
  // performance.now() counts from the start of the process.
  while (performance.now() < 5000) {
    const w = parseScene(text, file).world;
    for (let i = 0; i < LEN && performance.now() < 5000; i++) {
      const t = performance.now();
      step(w, script);
      const e = performance.now();
      n++;
      if (e >= 2000) { if (!from) from = e; else { warm++; ticks.push(e - t); } }
    }
    if (w.tick === LEN) {
      const end = hash(w);
      if (h && end !== h) throw new Error('two plays of the scene ended differently');
      if (!h) {
        h = end;
        const link = w.link as import('../src/physics.ts').Link;
        for (const [id, kind] of link.kinds) if (kind === 'dynamic') { bodies++; if (!link.world.asleep(id)) awake++; }
      }
    }
    freeLink(w);
  }
  at5 = n;
  console.log(JSON.stringify({ scene: which, backend, bodies, awake, hash: h, ready, p50: pct(ticks, 0.5), p95: pct(ticks, 0.95), max: pct(ticks, 1), perSecond: (warm * 1000) / (performance.now() - from), at5 }));
} else {
  const argv = process.argv.slice(2), opt = (k: string): string | undefined => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const cases: [string, string][] = [];
  for (const n of [30, 100, 300]) for (const b of ['box2d', 'box3d']) cases.push([`pile${n}`, b]);
  cases.push(['tests/fixtures/flat/room.kiln', 'box2d']);
  for (const s of ['tumble3d', 'roll3d', 'quarry3d']) for (const b of ['rapier', 'box3d']) cases.push([`examples/${s}.kiln`, b]);
  const runs = +(opt('--runs') ?? 3), held = spawnSync('taskset', ['-c', '1', 'true']).status === 0, me = fileURLToPath(import.meta.url), rows: Record<string, any>[] = [];
  for (let r = 0; r < runs; r++) for (const [s, b] of cases) {
    const cmd = [me, 'one', s, b], x = held ? spawnSync('taskset', ['-c', '1', process.execPath, ...cmd], { encoding: 'utf8' }) : spawnSync(process.execPath, cmd, { encoding: 'utf8' });
    if (x.status !== 0) { console.error(`${s} ${b}: ${x.stderr.slice(0, 600)}`); continue; }
    rows.push(JSON.parse(x.stdout));
  }
  if (opt('--out')) writeFileSync(opt('--out')!, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${held ? 'One core' : 'NOT held to one core'}, Node ${process.version}, ${runs} runs. Median of the runs (lowest to highest).\n`);
  console.log('| Scene | Backend | Bodies (awake at tick 600) | median ms | p95 ms | worst ms | ticks per second | ticks in 5 s from start | first tick after |\n|---|---|---|---|---|---|---|---|---|');
  for (const [s, b] of cases) {
    const rs = rows.filter((r) => r.scene === s && r.backend === b);
    if (!rs.length) { console.log(`| ${s} | ${b} | failed |`); continue; }
    const m = (k: string): number => pct(rs.map((r) => r[k]), 0.5), span = (k: string): string => `${m(k).toFixed(0)} (${Math.min(...rs.map((r) => r[k])).toFixed(0)} to ${Math.max(...rs.map((r) => r[k])).toFixed(0)})`;
    console.log(`| ${s.replace(/^.*\//, '')} | ${b} | ${rs[0].bodies} (${rs[0].awake})${new Set(rs.map((r) => r.hash)).size > 1 ? ' HASHES DIFFER' : ''} | ${m('p50').toFixed(3)} | ${m('p95').toFixed(3)} | ${m('max').toFixed(1)} | ${span('perSecond')} | ${span('at5')} | ${m('ready').toFixed(0)} ms |`);
  }
}
