// The same for an agent that speaks MCP over stdio: one tool, `sentence`. It stays on, so a call costs
// no start of a process.   claude mcp add kiln-sentence -- node lab/sentence-make/mcp.ts
import { createInterface } from 'node:readline';
import { answer, answerGiven } from './answer.ts';
import type { Given } from './given.ts';

const TOOL = { name: 'sentence', description: 'Makes a playable Kiln game from one sentence (Korean or English), without a model: a folder, the meaning table, the words not understood, an input that wins and one that loses. Where words are left unread, call again with `given`: your rules for them; the engine checks and proves them.', inputSchema: { type: 'object', properties: { sentence: { type: 'string' }, out: { type: 'string', description: 'folder to write (default: a new temporary one)' }, given: { description: '"how" for the form, or an object: cells of the table (things, place, counts, rules, drop, read) and, when no word fits, code with its win and lose inputs' } }, required: ['sentence'] } };
createInterface({ input: process.stdin }).on('line', async (line) => {
  let q: { id?: unknown; method?: string; params?: { name?: string; protocolVersion?: string; arguments?: { sentence?: unknown; out?: unknown; given?: Given | 'how' } } };
  try { q = JSON.parse(line); } catch { return; }
  if (q.id === undefined) return; // a notification
  const say = (r: object): void => void process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: q.id, ...r })}\n`);
  if (q.method === 'initialize') return say({ result: { protocolVersion: q.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kiln-sentence', version: '1' } } });
  if (q.method === 'ping') return say({ result: {} });
  if (q.method === 'tools/list') return say({ result: { tools: [TOOL] } });
  if (q.method === 'tools/call' && q.params?.name === 'sentence' && typeof q.params.arguments?.sentence === 'string') {
    try { const { sentence, out, given } = q.params.arguments, to = typeof out === 'string' ? out : undefined, a = given ? await answerGiven(sentence, given, to) : answer(sentence, to); return say({ result: { content: [{ type: 'text', text: a.text }], isError: !a.ok } }); } catch (e) { return say({ result: { content: [{ type: 'text', text: `fail ${(e as Error).message}` }], isError: true } }); }
  }
  say({ error: { code: -32601, message: `no ${q.method}` } });
});
