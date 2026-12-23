import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { stripTypeScriptTypes } from 'node:module';
import { basename, dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { GLTFX } from '../web/gltf.ts';
import { lodOf } from './lod.ts';
import { vramOf } from './vram.ts';
import { physicsOf } from './physics.ts';
import { squeeze } from './squeeze.ts';
import { lowest, needs, why } from './edition.ts';
import { fmtDiag, KilnFail, parseScene } from './scene.ts';
import { packed } from './shader.ts';
import { compile } from './shadertext.ts';
import type { Edition } from './world.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** The files made from a model file (`sky lod`, `sky vram`), by their extension after the model's name: `play` serves them, `build` writes them. */
export const SIDE: Record<string, (file: string) => Uint8Array> = { lod: lodOf, bc: (f) => vramOf(f, 'bc'), etc2: (f) => vramOf(f, 'etc2') };
/** What a game folder may contribute to a build. Anything else (dotfiles, notes, keys) stays out of the published folder. */
export const ASSETS = /^[^.][^/\\]*\.(kiln|input|ts|svg|png|jpe?g|webp|gif|obj|gltf|glb|gdshader|bin|json|mp3|ogg|wav|txt|ttf|otf|woff2?)$/i;

/** How long `build` waits for a scene's scripts to load in a process of their own (ms) before it guesses. */
export const SCRIPT_MS = 30_000;

/**
 * The physics backend each scene runs on, as the game will ask with its scripts loaded (run, test, and a page that has
 * not had one written in). A scene with rigid bodies, no `physics=` and scripts (`use`) is asked in a process of its own
 * per scene that loads its scripts first (src/backendof.ts): a script can define a component the scene uses, add a field
 * to rigid or vel, or change what pos defaults to, and each changes what the scene is. Other scenes are asked here. Only
 * when the scripts do not load, or give no answer within `ms`, does the build guess from the scene without them, and
 * says so (W K302). `build` writes the answer into the built scene (`stamp`), so the page never chooses again.
 */
export function backendsOf(gameDir: string, scenes: string[], warnings: string[], ms = SCRIPT_MS): string[] {
  const ext = import.meta.url.slice(import.meta.url.lastIndexOf('.'));
  const child = fileURLToPath(new URL(`./backendof${ext}`, import.meta.url));
  let temp: string | undefined;
  try {
    return scenes.map((f) => {
      const text = readFileSync(join(gameDir, f), 'utf8');
      if (!/^\s+rigid(\s|$)/m.test(text) || /^world\b.*\sphysics=/m.test(text) || !/^use\s+\S+\s*$/m.test(text)) return physicsOf(text);
      temp ??= mkdtempSync(join(tmpdir(), 'kiln-backendof-'));
      const answer = join(temp, `${scenes.indexOf(f)}.json`);
      // The scripts' own output (console.log) goes nowhere: the answer comes back in a file.
      const r = spawnSync(process.execPath, [child, join(gameDir, f), answer], { stdio: 'ignore', timeout: ms, windowsHide: true });
      let why: string;
      if (r.error && (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') why = `they gave no answer within ${ms / 1000} s`;
      else if (!existsSync(answer)) why = r.error ? r.error.message : `loading them ended with ${r.signal ?? `exit code ${r.status}`} and no answer`;
      else {
        const said = JSON.parse(readFileSync(answer, 'utf8')) as { physics?: string; error?: string };
        if (said.physics !== undefined) return said.physics;
        why = `they did not load: ${said.error}`;
      }
      const guess = physicsOf(text);
      warnings.push(`W K302 ${f}: its physics backend is guessed from the scene without its scripts, as ${guess || 'none'}, because ${why} (hint: name it on the world line, physics=box2d or physics=box3d)`);
      return guess;
    });
  } finally {
    if (temp) rmSync(temp, { recursive: true, force: true });
  }
}

/**
 * A scene's text with the backend the build chose written on its world line (a new world line at the end when it has
 * none, so no line moves), for a scene that names none: the built page reads it and does not choose again.
 */
export function stamp(text: string, physics: string): string {
  if (!physics || /^world\b.*\sphysics=/m.test(text)) return text;
  if (/^world(?=[ \t]|\r?$)/m.test(text)) return text.replace(/^world(?=[ \t]|\r?$)/m, `world physics=${physics}`);
  return `${text}${text === '' || text.endsWith('\n') ? '' : '\n'}world physics=${physics}\n`;
}

// What a backend's adapter loads at run time, relative to backends/NAME: the engine itself and its license.
const BACKEND_FILES: Record<string, string[]> = {
  rapier: ['node_modules/@dimforge/rapier3d-deterministic-compat/LICENSE'], // and its module, by INLINED
  // Kiln's own Box2D build (backends/box2d/kb/build.sh): threads where the page is cross-origin isolated, else compat.
  box2d: ['kbox2d.wasm', 'kbox2d-compat.wasm', 'LICENSE'],
  // Kiln's own Box3D build (backends/box3d/k3/build.sh): the threaded one only. Up to 4 threads where the page is cross-origin
  // isolated; any other page runs the same build on one thread (backends/box3d/index.ts `alone`).
  box3d: ['kbox3d.mjs', 'kbox3d.wasm', 'LICENSE'],
};
/** A backend's module that carries its WebAssembly as base64 text inside: shipped as two files (`outlined`). */
const INLINED: Record<string, string> = { rapier: 'node_modules/@dimforge/rapier3d-deterministic-compat/dist/rapier.mjs' };
/** A backend's script beside its index (worker threads), squeezed like the index. */
const BACKEND_SCRIPTS: Record<string, string[]> = { box2d: ['worker.ts'] };
/** Where a backend's own files (not a package's) come from: Box2D, compiled by Kiln. */
const BACKEND_SOURCE: Record<string, { source: string; license: string }> = {
  box2d: { source: 'box2d@e79427d (Birch-san/box2d, built by backends/box2d/kb/build.sh)', license: 'MIT' },
  box3d: { source: 'box3d@804557e (erincatto/box3d, built by backends/box3d/k3/build.sh)', license: 'MIT' },
};
/** A WebAssembly module without its functions' names, which only a stack trace reads. */
export function unnamed(wasm: Uint8Array): Uint8Array {
  const keep: Uint8Array[] = [wasm.subarray(0, 8)];
  for (let p = 8; p < wasm.length;) {
    const from = p++;
    const num = (): number => { let v = 0, by = 1, c: number; do { c = wasm[p++]; v += (c & 127) * by; by *= 128; } while (c & 128); return v; };
    const size = num(), end = p + size, name = wasm[from] === 0 && num() === 4 && Buffer.from(wasm.subarray(p, p + 4)).toString('latin1') === 'name';
    if (!name) keep.push(wasm.subarray(from, end));
    p = end;
  }
  return Buffer.concat(keep);
}

/**
 * A wasm-bindgen module that carries its WebAssembly as base64 text (Rapier's compat package), as two files: the same
 * bytes as `wasm`, a file named `file` beside it, and the module, which fetches that file. Text is a third larger than
 * the bytes it stands for, and compresses worse: Rapier goes from 4,372,012 bytes to 3,336,841, gzipped from 1,650,862
 * to 1,220,348. Only a build does it: headless runs and `play` load the package as it was installed.
 */
export function outlined(module: string, file: string): { js: string; wasm: Buffer } {
  const call = '.toByteArray("AGFzbQ'; // "\0asm" in base64
  const at = module.indexOf(call), open = at + call.length - 6, close = module.indexOf('"', open), end = '").buffer';
  const from = at < 0 ? -1 : module.slice(0, at).search(/[\w$]+$/);
  if (from < 0 || module.indexOf(call, close) >= 0 || !module.startsWith(end, close)) throw new Error('the module does not carry its WebAssembly as one base64 text, as build expects');
  // The licence of the package (Apache-2.0) asks that a changed file says so.
  const note = `/* Changed by Kiln's build: the WebAssembly that stood here as base64 text is in ${file}, the same bytes. */\n`;
  return { js: `${note}${module.slice(0, from)}new URL("./${file}",import.meta.url)${module.slice(close + end.length)}`, wasm: Buffer.from(module.slice(open, close), 'base64') };
}

/**
 * The files a glTF model names beside itself (buffers and images), as paths from the game
 * folder. Exporters put textures in a subfolder, which the top-level rule above does not
 * reach, so `build` and `play` take these from the model. A name that leaves the folder,
 * is hidden or is not buffer or image data is in `refused` and is never published.
 */
export function sidecars(bytes: Uint8Array | null): { files: string[]; refused: string[] } {
  const files: string[] = [], refused: string[] = [];
  const json = modelJson(bytes);
  if (!json) return { files, refused }; // `check` says what is wrong with the model
  for (const { uri } of [...(json?.buffers ?? []), ...(json?.images ?? [])]) {
    if (typeof uri !== 'string' || uri.startsWith('data:')) continue;
    let rel: string;
    try { rel = posix.normalize(decodeURIComponent(uri)); } catch { refused.push(uri); continue; }
    const ok = !/[\\:]/.test(rel) && !rel.startsWith('/') && !rel.split('/').some((s) => s.startsWith('.')) && /\.(bin|png|jpe?g|webp)$/i.test(rel);
    (ok ? files : refused).push(ok ? rel : uri);
  }
  return { files, refused };
}

/** A model file's JSON, or null when it will not parse. A .glb starts with a 12-byte header, and its first chunk is the JSON. */
function modelJson(bytes: Uint8Array | null): any {
  try {
    const view = new DataView(bytes!.buffer, bytes!.byteOffset, bytes!.byteLength);
    const glb = bytes!.length >= 20 && view.getUint32(0, true) === 0x46546c67;
    return JSON.parse(new TextDecoder().decode(glb ? bytes!.subarray(20, 20 + view.getUint32(12, true)) : bytes!));
  } catch { return null; }
}

/** The parts a model file brings: the glTF reader, its decoder of compressed views when the model says it uses them (`extensionsUsed`), vertex colours (`tint`) and points and lines (`lines`) when some primitive has them, the other extensions it reads (`gltfx`, GLTFX) when the model says it uses one, and spot lights' cones (`spot`) when it has a punctual light of type spot. */
export function modelParts(bytes: Uint8Array | null): string[] {
  const json = modelJson(bytes), used = json?.extensionsUsed;
  const prims: any[] = Array.isArray(json?.meshes) ? json.meshes.flatMap((m: any) => (Array.isArray(m?.primitives) ? m.primitives : [])) : [];
  return ['gltf', ...(Array.isArray(used) && used.some((e) => e === 'EXT_meshopt_compression' || e === 'KHR_meshopt_compression') ? ['meshopt'] : []),
    ...(prims.some((p) => p?.attributes?.COLOR_0 !== undefined) ? ['tint'] : []), ...(prims.some((p) => (p?.mode ?? 4) < 4) ? ['lines'] : []),
    ...(Array.isArray(used) && used.some((e) => GLTFX.test(e)) ? ['gltfx'] : []),
    ...(Array.isArray(used) && used.includes('KHR_lights_punctual') && [json.extensions?.KHR_lights_punctual?.lights].flat().some((l: any) => l?.type === 'spot') ? ['spot'] : [])];
}

/** All that a model may bring: for one on another site, whose file a build cannot look into. */
const MODEL_PARTS = ['gltf', 'meshopt', 'tint', 'lines', 'gltfx', 'spot'];
/** A glTF model on another site, by its address, in a scene or a script. */
const FAR_MODEL = /\bhttps?:\/\/[^\s'"\x60,]+\.(gltf|glb)(?![\w./?-])/i;

/** What a game folder's ASSETS.md says of where each file came from (ROADMAP N4): one table row
 * per group of files, `| \`name\`, \`name\` | origin | licence |`, the licence cell optional. A
 * row without a licence takes the file's own `License: X` line. Names are paths from the game
 * folder; a name the build does not publish is not in the manifest.
 * A file made by a program (Kiln Forge: a part from its spec) says so in columns named by the
 * table's header: `Generator`, `Version`, `Spec` (the file it was made from, or its SHA-256) and
 * `Seed`, each in any order after the licence. An empty cell says nothing. */
export function credits(text: string): Map<string, Credit> {
  const out = new Map<string, Credit>();
  const whole = text.match(/^Licen[cs]e:\s*(.+?)\s*$/im)?.[1];
  const plain = (cell: string) => cell.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/`/g, '').replace(/\s+/g, ' ').trim();
  const lines = text.split('\n');
  let named: Record<number, (typeof MADE)[number]> = {};
  for (const [i, line] of lines.entries()) {
    const cells = line.match(/^\|(.*)\|\s*$/)?.[1].split('|');
    if (!cells || cells.length < 2) { named = {}; continue; }
    // A header row (the row above |---|): which columns say how a file was made.
    if (/^\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      named = {};
      cells.forEach((c, k) => { const m = MADE.find((n) => n.toLowerCase() === plain(c).toLowerCase()); if (k >= 2 && m) named[k] = m; });
      continue;
    }
    const names = [...cells[0].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const source = plain(cells[1]);
    if (!names.length || !source) continue;
    const license = (cells[2] && !named[2] && plain(cells[2])) || whole;
    const made: Partial<Credit> = {};
    for (const [k, what] of Object.entries(named)) {
      const v = plain(cells[+k] ?? '');
      if (v) made[what.toLowerCase() as 'generator' | 'version' | 'spec' | 'seed'] = v;
    }
    for (const n of names) out.set(posix.normalize(n), { source, ...(license ? { license } : {}), ...made });
  }
  return out;
}
const MADE = ['Generator', 'Version', 'Spec', 'Seed'] as const;
export type Credit = { source: string; license?: string; generator?: string; version?: string; spec?: string; seed?: string };

/** One published file. `generator`, `version`, `specSha256` and `seed` say how a made file was made (ASSETS.md columns). */
export type ManifestFile = { path: string; bytes: number; sha256: string; source?: string; license?: string; generator?: string; version?: string; specSha256?: string; seed?: string };
export const MANIFEST = 'manifest.json';
const sha256 = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');
// The gzip size of a file by its SHA-256, kept for the process: one engine file is the same in many builds (the
// physics backend, 4.5 MB, took 190 ms to compress at level 9 each time).
const GZIPPED = new Map<string, number>();
// An engine file squeezed, by its text: most builds in one process (tests, scripts/gamesize.ts) squeeze the same files.
const SQUEEZED = new Map<string, string>();
const squeezed = (js: string): string => {
  let out = SQUEEZED.get(js);
  if (out === undefined) SQUEEZED.set(js, (out = squeeze(js)));
  return out;
};
const gzipped = (data: string | Buffer): number => {
  const key = sha256(data);
  let n = GZIPPED.get(key);
  if (n === undefined) GZIPPED.set(key, (n = gzipSync(data, { level: 9 }).length));
  return n;
};

// A static host serves `.ts` with a non-script type, so built files are `.js` and say so in their imports.
const IMPORT = /((?:from|import)\s+')(\.\.?\/[^']+)\.ts'/g;
// `import('./x.ts')`: a part the player fetches only when a scene needs it.
const LAZY = /(import\(')(\.\.?\/[^']+)\.ts'/g;
// What a component is for, said in world.ts (and pose.ts) for `guide`: a running game never reads it.
const DOC = /^(defineComponent\('[\w-]+',\s*)'(?:[^'\\\n]|\\.)*'/gm;
// What only `play` and `check` use, marked in the engine source by /*play*/ ... /*/play*/: the
// panel of `play` and the changes made from it (web/player.ts), and what src/scene.ts keeps for
// lint. A built game never runs these, so it does not carry them.
const PLAY = /\/\*play\*\/[^]*?\/\*\/play\*\//g;
// What only a game with a part runs, marked by /*NAME*/ ... /*/NAME*/ with the part's name, where the code sits in a
// module every game of its kind carries: compressed textures (`vram`) in the renderer and the 3D view, compressed
// buffer views (`meshopt`) in the glTF reader, the faster ways through many moving solids and events (`crowd`) in
// the step, what particles do beyond a coloured square (`sparks`) in web/particles.ts, the hook of crossfades (`pose`) in the step and the player, the components of path finding (`nav`) in world.ts, what sound does beyond a sample per event and one track (`mix`) in web/audio.ts and the player. saves, globals and going back (`stay`) in the player, capsules and turned polygons (`capsule`) in src/round.ts and the player. Vertex colours (`tint`) in the glTF reader and the renderer, points and lines (`lines`) in the glTF reader, the test of whether something meets a turned box (`turned`) in the step. The glTF extensions beyond compression (`gltfx`) in the glTF reader, the renderer and the 3D view. Colour grading (`grade`) and depth of field (`dof`) in web/post.ts and the 3D view, height fog (`fog`) in the renderer and the 3D view; their sky fields in world.ts. The definitions of components in world.ts that
// only a game naming them reads: `parent`, `car` (and fx.ts `sinCos`, marked `sines`), `rules`, and `body` (rigid joint impulse force drive),
// which is not a part: a game with a physics backend or that names one of them carries it. Turning by a quaternion and the table of sines (`quat`) in fx.ts, the step and the player, not a part either: a game that names quat or rigid carries them, or has a part that turns things. The mirrors of backends that hand their bodies over in one block (`block`) in src/rigid.ts, not a part either: a game with box2d or box3d carries them. The camera's arm, pointer lock and the keys' walk by a view turned off a quarter (`arm`) in the 3D view, the player and the step. Spot lights (`spot`) and lamps' shadows (`shade`) in world.ts, the renderer, the 3D view and the clusters. The 2D camera held inside the level (`limit`), a sprite's opacity (`alpha`) and its parallax (`parallax`) in world.ts and the player, its place in the order of drawing (`layer`) in world.ts and view2.ts. The sine and cosine of an angle (`sines`) in fx.ts and the script API (`k.sinCos`), not a part either: a game with the part car, or a script that names sinCos, carries them. The player's lines that ask for nav.ts, kin.ts (`parent`), rules.ts, clips.ts (`clips`), car.ts and netplay.ts (`net`). A game without the part does not carry it.
/** Every mark, one a line in the order of the alphabet: two changes that each add one then seldom meet. */
export const MARKS = [
  '3d',
  'alpha',
  'arm',
  'art',
  'block',
  'blocked',
  'body',
  'capsule',
  'car',
  'caret',
  'chain',
  'checks',
  'clips',
  'crowd',
  'dof',
  'edit',
  'env',
  'exit',
  'fog',
  'gdshader',
  'gltf',
  'gltfx',
  'grade',
  'hover',
  'layer',
  'light',
  'crop',
  'letters',
  'limit',
  'lines',
  'make',
  'meshopt',
  'mix',
  'nav',
  'net',
  'oneway',
  'pad',
  'parallax',
  'parent',
  'pass',
  'pause',
  'paved',
  'pose',
  'quat',
  'ray',
  'rows',
  'rules',
  'shade',
  'shaders',
  'sign',
  'sines',
  'sparks',
  'spot',
  'stay',
  'surface',
  'synth',
  'tint',
  'turned',
  'ui',
  'vram',
  'widgets',
];
const MARKED = new RegExp(`/\\*(${MARKS.join('|')})\\*/([^]*?)/\\*/\\1\\*/`, 'g'), LONE = new RegExp(`/\\*/?(${MARKS.join('|')})\\*/`);
// A mark may hold another (a model's spot, `spot` in `gltfx`): what is kept is unmarked in turn.
const unmark = (js: string, parts: Set<string>): string => js.replace(MARKED, (_, name: string, body: string) => (parts.has(name) ? unmark(body, parts) : ''));
const unplay = (rel: string, js: string, parts: Set<string> = new Set()): string => {
  const out = unmark(js.replace(PLAY, ''), parts);
  if (/\/\*\/?play\*\//.test(out)) throw new Error(`${rel}: a /*play*/ mark without its /*/play*/`);
  const lone = LONE.exec(out)?.[1];
  if (lone) throw new Error(`${rel}: a /*${lone}*/ mark without its /*/${lone}*/`);
  return out;
};
const toJs = (code: string): string => stripTypeScriptTypes(code).replace(IMPORT, "$1$2.js'").replace(LAZY, "$1$2.js'");

/**
 * Engine modules a game may do without, and the part each belongs to. A game ships a
 * part only if it uses it (docs/EDITIONS.md, rule 4):
 *   3d    the 3D view and the two renderers: some scene or script has `eye`
 *   gltf  the glTF reader, and what the 3D view and its WebGPU renderer do with a model (marked): a model file is in the game
 *         folder
 *   meshopt  its decoder of compressed buffer views (web/meshopt.ts): some model file uses EXT_ or KHR_meshopt_compression
 *   tint  not a module: vertex colours in the glTF reader and the renderer (marked): some model file has COLOR_0
 *   lines  not a module: points and lines drawn as small solids in the glTF reader (marked): some model file has a
 *         primitive of mode 0 to 3
 *   gltfx  not a module: the glTF extensions EXT_texture_webp, KHR_mesh_quantization, KHR_materials_emissive_strength,
 *         KHR_materials_unlit, KHR_texture_transform and KHR_lights_punctual in the glTF reader, the renderer and the 3D
 *         view (marked): some model file says it uses one (`extensionsUsed`)
 *   audio samples and music: some scene or script has `sound`
 *   rigid the engine's side of a physics backend: some scene names one
 *   flat  rigid bodies kept on the x/y plane (src/flat.ts): some scene has a physics backend and nothing with `eye`
 *   shapes  rigid bodies shaped by a model (src/shapes.ts, with the OBJ reader): some scene has `rigid hull` or `rigid mesh`
 *   nav   path finding: some scene or script has `nav`, `navcost` or `navlink` (src/nav.ts, and their
 *         components in world.ts, marked)
 *   parent  what one entity carries (src/kin.ts): some scene or script has `parent`
 *   stay  what outlives a scene beyond `keep` (src/stay.ts, and its hooks in the player, marked): some scene or script has
 *         `global`, `save` or `stay`
 *   ui    grids, wrapped text, focus, sliders, fields, themes (src/ui.ts, and its hooks in the step and the player,
 *         marked): some scene or script has `grid`, `in`, `wrap`, `focus`, `slider`, `field`, `theme`, `font` or `meter`
 *   widgets  tabs and their pages, lists (pop-ups and trees too), tweens, nine-slice images and rich text
 *         (src/widgets.ts, and its hooks in src/ui.ts, the step and the player, marked): some scene or script has `tabs`,
 *         `page`, `list`, `tween`, `slice` or `rich`. It brings the part `ui`.
 *   chain  not a module: tweens one after another (src/widgets.ts and src/scene.ts, marked): some entity or prefab of a
 *         scene has more than one `tween` line, or a tween line has `with=` or `more=`, or a script names `tween` and
 *         `more` or `with`. It brings the part `widgets`.
 *   caret not a module: a field's caret and selection (src/ui.ts, marked): some scene or script has `field`
 *   edit  not a module: a click that places a field's caret, Home and End, copy cut and paste, fields of several lines
 *         (src/ui.ts, marked): some scene's field has edit= or lines=, or a script that names 'field' names edit or lines
 *   hover not a module: a control's light edge under the pointer and dark one held down (web/player.ts, marked): some
 *         scene or script has `button`, or the part `ui`
 *   pose  crossfades, blends and reaches (src/pose.ts): some scene's clip has fade= or mix= (or a fifth value), or a scene
 *         has `ik`, or a script names `fade`, `mix` or `ik`
 *   net   network play: some scene's world has players=2 or more
 *   mix   not a module: what in web/audio.ts and web/player.ts (marked) gives a sample its own volume, pitch, spread,
 *         bus and place, changes the music on events over a fade, and fades it out on leaving a scene and hands the
 *         track to the next: some scene's sound names a sample with @ ^ ~ # or !, or has tracks=, buses= or fade=, or a
 *         script names 'sound' (it may set them)
 *   pad   gamepads in full (src/pad.ts, and marked in world.ts, sim.ts and the player): analog values, remapping, rumble,
 *         a pad per player and the page's buttons: some scene or script has `pad`
 *   synth sounds the engine makes itself (web/synth.ts, and its hook in web/audio.ts, marked): some scene's sound names a
 *         `kit/` one, or a script does
 *   art   the 2D view in one style (src/art.ts, and its hooks in the player, marked): some scene or script has `art`
 *   particles  some scene or script has `particles`
 *   sparks  not a module: what in web/particles.ts (marked) changes a dot over its life, draws it as an image or as light,
 *         bounces it off solids, and draws the dots in a 3D view: some scene's particles have to=, grow=, image=, add=
 *         or hit=, or a script names 'particles' (it may set them), or a game with particles has the part 3d
 *   round  circles and polygons by their corners (src/round.ts): some scene or script has `round` or `poly`
 *   turnbox  boxes a `rot` or `quat` turns, met as turned (src/turnbox.ts, which round.ts builds on): a game with the part
 *         round, or one where such a box is met as turned (`turnedMet`: something solid, a trigger or what one looks
 *         for, that does not move by itself). A game with turned boxes and nothing round carries it without round.ts.
 *         A light that a `rot` or `quat` only aims (a spot, with no box and no `like`) is no turned box (`turnsBox`)
 *   turned not a module: what in src/sim.ts and the player (marked) asks whether something meets a box a `rot` or `quat`
 *         turns as turned (without it the step meets every such box as its box, as it does where nothing meets one),
 *         and loads turnbox.ts alone: some script names `rot` or `quat`, or some scene turns a box (`turnsBox`)
 *   capsule not a module: what in src/round.ts and the player (marked) meets a capsule and a polygon its `rot`
 *         turns, by parts: some scene has `round` on a box that is not square or `poly` with corners and `rot`,
 *         or a script names 'round' or 'poly'
 *   rules  `timer`, `when` and the action `reset:`: some scene or script names one
 *   car   driving (src/car.ts): some scene or script has `car` or `race`, or a label shows {NAME.comp.field}
 *   clips  named clips of an `anim` sheet (src/clips.ts): some scene's anim names a clip, or something does anim:CLIP, or a script names clips
 *   post  glow or occlusion in the WebGPU renderer (web/post.ts): some scene's sky has bloom=, ao= or taa=, or a script names one
 *   grade  not a module: colour grading and vignette in post's `tone` (marked in web/post.ts, web/view3.ts, world.ts; it brings
 *         post): some scene's sky has bright=, contrast=, sat= or vignette=, or a script names one
 *   fog   not a module: height fog with sun scatter in the WebGPU renderer (marked in web/gpu.ts, web/view3.ts, world.ts):
 *         some scene's sky has fogheight= above 0, or a script names 'fogheight'
 *   dof   not a module: depth of field, a pass of post (marked in web/post.ts, web/view3.ts, world.ts; it brings post):
 *         some scene's sky has dof= above 0, or a script names 'dof'
 *   env   the environment map drawn as the backdrop (web/sky.ts): some scene's sky has env=, or a script names 'env'
 *   cascade  cascaded sun shadows (web/cascade.ts): some scene's sky has cascades= above 1, or a script names 'cascades'
 *   cluster  clustered lighting (web/cluster.ts): some scene's sky has lamps= above 0, or a script names 'lamps'
 *   cull  GPU culling (web/cull.ts): some scene's sky has cull= above 0, or a script names 'cull'
 *   spot  not a module: spot lights, a light's cone= and soft= (marked in world.ts, web/mesh.ts, web/gpu.ts, web/cluster.ts and
 *         web/view3.ts, and a model's spot in web/gltf.ts): some scene's light has cone= (or a fourth value), a script names a
 *         field cone (.cone, cone: or cone=), or a model file has a KHR_lights_punctual light of type spot
 *   shade  lamps' shadows (web/shade.ts, and its hooks marked in world.ts, web/gpu.ts, web/cluster.ts and web/view3.ts): some
 *         scene's light has shadow= (or a sixth value), or a script names a field shadow (.shadow, shadow: or shadow=)
 *   shaders  shaders the game writes (src/shader.ts, web/shaderfiles.ts, web/shader2.ts and, in a game with the part 3d,
 *         web/shader3.ts; its hooks marked in the player, the 3D view and the two renderers): some scene or script has `shader`
 *   gdshader  the reader of shaders (src/shadertext.ts): only a whole edition (`--edition`) and so the page of links; a build reads a
 *         game's shaders itself
 *   lod   not a module: each model's levels of detail go with it as a `.lod` file (src/lod.ts): some scene's sky has lod= above 0, or a script names 'lod'
 *   vram  not a module: each model's images go with it compressed, a `.bc` and an `.etc2` file (src/vram.ts): some scene's sky has vram= above 0, or a script names 'vram'
 *   crowd  not a module: the step's faster ways through many movers, many moving solids and many events (src/sim.ts,
 *         marked; without them a tick ends the same, only slower): some scene has more than 64 entities with vel, or
 *         more than 16 that are solid and have vel, or more than 16 timers, whens and tallies together, or a script names 'crowd'
 *   oneway  not a module: one-way platforms (the component `oneway`, marked in world.ts, the step and the kernel): some
 *         scene has `oneway`, or a script names 'oneway'
 *   crop  not a module: what moves is drawn only inside a box (the component `crop`, marked in world.ts, src/view2.ts and the player): some scene has
 *         `crop`, or a script names 'crop'
 *   pass  not a module: what goes through what (the component `pass`, marked in world.ts, the step, the kernel, src/rigid.ts,
 *         src/turnbox.ts, src/car.ts and src/nav.ts): some scene has `pass`, or a script names 'pass'
 *   surface  not a module: ground that is slippery or gives back (the component `surface`, marked in world.ts, the step, the kernel,
 *         src/rigid.ts, src/physics.ts and the Rapier backend): some scene has `surface`, or a script names 'surface'
 *   letters  W, S or D asked for by name, so that they are no arrows there (src/letters.ts; two players on one keyboard):
 *         a script has one of them in quotes, or a scene has a button with it as its key
 *   blocked  not a module: movers that say what stopped each of their sides (the component `blocked`, marked in world.ts, the
 *         step and the kernel): some scene has `blocked`, or a script names 'blocked'
 *   exit  not a module: a trigger that says who leaves it (the field `exit`, marked in world.ts, the step and rules.ts):
 *         some scene's trigger has exit= (or a fourth value), or a script names 'trigger' and exit
 *   ray   rays between two places (src/ray.ts, and `ray` in world.ts, marked): a script calls .ray(
 *   make    not a module: a script's spawn gives a prefab's components (marked in world.ts and scene.ts): some scene has
 *         a prefab and some script calls spawn
 *   paved  not a module: what tells what stands still, to lay it with slabs, in a 3D view with `art` (marked in web/view3.ts and the player; without `art` it is what is solid): a game with
 *         both `3d` and `art`
 *   sign  words and pictures that stand in a 3D scene (src/sign.ts, web/sign.ts; what the view, the renderers, the player and
 *         world.ts have of them is marked), and what is pinned to its own place (`pin pos`, `pin edge`): see `signed`
 *   pause  not a module: a pause the game makes itself (the actions pause and resume, the component `menu`, the world's
 *         `paused`; marked in world.ts, scene.ts, the step and the player): some scene has `menu` or a trigger, button,
 *         timer or when whose action is pause or resume, or a script names 'menu', 'pause', 'resume' or .paused
 *   limit  not a module: the 2D camera held inside the level (world.ts and web/player.ts, marked): some scene's camera
 *         has limit=, or a script names 'camera' and limit
 *   alpha  not a module: a sprite's opacity in 2D (marked as limit): some scene's sprite has alpha=, a tween eases
 *         sprite.alpha, or a script names alpha
 *   parallax  not a module: a sprite moved by a share of the 2D camera's motion (marked as limit): some scene's sprite
 *         has parallax=, or a script names parallax
 *   layer  not a module: which sprite is drawn over which in 2D (marked as limit): some scene's sprite has layer=, or a
 *         script names 'sprite' and layer
 * Scripts can add components while the game runs, so the test is on what the folder
 * holds, not on what one scene says at tick 0.
 */
const PARTS: Record<string, string> = { 'web/view3.ts': '3d', 'web/gpu.ts': '3d', 'web/gl.ts': '3d', 'web/gltf.ts': 'gltf', 'web/meshopt.ts': 'meshopt', 'web/post.ts': 'post', 'web/sky.ts': 'env', 'web/cascade.ts': 'cascade', 'web/cluster.ts': 'cluster', 'web/cull.ts': 'cull', 'web/shade.ts': 'shade', 'src/shader.ts': 'shaders', 'src/shadertext.ts': 'gdshader', 'web/shaderfiles.ts': 'shaders', 'web/shader2.ts': 'shaders', 'web/shader3.ts': 'shaders', 'web/audio.ts': 'audio', 'web/synth.ts': 'synth', 'src/rigid.ts': 'rigid', 'src/shapes.ts': 'shapes', 'src/flat.ts': 'flat', 'src/nav.ts': 'nav', 'src/kin.ts': 'parent', 'src/pose.ts': 'pose', 'src/stay.ts': 'stay', 'src/ui.ts': 'ui', 'src/widgets.ts': 'widgets', 'src/art.ts': 'art', 'src/rules.ts': 'rules', 'src/clips.ts': 'clips', 'src/car.ts': 'car', 'src/round.ts': 'round', 'src/turnbox.ts': 'turnbox', 'web/netplay.ts': 'net', 'web/particles.ts': 'particles', 'src/pad.ts': 'pad', 'src/ray.ts': 'ray', 'src/letters.ts': 'letters', 'web/arm.ts': 'arm', 'web/sign.ts': 'sign', 'src/sign.ts': 'sign', 'web/inspect.ts': 'play only' };

// The components that bring a part: a component line in a scene, or a quoted name in a script.
const NAMED: [part: string, names: string][] = [['3d', 'eye'], ['audio', 'sound'], ['nav', 'nav|navcost|navlink'], ['parent', 'parent'], ['particles', 'particles'], ['rules', 'timer|when'], ['car', 'car|race'], ['round', 'round|poly'], ['stay', 'global|save|stay'], ['ui', 'grid|in|wrap|focus|slider|field|theme|font|meter'], ['widgets', 'tabs|page|list|tween|slice|rich'], ['caret', 'field'], ['art', 'art'], ['pad', 'pad'], ['shaders', 'shader']];
const IN_SCENE = NAMED.map(([part, n]) => [part, new RegExp(`^\\s+(${n})(\\s|$)`, 'm')] as const);
const IN_SCRIPT = NAMED.map(([part, n]) => [part, new RegExp(`['"\`](${n})['"\`]`)] as const);

/** The parts whose modules turn things by src/fx.ts `sinCos24` (the mark `quat`); tests/edition.test.ts looks at every import. */
const TURNS = ['rigid', 'flat', 'round', 'turnbox', 'parent', 'car', 'ray'];

/**
 * Every part a build can carry: the modules above, the marks (MARKS), the levels of detail beside each model (`lod`)
 * and the physics backend (`rapier`). `build --edition standard` carries all of them, the whole engine.
 */
export const EVERY: string[] = [...new Set([...Object.values(PARTS).filter((p) => p !== 'play only'), ...MARKS, 'lod', ...Object.keys(BACKEND_FILES)])].sort();
/**
 * The parts only a Standard game brings, by what brings them (src/edition.ts `needs`): a physics backend and its side
 * (rigid bodies, shapes, bodies on a plane, their definitions), a glTF model and what its reader does, the sky fields of
 * the WebGPU renderer that `needs` names (post, grade, fog, dof, cascades, lamps, cull, lod, vram), `light` (spot,
 * shade), more than one player (net), and the components marked [standard]: nav, and clip fades and ik (pose).
 * Every other part is Lite's: `build --edition lite` carries them all.
 */
export const STANDARD_PARTS: string[] = ['rapier', 'box2d', 'box3d', 'rigid', 'body', 'shapes', 'flat', 'gltf', 'meshopt', 'tint', 'lines', 'gltfx', 'post', 'grade', 'fog', 'dof', 'cascade', 'cluster', 'cull', 'lod', 'vram', 'spot', 'shade', 'net', 'nav', 'pose'];

/** More than 64 entities in a scene that move, or 16 that are solid and move, or more than 16 timers, whens and tallies: see `crowd` above. */
function crowded(scene: string): boolean {
  let moving = 0, solid = 0;
  for (const block of scene.split(/^(?=\S)/m)) if (/^\s+vel(\s|$)/m.test(block)) { moving++; if (/^\s+solid(\s|$)/m.test(block)) solid++; }
  return moving > 64 || solid > 16 || (scene.match(/^\s+(timer|when|tally)(\s|$)/gm)?.length ?? 0) > 16;
}

/** A script without its comments (a name in a comment brought a whole renderer before), strings kept; as written if it will not parse. */
function codeOf(file: string, text: string): string {
  if (!file.endsWith('.ts')) return text;
  try { return squeeze(stripTypeScriptTypes(text)); } catch { return text; /* `check` says what is wrong */ }
}

/**
 * Whether a scene's entity or prefab (its block of lines) is a box that a `rot` or `quat` turns. A light with no box
 * and no `like` that one turns is only aimed (a spot, the part `spot`): it has no outline, so nothing meets it and it
 * brings neither `turned` nor `turnbox`.
 */
export const turnsBox = (block: string): boolean => /^\s+(rot|quat)(\s|$)/m.test(block) && !(/^\s+light(\s|$)/m.test(block) && !/^\s+(box|like)(\s|$)/m.test(block));

/**
 * Whether a game's folder (its scenes and scripts, by name and text) has a box that a `rot` or `quat` turns and that
 * something meets as turned, so that it needs src/turnbox.ts (2026-12-17). The step reads the same at every tick (sim.ts
 * `outlined`): one that stands still or is carried (no `vel`, not `rigid`) and is solid, a trigger, or what some trigger
 * looks for by name or #tag. Read on the safe side: a script that names 'vel' or 'rigid' may take them away, one that
 * names 'solid', 'trigger' or 'tag' may make anything met, one that names 'rot' or 'quat' may turn anything, and an
 * entity a prefab makes is met by any trigger. A box turned only for show (orrery3d's planets) does not bring the part.
 */
export function turnedMet(files: [file: string, text: string][]): boolean {
  const r = turnedRead(files);
  return r.any || r.blocks.some(r.met);
}

/**
 * The reading `turnedMet` makes of a game: `any`, a script may turn anything something meets; `met`, whether one block
 * of a scene (an entity or prefab, as `turnsBox` takes it) is a turned box met as turned. src/edition.ts asks `met` of
 * each block that turns a box in 3D, so the edition and the build draw the line in the same place.
 */
export function turnedRead(files: [file: string, text: string][]): { any: boolean; blocks: string[]; met: (block: string) => boolean } {
  const scripts = files.filter(([f]) => f.endsWith('.ts')).map(([f, t]) => codeOf(f, t)).join('\n');
  const named = (n: string): boolean => new RegExp(`['"\`](${n})['"\`]`).test(scripts);
  const blocks = files.filter(([f]) => f.endsWith('.kiln')).flatMap(([, t]) => t.split(/^(?=\S)/m));
  const has = (b: string, c: string): boolean => new RegExp(`^\\s+(${c})(\\s|$)`, 'm').test(b);
  const anyMet = named('solid|trigger|tag');
  const any = named('rot|quat') && (anyMet || blocks.some((b) => has(b, 'solid|trigger')));
  const targets = new Set(blocks.flatMap((b) => [...b.matchAll(/^\s+trigger\s+(.*)$/gm)].map((m) => {
    const t = m[1].trim().split(/\s+/);
    return (t.find((x) => x.startsWith('target=')) ?? t.find((x) => !x.includes('=')) ?? '').replace(/^target=/, '');
  })));
  return { any, blocks, met: (b) => {
    if (!turnsBox(b)) return false;
    if (any) return true;
    if ((has(b, 'vel') && !named('vel')) || (has(b, 'rigid') && !named('rigid'))) return false;
    if (anyMet || has(b, 'solid|trigger')) return true;
    const head = /^(entity|prefab)\s+(\S+)/.exec(b), tag = /^\s+tag\s+(?:name=)?(\S+)/m.exec(b)?.[1];
    return (head?.[1] === 'prefab' ? targets.size > 0 : targets.has(head?.[2] ?? '')) || (tag !== undefined && targets.has(`#${tag}`));
  } };
}

/**
 * The parts a scene or script names. A script is read without its comments (a name in a
 * comment brought a whole renderer before), strings kept; a script that will not parse is
 * read as written. A script that builds a name at run time is still missed.
 */
export function usedParts(file: string, text: string): string[] {
  const script = file.endsWith('.ts');
  const code = codeOf(file, text);
  const found = (script ? IN_SCRIPT : IN_SCENE).filter(([, re]) => re.test(code)).map(([part]) => part);
  if (/reset:/.test(code) && !found.includes('rules')) found.push('rules');
  if (!script && /^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m.test(code)) found.push('shapes');
  // A rigid line counts though the scene does not parse here (a script redefines rigid): src/rigid.ts asks for flat.ts so.
  if (!script && (physicsOf(code) || /^\s+rigid(\s|$)/m.test(code)) && !/^\s+eye(\s|$)/m.test(code)) found.push('flat');
  if (!script && !found.includes('car') && /^\s+label\s+\S*\{[\w-]+\.\w+\.\w+/m.test(code)) found.push('car');
  if (script ? /\bclips\b|anim:/.test(code) : /^\s+anim\b.*\s(clips=)?[A-Za-z_][\w-]*:\d|\banim:/m.test(code)) found.push('clips');
  if (script ? /['"`](bloom|ao|taa)['"`]/.test(code) : /^\s+sky\b.*\s(bloom|ao|taa)=(?!0*(\.0*)?(\s|$))/m.test(code)) found.push('post');
  if (script ? /['"`](bright|contrast|sat|vignette)['"`]/.test(code) : /^\s+sky\b.*\s(bright|contrast|sat|vignette)=/m.test(code)) found.push('grade');
  if (script ? /['"`]fogheight['"`]/.test(code) : /^\s+sky\b.*\sfogheight=(?!0*(\.0*)?(\s|$))/m.test(code)) found.push('fog');
  if (script ? /['"`]dof['"`]/.test(code) : /^\s+sky\b.*\sdof=(?!0*(\.0*)?(\s|$))/m.test(code)) found.push('dof');
  if ((found.includes('grade') || found.includes('dof')) && !found.includes('post')) found.push('post');
  if (script ? /['"`]env['"`]/.test(code) : /^\s+sky\b.*\senv=\S/m.test(code)) found.push('env');
  if (script ? /['"`]cascades['"`]/.test(code) : /^\s+sky\b.*\scascades=0*([2-9]|[1-9]\d)/m.test(code)) found.push('cascade');
  if (script ? /['"`]lamps['"`]/.test(code) : /^\s+sky\b.*\slamps=0*[1-9]/m.test(code)) found.push('cluster');
  if (script ? /['"`]cull['"`]/.test(code) : /^\s+sky\b.*\scull=0*[1-9]/m.test(code)) found.push('cull');
  if (script ? /\.cone\b|\bcone\s*[:=]/.test(code) : /^[ \t]+light\b([^\n]*[ \t]cone=|([ \t]+(?!#(?![\w-]))[^\s=]+){4})/m.test(code)) found.push('spot');
  if (script ? /\.shadow\b|\bshadow\s*[:=]/.test(code) : /^[ \t]+light\b([^\n]*[ \t]shadow=|([ \t]+(?!#(?![\w-]))[^\s=]+){6})/m.test(code)) found.push('shade');
  if (script ? /['"`]lod['"`]/.test(code) : /^\s+sky\b.*\slod=0*[1-9]/m.test(code)) found.push('lod');
  if (script ? /['"`]vram['"`]/.test(code) : /^\s+sky\b.*\svram=0*[1-9]/m.test(code)) found.push('vram');
  // A chain: an entity or prefab with more than one tween line (an entity that is `like` a prefab takes the prefab's tween
  // lines only when it has none of its own, so a prefab's count is the one), or a tween with with= or more=. A script
  // that names tween and more or with may make one: it brings the part too.
  if (script ? /['"`]tween['"`]/.test(code) && /\b(more|with)\b/.test(code) : /^\s+tween\b.*\s(with|more)=/m.test(code) || code.split(/^(?=\S)/m).some((e) => (e.match(/^\s+tween(\s|$)/gm)?.length ?? 0) > 1)) found.push('chain');
  if (found.includes('caret') && (script ? /\b(edit|lines)\b/ : /^\s+field\b.*\s(edit=(?!0*(\s|$))|lines=)/m).test(code)) found.push('edit');
  if (found.includes('edit') && (script ? /\blines\b/ : /^\s+field\b.*\slines=/m).test(code)) found.push('rows');
  if (found.includes('widgets') && !found.includes('ui')) found.push('ui');
  if (found.includes('ui') || (script ? /['"`]button['"`]/ : /^\s+button(\s|$)/m).test(code)) found.push('hover');
  if (script ? /['"`]crowd['"`]/.test(code) : crowded(code)) found.push('crowd');
  if (script ? /['"`]oneway['"`]/.test(code) : /^\s+oneway(\s|$)/m.test(code)) found.push('oneway');
  if (script ? /['"`]crop['"`]/.test(code) : /^\s+crop(\s|$)/m.test(code)) found.push('crop');
  if (script ? /['"`]trigger['"`]/.test(code) && /\bexit\b/.test(code) : /^[ \t]+trigger\b([^\n]*[ \t]exit=|([ \t]+(?!#(?![\w-]))[^\s=]+){4})/m.test(code)) found.push('exit');
  if (script && /\.ray\s*\(/.test(code)) found.push('ray');
  if (script ? /['"`](?=a?[wsd])[wasd]+['"`]/.test(code) : /^\s+button\b.*[\s=][wsd](\s|$)/m.test(code)) found.push('letters');
  if (script ? /['"`]blocked['"`]/.test(code) : /^\s+blocked(\s|$)/m.test(code)) found.push('blocked');
  if (script ? /['"`]pass['"`]/.test(code) : /^\s+pass(\s|$)/m.test(code)) found.push('pass');
  if (script ? /['"`]surface['"`]/.test(code) : /^\s+surface(\s|$)/m.test(code)) found.push('surface');
  if (script ? /\.paused\b|['"`](menu|pause|resume)['"`]/.test(code) : /^\s+menu(\s|$)|^\s+(trigger|button|timer|when)\b.*[\s=+](pause|resume)(\s|\+|$)/m.test(code)) found.push('pause');
  // The 2D view's small parts (2026-12-17): the camera held inside the level, a sprite's opacity, its parallax, and (2026-12-23) its layer.
  if (script ? /['"`]camera['"`]/.test(code) && /\blimit\b/.test(code) : /^\s+camera\b.*\slimit=/m.test(code)) found.push('limit');
  if (script ? /\balpha\b/.test(code) : /^\s+sprite\b.*\salpha=|\bsprite\.alpha\b/m.test(code)) found.push('alpha');
  if (script ? /\bparallax\b/.test(code) : /^\s+sprite\b.*\sparallax=/m.test(code)) found.push('parallax');
  if (script ? /['"`]sprite['"`]/.test(code) && /\blayer\b/.test(code) : /^\s+sprite\b.*\slayer=/m.test(code)) found.push('layer');
  if (found.includes('round') && (script || code.split(/^(?=\S)/m).some((e) => /^\s+poly\s+(?!turned\b)\S/m.test(e) ? /^\s+rot\b/m.test(e) : /^\s+round\b/m.test(e) && !/^\s+box\s+(\S+)\s+\1(\s|$)/m.test(e)))) found.push('capsule');
  // The camera's arm: an eye that keeps clear of walls, eases, is dragged, or stands turned off a quarter (the keys walk by it).
  if (script ? /['"`]eye['"`]/.test(code) && /\b(wall|ease|drag|turn)\b/.test(code) : (code.match(/^\s+eye\b.*/gm) ?? []).some((l) => /\s(wall|ease|drag)=(?!0*(\.0*)?(\s|$))/.test(l) || Number(/\sturn=(\S+)/.exec(l)?.[1] ?? 0) % 90 !== 0)) found.push('arm');
  if (script ? found.includes('particles') : /^\s+particles\b.*\s(to|grow|image|add|hit)=/m.test(code)) found.push('sparks');
  if (script ? /\bkit\/\w/.test(code) : /^\s+sound\b.*[:=\s]kit\/\w/m.test(code)) found.push('synth');
  if (script ? found.includes('audio') : /^\s+sound\b.*(:[\w./-]+[@^~#!]|\s(tracks|buses|fade)=)/m.test(code)) found.push('mix');
  if (script ? /\b(fade|mix)\b|['"`]ik['"`]/.test(code) : /^[ \t]+(clip\b(.*[ \t](fade|mix)=|([ \t]+[^\s=]+){5})|ik[ \t])/m.test(code)) found.push('pose');
  return found;
}

/**
 * Whether a game has words or pictures that stand in a 3D scene, or something pinned to its own place on the screen (the
 * part `sign`): a scene with an eye has an entity or prefab with a label or a sprite's image and no pin (nor is it a cell of
 * a grid); a script of a 3D game makes a label or names an image; or some scene or script says `pin pos`, `pin edge` or `flat`.
 */
export function signed(files: [file: string, text: string][], three: boolean): boolean {
  const code = files.map(([f, t]) => [f, codeOf(f, t)] as const), scripts = code.filter(([f]) => f.endsWith('.ts')).map(([, t]) => t).join('\n'), any = /['"`]eye['"`]/.test(scripts);
  if (/\bwhere\s*[:=]\s*['"`](pos|edge)['"`]|\bflat\s*[:=](?!=)/.test(scripts) || (three && /\blabel\s*:|['"`]label['"`]\s*,\s*[^)\s]|\bimage\s*[:=](?!=)/.test(scripts))) return true;
  return code.some(([f, t]) => f.endsWith('.kiln') && (/^[ \t]+pin[ \t]+(where=)?(pos|edge)(\s|$)|^[ \t]+(sprite|label)\b.*[ \t]flat=|^[ \t]+label([ \t]+(?!#(?![\w-]))\S+){3}/m.test(t)
    || (three && (any || /^\s+eye(\s|$)/m.test(t)) && t.split(/^(?=\S)/m).some((b) => /^[ \t]+(label\s|sprite\b.*\.(svg|png|jpe?g|webp|gif)([?\s]|$))/im.test(b) && !/^\s+(pin|in)(\s|$)/m.test(b)))));
}

/**
 * Write a folder that any static web host can serve (the developer's side panel is hidden
 * unless `panel`): the player, the engine modules it
 * needs, and every file next to the scene (scenes, scripts, images).
 *   OUT/index.html, OUT/config.json, OUT/engine/..., OUT/game/...
 * Returns the paths written, relative to OUT, and the names of files it left out.
 */
/**
 * Asset files a scene names on another site (an http or https address ending in a file type a game carries, as
 * ASSETS; a sound's @ ^ ~ # ! after it are not part of it). A build does not carry them: the player loads them from
 * that site. A link a label opens or a relay address is not an asset and is not listed.
 */
export function remoteFiles(text: string): string[] {
  const found = text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
    .match(/\bhttps?:\/\/[^\s,]+?\.(?:svg|png|jpe?g|webp|gif|obj|gltf|glb|bin|json|mp3|ogg|wav|ttf|otf|woff2?)(?=[\s,@^~#!]|$)/gim);
  return [...new Set(found ?? [])].sort();
}

/**
 * A service worker (sw.js beside the page) for a host that sends no headers of its own choosing, as GitHub Pages: it answers
 * every request of the page from the network with the headers that make the page cross-origin isolated, which threads need.
 * It keeps nothing. `coep`: require-corp, which every browser knows; credentialless lets a picture of another site in.
 */
export const isolator = (coep: 'require-corp' | 'credentialless'): string => `addEventListener('install',()=>skipWaiting());addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{const q=e.request;if(new URL(q.url).origin!==location.origin)return;
e.respondWith(fetch(q).then(r=>{if(!r.status||r.type==='opaque')return r;const h=new Headers(r.headers);h.set('Cross-Origin-Opener-Policy','same-origin');h.set('Cross-Origin-Embedder-Policy','${coep}');h.set('Cross-Origin-Resource-Policy','same-origin');return new Response(r.body,{status:r.status,statusText:r.statusText,headers:h})}))});
`;
// The page's half: the first visit starts the worker and opens the page once more, now through it. Once a tab: where that does not
// isolate the page (a browser without the header, a host that already refuses), the game runs on one thread. Not in a frame,
// which its outer page would have to isolate.
const ISOLATE = `<script>
  if (!self.crossOriginIsolated && self.isSecureContext && navigator.serviceWorker && self === top) navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    let first = false;
    try { first = !sessionStorage.getItem('kiln isolated'); sessionStorage.setItem('kiln isolated', '1'); } catch { /* nothing kept: it could go on for ever */ }
    if (first) location.reload();
  }).catch(() => {});
</script>
`;

const PLAYER_TAG = '<script type="module" src="engine/web/player.js"></script>';
/** What a `live` page (a shared game, whose text can be changed on the page) keeps of `play`: changing it, and the hints that say how to mend what is wrong. */
const LIVE = new Set(['web/player.ts', 'web/shaderfiles.ts', 'src/scene.ts', 'src/expect.ts']);
/** What the player asks for later than its start: the 3D view (by a scene with an eye), a session, sound, play's panel. */
export const LATER = new Set(['web/view3.ts', 'web/netplay.ts', 'web/audio.ts', 'web/synth.ts', 'web/inspect.ts']);
/**
 * The page's half of a quick start (2026-12-22): a script that asks at once for all that the start scene needs. Without it
 * the browser learns of each file only from the one before, a dozen times over: the player, its modules, config.json, the
 * scene, the parts, the physics and its WebAssembly, the 3D view, its renderer. It only fetches: what runs, and in what
 * order, is as before. Asked for is what the player is sure to load (a file asked for and not used is waste, and Chrome
 * warns of it), so what a script may bring while the game runs is left to be found then. After the import map, which an
 * older browser refuses once a module has loaded. A page opened on another scene (?scene=) asks for no scene ahead.
 */
function ahead(start: string, scene: string, imports: Map<string, { now: string[]; later: string[] }>, written: string[]): string {
  /** Modules and all they import whole, as built files. */
  const whole = (from: string[]): string[] => {
    const all = new Set(from.filter((f) => imports.has(f)));
    for (const f of all) for (const d of imports.get(f)!.now) all.add(d);
    return [...all].map((f) => `engine/${f.replace(/\.ts$/, '.js')}`);
  };
  const has = (re: RegExp): boolean => re.test(scene), eye = has(/^\s+eye(\s|$)/m), physics = physicsOf(scene);
  const modules = whole(['web/player.ts', ...imports.get('web/player.ts')!.later.filter((f) => !LATER.has(f)), ...(eye ? ['web/view3.ts', 'web/arm.ts', ...(has(/^\s+shader\s/m) ? ['web/shader3.ts'] : [])] : []),
    ...(physics ? ['src/rigid.ts', ...(eye ? [] : ['src/flat.ts']), ...(has(/^\s+rigid\s+(shape=)?(hull|mesh)(\s|$)/m) ? ['src/shapes.ts'] : [])] : [])]);
  const own = physics ? written.filter((f) => f.startsWith(`engine/backends/${physics}/`)) : [];
  modules.push(...own.filter((f) => /\.m?js$/.test(f) && !f.endsWith('/worker.js')));
  modules.push(...[...scene.matchAll(/^use\s+(\S+)\s*$/gm)].map((m) => `game/${posix.normalize(m[1]).replace(/\.ts$/, '.js')}`).filter((f) => written.includes(f)));
  // One build of the physics, or two: without threads (NAME-compat.wasm) and, for an isolated page, with them.
  const wasm = own.filter((f) => f.endsWith('.wasm')), plain = wasm.find((f) => f.includes('-compat')) ?? wasm[0], threaded = wasm.find((f) => !f.includes('-compat')) ?? plain;
  const list = (l: string[]): string => JSON.stringify([...new Set(l)]);
  // The scene's own shaders (src/shader.ts), which its first picture is drawn with.
  const shaders = [...scene.matchAll(/^\s+shader\s+(?:file=)?(\S+\.gdshader)/gm)].map((m) => `game/${m[1]}`).filter((f) => written.includes(f));
  const gpu = eye ? `.concat(navigator.gpu ? ${list(whole(['web/gpu.ts']))} : ${list(whole(['web/gpu.ts', 'web/gl.ts']))})` : '';
  return `<script>
  // Everything the start scene needs, asked for at once and not one after another (src/build.ts \`ahead\`).
  {
    const ask = (href, rel, as) => { const l = document.createElement('link'); l.rel = rel; if (as) { l.as = as; l.crossOrigin = ''; } l.href = href; document.head.append(l); };
    for (const f of new Set(${list(modules)}${gpu})) ask(f, 'modulepreload');
    if (!/[?&]scene=/.test(location.search)) for (const f of ['config.json', ${[`game/${start}`, ...new Set(shaders)].map((f) => JSON.stringify(f)).join(', ')}${wasm.length ? `, ${plain === threaded ? JSON.stringify(plain) : `self.crossOriginIsolated ? ${JSON.stringify(threaded)} : ${JSON.stringify(plain)}`}` : ''}]) ask(f, 'preload', 'fetch');
  }
</script>
`;
}

export function build(sceneFile: string, outDir: string, opts: { panel?: boolean; edition?: Edition; scriptMs?: number; isolate?: boolean; ahead?: boolean; /** The player keeps what `play` does when a file changes: the page of `kiln share` (src/share.ts), never a game's own build. */ live?: boolean; /** Shaders go as the game has them (a link: the page that opens it reads them). */ asWritten?: boolean } = {}): { written: string[]; skipped: string[]; remote: string[]; warnings: string[]; parts: string[]; engineBytes: number; engineGzip: number; manifest: string } {
  const written: string[] = [];
  // engineGzip: what a host that compresses each file sends (gzip level 9), the transfer a player waits for.
  let engineBytes = 0, engineGzip = 0;
  const put = (rel: string, data: string | Buffer): void => {
    const path = join(outDir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    written.push(rel);
    if (rel.startsWith('engine/')) { engineBytes += Buffer.byteLength(data); engineGzip += gzipped(data); }
  };

  const gameDir = dirname(resolve(sceneFile));
  const scenes: string[] = [];
  const skipped: string[] = [];
  // Lines for the one who builds, as `W Kxxx ...` (src/cli.ts prints them).
  const warnings: string[] = [];
  const parts = new Set<string>();
  const texts: [string, string][] = [];
  const copy = (rel: string): void => {
    if (written.includes(`game/${rel}`)) return;
    mkdirSync(dirname(join(outDir, 'game', rel)), { recursive: true });
    copyFileSync(join(gameDir, rel), join(outDir, 'game', rel));
    written.push(`game/${rel}`);
  };
  for (const f of readdirSync(gameDir).sort()) {
    const path = join(gameDir, f);
    if (!statSync(path).isFile()) continue;
    if (f === '.kiln-undo.json') continue; // apply's undo record: the folder's, not the game's
    if (!ASSETS.test(f)) { skipped.push(f); continue; }
    if (/\.(gltf|glb)$/i.test(f)) for (const p of modelParts(readFileSync(path))) parts.add(p);
    if (/\.(kiln|ts)$/.test(f)) { const text = readFileSync(path, 'utf8'); texts.push([f, text]); for (const p of usedParts(f, text)) parts.add(p); }
    if (f.endsWith('.kiln')) scenes.push(f);
    if (f.endsWith('.kiln') && /^world\b.*\splayers=([2-9]|[1-9]\d)\b/m.test(readFileSync(path, 'utf8'))) parts.add('net');
    if (f.endsWith('.ts')) put(`game/${f.replace(/\.ts$/, '.js')}`, toJs(readFileSync(path, 'utf8')));
    else copy(f);
    if (/\.(gltf|glb)$/i.test(f)) for (const rel of sidecars(readFileSync(path)).files) if (rel.includes('/') && existsSync(join(gameDir, rel))) copy(rel);
  }

  // (Until 2026-12-22 a built game drew one as its box: `build` said the player loads it from there, and left out what reads it.)
  if (texts.some(([f, t]) => FAR_MODEL.test(codeOf(f, t)))) for (const p of MODEL_PARTS) parts.add(p);

  // With levels of detail (`sky lod`) every model goes with its `.lod` (src/lod.ts), and with compressed images (`sky vram`)
  // with a `.bc` and an `.etc2` (src/vram.ts), made here: the player never simplifies or compresses.
  for (const f of written.filter((w) => /^game\/[^/]+\.(gltf|glb)$/i.test(w))) for (const [ext, make] of Object.entries(SIDE)) if (parts.has(ext === 'lod' ? 'lod' : 'vram')) put(`${f}.${ext}`, Buffer.from(make(join(gameDir, f.slice(5)))));

  // A box that a rot or quat turns: the step's test of whether something meets one so (`turned`), turnbox.ts where
  // something does (round.ts builds on it, so it comes with that too), and round.ts's capsules where a script may turn a
  // polygon.
  if (texts.some(([f, t]) => f.endsWith('.kiln') && /^prefab\s/m.test(t)) && texts.some(([f, t]) => f.endsWith('.ts') && /\bspawn\b/.test(codeOf(f, t)))) parts.add('make');
  const turns = texts.filter(([f, t]) => (f.endsWith('.ts') ? /['"`](rot|quat)['"`]/.test(codeOf(f, t)) : t.split(/^(?=\S)/m).some(turnsBox)));
  if (turns.length) parts.add('turned');
  if (parts.has('round') || turnedMet(texts)) parts.add('turnbox');
  if (parts.has('round') && turns.some(([f]) => f.endsWith('.ts'))) parts.add('capsule');

  // A value no component takes (K104) is found here in a game without scripts (they may give a component fields the engine does not know), and its page does
  // not look for it again (`checks`, src/scene.ts): the game's scene is not built with one, another in the folder is told of.
  const scripted = texts.some(([f]) => f.endsWith('.ts'));
  if (!scripted) for (const f of scenes) try { parseScene(readFileSync(join(gameDir, f), 'utf8'), f); } catch (e) {
    const wrong = e instanceof KilnFail ? e.diags.filter((d) => d.code === 'K104' && !d.msg.startsWith('anim clips')) : [];
    if (wrong.length && f === basename(sceneFile)) throw new KilnFail(wrong);
    warnings.push(...wrong.map((d) => fmtDiag(d).replace('E', 'W')));
  }

  // A scene that names a physics backend ships it, and the engine's side of it.
  const named = backendsOf(gameDir, scenes, warnings, opts.scriptMs);
  // Each built scene names the backend chosen here, so the page loads that one and does not choose again.
  scenes.forEach((f, i) => { const t = readFileSync(join(gameDir, f), 'utf8'), s = stamp(t, named[i]!); if (s !== t) writeFileSync(join(outDir, 'game', f), s); });
  const backends = new Set(named.filter((n) => n in BACKEND_FILES));
  // Under a named edition (docs/EDITIONS.md rule 1, a game of a lower edition runs under a higher one): the game's own
  // parts and every part of that edition. Lite refuses a game that needs Standard, as `check --edition lite` does.
  if (opts.edition) {
    const scripts = texts.filter(([f]) => f.endsWith('.ts'));
    if (opts.edition === 'lite') for (const [f, t] of texts) {
      const list = f.endsWith('.kiln') ? needs(parseScene(t, f), t, scripts) : [];
      if (lowest(list) !== 'lite') throw new Error(`${f} needs Standard (${why(list).join('; ')}); the edition is lite`);
    }
    for (const p of EVERY) if (opts.edition === 'standard' || !STANDARD_PARTS.includes(p)) (p in BACKEND_FILES ? backends : parts).add(p);
  }
  // A game's shaders are read here (src/shadertext.ts) and go as what came of it, so that the game needs no reader. Where the reader goes with it (a whole edition), as they are.
  for (const w of written.filter((w) => w.endsWith('.gdshader'))) {
    const f = w.slice(5), sh = compile(readFileSync(join(gameDir, f), 'utf8'), f);
    for (const x of sh.faults) if (!x.warn) warnings.push(`W K410 ${f}:${x.line} ${x.msg}${x.hint ? ` (hint: ${x.hint})` : ''}`);
    if (!parts.has('gdshader') && !opts.asWritten) writeFileSync(join(outDir, w), packed(sh));
  }
  for (const name of backends) { parts.add(name); parts.add('rigid'); }
  // Particles in a 3D view are drawn by what is marked `sparks`.
  if (parts.has('3d') && parts.has('particles')) parts.add('sparks');
  if (parts.has('3d') && parts.has('art')) parts.add('paved');
  if (signed(texts, parts.has('3d'))) parts.add('sign');
  // A mark that is not a part, so a game's parts read the same: the definitions of rigid bodies (`body`), carried by a game
  // with a backend or that names one of them.
  const marks = new Set(parts);
  if (parts.has('rigid') || texts.some(([f, t]) => (f.endsWith('.ts') ? /['"`](rigid|joint|impulse|force|drive)['"`]/ : /^\s+(rigid|joint|impulse|force|drive)(\s|$)/m).test(codeOf(f, t)))) marks.add('body');
  // A backend that hands its bodies over in one block (box2d, box3d): src/rigid.ts then reads that, not body by body.
  if (parts.has('box2d') || parts.has('box3d')) marks.add('block');
  // A script's own turns: k.sinCos.
  const sines = texts.some(([f, t]) => f.endsWith('.ts') && /\bsinCos\b/.test(codeOf(f, t)));
  if (sines || parts.has('car')) marks.add('sines');
  if (scripted) marks.add('checks');
  // Point lights, in the two renderers and web/view3.ts: a scene's or a script's `light`, or a model's own.
  if (['gltf', 'cluster', 'spot', 'shade'].some((p) => parts.has(p)) || texts.some(([f, t]) => (f.endsWith('.ts') ? /['"`]light['"`]/ : /^\s+light(\s|$)/m).test(codeOf(f, t)))) marks.add('light');
  // What turns: these parts take their sines from src/fx.ts, turnbox.ts its turn by a quaternion from the step.
  if (sines || TURNS.some((p) => parts.has(p)) || texts.some(([f, t]) => (f.endsWith('.ts') ? /['"`](quat|rigid)['"`]/ : /^\s+(quat|rigid)(\s|$)/m).test(codeOf(f, t)))) marks.add('quat');

  // Engine: what the player imports, found by following imports after types are stripped;
  // of the parts it fetches later, only the ones this game uses. Engine files go out
  // squeezed (no comments, no indentation); a game's own scripts go out as written.
  const todo = ['web/player.ts'], seen = new Set(todo);
  // What each module of the build imports whole, and what it asks for with import(): for `ahead`.
  const imports = new Map<string, { now: string[]; later: string[] }>();
  while (todo.length) {
    const rel = todo.pop()!;
    const code = stripTypeScriptTypes(readFileSync(join(ROOT, rel), 'utf8'));
    const js = unplay(rel, opts.live && LIVE.has(rel) ? code.replace(/\/\*\/?play\*\//g, '') : code, marks);
    const path = (m: RegExpMatchArray): string => posix.normalize(posix.join(posix.dirname(rel), `${m[2]}.ts`));
    imports.set(rel, { now: [...js.matchAll(IMPORT)].map(path), later: [...js.matchAll(LAZY)].map(path) });
    for (const dep of Object.values(imports.get(rel)!).flat()) {
      if (seen.has(dep) || (dep in PARTS && !parts.has(PARTS[dep]))) continue;
      seen.add(dep);
      todo.push(dep);
    }
    put(`engine/${rel.replace(/\.ts$/, '.js')}`, squeezed((/^src\/(world|pose|stay|ui)\.ts$/.test(rel) ? js.replace(DOC, "$1''") : js).replace(IMPORT, "$1$2.js'").replace(LAZY, "$1$2.js'")));
  }

  for (const name of backends) {
    const index = unplay(`backends/${name}/index.ts`, toJs(readFileSync(join(ROOT, `backends/${name}/index.ts`), 'utf8')), marks);
    put(`engine/backends/${name}/index.js`, squeezed(index));
    for (const rel of BACKEND_SCRIPTS[name] ?? []) put(`engine/backends/${name}/${rel.replace(/\.ts$/, '.js')}`, squeezed(toJs(readFileSync(join(ROOT, 'backends', name, rel), 'utf8'))));
    for (const rel of BACKEND_FILES[name]) {
      const from = join(ROOT, 'backends', name, rel);
      if (!existsSync(from)) throw new Error(`physics backend '${name}' is not installed (install it once: npm ci --prefix backends/${name})`);
      const bytes = readFileSync(from);
      put(`engine/backends/${name}/${rel}`, rel.endsWith('.wasm') ? unnamed(bytes) : bytes);
    }
    if (name in INLINED) {
      const rel = INLINED[name]!, file = `${basename(rel, '.mjs')}.wasm`, { js, wasm } = outlined(readFileSync(join(ROOT, 'backends', name, rel), 'utf8'), file);
      put(`engine/backends/${name}/${rel}`, js);
      put(`engine/backends/${name}/${posix.dirname(rel)}/${file}`, wasm);
    }
  }

  const remote = [...new Set(texts.filter(([f]) => f.endsWith('.kiln')).flatMap(([, t]) => remoteFiles(t)))].sort();
  const page = readFileSync(join(ROOT, 'web/index.html'), 'utf8').replace('engine/web/player.ts', 'engine/web/player.js');
  if (opts.isolate) {
    if (!parts.has('box2d') && !parts.has('box3d')) throw new Error('--isolate is for the threads of rigid bodies on Box2D or Box3D, and this game has none');
    put('sw.js', isolator(remote.length ? 'credentialless' : 'require-corp'));
  }
  const start = basename(sceneFile), first = readFileSync(join(outDir, 'game', start), 'utf8');
  const asks = opts.ahead === false ? '' : ahead(start, first, imports, written);
  put('index.html', (opts.isolate ? page.replace('<head>\n', `<head>\n${ISOLATE}`) : page).replace(PLAYER_TAG, `${asks}${PLAYER_TAG}`));
  put('config.json', JSON.stringify({ scene: basename(sceneFile), input: false, built: true, scenes, nav: parts.has('nav'), parent: parts.has('parent'), rules: parts.has('rules'), clips: parts.has('clips'), car: parts.has('car'), round: parts.has('round'), turnbox: parts.has('turnbox'), particles: parts.has('particles'), panel: !!opts.panel }));
  parts.delete('rigid'); // it is the backend's other half, not a part of its own

  // The manifest (ROADMAP N4): every published file with its SHA-256, and where it came from
  // when that is known. Its own hash names the build: the same input gives the same bytes, on
  // every OS, so two builds are the same game exactly when their manifest hashes are equal.
  const kiln = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).license as string;
  const given: Map<string, Credit> = existsSync(join(gameDir, 'ASSETS.md')) ? credits(readFileSync(join(gameDir, 'ASSETS.md'), 'utf8')) : new Map();
  const PKG = /^engine\/backends\/([^/]+)\/(node_modules\/((?:@[^/]+\/)?[^/]+))\//;
  const files: ManifestFile[] = [...new Set(written)].sort().map((rel) => {
    const data = readFileSync(join(outDir, rel));
    const f: ManifestFile = { path: rel, bytes: data.length, sha256: sha256(data) };
    const pkg = rel.match(PKG), own = /^engine\/backends\/([^/]+)\/(?!index\.js$|worker\.js$)/.exec(rel)?.[1];
    if (own && own in BACKEND_SOURCE && !pkg) {
      Object.assign(f, BACKEND_SOURCE[own]);
    } else if (pkg) {
      const meta = JSON.parse(readFileSync(join(ROOT, 'backends', pkg[1], pkg[2], 'package.json'), 'utf8'));
      f.source = `${pkg[3]}@${meta.version}`;
      if (meta.license) f.license = meta.license;
    } else if (rel.startsWith('engine/') || rel === 'index.html' || rel === 'config.json') {
      f.source = 'kiln';
      f.license = kiln;
    } else if (rel.startsWith('game/') && given.has(rel.slice(5))) {
      const { spec, ...c } = given.get(rel.slice(5))!;
      Object.assign(f, c);
      // The spec by its bytes: the file it names in the game folder, or the SHA-256 written in.
      if (spec) {
        const from = /^[0-9a-f]{64}$/.test(spec) ? spec : existsSync(join(gameDir, spec)) ? sha256(readFileSync(join(gameDir, spec))) : undefined;
        if (!from) throw new Error(`ASSETS.md: the spec of ${rel.slice(5)}, ${spec}, is not a file in ${gameDir} nor a SHA-256`);
        const seed = f.seed;
        delete f.seed;
        Object.assign(f, { specSha256: from }, seed !== undefined ? { seed } : {});
      }
    }
    return f;
  });
  const text = '{"kilnManifest":1,"files":[\n' + files.map((f) => JSON.stringify(f)).join(',\n') + '\n]}\n';
  writeFileSync(join(outDir, MANIFEST), text);
  written.push(MANIFEST);
  return { written, skipped, remote, warnings, parts: [...parts].sort(), engineBytes, engineGzip, manifest: sha256(text) };
}
