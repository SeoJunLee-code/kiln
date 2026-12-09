// Changing a game while it runs: scene lines with a tick in front.
//   120 ball vel y=-3      at tick 120, ball's vel takes y=-3 and keeps its other values
//   120 hero ctrl 6 12     positional values, as in a scene file (a new component takes defaults)
//   200 door -solid        the component comes off
// At that tick, after its expects are read and before the next step, the change is made; the
// run then goes on from there. A run is deterministic, so this is "stop at the tick, change the
// value, go on" without keeping a game open between calls. The same lines can be written into
// the scene file (writeSets), so a value found while the game runs becomes the scene's own.
// Shared by the CLI and MCP (src/commands.ts) and the player's panel (web/inspect.ts).
import { plain } from './store.ts';
import { parseFx } from './fx.ts';
import { compLine, parseScene, suggest } from './scene.ts';
import { registry } from './world.ts';
import type { Comp, CompDef, World } from './world.ts';

export interface SetLine {
  /** 1-based, counting lines and `;`-separated parts alike */
  line: number;
  tick: number;
  name: string;
  comp: string;
  /** -COMP: take it off */
  drop: boolean;
  /** only the fields the line gives */
  values: Comp;
}
export interface SetDiag { code: string; file: string; line: number; msg: string; hint?: string }

const NAME = /^[A-Za-z_][\w-]*$/;

/** Read the values of one component line the way a scene file is read: positional, then name=value. */
function values(def: CompDef, toks: string[], line: number, file: string, diags: SetDiag[]): Comp | null {
  const data: Comp = {};
  let n = 0, bad = false;
  const usage = `${def.name} ${def.fields.map((f) => (f.def === undefined ? f.name : `[${f.name}]`)).join(' ')}`;
  for (const t of toks) {
    const eq = t.indexOf('=');
    let field = eq > 0 ? def.fields.find((f) => f.name === t.slice(0, eq)) : undefined;
    let val = t;
    if (eq > 0 && field) val = t.slice(eq + 1);
    else if (eq > 0 && def.fields[n]?.type !== 'str') {
      diags.push({ code: 'K103', file, line, msg: `unknown field '${t.slice(0, eq)}' on '${def.name}'`, hint: suggest(t.slice(0, eq), def.fields.map((f) => f.name)) ?? `usage: ${usage}` });
      bad = true;
      continue;
    } else field = def.fields[n++];
    if (!field) { diags.push({ code: 'K107', file, line, msg: `too many values for '${def.name}'`, hint: `usage: ${usage}` }); return null; }
    if (field.type === 'str') data[field.name] = val;
    else {
      const v = field.type === 'fx' ? parseFx(val) : /^-?\d+$/.test(val) ? +val : null;
      if (v === null) { diags.push({ code: 'K104', file, line, msg: `'${val}' is not a valid ${field.type === 'fx' ? 'number' : 'integer'} for ${def.name}.${field.name}` }); bad = true; }
      else data[field.name] = v;
    }
  }
  return bad ? null : data;
}

/** Read set lines. Every line is checked, and every fault is reported, before anything runs. */
export function parseSets(text: string, file = 'set'): { sets: SetLine[]; diags: SetDiag[] } {
  const sets: SetLine[] = [], diags: SetDiag[] = [];
  text.split(/\r?\n|;/).forEach((raw, i) => {
    // A comment as in a scene file: '#' that is not a #tag and not a value (glyph=#).
    const line = i + 1, tok = raw.replace(/(?<!=)#(?![\w-]).*$/, '').trim().split(/\s+/).filter(Boolean);
    if (!tok.length) return;
    const fault = (code: string, msg: string, hint?: string): void => void diags.push({ code, file, line, msg, hint });
    if (!/^\d+$/.test(tok[0]) || tok.length < 3 || !NAME.test(tok[1])) return fault('K150', `expected 'TICK ENTITY COMPONENT [values]' or 'TICK ENTITY -COMPONENT'`, 'e.g. 120 ball vel y=-3');
    const drop = tok[2].startsWith('-'), comp = drop ? tok[2].slice(1) : tok[2];
    const def = registry.get(comp);
    if (!def) return fault('K102', `unknown component '${comp}'`, suggest(comp, registry.keys()));
    if (comp === 'tiles') return fault('K151', `'tiles' cannot be changed while the game runs`, 'edit the scene file');
    if (drop && tok.length > 3) return fault('K150', `-${comp} takes no values`);
    const v = drop ? {} : values(def, tok.slice(3), line, file, diags);
    if (v) sets.push({ line, tick: +tok[0], name: tok[1], comp, drop, values: v });
  });
  return { sets, diags };
}

/** A component with the line's values over `now` (or over the defaults, for one it does not have). */
function merged(def: CompDef, now: Comp | undefined, s: SetLine, file: string): { comp?: Comp; diag?: SetDiag } {
  const c: Comp = { ...(now ? plain(now) : {}), ...s.values } as Comp;
  for (const fd of def.fields) {
    if (fd.name in c) continue;
    if (fd.def === undefined) return { diag: { code: 'K105', file, line: s.line, msg: `'${def.name}' is missing '${fd.name}' (${s.name} does not have one to change)` } };
    c[fd.name] = fd.def;
  }
  // The scene's own checks (an axis that is not x, y or z, and so on) apply to a changed value too.
  try { parseScene(`entity e\n${compLine(def, c)}`, file); }
  catch (e) {
    const d = (e as { diags?: SetDiag[] }).diags?.[0];
    return { diag: { code: d?.code ?? 'K104', file, line: s.line, msg: d?.msg ?? String(e), hint: d?.hint } };
  }
  return { comp: c };
}

/**
 * The lines of this tick, made on the running world. Returns one error line per change that
 * could not be made (an entity that is not there at that tick, a field it lacks).
 */
export function applySets(w: World, sets: SetLine[], file = 'set'): string[] {
  const errs: string[] = [];
  for (const s of sets) {
    if (s.tick !== w.tick) continue;
    const id = w.ids.get(s.name);
    if (id === undefined) { errs.push(`E K152 ${file}:${s.line} no entity '${s.name}' at tick ${w.tick} (hint: ${suggest(s.name, w.ids.keys()) ?? 'it may be gone by then; watch it to see'})`); continue; }
    if (s.drop) { w.drop(id, s.comp); continue; }
    const def = registry.get(s.comp)!, now = w.get(id, s.comp);
    const m = merged(def, now, s, file);
    if (m.diag) { errs.push(fmt(m.diag)); continue; }
    // Changed in place, so that whatever holds the component (a backend's mirror) sees it as written to,
    // and counted as a change: a thing that does not move by itself is then looked at again where it now is.
    if (now) { Object.assign(now, m.comp); w.version++; }
    else w.add(id, s.comp, m.comp!);
  }
  return errs;
}

export const fmt = (d: SetDiag): string => `E ${d.code} ${d.file}:${d.line} ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`;

/** Lines whose tick the run never reached, as errors: a change that was asked for and not made. */
export function unreached(sets: SetLine[], start: number, end: number, file = 'set'): string[] {
  return sets.filter((s) => s.tick < start || s.tick > end)
    .map((s) => `E K153 ${file}:${s.line} tick ${s.tick} is outside the run (ticks ${start} to ${end}) (hint: ${s.tick > end ? `give ticks=${s.tick - start} or more` : 'the scene starts later'})`);
}

/**
 * The scene text with the changes written into it: each named component line takes the values
 * given (the rest of the line keeps the scene's values), a component the entity lacks gets a line
 * of its own, -COMP removes the line. Indentation and a trailing comment are kept. An entity must
 * have its own `entity` lines: one spawned from a tile map is changed in its prefab, by hand.
 */
export function writeSets(text: string, sets: SetLine[], sceneFile = 'scene', file = 'set'): { text: string; diags: SetDiag[]; lines: number } {
  const diags: SetDiag[] = [];
  const s = parseScene(text, sceneFile);
  const lines = text.split(/\r?\n/), nl = text.includes('\r\n') ? '\r\n' : '\n';
  // Later ticks win, as they would in the run; within a tick, the later line.
  const order = [...sets].sort((a, b) => a.tick - b.tick || a.line - b.line);
  // What each component will hold: name -> comp -> values (null: removed).
  const want = new Map<string, Map<string, Comp | null>>();
  for (const x of order) {
    const id = s.world.ids.get(x.name);
    if (id === undefined) { diags.push({ code: 'K152', file, line: x.line, msg: `no entity '${x.name}' in ${sceneFile}`, hint: suggest(x.name, s.world.ids.keys()) }); continue; }
    const head = lines.findIndex((l) => new RegExp(`^entity\\s+${x.name}\\s*(#.*)?$`).test(l));
    if (head < 0) { diags.push({ code: 'K154', file, line: x.line, msg: `'${x.name}' has no entity lines in ${sceneFile} (spawned from a tile map)`, hint: 'change its prefab in the scene file' }); continue; }
    const m = want.get(x.name) ?? new Map<string, Comp | null>();
    want.set(x.name, m);
    if (x.drop) { m.set(x.comp, null); continue; }
    const before = m.has(x.comp) ? m.get(x.comp) ?? undefined : s.world.get(id, x.comp);
    const r = merged(registry.get(x.comp)!, before, x, file);
    if (r.diag) diags.push(r.diag);
    else m.set(x.comp, r.comp!);
  }
  if (diags.length) return { text, diags, lines: 0 };
  // Line numbers (0-based) to replace, to remove, and to insert after.
  const put = new Map<number, string>(), cut = new Set<number>(), add = new Map<number, string[]>();
  let changed = 0;
  for (const [name, comps] of want) {
    const id = s.world.ids.get(name)!;
    const head = lines.findIndex((l) => new RegExp(`^entity\\s+${name}\\s*(#.*)?$`).test(l));
    // The entity's block runs to the next line that is not indented (or the end).
    let end = head + 1;
    while (end < lines.length && (/^\s/.test(lines[end]) || !lines[end].trim())) end++;
    while (end > head + 1 && !lines[end - 1].trim()) end--;
    for (const [comp, c] of comps) {
      const at = s.at.get(`${id} ${comp}`);
      const own = at !== undefined && at - 1 > head && at - 1 < end ? at - 1 : -1;
      if (c === null) { if (own >= 0) { cut.add(own); changed++; } continue; }
      const body = compLine(registry.get(comp)!, c).trim();
      if (own >= 0) {
        const old = lines[own], indent = /^\s*/.exec(old)![0], note = /\s+#(?![\w-]).*$/.exec(old.replace(/^\s*\S+/, ''))?.[0] ?? '';
        const next = `${indent}${body}${note}`;
        if (next !== old) { put.set(own, next); changed++; }
      } else {
        const indent = /^\s+/.exec(lines[head + 1] ?? '')?.[0] ?? '  ';
        add.set(end - 1, [...(add.get(end - 1) ?? []), `${indent}${body}`]);
        changed++;
      }
    }
  }
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (!cut.has(i)) out.push(put.get(i) ?? l);
    out.push(...(add.get(i) ?? []));
  });
  return { text: out.join(nl), diags, lines: changed };
}
