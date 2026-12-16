// kiln branch: the Time Machine (plan 2026-12-16 §8.2). Play a scene to tick T, save the world
// there (src/net.ts, the save rollback and synctest already trust), and from that one state run
// several branches: another input from T on, a value changed at T (set lines), or a policy
// player (src/playtest.ts). Each branch is held against the trunk, the scene's own input going
// on from T: the first tick at which it differs and which fields differ there, and how far
// apart they are at the end (fields and events). The ticks before T are played once, not once
// a branch. Branch inputs are written in the game's ticks, as any input is; lines before T are
// not read (what the trunk held at T is held in every branch until the branch lets go).
import { restore, save } from './net.ts';
import { freeLink } from './physics.ts';
import { gameOf, play, POLICIES } from './playtest.ts';
import { run } from './run.ts';
import type { Mods } from './run.ts';
import { applySets, parseSets } from './set.ts';
import type { SetLine } from './set.ts';
import { hash, parseInput, step } from './sim.ts';
import type { InputScript } from './sim.ts';
import { cloneWorld } from './solve.ts';
import { differences } from './commands.ts';
import type { World } from './world.ts';

/** One way on from the saved tick: an input, set lines, or a policy and its seed. */
export interface Branch { name: string; input?: string; set?: string; policy?: string; seed?: number }

export interface BranchOptions {
  text: string; file: string; mods: Mods;
  /** the trunk: the input played up to `at`, and on from it as the branch the others are held against */
  input?: string;
  at: number;
  /** ticks each branch runs after `at` */
  ticks: number;
  branches: Branch[];
  /** text of the scene's scripts, for the keys a policy may press */
  scripts?: string;
}

/** Lines of difference shown for each branch; the rest are counted. */
const SHOWN = 6;

interface Side { hashes: string[]; events: string[]; end: World; load?: string }

/**
 * The branches from one saved state, each held against the trunk. Lines for the reply and the
 * exit code: 0, or 1 when the saved state did not come back exactly (then nothing is compared).
 */
export function branch(o: BranchOptions): { lines: string[]; code: number; inputs: Map<string, string> } {
  const start = run(o.text, { file: o.file, mods: o.mods, ticks: 0 }).world.tick;
  if (o.at < start) return { lines: [`E K002 branch: --at ${o.at} is before the scene's first tick ${start}`, 'fail errors=1'], code: 2, inputs: new Map() };
  const pre = run(o.text, { input: o.input, file: o.file, mods: o.mods, ticks: o.at - start });
  const w = pre.world;
  if (pre.load !== undefined || w.tick !== o.at) {
    freeLink(w);
    return { lines: [`E K002 branch: the trunk ends at tick ${w.tick}${pre.load ? ` (load ${pre.load})` : ''}, before --at ${o.at}`, 'fail errors=1'], code: 2, inputs: new Map() };
  }
  const snap = save(w), saved = hash(w);
  restore(w, snap);
  const back = hash(w), name = o.file.replace(/^.*[\\/]/, '');
  const head = `branch ${name} at tick ${o.at}: state ${saved}, restored ${back}; ${o.ticks} ticks on`;
  if (back !== saved) { freeLink(w); return { lines: [head, `E K163 restoring the save gives another state (hint: see kiln synctest ${name})`, 'fail branch'], code: 1, inputs: new Map() }; }
  const trunkLines = (o.input ?? '').split(/\r?\n/).filter((l) => l.trim() && !/^\s*(#|expect)/.test(l));
  const prefix = trunkLines.filter((l) => +l.trim().split(/\s+/)[0] < o.at);
  const g = gameOf(o.text, o.file, o.mods, o.scripts, o.ticks);

  /** Run one side from the save; `upTo`: stop after that many ticks (to look at a tick). */
  const side = (b: Branch | null, upTo = o.ticks): Side => {
    restore(w, snap);
    const heard = w.events.length, hashes: string[] = [];
    let load: string | undefined;
    const script: InputScript = parseInput(b?.input ?? o.input ?? '', b ? b.name : 'trunk');
    const sets: SetLine[] = b?.set ? parseSets(b.set, b.name).sets : [];
    for (let k = 0; k < upTo && load === undefined; k++) {
      const now = sets.filter((s) => s.tick === w.tick);
      if (now.length) applySets(w, now, b!.name);
      const e0 = w.events.length;
      step(w, script);
      hashes.push(hash(w));
      for (let i = e0; i < w.events.length && load === undefined; i++) if (w.events[i].name === 'load' && w.events[i].a) load = w.events[i].a;
    }
    const events = w.events.slice(heard).map((e) => `${e.name}@${e.tick}`);
    return { hashes, events, end: cloneWorld(w), load };
  };

  const trunk = side(null);
  const lines = [head, `trunk${' '.repeat(Math.max(1, 14 - 5))}end tick ${trunk.end.tick} hash ${trunk.hashes.at(-1) ?? saved}; events ${said(trunk.events)}`];
  let differ = 0;
  const inputs = new Map<string, string>();
  for (let b of o.branches) {
    if (b.policy && !POLICIES.includes(b.policy)) { lines.push(`E K002 ${b.name}: unknown policy '${b.policy}' (valid: ${POLICIES.join(' ')})`); continue; }
    if (b.set) {
      const bad = parseSets(b.set, b.name).diags;
      if (bad.length) { lines.push(...bad.map((d) => `E ${d.code} ${b.name}: ${d.msg}${d.hint ? ` (hint: ${d.hint})` : ''}`)); continue; }
    }
    // A policy plays once from the save; from then on the branch is the input it pressed.
    let input: string | undefined;
    if (b.policy) {
      restore(w, snap);
      input = play(g, b.policy, b.seed ?? 1, o.ticks, { world: w, lines: prefix }).input;
      inputs.set(b.name, input);
      b = { name: b.name, input };
    }
    const s = side(b), pad = ' '.repeat(Math.max(1, 14 - b.name.length));
    const n = Math.min(s.hashes.length, trunk.hashes.length);
    let at = 0;
    while (at < n && s.hashes[at] === trunk.hashes[at]) at++;
    if (at === n && s.hashes.length === trunk.hashes.length) { lines.push(`${b.name}${pad}same as the trunk to tick ${s.end.tick} (hash ${s.hashes.at(-1) ?? saved})`); continue; }
    differ++;
    if (at === n) { lines.push(`${b.name}${pad}same as the trunk through tick ${o.at + n}, then ${s.hashes.length < trunk.hashes.length ? 'it' : 'the trunk'} ends`); continue; }
    // Both sides again from the save, to the tick they part: the fields that differ first.
    const one = side(null, at + 1).end, two = side(b, at + 1).end;
    const first = differences(one, two, Infinity), last = differences(trunk.end, s.end, Infinity);
    lines.push(`${b.name}${pad}first differs at tick ${o.at + at + 1}: ${first.slice(0, SHOWN).join('; ') || '(only state the scene text does not hold)'}${first.length > SHOWN ? ` (+${first.length - SHOWN})` : ''}`);
    lines.push(`${' '.repeat(14)}end tick ${s.end.tick} hash ${s.hashes.at(-1)}: ${last.length} field${last.length === 1 ? '' : 's'} differ${last.length === 1 ? 's' : ''}${last.length ? ` (${last.slice(0, SHOWN).join('; ')}${last.length > SHOWN ? '; ...' : ''})` : ''}; events ${said(s.events)}`);
    if (input) lines.push(`${' '.repeat(14)}input of the policy from tick ${o.at}: ${input.split('\n').filter((l) => l && +l.split(' ')[0] >= o.at).length} lines (--out writes it)`);
  }
  freeLink(w);
  lines.push(`ok branch at=${o.at} branches=${o.branches.length} differ=${differ} ticks=${o.ticks}`);
  return { lines, code: 0, inputs };
}

const said = (events: string[]): string => (events.length ? events.slice(0, 5).join(' ') + (events.length > 5 ? ` (+${events.length - 5})` : '') : 'none');

/**
 * `kiln branch SCENE --at T [--input FILE] --try X [--try Y ...] [--ticks N] [--out DIR]`.
 * X is an input file, `set:TICK ENTITY COMP values[;...]`, or `policy:NAME[:SEED]`.
 */
export async function branchCommand(args: string[]): Promise<{ text: string; code: number }> {
  const { existsSync, mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { basename, dirname, join } = await import('node:path');
  const { loadMods } = await import('./load.ts');
  const { loadBackend, physicsOf } = await import('./physics.ts');
  const { parseScene } = await import('./scene.ts');
  const { lastTick } = await import('./expect.ts');
  const { read } = await import('./run.ts');
  const file = args[0], tries: string[] = [];
  let at: number | undefined, ticks: number | undefined, inputFile: string | undefined, out: string | undefined;
  const usage = 'branch takes --at TICK, --try FILE|set:LINES|policy:NAME[:SEED] (one or more), --input FILE, --ticks N, --out DIR';
  for (let i = 1; i < args.length; i++) {
    const k = args[i], v = args[++i] ?? '';
    if (k === '--at' && /^\d+$/.test(v)) at = +v;
    else if (k === '--ticks' && /^[1-9]\d*$/.test(v)) ticks = +v;
    else if (k === '--input') inputFile = v;
    else if (k === '--try' && v) tries.push(v);
    else if (k === '--out' && v) out = v;
    else return { text: `E K002 ${usage} ('${k}' ${v})\n`, code: 2 };
  }
  if (!file || at === undefined || !tries.length) return { text: `E K002 ${usage}\n`, code: 2 };
  let text: string, input: string | undefined;
  inputFile ??= existsSync(file.replace(/\.kiln$/, '.input')) && /\.kiln$/.test(file) ? file.replace(/\.kiln$/, '.input') : undefined;
  try {
    text = readFileSync(file, 'utf8');
    if (inputFile) input = readFileSync(inputFile, 'utf8');
  } catch (e) { return { text: `E K001 cannot read file: ${(e as Error).message}\n`, code: 2 }; }
  const branches: Branch[] = [];
  let sets = 0;
  for (const t of tries) {
    const pol = /^policy:([a-z]+)(?::(\d+))?$/.exec(t);
    if (pol) branches.push({ name: `${pol[1]}:${pol[2] ?? 1}`, policy: pol[1], seed: +(pol[2] ?? 1) });
    else if (t.startsWith('set:')) branches.push({ name: `set${++sets}`, set: t.slice(4).split(';').map((l) => l.trim()).join('\n') });
    else {
      try { branches.push({ name: basename(t), input: readFileSync(t, 'utf8') }); }
      catch (e) { return { text: `E K001 --try ${t}: ${(e as Error).message}\n`, code: 2 }; }
    }
  }
  try {
    const mods = await loadMods(text, file);
    await loadBackend(physicsOf(text), file);
    const s = parseScene(text, file);
    const scripts = s.uses.map((u) => readFileSync(join(dirname(file), u), 'utf8')).join('\n');
    // As long as test plays it: to the last tick an expect reads, or the trunk's last key if later.
    const lastKey = Math.max(-1, ...(input ?? '').split(/\r?\n/).map((l) => +(/^\s*(\d+)\s/.exec(l)?.[1] ?? -1)));
    const until = Math.max(lastKey + 1, lastTick(read(text, file).checks));
    const r = branch({ text, file, mods, input, at, ticks: ticks ?? (until > at ? until - at : 600), branches, scripts });
    if (out && r.inputs.size) {
      mkdirSync(out, { recursive: true });
      for (const [name, inp] of r.inputs) {
        const to = join(out, `${basename(file).replace(/\.kiln$/, '')}.${name.replace(':', '-')}.input`);
        writeFileSync(to, `# kiln branch ${basename(file)} --at ${at} --try policy:${name}: the trunk to tick ${at}, then the policy\n${inp}`);
        r.lines.splice(r.lines.length - 1, 0, `wrote ${to}`);
      }
    }
    return { text: r.lines.join('\n') + '\n', code: r.code };
  } catch (e) {
    const m = (e as Error).message;
    return { text: `${m.startsWith('E ') ? m : `E K125 ${m.split('\n')[0]}`}\nfail errors=1\n`, code: 2 };
  }
}
