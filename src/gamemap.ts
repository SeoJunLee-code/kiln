// A game folder in a few lines, so an agent need not open every file to find its way:
// which scenes there are and what each holds, which scripts and what they define, what loads
// what, and which scene comes first. `focus` turns it into an index of one name: the lines
// that define it and the lines that use it, in every scene, script and input of the folder.
// It reads text only; it runs nothing.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';

const ASSET = /[\w./-]+\.(png|svg|jpe?g|webp|wav|mp3|ogg|obj|glb|gltf|gdshader)\b/g;
const FIRST = ['main', 'menu', 'title', 'start', 'level1', 'game'];

export interface SceneInfo {
  file: string; entities: number; prefabs: number; tiles: number; expects: number;
  uses: string[]; loads: string[]; assets: string[]; input: boolean; cases: string[];
}
export interface ScriptInfo { file: string; components: string[]; systems: number; reads: string[]; imports: string[] }

/** The parts of one scene, from its text. */
export function sceneInfo(file: string, text: string, others: string[]): SceneInfo {
  const stem = basename(file).replace(/\.kiln$/, '');
  return {
    file: basename(file),
    entities: (text.match(/^entity /gm) ?? []).length,
    prefabs: (text.match(/^prefab /gm) ?? []).length,
    tiles: (text.match(/^\s+tiles\b/gm) ?? []).length,
    expects: (text.match(/^expect /gm) ?? []).length,
    uses: [...text.matchAll(/^use\s+(\S+)/gm)].map((m) => m[1].replace(/^\.\//, '')),
    loads: [...new Set([...text.matchAll(/load:([\w./-]+\.kiln)/g)].map((m) => m[1]))],
    assets: [...new Set(text.replace(/^use .*$/gm, '').match(ASSET) ?? [])],
    input: others.includes(`${stem}.input`),
    cases: others.filter((f) => f.startsWith(`${stem}.`) && f.endsWith('.input') && f !== `${stem}.input` && !others.includes(f.replace(/\.input$/, '.kiln'))).map((f) => f.slice(stem.length + 1, -6)),
  };
}

/** What a script defines and reads, from its text. */
export function scriptInfo(file: string, text: string): ScriptInfo {
  const strings = (s: string): string[] => [...s.matchAll(/(['"])([\w-]+)\1/g)].map((m) => m[2]);
  const reads = new Set<string>();
  for (const m of text.matchAll(/\.(?:get|has|add|drop)\(\s*[^,()]+,\s*(['"])([\w-]+)\1/g)) reads.add(m[2]);
  for (const m of text.matchAll(/\.query\(([^)]*)\)/g)) for (const n of strings(m[1])) reads.add(n);
  const components = [...text.matchAll(/\.component\(\s*(['"])([\w-]+)\1\s*,\s*(['"`])(?:(?!\3)[^\\]|\\.)*\3\s*(?:,\s*(\[[^\]]*\]))?/g)]
    .map((m) => `${m[2]}(${[...(m[4] ?? '').matchAll(/name:\s*['"](\w+)['"]/g)].map((f) => f[1]).join(',')})`);
  return {
    file, components, systems: (text.match(/\.system\(/g) ?? []).length,
    reads: [...reads].filter((r) => !components.some((c) => c.startsWith(`${r}(`))).sort(),
    imports: [...text.matchAll(/from\s+(['"])(\.[^'"]+)\1/g)].map((m) => m[2]),
  };
}

/** The scene a player starts in: one nothing loads, by the usual names first. */
export function entryOf(scenes: SceneInfo[]): string | undefined {
  const loaded = new Set(scenes.flatMap((s) => s.loads));
  const free = scenes.filter((s) => !loaded.has(s.file)).map((s) => s.file);
  // By the usual names, then a scene with an input of its own (it is played), then the first.
  const pick = (list: string[]): string | undefined => FIRST.map((n) => `${n}.kiln`).find((n) => list.includes(n))
    ?? list.find((f) => scenes.find((s) => s.file === f)?.input) ?? list[0];
  return pick(free) ?? pick(scenes.map((s) => s.file));
}

/** The file in a game folder that says which scene the game starts in: {"start": "title.kiln"}. */
export const PROJECT = 'kiln.json';

/**
 * The scene a game folder starts in, the one `run`, `play`, `build`, `prove` and `done` open when
 * given the folder: what kiln.json names (`start`), else the only scene, else `entryOf`'s pick
 * (one nothing loads, by the usual names). `declared`: kiln.json said so. `error`: kiln.json is
 * there but cannot be read or names no scene of the folder (S2 2026-12-10: three games of three
 * scenes each could not be started without naming one).
 */
export function startScene(dir: string): { scene?: string; declared: boolean; error?: string } {
  const files = readdirSync(dir).sort(), scenes = files.filter((f) => f.endsWith('.kiln'));
  if (files.includes(PROJECT)) {
    let start: unknown;
    try { start = JSON.parse(readFileSync(join(dir, PROJECT), 'utf8')).start; } catch (e) { return { declared: true, error: `${PROJECT}: ${(e as Error).message.split('\n')[0]}` }; }
    if (typeof start !== 'string') return { declared: true, error: `${PROJECT} has no "start" (hint: {"start": "${scenes[0] ?? 'main.kiln'}"})` };
    if (!scenes.includes(start)) return { declared: true, error: `${PROJECT} starts the game in '${start}', which is not a scene of the folder${scenes.length ? ` (hint: ${scenes.join(', ')})` : ''}` };
    return { scene: start, declared: true };
  }
  if (scenes.length <= 1) return { scene: scenes[0], declared: false };
  return { scene: entryOf(scenes.map((f) => sceneInfo(f, readFileSync(join(dir, f), 'utf8'), files))), declared: false };
}

/** A scene file as a command takes it: the file itself, or for a folder the scene it starts in. Throws with what is wrong. */
export function sceneOf(target: string): string {
  if (!existsSync(target) || !statSync(target).isDirectory()) return target;
  const s = startScene(target);
  if (s.error) throw new Error(s.error);
  if (!s.scene) throw new Error(`no .kiln scene in ${target}`);
  return join(target, s.scene);
}

const hasScenes = (dir: string): boolean => { try { return readdirSync(dir).some((f) => f.endsWith('.kiln')); } catch { return false; } };

/** The folders right inside `dir` that have scenes, as named from here. */
export function gamesBelow(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules' && hasScenes(join(dir, d.name)))
      .map((d) => relative(process.cwd(), join(dir, d.name)).split(sep).join('/') || d.name).sort();
  } catch { return []; }
}

/**
 * The game meant where `file` was left out, or names nothing here: this folder when it has scenes, else the one folder in it
 * that does (./game, where `new` was told to put it). `writes`: the paths an apply writes; it is that folder's apply only when
 * each is plainly of that game. Undefined: `file` stands as it is.
 */
export function gameHere(file?: string, writes?: string[]): string | undefined {
  const none = file === undefined || file === '.' || file === './';
  if (!none && existsSync(file)) return undefined;
  if (hasScenes('.')) {
    if (none) return file === undefined && !writes ? '.' : undefined;
    // game/main.kiln, asked for from inside game.
    const inner = file.replace(/^\.\//, '').split('/');
    return inner.length > 1 && inner[0] === basename(process.cwd()) && existsSync(inner.slice(1).join('/')) ? inner.slice(1).join('/') : undefined;
  }
  const below = gamesBelow('.');
  if (below.length !== 1) return undefined;
  const [game] = below;
  if (!none) return existsSync(join(game, file)) || writes?.includes(`${game}/${file}`) ? `${game}/${file.replace(/^\.\//, '')}` : undefined;
  return !writes || writes.every((p) => p.startsWith(`${game}/`) || existsSync(join(game, p)) || (!p.includes('/') && !existsSync(p))) ? game : undefined;
}

/** Files of the folder (and its subfolders, two levels) that are game text. */
function textFiles(dir: string, depth = 0, prefix = ''): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { if (depth < 2) out.push(...textFiles(full, depth + 1, `${prefix}${name}/`)); continue; }
    if (/\.(kiln|input|ts|js)$/.test(name)) out.push(`${prefix}${name}`);
  }
  return out;
}

/** The `map` command. `target` is the game folder or one of its files. */
export function gameMap(target: string, focus?: string): { text: string; code: number } {
  if (!existsSync(target)) return { text: `E K001 map: nothing at '${target}' (hint: give the game folder)\nfail\n`, code: 2 };
  const dir = statSync(target).isDirectory() ? target : dirname(target);
  const files = textFiles(dir);
  if (focus !== undefined) return { text: index(dir, files, focus), code: 0 };
  const top = files.filter((f) => !f.includes('/'));
  const scenes = top.filter((f) => f.endsWith('.kiln')).map((f) => sceneInfo(f, readFileSync(join(dir, f), 'utf8'), top));
  const scripts = files.filter((f) => /\.(ts|js)$/.test(f)).map((f) => scriptInfo(f, readFileSync(join(dir, f), 'utf8')));
  const start = startScene(dir), entry = start.scene ?? entryOf(scenes);
  const out: string[] = [];
  if (start.error) out.push(`E K001 ${start.error}`);
  for (const s of [...scenes].sort((a, b) => (a.file === entry ? -1 : b.file === entry ? 1 : 0))) {
    const missing = [...s.loads, ...s.uses, ...s.assets].filter((f) => !existsSync(join(dir, f)));
    out.push([
      `${s.file}${s.file === entry ? (start.declared ? ' (first, kiln.json)' : ' (first)') : ''}`,
      `entities=${s.entities}${s.tiles ? `+tiles` : ''}`, s.prefabs ? `prefabs=${s.prefabs}` : '', `expects=${s.expects}`,
      s.input ? 'input' : 'no-input', s.cases.length ? `cases=${s.cases.join(',')}` : '',
      s.uses.length ? `uses=${s.uses.join(',')}` : '', s.loads.length ? `loads=${s.loads.join(',')}` : '',
      s.assets.length ? `assets=${s.assets.join(',')}` : '', missing.length ? `MISSING=${missing.join(',')}` : '',
    ].filter(Boolean).join(' '));
  }
  for (const s of scripts) {
    const by = scenes.filter((x) => x.uses.includes(s.file)).map((x) => x.file);
    out.push([`${s.file}`, s.components.length ? `defines=${s.components.join(',')}` : '', `systems=${s.systems}`,
      s.reads.length ? `reads=${s.reads.join(',')}` : '', s.imports.length ? `imports=${s.imports.join(',')}` : '', by.length ? `used-by=${by.join(',')}` : 'used-by=none'].filter(Boolean).join(' '));
  }
  const loose = top.filter((f) => f.endsWith('.input') && !scenes.some((s) => f === s.file.replace(/\.kiln$/, '.input') || f.startsWith(s.file.replace(/\.kiln$/, '.'))));
  if (loose.length) out.push(`inputs of no scene: ${loose.join(' ')}`);
  const unloaded = scenes.filter((s) => s.file !== entry && !scenes.some((o) => o.loads.includes(s.file))).map((s) => s.file);
  if (scenes.length > 1 && unloaded.length) out.push(`scenes nothing loads: ${unloaded.slice(0, 8).join(' ')}${unloaded.length > 8 ? ` and ${unloaded.length - 8} more` : ''}`);
  out.push(`ok map scenes=${scenes.length} scripts=${scripts.length}${entry ? ` first=${entry}${!start.declared && scenes.length > 1 ? ' (a guess: kiln.json {"start":"' + entry + '"} makes it so)' : ''}` : ''} (map focus=NAME: where a name is defined and used)`);
  return { text: out.join('\n') + '\n', code: 0 };
}

/** Every line of the folder's text files that names `name` as a whole word; definitions first. */
function index(dir: string, files: string[], name: string): string {
  const word = new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}([^\\w-]|$)`);
  const defines = new RegExp(`^(entity|prefab)\\s+${name}\\s*$|\\.component\\(\\s*['"]${name}['"]|^\\s+tag\\s+${name}\\b|^\\s+(trigger|timer|button)\\b.*\\s${name}(\\s|$)`);
  const defs: string[] = [], uses: string[] = [];
  for (const f of files) {
    readFileSync(join(dir, f), 'utf8').split('\n').forEach((l, i) => {
      if (!word.test(l)) return;
      const line = `${f}:${i + 1} ${l.trim().slice(0, 110)}`;
      (defines.test(l) ? defs : uses).push(line);
    });
  }
  const most = 40, shown = [...defs, ...uses];
  const out = [...defs.map((l) => `def ${l}`), ...uses.map((l) => `use ${l}`)].slice(0, most);
  if (shown.length > most) out.push(`(${shown.length - most} more lines)`);
  out.push(shown.length ? `ok focus ${name} defined=${defs.length} used=${uses.length}` : `fail focus ${name}: no file of the game names it`);
  return out.join('\n') + '\n';
}
