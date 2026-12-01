// A game folder in a few lines, so an agent need not open every file to find its way:
// which scenes there are and what each holds, which scripts and what they define, what loads
// what, and which scene comes first. `focus` turns it into an index of one name: the lines
// that define it and the lines that use it, in every scene, script and input of the folder.
// It reads text only; it runs nothing.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const ASSET = /[\w./-]+\.(png|svg|jpe?g|webp|wav|mp3|ogg|obj|glb|gltf)\b/g;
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
  const entry = entryOf(scenes);
  const out: string[] = [];
  for (const s of [...scenes].sort((a, b) => (a.file === entry ? -1 : b.file === entry ? 1 : 0))) {
    const missing = [...s.loads, ...s.uses, ...s.assets].filter((f) => !existsSync(join(dir, f)));
    out.push([
      `${s.file}${s.file === entry ? ' (first)' : ''}`,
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
  out.push(`ok map scenes=${scenes.length} scripts=${scripts.length}${entry ? ` first=${entry}` : ''} (map focus=NAME: where a name is defined and used)`);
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
