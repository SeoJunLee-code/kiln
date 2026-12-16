// What kiln playtest costs and finds (plan 2026-12-16 §15.2): for each scene, every policy plays
// --runs times (default 250: 1,000 plays for four policies), on one thread, and this writes the
// throughput, the machine time per 1,000 plays (no model is asked: tokens 0), the findings and
// how many of them played again the same. Times are this machine's; findings and inputs are the
// same on every machine.
//   node bench/playtest.ts [--runs N] [--out FILE.json] [SCENE ...]
import { writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { playtestCommand } from '../src/playtest.ts';

const args = process.argv.slice(2), flag = (k: string): string | undefined => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
const runs = +(flag('--runs') ?? 250), out = flag('--out');
const scenes = args.filter((a, i) => a.endsWith('.kiln') && args[i - 1] !== '--out');
const list = scenes.length ? scenes : ['bench/playtest/planted.kiln', 'bench/playtest/keys.kiln', 'examples/quest.kiln', 'examples/gauntlet.kiln', 'examples/platformer.kiln', 'examples/dungeon.kiln'];
const rows: unknown[] = [];
for (const scene of list) {
  const json = `${process.env.TMPDIR ?? '/tmp'}/kiln-playtest-${process.pid}.json`;
  const cpu0 = process.cpuUsage(), t0 = performance.now();
  const r = await playtestCommand([scene, '--runs', String(runs), '--json', json]);
  const wall = performance.now() - t0, cpu = process.cpuUsage(cpu0);
  const { report } = JSON.parse((await import('node:fs')).readFileSync(json, 'utf8'));
  const steps = report.ticks + report.peeks, search = report.policies.reduce((s: number, p: { searchMs: number }) => s + p.searchMs, 0);
  const row = {
    scene, plays: report.plays, ticks: report.ticks, lookahead: report.peeks,
    playMs: Math.round(report.ms), searchMs: Math.round(search), wallMs: Math.round(wall), cpuMs: Math.round((cpu.user + cpu.system) / 1000),
    stepsPerSec: Math.round((steps * 1000) / (report.ms - search)), playedTicksPerSec: Math.round((report.ticks * 1000) / (report.ms - search)),
    cpuSecPer1000Plays: +(((cpu.user + cpu.system) / 1e6) * (1000 / report.plays)).toFixed(1), tokens: 0,
    findings: report.findings.map((x: { f: { kind: string; key: string; tick: number }; policy: string; seed: number; times: number; alike: number; input: string; from: number; repro: boolean }) => ({ kind: x.f.kind, key: x.f.key, tick: x.f.tick, policy: x.policy, seed: x.seed, plays: x.times, alike: x.alike, lines: x.input ? x.input.trimEnd().split('\n').length : 0, from: x.from, repro: x.repro })),
    repro: `${report.findings.filter((x: { repro: boolean }) => x.repro).length}/${report.findings.length}`,
    replayed: `${report.replays - report.unequal}/${report.replays}`,
    policies: report.policies.map((p: { name: string; plays: number; found: number; alike: number; cells: number; ends: number }) => ({ name: p.name, plays: p.plays, found: p.found, alike: p.alike, cells: p.cells, ends: p.ends })),
  };
  rows.push(row);
  console.log(JSON.stringify(row));
  if (r.code === 2) console.log(r.text);
}
const result = { date: new Date().toISOString().slice(0, 10), machine: `${cpus()[0]?.model ?? '?'} x${cpus().length}, node ${process.version}, one thread`, runsPerPolicy: runs, rows };
if (out) writeFileSync(out, JSON.stringify(result, null, 1) + '\n');
