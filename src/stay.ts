// State that outlives a scene, beyond `keep` (scene.ts): an entity that goes on into every scene a
// load: opens (`global`), components written to a store that outlasts the program (`save`: the
// browser's localStorage, a Map in a headless run), and a scene put back as it was left when a load:
// opens it again (`stay`). Only a game that names one of them carries this module (src/build.ts, part
// `stay`).
//
// All of it travels in the text a scene hands to the next one (scene.ts `kept`), after the blocks of
// `keep`, which `take` does not read:
//   global NAME        then the entity's component lines
//   save NAME          then the components it saved last
//   left FILE          then the scene as it was left, each line behind a '|'
// So the next scene's start depends only on its file and that text, as with `keep`: --follow, the
// player and a replay of a recorded segment start each scene the same, and reach the same hash.
import { compLine, parseScene, serialize } from './scene.ts';
import { defineComponent, registry } from './world.ts';
import type { World } from './world.ts';

defineComponent('global', 'this entity goes on into every scene a load: opens, with all its components, in place of one of the same name there (a score, a hud, music)', [], 'levels');
defineComponent('save', 'what: components written to disk (the browser keeps them) each time the event `on` is emitted. Every scene with this entity starts with them, after a restart of the game too',
  [{ name: 'what', type: 'str' }, { name: 'on', type: 'str', def: 'load' }], 'levels');
defineComponent('stay', 'the scene is kept as it is when a load: leaves it: a load: of it later goes back to it as it was left (tick, places, what was taken), not to its file. On any one entity', [], 'levels');

/** What was saved, by entity name: its component lines. */
export type Store = Map<string, string>;

const base = (file: string): string => file.replace(/^.*[\\/]/, '');

/** The blocks of a handed text with this head word, by name, their lines without the head. */
function blocks(text: string, head: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let cur: string[] | undefined;
  for (const l of text.split('\n')) {
    if (l[0] === ' ' || l[0] === '|') { cur?.push(l); continue; }
    const [h, name] = l.split(' ');
    cur = h === head && name ? [] : undefined;
    if (cur) out.set(name, cur);
  }
  return out;
}

/** What the text handed over says was saved. */
export const stored = (handed = ''): Store => new Map([...blocks(handed, 'save')].map(([n, l]) => [n, l.join('\n')]));

/**
 * The text a scene starts from: the scene as it was left, when this one was left with `stay` and the
 * text handed over remembers it (with the file's own `use` lines, which are not state), else the file.
 * Its `expect` lines are not in it: they name what may be gone by then, and are read against the file.
 */
export function back(text: string, file: string, handed = ''): string {
  const was = blocks(handed, 'left').get(base(file));
  return was ? [...text.split(/\r?\n/).filter((l) => /^use\s/.test(l)), ...was.map((l) => l.slice(1))].join('\n') + '\n' : text;
}

/** Put `lines` (component lines) on the entity `name`: those named in `want`, or all of them. */
function put(w: World, name: string, lines: string[], want?: string[]): void {
  const id = w.ids.get(name) ?? (want ? undefined : w.born(name));
  if (id === undefined) return;
  const ok = lines.filter((l) => { const c = l.trim().split(' ')[0]; return registry.has(c) && c !== 'tiles' && (!want || want.includes(c)); });
  const from = parseScene(`entity ${name}\n${ok.join('\n')}`, 'kept').world;
  if (!want) for (const m of w.comps.values()) m.delete(id);
  for (const [comp, m] of from.comps) for (const data of m.values()) w.add(id, comp, data);
}

/**
 * A scene starts: an entity with `save` takes what was saved for it, then each `global` of the scene
 * before goes on here. Called before `take`, so what an entity keeps is what it had last.
 */
export function arrive(w: World, handed = ''): void {
  for (const [name, lines] of blocks(handed, 'save')) {
    const id = w.ids.get(name), s = id === undefined ? undefined : w.get(id, 'save');
    if (s) put(w, name, lines, String(s.what).split(','));
  }
  for (const [name, lines] of blocks(handed, 'global')) put(w, name, lines);
}

/** After a tick: each entity with `save` whose event was emitted since `from` writes its components to the store. Returns whether one did. */
export function write(w: World, from: number, store: Store): boolean {
  let any = false;
  for (const id of w.query('save')) {
    const s = w.get(id, 'save')!;
    if (!w.events.slice(from).some((e) => e.name === s.on)) continue;
    const lines: string[] = [];
    for (const n of String(s.what).split(',')) {
      const def = registry.get(n), c = w.get(id, n);
      if (def && c && n !== 'tiles') lines.push(compLine(def, c));
    }
    store.set(w.names[id]!, lines.join('\n'));
    any = true;
  }
  return any;
}

/** The store as handed text: what a page writes to localStorage and reads back on the next start. */
export const saves = (store: Store): string => [...store].map(([n, l]) => `save ${n}${l && `\n${l}`}`).join('\n');

/**
 * What goes after `kept(w)` when the scene `file` is left: its `global` entities, the store, and the
 * scenes left with `stay` (this one too, if it has it), as the text handed in had them.
 */
export function more(w: World, file: string, handed = '', store: Store = stored(handed)): string {
  const out: string[] = [];
  for (const id of w.query('global')) {
    out.push(`global ${w.names[id]}`);
    for (const def of registry.values()) { const c = w.get(id, def.name); if (c && def.name !== 'tiles') out.push(compLine(def, c)); }
  }
  if (store.size) out.push(saves(store));
  const left = blocks(handed, 'left');
  // Keys held at the tick the scene was left are not held when it is opened again.
  if (w.query('stay').length) left.set(base(file), serialize(w, [], [], true).replace(/^(state.*?) pressed=\S+/m, '$1').replace(/^state\n/m, '').trimEnd().split('\n').map((l) => `|${l}`));
  for (const [f, l] of left) out.push(`left ${f}`, ...l);
  return out.length ? `\n${out.join('\n')}` : '';
}
