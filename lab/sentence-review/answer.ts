// The 5 s clock and what the answer is worth: a game and its promise handed to the engine, until it says right or wrong.
//   node lab/sentence-review/answer.ts --cases CASES.json [--server "node src/cli.ts mcp"] [--call JSON] [--cli "node src/cli.ts test DIR"]
//                                      [--runs 5] [--only a,b] [--out FILE.jsonl]
// CASES: [{ "id", "dir", "truth": "right" | "wrong", "at"?: "cat.ts:14", "was"?: "the line as it should be" }]. A wrong game has one
// planted fault; `at` is its line, or a list where any will do (a line taken out: the ones on both sides of it). DIR (and GAME in --call, by default {"cmd":"test","file":"GAME"}) is a fresh copy of it, so that nothing is
// left from before. Every run is a new server, asked for its tools first, so that it is up; --cli measures a new process instead.
// No model is called. The answer is read as lab/verify-proof/PROMISE.ko.md 3 writes it; its last line is `ok` or `fail`, or `ok ...` / `fail ...`.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

interface Case { id: string; dir: string; truth: 'right' | 'wrong'; at?: string | string[]; was?: string }
const ROOT = new URL('../..', import.meta.url).pathname, opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
if (!opt('cases')) { console.error('usage: answer.ts --cases CASES.json (see the header)'); process.exit(2); }
const only = opt('only')?.split(','), cases = (JSON.parse(readFileSync(opt('cases')!, 'utf8')) as Case[]).filter((c) => !only || only.includes(c.id));
const runs = Number(opt('runs', '5')), server = opt('server', 'node src/cli.ts mcp')!, call = opt('call', '{"cmd":"test","file":"GAME"}')!, cli = opt('cli'), LIMIT = 60000;

async function ask(dir: string): Promise<{ text: string; ms: number }> {
  if (cli) { const t = performance.now(), r = spawnSync(cli.replaceAll('DIR', dir), { shell: true, cwd: ROOT, encoding: 'utf8', timeout: LIMIT }); return { text: r.stdout ?? '', ms: performance.now() - t }; }
  const p = spawn(server, { shell: true, detached: true, cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] }), wait = new Map<number, (m: any) => void>(); let id = 0;
  createInterface({ input: p.stdout! }).on('line', (l) => { try { const m = JSON.parse(l); wait.get(m.id)?.(m); } catch { /* not a message */ } });
  const send = (method: string, params: object): Promise<any> => new Promise((ok, no) => { const n = ++id; wait.set(n, ok); setTimeout(() => no(new Error(`${method}: no answer in ${LIMIT / 1000} s`)), LIMIT).unref(); p.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  try {
    await send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'review', version: '1' } });
    p.stdin!.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); await send('tools/list', {});
    const args = JSON.parse(call, (_, v) => (typeof v === 'string' ? v.replaceAll('GAME', () => dir) : v)), t = performance.now(), m = await send('tools/call', { name: 'kiln', arguments: args });
    return { ms: performance.now() - t, text: m.error ? `error ${m.error.message}` : (m.result.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n') };
  } finally { try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* gone */ } }
}
/** What the text says. `lacks`: what an agent that sees only this text is not told about what is wrong. */
export function read(text: string): { verdict: 'ok' | 'fail' | 'none'; where: string[]; fixes: { at: string; from: string; to: string }[]; lacks: string[] } {
  const lines = text.trim().split('\n'), end = lines.at(-1) ?? '', verdict = /^ok\b/.test(end) ? 'ok' : /^fail\b/.test(end) ? 'fail' : 'none';
  const where = [...text.matchAll(/^\s+where\s+(\S+:\d+)/gm)].map((m) => m[1]), fixes = [...text.matchAll(/^\s+fix\s+(\S+:\d+) '(.*?)' -> '(.*?)'/gm)].map((m) => ({ at: m[1], from: m[2], to: m[3] })), lacks = new Set<string>();
  if (verdict === 'none') lacks.add('판정');
  // Each failing row and the lines under it.
  const rows: string[] = []; for (const l of lines) if (/^check \d+ (FAIL|loose)\b/.test(l)) rows.push(l); else if (/^\s/.test(l) && rows.length) rows[rows.length - 1] += `\n${l}`; else if (rows.length) rows.push('');
  const failing = rows.filter(Boolean);
  for (const r of failing) for (const [name, re] of [['어디', /^\s+where\s+\S+:\d+/m], ['본 것', /^\s+saw\s+\S/m], ['다시 보는 명령', /^\s+replay\s+\S/m], ['고칠 방법', /^\s+fix\s+\S/m]] as const) if (!re.test(r) && !(/ loose\b/.test(r.split('\n')[0]) && name !== '고칠 방법')) lacks.add(name);
  if (verdict === 'fail' && !failing.length && !/^(rule nobody promises|words nobody took)/m.test(text)) lacks.add('어느 줄이 틀렸는지');
  return { verdict, where: [...new Set(where)], fixes, lacks: [...lacks] };
}
const rows: any[] = []; if (opt('out')) writeFileSync(opt('out')!, '');
for (let run = 0; run < runs; run++) for (const c of cases) {
  const dir = mkdtempSync(join(os.tmpdir(), 'kiln-answer-')); cpSync(resolve(ROOT, c.dir), dir, { recursive: true });
  let got = { text: '', ms: 0 }, error: string | undefined; try { got = await ask(dir); } catch (e) { error = (e as Error).message; }
  const row = { id: c.id, truth: c.truth, at: c.at, was: c.was, run, ms: got.ms, error, bytes: Buffer.byteLength(got.text), ...read(got.text), text: got.text.replaceAll(dir, 'DIR') };
  rows.push(row); if (opt('out')) appendFileSync(opt('out')!, JSON.stringify(row) + '\n');
}
console.log(`부른 것: \`${cli ?? `${server}  ${call}`}\`, ${os.cpus()[0].model}, ${os.cpus().length}코어, Node ${process.version}, 새 프로세스 ${runs}번. 모델을 부르지 않음.\n\n| 게임 | 정답 | 엔진의 답 | 가장 느린 ms | 가리킨 곳 | 고칠 방법 | 글에 빠진 것 |\n|---|---|---|---:|---|---|---|`);
const n = { right: 0, wrong: 0, falsePass: 0, falseFail: 0, none: 0, changed: 0, planted: 0, hit: 0, hit3: 0, fixed: 0, told: 0, caught: 0 }; let slow = 0;
for (const c of cases) {
  const rs = rows.filter((r) => r.id === c.id), r = rs[0], ms = Math.max(...rs.map((x) => x.ms)); slow = Math.max(slow, rs.some((x) => x.error) ? Infinity : ms); n[c.truth]++;
  if (new Set(rs.map((x) => x.text.replace(/\d+(\.\d+)? ?m?s\b/g, ''))).size > 1) n.changed++;
  // The worst of the runs counts: one pass of a wrong game is a pass.
  const says = c.truth === 'wrong' ? (rs.some((x) => x.verdict === 'ok') ? 'ok' : r.verdict) : (rs.find((x) => x.verdict !== 'ok') ?? r).verdict;
  if (says === 'none') n.none++; else if (c.truth === 'wrong' && says === 'ok') n.falsePass++; else if (c.truth === 'right' && says === 'fail') n.falseFail++;
  let place = '', fix = '';
  if (c.truth === 'wrong') {
    if (says === 'fail') { n.caught++; if (!r.lacks.length) n.told++; }
    if (c.at) { n.planted++; const ok = [c.at].flat().some((a) => r.where.includes(a)); if (ok) n.hit++; if (ok && r.where.length <= 3) n.hit3++; place = `${ok ? '맞음' : '틀림'}(${r.where.length}곳)`; }
    if (typeof c.at === 'string' && c.was !== undefined) { const [file, line] = c.at.split(':'), now = readFileSync(join(resolve(ROOT, c.dir), file), 'utf8').split('\n')[Number(line) - 1] ?? '', good = r.fixes.some((f) => f.at === c.at && now.replace(f.from, () => f.to).trim() === c.was!.trim()); if (good) n.fixed++; fix = good ? '원래대로' : r.fixes.length ? '다른 것' : '없음'; }
  }
  console.log(`| ${c.id} | ${c.truth === 'right' ? '옳음' : '틀림'} | ${says}${c.truth === 'wrong' && says === 'ok' ? ' **거짓 통과**' : c.truth === 'right' && says === 'fail' ? ' 거짓 불합격' : ''} | ${rs.some((x) => x.error) ? '답 없음' : ms.toFixed(0)} | ${place} | ${fix} | ${says === 'fail' || says === 'none' ? r.lacks.join(', ') : ''} |`);
}
console.log(`\n**틀린 게임을 맞다고 한 수 ${n.falsePass}/${n.wrong}, 맞는 게임을 틀렸다고 한 수 ${n.falseFail}/${n.right}, 틀린 곳을 맞게 가리킨 비율 ${n.hit}/${n.planted}(세 곳 이하로 가리킨 것만 ${n.hit3}/${n.planted}), 답까지 가장 느린 것 ${Number.isFinite(slow) ? `${slow.toFixed(0)} ms` : '답 없음'}(목표 5000 ms).**`);
console.log(`고칠 방법이 원래 줄로 돌린 것 ${n.fixed}/${cases.filter((c) => c.truth === 'wrong' && c.was !== undefined).length}. 잡은 것 가운데 글만으로 고치는 데 필요한 것이 다 있는 것 ${n.told}/${n.caught}. 답이 없는 것 ${n.none}, 부를 때마다 답이 달라진 것 ${n.changed}.`);
process.exit(0);
