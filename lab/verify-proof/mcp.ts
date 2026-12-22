// The same two steps for an agent that speaks MCP over stdio.   claude mcp add kiln-prove -- node lab/verify-proof/mcp.ts
import { createInterface } from 'node:readline';
import { HOW, promise, prove } from './hand.ts';

const inputSchema = { type: 'object', properties: { dir: { type: 'string', description: "the game's folder" } }, required: ['dir'] };
const TOOLS = [
  { name: 'how', description: 'How to write a promise for a Kiln game and have the engine prove it: the form of CHECKS.md, the cases, the three answers.', inputSchema: { type: 'object', properties: {} } },
  { name: 'promise', description: 'Tell what a game is to do (CHECKS.md in its folder) before writing the game. It is kept outside the folder.', inputSchema },
  { name: 'prove', description: 'Judge the game in a folder against its promise in 5 seconds, without a model: right, wrong (which line of the game, what was seen, a change with which every check holds) or unproved (which check is too loose, which rule has no check).', inputSchema },
];
createInterface({ input: process.stdin }).on('line', async (line) => {
  let q: { id?: unknown; method?: string; params?: { name?: string; protocolVersion?: string; arguments?: { dir?: unknown } } };
  try { q = JSON.parse(line); } catch { return; }
  if (q.id === undefined) return; // a notification
  const say = (r: object): void => void process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: q.id, ...r })}\n`), text = (t: string, isError = false): void => say({ result: { content: [{ type: 'text', text: t }], isError } });
  if (q.method === 'initialize') return say({ result: { protocolVersion: q.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'kiln-prove', version: '1' } } });
  if (q.method === 'ping') return say({ result: {} });
  if (q.method === 'tools/list') return say({ result: { tools: TOOLS } });
  const name = q.params?.name, dir = q.params?.arguments?.dir;
  if (q.method === 'tools/call' && name === 'how') return text(HOW);
  if (q.method === 'tools/call' && (name === 'promise' || name === 'prove') && typeof dir === 'string') {
    try { const r = name === 'promise' ? promise(dir) : await prove(dir); return text(r.text, r.code !== 0); } catch (e) { return text(`${(e as Error).message}\nunproved\n`, true); }
  }
  say({ error: { code: -32601, message: `no ${q.method}${name ? ` ${name}` : ''}` } });
});
