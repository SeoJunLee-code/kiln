// What an editor, a person's or an agent's, does to a world: commands addressed by entity name (the
// identifier a scene saves, and so the one that stays the same across saves, loads, copies and
// runs; an id is only a place in one run's tables), each kept in a log with what undoes it. And
// what it reads: the state as plain data, by name and component, values written as a scene writes
// them. The same checks as a scene line and a `set` line apply (src/set.ts), so a command that would
// make a scene that does not load is refused with the same error code.
//
//   const log = new Edits();
//   log.apply(w, { op: 'set', name: 'hero', comp: 'vel', values: { x: '3' } });   // '' or an error line
//   log.undo(w);
//   state(w, { ref: '#coin', comps: ['pos'] });
import { fmtFx } from './fx.ts';
import { applySets, parseSets } from './set.ts';
import { plain } from './store.ts';
import { registry } from './world.ts';
import type { Comp, World } from './world.ts';

/** Values as a scene line writes them: '3.5', 'xz', '#coin'. */
export type Values = Record<string, string | number>;
export type Cmd =
  | { op: 'spawn'; name: string; comps?: Record<string, Values> }
  | { op: 'despawn'; name: string }
  | { op: 'set'; name: string; comp: string; values: Values }
  | { op: 'drop'; name: string; comp: string };

/** What an entity held before a command, to put back: each component as it was, or null where it had none; `gone`: it was not there. */
interface Before { name: string; id: number; gone: boolean; comps: Record<string, Record<string, unknown> | null> }
export interface Done { cmd: Cmd; tick: number; before: Before }

const NAME = /^[A-Za-z_][\w-]*$/;

function before(w: World, name: string, comps: string[]): Before {
  const id = w.ids.get(name), out: Before = { name, id: id ?? -1, gone: id === undefined, comps: {} };
  for (const c of comps) { const v = id === undefined ? undefined : w.get(id, c); out.comps[c] = v ? plain(v) : null; }
  return out;
}

/** The components an entity has, in the order the registry names them (and any others after). */
const compsOf = (w: World, id: number): string[] => [...w.comps].filter(([, t]) => t.has(id)).map(([c]) => c);

/** A set line for the world's tick: the scene's own reading and checks for one component. */
function setLine(w: World, name: string, comp: string, values: Values): string {
  return `${w.tick} ${name} ${comp} ${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(' ')}`.trimEnd();
}

export class Edits {
  /** Every command that was made, oldest first, with what undoes it. */
  log: Done[] = [];

  /** Makes a command on `w`. '' when it was made; otherwise the error line, and nothing changed. */
  apply(w: World, cmd: Cmd): string {
    const err = (code: string, msg: string): string => `E ${code} edit ${msg}`;
    if (!NAME.test(cmd.name)) return err('K150', `'${cmd.name}' is not a name (letters, digits, _ and -, not first a digit)`);
    const id = w.ids.get(cmd.name);
    if (cmd.op === 'spawn') {
      if (id !== undefined) return err('K101', `'${cmd.name}' is there already`);
      const comps = cmd.comps ?? {};
      // Every component checked on a world of its own first, so a refused spawn leaves nothing behind.
      for (const [c, v] of Object.entries(comps)) {
        const { diags } = parseSets(setLine(w, cmd.name, c, v), 'edit');
        if (diags.length) return `E ${diags[0].code} edit ${diags[0].msg}${diags[0].hint ? ` (hint: ${diags[0].hint})` : ''}`;
      }
      const b = before(w, cmd.name, []);
      w.spawn(cmd.name);
      for (const [c, v] of Object.entries(comps)) {
        const e = this.set(w, cmd.name, c, v);
        if (e) { w.despawn(w.ids.get(cmd.name)!); return e; }
      }
      this.log.push({ cmd, tick: w.tick, before: b });
      return '';
    }
    if (id === undefined) return err('K152', `no entity '${cmd.name}'`);
    if (cmd.op === 'despawn') {
      const b = before(w, cmd.name, compsOf(w, id));
      w.despawn(id);
      this.log.push({ cmd, tick: w.tick, before: b });
      return '';
    }
    if (!registry.has(cmd.comp)) return err('K102', `unknown component '${cmd.comp}'`);
    const b = before(w, cmd.name, [cmd.comp]);
    if (cmd.op === 'drop') {
      if (!w.has(id, cmd.comp)) return err('K152', `'${cmd.name}' has no ${cmd.comp}`);
      w.drop(id, cmd.comp);
    } else {
      const e = this.set(w, cmd.name, cmd.comp, cmd.values);
      if (e) return e;
    }
    this.log.push({ cmd, tick: w.tick, before: b });
    return '';
  }

  private set(w: World, name: string, comp: string, values: Values): string {
    const { sets, diags } = parseSets(setLine(w, name, comp, values), 'edit');
    if (diags.length) return `E ${diags[0].code} edit ${diags[0].msg}${diags[0].hint ? ` (hint: ${diags[0].hint})` : ''}`;
    return applySets(w, sets, 'edit')[0] ?? '';
  }

  /** Takes back the last command: the entity as it was before it. False when there is none. */
  undo(w: World): boolean {
    const d = this.log.pop();
    if (!d) return false;
    const { name, gone, comps } = d.before;
    let id = w.ids.get(name);
    if (gone) { if (id !== undefined) w.despawn(id); return true; }
    // A despawned entity comes back in its own place (ids are never given again), so the scene reads as before.
    if (id === undefined) {
      id = d.before.id;
      if (w.names[id] !== null) id = w.spawn(name);
      else { w.names[id] = name; w.ids.set(name, id); w.version++; }
    }
    for (const [c, v] of Object.entries(comps)) {
      if (v) w.add(id, c, v as Comp);
      else w.drop(id, c);
    }
    return true;
  }

  /** The log as JSON lines: what was done, to be done again on the same scene (`replay`). */
  text(): string { return this.log.map((d) => JSON.stringify(d.cmd)).join('\n') + (this.log.length ? '\n' : ''); }

  /** Makes each command of a log made by `text` on `w`. The error lines of those refused. */
  replay(w: World, text: string): string[] {
    const errs: string[] = [];
    for (const line of text.split('\n')) if (line.trim()) { const e = this.apply(w, JSON.parse(line) as Cmd); if (e) errs.push(e); }
    return errs;
  }
}

export interface Entity { name: string; comps: Record<string, Record<string, string>> }

/**
 * The state as plain data: each entity (all, a name, or a #tag) with its components (all, or those
 * named), every value as a scene line writes it. The world's own settings come with it.
 */
export function state(w: World, o: { ref?: string; comps?: string[] } = {}): { tick: number; hz: number; gravity: string[]; entities: Entity[] } {
  const ids = o.ref ? w.match(o.ref) : w.names.map((n, i) => (n == null ? -1 : i)).filter((i) => i >= 0);
  const entities: Entity[] = [];
  for (const id of ids) {
    const e: Entity = { name: w.names[id]!, comps: {} };
    for (const def of registry.values()) {
      if (o.comps && !o.comps.includes(def.name)) continue;
      const c = w.get(id, def.name);
      if (!c) continue;
      const out: Record<string, string> = {};
      for (const f of def.fields) { const v = c[f.name]; out[f.name] = f.type === 'fx' && typeof v === 'number' ? fmtFx(v) : String(v ?? ''); }
      e.comps[def.name] = out;
    }
    entities.push(e);
  }
  return { tick: w.tick, hz: w.hz, gravity: [w.gx, w.gy, w.gz].map(fmtFx), entities };
}
