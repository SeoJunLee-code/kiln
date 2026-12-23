// Real Safari and Firefox through each one's own WebDriver, without a package: for scripts/browsers.ts and scripts/pagebrowsers.ts.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { request } from 'node:http';

export const DRIVERS: Record<string, { cmd: string[]; caps: Record<string, unknown> }> = {
  safari: { cmd: ['safaridriver', '-p', '4460'], caps: { browserName: 'safari' } },
  firefox: { cmd: ['geckodriver', '--port', '4460'], caps: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'], prefs: { 'webgl.force-enabled': true, 'webgl.forbid-software': false } } } },
};
export type Ask = (method: string, path: string, body?: unknown) => Promise<any>;
/** The browser's driver, once it answers. `wait`: the longest a script in the page may take, in ms. */
export async function drive(which: { cmd: string[] }, wait: number): Promise<{ driver: ChildProcess; ask: Ask }> {
  const driver = spawn(which.cmd[0], which.cmd.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
  driver.on('error', (e) => { console.error(`${which.cmd[0]}: ${e.message}`); process.exit(2); });
  // (Not fetch: it asks again on a connection the driver has closed while the headless run took its time.)
  const ask: Ask = (method, path, body) => new Promise((ok, no) => {
    const text = body === undefined ? '' : JSON.stringify(body);
    const q = request({ port: 4460, host: '127.0.0.1', path, method, agent: false, timeout: wait + 30_000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, (r) => {
      let got = '';
      r.setEncoding('utf8').on('data', (d: string) => { got += d; }).on('end', () => {
        try { const { value } = JSON.parse(got); if (r.statusCode === 200) ok(value); else no(new Error(`${method} ${path}: ${value?.error}: ${value?.message}`)); } catch (e) { no(e); }
      });
    });
    q.on('error', no).on('timeout', () => q.destroy(new Error(`${method} ${path}: no answer`)));
    q.end(text);
  });
  for (let i = 0; ; i++) {
    if (await ask('GET', '/status').then((v) => v.ready !== false, () => false)) break;
    if (i > 100) { console.error(`${which.cmd[0]} does not answer`); driver.kill(); process.exit(2); }
    await new Promise((r) => setTimeout(r, 200));
  }
  return { driver, ask };
}
