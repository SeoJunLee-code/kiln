// One hypothesis about a running game, asked two ways through the MCP server: by editing the game
// (test it as it is, apply a probe script and test, undo) and by `try`. Counts calls, and the
// characters sent and read. Both ways must end in the same hash, or the case is not counted.
//   node bench/trycode.ts [--show]
// It does not measure what an agent does: whether one asks this way takes real agent runs.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('..', import.meta.url)), EX = join(HERE, 'examples');
const CASES = [
  { scene: 'maze', at: 100, ask: 'does a push to the right at 100 lose the coin?', code: "const p = w.get(w.ids.get('player'), 'pos');\np.x += k.fx(1);\nreturn p;" },
  { scene: 'patrol', at: 100, ask: 'does the guard, twice as fast from 100, catch the player?', code: "const p = w.get(w.ids.get('guard'), 'patrol');\np.speed = k.mul(p.speed, k.fx(2));\nreturn p;" },
  { scene: 'level1', at: 60, ask: 'is the level won without the coins left at 60?', code: "const left = w.match('#coin');\nfor (const id of left) w.despawn(id);\nreturn left.length;" },
  { scene: 'platformer', at: 60, ask: 'which things are how far from the hero at 60?', code: "const h = w.get(w.ids.get('hero') ?? w.query('ctrl')[0], 'pos');\nreturn w.query('pos').map((id) => w.names[id] + ' ' + k.fmtFx(w.get(id, 'pos').x - h.x));" },
  { scene: 'sokoban', at: 40, ask: 'what does a crate gone at 40 change?', code: "const id = w.query('push')[0];\nconst name = w.names[id];\nw.despawn(id);\nreturn name;" },
];

type Call = Record<string, unknown>;
async function play(scene: string, calls: (dir: string, file: string) => Call[]): Promise<{ calls: number; sent: number; read: number; ms: number; texts: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'kiln-trycode-')), text = readFileSync(join(EX, `${scene}.kiln`), 'utf8');
  // The game by itself: its scene, input, scripts and whatever file its text names.
  for (const f of readdirSync(EX)) if (f === `${scene}.kiln` || f === `${scene}.input` || (!/\.(input|kiln)$/.test(f) && text.includes(f))) copyFileSync(join(EX, f), join(dir, f));
  for (const [, to] of text.matchAll(/load:([\w.]+)/g)) for (const f of [to, to.replace(/kiln$/, 'input')]) if (existsSync(join(EX, f))) copyFileSync(join(EX, f), join(dir, f));
  const child = spawn(process.execPath, [join(HERE, 'src', 'cli.ts'), 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '', got: (t: string) => void = () => {};
  child.stdout.on('data', (d) => { buf += d; const i = buf.indexOf('\n'); if (i >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); got(m.result.content[0].text); } });
  const list = calls(dir, join(dir, `${scene}.kiln`)), texts: string[] = [];
  let sent = 0, id = 0;
  const t = performance.now();
  try {
    for (const args of list) {
      // The path of the temporary folder is not the agent's to pay for.
      sent += JSON.stringify(args).replaceAll(dir, 'game').length;
      texts.push(await new Promise<string>((ok) => { got = ok; child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name: 'kiln', arguments: args } })}\n`); }));
    }
  } finally { child.kill(); }
  return { calls: list.length, sent, read: texts.join('').length, ms: performance.now() - t, texts: texts.map((x) => x.replaceAll(dir, 'game')) };
}

console.log('| game | way | calls | sent chars | read chars | ms |\n|---|---|---|---|---|---|');
for (const c of CASES) {
  const first = /^(?!#|\s*$).*$/m.exec(readFileSync(join(EX, `${c.scene}.kiln`), 'utf8'))![0];
  const [edit, tried] = await Promise.all([
    play(c.scene, (dir, file) => [
      { cmd: 'test', file, input_file: join(dir, `${c.scene}.input`) },
      { cmd: 'apply', file: dir, files: [{ path: 'probe.ts', content: `const go = (w, k) => {\n${c.code}\n};\nexport default (k) => { k.system((w) => { if (w.tick === ${c.at}) console.log(JSON.stringify(go(w, k))); }); };\n` }], edits: [{ path: `${c.scene}.kiln`, old: `${first}\n`, new: `use ./probe.ts\n${first}\n` }] },
      { cmd: 'apply', file: dir, mode: 'undo' },
    ]),
    play(c.scene, (_dir, file) => [{ cmd: 'try', file, at: String(c.at), code: c.code }]),
  ]);
  if (process.argv.includes('--show')) console.log([...edit.texts, '=====', ...tried.texts].join('\n---\n'));
  const h = (t: string): string => new RegExp(`^(?:test ${c.scene}\\.kiln )?(?:ok|fail) .*?hash=(\\w+)`, 'm').exec(t)?.[1] ?? 'none', a = h(edit.texts[1]), b = h(tried.texts[0]);
  for (const [way, r] of [['edit, test, undo', edit], ['try', tried]] as const) console.log(`| ${c.scene} | ${way} | ${r.calls} | ${r.sent} | ${r.read} | ${Math.round(r.ms)} |`);
  if (a !== b) console.log(`| ${c.scene} | NOT THE SAME RUN: ${a} ${b} | | | | |`);
}
