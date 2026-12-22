// One page to hear every sound of web/synth.ts: node lab/listen/make.ts writes lab/listen/kit.html, which carries that file's
// own code (its types taken out) and asks for nothing from outside.
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { SOUNDS, TRACKS } from '../../web/synth.ts';

const at = (p: string): URL => new URL(p, import.meta.url);
const SAY: Record<string, string> = {
  coin: '동전을 주웠을 때', gem: '보석이나 귀한 것을 얻었을 때', jump: '뛰어오를 때', land: '땅에 내려앉을 때', step: '한 걸음 걸을 때',
  hit: '부딪히거나 다쳤을 때', shoot: '무언가를 쏠 때', boom: '터질 때', power: '힘이 세지거나 능력을 얻었을 때', door: '문이 열릴 때',
  click: '단추를 누를 때', start: '게임을 시작할 때', win: '이겼을 때', lose: '졌을 때',
  calm: '느긋한 제목 화면이나 퍼즐', happy: '밝은 놀이 장면', chase: '쫓기거나 달리는 장면', night: '밤이나 도시', cave: '동굴처럼 어둡고 느린 곳',
};
const missing = [...Object.keys(SOUNDS), ...Object.keys(TRACKS)].filter((n) => !SAY[n]);
if (missing.length) throw new Error(`no line for ${missing.join(' ')}`);
const row = (n: string, kind: string): string => `<li><button type="button" data-${kind}="${n}" aria-pressed="false"><b>${n}</b><span>${SAY[n]}</span></button></li>`;
const code = stripTypeScriptTypes(readFileSync(at('../../web/synth.ts'), 'utf8'));
writeFileSync(at('kit.html'), `<!doctype html>
<html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kiln 소리 들어 보기</title>
<style>
:root{color-scheme:light dark;--bg:#f4f1ea;--ink:#231d2b;--dim:#6b6274;--card:#fffdf8;--line:#d9d2c6;--on:#0b7a75;--onink:#fff}
@media (prefers-color-scheme:dark){:root{--bg:#1a1626;--ink:#f0ebe2;--dim:#a79fb3;--card:#262036;--line:#3b3350;--on:#3fc1b6;--onink:#10202a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,"Apple SD Gothic Neo","Malgun Gothic",sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 16px 48px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 10px}p{margin:0;color:var(--dim)}
ul{list-style:none;margin:0;padding:0;display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(min(100%,230px),1fr))}
button{width:100%;min-height:60px;text-align:left;padding:9px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card);color:inherit;font:inherit;cursor:pointer}
button b,button span{display:block}button span{font-size:14px;color:var(--dim)}button[aria-pressed=true]{background:var(--on);border-color:var(--on);color:var(--onink)}button[aria-pressed=true] span{color:inherit}
button:focus-visible{outline:3px solid var(--on);outline-offset:2px}label{display:flex;gap:12px;align-items:center;margin-top:16px}input{flex:1;max-width:260px;accent-color:var(--on)}
</style>
<main>
<h1>Kiln 소리 들어 보기</h1>
<p>엔진이 이름만 보고 만드는 소리입니다. 파일은 없습니다.</p>
<label>음악 크기 <input id="vol" type="range" min="0" max="100" value="50"></label>
<h2>소리 ${Object.keys(SOUNDS).length}개</h2><ul>${Object.keys(SOUNDS).map((n) => row(n, 'sound')).join('')}</ul>
<h2>음악 ${Object.keys(TRACKS).length}곡</h2><p>누르면 되풀이됩니다. 다시 누르면 멈춥니다. 음악을 틀어 둔 채 위의 소리를 함께 들어 보세요.</p><ul style="margin-top:10px">${Object.keys(TRACKS).map((n) => row(n, 'track')).join('')}</ul>
</main>
<script type="module">
// ---- web/synth.ts as it is ----
${code.replace(/<\/script/g, '<\\/script')}
// ---- this page ----
let ctx, music, now;
const made = new Map(), vol = document.getElementById('vol');
const wake = () => { if (!ctx) { ctx = new AudioContext(); music = ctx.createGain(); music.gain.value = vol.value / 100; music.connect(ctx.destination); } if (ctx.state === 'suspended') ctx.resume(); };
const play = (name, to, loop) => {
  let b = made.get(name);
  if (!b) { const v = synth(name); b = ctx.createBuffer(1, v.length, RATE); b.copyToChannel(v, 0); made.set(name, b); }
  const s = ctx.createBufferSource(); s.buffer = b; s.loop = loop; s.connect(to); s.start(); return s;
};
vol.oninput = () => { if (music) music.gain.value = vol.value / 100; };
for (const b of document.querySelectorAll('[data-sound]')) b.onclick = () => { wake(); play(b.dataset.sound, ctx.destination, false); };
for (const b of document.querySelectorAll('[data-track]')) b.onclick = () => {
  wake();
  const was = now;
  if (was) { was.s.stop(); was.b.setAttribute('aria-pressed', 'false'); now = undefined; }
  if (was?.b !== b) { now = { b, s: play(b.dataset.track, music, true) }; b.setAttribute('aria-pressed', 'true'); }
};
</script></html>
`);
console.log('ok lab/listen/kit.html');
