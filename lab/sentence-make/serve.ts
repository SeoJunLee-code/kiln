// The running Kiln that takes sentences: the window at / and, for an agent, POST /make.
//   node lab/sentence-make/serve.ts [--port 4790]
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { answer, answerGiven } from './answer.ts';
import type { Given } from './given.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), made = new Map<string, string>();
export function serve(port = 4790): Promise<Server> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname, send = (code: number, type: string, body: string | Buffer): void => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    if (req.method === 'POST' && path === '/make') {
      let body = ''; req.on('data', (c) => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', async () => { try { const q = JSON.parse(body) as { sentence?: unknown; out?: unknown; given?: Given | 'how' }; if (typeof q.sentence !== 'string') return send(400, 'text/plain; charset=utf-8', 'fail: {"sentence": "...", "out": "DIR"}\n'); const to = typeof q.out === 'string' ? q.out : undefined, a = q.given ? await answerGiven(q.sentence, q.given, to) : answer(q.sentence, to); send(200, 'text/plain; charset=utf-8', a.text); } catch (e) { send(500, 'text/plain; charset=utf-8', `fail ${(e as Error).message}\n`); } });
      return;
    }
    if (path === '/') return send(200, 'text/html; charset=utf-8', readFileSync(join(ROOT, 'lab/sentence-make/page.html')));
    const file = normalize(path).replace(/^[/\\]+/, '');
    if (!/^(src|lab[/\\]sentence-make)[/\\][\w./\\-]+\.(ts|json)$/.test(file) || file.includes('..')) return send(404, 'text/plain', 'not here');
    try {
      if (file.endsWith('.json')) return send(200, 'application/json', readFileSync(join(ROOT, file)));
      if (!made.has(file)) made.set(file, stripTypeScriptTypes(readFileSync(join(ROOT, file), 'utf8')));
      send(200, 'text/javascript; charset=utf-8', made.get(file)!);
    } catch { send(404, 'text/plain', 'not here'); }
  });
  return new Promise((done, fail) => { server.on('error', fail); server.listen(port, '127.0.0.1', () => done(server)); });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--port'), port = i > 0 ? +process.argv[i + 1] : 4790;
  await serve(port);
  console.log(`ok http://127.0.0.1:${port}/ (POST /make {"sentence", "out"})`);
}
