// The other clock: a Kiln that is up, called as an agent calls it (MCP over stdio), and whether the text of its answers is enough.
//   node lab/sentence-review/ask.ts --server "COMMAND" [--make JSON] [--edit JSON] [--sentences practice.json] [--only 1,2] [--runs 5] [--out FILE.jsonl]
// --make and --edit are the tool's arguments, with SENTENCE and GAME put in: by default {"cmd":"make","text":"SENTENCE"} and
// {"cmd":"make","text":"SENTENCE","file":"GAME"}. Every run is a new server, asked for its tools first, so that it is up. No model is called.
//
// "Text alone" is yes only when a program that sees nothing but the text got through: it found the game's name, its keys, how it is won
// and lost, what was not understood and every proof line; sent the edit with that name; and was told what changed and that it is proved again.
// It says that nothing is missing from the text, not that a model would read it well.
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const server = opt('server'); if (!server) { console.error('usage: ask.ts --server COMMAND (see the header)'); process.exit(2); }
const make = opt('make', '{"cmd":"make","text":"SENTENCE"}')!, edit = opt('edit', '{"cmd":"make","text":"SENTENCE","file":"GAME"}')!, runs = Number(opt('runs', '5')), only = opt('only')?.split(',');
const fill = (t: string, sentence: string, game = ''): object => JSON.parse(t, (_, v) => (typeof v === 'string' ? v.replaceAll('SENTENCE', () => sentence).replaceAll('GAME', () => game) : v));
const list = (JSON.parse(readFileSync(opt('sentences') ?? new URL('./practice.json', import.meta.url), 'utf8')) as any[]).filter((e) => !only || only.includes(e.id));

interface Answer { game: number; done: number; text: string; bytes: number; calls: number }
async function up(): Promise<{ ask(args: object): Promise<Answer>; end(): void; openMs: number }> {
  const t = performance.now(), p = spawn(server!, { shell: true, detached: true, stdio: ['pipe', 'pipe', 'inherit'] }), wait = new Map<number, (m: any) => void>(); let id = 0;
  createInterface({ input: p.stdout! }).on('line', (l) => { try { const m = JSON.parse(l); wait.get(m.id)?.(m); wait.delete(m.id); } catch { /* not a message */ } });
  const call = (method: string, params: object): Promise<any> => new Promise((ok, no) => { const n = ++id, stop = setTimeout(() => no(new Error(`${method}: no answer in 30 s`)), 30000); wait.set(n, (m) => { clearTimeout(stop); ok(m); }); p.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n'); });
  await call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'review', version: '1' } });
  p.stdin!.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const openMs = performance.now() - t;
  return {
    openMs, end: () => { try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* gone */ } },
    async ask(args) {
      const t0 = performance.now(); let text = '', game = 0, calls = 0, next: object | null = args;
      while (next && calls < 5) {
        const m = await call('tools/call', { name: 'kiln', arguments: next }); calls++;
        const got = m.error ? `error ${m.error.message}` : (m.result.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
        text += (text ? '\n' : '') + got; if (!game && /^(game|refused) /m.test(got)) game = performance.now() - t0;
        const more = /^proof pending (\{.*\})$/m.exec(got); next = more ? JSON.parse(more[1]) : null;
      }
      return { game, done: /^(proved|refused) /m.test(text) ? performance.now() - t0 : 0, text, bytes: Buffer.byteLength(text), calls };
    },
  };
}
/** What a reader of the text alone could not find. */
function missing(text: string, edited: boolean): string[] {
  const has = (re: RegExp): boolean => re.test(text), out: string[] = [], proofs = [...text.matchAll(/^proof (pass|fail|unknown) \S/gm)].length, n = /^proved (\d+) of (\d+)/m.exec(text);
  if (!has(/^game \S+/m)) out.push('게임 이름'); if (!has(/^key \S+ \S/m)) out.push('키'); if (!has(/^win \S/m)) out.push('이기는 법'); if (!has(/^lose \S/m)) out.push('지는 법'); if (!has(/^unread \S/m)) out.push('못 알아들은 말');
  if (!n) out.push('증명이 끝났는지'); else if (Number(n[2]) !== proofs || !proofs) out.push('증명 줄 전부');
  if (edited && !has(/^changed .+: .+ -> .+/m)) out.push('무엇이 바뀌었는지');
  return out;
}
const rows: any[] = []; if (opt('out')) writeFileSync(opt('out')!, '');
for (const e of list) for (let r = 0; r < runs; r++) {
  const s = await up(), row: any = { id: e.id, run: r, nonsense: !!e.nonsense, openMs: s.openMs };
  try {
    const a = await s.ask(fill(make, e.sentence)); Object.assign(row, { game: a.game, done: a.done, bytes: a.bytes, calls: a.calls, refused: /^refused /m.test(a.text), failed: [...a.text.matchAll(/^proof (fail|unknown) .*/gm)].map((m) => m[0]), missing: missing(a.text, false), text: a.text });
    const name = /^game (\S+)/m.exec(a.text)?.[1];
    if (e.edit && !row.refused) { if (!name) row.edit = { game: 0, done: 0, missing: ['게임 이름(고칠 수 없음)'] }; else { const b = await s.ask(fill(edit, e.edit.sentence, name)); row.edit = { game: b.game, done: b.done, bytes: b.bytes, missing: missing(b.text, true), failed: [...b.text.matchAll(/^proof (fail|unknown) .*/gm)].map((m) => m[0]), text: b.text }; } }
  } catch (x) { row.error = (x as Error).message; row.missing ??= ['답 없음']; } finally { s.end(); }
  rows.push(row); if (opt('out')) appendFileSync(opt('out')!, JSON.stringify(row) + '\n');
}
console.log(`서버: \`${server}\`, 문장마다 새 서버 ${runs}번의 가장 느린 값. 모델을 부르지 않음.\n\n| 문장 | 게임 ms | 증명 끝 ms | 고친 게임 ms | 고친 증명 ms | 답의 글 바이트(첫/고친) | 글만으로 끝까지 | 빠진 것 |\n|---|---:|---:|---:|---:|---:|---|---|`);
let yes = 0, asked = 0;
for (const e of list) {
  const rs = rows.filter((r) => r.id === e.id), worst = (f: (r: any) => number | undefined): string => { const xs = rs.map((r) => f(r) ?? 0); return xs.some((x) => !x) ? '없음' : Math.max(...xs).toFixed(0); };
  if (e.nonsense) { console.log(`| ${e.id} (말 안 됨) | ${worst((r) => r.game)} | | | | | ${rs.every((r) => r.refused) ? '거절함' : '**거절 안 함**'} | |`); continue; }
  const lost = [...new Set(rs.flatMap((r) => [...(r.missing ?? []), ...(r.edit?.missing ?? []).map((x: string) => `고친 뒤 ${x}`), ...(r.error ? [r.error] : [])]))], ok = !lost.length && rs.every((r) => !e.edit || r.edit?.done);
  asked++; if (ok) yes++;
  console.log(`| ${e.id} | ${worst((r) => r.game)} | ${worst((r) => r.done)} | ${worst((r) => r.edit?.game)} | ${worst((r) => r.edit?.done)} | ${rs[0].bytes ?? 0}/${rs[0].edit?.bytes ?? 0} | ${ok ? '예' : '아니오'} | ${lost.join(', ')} |`);
}
console.log(`\n글만으로 끝까지: ${yes}/${asked}. 서버 처음 켜기 최대 ${Math.max(...rows.map((r) => r.openMs)).toFixed(0)} ms.`);
process.exit(0);
