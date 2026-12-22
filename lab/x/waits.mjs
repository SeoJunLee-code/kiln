// Runs one test file alone and says of each test how long it took and how much of the machine's processors was busy meanwhile.
import { spawn } from 'node:child_process';
import os from 'node:os';
import { writeFileSync } from 'node:fs';
writeFileSync('waits-rep.mjs', "export default async function* (es) { for await (const e of es) if ((e.type === 'test:pass' || e.type === 'test:fail') && e.data.nesting === 0) yield JSON.stringify({ t: Date.now(), ms: e.data.details.duration_ms, n: e.data.name, ok: e.type === 'test:pass' }) + '\\n'; }");
const cpu = () => os.cpus().reduce((a, c) => { const { idle, user, nice, sys, irq } = c.times; return [a[0] + user + nice + sys + irq, a[1] + idle]; }, [0, 0]);
const S = []; const tick = setInterval(() => S.push([Date.now(), cpu()[0]]), 100); S.push([Date.now(), cpu()[0]]);
const p = spawn(process.execPath, ['--test', '--test-reporter=./waits-rep.mjs', process.argv[2]], { stdio: ['ignore', 'pipe', 'inherit'] });
let out = ''; p.stdout.on('data', (d) => (out += d));
p.on('exit', () => {
  clearInterval(tick); S.push([Date.now(), cpu()[0]]);
  const at = (t) => { let i = S.findIndex((s) => s[0] >= t); if (i < 0) i = S.length - 1; return S[i][1]; };
  const rows = out.trim().split('\n').map(JSON.parse).filter((r) => !/\.test\.ts$/.test(r.n));
  let wall = 0, busy = 0;
  for (const r of rows) { r.busy = (at(r.t) - at(r.t - r.ms)) / 1000; wall += r.ms / 1000; busy += r.busy; }
  rows.sort((a, b) => b.ms - a.ms);
  console.log(`W ${process.argv[2]} cores=${os.availableParallelism()} tests=${rows.length} failed=${rows.filter((r) => !r.ok).length} wall=${wall.toFixed(0)}s processors=${busy.toFixed(0)}s = ${(busy / wall).toFixed(2)} at once`);
  for (const r of rows.slice(0, 45)) console.log(`W ${(r.ms / 1000).toFixed(1).padStart(6)}s  ${(r.busy / (r.ms / 1000)).toFixed(2)} at once  ${r.n.slice(0, 120)}`);
});
