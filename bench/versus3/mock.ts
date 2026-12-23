// A made-up Messages API on this machine, for a rehearsal with the real Claude Code that costs nothing and asks no model: the arguments,
// the tool servers, the caps, the log and the clock are the real ones, only the model is a list of replies. `script` is that list, one entry a
// request that carries tools; any other request (a title, a count of tokens) gets a word.
import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { refDir } from './broken.ts';
import { PAGE } from './kit.ts';
import type { Go } from './run.ts';

export type Say = { text: string } | { tool: string; input: object };
export interface Mock { url: string; /** The tools the last request offered. */ tools: () => string[]; asked: () => number; close: () => Promise<void> }
/** `tokens`: what each reply says it cost, in output tokens; below 0, the HTTP status every request fails with. */
export async function mock(script: (n: number, tools: string[]) => Say, tokens = 400): Promise<Mock> {
  let n = 0, tools: string[] = [];
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d: Buffer) => parts.push(d));
    req.on('end', () => {
      let body: { model?: string; stream?: boolean; tools?: { name: string }[] } = {};
      try { body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); } catch { /* not JSON */ }
      const path = (req.url ?? '').split('?')[0];
      if (path.endsWith('/count_tokens')) { res.setHeader('content-type', 'application/json'); res.end('{"input_tokens":1000}'); return; }
      if (!path.endsWith('/messages')) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"not_found_error","message":"made up"}}'); return; }
      if (tokens < 0) { res.writeHead(-tokens, { 'content-type': 'application/json' }); res.end('{"type":"error","error":{"type":"authentication_error","message":"made up: refused"}}'); return; }
      const mine = !!body.tools?.length;
      if (mine) tools = body.tools!.map((t) => t.name);
      const say: Say = mine ? script(n++, tools) : { text: 'ok' }, id = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
      const block = 'tool' in say ? { type: 'tool_use', id: `toolu_${id}`, name: say.tool, input: say.input } : { type: 'text', text: say.text }, stop = 'tool' in say ? 'tool_use' : 'end_turn';
      const usage = { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: mine ? tokens : 1 }, message = { id: `msg_${id}`, type: 'message', role: 'assistant', model: body.model, content: [] as object[], stop_reason: null as string | null, stop_sequence: null, usage };
      if (!body.stream) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ...message, content: [block], stop_reason: stop })); return; }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const event = (type: string, o: object): void => { res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`); };
      event('message_start', { message: { ...message, usage: { ...usage, output_tokens: 1 } } });
      event('content_block_start', { index: 0, content_block: 'tool' in say ? { ...block, input: {} } : { type: 'text', text: '' } });
      event('content_block_delta', { index: 0, delta: 'tool' in say ? { type: 'input_json_delta', partial_json: JSON.stringify(say.input) } : { type: 'text_delta', text: say.text } });
      event('content_block_stop', { index: 0 });
      event('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
      event('message_stop', {});
      res.end();
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, tools: () => tools, asked: () => n, close: () => new Promise((ok) => { server.close(() => ok()); server.closeAllConnections(); }) };
}
/** What the made-up agent does: a folder that is no game yet, the right game, its `verify`, each tool the way was promised, and at the end a command left running. */
export function rehearsal(g: Go, run: string): (n: number) => Say {
  const right = join(run, '..', 'right'), sh = (command: string, more: object = {}): Say => ({ tool: 'Bash', input: { command, ...more } }), game = join(run, 'game');
  const page = PAGE && g.way === 'kiln';
  // A game nobody wrote this way beforehand (those of an exam are not to be): any other stands in. It tries the tools; what it scores says nothing.
  const pages = join(import.meta.dirname, '..', 'page'), own = join(pages, g.game);
  cpSync(page ? (existsSync(own) ? own : join(pages, 'snake')) : refDir(g.game, g.way), right, { recursive: true });
  const scene = readdirSync(right).find((f) => f.endsWith('.kiln')) ?? '', way: Record<string, Say[]> = {
    web: [sh('npm view three version && command -v chrome'), sh(`python3 -m http.server 8123 --directory ${game}`, { run_in_background: true }), sh('for i in 1 2 3 4 5 6 7 8 9 10; do curl -sf --noproxy "*" http://localhost:8123/ >/dev/null && exit 0; sleep 0.5; done; exit 1'),
      { tool: 'mcp__browser__browser_navigate', input: { url: 'http://localhost:8123/' } }, { tool: 'mcp__browser__browser_press_key', input: { key: 'Enter' } }, { tool: 'mcp__browser__browser_take_screenshot', input: {} }],
    godot: [sh(`godot --path ${game} --quit-after 30 && ls ${join(run, 'godot-docs/doc/classes/Node.xml')}`), { tool: 'mcp__godot__run_project', input: { projectPath: game } }, { tool: 'mcp__godot__take_screenshot', input: {} }, { tool: 'mcp__godot__stop_project', input: {} }],
    kiln: [sh(`kiln test ${game} && kiln look ${join(game, scene)} --tick 5 --out ${join(run, 'look.png')} && head -1 ${join(run, 'AGENTS.md')}`), { tool: 'mcp__kiln__kiln', input: { cmd: 'test', file: join('game', scene) } }, { tool: 'mcp__kiln__kiln', input: { cmd: 'look', file: join('game', scene), detail: 'full' } }],
  };
  // A game of one file: its tool writes `verify`, so that comes after it.
  if (page) { const steps = [sh('head -1 REQUEST.md; echo "not a game yet" > game/notes.txt'), sh(`sleep 4; rm game/notes.txt; cp -r ${right}/. game/`), { tool: 'mcp__kiln__game', input: { dir: 'game' } }, sh(`cd ${game} && ./verify`), sh('sleep 300', { run_in_background: true })]; return (n) => steps[n] ?? { text: 'Done.' }; }
  const all = [sh('head -1 REQUEST.md; echo "not a game yet" > game/notes.txt'), sh(`sleep 4; rm game/notes.txt; cp -r ${right}/. game/`), sh(`cd ${game} && ./verify`), ...way[g.way], sh('sleep 300', { run_in_background: true })];
  return (n) => all[n] ?? { text: 'Done.' };
}
/** The tools of a rehearsal that did not do what they should, in their words: a way with a broken tool would lose by our fault. */
export function failed(log: string): string[] {
  const name = new Map<string, string>(), out: string[] = [];
  if (existsSync(log)) for (const l of readFileSync(log, 'utf8').split('\n')) {
    let j: { type?: string; message?: { content?: { type: string; id?: string; name?: string; tool_use_id?: string; is_error?: boolean; content?: unknown }[] } } = {};
    try { j = JSON.parse(l); } catch { continue; }
    for (const c of Array.isArray(j.message?.content) ? j.message.content : []) {
      if (c.type === 'tool_use') name.set(c.id!, c.name!);
      if (c.type === 'tool_result' && (c.is_error || /^(E K\d|fail )/m.test(JSON.stringify(c.content)))) out.push(`${name.get(c.tool_use_id!)}: ${JSON.stringify(c.content).slice(0, 400)}`);
    }
  }
  return out;
}
/** The environment of a rehearsal: no key and no account, and the API is on this machine. */
export function shut(env: NodeJS.ProcessEnv, url: string, home: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(ANTHROPIC|CLAUDE)|_KEY$|_TOKEN$|SECRET/.test(k) || k === 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB' || k === 'CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS') out[k] = v;
  return { ...out, NO_PROXY: `${env.NO_PROXY ?? ''},127.0.0.1,localhost`, no_proxy: `${env.no_proxy ?? ''},127.0.0.1,localhost`, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'made-up', CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
}
