// `kiln mcp --page`: an MCP server over stdio with one tool, which makes a game of one file. Its description is all there is to read.
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { Eyes, go, write } from './go.ts';
import { GUIDE } from './guide.ts';

const TOOL = {
  name: 'game', description: GUIDE,
  inputSchema: { type: 'object', properties: { dir: { type: 'string' }, code: { type: 'string', description: 'all of game.js' }, edits: { type: 'array', description: 'each old text is there exactly once', items: { type: 'object', properties: { old: { type: 'string' }, new: { type: 'string' } }, required: ['old', 'new'] } } }, required: ['dir'] },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
};
export function server(): void {
  const eyes = new Eyes(), send = (m: unknown): void => { process.stdout.write(`${JSON.stringify(m)}\n`); };
  eyes.start();
  let queue = Promise.resolve();
  const input = createInterface({ input: process.stdin });
  input.on('line', (line) => {
    if (!line.trim()) return;
    let m: { id?: unknown; method?: string; params?: Record<string, unknown> };
    try { m = JSON.parse(line) as typeof m; } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }); return; }
    if (m.id === undefined) return;
    queue = queue.then(async () => {
      const answer = async (): Promise<unknown> => {
        if (m.method === 'initialize') return { protocolVersion: (m.params?.protocolVersion as string) ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'kiln', version: '0.1.0' } };
        if (m.method === 'ping') return {};
        if (m.method === 'tools/list') return { tools: [TOOL] };
        if (m.method !== 'tools/call' || m.params?.name !== 'game') throw new Error(`no such method or tool: ${m.method} ${String(m.params?.name ?? '')}`);
        const a = (m.params.arguments ?? {}) as { dir?: string; code?: string; edits?: { old: string; new: string }[] }, dir = resolve(a.dir ?? '.'), wrong = write(dir, a);
        if (wrong) return { content: [{ type: 'text', text: wrong }], isError: true };
        const r = await go(dir, { eyes });
        return { content: [{ type: 'text', text: r.text }, ...(r.image ? [{ type: 'image', data: r.image.toString('base64'), mimeType: 'image/png' }] : [])], isError: r.code === 2 };
      };
      try { send({ jsonrpc: '2.0', id: m.id, result: await answer() }); } catch (e) { send({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: (e as Error).message } }); }
    });
  });
  input.on('close', () => { void queue.then(() => eyes.end()).then(() => process.exit(0)); });
}
