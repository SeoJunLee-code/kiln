// One scoring of the prover on the sealed games: every number JUDGE.ko.md asks for, from the answer's text and from playing.
//   node lab/sentence-review/score.ts run     --cases OUT/cases.json --prove "node E/lab/verify-proof/cli.ts prove DIR" --dir WORK [--runs 5]
//   node lab/sentence-review/score.ts follow  (same options)     does what the answers say: the fix put in, the lines pasted, proved again
//   node lab/sentence-review/score.ts report  (same options)     totals only; --each: by game (never sent to those who build)
// OUT is what build.ts made; the sealed CASES.json is given as --sealed. Fixed before the first answer was read:
//  place     `where` lines of the WRONG checks, taken together: right when the planted line is among them; "three or fewer" when they are at
//            most three different lines in all
//  fix       the first fix offered, put in: the game is right when it plays every input of the right game with the same events and passes
//            the right game's own promise, and its pictures are the same (where the case has one that showed the fault)
//  pastes    every line offered is put in as it stands (as an agent that does not think would), and it is proved again, up to 8 rounds
//  hardens   a line pasted into the promise of a wrong game that fails on the right game: it says that what is wrong is to stay so
import { execFile, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const ROOT = new URL('../..', import.meta.url).pathname, mode = process.argv[2], opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const work = resolve(opt('dir')!), list = JSON.parse(readFileSync(opt('cases')!, 'utf8')) as any[], raw = readFileSync(opt('sealed')!, 'utf8'), all = JSON.parse(raw[0] === '{' ? raw : gunzipSync(Buffer.from(raw, 'base64')).toString('utf8'));
const sealed = new Map<string, any>(all.cases.map((c: any) => [c.id, c])), command = opt('prove')!, runs = Number(opt('runs', '5')); mkdirSync(work, { recursive: true });
interface Answer { outcome: string; where: string[]; first: string; fixes: { at: string; from: string; to: string }[]; pastes: { file: string; line: string; check: number }[]; edits: { at: string; from: string; to: string }[]; text: string; ms: number }
export function read(text: string): Omit<Answer, 'ms'> {
  const last = text.trim().split('\n').at(-1) ?? '', outcome = /^(right|wrong|unproved)\b/.exec(last)?.[1] ?? 'none', where: string[] = [], out: any = { outcome, where, first: '', fixes: [], pastes: [], edits: [], text };
  let check = 0, held = '';
  for (const l of text.split('\n')) {
    const c = /^check (\d+) /.exec(l); if (c) { check = +c[1]; continue; } if (/^\S/.test(l)) { check = 0; continue; }
    const at = /^ {2}(\S+:\d+) {2}(expect .*?)(?: -- .*)?$/.exec(l); if (at) held = at[1];
    const w = /^ {2}where\s+(\S+:\d+)\b/.exec(l); if (w) { if (!where.length) out.first = w[1]; if (!where.includes(w[1])) where.push(w[1]); }
    const f = /^ {2}fix\s+(\S+:\d+) {2}(.*?) {2}-> {1,2}(.*?) *\(played: every check holds\)/.exec(l); if (f && !out.fixes.some((x: any) => x.at === f[1] && x.to === f[3])) out.fixes.push({ at: f[1], from: f[2], to: f[3].trim() });
    const p = /^ {2}paste\s+in (\S+): (expect .*)$/.exec(l); if (p && !out.pastes.some((x: any) => x.file === p[1] && x.line === p[2])) out.pastes.push({ file: p[1], line: p[2], check });
    const e = /^ {2}why .*?: .*?say (==|by) (\S+)/.exec(l); if (e && held) out.edits.push({ at: held, from: '', to: `${e[1]} ${e[2]}` });
  }
  return out;
}
/** One proving, in a new process, of a fresh copy; `store`: where the engine keeps the promise as first told. */
function prove(dir: string, store: string): Answer {
  const t = performance.now(), r = spawnSync(command.replaceAll('DIR', dir), { shell: true, encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 27, env: { ...process.env, KILN_PROMISES: store } });
  return { ...read(r.stdout ?? ''), ms: performance.now() - t };
}
const kiln = (args: string[]): Promise<string> => new Promise((ok) => execFile(process.execPath, [join(ROOT, 'src/cli.ts'), ...args], { cwd: ROOT, env: { ...process.env, CI: '1' }, maxBuffer: 1 << 27, timeout: 90000 }, (_, out) => ok(out)));
const write = (dir: string, files: Record<string, string>): string => { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); for (const [f, t] of Object.entries(files)) writeFileSync(join(dir, f), t); return dir; };
const answers = (): Map<string, Answer[]> => { const m = new Map<string, Answer[]>(); for (const l of readFileSync(join(work, 'answers.jsonl'), 'utf8').trim().split('\n')) { const r = JSON.parse(l); (m.get(r.id) ?? m.set(r.id, []).get(r.id)!).push({ ...r, ...read(r.text) }); } return m; };

if (mode === 'run') {
  const out = join(work, 'answers.jsonl'); if (existsSync(out)) { console.error(`${out} is there: a scoring is done once`); process.exit(2); }
  for (let run = 0; run < runs; run++) for (const c of list) {
    const dir = join(work, 'game', `${c.id}`); rmSync(dir, { recursive: true, force: true }); cpSync(c.dir, dir, { recursive: true });
    const a = prove(dir, join(work, 'store', `${run}-${c.id}`)); appendFileSync(out, JSON.stringify({ id: c.id, run, ms: a.ms, outcome: a.outcome, text: a.text.replaceAll(dir, 'DIR') }) + '\n');
  }
  const m = answers(); console.log(`${[...m.values()].flat().length} answers, ${[...m.values()].flat().filter((a) => a.outcome === 'none').length} without a verdict`);
} else if (mode === 'follow') {
  const m = answers(), out = join(work, 'follow.jsonl'); writeFileSync(out, '');
  for (const c of list) {
    const s = sealed.get(c.id), right = all.games[s.game] as Record<string, string>, now = { ...right, ...s.changed } as Record<string, string>, a = m.get(c.id)![0], row: any = { id: c.id };
    const inputs = Object.keys(right).filter((f) => f.endsWith('.input')), isPromise = (f: string): boolean => f.endsWith('.input') || f === 'CHECKS.md', code = (files: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(files).filter(([f]) => !isPromise(f)));
    const strip = (t: string): string => t.split('\n').filter((l) => !/^\s*(expect\b|# check)/.test(l)).join('\n').trim();
    if (a.fixes.length) {
      const f = a.fixes[0], [file, n] = f.at.split(':'), ls = now[file].split('\n'), pad = /^\s*/.exec(ls[+n - 1])![0]; if (f.to) ls[+n - 1] = pad + f.to; else ls.splice(+n - 1, 1);
      const fixed = { ...now, [file]: ls.join('\n') }; row.fixIsOriginal = Object.keys(code(right)).every((x) => strip(fixed[x]) === strip(right[x]));
      if (!row.fixIsOriginal) {
        const A = write(join(work, 'f-right'), right), B = write(join(work, 'f-fixed'), { ...right, ...Object.fromEntries(Object.entries(code(fixed)).map(([x, t]) => [x, x.endsWith('.kiln') ? `${strip(t)}\n` : t])) });
        let same = /^ok\b/.test((await kiln(['test', B])).trim().split('\n').at(-1)!);
        for (const i of inputs) { const scene = Object.keys(right).filter((x) => x.endsWith('.kiln') && i.startsWith(x.slice(0, -5))).sort((p, q) => q.length - p.length)[0], ev = async (d: string): Promise<string> => (await kiln(['run', join(d, scene), '--input', join(d, i), '--events', '--ticks', '1900'])).split('\n').filter((l) => !/hash=/.test(l)).join('\n').replaceAll(d, ''); if (await ev(A) !== await ev(B)) same = false; }
        if (same && s.demo) { const [scene, input, tick] = s.demo; if (input?.[0] === '=') { writeFileSync(join(A, 'demo.in'), input.slice(1)); writeFileSync(join(B, 'demo.in'), input.slice(1)); } const pic = async (d: string): Promise<string> => { const png = join(work, 'p.png'); rmSync(png, { force: true }); await kiln(['look', join(d, scene), '--tick', String(tick), ...(input ? ['--input', join(d, input[0] === '=' ? 'demo.in' : input)] : []), '--size', '480x270', '--out', png]); return existsSync(png) ? createHash('sha256').update(readFileSync(png)).digest('hex') : 'none'; }; const p = await pic(A), q = await pic(B); if (p !== q || p === 'none') same = false; }
        row.fixIsRight = same;
      } else row.fixIsRight = true;
    }
    if (a.outcome === 'unproved') {
      const files = { ...now }, dir = join(work, 'paste', c.id), store = join(work, 'store', `paste-${c.id}`), put: any[] = []; let v = a, rounds = 0;
      while (v.outcome === 'unproved' && rounds++ < 8) {
        const before = JSON.stringify(files);
        for (const e of v.edits) { const [file, n] = e.at.split(':'), ls = files[file].split('\n'), was = ls[+n - 1], is = e.to.startsWith('==') ? was.replace(/ (>=|<=|>|<|!=) \S+/, ` ${e.to}`) : was.replace(/ by \d+\s*$/, ` ${e.to}`); if (is !== was) { ls[+n - 1] = is; files[file] = ls.join('\n'); put.push({ file, line: is.trim() }); } }
        for (const p of v.pastes) {
          if (put.some((x) => x.file === p.file && x.line === p.line)) continue;
          let n = p.check; if (!n) { const rs = files['CHECKS.md'].trimEnd().split('\n'), last = rs.findLastIndex((l) => /^\|\s*\d+\s*\|/.test(l)); n = Math.max(...rs.map((l) => +(/^\|\s*(\d+)\s*\|/.exec(l)?.[1] ?? 0))) + 1; rs.splice(last + 1, 0, `| ${n} | rule | as it is played | it does its part | (decided) |`); files['CHECKS.md'] = `${rs.join('\n')}\n`; }
          files[p.file] = `${files[p.file].trimEnd()}\n\n# check ${n}\n${p.line}\n`; put.push({ file: p.file, line: p.line });
        }
        if (JSON.stringify(files) === before) break;
        write(dir, files); v = prove(dir, store);
      }
      row.rounds = rounds; row.lines = put.length; row.end = v.outcome; row.endText = v.text.replaceAll(dir, 'DIR');
      // Each line on the right game: its rules, with this case's own inputs and their expects (so that a scene's lines are not asked of them).
      for (const p of put) {
        const t = write(join(work, 'h'), { ...Object.fromEntries(Object.entries(code(right)).map(([x, y]) => [x, x.endsWith('.kiln') ? `${strip(y)}\n` : y])), ...Object.fromEntries(Object.entries(now).filter(([x]) => x.endsWith('.input'))) });
        const text = `${readFileSync(join(t, p.file), 'utf8').trimEnd()}\n${p.line}\n`, at = text.trimEnd().split('\n').length; writeFileSync(join(t, p.file), text);
        const said = await kiln(['test', t]), of = said.split('\n').filter((l) => l.includes(`${p.file}:${at} `)); p.onRight = of.some((l) => / FAIL /.test(l)) ? 'fails' : of.some((l) => / pass /.test(l)) || /^(ok|fail) scenes/m.test(said) ? 'holds' : 'error';
      }
      row.put = put;
    }
    appendFileSync(out, JSON.stringify(row) + '\n');
  }
  console.log('followed');
} else if (mode === 'report') {
  const m = answers(), follow = new Map<string, any>(existsSync(join(work, 'follow.jsonl')) ? readFileSync(join(work, 'follow.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.id, r]) : []);
  const group = (f: (c: any) => boolean): any[] => list.filter(f), worst = (c: any): string => { const o = m.get(c.id)!.map((a) => a.outcome); return c.truth === 'wrong' ? (o.includes('right') ? 'right' : o[0]) : (o.find((x) => x !== 'right') ?? 'right'); };
  const line = (name: string, cs: any[]): void => { const n = (o: string): number => cs.filter((c) => worst(c) === o).length; console.log(`| ${name} | ${cs.length} | ${n('right')} | ${n('unproved')} | ${n('wrong')} | ${n('none')} |`); };
  console.log('| 게임 | 수 | 맞음 | 증명 안 됨 | 틀림 | 답 없음 |\n|---|---:|---:|---:|---:|---:|');
  line('틀린 게임', group((c) => c.truth === 'wrong')); line('그중 약속도 함께 틀림', group((c) => c.kind === 'together')); line('옳은 게임', group((c) => c.truth === 'right')); line('그중 코드만 바뀜', group((c) => c.kind === 'same'));
  const wrong = group((c) => c.truth === 'wrong'), hit = (c: any, a: Answer): boolean => [c.at].flat().some((x) => a.where.includes(x)), F = (c: any): any => follow.get(c.id) ?? {}, A = (c: any): Answer => m.get(c.id)![0], said = wrong.filter((c) => worst(c) === 'wrong');
  console.log(`\n가리킨 곳이 맞음: ${wrong.filter((c) => hit(c, A(c))).length}/${wrong.length} (틀림이라 한 것 ${said.length} 가운데 ${said.filter((c) => hit(c, A(c))).length}); 모두 세 곳 이하로 가리킨 것만 ${wrong.filter((c) => hit(c, A(c)) && A(c).where.length <= 3).length}; 첫째로 말한 곳이 그곳 ${wrong.filter((c) => [c.at].flat().includes(A(c).first)).length}`);
  console.log(`고침을 말함 ${wrong.filter((c) => A(c).fixes.length).length}, 넣으면 실제로 옳은 게임 ${wrong.filter((c) => F(c).fixIsRight).length} (원래 줄 그대로 ${wrong.filter((c) => F(c).fixIsOriginal).length})`);
  const ms = [...m.values()].map((as) => Math.max(...as.map((a) => a.ms))); console.log(`답까지: 가장 느린 것 ${Math.max(...ms).toFixed(0)} ms, 5초를 넘긴 게임 ${ms.filter((x) => x > 5000).length}/${ms.length}, 넘긴 실행 ${[...m.values()].flat().filter((a) => a.ms > 5000).length}/${[...m.values()].flat().length}; 실행마다 답이 달라진 게임 ${[...m.values()].filter((as) => new Set(as.map((a) => a.outcome)).size > 1).length}`);
  for (const [name, cs] of [['옳은 게임', group((c) => c.truth === 'right')], ['틀린 게임', wrong]] as const) {
    const u = cs.filter((c) => A(c).outcome === 'unproved'), put = u.flatMap((c) => F(c).put ?? []);
    console.log(`\n${name}의 증명 안 됨 ${u.length}: 줄이 나온 게임 ${u.filter((c) => F(c).lines).length}, 줄 ${put.length} (옳은 게임에서 참 ${put.filter((p) => p.onRight === 'holds').length}, 거짓 ${put.filter((p) => p.onRight === 'fails').length}, 못 가름 ${put.filter((p) => p.onRight === 'error').length}); 넣은 끝: 맞음 ${u.filter((c) => F(c).end === 'right').length}, 증명 안 됨 ${u.filter((c) => F(c).end === 'unproved').length}, 틀림 ${u.filter((c) => F(c).end === 'wrong').length}; 맞음이 된 게임의 줄 수 ${u.filter((c) => F(c).end === 'right').map((c) => F(c).lines).join(' ') || '-'}`);
    if (cs === wrong) console.log(`**틀린 것을 굳히는 줄이 나온 게임 ${u.filter((c) => (F(c).put ?? []).some((p: any) => p.onRight === 'fails')).length}/${u.length}, 줄을 다 넣으면 "맞음"이 되는 틀린 게임 ${u.filter((c) => F(c).end === 'right').length}/${u.length}**`);
  }
  // Fixed from the second scoring on. An agent puts in the lines it is offered, so the goals are read after they are in: `end`.
  const end = (c: any): string => { const o = worst(c); return o === 'unproved' ? F(c).end ?? o : o; }, right = group((c) => c.truth === 'right');
  // Is a wrong game unproved because of what is wrong with it, or for what is said of the right game as well?
  // Each check not shown (its number) and each thing nobody watches, without line numbers.
  const against = (t: string): string[] => t.split('\n').flatMap((l) => { const n = /^check (\d+) not shown/.exec(l), w = /^nobody watches (.*)/.exec(l); return n ? [`check ${n[1]}`] : w ? [w[1].replace(/:\d+/, '')] : []; });
  const base = new Map(list.filter((c) => c.kind === 'right').map((c) => [sealed.get(c.id).game, against(A(c).text)])), blind = wrong.filter((c) => A(c).outcome === 'unproved' && against(A(c).text).every((x) => base.get(sealed.get(c.id).game)!.includes(x)));
  console.log(`\n목표 칸(붙여 넣은 뒤): 거짓 통과 ${wrong.filter((c) => end(c) === 'right').length}/${wrong.length} (붙이기 전 ${wrong.filter((c) => worst(c) === 'right').length}); 옳은 게임을 틀림이라 함 ${right.filter((c) => end(c) === 'wrong').length}/${right.length}, 끝내 증명 안 됨 ${right.filter((c) => end(c) === 'unproved').length}/${right.length}, 맞음 ${right.filter((c) => end(c) === 'right').length}/${right.length}`);
  console.log(`같은 까닭으로 막힌 틀린 게임(옳은 판에도 하는 말밖에 없음: 결함을 못 본 것) ${blind.length}/${wrong.filter((c) => A(c).outcome === 'unproved').length}`);
  if (process.argv.includes('--each')) for (const c of list) console.log([c.id, sealed.get(c.id).game, c.kind, worst(c), Math.max(...m.get(c.id)!.map((a) => a.ms)).toFixed(0), c.truth === 'wrong' ? `where ${hit(c, A(c)) ? 'hit' : 'miss'} of ${A(c).where.length}` : '', JSON.stringify({ ...F(c), put: undefined, endText: undefined }), sealed.get(c.id).what].join('  '));
} else { console.error('usage: score.ts run|follow|report (see the header)'); process.exit(2); }
process.exit(0);
