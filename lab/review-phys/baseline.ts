// The baseline in one command, and later a prototype beside it. One process at a time, in turns, each run a new process.
//   node lab/review-phys/baseline.ts run [--repeats 5] [--out FILE] [--scenes a,b] [--engines box-t1,box-t4,rapier]
//        [--new DIR [--b2 box2d] [--b3 box3d]]      adds the engines new-t1 and new-t4: the checkout in DIR on its backends
//   node lab/review-phys/baseline.ts report FILE    markdown tables on stdout
// Without --new about 35 minutes, nearly all of it Rapier; `--engines box-t1,box-t4` about 4.
import { execSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { median, option, r4 } from './engine.ts';
import { child } from './pool.ts';
import { ALL } from './scenes.ts';

const HERE = fileURLToPath(new URL('../..', import.meta.url)), mode = process.argv[2];
const sh = (c: string, cwd = HERE): string => { try { return execSync(c, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
/** Time the machine took from this VM, and time it was busy, in ticks of 10 ms. */
const stat = (): number[] => { try { const v = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1).map(Number); return [v[7], v.slice(0, 8).reduce((a, b) => a + b, 0)]; } catch { return [0, 1]; } };

if (mode === 'run') {
  const out = option('out') ?? `lab/review-phys/results/baseline-${sh('git rev-parse --short eddb7ec')}.jsonl`, repeats = Number(option('repeats', '5')), fresh = option('new');
  const names = (option('engines') ?? `box-t1,box-t4,rapier${fresh ? ',new-t1,new-t4' : ''}`).split(','), want = option('scenes')?.split(',');
  const how = (name: string, dim: number): { root: string; backend: string; threads: string } => ({
    root: name.startsWith('new') ? fresh! : HERE, threads: name.endsWith('t4') ? '4' : '1',
    backend: name === 'rapier' ? 'rapier' : name.startsWith('new') ? option(dim === 2 ? 'b2' : 'b3', dim === 2 ? 'box2d' : 'box3d')! : dim === 2 ? 'box2d' : 'box3d',
  });
  // What is timed has to be eddb7ec's engine, whatever else this branch adds.
  const changed = sh('git diff --stat eddb7ec -- src backends bench/physbench');
  if (changed) { console.error(`the engine here is not eddb7ec's:\n${changed}`); process.exit(1); }
  for (let k = 0; os.loadavg()[0] > 0.3 && k < 60; k++) await new Promise((r) => setTimeout(r, 5000));
  const cpu = os.cpus()[0];
  writeFileSync(out, JSON.stringify({
    kind: 'machine', at: new Date().toISOString(), engine: 'eddb7ec', harness: sh('git rev-parse --short HEAD'), new: fresh ? sh('git rev-parse HEAD', fresh) : undefined, command: `node lab/review-phys/baseline.ts ${process.argv.slice(2).join(' ')}`,
    cpu: cpu.model, family: sh("grep -m1 'model\\s*:' /proc/cpuinfo"), cores: os.cpus().length, l3: sh("lscpu | grep 'L3 cache'"), memoryMB: Math.round(os.totalmem() / 2 ** 20), os: `${os.type()} ${os.release()} ${os.arch()}`, vm: sh('systemd-detect-virt'), node: process.version, loadBefore: os.loadavg(), repeats, engines: names,
  }) + '\n');
  for (let r = 0; r < repeats; r++) for (const s of ALL.filter((x) => x.timed && (!want || want.includes(x.id)))) for (let k = 0; k < names.length; k++) {
    // The engines take turns at going first.
    const name = names[(k + r) % names.length], h = how(name, s.dim), a = stat();
    const res = await child('tick.ts', ['--root', h.root, '--scene', s.id, '--backend', h.backend, '--threads', h.threads]), b = stat();
    appendFileSync(out, JSON.stringify({ kind: 'run', repeat: r, engine: name, at: new Date().toISOString(), load1: r4(os.loadavg()[0]), steal: r4((b[0] - a[0]) / Math.max(1, b[1] - a[1])), ...res, scene: s.id }) + '\n');
    console.error(`${r} ${s.id} ${name} ${res.ok ? `p95 ${res.p95} ${res.kilnHash}` : `FAILED ${res.err}`}`);
  }
} else if (mode === 'report') {
  const [m, ...rows] = readFileSync(process.argv[3], 'utf8').trim().split('\n').map((l) => JSON.parse(l)), names: string[] = m.engines;
  const f = (x: number): string => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x >= 1 ? x.toFixed(2) : x.toFixed(3));
  const ids = ALL.filter((s) => rows.some((r) => r.scene === s.id)).map((s) => s.id), cell = (id: string, e: string): any[] => rows.filter((r) => r.scene === id && r.engine === e && r.ok);
  const of = (id: string, e: string, k: string): number => median(cell(id, e).map((r) => r[k]));
  const table = (title: string, one: (id: string, e: string) => string, extra: [string, (id: string) => string][] = []): void => {
    console.log(`\n### ${title}\n\n| 장면 | ${[...names, ...extra.map((x) => x[0])].join(' | ')} |\n|---|${[...names, ...extra].map(() => '---:').join('|')}|`);
    for (const id of ids) console.log(`| ${id} | ${[...names.map((e) => (cell(id, e).length ? one(id, e) : '—')), ...extra.map((x) => x[1](id))].join(' | ')} |`);
  };
  const cv = (xs: number[]): number => { const a = xs.reduce((x, y) => x + y, 0) / xs.length; return Math.sqrt(xs.reduce((x, y) => x + (y - a) ** 2, 0) / Math.max(1, xs.length - 1)) / a; };
  console.log(`기계: ${m.cpu} (${m.family.replace(/\s+/g, ' ')}), ${m.cores}코어, ${m.l3.replace(/\s+/g, ' ')}, 메모리 ${m.memoryMB} MB, ${m.os} (${m.vm}), Node ${m.node}\n엔진 ${m.engine}${m.new ? `, 새 엔진 ${m.new}` : ''}, 하네스 ${m.harness}, ${m.at}, 시작 전 부하 ${m.loadBefore.map(f).join(' ')}\n명령: \`${m.command}\``);
  const failed = rows.filter((r) => !r.ok);
  console.log(`실행 ${rows.length}번, 실패 ${failed.length}번, 실행 중 load1 중앙값 ${f(median(rows.map((r) => r.load1)))}, steal 중앙값 ${(100 * median(rows.map((r) => r.steal))).toFixed(2)}% 최대 ${(100 * Math.max(...rows.map((r) => r.steal))).toFixed(2)}%`);
  table('틱 p95 (ms): 새 프로세스들의 중앙값 [최소–최대] 변동계수', (id, e) => { const x = cell(id, e).map((r) => r.p95); return `${f(median(x))} [${f(Math.min(...x))}–${f(Math.max(...x))}] ${(100 * cv(x)).toFixed(0)}%`; },
    names.includes('box-t4') ? [['가장 빠른 box의 1/100', (id) => { const x = Math.min(...['box-t1', 'box-t4'].filter((e) => cell(id, e).length).map((e) => of(id, e, 'p95'))); return (x / 100).toFixed(4); }]] : []);
  table('깨어 있는 틱만의 p95 (ms): 통째로 잠드는 장면은 잠들기 전 40틱', (id, e) => f(of(id, e, 'busyP95')));
  table('틱 p50 (ms)', (id, e) => f(of(id, e, 'p50')));
  table('첫 틱 (ms, 몸체를 만드는 틱) / 프로세스 시작부터 첫 틱 끝까지 (ms)', (id, e) => `${f(of(id, e, 'firstTickMs'))} / ${f(of(id, e, 'startMs'))}`);
  table('메모리 최대 (RSS MB)', (id, e) => f(of(id, e, 'peakMB')));
  table('틱마다 쓴 CPU 시간 (ms, 모든 스레드)', (id, e) => f(of(id, e, 'cpuMsPerTick')));
  table('끝 상태 해시 (Kiln / 몸체)', (id, e) => [...new Set(cell(id, e).map((r) => `${r.kilnHash} / ${r.hash.slice(0, 8)}`))].join(', '));
  if (names.includes('new-t4') || names.includes('new-t1')) {
    const best = (id: string, p: string): number => Math.min(...names.filter((e) => e.startsWith(p)).map((e) => of(id, e, 'p95'))), x = ids.map((id) => [id, best(id, 'box') / best(id, 'new')] as const).sort((a, b) => a[1] - b[1]);
    console.log(`\n**가장 나쁜 장면: ${x[0][0]} ${x[0][1].toFixed(2)}배** (${x.map(([id, v]) => `${id} ${v.toFixed(2)}`).join(', ')})`);
  }
} else { console.error('usage: baseline.ts run|report (see the header)'); process.exit(2); }
