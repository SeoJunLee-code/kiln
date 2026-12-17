// node bench/physbench/report.ts [results/FILE.jsonl] → markdown tables on stdout and FILE.md.
// Without an argument, uses the newest results/*.jsonl.
// ms/step = per-run mean of the timed steps; across repeats we show the median and [min–max].

import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
let file = process.argv[2];
if (!file) {
  const dir = join(HERE, 'results');
  file = readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}
const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const machine = lines.find((l) => l.type === 'machine') ?? {};
const runs = lines.filter((l) => l.type === 'run');
const errors = lines.filter((l) => l.type === 'error');
const skips = lines.filter((l) => l.type === 'skip');

const ENGINE_ORDER = ['box2d-native', 'box2d-ref', 'box2d-wasm', 'rapier', 'rapier-det', 'kiln'];
const engines = ENGINE_ORDER.filter((e) => runs.some((r) => r.engine === e))
  .concat([...new Set(runs.map((r) => r.engine))].filter((e) => !ENGINE_ORDER.includes(e)));
const caseIds: string[] = (machine.cases ?? []).map((c: any) => c.id);
for (const r of runs) if (!caseIds.includes(r.case)) caseIds.push(r.case);

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; };
const sel = (c: string, e: string) => runs.filter((r) => r.case === c && r.engine === e);
const fmt = (x: number) => (!isFinite(x) ? '—' : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x >= 1 ? x.toFixed(2) : x.toFixed(3));
const fmtInt = (x: number) => (!isFinite(x) ? '—' : Math.round(x).toLocaleString('en-US'));
function stat(c: string, e: string, key = 'msPerStep') {
  const xs = sel(c, e).map((r) => (key === 'p50' ? (r.stepMs?.length ? median(r.stepMs) : NaN) : r[key])).filter((x) => typeof x === 'number' && isFinite(x));
  return { med: median(xs), min: Math.min(...xs), max: Math.max(...xs), n: xs.length };
}

const out: string[] = [];
const p = (s = '') => out.push(s);
p(`# Physics throughput — ${file.split('/').pop()}`);
p();
p(`Machine: ${machine.cpu}, ${machine.cores} cores, ${machine.memGB} GB, ${machine.os}; Node ${machine.node}; ${machine.gcc}; AVX2 ${machine.avx2}.`);
p(`Box2D ${machine.box2d?.tag} ${machine.box2d?.sha}; ${Object.entries(machine.versions ?? {}).map(([k, v]) => `${k} ${v}`).join(', ')}. Kiln ${machine.kilnSha}. Repeats ${machine.repeats}${machine.quick ? ' (quick)' : ''}, each a fresh process, single thread.`);
p();
p('## ms per step (median of repeats [min–max]; × = ratio to box2d-native median)');
p();
p(`| case | bodies | steps | ${engines.join(' | ')} |`);
p(`|---|---:|---:|${engines.map(() => '---:').join('|')}|`);
for (const c of caseIds) {
  const any = runs.find((r) => r.case === c);
  if (!any) continue;
  const nat = stat(c, 'box2d-native').med;
  const cells = engines.map((e) => {
    const s = stat(c, e);
    if (!s.n) return '—';
    const ratio = isFinite(nat) && e !== 'box2d-native' ? ` (${(s.med / nat).toFixed(1)}×)` : '';
    return `${fmt(s.med)} [${fmt(s.min)}–${fmt(s.max)}]${ratio}`;
  });
  const bodies = [...new Set(runs.filter((r) => r.case === c && r.engine !== 'box2d-ref').map((r) => r.bodies))].join('/');
  p(`| ${c} | ${bodies} | ${any.steps} | ${cells.join(' | ')} |`);
}
p();

p('## Steady state: median single-step ms (per run), median over repeats');
p();
p('Less sensitive than the mean to JIT warm-up, GC pauses and the settling transient.');
p();
p(`| case | ${engines.filter((e) => e !== 'box2d-ref').join(' | ')} |`);
p(`|---|${engines.filter((e) => e !== 'box2d-ref').map(() => '---:').join('|')}|`);
for (const c of caseIds) {
  if (!runs.some((r) => r.case === c)) continue;
  p(`| ${c} | ${engines.filter((e) => e !== 'box2d-ref').map((e) => fmt(stat(c, e, 'p50').med)).join(' | ')} |`);
}
p();

// Scaling: log-log least squares of ms/step vs dynamic bodies over the pyramid series.
const pyr = caseIds.filter((c) => /^pyramid-b\d+$/.test(c));
if (pyr.length >= 2) {
  p('## Scaling (large_pyramid base 10…100): exponent k in ms ≈ a·bodies^k');
  p();
  p('| engine | ' + pyr.map((c) => c.replace('pyramid-', '')).join(' | ') + ' | k (all) | k (b≥40) |');
  p('|---|' + pyr.map(() => '---:').join('|') + '|---:|---:|');
  for (const e of engines) {
    const pts = pyr.map((c) => ({ b: Number(c.slice(9)), ms: stat(c, e).med })).filter((x) => isFinite(x.ms));
    if (pts.length < 2) continue;
    const fit = (q: typeof pts) => {
      if (q.length < 2) return NaN;
      const xs = q.map((x) => Math.log((x.b * (x.b + 1)) / 2)), ys = q.map((x) => Math.log(x.ms));
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
      let sxy = 0, sxx = 0;
      for (let i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
      return sxy / sxx;
    };
    p(`| ${e} | ${pyr.map((c) => fmt(stat(c, e).med)).join(' | ')} | ${fit(pts).toFixed(2)} | ${fit(pts.filter((x) => x.b >= 40)).toFixed(2)} |`);
  }
  p();
}

const envCases = caseIds.filter((c) => /^small-e\d+$/.test(c));
if (envCases.length) {
  p('## Multi-env throughput (small = 55-box pyramid; env-steps per second, median [min–max])');
  p();
  p(`| engine | ${envCases.map((c) => `envs ${c.slice(7)}`).join(' | ')} |`);
  p(`|---|${envCases.map(() => '---:').join('|')}|`);
  for (const e of engines) {
    if (e === 'box2d-ref') continue;
    const cells = envCases.map((c) => { const s = stat(c, e, 'envStepsPerSec'); return s.n ? `${fmtInt(s.med)} [${fmtInt(s.min)}–${fmtInt(s.max)}]` : '—'; });
    if (cells.every((x) => x === '—')) continue;
    p(`| ${e} | ${cells.join(' | ')} |`);
  }
  p();
}

p('## Determinism (final-state hash across repeats = separate processes)');
p();
p(`| case | ${engines.filter((e) => e !== 'box2d-ref').join(' | ')} | native = wasm |`);
p(`|---|${engines.filter((e) => e !== 'box2d-ref').map(() => '---').join('|')}|---|`);
for (const c of caseIds) {
  const cells = engines.filter((e) => e !== 'box2d-ref').map((e) => {
    const hs = sel(c, e).map((r) => r.hash).filter(Boolean);
    if (!hs.length) return '—';
    const d = new Set(hs).size;
    return d === 1 ? `match ×${hs.length}` : `**MISMATCH** ${d} distinct / ${hs.length}`;
  });
  const n = new Set(sel(c, 'box2d-native').map((r) => r.hash)), w = new Set(sel(c, 'box2d-wasm').map((r) => r.hash));
  const nw = n.size && w.size ? ([...n].every((h) => w.has(h)) && n.size === w.size ? 'same' : 'differ') : '—';
  p(`| ${c} | ${cells.join(' | ')} | ${nw} |`);
}
p();
const ref = caseIds.filter((c) => sel(c, 'box2d-ref').length);
if (ref.length) {
  p('## Cross-check: our native driver vs Box2D\'s own benchmark app (same library, 1 thread)');
  p();
  p('| case | driver ms/step | benchmark app ms/step | ratio |');
  p('|---|---:|---:|---:|');
  for (const c of ref) {
    const a = stat(c, 'box2d-native').med, b = stat(c, 'box2d-ref').med;
    p(`| ${c} | ${fmt(a)} | ${fmt(b)} | ${(a / b).toFixed(2)} |`);
  }
  p();
}
if (errors.length || skips.length) {
  p('## Errors and skips');
  p();
  const seen = new Set<string>();
  for (const e of skips) p(`- skip ${e.engine}: ${e.reason}`);
  for (const e of errors) {
    const k = `${e.case}/${e.engine}/${e.error}`;
    if (seen.has(k)) continue;
    seen.add(k);
    p(`- ${e.case} / ${e.engine}: status ${e.status} ${e.signal ?? ''} \`${e.cmd}\` → ${e.error}`);
  }
  p();
}

const md = out.join('\n');
writeFileSync(file.replace(/\.jsonl$/, '.md'), md + '\n');
process.stdout.write(md + '\n');
