import { fmtFx, parseFx } from './fx.ts';
import { JOINTS, MOST_SUBSTEPS, NAME, SHAPES, World, registry } from './world.ts';
import type { Comp, CompDef, Field, Vals } from './world.ts';

export interface Diag {
  code: string; file: string; line: number; msg: string; hint?: string;
  /** A name on that line that can only have meant one other: `fixes` turns it into an edit `apply` takes. */
  fix?: { from: string; to: string };
}
export const fmtDiag = (d: Diag): string =>
  `E ${d.code} ${d.file}:${d.line} ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`;

export class KilnFail extends Error {
  diags: Diag[];
  /** From parseScene: what could be read all the same, so that the rest can be checked too. */
  scene?: Scene;
  constructor(diags: Diag[], scene?: Scene) {
    super(diags.map(fmtDiag).join('\n'));
    this.diags = diags;
    this.scene = scene;
  }
}

export interface RawExpect { line: number; text: string }
/**
 * The words of an expect. A text value or event name with a space in it goes in quotes and is one word, its marks
 * kept: `at 60 over.label.text == "Game Over"`, `event "game over" by 60`. No line of this shape was read before quotes
 * were (it had a word too many), and a quoted value without a space stays what it was, quote marks and all: no expect
 * changed its meaning (tests/expectquotes.test.ts).
 */
export const expectWords = (text: string): string[] => text.match(/"[^"]*\s[^"]*"|\S+/g) ?? [];
/**
 * `at`: the line each thing was written on, keyed 'ID COMPONENT' or 'physics'. A spawned entity points at its prefab.
 * `prefabs`, `took`: each prefab's lines, and each entity that took one, by `like` or as a tiles spawn.
 * They are for lint (K343): a built game does not carry them.
 */
export interface Scene {
  world: World; expects: RawExpect[]; uses: string[]; at: Map<string, number>;
  prefabs?: Map<string, { tok: string[]; line: number }[]>; took?: [id: number, prefab: string, line: number][];
}

// Versions of the scene grammar: `kiln N` on a scene's first line (the script API's is in
// api.ts). Without one a scene is read as the current version. An older one is brought up to
// the current form by SCENE_STEPS, one version at a time, so a game written against an old
// engine still runs, and reaches the same state hash as the same game written today. The
// player reads scenes with this too, so it is kept small (tests/edition.test.ts holds the
// bytes a built game sends).

/** The scene grammar this engine writes and reads without a step. */
export const KILN = 1;

/**
 * A step from scene grammar `from` to `from + 1`. It rewrites the text and must keep every
 * line where it was (no lines added or removed), so a diagnostic about the upgraded text
 * names the line the author wrote. It must not touch `use` lines: scripts are found by them.
 */
export interface SceneStep { from: number; what: string; up: (text: string) => string }
/** In order, oldest first; the oldest version the engine reads is the first step's `from`, or KILN. */
export const SCENE_STEPS: SceneStep[] = [];

/**
 * Where a scene's `kiln` line is in its lines split with their ends (`text.split(/(\r?\n)/)`:
 * line N at 2(N-1)), or -1. Only the first line that is not blank or a comment may be one.
 */
export const headOf = (lines: string[]): number => {
  const i = lines.findIndex((l, i) => !(i & 1) && !/^\s*(#.*)?$/.test(l));
  return /^\s*kiln\b/.test(lines[i] ?? '') ? i : -1;
};

export interface Upgraded {
  text: string;
  /** the version the text was written in */
  from: number;
  /** why the text cannot be read, and the line that says so */
  bad?: { line: number; msg: string };
}

/** Why a version cannot be had, or ''. `what` is kiln or api. */
export const range = (what: string, v: number, oldest: number, now: number): string =>
  !Number.isInteger(v) ? `expected '${what} N', N a whole number` : v > now || v < oldest ? `${what} ${v}: this engine reads ${what} ${oldest} to ${now}${v > now ? '; update kiln' : ''}` : '';

/**
 * A scene's text in the current grammar. The `kiln` line is blanked (an empty line stays) so
 * the parser never sees it and line numbers stay true. The steps run from the one for the
 * scene's version on: tests/version.test.ts holds that they follow on, one version each.
 */
export function upgrade(text: string, steps: SceneStep[] = SCENE_STEPS, now = KILN): Upgraded {
  const lines = text.split(/(\r?\n)/), i = headOf(lines);
  if (i < 0) return { text, from: now };
  const raw = /^\s*kiln\s+(\d+)\s*$/.exec(lines[i])?.[1];
  lines[i] = '';
  let out = lines.join('');
  const from = raw ? +raw : NaN, far = range('kiln', from, steps[0]?.from ?? now, now);
  if (far) return { text: out, from, bad: { line: i / 2 + 1, msg: far } };
  for (const s of steps) {
    if (s.from < from) continue;
    const next = s.up(out);
    /*play*/ if (next.split('\n').length !== out.split('\n').length) throw new Error(`kiln ${s.from} -> ${s.from + 1}: a step must keep every line where it was`); /*/play*/
    out = next;
  }
  return { text: out, from };
}

/*play*/
/**
 * What `kiln migrate` writes: the current grammar, with its `kiln` line, and what each step
 * changed. Not in a built game.
 */
export function migrate(text: string, steps: SceneStep[] = SCENE_STEPS, now = KILN): Upgraded & { steps: string[] } {
  const u = upgrade(text, steps, now), i = headOf(text.split(/(\r?\n)/));
  const did = u.bad ? [] : steps.filter((s) => s.from >= u.from).map((s) => `kiln ${s.from} -> ${s.from + 1}: ${s.what}`);
  if (u.bad || i < 0) return { ...u, text: u.bad ? u.text : `kiln ${now}\n${text}`, steps: did };
  const lines = u.text.split(/(\r?\n)/);
  lines[i] = `kiln ${now}`;
  return { ...u, text: lines.join(''), steps: did };
}
/*/play*/

const painted = new Map<string, Map<string, [color: string, image: string]>>();
/** A tiles paint table, read once per text: character -> its color or its image file. */
export function paintOf(paint: string): Map<string, [color: string, image: string]> {
  let m = painted.get(paint);
  if (!m) {
    painted.set(paint, (m = new Map()));
    for (const p of paint.split(',')) if (p[1] === ':' && p[2]) m.set(p[0], /\.(svg|png|jpe?g|webp|gif)$/i.test(p) ? ['', p.slice(2)] : [p.slice(2), '']);
  }
  return m;
}

/*play*/
function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}
/*/play*/

/** One action of a trigger, button, timer or `when`, and of an `anim` clip (actions are joined with +). */
export const ACTION = /^(none|despawn-self|despawn-other|despawn:#?[A-Za-z_][\w-]*|load:[\w.-]+\.kiln|emit:[A-Za-z_][\w-]*|reset:(all|#?[A-Za-z_][\w-]*)|anim:([A-Za-z_][\w-]*)?)$/;

/** Filled in by src/clips.ts: what is wrong with clips, which only it reads; and by src/widgets.ts, what a second tween line does. */
export const checks: { clips?: (text: string) => string | undefined; again?: (w: World, id: number, was: Comp) => void } = {};

/*play*//** What other engines and CSS call what a sprite says in its own way. */
const SPRITE_SAYS: [RegExp, { hint: string }][] = [
  [/^(z|z[-_]?index|z[-_]?order|order|depth|sort\w*)$/i, { hint: 'layer=N (2D): 1 is drawn over the rest, -1 under; in 3D what is nearer the eye covers' }],
  [/^(visible|visibility|hidden|display|show|hide)$/i, { hint: 'color=transparent is not drawn' }],
  [/^(opacity|transparency|a)$/i, { hint: 'alpha=N, percent (2D); in 3D only alpha=0, not drawn' }],
];/*/play*/
/*play*/
// A built game says what is wrong and where; what would mend it (these, and the hints below) goes with `play` and `check` alone: its scenes were checked as it was built.
/** Closest candidate within edit distance 2, as a "did you mean" hint. */
export function suggest(word: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined, bd = 3;
  for (const c of candidates) {
    const x = lev(word, c);
    if (x < bd) { bd = x; best = c; }
  }
  return best && `did you mean '${best}'?`;
}

/**
 * The one candidate a misspelt name can have meant, or nothing when that is not certain: the
 * nearest is one edit away (two for a name of five letters or more) and no other is as near.
 * Only then does a diagnostic carry a fix; a "did you mean" hint is still given when it is not.
 */
export function only(word: string, candidates: Iterable<string>): string | undefined {
  let best: string | undefined, bd = 3, tie = false;
  for (const c of candidates) {
    if (c === word) return undefined;
    const x = lev(word, c);
    if (x < bd) { bd = x; best = c; tie = false; } else if (x === bd) tie = true;
  }
  return best !== undefined && !tie && (bd === 1 || word.length >= 5) ? best : undefined;
}

/** A diagnostic's hint and, when the name could only have meant one thing, its fix. */
export function meant(word: string, candidates: Iterable<string>): { hint?: string; fix?: { from: string; to: string } } {
  const list = [...candidates];
  const to = only(word, list); if (to !== undefined) return { hint: suggest(word, list), fix: { from: word, to } };
  return { hint: suggest(word, list) };
}
/*/play*/

/*play*/
// Where a name starts and ends on a scene line: `vell x=1`, `vel vx=1`, `like hero`, `spawn=o:coin`, `at 60 ball.pos.y`.
const edge = (c: string | undefined): boolean => c === undefined || /[\s.=:,]/.test(c);

/**
 * The fixes of these diagnostics as the edits `apply` takes ({path, old, new}), one per line that
 * has any: on each line the name is put in place of the misspelt one. A line where the name is
 * found more than once, or that cannot be told from the lines around it, gets none. Nothing is
 * written here: the engine does not change a scene by itself.
 */
export function fixes(diags: Diag[], file: string, text: string, path = file): { path: string; old: string; new: string }[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineText = (n: number): string => text.slice(starts[n - 1], (starts[n] ?? text.length + 1) - 1).replace(/\r$/, '');
  const byLine = new Map<number, { from: string; to: string }[]>();
  for (const d of diags) if (d.fix && d.file === file && d.line >= 1 && d.line <= starts.length) byLine.set(d.line, [...(byLine.get(d.line) ?? []), d.fix]);
  const edits: { path: string; old: string; new: string }[] = [];
  next: for (const [n, fs] of byLine) {
    const was = lineText(n);
    let line = was;
    for (const f of fs) {
      const at: number[] = [];
      for (let i = line.indexOf(f.from); i >= 0; i = line.indexOf(f.from, i + 1)) if (edge(line[i - 1]) && edge(line[i + f.from.length])) at.push(i);
      if (at.length !== 1) continue next;
      line = line.slice(0, at[0]) + f.to + line.slice(at[0] + f.from.length);
    }
    // old must be found once in the file: the lines above are taken in until it is (three at most).
    let old = was, neu = line;
    for (let k = n - 1; text.split(old).length !== 2; k--) {
      if (k < 1 || n - k > 3) continue next;
      const above = text.slice(starts[k - 1], starts[k]);
      old = above + old; neu = above + neu;
    }
    if (old !== neu) edits.push({ path: path.replace(/\\/g, '/'), old, new: neu });
  }
  return edits;
}
/*/play*/

/*play*/
const sig = (c: CompDef): string =>
  `${c.name}${c.fields.map((f) => ` ${f.def === undefined ? f.name : `[${f.name}=${f.type === 'fx' ? fmtFx(f.def as number) : f.def}]`}`).join('')}`;
/*/play*/

/** Filled in by kin.ts when a game that uses `parent` loads it: what is carried stands where it is held from the first tick. */
export const held: { carry?: (w: World, loading: number) => void } = {};

/**
 * A 2D scene, as rigid bodies take it (src/flat.ts keeps their bodies on the x/y plane, and a 2D backend runs only
 * such a scene): drawn in 2D (nothing has `eye`), no gravity along z, nothing but a rigid body turned by a quaternion,
 * and nothing that stands still or is a rigid body placed off z = 0. (Headless tests of 3D physics without an eye stay 3D.)
 */
export const flatScene = (w: World): boolean => {
  if (w.gz || w.query('eye').length || w.query('quat').some((id) => !w.has(id, 'rigid'))) return false;
  // (Down the column: `w.ray` asks again whenever something has moved.)
  const t = w.comps.get('pos'), z = t?.read(2);
  if (t) for (let r = 0; r < t.n; r++) if (z![r] && t.ids[r] >= 0 && (!w.has(t.ids[r], 'vel') || w.has(t.ids[r], 'rigid'))) return false;
  return true;
};

export function parseScene(text: string, file = 'scene'): Scene {
  const world = new World();
  const expects: RawExpect[] = [];
  const uses: string[] = [];
  const diags: Diag[] = [];
  const told = new Set<string>();
  const at = new Map<string, number>();
  const err = (code: string, line: number, msg: string, hint?: string, fix?: Diag['fix']): void => {
    const k = `${code}:${line}:${msg}`;
    if (!told.has(k)) { told.add(k); diags.push(fix ? { code, file, line, msg, hint, fix } : { code, file, line, msg, hint }); }
  };
  // An older grammar is read through the steps that bring it to the current one (SCENE_STEPS above).
  const up = upgrade(text);
  if (up.bad) err('K112', up.bad.line, up.bad.msg);
  text = up.text;
  let cur = -1;
  // Prefabs: named component lists, instantiated by a tile map's `spawn` table or an entity's `like`.
  const prefabs = new Map<string, { tok: string[]; line: number }[]>();
  const likes: [id: number, name: string, line: number][] = [];
  let curPrefab: string | null = null;
  // The tiles component whose rows are being read, and where each one was declared.
  let rowsOf: Comp | null = null;
  const tileLines: [number, Vals, number][] = [];

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    // Tile rows are taken verbatim: '#' is a tile here, not a comment.
    if (rowsOf && /^ {4}\S/.test(raw)) {
      const row = raw.slice(4).trimEnd();
      rowsOf.rows = rowsOf.rows ? `${rowsOf.rows}\n${row}` : row;
      return;
    }
    // A `tiles` line keeps its '#': there it is the usual solid character, not a comment.
    // Elsewhere '#' is a comment unless a name follows (#tag) or it is a named value (glyph=#).
    const body = (/^\s+tiles(\s|$)/.test(raw) ? raw : raw.replace(/(?<!=)#(?![\w-]).*$|^\s*#.*$/, '')).trimEnd();
    if (!body.trim()) return;
    rowsOf = null;
    const indented = /^\s/.test(body);
    const tok = body.trim().split(/\s+/);

    if (!indented) {
      cur = -1;
      curPrefab = null;
      if (tok[0] === 'entity') {
        const n = tok[1];
        if (tok.length !== 2 || !NAME.test(n)) return err('K100', line, `expected 'entity NAME' (letters, digits, _ or -)`);
        if (world.ids.has(n)) return err('K101', line, `duplicate entity '${n}'`);
        cur = world.born(n);
      } else if (tok[0] === 'prefab') {
        const n = tok[1];
        if (tok.length !== 2 || !NAME.test(n)) return err('K100', line, `expected 'prefab NAME' (letters, digits, _ or -)`);
        if (prefabs.has(n)) return err('K101', line, `duplicate prefab '${n}'`);
        prefabs.set(n, []);
        curPrefab = n;
      } else if (tok[0] === 'world') {
        for (const kv of tok.slice(1)) {
          const [k, v] = kv.split('=');
          if (k === 'hz' || k === 'tick') {
            /*checks*/if (!/^\d+$/.test(v ?? '') || (k === 'hz' && +v < 1)) err('K104', line, `world ${k} must be a positive integer`); else /*/checks*/world[k] = +v;
          } else if (k === 'players') {
            /*checks*/if (!/^\d+$/.test(v ?? '') || +v < 1 || +v > 64) err('K104', line, `world players must be 1 to 64`); else /*/checks*/{ world.players = +v; at.set('players', line); }
          } else if (k === 'seed') {
            /*checks*/if (!/^-?\d+$/.test(v ?? '')) err('K104', line, `world seed must be an integer`); else /*/checks*/world.seed = +v | 0;
          } else if (k === 'gravity') {
            const p = (v ?? '').split(',').map(parseFx);
            /*checks*/if (p.length < 2 || p.length > 3 || p.includes(null)) err('K104', line, `world gravity must be X,Y or X,Y,Z`/*play*/, 'e.g. gravity=0,20'/*/play*/); else /*/checks*/{ world.gx = p[0]!; world.gy = p[1]!; world.gz = p[2] ?? 0; }
          } else if (k === 'substeps') {
            /*checks*/if (!/^\d+$/.test(v ?? '') || +v < 4 || +v > MOST_SUBSTEPS) err('K104', line, `world substeps must be 4 to ${MOST_SUBSTEPS}`/*play*/, 'how many steps the physics makes of a tick: 4 unless said, 8 for high stacks and long chains'/*/play*/); else /*/checks*/{ world.substeps = +v; at.set('substeps', line); }
          } else if (k === 'physics') {
            /*checks*/if (v !== 'rapier' && v !== 'box2d' && v !== 'box3d') err('K104', line, `unknown physics backend '${v ?? ''}'`/*play*/, 'valid: physics=box3d (3D, the default), physics=box2d (2D, the default), physics=rapier (2D or 3D)'/*/play*/); else /*/checks*/{ world.physics = v; at.set('physics', line); }
          } else err('K103', line, `unknown world setting '${k}'`/*play*/, 'valid: hz, gravity, seed, tick, physics, substeps, players'/*/play*/);
        }
      } else if (tok[0] === 'state') {
        // Written by serialize: run-time state that is not a component.
        for (const kv of tok.slice(1)) {
          const [k, v = ''] = kv.split('=');
          if (k === 'pressed') for (const a of v.split(',').filter(Boolean)) world.pressed.add(a);
          else if (k === 'overlaps') for (const o of v.split(',').filter(Boolean)) world.overlaps.add(o);
          else if (k === 'origin') world.origin = decodeURIComponent(v);
          else if (k === 'pointer') { const [x, y] = v.split(',').map(Number); world.pointer = { x: x | 0, y: y | 0 }; }
          /*pause*/else if (k === 'paused') world.paused = 1;/*/pause*/
          else err('K103', line, `unknown state entry '${k}'`/*play*/, 'valid: pressed, overlaps, origin, pointer'/*/play*/);
        }
      } else if (tok[0] === 'use') {
        if (tok.length !== 2) return err('K100', line, `expected 'use PATH' (script path relative to the scene file)`);
        uses.push(tok[1]);
      } else if (tok[0] === 'expect') {
        expects.push({ line, text: expectWords(body).slice(1).join(' ') });
      } else {
        err('K108', line, `unknown directive '${tok[0]}'`/*play*/,
          registry.has(tok[0]) ? 'components must be indented under an entity' : tok[0] === 'kiln' ? `'kiln N' must be the first line that is not blank or a comment` : suggest(tok[0], ['entity', 'prefab', 'world', 'expect', 'use', 'state', 'kiln'])
          // Before any entity (`sky` under the world line, three recorded games) it is one of its own that is missing.
          , cur < 0 && !curPrefab && registry.has(tok[0]) ? { from: tok[0], to: `entity ${tok[0]}1\n  ${tok[0]}` } : undefined/*/play*/);
      }
      return;
    }

    if (curPrefab) {
      if (tok[0] === 'like') return err('K109', line, `a prefab cannot have 'like'`/*play*/, 'write its components here, or `like` under an entity'/*/play*/);
      prefabs.get(curPrefab)!.push({ tok, line });
      return;
    }
    if (cur < 0) return err('K106', line, `component '${tok[0]}' is not under an entity`);
    if (tok[0] !== 'like') return addComp(cur, tok, line);
    if (tok.length !== 2) return err('K100', line, `expected 'like PREFAB'`);
    likes.push([cur, tok[1], line]);
  });

  function addComp(id: number, tok: string[], line: number): void {
    const def = registry.get(tok[0]);
    // Godot's and Unity's words for what blocks what.
    /*play*/if (!def && /^(collision_?)?(layers?|masks?)$|^(ignore|collide|collider|no_?clip|exclude)s?$/i.test(tok[0])) return err('K102', line, `unknown component '${tok[0]}'`, `a tag is the layer: 'pass #TAG' goes through what has 'tag TAG', everything else blocks (guide platform)`);/*/play*/
    /*play*/if (!def && /^(physics_?)?material(_?override)?$|^(ice|icy|slip|slippery|grip|traction|bouncy|trampoline|restitution)$/i.test(tok[0])) return err('K102', line, `unknown component '${tok[0]}'`, `on a solid or tiles: 'surface friction=0.05' is ice, 'surface bounce=0.9' a trampoline (guide ground); a rigid body has rigid friction= bounce=`);/*/play*/
    if (!def) { /*play*/const m = meant(tok[0], registry.keys());/*/play*/ return err('K102', line, `unknown component '${tok[0]}'`/*play*/, m.hint, m.fix/*/play*/); }
    // A second tween line goes after the first (src/widgets.ts, the part `chain`): read alone, then kept on the first.
    /*chain*/const was = def.name === 'tween' && checks.again && world.read(id, def.name);
    if (was) { world.drop(id, def.name); addComp(id, tok, line); return checks.again!(world, id, was); }/*/chain*/
    if (world.has(id, def.name)) return err('K101', line, `duplicate component '${def.name}' on '${world.names[id]}'`);

    const data: Vals = {};
    let n = 0, bad = false;
    for (const t of tok.slice(1)) {
      const eq = t.indexOf('=');
      let field = eq > 0 ? def.fields.find((f) => f.name === t.slice(0, eq)) : undefined;
      let val = t;
      if (eq > 0 && field) val = t.slice(eq + 1);
      // A sprite's first value is its glyph, one character: NAME=VALUE there is a field it does not have, and was drawn as words.
      else if (eq > 0 && (def.fields[n]?.type !== 'str'/*play*/ || (def.name === 'sprite' && /^[a-z][\w-]*=./i.test(t))/*/play*/)) {
        /*play*/const m: ReturnType<typeof meant> = def.name === 'sprite' && SPRITE_SAYS.find(([re]) => re.test(t.slice(0, eq)))?.[1] || meant(t.slice(0, eq), def.fields.map((f) => f.name));/*/play*/
        err('K103', line, `unknown field '${t.slice(0, eq)}' on '${def.name}'`/*play*/, m.hint ?? `usage: ${sig(def)}`, m.fix/*/play*/);
        bad = true;
        continue;
      } else field = def.fields[n++];
      if (!field) { err('K107', line, `too many values for '${def.name}'`/*play*/, `usage: ${sig(def)}`/*/play*/); bad = true; break; }
      if (field.type === 'str') data[field.name] = unquote(val);
      else {
        const v = field.type === 'fx' ? parseFx(val) : /^-?\d+$/.test(val) ? +val : null;
        if (v === null) { err('K104', line, `'${val}' is not a valid ${field.type === 'fx' ? 'number' : 'integer'} for ${def.name}.${field.name}`); bad = true; }
        else data[field.name] = v;
      }
    }
    for (const fd of def.fields) {
      if (fd.name in data) continue;
      if (fd.def === undefined) { if (!bad) err('K105', line, `'${def.name}' is missing '${fd.name}'`/*play*/, `usage: ${sig(def)}`/*/play*/); bad = true; }
      else data[fd.name] = fd.def;
    }
    if (['tiles', 'ctrl', 'drive'].includes(def.name) && !bad && data.plane !== 'xy' && data.plane !== 'xz') {
      err('K104', line, `${def.name} plane must be xy or xz, got '${data.plane}'`);
      bad = true;
    }
    if (def.name === 'anim' && !bad && data.clips) {
      const c = checks.clips ? checks.clips(data.clips) : 'not loaded';
      if (c) { err('K104', line, `anim clips: ${c}`); bad = true; }
    }
    if (def.name === 'tiles' && !bad && data.paint) {
      for (const p of data.paint.split(',')) {
        if (p[1] !== ':' || !p[2]) { err('K104', line, `paint entry '${p}' must be CHAR:COLOR or CHAR:IMAGE`/*play*/, 'e.g. paint=#:teal,.:grass.svg'/*/play*/); bad = true; }
      }
    }
    // (`build` holds the scenes of a game without scripts to these, and its page does not again: src/build.ts, `checks`.)
    /*checks*/
    if (def.name === 'pace' && !bad && !['x', 'y', 'z'].includes(data.axis)) {
      err('K104', line, `pace axis must be x, y or z, got '${data.axis}'`/*play*/, 'usage: pace axis min max speed'/*/play*/);
      bad = true;
    }
    if (def.name === 'rot' && !bad && !['x', 'y', 'z'].includes(data.axis)) {
      err('K104', line, `rot axis must be x, y or z, got '${data.axis}'`/*play*/, 'usage: rot angle [spin] [axis]'/*/play*/);
      bad = true;
    }
    if (def.name === 'quat' && !bad && !data.x && !data.y && !data.z && !data.w) {
      err('K104', line, `quat 0 0 0 0 is not an orientation`/*play*/, 'no turn is quat 0 0 0 1'/*/play*/);
      bad = true;
    }
    if (def.name === 'rigid' && !bad && !SHAPES.includes(data.shape)) {
      err('K104', line, `rigid shape must be one of ${SHAPES.join(', ')}, got '${data.shape}'`);
      bad = true;
    }
    if (def.name === 'joint' && !bad) {
      if (!JOINTS.includes(data.kind)) { err('K104', line, `joint kind must be one of ${JOINTS.join(', ')}, got '${data.kind}'`); bad = true; }
      else if (!['x', 'y', 'z'].includes(data.axis)) { err('K104', line, `joint axis must be x, y or z, got '${data.axis}'`); bad = true; }
      // What follows is only for writing a scene: a built game's scenes were checked, and every build carries this file.
      /*play*/ else if (data.break < 0 || !/^[A-Za-z_][\w-]*$/.test(data.event)) { err('K104', line, `joint break must be 0 (never) or more and event a name, got ${fmtFx(data.break)} and '${data.event}'`, 'e.g. joint rope world break=60 event=snapped'); bad = true; } /*/play*/
    }
    if (def.name === 'nav' && !bad && (!['xy', 'xz'].includes(data.plane) || data.cell < 4096 || data.avoid < 0)) {
      err('K104', line, `nav plane must be xy or xz, cell at least 1/16, avoid not below 0`/*play*/, 'e.g. nav hero 3 plane=xz avoid=0.4'/*/play*/);
      bad = true;
    }
    if (def.name === 'ctrl' && !bad && (data.player < 1 || data.player > 64)) {
      err('K104', line, `ctrl player must be 1 to 64`);
      bad = true;
    }
    if (['trigger', 'button', 'timer', 'when'].includes(def.name) && !bad) {
      for (const act of data.action.split('+')) {
        if (!ACTION.test(act)/*pause*/ && act !== 'pause' && act !== 'resume'/*/pause*/) {
          err('K104', line, `unknown ${def.name} action '${act}'`/*play*/, suggest(act, ['none', 'despawn-self', 'despawn-other', 'reset:all']) ?? 'valid: none, despawn-self, despawn-other, despawn:NAME, despawn:#tag, load:FILE.kiln, emit:EVENT, reset:NAME, reset:#tag, reset:all, anim:CLIP; join with +'/*/play*/);
          bad = true;
        }
      }
    }
    /*/checks*/
    if (bad) return;
    // What the world holds is a copy (src/store.ts): rows are written to that.
    const held: Vals = world.add(id, def.name, data);
    at.set(`${id} ${def.name}`, line);
    if (def.name === 'tiles') {
      held.rows = '';
      rowsOf = held;
      tileLines.push([id, held, line]);
    }
  }

  // An entity takes from a prefab what it did not write itself, wherever in the file the prefab is.
  for (const [id, name, line] of likes) {
    const from = prefabs.get(name);
    if (!from) { /*play*/const m = meant(name, prefabs.keys());/*/play*/ err('K110', line, `unknown prefab '${name}'`/*play*/, m.hint ?? `define it with a top-level 'prefab ${name}' block`, m.fix/*/play*/); }
    // An entity's own lines win over the prefab's; but an entity without a tween takes all the prefab's tween lines, a
    // chain (the part `chain`), as a spawned one does.
    else /*chain*/if (!world.has(id, 'tween')) for (const l of from) { if (l.tok[0] === 'tween' || !world.has(id, l.tok[0])) addComp(id, l.tok, l.line); }
    else /*/chain*/for (const l of from) if (!world.has(id, l.tok[0])) addComp(id, l.tok, l.line);
  }
  for (const [mapId, t, line] of tileLines) {
    if (!t.rows) { err('K105', line, `'tiles' has no rows`/*play*/, 'put the rows under it, each indented 4 spaces'/*/play*/); continue; }
    if (!t.spawn) continue;
    // Replace spawn characters with entities built from prefabs. Afterwards the scene is
    // plain entities, so saving and loading it does not spawn anything twice.
    const table = new Map<string, string>();
    for (const pair of t.spawn.split(',')) {
      const name = pair.slice(2);
      if (pair[1] !== ':' || !name) err('K104', line, `spawn entry '${pair}' must be CHAR:PREFAB`/*play*/, 'e.g. spawn=o:coin,@:hero'/*/play*/);
      else if (!prefabs.has(name)) { /*play*/const m = meant(name, prefabs.keys());/*/play*/ err('K110', line, `unknown prefab '${name}'`/*play*/, m.hint ?? `define it with a top-level 'prefab ${name}' block`, m.fix/*/play*/); }
      else table.set(pair[0], name);
    }
    const mp: Vals | undefined = world.get(mapId, 'pos');
    if (!mp) { err('K105', line, `'tiles' with spawn needs 'pos' on the same entity`); continue; }
    const rows: string[] = t.rows.split('\n'), size: number = t.size;
    const total = new Map<string, number>(), seq = new Map<string, number>();
    for (const row of rows) for (const ch of row) {
      const name = table.get(ch);
      if (name) total.set(name, (total.get(name) ?? 0) + 1);
    }
    t.rows = rows.map((row, r) => [...row].map((ch, c) => {
      const name = table.get(ch);
      if (!name) return ch;
      const k = (seq.get(name) ?? 0) + 1;
      seq.set(name, k);
      // A prefab used once keeps its plain name, so other entities can refer to it directly.
      const ename = total.get(name) === 1 ? name : `${name}${k}`;
      if (world.ids.has(ename)) { err('K101', line, `spawned entity '${ename}' duplicates an existing entity`); return '.'; }
      const id = world.born(ename);
      // For lint, a spawned entity is one more that took the prefab (the like loop above is over).
      /*play*/ likes.push([id, name, line]); /*/play*/
      // Its place is its cell's, whatever the prefab says.
      for (const l of prefabs.get(name)!) if (l.tok[0] !== 'pos') addComp(id, l.tok, l.line);
      const b: Vals | undefined = world.get(id, 'box');
      // Centred in its cell when it has a box.
      const cx = mp.x + c * size + (b ? (size - b.w) >> 1 : 0);
      // On a floor plan the row gives z, and the entity stands on the level the walls stand on.
      if (t.plane === 'xz') {
        world.add(id, 'pos', {
          x: cx,
          y: mp.y + t.depth - (b ? b.h : 0),
          z: mp.z + r * size + (b ? (size - b.d) >> 1 : 0),
        });
      } else {
        world.add(id, 'pos', { x: cx, y: mp.y + r * size + (b ? (size - b.h) >> 1 : 0), z: mp.z });
      }
      return '.';
    }).join('')).join('\n');
    t.spawn = '';
  }
  // A body shaped by its model needs one to be shaped by (only for writing a scene, as above).
  /*play*/ for (const id of world.query('rigid')) {
    const shape = world.get(id, 'rigid')!.shape;
    if ((shape === 'hull' || shape === 'mesh') && !world.get(id, 'sprite')?.mesh) {
      err('K105', at.get(`${id} rigid`) ?? 0, `rigid shape=${shape} on '${world.names[id]}' needs a model: sprite mesh=FILE (.obj, .gltf or .glb)`);
    }
  } /*/play*/
  // A scene with rigid bodies (or a prefab that brings one) and no backend named runs on Box2D when it is 2D
  // (docs/BOX2D-DEFAULT-2026-12-19.ko.md), on Box3D when it is 3D (docs/TICK3D-2026-12-19.ko.md, 2026-12-19).
  if (!world.physics && (world.query('rigid').length || Array.from(prefabs.values()).some((ls) => ls.some((l) => l.tok[0] === 'rigid')))) world.physics = flatScene(world) ? 'box2d' : 'box3d';
  // What a parent carries stands where it holds it from the first tick on (src/kin.ts).
  held.carry?.(world, 1);
  const scene: Scene = { world, expects, uses, at };
  // What lint asks about prefabs. `build` drops what is between the marks, so they go around a whole statement.
  /*play*/ scene.prefabs = prefabs, scene.took = likes; /*/play*/
  /*make*/if (prefabs.size) world.prefabs = prefabs;/*/make*/
  if (diags.length) throw new KilnFail(diags, scene);
  return scene;
}

/*make*/
// A prefab's components, read once from its lines and copied to each entity a script makes from it.
const READY = new WeakMap<object, World>();
World.take = (w, id, name, lines) => {
  let from = READY.get(lines);
  if (!from) {
    // Each line at its own number, so an error names it.
    const text: string[] = [`entity ${name}`];
    for (const l of lines) text[Math.max(1, l.line - 1)] = `  ${l.tok.join(' ')}`;
    READY.set(lines, from = parseScene(Array.from(text, (l) => l ?? '').join('\n'), `prefab ${name}`).world);
  }
  for (const [comp, t] of from.comps) for (const data of t.values()) w.add(id, comp, data);
};/*/make*/

// A text value the line would split (a space), cut (a comment's #) or take for another field
// (`text=…` in a positional place) is written in quotes with those characters as %XX: the
// laps `10.7 10.1` are "10.7%2010.1". Only a quoted token with an escape in it is read this way,
// so what a scene author writes means what it did. Other values are written as they are.
const QUOTED = /^"[^"\s]*%[0-9A-Fa-f]{2}[^"\s]*"$/;
function unquote(v: string): string {
  if (!QUOTED.test(v)) return v;
  try { return decodeURIComponent(v.slice(1, -1)); } catch { return v; }
}
function quote(def: CompDef, v: string, named: boolean): string {
  const awkward = /\s/.test(v) || QUOTED.test(v) || (def.name !== 'tiles' && /(?<!=)#(?![\w-])/.test((named ? '=' : ' ') + v)) ||
    (!named && def.fields.some((f) => v.startsWith(`${f.name}=`)));
  return awkward ? `"${v.replace(/[%"#=\s]/g, encodeURIComponent)}"` : v;
}

/** One component as its scene line. */
export function compLine(def: CompDef, c: Comp): string {
  // A field a script left out when it added the component reads as its default.
  const of = (fd: Field): number | string => c[fd.name] ?? fd.def ?? (fd.type === 'str' ? '' : 0);
  const vals = def.fields.map((fd) => (fd.type === 'fx' ? fmtFx(of(fd) as number) : String(of(fd))));
  let end = vals.length;
  while (end > 0 && def.fields[end - 1].def !== undefined && of(def.fields[end - 1]) === def.fields[end - 1].def) end--;
  // Positional until the first empty string, then name=value for what is not default.
  const gap = vals.findIndex((v, i) => i < end && v === '');
  const parts = gap < 0 ? vals.slice(0, end).map((v) => quote(def, v, false)) : [
    ...vals.slice(0, gap).map((v) => quote(def, v, false)),
    ...def.fields.slice(gap, end).filter((fd) => of(fd) !== fd.def).map((fd) => `${fd.name}=${quote(def, vals[def.fields.indexOf(fd)], true)}`),
  ];
  return `  ${[def.name, ...parts].join(' ')}`;
}

/**
 * What a scene hands to the one it loads: the components its `keep` entities name, as scene
 * text. Text, because the player carries it to the next page in the address.
 */
export function kept(w: World): string {
  const out: string[] = [];
  for (const id of w.query('keep')) {
    out.push(`entity ${w.names[id]}`);
    for (const n of (w.get(id, 'keep')!.what as string).split(',')) {
      const def = registry.get(n), c: Vals | undefined = w.get(id, n);
      if (def && c && n !== 'tiles') out.push(compLine(def, c));
    }
  }
  return out.join('\n');
}

/**
 * The other end: an entity here with `keep` takes what the scene before handed over, in
 * place of what its own scene wrote. Only what both ends name; anything else in the text
 * is dropped unread, since in the player it arrives from outside.
 */
export function take(w: World, text: string): void {
  let want: string[] = [];
  const lines = text.split('\n').filter((l) => {
    const tok = l.trim().split(' ');
    if (l[0] === ' ') return want.includes(tok[0]) && registry.has(tok[0]) && tok[0] !== 'tiles';
    const id = tok[0] === 'entity' ? w.ids.get(tok[1]) : undefined;
    want = id === undefined ? [] : String(w.get(id, 'keep')?.what ?? '').split(',');
    return id !== undefined;
  });
  const from = parseScene(lines.join('\n'), 'kept').world;
  for (const [comp, m] of from.comps) for (const [id, data] of m) w.add(w.ids.get(from.names[id]!)!, comp, data);
}

/** Canonical scene text for the current state. Parsing it back gives the same world. */
export function serialize(w: World, expects: RawExpect[] = [], uses: string[] = [], whole = false): string {
  const out = [...uses.map((u) => `use ${u}`),
    `world hz=${w.hz} gravity=${fmtFx(w.gx)},${fmtFx(w.gy)}${w.gz ? `,${fmtFx(w.gz)}` : ''}${w.seed ? ` seed=${w.seed}` : ''}${w.players > 1 ? ` players=${w.players}` : ''}${w.physics ? ` physics=${w.physics}` : ''}${w.substeps !== 4 ? ` substeps=${w.substeps}` : ''}${w.tick ? ` tick=${w.tick}` : ''}`];
  /*make*/if (whole && w.pre.length + w.post.length) for (const [name, lines] of w.prefabs ?? []) out.push(`prefab ${name}`, ...lines.map((l) => `  ${l.tok.join(' ')}`));/*/make*/
  w.names.forEach((name, id) => {
    if (name == null) return;
    out.push(`entity ${name}`);
    for (const def of registry.values()) {
      const c: Vals | undefined = w.get(id, def.name);
      if (!c) continue;
      out.push(compLine(def, c));
      if (def.name === 'tiles') for (const r of c.rows.split('\n')) out.push(`    ${r}`);
    }
  });
  if (w.pressed.size || w.overlaps.size || w.origin || w.pointer/*pause*/ || w.paused/*/pause*/) {
    out.push(`state${w.pressed.size ? ` pressed=${[...w.pressed].sort()}` : ''}${w.overlaps.size ? ` overlaps=${[...w.overlaps].sort()}` : ''}${w.origin ? ` origin=${encodeURIComponent(w.origin)}` : ''}${w.pointer ? ` pointer=${w.pointer.x},${w.pointer.y}` : ''}`/*pause*/ + (w.paused ? ' paused=1' : '')/*/pause*/);
  }
  for (const e of expects) out.push(`expect ${e.text}`);
  return out.join('\n') + '\n';
}

/*play*/
/** Compact component reference meant to be pasted into an agent's context. */
/** Every component; or, given a topic, only its components ('' = the ones without a topic). Fields the engine keeps for itself, or that a topic explains instead (`hide`: sprite alpha and parallax, guide ui), are left out. A built game does not carry this. */
export function schemaText(topic?: string): string {
  return [...registry.values()].filter((c) => topic === undefined || (c.topic ?? '') === topic).map((c) => `${sig({ ...c, fields: c.fields.filter((f) => !f.hide) })}  -- ${c.needs ? `[${c.needs[1]}] ` : ''}${c.doc}`).join('\n') + '\n';
}
/*/play*/
