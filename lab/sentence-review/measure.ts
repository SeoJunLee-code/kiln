// The window's clock: a sentence pasted whole into a window that is up, Enter, and what is seen from then on.
//   node lab/sentence-review/measure.ts --open "COMMAND THAT PRINTS A URL" [--sentences practice.json] [--only 1,2] [--runs 5] [--out FILE.jsonl]
//                                       [--shots DIR] [--no-edit]
//   node lab/sentence-review/measure.ts report FILE.jsonl
// Every run is a new window: a new server, a new browser. For each sentence first (not timed) one run with no key and one with each
// key the window names, to see which key answers soonest; then `runs` timed ones with it. Needs KILN_CHROME, or a Chrome installed.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { launch } from '../../src/chrome.ts';
import type { Browser, Page } from '../../src/chrome.ts';

const opt = (k: string, d?: string): string | undefined => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const FIRST = 100, PROVED = 5000, WAIT = 15000, W = 320, H = 180;
export interface Entry { id: string; sentence: string; edit?: { sentence: string }; nonsense?: boolean }
interface Seen { first: number; key: number | null; done: number; refused: number; game: string; games: { id: string; ms: number }[]; lines: { result: string; what: string }[]; unread: string[]; keys: { key: string; seen: boolean }[]; errors: number; gap: number }
interface Film { ticks: [number, number][]; data: Buffer }

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** The memory (MB) a process and all below it hold now. */
function memory(pid: number): number {
  const kids = new Map<number, number[]>(), rss = new Map<number, number>();
  for (const d of readdirSync('/proc')) if (/^\d+$/.test(d)) try {
    const s = readFileSync(`/proc/${d}/stat`, 'utf8'), f = s.slice(s.lastIndexOf(')') + 2).split(' ');
    rss.set(+d, (Number(f[21]) * 4096) / 2 ** 20); kids.set(+f[1], [...(kids.get(+f[1]) ?? []), +d]);
  } catch { /* gone */ }
  const add = (p: number): number => (rss.get(p) ?? 0) + (kids.get(p) ?? []).reduce((n, k) => n + add(k), 0);
  return Math.round(add(pid));
}
interface Window { page: Page; browser: Browser; server: ChildProcess; openMs: number }
async function open(command: string): Promise<Window> {
  const t = performance.now(), server = spawn(command, { shell: true, detached: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const url = await new Promise<string>((ok, no) => {
    let out = '';
    server.stdout!.on('data', (d) => { out += d; const m = /https?:\/\/\S+/.exec(out); if (m) ok(m[0]); });
    server.on('exit', (c) => no(new Error(`the window's command ended (${c}) without a URL: ${out.slice(-300)}`)));
    setTimeout(() => no(new Error('no URL in 60 s')), 60000).unref();
  });
  const browser = await launch({ args: ['--no-sandbox', '--disable-component-update', '--disable-background-networking'] });
  const page = await browser.open(url, { width: 1280, height: 720 }, { init: readFileSync(new URL('./probe.js', import.meta.url), 'utf8') });
  for (let k = 0; !(await page.eval<boolean>(`!!document.querySelector('[data-sentence]')`)); k++) { if (k > 200) throw new Error('no [data-sentence] in the window'); await sleep(50); }
  const openMs = performance.now() - t;
  await sleep(1000); // the window is up and at rest
  return { page, browser, server, openMs };
}
async function shut(w: Window): Promise<void> { await w.browser.close(); try { process.kill(-w.server.pid!, 'SIGKILL'); } catch { /* gone */ } }

/** The sentence pasted and Enter sent together; `press` is held from the first picture on. */
async function say(w: Window, sentence: string, press: string | null): Promise<void> {
  await w.page.eval(`(() => { const e = document.querySelector('[data-sentence]'); e.focus(); e.select?.(); window.__review.press = ${JSON.stringify(press)}; })()`);
  await Promise.all([
    w.page.send('Input.insertText', { text: sentence }),
    w.page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }),
    w.page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }),
  ]);
}
/** What the window has come to: until the proof ends, a refusal has stood for a second, or WAIT has gone. `film`: only until the frames are kept. */
async function watch(w: Window, film = false): Promise<Seen> {
  const began = performance.now(); let s: any;
  for (;;) {
    s = await w.page.eval('window.__reviewState()');
    const gone = performance.now() - began;
    if (s.done > 0 || (s.refused > 0 && gone > s.refused + 1000) || gone > WAIT || (film && s.frames >= 45)) break;
    await sleep(film ? 50 : 100);
  }
  return { first: s.moving ? Math.max(0, s.first) : 0, key: null, done: Math.max(0, s.done), refused: Math.max(0, s.refused), game: s.game, games: s.games, lines: s.lines, unread: s.unread, keys: s.keys, errors: s.errors, gap: s.enter - s.asked };
}
async function filmOf(w: Window): Promise<Film> { const f = await w.page.eval<{ ticks: [number, number][]; data: string }>('window.__reviewFrames()'); return { ticks: f.ticks, data: Buffer.from(f.data, 'base64') }; }
/** The pictures of the same tick in two films, and how many of their dots differ. */
function apart(a: Film, b: Film): { tick: number; ms: number; dots: number }[] {
  const at = new Map(b.ticks.map(([t], i) => [t, i])), out: { tick: number; ms: number; dots: number }[] = [];
  a.ticks.forEach(([tick, ms], i) => {
    const j = at.get(tick); if (j === undefined) return;
    let dots = 0;
    for (let k = 0; k < W * H; k++) if (Math.abs(a.data[i * W * H + k] - b.data[j * W * H + k]) > 16) dots++;
    out.push({ tick, ms, dots });
  });
  return out;
}
/** When a key showed: the first picture that differs from the film with no key by more than two such films differ. 0: it never did. */
const answered = (film: Film, still: Film, noise: number): number => apart(film, still).find((x) => x.dots > Math.max(2, 2 * noise))?.ms ?? 0;

if (process.argv[2] === 'report') report(readFileSync(process.argv[3], 'utf8').trim().split('\n').map((l) => JSON.parse(l)));
else if (opt('open')) {
  const command = opt('open')!, file = opt('sentences') ?? new URL('./practice.json', import.meta.url).pathname, runs = Number(opt('runs', '5')), only = opt('only')?.split(',');
  const list = (JSON.parse(readFileSync(file, 'utf8')) as Entry[]).filter((e) => !only || only.includes(e.id)), rows: any[] = [], shots = opt('shots');
  const put = (r: any): void => { rows.push(r); if (opt('out')) appendFileSync(opt('out')!, JSON.stringify(r) + '\n'); };
  if (opt('out')) writeFileSync(opt('out')!, '');
  if (shots && !existsSync(shots)) mkdirSync(shots, { recursive: true });
  put({ kind: 'machine', at: new Date().toISOString(), cpu: os.cpus()[0].model, cores: os.cpus().length, os: `${os.type()} ${os.release()}`, node: process.version, load: os.loadavg()[0], command, sentences: file.split('/').pop(), runs });
  for (const e of list) {
    // Not timed: which key answers, and whether the same game draws the same twice.
    const film = async (press: string | null): Promise<{ film: Film; seen: Seen }> => { const w = await open(command); try { await say(w, e.sentence, press); const seen = await watch(w, true); return { film: await filmOf(w), seen }; } finally { await shut(w); } };
    const a = await film(null);
    let key: string | null = null, noise = 0, answers: Record<string, number> = {}, still = a.film;
    if (a.seen.first && !e.nonsense) {
      const b = await film(null);
      noise = Math.max(0, ...apart(b.film, a.film).map((x) => x.dots));
      for (const k of a.seen.keys) { const f = await film(k.key); answers[k.key] = answered(f.film, still, noise); }
      key = Object.entries(answers).filter(([, ms]) => ms).sort((x, y) => x[1] - y[1])[0]?.[0] ?? null;
    }
    put({ kind: 'keys', id: e.id, answers, hidden: a.seen.keys.filter((k) => !k.seen).map((k) => k.key), noise });
    for (let r = 0; r < runs; r++) {
      const w = await open(command);
      try {
        await say(w, e.sentence, key);
        const seen = await watch(w); if (key && seen.first) seen.key = answered(await filmOf(w), still, noise);
        const row: any = { kind: 'run', id: e.id, nonsense: !!e.nonsense, run: r, openMs: w.openMs, ...seen, pressed: key, memoryMB: memory(process.pid) - Math.round(process.memoryUsage().rss / 2 ** 20) };
        if (shots && r === 0) writeFileSync(join(shots, `${e.id}.png`), await w.page.screenshot());
        if (e.edit && !e.nonsense && seen.first && !process.argv.includes('--no-edit')) {
          await say(w, e.edit.sentence, null);
          const s = await watch(w); row.edit = { first: s.first, done: s.done, lines: s.lines, refused: s.refused, unread: s.unread };
          if (shots && r === 0) writeFileSync(join(shots, `${e.id}-edit.png`), await w.page.screenshot());
        }
        put(row);
        console.error(`${e.id} run ${r}: first ${seen.first.toFixed(0)} key ${seen.key?.toFixed(0) ?? '-'} proof ${seen.done.toFixed(0)}${row.edit ? ` edit ${row.edit.first.toFixed(0)} / ${row.edit.done.toFixed(0)}` : ''}${seen.refused ? ' refused' : ''}`);
      } finally { await shut(w); }
    }
  }
  report(rows);
} else { console.error('usage: measure.ts --open COMMAND | report FILE (see the header)'); process.exit(2); }
process.exit(0);

function report(rows: any[]): void {
  const m = rows.find((r) => r.kind === 'machine'), ids = [...new Set(rows.filter((r) => r.kind === 'run').map((r) => r.id))] as string[];
  console.log(`기계: ${m.cpu}, ${m.cores}코어, ${m.os}, Node ${m.node}, GPU 없음(헤드리스), 시작 부하 ${m.load.toFixed(2)}\n창: \`${m.command}\`, 문장: ${m.sentences}, 문장마다 새 창 ${m.runs}번의 가장 느린 값\n`);
  console.log('| 문장 | 첫 그림 ms | 키 반응 ms | 증명 끝 ms | 증명 줄(통과/전체) | 못 알아들은 말 | 고친 게임 ms | 고친 증명 ms | 판정 |\n|---|---:|---:|---:|---:|---:|---:|---:|---|');
  let failed = 0, slow = { first: 0, done: 0 };
  for (const id of ids) {
    const rs = rows.filter((r) => r.kind === 'run' && r.id === id), k = rows.find((r) => r.kind === 'keys' && r.id === id), why = new Set<string>();
    /** The slowest; none where one run never got there. */
    const worst = (f: (r: any) => number | null | undefined): number => { const xs = rs.map(f); return xs.some((x) => !x) ? 0 : Math.max(...(xs as number[])); };
    const show = (x: number): string => (x ? x.toFixed(0) : '없음');
    if (rs[0].nonsense) {
      if (rs.some((r) => !r.refused || r.first)) why.add('말이 안 되는 문장에 게임을 냄');
      if (why.size) failed++;
      console.log(`| ${id} (말 안 됨) | ${show(worst((r) => r.first))} | | | | | | | ${why.size ? `실패: ${[...why].join(', ')}` : `거절 ${show(worst((r) => r.refused))} ms`} |`);
      continue;
    }
    const first = worst((r) => r.first), key = worst((r) => r.key), done = worst((r) => r.done), edit = rs.some((r) => r.edit), bad = rs.flatMap((r) => r.lines.filter((l: any) => l.result !== 'pass'));
    if (!first) why.add('게임이 안 뜸'); else if (Math.max(first, key) > FIRST) why.add('0.1초 넘음');
    if (first && !key) why.add('누른 키가 아무것도 안 바꿈');
    if (!done) why.add('증명이 안 끝남'); else if (done > PROVED) why.add('5초 넘음');
    if (done && !rs[0].lines.length) why.add('증명 줄이 없음');
    if (bad.length) why.add(`통과 아닌 줄 ${bad.length}(${bad[0].result}: ${String(bad[0].what).slice(0, 40)})`);
    if (rs.some((r) => r.errors)) why.add('페이지 오류');
    if (k.noise > 2) why.add(`같은 틱의 그림이 다름(${k.noise}점)`);
    if (k.hidden.length) why.add(`안내한 키가 안 보임(${k.hidden.join(' ')})`);
    if (edit && !worst((r) => r.edit?.first)) why.add('고친 게임이 안 뜸'); else if (edit && !worst((r) => r.edit?.done)) why.add('고친 증명이 안 끝남');
    const swapped = rs.some((r) => r.game && r.games.at(-1).id !== r.game) ? ` (바꿔 끼움 ${worst((r) => r.games.at(-1).ms).toFixed(0)} ms)` : '';
    slow = { first: Math.max(slow.first, first || Infinity, key || Infinity), done: Math.max(slow.done, done || Infinity) };
    if (why.size) failed++;
    const dead = Object.entries(k.answers).filter(([, ms]) => !ms).map(([x]) => JSON.stringify(x));
    console.log(`| ${id} | ${show(first)}${swapped} | ${show(key)} | ${show(done)} | ${rs[0].lines.filter((l: any) => l.result === 'pass').length}/${rs[0].lines.length} | ${rs[0].unread.length} | ${edit ? show(worst((r) => r.edit?.first)) : ''} | ${edit ? show(worst((r) => r.edit?.done)) : ''} | ${why.size ? `실패: ${[...why].join(', ')}` : '시계 통과'}${dead.length ? ` · 시작 뒤 45프레임 안에 효과가 안 보인 키 ${dead.join(' ')}(사람이 확인)` : ''} |`);
  }
  const runs = rows.filter((r) => r.kind === 'run'), f = (x: number): string => (Number.isFinite(x) ? `${x.toFixed(0)} ms` : '닿지 못한 문장 있음');
  console.log(`\n**가장 느린 문장: 첫 그림+키 ${f(slow.first)}, 증명 ${f(slow.done)}. 실패 ${failed}/${ids.length}.** 창 처음 켜기 최대 ${Math.max(...runs.map((r) => r.openMs)).toFixed(0)} ms, 메모리 최대 ${Math.max(...runs.map((r) => r.memoryMB))} MB(브라우저+서버의 RSS 합, 공유분 중복), 붙여 넣기와 Enter 사이 최대 ${Math.max(...runs.map((r) => r.gap)).toFixed(1)} ms.`);
  console.log('이 표는 시계와 기계가 볼 수 있는 실패만 말한다. 꼭 있어야 할 것, 짝 문장의 행동, 거짓 통과는 검토자가 따로 적는다.');
}
