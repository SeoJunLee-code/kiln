// A page that measures 10,000 rigid bodies collapsing on the phone (or computer) that opens it: the page at /phone/ of the Kiln
// site (.github/workflows/pages.yml). Nothing links to it.
//   node scripts/phone.ts OUT [--bodies 10000] [--ticks 300]      writes the folder
//
// The engine and the wasm are the ones `kiln build` ships, untouched; only index.html and sw.js are this file's. The scenes are
// bench/bodies.ts's: 2D on box2d, then 3D on box3d, each in a load of the page of its own, so that each is a first run. Nothing is
// drawn while it runs and nothing is sent anywhere: the result is text on the page. The state each ends in is compared with the one
// this script reaches headless while it writes the page.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scene, scene2 } from '../bench/bodies.ts';
import { loadBackend } from '../src/physics.ts';
import { parseScene } from '../src/scene.ts';
import { hash, step } from '../src/sim.ts';

const args = process.argv.slice(2), opt = (k: string, or: number): number => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : or; };
if (!args[0] || args[0].startsWith('--')) { console.error('node scripts/phone.ts OUT [--bodies N] [--ticks N]'); process.exit(2); }
const out = resolve(args[0]), N = opt('--bodies', 10_000), TICKS = opt('--ticks', 300), root = fileURLToPath(new URL('../', import.meta.url));

const SCENES = [
  { id: 'pile2d', text: scene2(N), backend: 'box2d', title: '2D', want: '' },
  { id: 'pile3d', text: scene(N, 'box3d'), backend: 'box3d', title: '3D', want: '' },
];

/** What the page does, in the browser. (Its text is written into the page: it uses nothing from this file but its arguments.) */
async function measure(info: { id: string; backend: string; title: string; want: string }[], bodies: string, TICKS: number): Promise<void> {
  const el = (id: string): any => document.getElementById(id), LIMIT = 1000 / 60;
  // A host that sends no headers (GitHub Pages): a service worker answers for it with the two that isolate the page, which the
  // threads need. The first visit loads once more; where that does not work the page measures on one thread and says so.
  const isolate = async (): Promise<void> => {
    if (self.crossOriginIsolated || !navigator.serviceWorker || !self.isSecureContext) return;
    try { if (sessionStorage.getItem('sw') === '1') return; sessionStorage.setItem('sw', '1'); } catch { return; }
    if (!await navigator.serviceWorker.register('./sw.js').catch(() => null)) return;
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 5000))]);
    location.reload();
    await new Promise(() => {});
  };
  // What is done goes from load to load of the page here; without it both scenes run in one load.
  interface Kept { running: string; done: Record<string, string> }
  let kept: Kept = { running: '', done: {} }, keeps = true;
  const save = (): void => { try { sessionStorage.setItem('phone', JSON.stringify(kept)); } catch { keeps = false; } };
  const run = async (s: typeof info[number], first: boolean): Promise<string> => {
    let hidden = document.hidden;
    const seen = (): void => { hidden ||= document.hidden; };
    document.addEventListener('visibilitychange', seen);
    try {
      const from = (f: string): Promise<any> => import(new URL(`./engine/src/${f}`, location.href).href);
      const [{ parseScene }, { hash, step }, { loadBackend }] = await Promise.all([from('scene.js'), from('sim.js'), from('physics.js')]);
      const text = await (await fetch(`./game/${s.id}.kiln`)).text();
      let t = performance.now();
      await loadBackend(s.backend, `${s.id}.kiln`, text);
      const load = performance.now() - t;
      t = performance.now();
      const w = parseScene(text).world, parse = performance.now() - t, ms: number[] = [], began = performance.now();
      for (let i = 1; i <= TICKS; i++) {
        t = performance.now();
        step(w);
        ms.push(performance.now() - t);
        if (i % 5 === 0) { const left = ((performance.now() - began) / i) * (TICKS - i) / 1000; progress(info.indexOf(s), i / TICKS, `${s.title} 재는 중: ${i} / ${TICKS}틱, 이 장면은 약 ${Math.ceil(left)}초 남음`); }
        await new Promise((r) => setTimeout(r));
      }
      const rest = ms.slice(1), sorted = rest.slice().sort((a, b) => a - b), p = (q: number): string => sorted[Math.ceil(q * sorted.length) - 1]!.toFixed(1), worst = sorted[sorted.length - 1]!, h = hash(w);
      const { THREADS: threads } = await import(new URL(`./engine/backends/${s.backend}/index.js`, location.href).href);
      return [`■ ${s.title}, 강체 ${bodies}개 (${s.backend}, ${threads}스레드${threads > 1 ? '까지' : ''}): ${worst <= LIMIT ? '목표에 닿음' : '목표에 못 닿음'}`,
        `가장 느린 틱: ${worst.toFixed(1)} ms, ${rest.indexOf(worst) + 2}틱째 (목표 16.7 ms 이하, 2~${TICKS}틱)`,
        `몸체 만들기(1틱째): ${ms[0]!.toFixed(1)} ms`,
        `16.7 ms를 넘은 틱: ${rest.filter((x) => x > LIMIT).length} / ${rest.length}, 95%: ${p(0.95)} ms, 가운데값: ${p(0.5)} ms`,
        `장면 읽기: ${parse.toFixed(0)} ms, 물리 엔진 읽기: ${load.toFixed(0)} ms`,
        `끝 상태: ${h} ${h === s.want ? '(컴퓨터와 같음)' : `(다름! 컴퓨터는 ${s.want})`}`,
        ...(hidden ? ['주의: 재는 동안 다른 화면으로 간 적이 있어 느리게 나왔을 수 있습니다.'] : []), ...(first ? [] : ['주의: 이 브라우저가 기록을 막아 앞 장면에 이어서 쟀습니다(첫 실행이 아님).'])].join('\n');
    } catch (e) {
      const why = String((e as Error)?.stack || e);
      return `■ ${s.title}: 재지 못했습니다. ${/memory|allocat/i.test(why) ? '메모리가 모자랍니다. 다른 앱과 탭을 닫고 다시 재 보세요.' : ''}\n${why.slice(0, 400)}`;
    } finally { document.removeEventListener('visibilitychange', seen); }
  };
  const progress = (n: number, part: number, say: string): void => { el('bar').value = (n + part) / info.length; el('say').textContent = say; };

  progress(0, 0, '준비하는 중');
  await isolate();
  try { kept = JSON.parse(sessionStorage.getItem('phone') || 'null') || kept; } catch { /* nothing kept */ }
  // The page began a scene and is here again without its result: the browser ended it.
  if (kept.running) { kept.done[kept.running] ??= `■ ${info.find((s) => s.id === kept.running)?.title}: 재는 도중에 페이지가 꺼졌습니다. 메모리가 모자랐거나, 새로 고쳤을 수 있습니다. 다른 앱과 탭을 닫고 다시 재 보세요.`; kept.running = ''; save(); }
  // (The screen stays on while it measures, where the browser lets a page ask for that.)
  await (navigator as any).wakeLock?.request('screen').catch(() => null);
  let first = true;
  for (const s of info) {
    if (kept.done[s.id]) continue;
    progress(info.indexOf(s), 0, `${s.title} 준비하는 중`);
    kept.running = s.id; save();
    await new Promise((r) => setTimeout(r, 300));
    kept.done[s.id] = await run(s, first);
    kept.running = ''; save(); first = false;
    if (keeps && info.some((o) => !kept.done[o.id])) { location.reload(); await new Promise(() => {}); }
  }
  // The finest step this browser's clock shows (Safari: 1 ms).
  let fine = Infinity;
  for (let i = 0, a = performance.now(); i < 2e5; i++) { const b = performance.now(); if (b > a) { fine = Math.min(fine, b - a); a = b; } }
  const text = [`강체 ${bodies}개 무너뜨리기`, ...info.map((s) => kept.done[s.id]), `■ 기기: ${navigator.userAgent}`, `코어 ${navigator.hardwareConcurrency || '?'}, 스레드 ${self.crossOriginIsolated ? '쓸 수 있음' : '쓸 수 없음'}, 시계 눈금 ${isFinite(fine) ? fine.toFixed(3) : '?'} ms, ${new Date().toISOString()}`].join('\n\n');
  progress(info.length, 0, '다 쟀습니다. 아래 결과를 복사해 보내 주세요.');
  el('out').textContent = text; el('out').hidden = el('copy').hidden = el('again').hidden = false;
  el('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(text); el('copy').textContent = '복사했습니다'; } catch {
      const r = document.createRange(), g = getSelection()!;
      r.selectNodeContents(el('out')); g.removeAllRanges(); g.addRange(r); el('copy').textContent = '글을 골라 두었습니다. 길게 눌러 복사하세요';
    }
  };
  el('again').onclick = () => { try { sessionStorage.removeItem('phone'); } catch { /* nothing kept */ } location.reload(); };
  document.title = '다 쟀습니다';
}

const page = (bodies: string): string => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>강체 ${bodies}개 재기</title>
<style>
:root{--bg:#fbfaf8;--fg:#1d1c1a;--muted:#5f5b55;--line:#e3dfd8;--card:#fff;--accent:#b4461d;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#161514;--fg:#ecebe8;--muted:#a8a39b;--line:#34312d;--card:#1f1e1c;--accent:#f08a5d}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0 auto;max-width:42rem;padding:1.25rem 16px 3rem;background:var(--bg);color:var(--fg);font:17px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Apple SD Gothic Neo","Noto Sans KR",sans-serif;word-break:keep-all;overflow-wrap:anywhere}
h1{font-size:1.5rem;line-height:1.25;margin:.5rem 0}p{margin:.6rem 0}.muted{color:var(--muted);font-size:.93rem}
progress{display:block;width:100%;height:14px;accent-color:var(--accent);margin:1.2rem 0 .4rem}#say{font-weight:600;min-height:3.2em}
pre{white-space:pre-wrap;margin:1rem 0;padding:14px;background:var(--card);border:1px solid var(--line);border-radius:10px;font:14px/1.6 inherit;font-family:inherit}
button{width:100%;min-height:48px;margin:.4rem 0;border:1px solid var(--accent);border-radius:10px;font:inherit;font-weight:600;background:var(--accent);color:var(--bg)}button#again{background:none;color:var(--accent)}[hidden]{display:none}
</style></head><body>
<h1>강체 ${bodies}개 무너뜨리기</h1>
<p>이 기기가 게임 속 물체 ${bodies}개를 얼마나 빨리 계산하는지 잽니다. 열어 두면 2D, 3D 차례로 스스로 재고 결과를 글로 보여 줍니다. 컴퓨터에서는 20초쯤 걸렸고, 휴대폰은 더 걸릴 수 있습니다. 끝날 때까지 이 화면을 그대로 두세요.</p>
<progress id="bar" max="1" value="0"></progress><p id="say" role="status">준비하는 중</p>
<pre id="out" hidden></pre><button id="copy" hidden>결과 복사</button><button id="again" hidden>다시 재기</button>
<p class="muted">아무것도 서버로 보내지 않습니다. 결과는 이 화면에만 있고, 복사해 붙여 넣을 때만 나갑니다. 결과 글에는 브라우저가 알려 주는 기기 종류가 들어 있습니다. 재는 동안 물체는 그리지 않고, 화면이 잠깐씩 멈춘 듯 보일 수 있습니다.</p>
<noscript><p>자바스크립트를 켜야 잴 수 있습니다.</p></noscript>
<script type="module">
(${measure.toString()})(${JSON.stringify(SCENES.map(({ id, backend, title, want }) => ({ id, backend, title, want })))},${JSON.stringify(bodies)},${TICKS});
</script></body></html>
`;

for (const s of SCENES) {
  await loadBackend(s.backend, s.id, s.text);
  const w = parseScene(s.text).world;
  for (let i = 0; i < TICKS; i++) step(w);
  s.want = hash(w);
}
/** Answers every request of the page from the network with the headers that make it cross-origin isolated. Keeps nothing. */
const SW = `addEventListener('install',()=>skipWaiting());addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{const q=e.request;if(new URL(q.url).origin!==location.origin)return;
e.respondWith(fetch(q).then(r=>{if(!r.status||r.type==='opaque')return r;const h=new Headers(r.headers);h.set('Cross-Origin-Opener-Policy','same-origin');h.set('Cross-Origin-Embedder-Policy','require-corp');h.set('Cross-Origin-Resource-Policy','same-origin');return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h})}))});
`;
const games = mkdtempSync(join(tmpdir(), 'kiln-phone-'));
mkdirSync(out, { recursive: true });
for (const s of SCENES) writeFileSync(join(games, `${s.id}.kiln`), s.text);
execFileSync(process.execPath, [join(root, 'src/cli.ts'), 'build', join(games, 'pile3d.kiln'), '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] });
rmSync(games, { recursive: true });
writeFileSync(join(out, 'index.html'), page(N.toLocaleString('en-US')));
writeFileSync(join(out, 'sw.js'), SW);
console.log(`wrote ${out}: ${SCENES.map((s) => `${s.id} ends in ${s.want}`).join(', ')}`);
