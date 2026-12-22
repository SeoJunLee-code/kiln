import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { absoluteLinks, changelogSection, draft, notes, parseSums, releaseZips, sameZips, unused } from '../scripts/release.ts';

const root = new URL('../', import.meta.url);
const read = (f: string): string => readFileSync(new URL(f, root), 'utf8').replaceAll('\r\n', '\n');
const SHA = 'a'.repeat(40);

test('the notes: the version section, what was written after it, and links at the commit', () => {
  const log = '# Changelog\n\n## Unreleased\n\n- new ([led](docs/L.md))\n\n## v0.1.0 — 2026-12-18\n\nfirst\n\n## v0.1.01\n\nother\n';
  assert.equal(changelogSection(log, 'v0.1.0'), 'first');
  assert.equal(changelogSection(log, 'v0.2.0'), undefined);
  const n = notes(log, '0.1.0', 'o/r', SHA);
  assert.ok(n.includes(`- new ([led](https://github.com/o/r/blob/${SHA}/docs/L.md))`));
  assert.ok(n.indexOf('- new') < n.indexOf('\nfirst'));
  assert.match(n, /not signed/);
  for (const z of releaseZips('0.1.0')) assert.ok(n.includes(`\`${z}\``), z);
  assert.ok(!notes(log.replace(/- new.*\n/, ''), '0.1.0', 'o/r', SHA).includes('Written after'));
  assert.throws(() => notes(log, '0.2.0', 'o/r', SHA), /no "## v0\.2\.0"/);
  assert.equal(absoluteLinks('[a](https://x.y) [b](#c) [d](./e.md#f)', 'o/r', 'S'), '[a](https://x.y) [b](#c) [d](https://github.com/o/r/blob/S/e.md#f)');
});

test("this checkout's changelog has notes for package.json's version, short enough for GitHub", () => {
  const n = notes(read('CHANGELOG.md'), JSON.parse(read('package.json')).version, 'o/r', SHA);
  assert.ok(n.length < 125000, String(n.length));
  assert.ok(!/\]\((?!https?:|#)/.test(n), 'a relative link is left');
});

test('the sums and the set of zips are exact', () => {
  assert.equal(releaseZips('0.1.0').length, 6);
  assert.throws(() => parseSums('abc  x.zip\n'), /not a SHA-256 line/);
  assert.throws(() => parseSums(`${'0'.repeat(64)}  a.zip\n`.repeat(2)), /twice/);
  assert.throws(() => sameZips(releaseZips('0.1.0').slice(1), '0.1.0'), /missing kiln-0\.1\.0-linux-x64\.zip/);
  assert.throws(() => sameZips([...releaseZips('0.1.0'), 'x.zip'], '0.1.0'), /unexpected x\.zip/);
});

/** As much of GitHub's releases API as `draft` uses, with a fault to inject. */
async function github(opts: { releases?: { tag_name: string; draft: boolean }[]; tag?: boolean; failUpload?: string; corrupt?: string; status?: number } = {}): Promise<{ api: { api: string; token: string }; calls: string[]; made: any[]; assets: Map<string, Buffer>; server: Server }> {
  const calls: string[] = [], made: any[] = [], assets = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d) => parts.push(d));
    req.on('end', () => {
      const body = Buffer.concat(parts), url = new URL(req.url!, 'http://x'), base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const say = (status: number, json?: unknown): void => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(json === undefined ? '' : JSON.stringify(json)); };
      calls.push(`${req.method} ${url.pathname}`);
      if (opts.status) return say(opts.status, { message: 'no' });
      if (url.pathname.includes('/releases/tags/')) return opts.releases?.some((r) => !r.draft) ? say(200, {}) : say(404, {});
      if (url.pathname.includes('/git/ref/tags/')) return opts.tag ? say(200, {}) : say(404, {});
      if (req.method === 'GET' && url.pathname.endsWith('/releases')) return say(200, (opts.releases ?? []).map((r) => ({ ...r, html_url: 'page' })));
      if (req.method === 'POST' && url.pathname.endsWith('/releases')) { made.push(JSON.parse(body.toString())); return say(201, { id: 7, html_url: 'https://page', upload_url: `${base}/up{?name,label}` }); }
      if (req.method === 'DELETE') return say(204);
      const name = url.searchParams.get('name') ?? '';
      if (req.method === 'POST' && url.pathname === '/up') {
        if (name === opts.failUpload) return say(502, { message: 'bad gateway' });
        assets.set(name, body);
        return say(201, { url: `${base}/asset?name=${name}` });
      }
      if (url.pathname === '/asset') { res.writeHead(200); return void res.end(name === opts.corrupt ? Buffer.from('other') : assets.get(name)); }
      say(500, {});
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return { api: { api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: 't' }, calls, made, assets, server };
}

function files(): { dir: string; texts: string; top: string } {
  const top = mkdtempSync(join(tmpdir(), 'kiln-release-')), dir = join(top, 'zips'), texts = join(top, 'texts');
  mkdirSync(dir); mkdirSync(texts);
  let sums = '';
  for (const z of releaseZips('0.1.0')) { writeFileSync(join(dir, z), `zip ${z}`); sums += `${createHash('sha256').update(`zip ${z}`).digest('hex')}  ${z}\n`; }
  writeFileSync(join(texts, 'SHA256SUMS.txt'), sums);
  writeFileSync(join(texts, 'notes.md'), 'notes');
  return { dir, texts, top };
}

test('draft: six zips and their sums on a draft at the commit; any failure leaves none', async () => {
  const f = files(), rel = { version: '0.1.0', commit: SHA, dir: f.dir, texts: f.texts };
  const run = async (opts: Parameters<typeof github>[0], check: (g: Awaited<ReturnType<typeof github>>, go: () => Promise<string>) => Promise<void>): Promise<void> => {
    const g = await github(opts);
    try { await check(g, () => draft(g.api, 'o/r', rel)); } finally { g.server.closeAllConnections(); g.server.close(); }
  };
  try {
    await run({}, async (g, go) => {
      assert.equal(await go(), 'https://page');
      assert.deepEqual(g.made, [{ tag_name: 'v0.1.0', target_commitish: SHA, name: 'Kiln v0.1.0', body: 'notes', draft: true, prerelease: false }]);
      assert.deepEqual([...g.assets.keys()], [...releaseZips('0.1.0'), 'SHA256SUMS.txt']);
      assert.ok(!g.calls.some((c) => /^(DELETE|PATCH|PUT)/.test(c)));
    });
    for (const fault of [{ failUpload: releaseZips('0.1.0')[3] }, { corrupt: releaseZips('0.1.0')[2] }]) {
      await run(fault, async (g, go) => {
        await assert.rejects(go, /the draft was deleted/);
        assert.equal(g.calls.at(-1), 'DELETE /repos/o/r/releases/7');
      });
    }
    // What was there before is neither replaced nor deleted, and "no access" is not "not there".
    for (const [opts, why] of [[{ releases: [{ tag_name: 'v0.1.0', draft: false }] }, /already a release/], [{ releases: [{ tag_name: 'v0.1.0', draft: true }] }, /already a draft/], [{ tag: true }, /already a git tag/], [{ status: 403 }, /403/]] as const) {
      await run(opts as Parameters<typeof github>[0], async (g, go) => {
        await assert.rejects(go, why);
        await assert.rejects(unused(g.api, 'o/r', 'v0.1.0'), why);
        assert.ok(g.calls.every((c) => c.startsWith('GET')));
      });
    }
    writeFileSync(join(f.dir, releaseZips('0.1.0')[0]), 'built again');
    await run({}, async (g, go) => { await assert.rejects(go, /not the zip that was checked/); assert.deepEqual(g.calls, []); });
  } finally { rmSync(f.top, { recursive: true, force: true }); }
});

test('release.yml runs by hand only, and only its last job may write', () => {
  const y = read('.github/workflows/release.yml');
  const on = /^on:\n((?: .*\n|\n)+)/m.exec(y)![1];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]), ['workflow_dispatch']);
  assert.match(y, /^permissions:\n {2}contents: read\n/m);
  const jobs = y.slice(y.indexOf('\njobs:\n')).split(/^ {2}(?=\w+:\n)/m).slice(1);
  assert.deepEqual(jobs.map((j) => j.split(':')[0]), ['plan', 'bundle', 'texts', 'draft']);
  assert.deepEqual(jobs.filter((j) => /: write/.test(j)).map((j) => j.split(':')[0]), ['draft']);
  assert.match(jobs[3], /if: \$\{\{ !inputs\.dry && .*refs\/heads\/main/);
  assert.match(jobs[3], /needs: \[plan, bundle, texts\]/);
  // An input reaches a shell through the environment only.
  assert.ok(!/run:[^\n]*\$\{\{/.test(y));
});
