// Rules 1 and 2 of docs/EDITIONS.md: each edition contains the one below it, and the same input gives the same state
// hash in every edition. Every example is built as its own smallest game (only the parts it uses) and under Standard
// (every part: the whole engine, `build --edition standard`); every proof demo is built so, and under Lite too (every
// Lite part). Each build replays its recorded input in Chrome to the hash headless gives: examples/HASHES for the
// examples, a headless run here for the demos (the same run scripts/hashes.ts makes). The examples are not played
// under Lite: it lies between the two that are, and the 38 more pages took 7 s. Without a browser it is skipped, as
// tests/browser.test.ts is.
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { needs } from '../scripts/gamesize.ts';
import { EVERY, build } from '../src/build.ts';
import { findChrome, launch } from '../src/chrome.ts';
import type { Browser } from '../src/chrome.ts';
import { command } from '../src/commands.ts';
import { loadMods } from '../src/load.ts';
import { GPU_SWITCHES } from '../src/look.ts';
import { loadBackend, physicsOf } from '../src/physics.ts';
import { run } from '../src/run.ts';
import type { Edition } from '../src/world.ts';

const at = (p: string): string => fileURLToPath(new URL(`../${p}`, import.meta.url));
const skip = findChrome() ? false : 'no Chrome or Edge on this machine';
// The Standard build carries the physics backend; CI installs it, a developer's machine may not have it.
const rapier = existsSync(at('backends/rapier/node_modules'));
let browser: Browser;
before(async () => { if (!skip) browser = await launch({ args: GPU_SWITCHES }); });
after(async () => { if (!skip) await browser.close(); });

/** One scene to play: the built folder, the scene it starts in, its recorded input, and the hash headless gives. */
interface Play { name: string; dir: string; scene: string; input: string | null; tick: number; hash: string }

// A host that serves each play under its own path, with the built folder's config.json naming that play's scene and
// input, so the scenes of one built game share the build.
async function host(plays: Play[]): Promise<{ url: (i: number) => string; close: () => void }> {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = createServer((req, res) => {
    const m = /^\/p(\d+)\/(.*)$/.exec(decodeURIComponent(new URL(req.url!, 'http://x').pathname));
    const p = m ? plays[Number(m[1])] : undefined;
    const path = (m?.[2] ?? '').replace(/\.\./g, '') || 'index.html';
    try {
      if (!p) throw new Error('no play');
      let body: string | Buffer;
      if (path === 'input') body = p.input ?? '';
      else if (path === 'config.json') body = JSON.stringify({ ...JSON.parse(readFileSync(join(p.dir, path), 'utf8')), scene: p.scene, input: p.input !== null });
      else body = readFileSync(join(p.dir, path));
      res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return { url: (i) => `http://127.0.0.1:${port}/p${i}/`, close: () => { server.close(); server.closeAllConnections(); } };
}

/** The game's folder built as its own smallest game, and under the editions asked for (Lite only for a Lite game). */
function builds(game: string, scene: string, edition: Edition, under: Edition[]): { label: string; dir: string; parts: string[] }[] {
  const out: { label: string; dir: string; parts: string[] }[] = [];
  for (const e of [undefined, ...under]) {
    if ((e === 'lite' && edition !== 'lite') || (e === 'standard' && !rapier)) continue;
    const dir = mkdtempSync(join(tmpdir(), 'kiln-edition-'));
    out.push({ label: e ?? 'own', dir, parts: build(join(game, scene), dir, { edition: e }).parts });
  }
  // Each edition contains the one below it: the game's parts are in Lite's, Lite's in Standard's, and Standard is every part.
  const [own, lite, standard] = [out[0], out.find((b) => b.label === 'lite'), out.find((b) => b.label === 'standard')];
  if (lite) assert.deepEqual(own.parts.filter((p) => !lite.parts.includes(p)), [], `${scene}: own parts not in Lite`);
  if (standard) assert.deepEqual([...new Set([...standard.parts, 'rigid'])].sort(), EVERY, `${scene}: Standard is not every part`);
  return out;
}

const editionOf = async (file: string): Promise<Edition> => (/ edition=standard( |$)/m.test((await command('check', { file })).text) ? 'standard' : 'lite');

test('edition: every example and demo scene reaches its headless hash built alone and under Standard, the demos under Lite too', { skip }, async () => {
  if (!rapier && process.env.CI) assert.fail('CI must have the physics backend (npm ci --prefix backends/rapier)');
  const t0 = performance.now();
  const plays: Play[] = [];
  const count = { own: 0, lite: 0, standard: 0 };
  // Each example with the files it names, as its own game (scripts/gamesize.ts `needs`), against examples/HASHES.
  for (const line of readFileSync(at('examples/HASHES'), 'utf8').trim().split('\n')) {
    const [, scene, tick, hash] = /^(\S+) tick=(\d+) hash=(\w+)/.exec(line)!;
    const text = readFileSync(at(`examples/${scene}`), 'utf8');
    if (physicsOf(text) && !rapier) continue;
    const game = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    for (const f of needs(scene)) copyFileSync(at(`examples/${f}`), join(game, f));
    const inputFile = at(`examples/${scene.replace(/\.kiln$/, '.input')}`);
    const input = existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : null;
    for (const b of builds(game, scene, await editionOf(join(game, scene)), ['standard'])) {
      plays.push({ name: `${scene} (${b.label}: ${b.parts.join(',') || 'no parts'})`, dir: b.dir, scene, input, tick: Number(tick), hash });
      count[b.label as keyof typeof count]++;
    }
  }
  // Each proof demo is one game: its folder built once per edition, each scene with its own input against a headless run.
  const demos = at('proof/demos');
  let demoScenes = 0;
  for (const demo of readdirSync(demos).sort()) {
    const game = mkdtempSync(join(tmpdir(), 'kiln-game-'));
    cpSync(join(demos, demo), game, { recursive: true });
    const scenes = readdirSync(game).filter((f) => f.endsWith('.kiln')).sort();
    if (scenes.some((s) => physicsOf(readFileSync(join(game, s), 'utf8'))) && !rapier) continue;
    const built = builds(game, scenes[0], await editionOf(game), ['lite', 'standard']);
    for (const scene of scenes) {
      const text = readFileSync(join(game, scene), 'utf8');
      const inputFile = join(game, scene.replace(/\.kiln$/, '.input'));
      const input = existsSync(inputFile) ? readFileSync(inputFile, 'utf8') : null;
      await loadBackend(physicsOf(text), join(game, scene), text);
      const r = run(text, { input: input ?? undefined, file: scene, mods: await loadMods(text, join(game, scene)) });
      demoScenes++;
      for (const b of built) {
        plays.push({ name: `${demo}/${scene} (${b.label}: ${b.parts.join(',') || 'no parts'})`, dir: b.dir, scene, input, tick: r.world.tick, hash: r.hash });
        count[b.label as keyof typeof count]++;
      }
    }
  }
  const built = performance.now();

  // Two pages at a time, so that the frame-time tests running beside this file keep their machine; a page is closed once it has answered.
  const site = await host(plays);
  const wrong: string[] = [];
  try {
    let next = 0;
    const worker = async (): Promise<void> => {
      for (let i = next++; i < plays.length; i = next++) {
        const p = plays[i];
        const page = await browser.open(`${site.url(i)}?paused&offscreen`, { width: 640, height: 400 });
        try {
          const got = await page.eval<string>(`(async () => { for (let i = 0; i < 1500 && !window.kiln; i++) await new Promise((r) => setTimeout(r, 20)); return kiln.runTo(${p.tick}); })()`);
          if (got !== p.hash) wrong.push(`${p.name}: ${got}, headless ${p.hash} at tick ${p.tick}`);
          if (page.errors().length) wrong.push(`${p.name}: ${page.errors().join(' | ')}`);
        } finally { await page.close(); }
      }
    };
    await Promise.all([worker(), worker()]);
  } finally { site.close(); }
  assert.deepEqual(wrong, []);
  // What was played, so a change that leaves examples out shows: 46 examples and 11 demo scenes on 2026-12-17.
  assert.ok(count.own >= 46 + 11 && demoScenes >= 11, JSON.stringify({ count, demoScenes }));
  if (rapier) assert.equal(count.standard, count.own);
  console.log(`edition run: ${plays.length} plays (${JSON.stringify(count)}), built in ${Math.round(built - t0)} ms, played in ${Math.round(performance.now() - built)} ms`);
});

test('edition: build --edition lite refuses a Standard game and says why; standard carries every part', async () => {
  const game = mkdtempSync(join(tmpdir(), 'kiln-game-'));
  for (const f of needs('tumble3d.kiln')) copyFileSync(at(`examples/${f}`), join(game, f));
  assert.throws(() => build(join(game, 'tumble3d.kiln'), mkdtempSync(join(tmpdir(), 'kiln-edition-')), { edition: 'lite' }), /^Error: tumble3d\.kiln needs Standard \(drawing standard: a glTF mesh .*physics standard: physics=rapier .*\); the edition is lite$/);
  const flat = mkdtempSync(join(tmpdir(), 'kiln-game-'));
  copyFileSync(at('examples/platformer.kiln'), join(flat, 'platformer.kiln'));
  const own = build(join(flat, 'platformer.kiln'), mkdtempSync(join(tmpdir(), 'kiln-edition-')));
  const lite = build(join(flat, 'platformer.kiln'), mkdtempSync(join(tmpdir(), 'kiln-edition-')), { edition: 'lite' });
  assert.deepEqual(own.parts, []);
  assert.ok(lite.parts.includes('3d') && lite.parts.includes('ui') && !lite.parts.includes('gltf') && !lite.parts.includes('rapier'), lite.parts.join(','));
  assert.ok(lite.engineBytes > own.engineBytes);
  if (rapier) {
    const standard = build(join(flat, 'platformer.kiln'), mkdtempSync(join(tmpdir(), 'kiln-edition-')), { edition: 'standard' });
    assert.deepEqual([...new Set([...standard.parts, 'rigid'])].sort(), EVERY);
  }
});
