// Where a TTVG judging round's time goes, stage by stage (card ③, docs/EXP-JUDGESTAGES-2026-12-19.ko.md).
//
//   node bench/judgestages.ts LOG.jsonl... [--reps 3] [--engines DIR [--prepare]] [--audit FILE] [--json FILE]
//   node bench/judgestages.ts --plans DIR --game DIR [--reps 3] ...   plans with no judge log (each played with kiln trial)
//   node bench/judgestages.ts --table FILE.json [--audit FILE]     the markdown table of a finished run
//
// A judge log (proof/ttvg/*/S*-kiln-*/judge-N.jsonl, stream-json of a headless Claude Code run) holds
// every tool call with the time it was asked and answered. The model's time and the tools' time come
// from scripts/agentcost.ts. The tools' time is then split by playing the round's own game runs again
// on this machine: each `node trial.mjs --plan P --out O` (kiln trial) and `node play.mjs ...` (the play
// box) the judge ran, with the plan as the judge had written it at that moment (its Write calls and
// heredocs, replayed in order; the file on disk only when the log does not have it). kiln trial reports
// its own stages (KILN_TRIAL_STAGES, src/trial.ts); what is left of the call's wall time is the two Node
// processes starting and ending. The play box is real time by design: 1.5 s of page start plus the
// plan's own length; the rest of it is build, browser and close.
//
// The engine is the one the judge had: series.json next to the log names its commit, and
// `--engines DIR` holds a checkout of each commit at DIR/k-COMMIT with bench/judgestages-trial.patch
// applied (the stage timing of src/trial.ts, nothing else); `--prepare` makes them (git worktree).
// Without --engines the runs use this checkout (today's engine: the plays can differ, the hashes say).
//
// No model is called. Each round is played `reps` times; the table holds the median and the spread.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cost } from '../scripts/agentcost.ts';

type Rec = Record<string, unknown>;
/** One game run the judge asked for, in the order asked. */
export interface Run { kind: 'trial' | 'play'; plan: string; planText?: string; from: 'log' | 'disk' | 'missing'; recordedMs: number; recordedShots: Map<number, string> }

const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0; };

/** The heredocs of a shell command: `cat > FILE <<'E' ... E`. */
function heredocs(cmd: string, cwd: string): [string, string][] {
  const out: [string, string][] = [];
  const re = /cat\s+>\s*(\S+)\s*<<\s*'?(\w+)'?\n([\s\S]*?)\n\2(?:\n|$)/g;
  for (let m = re.exec(cmd); m; m = re.exec(cmd)) out.push([resolve(cwd, m[1]), m[3] + '\n']);
  return out;
}

/** The game runs of one judge log, with each plan as it stood when the run was asked for. */
export function runsOf(logFile: string): Run[] {
  const judge = join(dirname(resolve(logFile)), 'judge');
  const files = new Map<string, string>(), asked = new Map<string, { t: string; cmd: string }>(), runs: Run[] = [];
  for (const line of readFileSync(logFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let d: Rec; try { d = JSON.parse(line); } catch { continue; }
    const content = (d.message as Rec | undefined)?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content as Rec[]) {
      if (d.type === 'assistant' && c.type === 'tool_use') {
        const input = c.input as Rec;
        if (c.name === 'Write') files.set(resolve(judge, String(input.file_path)), String(input.content));
        if (c.name === 'Bash') asked.set(String(c.id), { t: String(d.timestamp), cmd: String(input.command) });
      }
      if (d.type === 'user' && c.type === 'tool_result' && asked.has(String(c.tool_use_id))) {
        const a = asked.get(String(c.tool_use_id))!;
        const text = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? (c.content as Rec[]).map((b) => String(b.text ?? '')).join('') : '';
        if (c.is_error && /requires approval|can't be checked/.test(text)) continue; // never ran
        const cwd = /^cd\s+(\S+)/.exec(a.cmd)?.[1] ?? judge;
        for (const [f, body] of heredocs(a.cmd, cwd)) files.set(f, body);
        const shots = new Map<number, string>();
        for (const m of text.matchAll(/^(?:shot|line) t=(\d+)\S*(?: \(\d+\))? tick=\d+ hash=(\w+)/gm)) shots.set(+m[1], m[2]);
        const ms = Date.parse(String(d.timestamp)) - Date.parse(a.t);
        const calls = [...a.cmd.matchAll(/node\s+(trial|play)\.mjs\s+--plan\s+(\S+)\s+--out\s+(\S+)/g)];
        for (const m of calls) {
          const plan = resolve(cwd, m[2]);
          const planText = files.get(plan) ?? (existsSync(plan) ? readFileSync(plan, 'utf8') : undefined);
          runs.push({ kind: m[1] as 'trial' | 'play', plan, planText, from: files.has(plan) ? 'log' : planText ? 'disk' : 'missing', recordedMs: ms / calls.length, recordedShots: shots });
        }
      }
    }
  }
  return runs;
}

export interface Played { stages: Record<string, number>; wall: number; matched: number; compared: number }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The commit of the engine the judge played (series.json next to the log), if it says. */
export function commitOf(logFile: string): string | undefined {
  const f = join(dirname(resolve(logFile)), 'series.json');
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as { kiln?: string }).kiln || undefined : undefined;
}

/** The judge protocol of a log (series.json or run.json next to it), if it says. */
export function protocolOf(logFile: string): string | undefined {
  for (const n of ['series.json', 'run.json']) {
    const f = join(dirname(resolve(logFile)), n);
    if (existsSync(f)) return (JSON.parse(readFileSync(f, 'utf8')) as { protocol?: string }).protocol || undefined;
  }
  return undefined;
}

/** A checkout of `commit` at DIR/k-COMMIT with the stage timing patch, made once. */
export function prepare(dir: string, commit: string): string {
  const at = join(resolve(dir), `k-${commit}`);
  if (existsSync(at)) return at;
  const git = (args: string[], cwd = ROOT): void => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`); };
  git(['worktree', 'add', '--detach', at, commit]);
  git(['apply', join(ROOT, 'bench', 'judgestages-trial.patch')], at);
  symlinkSync(join(ROOT, 'node_modules'), join(at, 'node_modules'));
  if (existsSync(join(ROOT, 'backends', 'rapier', 'node_modules'))) symlinkSync(join(ROOT, 'backends', 'rapier', 'node_modules'), join(at, 'backends', 'rapier', 'node_modules'));
  return at;
}

/** The judge's trial.mjs / play.mjs, pointed at `engine`: the same two processes the judge started. */
function launcher(game: string, kind: 'trial' | 'play', engine: string, tmp: string): string {
  const f = join(tmp, `${kind}.mjs`);
  const args = kind === 'trial' ? [join(engine, 'src', 'cli.ts'), 'trial', game] : [join(engine, 'scripts', 'ttvg', 'playbox.ts'), '--engine', 'kiln', '--game', game, '--kiln', engine];
  writeFileSync(f, `import { spawnSync } from 'node:child_process'\nconst r = spawnSync(process.execPath, ${JSON.stringify(args)}.concat(process.argv.slice(2)), { stdio: 'inherit' })\nprocess.exitCode = r.status ?? 2\n`);
  return f;
}

/** Play one run as the judge did, timing its stages. */
function play(game: string, run: Run, tmp: string, i: number, engine: string): Played {
  const plan = join(tmp, `p${i}.json`), out = join(tmp, `o${i}`), times = join(tmp, `t${i}.jsonl`);
  writeFileSync(plan, run.planText!);
  rmSync(times, { force: true });
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [launcher(game, run.kind, engine, tmp), '--plan', plan, '--out', out], { encoding: 'utf8', env: { ...process.env, KILN_TRIAL_STAGES: times }, maxBuffer: 1 << 28 });
  const wall = performance.now() - t0;
  rmSync(out, { recursive: true, force: true });
  const stages: Record<string, number> = {};
  if (run.kind === 'trial' && existsSync(times)) {
    const t = JSON.parse(readFileSync(times, 'utf8').trim().split('\n').at(-1)!) as { ms: number; uptime: number; stages: Record<string, number> };
    Object.assign(stages, t.stages);
    const inside = Object.values(t.stages).reduce((a, b) => a + b, 0);
    stages['trial.other'] = Math.max(0, t.ms - inside);
    stages['node.start'] = t.uptime - t.ms; // the kiln process from its start to the trial: Node, TypeScript, imports
    stages['node.exit'] = Math.max(0, wall - t.uptime); // the outer trial.mjs process and the kiln process ending
  } else if (run.kind === 'play') {
    const p = JSON.parse(run.planText!) as { end: number };
    stages['play.realtime'] = Math.min(wall, 1500 + p.end);
    stages['play.build+browser'] = wall - stages['play.realtime'];
  } else stages['failed'] = wall;
  let matched = 0, compared = 0;
  for (const m of r.stdout.matchAll(/^(?:shot|line) t=(\d+)\S*(?: \(\d+\))? tick=\d+ hash=(\w+)/gm)) {
    const want = run.recordedShots.get(+m[1]);
    if (want === undefined) continue;
    compared++; if (want === m[2]) matched++;
  }
  const sought = /^seek .*$/m.exec(r.stdout)?.[0].slice(0, 200);
  if (process.env.JUDGESTAGES_VERBOSE) console.error(`run ${i} ${run.kind} plan from ${run.from}, hashes ${matched}/${compared}, ${(wall / 1000).toFixed(1)} s (judge ${(run.recordedMs / 1000).toFixed(1)} s)${sought ? ` ${sought}` : ''}`);
  return { stages, wall, matched, compared };
}

export interface Round {
  log: string; engine: string; seconds: number; model: number; tools: number; recorded: Record<string, number>;
  runs: number; fromLog: number; missing: number; matched: number; compared: number;
  local: Record<string, number>; localWall: number; spread: number; reps: number[];
}

/** One judge log, played `reps` times. */
export function round(logFile: string, reps: number, audit?: string, engines?: string): Round {
  const commit = commitOf(logFile), engine = engines && commit ? prepare(engines, commit) : ROOT;
  const c = cost(readFileSync(logFile, 'utf8'));
  const all = runsOf(logFile);
  const recorded: Record<string, number> = { trial: 0, play: 0 };
  for (const r of all) recorded[r.kind] += r.recordedMs / 1000;
  const shellAll = c.calls.filter((x) => x.tool.startsWith('shell')).reduce((a, x) => a + Math.max(0, x.ms), 0) / 1000;
  recorded.otherShell = Math.max(0, shellAll - recorded.trial - recorded.play);
  recorded.otherTools = Math.max(0, c.toolSeconds - shellAll);
  const game = join(dirname(resolve(logFile)), 'judged-game');
  return replay(shortName(logFile), game, all, { seconds: c.seconds, model: c.modelSeconds, tools: c.toolSeconds, recorded }, reps, audit, engine, commit);
}

/** A folder of plans with no judge log (S4 v1.3 kept only its plans and run.json): each plan played with kiln trial. */
export function planRound(plans: string, game: string, reps: number, audit?: string): Round {
  const runs: Run[] = readdirSync(plans).filter((f) => f.endsWith('.json')).sort().map((f) => ({ kind: 'trial', plan: join(plans, f), planText: readFileSync(join(plans, f), 'utf8'), from: 'disk', recordedMs: 0, recordedShots: new Map() }));
  const run = join(dirname(resolve(plans)), 'run.json');
  const r = existsSync(run) ? JSON.parse(readFileSync(run, 'utf8')) as { seconds: Record<string, number>; secondsBy?: Record<string, number>; modelSeconds: number } : undefined;
  if (r?.secondsBy) r.seconds = r.secondsBy;
  const tools = r ? Object.values(r.seconds).reduce((a, b) => a + b, 0) : 0;
  const recorded = { trial: r?.seconds.trial ?? 0, play: r?.seconds.playbox ?? 0, otherShell: r?.seconds['shell other'] ?? 0, otherTools: tools - (r?.seconds.trial ?? 0) - (r?.seconds.playbox ?? 0) - (r?.seconds['shell other'] ?? 0) };
  return replay(`${basename(dirname(resolve(plans)))}/plans`, resolve(game), runs, { seconds: (r?.modelSeconds ?? 0) + tools, model: r?.modelSeconds ?? 0, tools, recorded }, reps, audit, ROOT, undefined);
}

function replay(name: string, game: string, all: Run[], rec: { seconds: number; model: number; tools: number; recorded: Record<string, number> }, reps: number, audit: string | undefined, engine: string, commit: string | undefined): Round {
  const runs = all.filter((r) => r.planText);
  const tmp = mkdtempSync(join(tmpdir(), 'judgestages-'));
  const perRep: Record<string, number>[] = [], walls: number[] = [];
  let matched = 0, compared = 0;
  for (let k = 0; k < reps; k++) {
    const sum: Record<string, number> = {};
    let wall = 0;
    const began = new Date().toISOString();
    runs.forEach((run, i) => {
      const p = play(game, run, tmp, i, engine);
      wall += p.wall;
      for (const [s, ms] of Object.entries(p.stages)) sum[s] = (sum[s] ?? 0) + ms;
      if (k === 0) { matched += p.matched; compared += p.compared; }
    });
    perRep.push(sum); walls.push(wall);
    if (audit) for (const [s, ms] of Object.entries(sum)) appendFileSync(audit, JSON.stringify({ kind: 'work', card: 'judgestages', stage: s, start: began, end: new Date().toISOString(), ms: Math.round(ms), calls: 0, tokensIn: 0, tokensOut: 0, usd: 0, note: `${name} engine ${engine === ROOT ? 'this checkout' : commit} rep ${k + 1}/${reps}, ${runs.length} game runs replayed` }) + '\n');
  }
  rmSync(tmp, { recursive: true, force: true });
  const keys = new Set(perRep.flatMap((r) => Object.keys(r)));
  const local: Record<string, number> = {};
  for (const s of keys) local[s] = median(perRep.map((r) => r[s] ?? 0)) / 1000;
  const w = median(walls);
  return {
    log: name, engine: engine === ROOT ? 'this checkout' : commit!, ...rec,
    runs: all.length, fromLog: all.filter((r) => r.from === 'log').length, missing: all.filter((r) => r.from === 'missing').length,
    matched, compared, local, localWall: w / 1000, spread: w ? (Math.max(...walls) - Math.min(...walls)) / w : 0, reps: walls.map((x) => x / 1000),
  };
}

/** Stages put together for the table: what a person would name, and what card ① would change. */
export const GROUPS: [string, string[]][] = [
  ['seek (엔진이 장면을 찾는 탐색)', ['seek']],
  ['그림: 페이지가 그리고 PNG로 인코딩 (kiln.shot)', ['page.shot']],
  ['프로세스 종료 대기 (trial이 끝난 뒤)', ['node.exit']],
  ['그림: 플레이어 페이지 열기', ['page.open']],
  ['브라우저 시작·닫기', ['browser.launch', 'browser.close', 'page.close', 'draw.import']],
  ['그림: 페이지가 틱을 따라잡기·DevTools 왕복·파일 쓰기', ['page.runTo', 'page.trip', 'png.write']],
  ['Node 시작·TypeScript·import (kiln 프로세스)', ['node.start']],
  ['엔진: 시뮬 틱·화면 글줄·해시', ['sim', 'screen']],
  ['게임 로드·증거·결과 쓰기', ['game.open', 'player.open', 'evidence', 'write', 'trial.other', 'failed']],
  ['play box: 실시간 재생 (1.5 s + 계획 길이, 설계상)', ['play.realtime']],
  ['play box: 빌드·브라우저·닫기', ['play.build+browser']],
];
const TRIAL = new Set(GROUPS.slice(0, 9).flatMap(([, k]) => k));

/** The table: the judge's recorded time, its tool time split by this machine's stage shares, per round and in all. */
export function table(rounds: Round[], audit?: string): string {
  const out: string[] = [];
  const est = (r: Round): Record<string, number> => {
    const localTrial = Object.entries(r.local).filter(([k]) => TRIAL.has(k)).reduce((a, [, v]) => a + v, 0);
    const localPlay = (r.local['play.realtime'] ?? 0) + (r.local['play.build+browser'] ?? 0);
    const e: Record<string, number> = {};
    for (const [name, keys] of GROUPS) {
      const v = keys.reduce((a, k) => a + (r.local[k] ?? 0), 0);
      const isPlay = keys[0].startsWith('play.');
      e[name] = isPlay ? (localPlay ? v * r.recorded.play / localPlay : 0) : (localTrial ? v * r.recorded.trial / localTrial : 0);
    }
    return e;
  };
  // Noise: per stage group, the spread of the three runs over their median, from the audit lines.
  const noise: Record<string, number[]> = {};
  if (audit && existsSync(audit)) {
    const by = new Map<string, Record<string, number>>(); // log+rep -> stage -> ms
    for (const l of readFileSync(audit, 'utf8').split('\n')) {
      if (!l.includes('"judgestages"')) continue;
      const x = JSON.parse(l) as { stage: string; ms: number; note: string };
      const key = x.note.replace(/ engine .*rep (\d+)\/.*/, ' $1');
      const m = by.get(key) ?? {}; m[x.stage] = x.ms; by.set(key, m);
    }
    const logs = new Set([...by.keys()].map((k) => k.replace(/ \d+$/, '')));
    for (const [name, keys] of GROUPS) {
      const total = [0, 0, 0];
      for (const lg of logs) for (let k = 0; k < 3; k++) { const m = by.get(`${lg} ${k + 1}`) ?? {}; total[k] += keys.reduce((a, s) => a + (m[s] ?? 0), 0); }
      noise[name] = total;
    }
  }
  const all: Record<string, number> = {};
  let secs = 0, model = 0, tools = 0, other = 0, otherShell = 0;
  for (const r of rounds) {
    const e = est(r);
    for (const [k, v] of Object.entries(e)) all[k] = (all[k] ?? 0) + v;
    secs += r.seconds; model += r.model; tools += r.tools; other += r.recorded.otherTools; otherShell += r.recorded.otherShell;
  }
  const n = rounds.length, pct = (v: number): string => `${(100 * v / secs).toFixed(1)}%`, f = (v: number): string => (v / n).toFixed(1);
  const localAll: Record<string, number> = {};
  for (const r of rounds) for (const [name, keys] of GROUPS) localAll[name] = (localAll[name] ?? 0) + keys.reduce((a, k) => a + (r.local[k] ?? 0), 0);
  out.push(`| 단계 | 한 라운드 평균 (s) | 라운드 시간 중 | 이 기계에서 다시 돌림 (s, 3회 중앙값) | 3회 잡음 |`, '|---|---:|---:|---:|---:|');
  out.push(`| **라운드 전체** (판정 로그) | ${f(secs)} | 100% | | |`);
  out.push(`| 모델 대기 (판정 로그) | ${f(model)} | ${pct(model)} | | |`);
  const gap = Math.max(0, secs - model - tools); // agentcost counts calls that overlap once; a negative gap of a second is that, not time
  out.push(`| 하네스·도구 사이 (판정 로그: 전체 − 모델 − 도구, 0 아래는 0) | ${f(gap)} | ${pct(gap)} | | |`);
  out.push(`| 도구 안 (판정 로그) | ${f(tools)} | ${pct(tools)} | | |`);
  const spread = (name: string): string => { const t = noise[name]; if (!t) return ''; const md = median(t); return md ? `${(100 * (Math.max(...t) - Math.min(...t)) / md).toFixed(0)}%` : ''; };
  for (const [name] of [...GROUPS].sort((a, b) => (all[b[0]] ?? 0) - (all[a[0]] ?? 0))) {
    if (!all[name] && !localAll[name]) continue;
    out.push(`| — ${name} | ${f(all[name])} | ${pct(all[name])} | ${(localAll[name] / n).toFixed(1)} | ${spread(name)} |`);
  }
  out.push(`| — 그 밖의 셸 (판정 로그) | ${f(otherShell)} | ${pct(otherShell)} | | |`);
  out.push(`| — Read·Write 등 (판정 로그) | ${f(other)} | ${pct(other)} | | |`);
  out.push('', '| 라운드 | 엔진 | 전체 s | 모델 s | 도구 s | trial s (로그) | play s (로그) | 이 기계 다시 돌린 합 s (3회) | 3회 잡음 | 해시 일치 |', '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of rounds) out.push(`| ${r.log} | ${r.engine} | ${r.seconds.toFixed(0)} | ${r.model.toFixed(0)} | ${r.tools.toFixed(0)} | ${r.recorded.trial.toFixed(0)} | ${r.recorded.play.toFixed(0)} | ${r.localWall.toFixed(1)} (${r.reps.map((x) => x.toFixed(1)).join(', ')}) | ${(r.spread * 100).toFixed(0)}% | ${r.matched}/${r.compared} |`);
  return out.join('\n') + '\n';
}

const shortName = (f: string): string => `${basename(dirname(resolve(f)))}/${basename(f, '.jsonl')}`;

function main(argv: string[]): number {
  const flag = (n: string): string | undefined => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const logs = argv.filter((a, i) => a.endsWith('.jsonl') && !['--audit', '--json', '--engines', '--plans', '--game'].includes(argv[i - 1]));
  if (!logs.length && !flag('--table') && !flag('--plans')) { console.log('node bench/judgestages.ts LOG.jsonl... [--reps 3] [--engines DIR [--prepare]] [--audit FILE] [--json FILE] | --plans DIR --game DIR [--reps 3] | --table FILE.json [--audit FILE]'); return 2; }
  if (flag('--table')) { process.stdout.write(table(JSON.parse(readFileSync(flag('--table')!, 'utf8')) as Round[], flag('--audit'))); return 0; }
  const reps = Number(flag('--reps') ?? 3), audit = flag('--audit'), json = flag('--json'), engines = flag('--engines');
  if (argv.includes('--prepare')) { if (!engines) { console.log('--prepare needs --engines DIR'); return 2; } for (const l of logs) { const c = commitOf(l); if (c) console.log(prepare(engines, c)); } return 0; }
  const protocols = [...new Set(logs.map((l) => protocolOf(l) ?? 'no protocol named'))];
  if (protocols.length > 1) { console.log(`these logs were judged by more than one protocol (${protocols.join(', ')}); their times do not average: run each on its own`); return 2; }
  const rounds: Round[] = [];
  const plans = flag('--plans');
  for (const l of plans ? [plans] : logs) {
    const r = plans ? planRound(plans, flag('--game')!, reps, audit) : round(l, reps, audit, engines);
    rounds.push(r);
    console.log(`${r.log} (engine ${r.engine}): ${r.seconds.toFixed(0)} s (model ${r.model.toFixed(0)}, tools ${r.tools.toFixed(0)}: trial ${r.recorded.trial.toFixed(0)}, play ${r.recorded.play.toFixed(0)}); `
      + `replayed ${r.runs - r.missing}/${r.runs} runs (${r.fromLog} plans from the log), hashes ${r.matched}/${r.compared}, `
      + `local ${r.localWall.toFixed(1)} s median of ${reps} (${r.reps.map((x) => x.toFixed(1)).join(', ')}; spread ${(r.spread * 100).toFixed(0)}%)`);
    const top = Object.entries(r.local).sort((a, b) => b[1] - a[1]);
    console.log('  ' + top.map(([s, v]) => `${s} ${v.toFixed(2)}`).join(', '));
    if (json) { mkdirSync(dirname(resolve(json)), { recursive: true }); writeFileSync(json, JSON.stringify(rounds, null, 1) + '\n'); }
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
