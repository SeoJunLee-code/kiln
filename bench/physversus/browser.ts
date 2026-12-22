// Browser against browser: the whole tick of a heap falling, in Chromium. Kiln as `kiln build` ships it, Godot as its official web
// template exports it. The rules are in docs/PHYS-VERSUS-2026-12-22.ko.md, 1.5, written before anything was measured.
//   node bench/physversus/browser.ts [--runs 5] [--scenes flat1000,chains800/2,...] [--pages plain,isolated] [--layers] [--out FILE.jsonl]
// NAME/2 is a scene in 2D (as every flat... is). --layers: beside the tick of the game also the physics alone, as speed.ts --layers has it.
// plain: a page with no special headers (Kiln on one thread, Godot exported without threads). isolated: with COOP and COEP (Kiln's 2D
// on 4 threads, its 3D on the 1 it ships with; Godot exported with threads, 4 workers).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../../src/chrome.ts';
import { textOf } from './kiln.ts';
import { dynamics, plain, sceneOf } from './scenes.ts';

const opt = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const here = fileURLToPath(new URL('.', import.meta.url)), root = `${here}../../`, deps = `${here}.deps`, site = `${deps}/web`, STEPS = 6; // ticks to a frame of Godot's
interface Out { ms: number[]; awake: number[]; end: number[] }

function buildKiln(id: string, flat: boolean): string {
  const backend = flat ? 'box2d' : 'box3d', dir = `${site}/kiln-${id}-${backend}`, src = `${site}/src-${id}-${backend}`, text = textOf(sceneOf(id), backend);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(src, { recursive: true });
  writeFileSync(`${src}/${id}.kiln`, text);
  execFileSync(process.execPath, [`${root}src/cli.ts`, 'build', `${src}/${id}.kiln`, '--out', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
  const s = sceneOf(id), names = dynamics(s).map((b) => b.name);
  writeFileSync(`${dir}/time.html`, `<!doctype html><meta charset="utf-8"><script type="module">
const [{ parseScene }, { step }, { loadBackend }] = await Promise.all(['scene', 'sim', 'physics'].map((f) => import('./engine/src/' + f + '.js')));
const text = ${JSON.stringify(text)}, names = ${JSON.stringify(names)}, ms = [], awake = [], alone = location.search === '?alone';
await loadBackend('${backend}', '${id}.kiln', text);
const w = parseScene(text).world, ids = names.map((n) => w.ids.get(n)), rest = () => new Promise((r) => requestAnimationFrame(r));
let own = 0;
for (let t = 0; t < ${s.ticks}; t++) {
  if (t % ${STEPS} === 0) await rest(); // as many ticks to a frame as Godot takes
  if (alone && t === 1) { const b = w.link.world, go = b.step.bind(b); b.step = () => { const s0 = performance.now(); go(); own = performance.now() - s0; }; }
  const t0 = performance.now(); step(w); const all = performance.now() - t0; ms.push(alone && t ? own : all);
  awake.push(ids.reduce((a, id) => a + (w.link.world.asleep(id) ? 0 : 1), 0));
}
window.physversus = JSON.stringify({ ms, awake, end: ids.flatMap((id) => { const p = w.get(id, 'pos'); return [p.x / 65536 + 0.5, -(p.y / 65536 + 0.5)]; }) });
</script>`);
  return `kiln-${id}-${backend}/time.html`;
}
function buildGodot(id: string, engine: string, rate: number, threads: boolean, bare = false): string {
  const name = `godot-${id}-${engine}-${rate}-${threads ? 'threads' : 'one'}${bare ? '-server' : ''}`, src = `${site}/src-${name}`, dir = `${site}/${name}`, tpl = `${deps}/godot/templates/${threads ? 'web_release' : 'web_nothreads_release'}.zip`;
  rmSync(dir, { recursive: true, force: true }); mkdirSync(src, { recursive: true }); mkdirSync(dir, { recursive: true });
  // The page waits for the screen between frames, so each frame is made to be ${STEPS} ticks long: only a tick between two frames has the wait in it.
  writeFileSync(`${src}/project.godot`, `config_version=5\n\n[application]\n\nconfig/name="physversus"\nrun/main_scene="res://main.tscn"\n\n[physics]\n\ncommon/physics_ticks_per_second=${rate}\ncommon/max_physics_steps_per_frame=${(STEPS * rate) / 60 + 1}\n${engine === 'flat' ? '' : '3d/physics_engine="Jolt Physics"\n'}\n[rendering]\n\nrenderer/rendering_method="gl_compatibility"\n${threads ? '\n[threading]\n\nworker_pool/max_threads=4\nworker_pool/max_threads.web=4\n' : ''}`);
  writeFileSync(`${src}/main.tscn`, '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://godot.gd" id="1"]\n\n[node name="Main" type="Node"]\nscript = ExtResource("1")\n');
  writeFileSync(`${src}/godot.gd`, readFileSync(`${here}godot.gd`));
  writeFileSync(`${src}/scene.txt`, plain(sceneOf(id))); writeFileSync(`${src}/args.txt`, `res://scene.txt - ${engine === 'flat' ? 2 : 3} time${bare ? ' server' : ''}`);
  writeFileSync(`${src}/export_presets.cfg`, `[preset.0]\n\nname="Web"\nplatform="Web"\nrunnable=true\nexport_filter="all_resources"\ninclude_filter="*.txt"\nexport_path=""\n\n[preset.0.options]\n\ncustom_template/release="${tpl}"\nvariant/thread_support=${threads}\n${threads ? 'threads/godot_pool_size=4\n' : ''}`);
  const p = spawnSync(`${deps}/godot/Godot_v4.8-stable_linux.x86_64`, ['--headless', '--path', src, '--export-release', 'Web', `${dir}/index.html`], { encoding: 'utf8', timeout: 120000 });
  if (!existsSync(`${dir}/index.wasm`)) throw new Error(`${name}: not exported\n${p.stdout}${p.stderr}`);
  const html = readFileSync(`${dir}/index.html`, 'utf8'), with6 = html.replace(/"args":\[\]/, `"args":["--fixed-fps","${60 / STEPS}"]`);
  if (html === with6) throw new Error(`${name}: no args in its page`);
  writeFileSync(`${dir}/index.html`, with6);
  return `${name}/index.html`;
}
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' };
let isolated = false;
const server = createServer((req, res) => {
  const file = join(site, new URL(req.url!, 'http://x').pathname);
  if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', ...(isolated ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' } : {}) }).end(readFileSync(file));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
async function run(path: string, stride: number): Promise<Out> {
  const browser = await launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.open(base + path);
    for (let i = 0; i < 6000; i++) {
      const got = await page.eval<string>('window.physversus || ""');
      if (got) {
        if (await page.eval<boolean>('crossOriginIsolated') !== isolated) throw new Error('the page is not isolated as asked');
        if (got[0] === '{') return JSON.parse(got);
        const [ms, awake, end] = got.trim().split('\n').map((l) => l.trim().split(' ').map(Number)) as [number[], number[], number[]];
        return { ms, awake, end: end.flatMap((_, i) => (i % stride === 0 ? [end[i], end[i + 1]] : [])) };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`${path}: nothing in 10 min ${page.errors().join('\n')}`);
  } finally { await browser.close(); }
}
const runs = Number(opt('runs', '5')), lines: string[] = [], f = (x: number): string => x.toPrecision(3);
const mid = (xs: number[]): string => { const a = [...xs].sort((x, y) => x - y); return `${f(a[a.length >> 1])} (${f(a[0])}-${f(a[a.length - 1])})`; };
console.log('| scene | page | side | ticks compared | p95 ms | slowest ms | nothing left out: p95 ms | fewest awake |\n|---|---|---|---:|---:|---:|---:|---:|');
for (const [id, dim] of opt('scenes', 'flat1000,flat5000,heap1000,heap4800').split(',').map((x) => x.split('/'))) for (const kind of opt('pages', 'plain,isolated').split(',')) {
  isolated = kind === 'isolated';
  const s = sceneOf(id), flat = dim === '2' || id.startsWith('flat'), count = dynamics(s).length, engine = flat ? 'flat' : 'jolt', name = flat ? 'Godot 2D' : 'Godot Jolt';
  const sides: [string, string][] = [[flat ? 'Kiln 2D' : 'Kiln 3D', buildKiln(id, flat)], [`${name} default`, buildGodot(id, engine, 60, isolated)], [`${name} recommended`, buildGodot(id, engine, 240, isolated)]];
  if (process.argv.includes('--layers')) sides.push([`Kiln ${flat ? '2D' : '3D'}, physics alone`, `${sides[0][1]}?alone`], ...[60, 240].map((r): [string, string] => [`${name} ${r === 60 ? 'default' : 'recommended'}, physics alone`, buildGodot(id, engine, r, isolated, true)]));
  const got: Out[][] = sides.map(() => []);
  for (let r = 0; r < runs; r++) for (let k = 0; k < sides.length; k++) {
    const i = (k + r) % sides.length, o = await run(sides[i][1], 13);
    if (o.ms.length !== s.ticks || o.awake.length !== s.ticks || o.end.length !== 2 * count || o.end.some((x) => !Number.isFinite(x))) throw new Error(`${id} on ${sides[i][0]}: not a whole run`);
    const up = o.ms.filter((_, t) => o.awake[t] === count); // (asleep, a tick may well read 0)
    if (up.filter((x) => x === 0).length > up.length / 2) throw new Error(`${id} on ${sides[i][0]}: most ticks took no time`);
    got[i].push(o);
  }
  const until = Math.min(...got.flat().map((o) => { const t = o.awake.findIndex((n) => n < count); return t < 0 ? s.ticks : t; }));
  // Out on every side: the first tick, and each tick that has the wait between two frames in it on any (godot.gd gives those below 0).
  const waited = new Set(got.flat().flatMap((o) => o.ms.flatMap((x, t) => (x < 0 ? [t] : []))));
  const kept = (ms: number[]): number[] => ms.filter((_, t) => t > 0 && t < until && !waited.has(t)).sort((a, b) => a - b);
  got.forEach((g, i) => {
    const rows = g.map((o, n) => { const a = kept(o.ms), whole = o.ms.slice(1, until).map(Math.abs).sort((x, y) => x - y); return { scene: id, page: kind, side: sides[i][0], run: n, ticks: a.length, p95: a[Math.ceil(0.95 * a.length) - 1], max: a[a.length - 1], whole: whole[Math.ceil(0.95 * whole.length) - 1], awake: Math.min(...o.awake), ms: o.ms.map((x) => +x.toFixed(3)) }; });
    lines.push(...rows.map((x) => JSON.stringify(x)));
    console.log(`| ${id} | ${kind} | ${sides[i][0]} | ${rows[0].ticks} | ${mid(rows.map((x) => x.p95))} | ${mid(rows.map((x) => x.max))} | ${mid(rows.map((x) => x.whole))} | ${Math.min(...rows.map((x) => x.awake))} of ${count} |`);
  });
  if (opt('out', '')) writeFileSync(opt('out', ''), lines.join('\n') + '\n'); // after each scene, so what is measured is kept
}
server.close(); process.exit(0);
