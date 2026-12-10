// A sketch: a Kiln scene with holes, a `game` block of rules, `level` lines and `check` blocks.
// `kiln find` (src/find.ts) fills the holes by searching; this file reads a sketch and, given a
// value for every hole, writes the game it stands for: NAME.kiln, NAME.ts (the rules) and an
// input file per check. What it writes is an ordinary Kiln game, read and changed as any other.
//
//   ?3..6        a number from 3 to 6 (steps of 1 when both ends are whole and close, else 64 steps)
//   ?3..6/0.25   the same in steps of 0.25
//   ?red|blue    one of these words
//   check NAME   a case: the lines under it (two spaces in) are input lines (TICK KEY down|up)
//                and expect lines; it passes when every expect does. `check NAME solve`: the
//                engine finds the input (solve) that meets its goals, after the input lines given.
//   level ...    a layout made by a generator from its arguments (src/parts/levels.ts)
//   board NAME: 40 30; wrap; rule B3/S23    a board of cells (src/parts/board.ts)
//   pattern NAME: .#. ..# ###               rows of a pattern a board can stamp
//   game         rules (src/parts/rules.ts)
import { compileRules, keyAction, RuleError } from './parts/rules.ts';
import type { GameLine, Rules } from './parts/rules.ts';
import { makeLevel, LEVELS } from './parts/levels.ts';
import { boardImages, boardScene, BoardError, parseBoard, parsePattern } from './parts/board.ts';
import type { BoardDef } from './parts/board.ts';

export interface Hole {
  /** h1, h2, ... in the order they are written */
  name: string;
  line: number;
  text: string;
  kind: 'num' | 'pick';
  lo: number; hi: number; step: number;
  options: string[];
  /** where it is: a scene token, a rule knob, a level argument */
  where: 'scene' | 'rule' | 'level';
  knob?: string;
}

export interface Check { name: string; line: number; solve: boolean; input: string[]; expects: string[] }

export interface Sketch {
  name: string;
  holes: Hole[];
  checks: Check[];
  /** scene lines with hole tokens; levels and rules replaced by markers */
  body: { line: number; text: string }[];
  rules?: Rules;
  levels: { line: number; gen: string; args: Record<string, string>; holeArgs: Record<string, string> }[];
  boards: BoardDef[];
  hz: number;
}

export class SketchError extends Error {
  line: number; file: string;
  constructor(file: string, line: number, msg: string) { super(`E K150 ${file}:${line} ${msg}`); this.line = line; this.file = file; }
}

const HOLE = /\?[^\s"]*/g;

export function parseHole(text: string, name: string, line: number, where: Hole['where'], file = 'sketch'): Hole {
  const t = text.slice(1);
  let m: RegExpExecArray | null;
  if ((m = /^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(t))) {
    const lo = +m[1], hi = +m[2];
    if (!(hi > lo)) throw new SketchError(file, line, `the hole ${text} must go from a smaller number to a larger one`);
    let step = m[3] ? +m[3] : Number.isInteger(lo) && Number.isInteger(hi) && hi - lo <= 64 ? 1 : +((hi - lo) / 64).toPrecision(2);
    if (!(step > 0)) step = 1;
    return { name, line, text, kind: 'num', lo, hi, step, options: [], where };
  }
  if (/^[^|]+(\|[^|]+)+$/.test(t)) return { name, line, text, kind: 'pick', lo: 0, hi: 0, step: 1, options: t.split('|'), where };
  throw new SketchError(file, line, `cannot read the hole '${text}' (forms: ?3..6, ?3..6/0.5, ?red|blue)`);
}

/** How many values a hole can take. */
export const size = (h: Hole): number => (h.kind === 'pick' ? h.options.length : Math.floor((h.hi - h.lo) / h.step + 1e-9) + 1);
/** The value at index i of a hole, as it is written in a scene. */
export function valueText(h: Hole, i: number): string {
  if (h.kind === 'pick') return h.options[i];
  const v = h.lo + i * h.step;
  return String(+v.toFixed(4));
}
export const valueNum = (h: Hole, i: number): number => (h.kind === 'pick' ? i : +valueText(h, i));

export function parseSketch(text: string, file = 'sketch.sketch'): Sketch {
  const lines = text.split(/\r?\n/);
  const name = (file.split(/[\\/]/).pop() ?? 'game').replace(/\.sketch$/, '').replace(/\.kiln$/, '');
  const holes: Hole[] = [], checks: Check[] = [], body: Sketch['body'] = [], game: GameLine[] = [];
  const levels: Sketch['levels'] = [], boards: BoardDef[] = [], patterns = new Map<string, string[]>();
  let hz = 60;
  let block: 'none' | 'game' | 'check' = 'none';
  const newHole = (tok: string, line: number, where: Hole['where']): Hole => {
    const h = parseHole(tok, `h${holes.length + 1}`, line, where, file);
    holes.push(h);
    return h;
  };
  for (let i = 0; i < lines.length; i++) {
    // a pattern's rows are made of # and ., so a # in them starts no comment
    const raw = lines[i], n = i + 1, s = /^pattern\s/.test(raw) ? raw : raw.replace(/\s+#(?![0-9a-fA-F]{3,8}\b|\w).*$/, '');
    const indented = /^\s/.test(raw), trimmed = s.trim();
    if (!trimmed || /^#(\s|$)/.test(trimmed)) { if (block === 'none') body.push({ line: n, text: '' }); continue; }
    if (indented && block === 'game') { game.push({ line: n, text: trimmed }); continue; }
    if (indented && block === 'check') { checkItem(checks[checks.length - 1], trimmed, n); continue; }
    block = 'none';
    let m: RegExpExecArray | null;
    if (trimmed === 'game' || trimmed.startsWith('game ')) { block = 'game'; body.push({ line: n, text: '@game' }); continue; }
    if ((m = /^check\s+(\S+)(?:\s+(solve))?\s*(?::\s*(.*))?$/.exec(trimmed))) {
      if (checks.some((c) => c.name === m![1])) throw new SketchError(file, n, `two checks named ${m[1]}`);
      if (!/^[A-Za-z0-9_-]+$/.test(m[1])) throw new SketchError(file, n, `a check's name is letters, digits, - and _`);
      const c: Check = { name: m[1], line: n, solve: !!m[2], input: [], expects: [] };
      checks.push(c);
      if (m[3] !== undefined) { for (const item of m[3].split(';').map((x) => x.trim()).filter(Boolean)) checkItem(c, item, n); }
      else block = 'check';
      continue;
    }
    // one line for an entity or a prefab: entity hero: pos 5 14; box 1 1; vel
    if ((m = /^(entity|prefab)\s+(\S+)\s*:\s*(.+)$/.exec(trimmed))) {
      body.push({ line: n, text: `${m[1]} ${m[2]}` });
      for (const comp of m[3].split(';').map((x) => x.trim()).filter(Boolean)) body.push({ line: n, text: '  ' + comp.replace(HOLE, (tok) => `@${newHole(tok, n, 'scene').name}@`) });
      continue;
    }
    if ((m = /^(board|pattern)\s+([A-Za-z_]\w*)\s*:\s*(.+)$/.exec(trimmed))) {
      try {
        if (m[1] === 'pattern') { patterns.set(m[2], parsePattern(m[3], n)); continue; }
        if (boards.some((b) => b.name === m![2])) throw new BoardError(n, `two boards named ${m[2]}`);
        boards.push(parseBoard(m[2], m[3], n));
      } catch (e) { if (e instanceof BoardError) throw new SketchError(file, e.line, e.message); throw e; }
      body.push({ line: n, text: `@board ${boards.length - 1}` });
      continue;
    }
    if ((m = /^level\s+(\S+)\s*(.*)$/.exec(trimmed))) {
      if (!LEVELS[m[1]]) throw new SketchError(file, n, `no level generator '${m[1]}' (there are: ${Object.keys(LEVELS).join(' ')})`);
      const args: Record<string, string> = {}, holeArgs: Record<string, string> = {};
      for (const kv of m[2].split(/\s+/).filter(Boolean)) {
        const [k, v] = kv.split('=');
        if (v === undefined) throw new SketchError(file, n, `level arguments are NAME=VALUE, not '${kv}'`);
        if (v.startsWith('?')) { const h = newHole(v, n, 'level'); holeArgs[k] = h.name; } else args[k] = v;
      }
      levels.push({ line: n, gen: m[1], args, holeArgs });
      body.push({ line: n, text: `@level ${levels.length - 1}` });
      continue;
    }
    if ((m = /^world\b.*\bhz=(\d+)/.exec(trimmed))) hz = +m[1];
    // a scene line: its holes become tokens @hN@
    const out = raw.replace(/\s+#(?![0-9a-fA-F]{3,8}\b|\w).*$/, '').replace(HOLE, (tok) => `@${newHole(tok, n, 'scene').name}@`);
    body.push({ line: n, text: out });
  }
  function checkItem(c: Check, item: string, n: number): void {
    let m: RegExpExecArray | null;
    if ((m = /^(\d+)\s+(click|point)\s+(\S+)\s+(\d+)\s+(\d+)$/.exec(item))) {
      // TICK click BOARD C R: the pointer to the middle of that cell and the mouse pressed for a tick
      const b = boards.find((x) => x.name === m![3]);
      if (!b) throw new SketchError(file, n, `no board '${m[3]}' to ${m[2]} on (a board line comes before the checks)`);
      const t = +m[1];
      c.input.push(`${t} pointer ${b.x + +m[4] + 0.5} ${b.y + +m[5] + 0.5}`);
      if (m[2] === 'click') c.input.push(`${t + 1} mouse down`, `${t + 2} mouse up`);
      return;
    }
    if (/^\d+\s+pointer\s+-?\d+(\.\d+)?\s+-?\d+(\.\d+)?$/.test(item)) { c.input.push(item); return; }
    if (/^\d+\s+\S+\s+(down|up|tap)$/.test(item)) {
      const [t, k, d] = item.split(/\s+/);
      c.input.push(`${t} ${d === 'tap' ? k : keyAction(k)} ${d}`);
    } else if (/^\d+\s+\S+$/.test(item)) {
      // TICK KEY: pressed for one tick
      const [t, k] = item.split(/\s+/);
      c.input.push(`${t} ${keyAction(k)} down`, `${+t + 1} ${keyAction(k)} up`);
    } else if (/^(expect\s+)?(reach|never|gone|event|count|at)\s/.test(item)) c.expects.push(item.replace(/^expect\s+/, ''));
    else throw new SketchError(file, n, `in a check: input (TICK KEY, TICK KEY down|up, TICK BUTTON tap, TICK click BOARD C R, TICK point BOARD C R, TICK pointer X Y) and expects (at, reach, never, gone, event, count), not '${item}'`);
  }
  let rules: Rules | undefined;
  if (game.length) {
    try { rules = compileRules(game, hz, { boards, patterns, camera: body.some((b) => /^\s+camera\b/.test(b.text)) }); } catch (e) {
      if (e instanceof RuleError) throw new SketchError(file, e.line, e.message);
      throw e;
    }
    for (const rh of rules.holes) { const h = newHole(rh.text, rh.line, 'rule'); h.knob = rh.knob; }
  }
  if (rules) for (const c of autoChecks(rules, game)) if (!checks.some((x) => x.name === c.name)) checks.push(c);
  return { name, holes, checks, body, rules, levels, boards, hz };
}

/**
 * Checks the rules promise, added by the engine (a check of the sketch with the same name wins):
 *   auto-title  the title shows its lines (a {var} in one as its starting value)
 *   auto-start  the start key leaves the title: the event start, the title's lines gone
 *   auto-pause  the pause key stops the run (its time does not move, the paused lines show) and
 *               pressed again goes on from there
 * These are the failures judges found most often in hand-made games (TTVG pilot, 2026-12-09).
 */
function autoChecks(r: Rules, game: GameLine[]): Check[] {
  const out: Check[] = [], line = game[0]?.line ?? 0;
  const inits = new Map<string, string>();
  for (const g of game) { const m = /^(var|keep)\s+(.+)$/.exec(g.text); if (m) for (const v of m[2].split(/\s+/)) { const [k, i] = v.split('='); inits.set(k, i ?? '0'); } }
  for (const g of game) { const m = /^best\s+(\w+)\s+of/.exec(g.text); if (m) inits.set(m[1], '0'); }
  // a text as it shows at the start: {var} as its first value; null when it needs more than that
  const first = (t: string): string | null => {
    let ok = true;
    const v = t.replace(/\{\s*(\w+)\s*(?::\d)?\}/g, (_, name) => { if (!inits.has(name)) ok = false; return String(Math.floor(+inits.get(name)!)); });
    return ok && !/[{}]/.test(v) ? v.replace(/ /g, '_') || '_' : null;
  };
  const titles = r.screens.filter((s) => s.mode === 'title' && s.plain);
  const shown = titles.map((s) => [s.label, first(s.text)] as const).filter(([, t]) => t !== null);
  if (shown.length) out.push({ name: 'auto-title', line, solve: false, input: [], expects: shown.map(([l, t]) => `at 2 ${l}.label.text == ${t}`) });
  const start = r.start, startIn = titles.length && start ? [`10 ${start} down`, `11 ${start} up`] : [];
  if (titles.length && start) out.push({ name: 'auto-start', line, solve: false, input: startIn, expects: ['event start by 12', ...titles.map((s) => `at 12 ${s.label}.label.text == _`)] });
  if (r.pause) {
    const p = r.pause, paused = r.screens.filter((s) => s.mode === 'paused' && s.plain).map((s) => [s.label, first(s.text)] as const).filter(([, t]) => t !== null);
    out.push({ name: 'auto-pause', line, solve: false, input: [...startIn, `20 ${p} down`, `21 ${p} up`, `50 ${p} down`, `51 ${p} up`],
      expects: ['event paused by 22', ...paused.map(([l, t]) => `at 30 ${l}.label.text == ${t}`), 'at 49 game.vars.t == @22', 'event resumed by 52', 'at 60 game.vars.t > @49'] });
  }
  return out;
}

export interface Game { files: Record<string, string>; scene: string; script?: string; main: string }

/** The game a sketch stands for, with these hole values (an index per hole). */
export function expand(sk: Sketch, pick: number[], file = 'sketch'): Game {
  const val = (name: string): string => { const h = sk.holes.find((x) => x.name === name)!; return valueText(h, pick[sk.holes.indexOf(h)]); };
  const knobs: Record<string, number> = {};
  for (const h of sk.holes) if (h.where === 'rule') knobs[h.knob!] = valueNum(h, pick[sk.holes.indexOf(h)]);
  const main = `${sk.name}.kiln`, out: string[] = [], images: Record<string, string> = {};
  let used = false;
  for (const b of sk.body) {
    if (b.text === '@game') { used = true; continue; }
    if (b.text.startsWith('@board ')) {
      const bd = sk.boards[+b.text.slice(7)];
      out.push(boardScene(bd).trimEnd());
      Object.assign(images, boardImages(bd));
      continue;
    }
    if (b.text.startsWith('@level ')) {
      const lv = sk.levels[+b.text.slice(7)], args = { ...lv.args };
      for (const [k, hn] of Object.entries(lv.holeArgs)) args[k] = val(hn);
      try { out.push(makeLevel(lv.gen, args).trimEnd()); } catch (e) { throw new SketchError(file, lv.line, (e as Error).message); }
      continue;
    }
    out.push(b.text.replace(/@(h\d+)@/g, (_, hn) => val(hn)));
  }
  let text = out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  const files: Record<string, string> = { ...images };
  if (sk.rules && used) {
    // the script goes in after the world line, the game's entities at the end
    const use = `use ./${sk.name}.ts`;
    text = /^world\b.*$/m.test(text) ? text.replace(/^(world\b.*)$/m, `$1\n${use}`) : `${use}\n${text}`;
    text = text.trimEnd() + '\n\n' + sk.rules.scene(knobs);
    files[`${sk.name}.ts`] = sk.rules.script;
  }
  files[main] = text;
  for (const c of sk.checks) files[`${sk.name}.${c.name}.input`] = checkInput(c);
  // The scene says what working means too: the expects of a plain check (one without input
  // first), and that check's input as NAME.input, so `test` on the scene alone judges something.
  const plain = sk.checks.filter((c) => !c.solve && !c.expects.some((e) => /@\d+([+-][\d.]+)?$/.test(e)));
  const own = plain.find((c) => !c.input.length) ?? plain[0];
  if (own) {
    files[main] = text = text.trimEnd() + '\n\n# what working means without input: check ' + own.name + '\n' + own.expects.map((e) => `expect ${e}`).join('\n') + '\n';
    if (own.input.length) files[`${sk.name}.input`] = own.input.join('\n') + '\n';
  }
  return { files, scene: text, script: files[`${sk.name}.ts`], main };
}

/** A check's input file: its input lines and its own expect lines (`test` runs them in place of the scene's). */
export const checkInput = (c: Check, input = c.input.join('\n')): string =>
  `# check ${c.name}\n${input.trim() ? input.trim() + '\n' : ''}${c.expects.map((e) => `expect ${e}`).join('\n')}\n`;
