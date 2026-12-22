// One page with the pairs of docs/PLAYFEEL-2026-12-22.ko.md §6: what the ordinary hand sees in 24 seconds of each game, twice as
// fast. The page names no game and no value, and asks for nothing outside itself: node bench/feelpairs.ts OUT.html [--only N]
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { HANDS, playOnce } from '../src/feel.ts';
import { openPlayer } from '../src/look.ts';
import { open } from './feel.ts';

/** Ticks of game shown, ticks between two pictures, pictures a second. */
const TICKS = 1440, EVERY = 6, FPS = 20, W = 480, H = 300;
const args = process.argv.slice(2), i = args.indexOf('--only'), only = i < 0 ? 0 : +args.splice(i, 2)[1], out = args[0];
const doc = readFileSync('docs/PLAYFEEL-2026-12-22.ko.md', 'utf8'), pairs = [...doc.matchAll(/^\| (\d+) \| `(\S+\.kiln)` \| `(\S+\.kiln)` \|$/gm)].map((m) => [m[2], m[3]]).slice(0, only || 99);
const tmp = mkdtempSync(join(tmpdir(), 'kiln-pairs-')), clips = new Map<string, string>();

async function clip(file: string): Promise<string> {
  const s = (await open(file)).scene!, dir = join(tmp, String(clips.size)), shots: string[] = [];
  mkdirSync(dir);
  // A play that ends before the time is up is followed by another.
  for (let seed = 1; shots.length * EVERY < TICKS; seed++) {
    const p = playOnce(s, HANDS[1], seed, TICKS), input = join(dir, 'keys.input');
    writeFileSync(input, p.keys);
    // From where the game goes: not its title.
    const enter = /^(\d+) enter down/m.exec(p.keys), from = s.start + (enter && +enter[1] < 120 ? +enter[1] + 2 : 0);
    const player = await openPlayer(resolve(file), { inputFile: input, width: W, height: H / 0.6 }); // the page gives the game six tenths of its height
    try {
      for (let t = from; t < s.start + p.ticks && shots.length * EVERY < TICKS; t += EVERY) {
        const png = await player.page.eval<string>(`(async () => { kiln.runTo(${t}); return (await kiln.shot()).png; })()`), to = join(dir, `${String(shots.length).padStart(4, '0')}.png`);
        writeFileSync(to, Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'));
        shots.push(to);
      }
    } finally { await player.close(); }
  }
  const mp4 = join(dir, 'a.mp4');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(dir, '%04d.png'), '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`, '-c:v', 'libx264', '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '27', '-preset', 'slow', '-movflags', '+faststart', '-map_metadata', '-1', '-an', mp4], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return readFileSync(mp4).toString('base64');
}
for (const f of new Set(pairs.flat())) { clips.set(f, ''); clips.set(f, await clip(f)); console.log(`${clips.size} ${Math.round(clips.get(f)!.length / 1024)} KB`); }
rmSync(tmp, { recursive: true, force: true });
// Each clip once, whichever pairs it is in.
const list = [...clips.values()], nth = (f: string): number => [...clips.keys()].indexOf(f);
const half = (n: number, f: string, side: string): string => `<figure><figcaption>${side}</figcaption><video data-v="${nth(f)}" muted loop playsinline preload="none"></video></figure>`;
const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>어느 쪽이 덜 지루해 보이나</title>
<style>
:root{--bg:#f6f5f2;--fg:#1c1b19;--card:#fff;--line:#d5d2ca;--on:#1d5c4d;--onfg:#fff}
@media(prefers-color-scheme:dark){:root{--bg:#171614;--fg:#eeece6;--card:#23211e;--line:#45423c;--on:#7fd0b8;--onfg:#10211c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:18px/1.55 system-ui,sans-serif;padding:16px 16px 48px}
main{max-width:1000px;margin:auto}h1{font-size:24px;line-height:1.3;margin:8px 0}h2{font-size:20px;margin:0 0 10px}
section{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:18px 0}
.two{display:grid;gap:12px}@media(min-width:640px){.two{grid-template-columns:1fr 1fr}}
figure{margin:0}figcaption{font-weight:700;font-size:18px;margin-bottom:4px}video{display:block;width:100%;aspect-ratio:${W}/${H};background:#000;border-radius:8px}
.ask{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}button{font:inherit;font-weight:600;min-height:48px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;cursor:pointer}
button[aria-pressed=true]{background:var(--on);color:var(--onfg);border-color:var(--on)}#out{font-size:20px;font-weight:700;word-break:keep-all;user-select:all;min-height:1.6em}#copy{width:100%}
</style><main><h1>어느 쪽이 덜 지루해 보이나요?</h1>
<p>쌍마다 게임 화면 둘이 나옵니다. 같은 자동 플레이어가 놀고 있고, 2배 빠르기로 12초가 되풀이됩니다. 그림이 예쁜 쪽이 아니라 <b>덜 지루해 보이는 쪽</b>을 고르세요. 잘 모르겠으면 "비슷"입니다.</p>
${pairs.map(([l, r], n) => `<section><h2>${n + 1}번</h2><div class="two">${half(n, l, '왼쪽')}${half(n, r, '오른쪽')}</div><div class="ask" data-n="${n + 1}"><button aria-pressed="false">왼</button><button aria-pressed="false">비슷</button><button aria-pressed="false">오</button></div></section>`).join('\n')}
<section><h2>답</h2><p>고른 것이 아래에 모입니다. 복사해서 보내 주세요.</p><p id="out">아직 없음</p><button id="copy">답 복사</button></section></main>
<script>
const V=${JSON.stringify(list)};
const src=V.map(b=>URL.createObjectURL(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],{type:'video/mp4'})));
const vs=[...document.querySelectorAll('video')];
const io=new IntersectionObserver(es=>es.forEach(e=>{const v=e.target;if(e.isIntersecting){if(!v.src)v.src=src[v.dataset.v];v.play().catch(()=>{v.controls=true})}else v.pause()}),{threshold:.25});vs.forEach(v=>io.observe(v));
const a={},out=document.getElementById('out'),say=()=>Object.keys(a).sort((x,y)=>x-y).map(k=>k+a[k]).join(' ')||'아직 없음';
document.querySelectorAll('.ask').forEach(d=>d.onclick=e=>{if(e.target.tagName!=='BUTTON')return;[...d.children].forEach(b=>b.setAttribute('aria-pressed',b===e.target));a[d.dataset.n]=e.target.textContent;out.textContent=say()});
document.getElementById('copy').onclick=async e=>{try{await navigator.clipboard.writeText(say());e.target.textContent='복사했습니다'}catch{getSelection().selectAllChildren(out);e.target.textContent='위의 답을 길게 눌러 복사하세요'}};
</script></html>`;
writeFileSync(out, html);
console.log(`${out} ${(html.length / 1048576).toFixed(1)} MB, ${pairs.length} pairs`);
