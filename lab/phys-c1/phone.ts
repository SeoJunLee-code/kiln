// A page that measures 10,000 rigid bodies collapsing, on the phone (or computer) that opens it.
//   node lab/phys-c1/phone.ts OUT      writes the folder
//   node lab/phys-c1/phone.ts OUT --serve [PORT]   and serves it, cross-origin isolated (http://localhost only counts as such)
//
// The engine and the wasm are the ones `kiln build` ships, untouched; only index.html is this file's. The scenes are
// bench/bodies.ts's (2D on box2d, 3D on box3d). Nothing is drawn while it runs and nothing is sent anywhere: the result is
// text on the page. The state it ends in is compared with the one this script reaches headless while it writes the page.
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scene, scene2 } from '../../bench/bodies.ts';
import { loadBackend } from '../../src/physics.ts';
import { parseScene } from '../../src/scene.ts';
import { hash, step } from '../../src/sim.ts';

const N = 10_000, TICKS = 300, root = fileURLToPath(new URL('../../', import.meta.url));
const out = resolve(process.argv[2] ?? 'phone'), at = process.argv.indexOf('--serve');

const scenes: Record<string, { text: string; backend: string; title: string; want?: string }> = {
  pile2d: { text: scene2(N), backend: 'box2d', title: '2D 1만 개' },
  pile3d: { text: scene(N, 'box3d'), backend: 'box3d', title: '3D 1만 개' },
};

/** The page. `run` is what a tap starts: a fresh load of the page with ?scene=, so that every run starts cold. */
function page(info: string): string {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>1만 개 무너뜨리기</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;margin:0 auto;max-width:40rem;padding:16px}h1{font-size:1.3rem;margin:.2rem 0}a.b,button{display:block;box-sizing:border-box;width:100%;padding:14px;margin:10px 0;border:1px solid;border-radius:10px;background:none;color:inherit;font:inherit;text-align:center;text-decoration:none}pre{white-space:pre-wrap;overflow-wrap:anywhere;border:1px solid;border-radius:10px;padding:12px;font-size:14px}</style></head><body>
<h1>강체 1만 개 무너뜨리기</h1><p>다른 앱을 닫고, 충전기를 뽑거나 꽂은 상태를 그대로 두고 누르세요. 재는 동안 화면은 멈춘 듯 보입니다. 아무것도 보내지 않습니다.</p>
<a class="b" href="?scene=pile2d">2D 1만 개 재기</a><a class="b" href="?scene=pile3d">3D 1만 개 재기</a><pre id="o" aria-live="polite">아직 재지 않았습니다.</pre><button id="c" hidden>결과 복사</button>
<script type="module">
const INFO=${info},TICKS=${TICKS},o=document.getElementById('o'),c=document.getElementById('c'),id=new URLSearchParams(location.search).get('scene'),s=INFO[id];
const say=t=>{o.textContent=t};
if(s)try{
  say('읽는 중…');
  const [{parseScene},{hash,step},{loadBackend}]=await Promise.all([import('./engine/src/scene.js'),import('./engine/src/sim.js'),import('./engine/src/physics.js')]);
  const text=await(await fetch('./game/'+id+'.kiln')).text();
  let t=performance.now();await loadBackend(s.backend,id+'.kiln',text);const load=performance.now()-t;
  t=performance.now();const w=parseScene(text).world,parse=performance.now()-t,ms=[];
  const breathe=()=>new Promise(r=>setTimeout(r));
  for(let i=1;i<=TICKS;i++){t=performance.now();step(w);ms.push(performance.now()-t);if(i%10===0)say('재는 중… '+i+' / '+TICKS+' 틱');await breathe()}
  const rest=ms.slice(1),land=ms.slice(1,60),sort=x=>x.slice().sort((a,b)=>a-b),p=(x,q)=>sort(x)[Math.ceil(q*x.length)-1],f=x=>x.toFixed(1),slow=rest.indexOf(Math.max(...rest))+2;
  // The finest step this browser's clock shows (Safari: 1 ms).
  let fine=Infinity;for(let i=0,a=performance.now();i<2e5;i++){const b=performance.now();if(b>a){fine=Math.min(fine,b-a);a=b}}
  const h=hash(w),threads=self.crossOriginIsolated&&s.backend==='box2d'?Math.min(4,navigator.hardwareConcurrency||1):1;
  const text2=[s.title+' ('+s.backend+', '+threads+'스레드)','가장 느린 틱(2~'+TICKS+'틱): '+f(Math.max(...rest))+' ms, '+slow+'틱째','무너지는 동안 가장 느린 틱(2~60틱): '+f(Math.max(...land))+' ms','95%: '+f(p(rest,.95))+' ms, 중앙값: '+f(p(rest,.5))+' ms','16.7 ms를 넘은 틱: '+rest.filter(x=>x>1000/60).length+' / '+rest.length,'1틱째(몸체 만들기): '+f(ms[0])+' ms, 장면 읽기: '+f(parse)+' ms, 물리 엔진 읽기: '+f(load)+' ms','끝 상태: '+h+(h===s.want?' (컴퓨터와 같음)':' (다름! 컴퓨터는 '+s.want+')'),'기기: '+navigator.userAgent,'코어 '+(navigator.hardwareConcurrency||'?')+', 격리 '+(self.crossOriginIsolated?'예':'아니오')+', 시계 눈금 '+(isFinite(fine)?fine.toFixed(3):'?')+' ms, '+new Date().toISOString()].join('\\n');
  say(text2);document.title='끝: '+s.title;c.hidden=false;
  c.onclick=async()=>{try{await navigator.clipboard.writeText(text2);c.textContent='복사했습니다'}catch{const r=document.createRange();r.selectNodeContents(o);const g=getSelection();g.removeAllRanges();g.addRange(r);c.textContent='글을 골라 두었습니다. 복사를 누르세요'}};
}catch(e){say('재지 못했습니다: '+(e&&e.stack||e)+'\\n'+navigator.userAgent);document.title='실패'}
</script></body></html>
`;
}

for (const s of Object.values(scenes)) {
  await loadBackend(s.backend, 'pile', s.text);
  const w = parseScene(s.text).world;
  for (let i = 0; i < TICKS; i++) step(w);
  s.want = hash(w);
}
const games = mkdtempSync(join(tmpdir(), 'kiln-phone-'));
mkdirSync(out, { recursive: true });
for (const [id, s] of Object.entries(scenes)) writeFileSync(join(games, `${id}.kiln`), s.text);
execFileSync(process.execPath, [join(root, 'src/cli.ts'), 'build', join(games, 'pile3d.kiln'), '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] });
rmSync(games, { recursive: true });
writeFileSync(join(out, 'index.html'), page(JSON.stringify(Object.fromEntries(Object.entries(scenes).map(([k, { backend, title, want }]) => [k, { backend, title, want }])))));
console.log(`wrote ${out}: ${Object.entries(scenes).map(([k, s]) => `${k} ends in ${s.want}`).join(', ')}`);

if (at >= 0) {
  const TYPE: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
  createServer((req, res) => {
    const file = join(out, decodeURIComponent(new URL(req.url!, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!file.startsWith(out) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    // --plain: as a static host that sends no headers (one thread).
    const isolate = process.argv.includes('--plain') ? {} : { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
    res.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'text/plain', ...isolate });
    createReadStream(file).pipe(res);
  }).listen(Number(process.argv[at + 1]) || 8123, () => console.log(`http://localhost:${Number(process.argv[at + 1]) || 8123}/`));
}
