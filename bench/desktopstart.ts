// A `kiln desktop` game (its own launcher, over TCP) opened over and over: how often a file did not arrive, and what became of it.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stage } from '../src/desktop.ts';
import { launch } from '../src/chrome.ts';
import { Requests } from '../tests/site.ts';
const until = performance.now() + Number(process.argv[2] ?? 1) * 60000;
const src = mkdtempSync(join(tmpdir(), 'd-')), dir = mkdtempSync(join(tmpdir(), 'd-'));
writeFileSync(join(src, 'probe.kiln'), 'entity a\n  pos 0 0\n  box 1 1\n');
stage(join(src, 'probe.kiln'), dir);
const b = await launch(); let opened = 0, again = 0, lost = 0;
const start = async () => { const c = spawn(process.execPath, [fileURLToPath(new URL('../src/launcher.cjs', import.meta.url)), dir, '--serve']); let out = ''; c.stdout.on('data', (d) => (out += d)); while (!/http:\S+/.test(out)) await new Promise((r) => setTimeout(r, 10)); return { c, url: /http:\S+/.exec(out)![0] }; };
while (performance.now() < until) {
  // A new launcher for every opening, as a player starts it: no connection is there to be used again.
  const { c, url } = await start();
  for (let i = 0; i < 1; i++) {
    const rq = new Requests(), p = await b.open(`${url}?paused`, { width: 320, height: 200 }, { network: rq.network }); opened++;
    const look = `(async () => { for (let i = 0; i < 500 && !window.kiln && !document.getElementById('error')?.textContent; i++) await new Promise((r) => setTimeout(r, 20)); return { runs: !!window.kiln, type: performance.getEntriesByType('navigation')[0].type, says: document.getElementById('error')?.textContent }; })()`;
    let g: any; for (let t = 0; ; t++) { try { g = await p.eval(look); break; } catch (e) { if (t > 20) throw e; await new Promise((r) => setTimeout(r, 50)); } }
    if (g.type === 'reload') { again++; console.log(`AGAIN runs=${g.runs} ${JSON.stringify(rq.bad().filter((x) => !/favicon/.test(x)))}`); }
    if (!g.runs) { lost++; console.log(`LOST ${JSON.stringify(g)}`); }
    await p.close();
  }
  c.kill();
}
await b.close(); console.log(`ok desktopstart opened=${opened} again=${again} lost=${lost}`); process.exit(0);
