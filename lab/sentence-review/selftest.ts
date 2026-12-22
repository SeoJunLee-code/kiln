// The tools against answers and windows that are known: node lab/sentence-review/selftest.ts   (KILN_CHROME; under a minute)
//   selftest.ts mcp               a pretend server that answers with GAME/ANSWER.txt
//   selftest.ts window FILE PORT MS   a pretend window that turns #ff00ff MS after FILE's folder changes
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, watch, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

const me = new URL(import.meta.url).pathname, here = (f: string): string => new URL(f, import.meta.url).pathname, [mode, file, port, ms] = process.argv.slice(2);
if (mode === 'mcp') createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l); if (m.id === undefined) return;
  console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: m.method === 'tools/call' ? { content: [{ type: 'text', text: readFileSync(join(m.params.arguments.file, 'ANSWER.txt'), 'utf8') }] } : {} }));
});
else if (mode === 'window') {
  createServer((q, r) => {
    if (q.url === '/c') { r.writeHead(200, { 'content-type': 'text/event-stream' }); r.write(':\n\n'); let told = false; watch(dirname(file), () => { if (!told) { told = true; setTimeout(() => r.write('data: x\n\n'), Number(ms)); } }); return; }
    r.setHeader('content-type', 'text/html'); r.end(`<canvas width=640 height=360></canvas><script>let c='#135';const g=document.querySelector('canvas').getContext('2d');new EventSource('/c').onmessage=()=>{c='#ff00ff'};(function f(){g.fillStyle=c;g.fillRect(0,0,640,360);requestAnimationFrame(f)})()</script>`);
  }).listen(Number(port), '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));
} else {
  const run = (f: string, args: string[]): Promise<string> => new Promise((ok) => { const p = spawn(process.execPath, [here(f), ...args]); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', () => ok(out)); });
  let bad = 0; const say = (ok: boolean, what: string, out: string): void => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `\n${out}`}`); };
  const tmp = mkdtempSync(join(tmpdir(), 'kiln-review-self-'));
  // The clock of the window, one at a time: what was put in, and at most three frames more.
  for (const put of [0, 150]) { const out = await run('shown.ts', ['--runs', '1', '--only', 'value', '--open', `${process.execPath} ${me} window FILE PORT ${put}`]), got = Number(/value: (\d+) ms/.exec(out)?.[1]); say(got >= put && got <= put + 60, `a window that takes ${put} ms: ${got} ms`, out); }
  // What an answer is worth. One planted line in each wrong game: cat.ts:2.
  const full = (where: string, fix: string): string => `check 1 shown   6 of 6\ncheck 3 FAIL    cat.input:9  expect x\n${where}\n  saw    miss 2 at 254\n  replay node src/cli.ts test DIR\n  fix    ${fix}\nfail`;
  const games: [string, 'right' | 'wrong', string][] = [
    ['good', 'right', 'check 1 shown   6 of 6\nok'], ['accused', 'right', 'check 1 FAIL    x\nfail'],
    ['passed', 'wrong', 'check 1 shown   6 of 6\nok'], ['mute', 'wrong', 'hello'],
    ['found', 'wrong', full("  where  cat.ts:2  if (2)", "cat.ts:2 '2' -> '3': checks 1 3 pass")],
    ['elsewhere', 'wrong', full('  where  cat.ts:1  let x', "cat.ts:1 'x' -> 'y': checks 1 3 pass")],
    ['everywhere', 'wrong', full('  where  cat.ts:1  a\n  where  cat.ts:2  b\n  where  cat.ts:3  c\n  where  cat.ts:4  d', 'none found')],
    ['silent', 'wrong', 'check 3 FAIL    cat.input:9  expect x\n  where  cat.ts:2  if (2)\nfail'],
  ];
  const cases = games.map(([id, truth, text]) => { const dir = join(tmp, id); mkdirSync(dir); writeFileSync(join(dir, 'cat.ts'), 'let x;\nif (2)\n'); writeFileSync(join(dir, 'ANSWER.txt'), text); return { id, dir, truth, ...(truth === 'wrong' ? { at: 'cat.ts:2', was: 'if (3)' } : {}) }; });
  writeFileSync(join(tmp, 'cases.json'), JSON.stringify(cases));
  const out = await run('answer.ts', ['--cases', join(tmp, 'cases.json'), '--runs', '1', '--server', `${process.execPath} ${me} mcp`]);
  say(/맞다고 한 수 1\/6, 맞는 게임을 틀렸다고 한 수 1\/2, 틀린 곳을 맞게 가리킨 비율 3\/6\(세 곳 이하로 가리킨 것만 2\/6\)/.test(out), 'one wrong game passed, one right one accused, the place found in three, two of them within three lines', out);
  say(/원래 줄로 돌린 것 1\/6\. .* 다 있는 것 3\/4\. 답이 없는 것 1/.test(out) && /\| silent .*본 것, 다시 보는 명령, 고칠 방법 \|/.test(out), 'the fix that puts the line back, what the text leaves out, an answer that is none', out);
  // The arms hidden and counted.
  const list = ['a', 'b'].flatMap((arm) => [0, 1, 2].map((i) => { const dir = join(tmp, `${arm}${i}`); mkdirSync(dir); writeFileSync(join(dir, 'g.kiln'), `entity e${arm}${i}\n  pos 0 0\n# check 1\nexpect x\n`); writeFileSync(join(dir, 'CHECKS.md'), arm); writeFileSync(join(dir, 'log.txt'), arm); return { request: 'r', arm, dir, verdict: i === 2 ? 'fail' : 'ok', rounds: i }; }));
  writeFileSync(join(tmp, 'list.json'), JSON.stringify(list));
  await run('blind.ts', ['hide', join(tmp, 'list.json'), join(tmp, 'out'), join(tmp, 'key.json')]);
  const key = JSON.parse(readFileSync(join(tmp, 'key.json'), 'utf8')) as any[];
  say(key.length === 6 && key.every((k) => !existsSync(join(tmp, 'out', k.game, 'CHECKS.md')) && !existsSync(join(tmp, 'out', k.game, 'log.txt')) && !/expect|check/.test(readFileSync(join(tmp, 'out', k.game, 'g.kiln'), 'utf8')) && /pos 0 0/.test(readFileSync(join(tmp, 'out', k.game, 'g.kiln'), 'utf8'))), 'hidden games keep their rules and lose promise, checks and logs', JSON.stringify(key));
  // Arm a: right ok, wrong ok (misread together), wrong stopped. Arm b: right ok, right ok, right accused.
  writeFileSync(join(tmp, 'labels.json'), JSON.stringify(key.map((k) => { const i = k.rounds; return { game: k.game, label: k.arm === 'a' && i ? 'wrong' : 'right', why: '', ...(k.arm === 'a' && i === 1 ? { together: true } : {}) }; })));
  const count = await run('blind.ts', ['count', join(tmp, 'key.json'), join(tmp, 'labels.json')]);
  say(/\| a \| 3 \| 1 \| 2 \| 0 \| \*\*1\*\* \| 1 \| 0 \| 1 \| 1 \|/.test(count) && /\| b \| 3 \| 3 \| 0 \| 0 \| \*\*0\*\* \| 0 \| 1 \| 0 \| 2 \|/.test(count), 'counted by arm', count);
  console.log(bad ? `${bad} wrong` : 'the tools say what was put in'); process.exit(bad ? 1 : 0);
}
