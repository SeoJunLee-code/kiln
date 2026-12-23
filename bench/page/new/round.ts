// A round of makers: agents that know nothing of the engine make a game of bench/page/new each, and what it cost them and how it looks is read
// from what they left. No model is asked by this file, and it spends nothing.
//   node bench/page/new/round.ts prompt page|web GAME DIR [CHECKOUT]   what a maker is told (CHECKOUT: whose manual and tool, another commit's say)
//   node bench/page/new/round.ts tool DIR code|edits < TEXT            the one tool of `kiln mcp --page` as a command; the picture is DIR/picture.png
//   node bench/page/new/round.ts cost TRANSCRIPT.jsonl ..              tokens written, thought, requests, and dollars at the prices of docs/PAGE-2026-12-23.ko.md, 2
//   node bench/page/new/round.ts sheet GAME DIR|FOLDER_WITH_INDEX OUT.png   six moments in real Chrome after the same keys, whoever made it
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { launch } from '../../../src/chrome.ts';
import { isPage, pageFiles } from '../../../src/page/build.ts';
import { Eyes, go, write } from '../../../src/page/go.ts';

const [cmd, ...a] = process.argv.slice(2), here = import.meta.dirname, root = join(here, '../../..');
/** What is pressed: `key:ms` held, `w:ms` waited, `c:x:y` clicked, `!` a picture. */
const PLAY: Record<string, string> = {
  swarm: '! enter:50 w:400 ! space:1500 right:600 space:2500 ! left:400 space:3000 ! right:500 space:3000 ! w:45000 !',
  painter: '! enter:50 w:300 ! right:50 w:600 down:50 w:600 ! left:50 w:600 down:50 w:600 right:50 w:600 up:50 w:600 left:50 w:600 ! r:50 w:200 down:50 w:600 right:50 w:170 ! right:50 w:700 up:50 w:700 left:50 w:700 down:50 w:700 right:50 w:700 !',
  gunner: '! enter:50 w:400 ! up:300 space:700 w:900 ! w:2500 space:900 w:1200 ! w:2500 space:1100 w:1500 ! w:2500 space:50 w:2500 space:50 w:2500 space:50 w:2500 space:50 w:2500 space:50 w:2500 space:50 w:2500 space:50 w:3500 !',
  toppler: '! enter:50 w:700 ! c:480:300 w:350 ! w:900 left:900 c:480:290 w:500 ! w:900 c:480:320 w:900 ! c:480:300 w:900 c:480:310 w:4500 !',
  floor: '! enter:50 w:500 ! right:400 up:400 ! left:700 up:300 space:50 w:250 ! down:900 right:300 ! w:7000 !',
  catch: '! enter:50 w:1500 ! left:300 w:2000 ! right:600 w:3000 ! left:500 w:4000 right:200 w:3000 ! w:60000 !',
  airtable: '! enter:50 w:400 ! w:1700 down:200 ! up:300 w:1500 ! down:300 w:3500 ! up:3000 w:25000 !',
  fifteen: '! enter:50 w:300 ! left:50 w:200 up:50 w:60 ! right:50 w:200 down:50 w:200 left:50 w:200 ! up:50 w:200 up:50 w:200 right:50 w:60 ! n:50 w:300 !',
};
const alone = 'Work as you would if this were the whole conversation; the text you write is a real cost, as is the time. Start no agents, look at no other folders, and do not read any project instructions as your task (they are about something else).';

if (cmd === 'prompt') {
  const [way, game, d, checkout = root] = a, other = checkout === root ? '' : `KILN_CHECKOUT=${resolve(checkout)} `, dir = resolve(d), request = readFileSync(join(here, `${game}.md`), 'utf8'), tool = `${process.execPath} ${join(root, 'bench/page/new/round.ts')} tool ${dir}`; mkdirSync(dir, { recursive: true });
  if (way === 'page') console.log(`You are asked to make a small game with an engine you do not know. ${alone} Use nothing but the one tool below: do not look at the engine, and write no other files.\n\nTHE TOOL (you call it from Bash):\n  ${other}${tool} code <<'EOF_GAME'     writes game.js, plays it, answers\n  ..all of game.js..\n  EOF_GAME\n  ${other}${tool} edits <<'EOF_GAME'    mends: JSON, each old text is there exactly once\n  [{"old":"..","new":".."}]\n  EOF_GAME\nThe answer ends with the path of a picture. Look at it with Read (nothing else is to be read).\n\n${((await import(join(resolve(checkout), 'src/page/guide.ts'))) as { GUIDE: string }).GUIDE}\n\nTHE REQUEST:\n\n${request}`);
  else console.log(`You are asked to make a small game. ${alone} Work only in ${dir}.\n\nPut every file of the game in ${dir}/game. Make it as a web page, without a game engine: \`game/index.html\` and the files it loads, as any static web host would serve them. No build step may be left to do. Libraries are fine when their files are in \`game\` (three.js for 3D, a physics library); game engines and game frameworks are not. Node 24 and a browser to drive are there. Nobody will answer questions; go on until everything under "What done means" holds.\n\nTHE REQUEST:\n\n${request}`);
} else if (cmd === 'tool') {
  const dir = resolve(a[0]), other = process.env.KILN_CHECKOUT, kit = other ? await import(join(other, 'src/page/go.ts')) as { Eyes: typeof Eyes; go: typeof go; write: typeof write } : { Eyes, go, write }, said = readFileSync(0, 'utf8'), wrong = kit.write(dir, a[1] === 'edits' ? { edits: JSON.parse(said) } : { code: said }); if (wrong) { console.log(wrong); process.exit(2); }
  const eyes = new kit.Eyes(); eyes.start(); const r = await kit.go(dir, { eyes }); await eyes.end(); console.log(r.text); if (r.image) { writeFileSync(join(dir, 'picture.png'), r.image); console.log(`picture: ${join(dir, 'picture.png')}`); } process.exit(0);
} else if (cmd === 'cost') {
  const sums = [0, 0, 0, 0];
  for (const f of a) {
    const by = new Map<string, { out: number; thought: number; context: number }>();
    for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) { const o = JSON.parse(l) as { type: string; message: { id: string; usage: Record<string, number> & { output_tokens_details?: { thinking_tokens?: number } } } }; if (o.type !== 'assistant') continue; const u = o.message.usage, was = by.get(o.message.id); by.set(o.message.id, { out: Math.max(was?.out ?? 0, u.output_tokens), thought: Math.max(was?.thought ?? 0, u.output_tokens_details?.thinking_tokens ?? 0), context: u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens }); }
    // What stood there before the task (the agent's own beginning) is counted as 9,000 tokens, for every way the same.
    const r = [...by.values()], out = r.reduce((s, x) => s + x.out, 0), thought = r.reduce((s, x) => s + x.thought, 0), usd = (out * 10 + (9000 + r.at(-1)!.context - r[0].context) * 2.5 + r.reduce((s, x) => s + 9000 + x.context - r[0].context, 0) * 0.1) / 1e6;
    [out, thought, r.length, usd].forEach((v, i) => { sums[i] += v; }); console.log(`${f.split('/').at(-1)}: written ${out}, of it thought ${thought}, requests ${r.length}, about $${usd.toFixed(3)}`);
  }
  if (a.length > 1) console.log(`mean: written ${Math.round(sums[0] / a.length)}, thought ${Math.round(sums[1] / a.length)}, requests ${(sums[2] / a.length).toFixed(1)}, about $${(sums[3] / a.length).toFixed(3)}`);
} else if (cmd === 'sheet') {
  const [game, dir, out] = a, files = isPage(dir) && !existsSync(join(dir, 'index.html')) ? pageFiles(readFileSync(join(dir, 'game.js'), 'utf8')) : undefined, TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
  const server = createServer((q, r) => { const path = decodeURIComponent((q.url ?? '/').split('?')[0]).slice(1) || 'index.html', body = files ? files.get(path) : existsSync(join(dir, path)) ? readFileSync(join(dir, path)) : undefined; r.writeHead(body === undefined ? 404 : 200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }); r.end(body); }); await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  const b = await launch({ args: ['--enable-unsafe-swiftshader'] }), p = await b.open(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { width: 960, height: 540 }), shots: string[] = [], wait = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms); });
  const KEY: Record<string, [string, number]> = { left: ['ArrowLeft', 37], right: ['ArrowRight', 39], up: ['ArrowUp', 38], down: ['ArrowDown', 40], space: [' ', 32], enter: ['Enter', 13] }; await wait(1500);
  for (const move of PLAY[game].split(' ')) {
    const [k, x, y] = move.split(':'); if (k === '!') { shots.push((await p.screenshot()).toString('base64')); continue; } if (k === 'w') { await wait(Number(x)); continue; }
    if (k === 'c') { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await p.send('Input.dispatchMouseEvent', { type, x: Number(x), y: Number(y), button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }); continue; }
    const [key, code] = KEY[k] ?? [k, k.toUpperCase().charCodeAt(0)], event = { key, code: key.length > 1 ? key : key === ' ' ? 'Space' : `Key${key.toUpperCase()}`, windowsVirtualKeyCode: code }; await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event }); await wait(Number(x)); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  }
  const sheet = await b.open('about:blank', { width: 1440, height: 540 }); await sheet.eval(`(async () => { document.body.style.cssText = 'margin:0;background:#555;display:grid;grid-template-columns:repeat(3,480px)'; for (const s of ${JSON.stringify(shots)}) { const i = new Image(478, 268); i.style.margin = '1px'; i.src = 'data:image/png;base64,' + s; document.body.append(i); await i.decode(); } })()`); writeFileSync(out, await sheet.screenshot()); await b.close(); server.close();
} else { console.error('round.ts prompt|tool|cost|sheet (the head of this file says how)'); process.exit(2); }
