// Changing a game while it runs: scene lines with a tick in front.
//   120 ball vel y=-3      at tick 120, ball's vel takes y=-3 and keeps its other values
//   120 hero ctrl 6 12     positional values, as in a scene file (a new component takes defaults)
//   200 door -solid        the component comes off
//   200 coin2 +entity coin a new entity, a copy of coin as it is at that tick (no name after it: with nothing)
//   200 coin -entity       the entity goes
//   200 map tile 3,1=#     the cell of tiles map in column 3, row 1 (from 0) becomes '#'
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
  /** only the fields the line gives; for +entity `from` (or ''), for tile `col`, `row` and `ch` */
  values: Comp;
}

// Not components: lines about the entity itself and about one cell of a map.
const MAKE = '+entity', GONE = '-entity', TILE = 'tile';
export interface SetDiag { code: string; file: string; line: number; msg: string; hint?: string }

const NAME = /^[A-Za-z_][\w-]*$/;

/** Read the values of one component line the way a scene file is read: positional, then name=value. */
function values(def: CompDef, toks: string[], line: number, file: string, diags: SetDiag[]): Comp | null {
  const data: Comp = {};
  let n = 0, bad = false;
  const usage = `${def.name} ${def.fields.map((f) => (f.def === undefined ? f.name : `[${f.name}]`)).join(' ')}`;
  // `pos x=4.4,z=5.4` is `pos x=4.4 z=5.4`, where the comma cannot be the value's own: x is a number.
  const apart = (t: string): string[] => (/^(fx|int)$/.test(def.fields.find((f) => t.startsWith(`${f.name}=`))?.type ?? '') ? t.split(/,(?=[a-z]\w*=)/i) : [t]);
  for (const t of toks.flatMap(apart)) {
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
  // A `;` parts two lines where a TICK and a name come after it: one inside a value (`path=6,20;6,6`) is the value's.
  text.split(/\r?\n|;(?=\s*(?:\d+[ \t]+[A-Za-z_]|#|;|\r?\n|$))/).forEach((raw, i) => {
    // A comment as in a scene file: '#' that is not a #tag and not a value (glyph=#).
    const line = i + 1, tok = raw.replace(/(?<!=)#(?![\w-]).*$/, '').trim().split(/\s+/).filter(Boolean);
    if (!tok.length) return;
    const fault = (code: string, msg: string, hint?: string): void => void diags.push({ code, file, line, msg, hint });
    if (!/^\d+$/.test(tok[0]) || tok.length < 3 || !NAME.test(tok[1])) return fault('K150', `expected 'TICK ENTITY COMPONENT [values]' or 'TICK ENTITY -COMPONENT'`, 'e.g. 120 ball vel y=-3');
    const at = { line, tick: +tok[0], name: tok[1] };
    if (tok[2] === MAKE) {
      if (tok.length > 4 || (tok[3] !== undefined && !NAME.test(tok[3]))) return fault('K150', `expected 'TICK NAME +entity [FROM]'`, 'e.g. 120 coin2 +entity coin');
      return void sets.push({ ...at, comp: MAKE, drop: false, values: { from: tok[3] ?? '' } });
    }
    if (tok[2] === GONE) {
      if (tok.length > 3) return fault('K150', `-entity takes no values`);
      return void sets.push({ ...at, comp: GONE, drop: true, values: {} });
    }
    if (tok[2] === TILE) {
      const m = tok.length === 4 ? /^(\d+),(\d+)=(\S)$/.exec(tok[3]) : null;
      if (!m) return fault('K150', `expected 'TICK MAP tile COL,ROW=CHAR'`, 'e.g. 120 map tile 3,1=#');
      return void sets.push({ ...at, comp: TILE, drop: false, values: { col: +m[1], row: +m[2], ch: m[3] } });
    }
    const drop = tok[2].startsWith('-'), comp = drop ? tok[2].slice(1) : tok[2];
    const def = registry.get(comp);
    if (!def) return fault('K102', `unknown component '${comp}'`, suggest(comp, registry.keys()));
    if (comp === 'tiles') return fault('K151', `'tiles' cannot be changed while the game runs`, 'edit the scene file');
    if (drop && tok.length > 3) return fault('K150', `-${comp} takes no values`);
    const v = drop ? {} : values(def, tok.slice(3), line, file, diags);
    if (v) sets.push({ ...at, comp, drop, values: v });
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
    if (s.comp === MAKE) {
      if (id !== undefined) { errs.push(`E K156 ${file}:${s.line} there is already an entity '${s.name}' at tick ${w.tick}`); continue; }
      const from = s.values.from ? w.ids.get(s.values.from as string) : undefined;
      if (s.values.from && from === undefined) { errs.push(`E K152 ${file}:${s.line} no entity '${s.values.from}' to copy at tick ${w.tick}`); continue; }
      const made = w.born(s.name);
      // Every component the other has at this tick, as it is now: a copy, not shared.
      if (from !== undefined) for (const comp of w.comps.keys()) { const c = w.read(from, comp); if (c) w.add(made, comp, c); }
      w.version++;
      continue;
    }
    if (id === undefined) { errs.push(`E K152 ${file}:${s.line} no entity '${s.name}' at tick ${w.tick} (hint: ${suggest(s.name, w.ids.keys()) ?? 'it may be gone by then; watch it to see'})`); continue; }
    if (s.comp === GONE) { w.despawn(id); continue; }
    if (s.comp === TILE) {
      const t = w.get(id, 'tiles'), e = t && paint(t.rows as string, s, t.spawn as string, file);
      if (!t) errs.push(`E K155 ${file}:${s.line} '${s.name}' has no tiles`);
      else if (e && typeof e !== 'string') errs.push(fmt(e));
      else if (e !== t.rows) { t.rows = e; w.version++; }
      continue;
    }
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

/** Rows of a map with one cell painted, or why it cannot be: a cell outside the map, or a character that spawns an entity on load. */
function paint(rows: string, s: SetLine, spawn: string, file: string): string | SetDiag {
  const all = rows.split('\n'), { col, row, ch } = s.values as { col: number; row: number; ch: string };
  const fault = (msg: string, hint?: string): SetDiag => ({ code: 'K155', file, line: s.line, msg, hint });
  if (row >= all.length || col >= all[row].length) return fault(`cell ${col},${row} is outside '${s.name}' (${Math.max(...all.map((r) => r.length))} by ${all.length})`);
  const spawns = spawn.split(',').map((p) => p[0]);
  if (spawns.includes(ch)) return fault(`'${ch}' spawns an entity when the scene loads; it is not painted while the game runs`, 'make the entity with +entity instead');
  all[row] = all[row].slice(0, col) + ch + all[row].slice(col + 1);
  return all.join('\n');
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
 * -entity removes the entity's lines; +entity adds an entity at the end of the file, with the
 * lines of the one it copies as the scene (and the changes before it) has them; `tile` writes the
 * cell into the map's rows. The text that comes out must load, or nothing is written.
 */
export function writeSets(text: string, sets: SetLine[], sceneFile = 'scene', file = 'set'): { text: string; diags: SetDiag[]; lines: number } {
  const diags: SetDiag[] = [];
  const s = parseScene(text, sceneFile);
  const lines = text.split(/\r?\n/), nl = text.includes('\r\n') ? '\r\n' : '\n';
  const fault = (x: SetLine, code: string, msg: string, hint?: string): void => void diags.push({ code, file, line: x.line, msg, hint });
  const headOf = (name: string): number => lines.findIndex((l) => new RegExp(`^entity\\s+${name}\\s*(#.*)?$`).test(l));
  // The entity's block runs to the next line that is not indented (or the end).
  const endOf = (head: number): number => {
    let end = head + 1;
    while (end < lines.length && (/^\s/.test(lines[end]) || !lines[end].trim())) end++;
    while (end > head + 1 && !lines[end - 1].trim()) end--;
    return end;
  };
  // Later ticks win, as they would in the run; within a tick, the later line.
  const order = [...sets].sort((a, b) => a.tick - b.tick || a.line - b.line);
  // What each component of an entity in the file will hold: name -> comp -> values (null: removed).
  const want = new Map<string, Map<string, Comp | null>>();
  // Cells painted on maps in the file, entities of the file taken out, and entities made, with all they hold.
  const cells = new Map<string, SetLine[]>(), gone = new Set<string>(), made = new Map<string, Map<string, Comp>>();
  for (const x of order) {
    const id = gone.has(x.name) ? undefined : s.world.ids.get(x.name), own = made.get(x.name);
    if (x.comp === MAKE) {
      if (own || id !== undefined) { fault(x, 'K156', `there is already an entity '${x.name}' in ${sceneFile}`); continue; }
      const from = x.values.from as string, comps = new Map<string, Comp>();
      const fid = from && !gone.has(from) ? s.world.ids.get(from) : undefined, fm = made.get(from);
      if (fm) for (const [k, c] of fm) comps.set(k, { ...c });
      else if (fid !== undefined) {
        for (const k of s.world.comps.keys()) { const c = s.world.read(fid, k); if (c) comps.set(k, c); }
        for (const [k, c] of want.get(from) ?? []) { if (c) comps.set(k, { ...c }); else comps.delete(k); }
        const t = comps.get('tiles');
        for (const p of t ? cells.get(from) ?? [] : []) { const r = paint(t!.rows as string, p, '', file); if (typeof r === 'string') t!.rows = r; }
      } else if (from) { fault(x, 'K152', `no entity '${from}' to copy in ${sceneFile}`, suggest(from, s.world.ids.keys())); continue; }
      made.set(x.name, comps);
      continue;
    }
    if (!own && id === undefined) { fault(x, 'K152', `no entity '${x.name}' in ${sceneFile}`, gone.has(x.name) ? 'it was taken out before' : suggest(x.name, s.world.ids.keys())); continue; }
    if (own) {
      if (x.comp === GONE) made.delete(x.name);
      else if (x.comp === TILE) {
        const t = own.get('tiles'), r = t && paint(t.rows as string, x, t.spawn as string, file);
        if (!t) fault(x, 'K155', `'${x.name}' has no tiles`);
        else if (typeof r !== 'string') diags.push(r!);
        else t.rows = r;
      } else if (x.drop) own.delete(x.comp);
      else {
        const r = merged(registry.get(x.comp)!, own.get(x.comp), x, file);
        if (r.diag) diags.push(r.diag);
        else own.set(x.comp, r.comp!);
      }
      continue;
    }
    if (headOf(x.name) < 0) { fault(x, 'K154', `'${x.name}' has no entity lines in ${sceneFile} (spawned from a tile map)`, 'change its prefab in the scene file'); continue; }
    if (x.comp === GONE) { gone.add(x.name); continue; }
    if (x.comp === TILE) {
      if (!s.world.has(id!, 'tiles')) fault(x, 'K155', `'${x.name}' has no tiles`);
      else cells.set(x.name, [...(cells.get(x.name) ?? []), x]);
      continue;
    }
    const m = want.get(x.name) ?? new Map<string, Comp | null>();
    want.set(x.name, m);
    if (x.drop) { m.set(x.comp, null); continue; }
    const before = m.has(x.comp) ? m.get(x.comp) ?? undefined : s.world.get(id!, x.comp);
    const r = merged(registry.get(x.comp)!, before, x, file);
    if (r.diag) diags.push(r.diag);
    else m.set(x.comp, r.comp!);
  }
  // Line numbers (0-based) to replace, to remove, and to insert after.
  const put = new Map<number, string>(), cut = new Set<number>(), add = new Map<number, string[]>();
  let changed = 0;
  // A painted cell is written into the row lines under the map's own `tiles` line, as they stand in the file.
  for (const [name, paints] of cells) {
    if (gone.has(name)) continue;
    const id = s.world.ids.get(name)!, head = headOf(name), at = s.at.get(`${id} tiles`)! - 1;
    if (at <= head || at >= endOf(head)) { fault(paints[0], 'K154', `the tiles of '${name}' are not written under it in ${sceneFile} (from a prefab)`, 'paint the prefab\'s rows by hand'); continue; }
    const rowAt: number[] = [];
    for (let i = at + 1; i < lines.length && (/^ {4}\S/.test(lines[i]) || !lines[i].trim()); i++) if (lines[i].trim()) rowAt.push(i);
    let rows = rowAt.map((i) => lines[i].slice(4).trimEnd()).join('\n');
    // The map's spawn characters as the file has them (the scene read clears them once spawned).
    const spawn = /\sspawn=(\S+)/.exec(lines[at])?.[1] ?? '';
    for (const p of paints) {
      const was = rows.split('\n')[p.values.row as number]?.[p.values.col as number];
      const r = was && spawn.split(',').some((e) => e[0] === was) ? { code: 'K155', file, line: p.line, msg: `cell ${p.values.col},${p.values.row} of '${name}' holds '${was}', which spawns an entity`, hint: 'take the entity out with -entity, and paint the map by hand' } : paint(rows, p, spawn, file);
      if (typeof r === 'string') rows = r;
      else diags.push(r);
    }
    rows.split('\n').forEach((r, k) => { const l = `    ${r}`; if (l !== lines[rowAt[k]].trimEnd()) { put.set(rowAt[k], l); changed++; } });
  }
  for (const name of gone) {
    const head = headOf(name), end = endOf(head);
    for (let i = head; i < end; i++) cut.add(i);
    changed += end - head;
  }
  for (const [name, comps] of want) {
    if (gone.has(name)) continue;
    const id = s.world.ids.get(name)!, head = headOf(name), end = endOf(head);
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
  // Entities made go after the last line that is not blank, in the order made, their components in the usual order.
  let last = lines.length - 1;
  while (last > 0 && !lines[last].trim()) last--;
  for (const [name, comps] of made) {
    const block = [`entity ${name}`];
    for (const def of registry.values()) {
      const c = comps.get(def.name);
      if (!c) continue;
      block.push(`  ${compLine(def, c).trim()}`);
      if (def.name === 'tiles') block.push(...(c.rows as string).split('\n').map((r) => `    ${r}`));
    }
    add.set(last, [...(add.get(last) ?? []), ...block]);
    changed += block.length;
  }
  if (diags.length) return { text, diags, lines: 0 };
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (!cut.has(i)) out.push(put.get(i) ?? l);
    out.push(...(add.get(i) ?? []));
  });
  const next = out.join(nl);
  // Something else may name what was taken out (a trigger's target, an expect): then the scene would not load.
  try { parseScene(next, sceneFile); }
  catch (e) {
    const d = (e as { diags?: SetDiag[] }).diags?.[0];
    return { text, diags: [{ code: d?.code ?? 'K157', file, line: order[order.length - 1]?.line ?? 1, msg: `${sceneFile} would not load with these changes: ${d ? `line ${d.line} ${d.msg}` : String(e)}`, hint: d?.hint }], lines: 0 };
  }
  return { text: next, diags, lines: changed };
}
