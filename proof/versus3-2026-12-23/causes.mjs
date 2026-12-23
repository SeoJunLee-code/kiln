// Where the money and the time of the first round of versus3 went (run 51274883369), a cause for each request.
//   node proof/versus3-2026-12-23/causes.mjs DIR      DIR/kiln, DIR/web, DIR/godot: the unpacked runs.tgz of the artifacts runs-*
// Kiln's 206 requests were read one by one by an AI and given one cause each (CAUSE, below): a judgement, not a measurement. The prices are
// those of the model that ran. `without`: the same run with those requests gone and what they added to the context not read again;
// STAY of them are left in, because something has to be asked once. An estimate: what a model does instead is not known.
import fs from "node:fs";
const CAUSE = {
 "bowling":{learn:"1-4",game:"5,6,9",apply:"7,8",physics:"10-12",own:"13,20,21",picture:"14-19,24-26",inputs:"22,23",again:"27",verify:"28,29",answer:"30"},
 "first-person-maze":{learn:"1-5",game:"6,7",size:"9-11,24-26",eye:"8,12-15,22,23,34-36,39-75",own:"16-19",again:"20,21",api:"27-30,37,38,76,77",verify:"31,78-80",wait:"32,33",answer:"81"},
 "frogger":{learn:"1-3",game:"4",inputs:"5-7",picture:"8",size:"9-12",verify:"13-18",answer:"19"},
 "memory-cards":{learn:"1-6",game:"7,8",picture:"9",size:"10",api:"11-13",wait:"14-18,30,31",own:"19",verify:"20,27,32,39",inputs:"21-23",stale:"33-38",random:"24-26,28,29",answer:"40"},
 "pinball":{learn:"1-3",game:"4-6",own:"7",picture:"8,14,15",again:"9,10,13",noise:"11,12",answer:"16"},
 "snake":{learn:"1-3",api:"4,13",game:"5",picture:"6,18",own:"7-12",verify:"14-17,19",answer:"20"},
};
const NAMES = {learn:"안내, 스키마, 폴더 읽기(첫 파일 전)",game:"게임 파일을 처음 쓰기(설계 생각 포함)",eye:"카메라가 바닥만 보거나 상자 안에 있는데 아무 말이 없음",size:"look의 화면이 플레이어의 화면과 다름(#567에서 고침)",api:"prove의 말을 소스에서 찾거나 찍어 봄",wait:"장면이 바뀌는 0.6초 동안 옛 화면이 나옴",stale:"MCP look이 옛 스크립트로 답함",noise:"Node의 'Module type' 경고가 출력 끝을 차지함",again:"두 번째로 온 장면을 첫 번째의 expect로 재서 FAIL",inputs:"입력 없는 장면의 expect가 떨어짐",random:"판마다 다른 난수를 얻는 법을 못 찾음",physics:"없는 물리 꾸러미를 안내가 권함, vel 없음",apply:"apply가 게임 폴더 밖에 씀",picture:"보기, 보고 고치기",verify:"verify와 확인 글을 쓰고 고치기",own:"자기 스크립트의 버그 찾기",answer:"마지막 답"};
function load(file){const L=fs.readFileSync(file,"utf8").split("\n").filter(x=>x[0] === '{').map(x=>JSON.parse(x));
 const R=new Map(),res={};let t0,last;
 for(const x of L){const t=x.timestamp?Date.parse(x.timestamp)/1000:undefined;if(t&&!t0)t0=t;
  if(x.type=="stream_event"){const e=x.event;if(e.type=="message_start"){last={u:{...e.message.usage},calls:[],text:""};R.set(e.message.id,last)}else if(e.type=="message_delta"&&last)Object.assign(last.u,e.usage)}
  if(x.type=="assistant"){const r=R.get(x.message.id);r.t=t-t0;for(const b of x.message.content){if(b.type=="tool_use")r.calls.push(b);if(b.type=="text")r.text+=b.text}}
  if(x.type=="user"&&Array.isArray(x.message.content))for(const b of x.message.content)if(b.type=="tool_result"){const c=typeof b.content=="string"?[{type:"text",text:b.content}]:b.content||[];res[b.tool_use_id]={t:t-t0,text:c.map(y=>y.text||"").join(""),img:c.filter(y=>y.type=="image").length,err:b.is_error}}}
 const end=(Date.parse(L.filter(x=>x.timestamp).at(-1).timestamp)/1000)-t0;
 return {reqs:[...R.values()],res,end}}

const usdOf = (u, less = 0) => { const read = Math.max(0, u.cache_read_input_tokens - less), over = Math.max(0, less - u.cache_read_input_tokens); return (read * 0.1 + u.input_tokens * 2 + Math.max(0, u.cache_creation_input_tokens - over) * 2.5 + u.output_tokens * 10) / 1e6; };
const ctx = (u) => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
/** Mended in #567 or here. */
const MENDED = ['eye', 'size', 'api', 'wait', 'stale', 'noise', 'again', 'inputs', 'random', 'physics'], STAY = { eye: 8 };
const D = process.argv[2], games = Object.keys(CAUSE), T = {}, all = { n: 0, usd: 0, s: 0 }, rows = [];
for (const w of ['web', 'godot', 'kiln']) {
  const t = { n: 0, read: 0, write: 0, out: 0, think: 0, s: 0, usd: 0 };
  for (const g of games) { const { reqs, end } = load(`${D}/${w}/${g}-${w}-1/log.jsonl`); t.s += end; for (const { u } of reqs) { t.n++; t.usd += usdOf(u); t.read += u.cache_read_input_tokens * 0.1 / 1e6; t.write += (u.input_tokens * 2 + u.cache_creation_input_tokens * 2.5) / 1e6; t.out += u.output_tokens / 1e5; t.think += (u.output_tokens_details?.thinking_tokens ?? 0) / 1e5; } }
  console.log(`| ${w} | ${t.n} | ${t.usd.toFixed(2)} | ${t.read.toFixed(2)} | ${t.write.toFixed(2)} | ${t.out.toFixed(2)} | ${t.think.toFixed(2)} | ${t.s.toFixed(0)} |`);
}
for (const g of games) {
  const { reqs, res } = load(`${D}/kiln/${g}-kiln-1/log.jsonl`), cause = [], left = {};
  for (const [k, v] of Object.entries(CAUSE[g])) for (const p of v.split(',')) { const [a, b = a] = p.split('-').map(Number); for (let i = a; i <= b; i++) cause[i - 1] = k; }
  let prev = 0, less = 0; const now = { n: 0, usd: 0, s: 0 }, was = { n: 0, usd: 0, s: 0 };
  reqs.forEach((r, i) => {
    const k = cause[i], usd = usdOf(r.u), fin = r.calls.length ? Math.max(...r.calls.map((b) => res[b.id]?.t ?? r.t)) : r.t, s = Math.max(0, fin - prev);
    prev = Math.max(prev, fin);
    const o = (T[k] ??= { n: 0, usd: 0, s: 0, g: {} }); o.n++; o.usd += usd; o.s += s; o.g[g] = (o.g[g] ?? 0) + 1;
    was.n++; was.usd += usd; was.s += s;
    left[k] ??= STAY[k] ?? 1;
    if (MENDED.includes(k) && left[k]-- <= 0) less += Math.max(0, (reqs[i + 1] ? ctx(reqs[i + 1].u) : 0) - ctx(r.u));
    else { now.n++; now.usd += usdOf(r.u, less); now.s += s; }
  });
  rows.push([g, was, now]); all.n += was.n; all.usd += was.usd; all.s += was.s;
}
console.log('\n| 원인 | 요청 | $ | 몫 | 초 | 게임 |\n|---|---|---|---|---|---|');
for (const [k, o] of Object.entries(T).sort((a, b) => b[1].usd - a[1].usd)) console.log(`| ${NAMES[k]} | ${o.n} | ${o.usd.toFixed(2)} | ${(100 * o.usd / all.usd).toFixed(0)}% | ${o.s.toFixed(0)} | ${Object.entries(o.g).map(([g, n]) => `${g} ${n}`).join(', ')} |`);
console.log('\n| 게임 | 요청 | $ | 초 | 요청, 고친 뒤 어림 | $ | 초 |\n|---|---|---|---|---|---|---|');
const sum = [{ n: 0, usd: 0, s: 0 }, { n: 0, usd: 0, s: 0 }];
for (const [g, a, b] of [...rows, ['모두', ...sum]]) { if (g !== '모두') [a, b].forEach((x, i) => { for (const k in x) sum[i][k] += x[k]; }); console.log(`| ${g} | ${a.n} | ${a.usd.toFixed(2)} | ${a.s.toFixed(0)} | ${b.n} | ${b.usd.toFixed(2)} | ${b.s.toFixed(0)} |`); }
// The least a game could take: one request that reads (request and guide), one that writes the game with its checks, one that mends, one
// that asks whether it is done, one that answers. What is written is what was written: the output of the requests that wrote the game,
// of the largest one that wrote a check, and of the answer, with their thinking (`all`) or without (`bare`). Not a forecast.
console.log('\n| 게임 | 쓴 글(생각 포함) | 생각 뺀 글 | 5번이면 $ | 생각 없이 $ | 웹의 $ | 그 절반 |\n|---|---|---|---|---|---|---|');
const tot = [0, 0, 0, 0, 0];
for (const g of games) {
  const { reqs } = load(`${D}/kiln/${g}-kiln-1/log.jsonl`), of = (k) => (CAUSE[g][k] ?? '').split(',').filter(Boolean).flatMap((p) => { const [a, b = a] = p.split('-').map(Number); return reqs.slice(a - 1, b); });
  const out = (r) => r.u.output_tokens, bare = (r) => out(r) - (r.u.output_tokens_details?.thinking_tokens ?? 0), checks = [...of('verify'), ...of('again')].sort((a, b) => out(b) - out(a))[0];
  const kept = [...of('game'), ...(checks ? [checks] : []), ...of('answer')], web = load(`${D}/web/${g}-web-1/log.jsonl`).reqs.reduce((n, r) => n + usdOf(r.u), 0);
  // 11,500 tokens are there before the first word (cached: 6,700); the request and the core guide are 5,000; a mend and an answer to read, 1,000 each.
  const cost = (w) => { let ctx = 11500, usd = (6700 * 0.1 + 4800 * 2.5) / 1e6; for (const [read, written] of [[0, 130], [5000, w * 0.9], [1000, w * 0.05], [1000, 100], [1000, w * 0.05]]) { usd += (ctx * 0.1 + read * 2.5 + written * 12.5) / 1e6; ctx += read + written; } return usd; };
  const a = kept.reduce((n, r) => n + out(r), 0), b = kept.reduce((n, r) => n + bare(r), 0), line = [a, b, cost(a), cost(b), web];
  line.forEach((x, i) => { tot[i] += x; });
  console.log(`| ${g} | ${a} | ${b} | ${line[2].toFixed(2)} | ${line[3].toFixed(2)} | ${web.toFixed(2)} | ${(web / 2).toFixed(2)} |`);
}
console.log(`| 모두 | ${tot[0]} | ${tot[1]} | ${tot[2].toFixed(2)} | ${tot[3].toFixed(2)} | ${tot[4].toFixed(2)} | ${(tot[4] / 2).toFixed(2)} |`);
