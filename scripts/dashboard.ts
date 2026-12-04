// A dashboard for the maintainer, on your own computer: the open pull requests with their CI
// state and the bot's labels, and buttons to approve a first-time fork's CI run, merge, or close.
//   node scripts/dashboard.ts [--repo owner/name] [--port 4173]
// It uses your own `gh` login (run `gh auth login` once). It listens on 127.0.0.1 only, and an
// action needs the random token written into the page, so another page in your browser (or
// another machine) cannot press the buttons. Nothing leaves your computer except calls to GitHub.
// Merging asks for green CI unless you ask to override. It never runs a pull request's code.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { gh, ghJson, ghList } from './ghlib.ts';

export type State = 'approve-ci' | 'read-code' | 'ready' | 'failing' | 'running' | 'draft';
/** Order on screen: what needs you first. */
export const ORDER: State[] = ['approve-ci', 'read-code', 'ready', 'failing', 'running', 'draft'];
export const ACTIONS = ['approve-ci', 'merge', 'merge-anyway', 'close'] as const;

export interface Checks {
  ok: number;
  failed: number;
  pending: number;
}

export function classify(i: { draft: boolean; labels: string[]; checks: Checks; awaitingApproval: number }): State {
  if (i.draft) return 'draft';
  if (i.awaitingApproval > 0) return 'approve-ci';
  if (i.checks.failed > 0) return 'failing';
  if (i.checks.pending > 0 || i.checks.ok === 0) return 'running';
  return i.labels.includes('needs-maintainer') ? 'read-code' : 'ready';
}

export function tally(runs: { status: string; conclusion: string | null }[]): Checks {
  const c: Checks = { ok: 0, failed: 0, pending: 0 };
  for (const r of runs) {
    if (r.status !== 'completed') c.pending++;
    else if (['success', 'neutral', 'skipped'].includes(r.conclusion ?? '')) c.ok++;
    else c.failed++;
  }
  return c;
}

/** owner/name from a git remote URL (https or ssh). */
export function parseRepo(url: string): string | null {
  const m = /(?:\/\/|@)github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Only the page's own address may talk to the server (stops DNS rebinding). */
export function hostAllowed(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

export interface Row {
  number: number;
  title: string;
  author: string;
  association: string;
  sha: string;
  state: State;
  labels: string[];
  checks: Checks;
  awaitingApproval: number;
  updated: string;
  url: string;
  mergeable: boolean;
}

function rows(repo: string): Row[] {
  const prs = ghList<any>(`repos/${repo}/pulls?state=open`, 30);
  const out: Row[] = [];
  for (const p of prs) {
    const sha = p.head.sha as string;
    const checks = tally(ghJson<any>(['api', `repos/${repo}/commits/${sha}/check-runs?per_page=100`]).check_runs ?? []);
    const waiting = (ghJson<any>(['api', `repos/${repo}/actions/runs?head_sha=${sha}&per_page=50`]).workflow_runs ?? []).filter(
      (r: any) => r.status === 'action_required' || r.conclusion === 'action_required',
    ).length;
    const labels = (p.labels ?? []).map((l: any) => l.name as string);
    const state = classify({ draft: !!p.draft, labels, checks, awaitingApproval: waiting });
    out.push({
      number: p.number,
      title: p.title,
      author: p.user.login,
      association: p.author_association,
      sha,
      state,
      labels,
      checks,
      awaitingApproval: waiting,
      updated: p.updated_at,
      url: p.html_url,
      mergeable: state === 'ready' || state === 'read-code',
    });
  }
  return out.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.updated.localeCompare(a.updated));
}

export function act(repo: string, number: number, action: (typeof ACTIONS)[number]): string {
  const p = ghJson<any>(['api', `repos/${repo}/pulls/${number}`]);
  if (p.state !== 'open') return 'already closed or merged';
  if (action === 'close') {
    gh(['api', '-X', 'PATCH', `repos/${repo}/pulls/${number}`, '-f', 'state=closed']);
    return 'closed';
  }
  if (action === 'approve-ci') {
    const runs = (ghJson<any>(['api', `repos/${repo}/actions/runs?head_sha=${p.head.sha}&per_page=50`]).workflow_runs ?? []).filter(
      (r: any) => r.status === 'action_required' || r.conclusion === 'action_required',
    );
    for (const r of runs) gh(['api', '-X', 'POST', `repos/${repo}/actions/runs/${r.id}/approve`]);
    return `approved ${runs.length} run(s)`;
  }
  // merge: the head must be the one you saw, and CI green unless you chose merge-anyway
  const checks = tally(ghJson<any>(['api', `repos/${repo}/commits/${p.head.sha}/check-runs?per_page=100`]).check_runs ?? []);
  if (p.draft) return 'refused: draft';
  if (action === 'merge' && (checks.failed > 0 || checks.pending > 0 || checks.ok === 0)) return 'refused: CI is not green (use merge anyway to override)';
  gh(['pr', 'merge', String(number), '--repo', repo, '--squash', '--match-head-commit', p.head.sha]);
  return 'merged';
}

const PAGE = (token: string, repo: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kiln: pull requests</title>
<style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:980px;margin:24px auto;padding:0 16px}
h1{font-size:1.3rem}.pr{border:1px solid #8884;border-radius:10px;padding:12px 14px;margin:10px 0}.top{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.tag{font-size:.75rem;padding:2px 8px;border-radius:99px;background:#8883}.approve-ci,.read-code{background:#d29b2a55}.ready{background:#2f7d4f55}.failing{background:#c2410c55}
button{margin:8px 6px 0 0;padding:5px 12px;border-radius:6px;border:1px solid #8886;background:transparent;color:inherit;cursor:pointer}button:hover{background:#8832}
.m{color:#888;font-size:.85rem}#msg{position:sticky;top:0;background:Canvas;padding:6px 0}</style>
<h1>Kiln: open pull requests <span class="m">${repo}</span></h1><div id="msg" class="m">loading…</div><div id="list"></div>
<script>
const TOKEN=${JSON.stringify(token)};
const WHY={'approve-ci':'first run from a fork waits for you','read-code':'CI green; touches files you must read','ready':'CI green, nothing flagged (you still decide)','failing':'CI failed','running':'CI running or not started','draft':'draft'};
function el(t,c,x){const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
async function post(number,action){if(action==='close'&&!confirm('Close #'+number+'?'))return;if(action==='merge-anyway'&&!confirm('CI is not green. Merge #'+number+' anyway?'))return;
 const r=await fetch('/api/action',{method:'POST',headers:{'content-type':'application/json','x-kiln-token':TOKEN},body:JSON.stringify({number,action})});
 document.getElementById('msg').textContent='#'+number+' '+action+': '+(await r.text());load()}
async function load(){const r=await fetch('/api/prs');const d=await r.json();const L=document.getElementById('list');L.replaceChildren();
 if(!d.length)L.append(el('p','m','No open pull requests.'));
 for(const p of d){const b=el('div','pr');const t=el('div','top');t.append(el('b','', '#'+p.number+' '+p.title));t.append(el('span','tag '+p.state,p.state));
  const a=el('a','m','open on GitHub');a.href=p.url;a.target='_blank';a.rel='noopener';t.append(a);b.append(t);
  b.append(el('div','m','by '+p.author+' ('+p.association.toLowerCase()+') · checks '+p.checks.ok+' ok, '+p.checks.failed+' failed, '+p.checks.pending+' running · '+WHY[p.state]+(p.labels.length?' · '+p.labels.join(', '):'')));
  const add=(l,act)=>{const x=el('button','',l);x.onclick=()=>post(p.number,act);b.append(x)};
  if(p.awaitingApproval)add('Approve CI run','approve-ci');
  if(p.mergeable)add('Merge (squash)','merge');else if(p.state==='failing'||p.state==='running')add('Merge anyway','merge-anyway');
  add('Close','close');L.append(b)}
 document.getElementById('msg').textContent='updated '+new Date().toLocaleTimeString()}
load();setInterval(load,60000);
</script>`;

function main(): void {
  const args = process.argv.slice(2);
  const arg = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
  const repo = arg('--repo') ?? parseRepo(execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' }));
  if (!repo) throw new Error('give --repo owner/name');
  const port = Number(arg('--port') ?? 4173);
  const token = randomBytes(24).toString('hex');
  const server = createServer((req, res) => {
    const deny = (code: number, why: string) => {
      res.writeHead(code, { 'content-type': 'text/plain' }).end(why);
    };
    if (!hostAllowed(req.headers.host, port)) return deny(403, 'bad host');
    try {
      if (req.method === 'GET' && req.url === '/') return void res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(PAGE(token, repo));
      if (req.method === 'GET' && req.url === '/api/prs') return void res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(rows(repo)));
      if (req.method === 'POST' && req.url === '/api/action') {
        if (req.headers['x-kiln-token'] !== token) return deny(403, 'bad token');
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 1000) req.destroy();
        });
        req.on('end', () => {
          try {
            const { number, action } = JSON.parse(body);
            if (!Number.isInteger(number) || number <= 0 || !(ACTIONS as readonly string[]).includes(action)) return deny(400, 'bad request');
            res.writeHead(200, { 'content-type': 'text/plain' }).end(act(repo, number, action));
          } catch (e) {
            deny(500, (e as Error).message.split('\n')[0]);
          }
        });
        return;
      }
      deny(404, 'not found');
    } catch (e) {
      deny(500, (e as Error).message.split('\n')[0]);
    }
  });
  server.listen(port, '127.0.0.1', () => console.log(`Kiln dashboard for ${repo}: http://127.0.0.1:${port}/  (Ctrl+C to stop)`));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
