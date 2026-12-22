// A pretend window and a pretend MCP server with known delays, to test the measuring tools and nothing else. It does not read the
// sentence: a square goes round and the arrows push it. Never a baseline, never a prototype.
//   node lab/sentence-review/stub.ts window [--game 40] [--react 0] [--proof 800] [--blank 0] [--line pass] [--dead] [--wander] [--swap 0] [--never]
//   node lab/sentence-review/stub.ts mcp    [--game 40] [--proof 800] [--leave-out key]
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';

const opt = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; }, has = (k: string): boolean => process.argv.includes(`--${k}`);
const senseless = String.raw`/가끔 일곱|Seven the of/`;
if (process.argv[2] === 'window') {
  const page = `<!doctype html><meta charset=utf-8><title>stub</title><textarea data-sentence rows=1 cols=80></textarea><div id=o></div>
<script>
const box = document.querySelector('textarea'), o = document.getElementById('o'); let n = 0, live = 0;
box.onkeydown = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); make(box.value); };
function make(text) {
  const me = ++live; o.innerHTML = '';
  if (${senseless}.test(text)) { o.innerHTML = '<p data-refused>did not understand</p>'; return; }
  const wait = (ms, f) => { const t = performance.now(); (function go() { if (me !== live) return; performance.now() - t >= ms ? f() : setTimeout(go, 1); })(); };
  if (${Number(opt('blank', '0'))}) o.innerHTML = '<canvas data-game=early data-tick=0 width=640 height=360></canvas>';
  wait(${Number(opt('game', '40'))}, () => start('g' + ++n));
  function start(id) {
    o.innerHTML = '<canvas width=640 height=360></canvas><p>keys: <kbd data-key=ArrowLeft>left</kbd> <kbd data-key=ArrowRight>right</kbd></p><p data-unread>word</p><ol data-proof><li data-result="">it can be won<li data-result="">it can be lost</ol>';
    const c = o.querySelector('canvas'), g = c.getContext('2d'), q = o.querySelector('ol'), held = new Set(), log = [];
    let tick = 0, x = 300; q.dataset.for = id;
    onkeydown = (e) => { log.push([performance.now() + ${Number(opt('react', '0'))}, e.key]); };
    let t0 = performance.now();
    (function draw() {
      if (me !== live || !c.isConnected) return;
      const to = Math.floor((performance.now() - t0) * 0.06);
      while (log.length && log[0][0] <= performance.now()) held.add(log.shift()[1]);
      for (; tick < to; tick++) if (!${has('dead')}) x += (held.has('ArrowRight') ? 6 : 0) - (held.has('ArrowLeft') ? 6 : 0);
      g.fillStyle = '#123'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fc4'; g.fillRect(x, 200, 40, 40);
      g.fillStyle = '#4cf'; g.fillRect((tick * 3) % 600${has('wander') ? ' * Math.random()' : ''}, 40, 30, 30);
      c.dataset.game = id; c.dataset.tick = tick; requestAnimationFrame(draw);
    })();
    if (${Number(opt('swap', '0'))} && n === 1) { wait(${Number(opt('swap', '0'))}, () => start('g' + ++n)); return; }
    if (!${has('never')}) wait(${Number(opt('proof', '800'))} - ${Number(opt('game', '40'))}, () => { q.children[0].dataset.result = 'pass'; q.children[1].dataset.result = '${opt('line', 'pass')}'; q.dataset.done = ''; });
  }
}
</script>`;
  const s = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page); });
  s.listen(0, '127.0.0.1', () => console.log(`http://127.0.0.1:${(s.address() as any).port}/`));
} else {
  const out = opt('leave-out', ''), send = (id: number, text: string): void => { console.log(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: text.split('\n').filter((l) => !out || !l.startsWith(out)).join('\n') }] } })); };
  createInterface({ input: process.stdin }).on('line', (l) => {
    const m = JSON.parse(l), a = m.params?.arguments ?? {};
    if (m.method === 'initialize') console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'stub', version: '0' } } }));
    else if (m.method !== 'tools/call') return;
    else if (a.cmd === 'proof') setTimeout(() => send(m.id, 'proof pass it can be won\nproof pass it can be lost\nproved 2 of 2'), Number(opt('proof', '800')) - Number(opt('game', '40')));
    else if (new RegExp(senseless.slice(1, -1)).test(a.text)) send(m.id, 'refused no word of it is a rule');
    else setTimeout(() => send(m.id, `game ${a.file ? 'g2' : 'g1'}\nkey ArrowLeft goes left\nkey ArrowRight goes right\nwin 10 caught\nlose 3 missed\nunread none\n${a.file ? 'changed fish.speed: 4 -> 2\n' : ''}proof pending {"cmd":"proof","file":"g1"}`), Number(opt('game', '40')));
  });
}
