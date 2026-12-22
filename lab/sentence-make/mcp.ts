// The same for an agent that speaks MCP over stdio: one tool, `sentence`. It stays on, so a call costs
// no start of a process.   claude mcp add kiln-sentence -- node lab/sentence-make/mcp.ts
import { createInterface } from 'node:readline';
import { answer } from './answer.ts';

const TOOL = { name: 'sentence', description: 'Makes a playable Kiln game from one sentence (Korean or English), without a model: a folder, the meaning table, the words not understood, an input that wins and one that loses.', inputSchema: { type: 'object', properties: { sentence: { type: 'string' }, out: { type: 'string', description: 'folder to write (default: a new temporary one)' } }, required: ['sentence'] } };
createInterface({ input: process.stdin }).on('line', (line) => {
  let q: { id?: unknown; method?: string; params?: { name?: string; protocolVersion?: string; arguments?: { sentence?: unknown; out?: unknown } } };
  try { q = JSON.parse(line); } catch { return; }
  if (q.id === undefined) return; // a notification
  const say = (r: object): void => void process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: q.id, ...r })}\n`);
  if (q.method === 'initialize') return say({ result: { protocolVersion: q.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kiln-sentence', version: '1' } } });
  if (q.method === 'ping') return say({ result: {} });
  if (q.method === 'tools/list') return say({ result: { tools: [TOOL] } });
  if (q.method === 'tools/call' && q.params?.name === 'sentence' && typeof q.params.arguments?.sentence === 'string') {
    try { const a = answer(q.params.arguments.sentence, typeof q.params.arguments.out === 'string' ? q.params.arguments.out : undefined); return say({ result: { content: [{ type: 'text', text: a.text }], isError: !a.ok } }); } catch (e) { return say({ result: { content: [{ type: 'text', text: `fail ${(e as Error).message}` }], isError: true } }); }
  }
  say({ error: { code: -32601, message: `no ${q.method}` } });
});
