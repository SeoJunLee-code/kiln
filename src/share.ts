// `kiln share`: a small game as a link that holds the whole game (web/link.ts), a bigger one as a folder to put on
// a static host. Nothing is uploaded: the link is printed, the folder is written here.
// `kiln share --player DIR` writes the page such links open, for the Kiln site (.github/workflows/pages.yml) or a
// site of one's own (`--site`).
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { FLAGS, LONGEST, MOST_BYTES, fragment, layout, nameOk, unpack } from '../web/link.ts';
import type { Packed } from '../web/link.ts';
import { ASSETS, LATER, MANIFEST, build, sidecars } from './build.ts';
import { squeeze } from './squeeze.ts';

/** The page of the Kiln site that opens a link. */
export const SITE = 'https://seojunlee-code.github.io/kiln/play/';
const WEB = fileURLToPath(new URL('../web/', import.meta.url));

/** The files a game is made of, from its first scene: what it names, and what the scenes and scripts it names name in turn. The rest of the folder is `left`. */
export function gameFiles(sceneFile: string): { files: string[]; left: string[] } {
  const dir = dirname(resolve(sceneFile)), first = basename(sceneFile);
  const all = readdirSync(dir).filter((f) => ASSETS.test(f) && !f.endsWith('.input') && f !== 'kiln.json' && statSync(join(dir, f)).isFile()).sort();
  const seen = new Set([first]), todo = [first];
  while (todo.length) {
    const text = readFileSync(join(dir, todo.pop()!), 'utf8');
    for (const f of all) {
      // Its whole name, not the end of a longer one: coin.wav in `win:coin.wav@0.5`, not in `goldcoin.wav`.
      if (seen.has(f) || !new RegExp(`(?<![\\w.-])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`).test(text)) continue;
      seen.add(f);
      if (/\.(kiln|ts)$/.test(f)) todo.push(f);
      if (/\.(gltf|glb)$/i.test(f)) for (const s of sidecars(readFileSync(join(dir, f))).files) if (existsSync(join(dir, s))) seen.add(s);
    }
  }
  return { files: [...seen], left: all.filter((f) => !seen.has(f)) };
}

export interface Link { url: string; length: number; packed: Packed; bytes: number; left: string[]; remote: string[]; why?: string }

/** The link for a game, whatever its length; `why` says why it cannot be used. */
export function shareLink(sceneFile: string, site = SITE): Link {
  const dir = dirname(resolve(sceneFile)), { files, left } = gameFiles(sceneFile);
  const temp = mkdtempSync(join(tmpdir(), 'kiln-share-'));
  try {
    for (const f of files) {
      mkdirSync(dirname(join(temp, 'in', f)), { recursive: true });
      copyFileSync(join(dir, f), join(temp, 'in', f));
    }
    // The build decides what a game's files are when published; the link takes them, not the engine.
    const b = build(join(temp, 'in', basename(sceneFile)), join(temp, 'out'), { asWritten: true });
    const cfg = JSON.parse(readFileSync(join(temp, 'out/config.json'), 'utf8'));
    const held = new Map<string, Uint8Array>();
    for (const w of [...new Set(b.written)].filter((w) => w.startsWith('game/')).sort()) {
      const name = w.slice(5);
      let data: Uint8Array = readFileSync(join(temp, 'out', w));
      // A script loses its comments, and names another script as the frame's import map does (web/shareframe.ts).
      if (name.endsWith('.js')) data = Buffer.from(squeeze(data.toString()).replace(/((?:from|import)\s*\(?\s*)(['"])\.\/([^'"]+\.js)\2/g, '$1$2game/$3$2'));
      held.set(name, data);
    }
    // A turned box that is met brings only src/turnbox.ts to a build, which leaves out what asks round.ts there. The page
    // of a link has the whole engine, which does ask it, so the link says to load it.
    // The page loads every part whatever the link says; one of before 2026-12-22, on a site of one's own, goes by it.
    cfg.round ||= cfg.turnbox;
    const packed: Packed = { scene: cfg.scene, flags: Object.fromEntries(FLAGS.map((k) => [k, !!cfg[k]])), files: held };
    const raw = layout(packed), url = `${site}#${fragment(deflateSync(raw, { level: 9 }))}`;
    const odd = [...held.keys()].filter((n) => !nameOk(n));
    const why = odd.length ? `a link cannot hold a file named so: ${odd.join(' ')}`
      : b.remote.length ? `it loads files from another site, which a game in a link may not: ${b.remote.join(' ')}`
      : url.length > LONGEST ? `the link would be ${url.length} characters, over ${LONGEST}`
      : raw.length > MOST_BYTES ? `its files are ${raw.length} bytes, over ${MOST_BYTES}` : undefined;
    return { url, length: url.length, packed, bytes: raw.length, left, remote: b.remote, ...(why ? { why } : {}) };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

/** Where a link of this length can be pasted whole (the limits: docs/SHARE.md). */
export const fits = (n: number): string => n <= 2000 ? 'fits any chat (Discord 2000, Telegram 4096)' : n <= 4096 ? 'fits Telegram (4096), not a Discord message (2000)' : 'too long for Discord and Telegram messages: use Slack, e-mail or a link on a page';

/** Rapier's module and its WebAssembly as `build` writes them, before their extensions. */
const DIST = 'backends/rapier/node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier';
/**
 * What a game asks of the engine beyond what every game does, by the names web/share.ts `needs` gives: the modules the
 * player would come to one after another (each a trip to the server). `start`: a physics backend, whose module is run
 * early, so that its WebAssembly (`wasm`, which the page fetches for the frame) is ready when the game asks.
 */
const NEEDS: Record<string, { modules: string[]; wasm?: string; glue?: string; start?: string }> = {
  '3d': { modules: ['web/view3', 'web/gpu', 'web/gl', 'web/arm'] }, gltf: { modules: ['web/gltf', 'web/meshopt'] }, sound: { modules: ['web/audio'] }, shapes: { modules: ['src/shapes'] },
  post: { modules: ['web/post'] }, env: { modules: ['web/sky'] }, cascade: { modules: ['web/cascade'] }, cluster: { modules: ['web/cluster'] }, cull: { modules: ['web/cull'] }, shade: { modules: ['web/shade'] },
  box2d: { modules: ['src/rigid', 'src/flat', 'backends/box2d/index'], wasm: 'backends/box2d/kbox2d-compat.wasm', start: 'backends/box2d/index' },
  box3d: { modules: ['src/rigid', 'src/flat', 'backends/box3d/index', 'backends/box3d/kbox3d-compat.mjs'], wasm: 'backends/box3d/kbox3d-compat.wasm', start: 'backends/box3d/index' },
  rapier: { modules: ['src/rigid', 'src/flat', 'backends/rapier/index'], wasm: `${DIST}.wasm`, glue: `${DIST}.mjs`, start: 'backends/rapier/index' },
};

/** `text` with the one place `what` matches changed; an engine that no longer has it is an error here, not in somebody's browser. */
const once = (text: string, what: RegExp, to: (...m: string[]) => string, name: string): string => {
  if (!what.test(text)) throw new Error(`${name} is no longer as src/share.ts expects (${what})`);
  return text.replace(what, to);
};

/** Write the page links open: index.html, the frame a game runs in, and the whole engine. */
export function sharePlayer(out: string): { files: number; bytes: number } {
  const temp = mkdtempSync(join(tmpdir(), 'kiln-share-'));
  try {
    writeFileSync(join(temp, 'none.kiln'), 'world hz=60\n');
    // Every part: which ones a link's game needs is known only when it is opened.
    // It opens a game of a link, not this one: which files that needs early the page finds out (`ahead: false`).
    const b = build(join(temp, 'none.kiln'), join(temp, 'out'), { edition: 'standard', ahead: false, live: true });
    const js = (f: string): string => stripTypeScriptTypes(readFileSync(join(WEB, f), 'utf8'));
    const made = new Map<string, string | Buffer>(b.written.filter((w) => w.startsWith('engine/')).map((w) => [w, readFileSync(join(temp, 'out', w))]));
    // The player asks the frame where a game script is (web/shareframe.ts `kilnAt`).
    made.set('engine/web/player.js', once(String(made.get('engine/web/player.js')), /await import\(url\)/, () => 'await import(kilnAt(url))', 'web/player.ts'));
    // Rapier's module and its WebAssembly (a file of its own since `build` takes it out of the module) are asked of the frame (web/shareframe.ts `rapier`).
    const module = [...made.keys()].find((f) => f.endsWith('/rapier.mjs'))!, R = 'engine/backends/rapier/index.js';
    made.set(module, once(String(made.get(module)), /new URL\("\.\/rapier\.wasm",import\.meta\.url\)/, () => 'kilnWasm()', 'src/build.ts outlined'));
    made.set(R, once(String(made.get(R)), /import RAPIER from\s*'@dimforge\/rapier3d-deterministic-compat';/, () => 'const RAPIER=(await import(await kilnRapier())).default;', 'backends/rapier/index.ts'));

    // What each part brings, with what its modules import: fetched all at once.
    const whole = (from: string[], without = new Set<string>()): string[] => {
      const seen = new Set<string>(), todo = [...from];
      while (todo.length) {
        const f = todo.pop()!;
        if (seen.has(f) || without.has(f)) continue;
        if (!made.has(f)) throw new Error(`the player page has no ${f}`);
        seen.add(f);
        for (const m of String(made.get(f)).matchAll(/(?:from|import)\s*'(\.\.?\/[^']+)'/g)) todo.push(posix.join(posix.dirname(f), m[1]));
      }
      return [...seen].sort();
    };
    const file = (f: string): string => `engine/${f}${/\.\w+$/.test(f) ? '' : '.js'}`, PLAYER = 'engine/web/player.js';
    const always = whole([PLAYER, ...[...String(made.get(PLAYER)).matchAll(/import\('(\.\.?\/[^']+)'\)/g)].map((m) => posix.join('engine/web', m[1])).filter((f) => f !== 'engine/src/shapes.js' && !LATER.has(f.replace(/^engine\/(.*)\.js$/, '$1.ts')))]);
    const needs = Object.fromEntries(Object.entries(NEEDS).map(([name, n]) => [name, { modules: whole(n.modules.map(file), new Set(always)), ...(n.start ? { start: file(n.start) } : {}), ...(n.glue ? { glue: file(n.glue), wasm: file(n.wasm!) } : {}) }]));

    // The page and the frame each hold their script: another file would be another trip.
    const wasms = Object.fromEntries(Object.entries(NEEDS).filter(([, n]) => n.wasm).map(([name, n]) => [name, file(n.wasm!)]));
    for (const f of Object.values(wasms)) if (!made.has(f)) throw new Error(`the player page has no ${f}`);
    const script = `const WASM=${JSON.stringify(wasms)};\n${squeeze(js('link.ts').replace(/^export /gm, '') + js('share.ts').replace(/^import .*$|^declare .*$/gm, ''))}`;
    const page = readFileSync(join(WEB, 'share.html'), 'utf8').replace('PAGE</script>', () => `${script}</script>`).replace('script-src SCRIPT', `script-src 'sha256-${createHash('sha256').update(script).digest('base64')}'`);
    const old = /<!-- The optional physics backend[^>]*-->\s*<script type="importmap">[^<]*<\/script>\s*<script type="module" src="engine\/web\/player\.js"><\/script>/;
    const frame = once(readFileSync(join(temp, 'out/index.html'), 'utf8'), old, () => `<script data-needs='${JSON.stringify(needs)}'>\n(() => {\n${squeeze(js('shareframe.ts'))}\n})();\n</script>`, 'web/index.html');
    made.set('index.html', page);
    made.set('frame.html', once(frame, /(?=<style>)/, () => always.map((f) => `<link rel="modulepreload" href="${f}">\n`).join(''), 'web/index.html'));
    if (/<\/script|<!--/.test(script)) throw new Error('web/share.ts holds what ends a script tag');
    for (const [rel, data] of made) {
      mkdirSync(dirname(join(out, rel)), { recursive: true });
      writeFileSync(join(out, rel), data);
    }
    return { files: made.size, bytes: [...made.values()].reduce((n, d) => n + Buffer.byteLength(d), 0) };
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

/** The link `share` was given instead of a game, if it was: a whole address, or a .txt file with one on a line of its own, as `kiln share GAME` prints it (a shell may not take 32,000 characters). */
export function linkIn(target: string | undefined): string | undefined {
  if (!target) return undefined;
  const text = /\.txt$/i.test(target) && existsSync(target) ? readFileSync(target, 'utf8').trim() : target;
  return /^https?:\/\/\S*#\S*$/m.exec(text)?.[0];
}

/**
 * The game in a link as a game folder, to check, change and share again with the ordinary commands. Nothing of it is
 * run. A link holds scripts as built (JavaScript, no comments): they are written as the .ts files the scenes name,
 * and name each other as `build` reads it (src/build.ts IMPORT).
 */
export async function openLink(argv: string[]): Promise<{ text: string; code: number }> {
  const link = linkIn(argv[0])!, out = argv[1] === '--out' && argv.length === 3 ? argv[2] : undefined;
  if (!out || out.startsWith('--')) return { text: 'E K002 share LINK takes --out DIR: the folder to write the game of the link to\n', code: 2 };
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length)) return { text: `E K004 share: '${out}' is there and is not an empty folder (hint: --out DIR)\n`, code: 2 };
  let game: Packed;
  try { game = await unpack(link.slice(link.indexOf('#'))); } catch (e) { return { text: `E K001 ${(e as Error).message}\n`, code: 2 }; }
  const put = (f: string, data: Uint8Array | string): void => { mkdirSync(dirname(join(out, f)), { recursive: true }); writeFileSync(join(out, f), data); };
  for (const [name, data] of game.files) {
    if (name.endsWith('.js')) put(name.replace(/\.js$/, '.ts'), Buffer.from(data).toString().replace(/(from|import)\s*(\(?)\s*(['"])(?:\.\/|game\/)([^'"]+)\.js\3/g, (_, word, paren, q, f) => `${word}${paren || ' '}'./${f}.ts'`));
    else put(name, data);
  }
  put('kiln.json', `${JSON.stringify({ start: game.scene })}\n`);
  const scripts = [...game.files.keys()].filter((n) => n.endsWith('.js')).length;
  return { text: `a stranger's game until you have read it: check, run and play run its scripts on this machine, outside the page's sandbox\nok share opened ${out} files=${game.files.size} scripts=${scripts} start=${game.scene} -- change it, then: kiln check ${out}, kiln share ${out}\n`, code: 0 };
}

/** The `share` command. */
export function shareCommand(argv: string[]): { text: string; code: number } {
  const o: Record<string, string> = {};
  let target: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--out' || k === '--site' || k === '--player') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) return { text: `E K002 ${k} needs a value\n`, code: 2 };
      o[k.slice(2)] = v;
    } else if (k.startsWith('--') || target !== undefined) return { text: `E K002 share takes SCENE|DIR, --out DIR, --site URL and --player DIR (not '${k}')\n`, code: 2 };
    else target = k;
  }
  if (o.player) {
    const p = sharePlayer(o.player);
    return { text: `ok share player files=${p.files} bytes=${p.bytes} out=${o.player} (serve it with Access-Control-Allow-Origin: *, as GitHub Pages does; then kiln share GAME --site ITS_ADDRESS)\n`, code: 0 };
  }
  if (!target) return { text: 'E K002 share needs SCENE|DIR\n', code: 2 };
  if (!target.endsWith('.kiln') || !existsSync(target)) return { text: `E K001 share: '${target.slice(0, 200)}' is not a scene, a game folder or a link\n`, code: 2 };
  let site = SITE;
  if (o.site) {
    try { const u = new URL(o.site); if (!/^https?:$/.test(u.protocol) || u.hash || u.search) throw 0; site = u.href; } catch { return { text: `E K002 --site must be the http(s) address of a player page, not '${o.site}'\n`, code: 2 }; }
  }
  const lines: string[] = [];
  let why = 'a folder was asked for (--out)';
  if (!o.out) {
    const l = shareLink(target, site);
    if (!l.why) {
      if (l.left.length) lines.push(`W K301 not in the link (no scene or script of the game names it): ${l.left.slice(0, 8).join(' ')}${l.left.length > 8 ? ` and ${l.left.length - 8} more` : ''}`);
      const text = [...l.packed.files].filter(([n]) => n.endsWith('.kiln') || n.endsWith('.js')).map(([, b]) => Buffer.from(b).toString()).join('\n');
      if (/^\s+save(\s|$)|['"`]save['"`]/m.test(text)) lines.push('W K301 save: a game in a link keeps nothing after its page closes (hint: --out DIR for a page that does)');
      lines.push(l.url, 'whoever opens it runs the game\'s scripts in a sandbox; anyone with the link has the whole game, and a link cannot be taken back',
        `ok share link chars=${l.length} of ${LONGEST} files=${l.packed.files.size} bytes=${l.bytes} -- ${fits(l.length)}`);
      return { text: lines.join('\n') + '\n', code: 0 };
    }
    why = l.why;
  }
  const name = basename(dirname(resolve(target))), out = o.out ?? `${name}-web`;
  // Its own earlier build it writes over; anything else there is somebody's.
  if (existsSync(out) && (!statSync(out).isDirectory() || (readdirSync(out).length && !existsSync(join(out, MANIFEST))))) return { text: `E K004 share: '${out}' is there and is not a Kiln build (hint: --out DIR)\n`, code: 2 };
  const b = build(target, out);
  if (b.skipped.length) lines.push(`W K301 not copied (not a game asset): ${b.skipped.join(' ')}`);
  if (b.remote.length) lines.push(`W K312 not carried (on another site; the game loads it from there): ${b.remote.join(' ')}`);
  lines.push(`no link: ${why}`, `the game is in ${out}, ready for any static host; nothing was uploaded. To publish it:`,
    `  GitHub Pages  put the contents of ${out} in a repository; Settings > Pages > Deploy from a branch; it is at https://USER.github.io/REPO/`,
    `  itch.io       kiln build ${target} --out ${name}.zip; new project, kind HTML, upload the zip, tick "This file will be played in the browser"`,
    `ok share folder files=${b.written.length} out=${out}`);
  return { text: lines.join('\n') + '\n', code: 0 };
}
