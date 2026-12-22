// What might mend a game whose expect does not hold: every line changed in one place, those nearest to that expect
// first. Nothing here says that a change is right: wrong.ts plays each, tells the lines whose change makes the expect
// hold, and offers only a change with which every expect holds. An expect, an input or a name in one is never changed.

/** One line of the game as it is (`was`) and as it might be (`now`). */
export interface Change { file: string; line: number; was: string; now: string }
export type Mend = Change & { id: number; what: string; near: number };
const NUM = /(?<=[ =,:])-?\d+(?:\.\d+)?(?=$|[ ,:+])/g;
const fmt = (v: number): string => String(+v.toFixed(3));
/** Values to try for a number, by the ways one is got wrong: one off, the sign, a factor, forgotten. */
const values = (v: number): string[] => [...new Set((v === 0 ? [1, -1, 0.5, 2, 4, 8] : [v + 1, v - 1, -v, 2 * v, v / 2, 0, 1.5 * v, 4 * v, v + 2, v - 2, v + 5, v - 5]).map(fmt))].filter((x) => x !== fmt(v) && x !== '-0');
const WORD = /[A-Za-z_][\w-]*/g;
const COMMON = new Set(['expect', 'entity', 'prefab', 'at', 'by', 'count', 'event', 'reach', 'gone', 'never', 'pos', 'box', 'x', 'y', 'z', 'n', 'down', 'up', 'tap', 'mouse', 'touch', 'emit', 'tag', 'self', 'other', 'despawn', 'despawn-self', 'despawn-other', 'key', 'color', 'text', 'const', 'let', 'if', 'for', 'return', 'w', 'k', 'g', 'id', 'get']);
const wordsOf = (s: string): string[] => (s.match(WORD) ?? []).filter((w) => !COMMON.has(w) && w.length > 1);

interface Line { file: string; line: number; text: string; block: string; words: string[]; near: number }

/** `said`: the promise that does not hold (its text, and its play's keys). `ran`: the script lines of its play. */
export function mends(files: Map<string, string>, scene: string, said: string[], input: string, ran?: Record<string, Set<number>>): Mend[] {
  const text = files.get(scene)!, own = [scene, ...[...text.matchAll(/^use \.?\/?(\S+\.ts)/gm)].map((m) => m[1]).filter((f) => files.has(f))], all: Line[] = [];
  for (const f of own) {
    let block = '';
    files.get(f)!.split('\n').forEach((l, i) => {
      const h = /^(?:entity|prefab) (\S+)/.exec(l);
      if (h) block = h[1];
      if (/^\s*(#|expect\b|\/\/|\*)/.test(l) || !l.trim() || /^ {4}/.test(l) && f.endsWith('.kiln')) return;
      if (f.endsWith('.ts') && /^\s*import\b/.test(l)) return;
      all.push({ file: f, line: i + 1, text: l, block: f.endsWith('.kiln') ? (/^(world|use)\b/.test(l) ? '' : block) : '', words: wordsOf(l.replace(/#[0-9a-f]{3,8}\b/gi, '')), near: 9 });
    });
  }
  // How near: a line of what the promise names is 0, a line that shares a name with one of those 1, and so on.
  let front = new Set(said.flatMap(wordsOf));
  for (const m of input.matchAll(/^\s*\d+\s+(\S+)/gm)) front.add(m[1]);
  const known = new Set(front);
  for (let d = 0; d < 5; d++) {
    const next = new Set<string>();
    for (const l of all) if (l.near === 9 && (front.has(l.block) || l.words.some((w) => front.has(w)))) { l.near = d; for (const w of [l.block, ...l.words]) if (w && !known.has(w)) next.add(w); }
    for (const w of next) known.add(w);
    front = next;
  }
  const out: Mend[] = [];
  let id = 0;
  const add = (l: Line, now: string, what: string, more = 0): void => { if (now !== l.text) out.push({ id: id++, file: l.file, line: l.line, was: l.text, now, what, near: l.near + more }); };
  const at = (s: string, i: number, n: number, by: string): string => s.slice(0, i) + by + s.slice(i + n);

  // Names that somebody waits for and nobody gives, and the other way round.
  const kiln = all.filter((l) => l.file === scene), blocks = [...new Set(kiln.map((l) => l.block).filter(Boolean))], whole = own.map((f) => files.get(f)!).join('\n');
  const keys = [...new Set([...input.matchAll(/^\s*\d+\s+(\S+)\s+(?:down|up|tap)/gm)].map((m) => m[1]))].filter((k) => !new RegExp(`\\bkey=${k.replace(/[^\w]/g, '\\$&')}(?!\\w)|['"]${k.replace(/[^\w]/g, '\\$&')}['"]`).test(whole));
  const asked = new Set([...said.join('\n').matchAll(/^expect (?:event|never|count) ([\w-]+)/gm)].map((m) => m[1]));
  for (const l of kiln) { const e = /^ {2}(?:tally|when) ([A-Za-z][\w-]*)/.exec(l.text)?.[1]; if (e) asked.add(e); }
  const heard = [...asked].filter((e) => !new RegExp(`^ {2}(?:trigger \\S+ ${e}\\b|button ${e}\\b)|emit:${e}\\b|then=${e}\\b|['"\`]${e}['"\`]`, 'm').test(files.get(scene)! + own.slice(1).map((f) => files.get(f)).join('\n')));
  const scenes = [...files.keys()].filter((f) => f.endsWith('.kiln')), tags = [...new Set([...text.matchAll(/^ {2}tag (\S+)/gm)].map((m) => `#${m[1]}`))];

  for (const l of all) {
    if (l.file.endsWith('.ts')) {
      if (ran?.[l.file] && !ran[l.file].has(l.line)) continue;
      const code = l.text.replace(/\/\/.*$/, (c) => ' '.repeat(c.length)).replace(/'[^']*'|"[^"]*"|`[^`]*`/g, (c) => c[0] + '\u0001'.repeat(c.length - 2) + c[0]);
      const ops: [RegExp, string[]][] = [[/ < /g, [' <= ', ' > ', ' >= ']], [/ > /g, [' >= ', ' < ', ' <= ']], [/ <= /g, [' < ', ' >= ', ' > ']], [/ >= /g, [' > ', ' <= ', ' < ']], [/ === /g, [' !== ']], [/ !== /g, [' === ']], [/ && /g, [' || ']], [/ \|\| /g, [' && ']], [/ \+ /g, [' - ']], [/ - /g, [' + ']], [/ \+= /g, [' -= ']], [/ -= /g, [' += ']], [/ \* /g, [' / ']], [/ \/ /g, [' * ']], [/Math\.min/g, ['Math.max']], [/Math\.max/g, ['Math.min']]];
      for (const [re, to] of ops) for (const m of code.matchAll(re)) for (const t of to) add(l, at(l.text, m.index, m[0].length, t), `'${m[0].trim()}' -> '${t.trim()}'`);
      for (const m of code.matchAll(/(?<=[ (,[=-])\d+(?:\.\d+)?(?=[ );,\]]|$)/g)) values(+m[0]).slice(0, 5).forEach((v, i) => add(l, at(l.text, m.index, m[0].length, +v < 0 ? `(${v})` : v), `'${m[0]}' -> '${v}'`, i > 1 ? 1 : 0));
      continue;
    }
    const comp = /^ {2}([a-z]\w*)/.exec(l.text)?.[1];
    if (comp && !['pos', 'box', 'label', 'sprite', 'tag'].includes(comp)) add(l, '', `'${l.text.trim()}' taken out`);
    if ((comp && !['label', 'sprite', 'sound'].includes(comp)) || /^world\b/.test(l.text)) for (const m of l.text.matchAll(NUM)) values(+m[0]).forEach((v, i) => add(l, at(l.text, m.index, m[0].length, v), `'${m[0]}' -> '${v}'`, i > 2 ? 1 : 0));
    // A key pressed that nothing takes; an event waited for that nothing gives; another scene; the other of the two that meet.
    if (comp === 'button' || comp === 'ctrl') for (const k of keys) add(l, / key=\S+/.test(l.text) ? l.text.replace(/ key=\S+/, ` key=${k}`) : `${l.text} key=${k}`, `key=${k}`);
    if (comp === 'trigger') {
      const [, , who, ev] = l.text.split(/ +/);
      for (const e of heard) if (ev && ev !== e) add(l, l.text.replace(/^( {2}trigger \S+ )\S+/, `$1${e}`), `'${ev}' -> '${e}'`);
      for (const b of [...blocks, ...tags]) if (b !== who && b !== l.block) add(l, l.text.replace(/^( {2}trigger )\S+/, `$1${b}`), `'${who}' -> '${b}'`, 1);
      if (l.text.includes('despawn-self')) add(l, l.text.replace('despawn-self', 'despawn-other'), 'despawn-self -> despawn-other');
      if (l.text.includes('despawn-other')) add(l, l.text.replace('despawn-other', 'despawn-self'), 'despawn-other -> despawn-self');
    }
    if (comp === 'button' || comp === 'tally' || comp === 'when') { const w = l.text.trim().split(/ +/)[1]; if (w && /^[a-z]/i.test(w)) for (const e of comp === 'button' ? heard : []) add(l, l.text.replace(/^( {2}\w+ )\S+/, `$1${e}`), `'${w}' -> '${e}'`); }
    for (const m of l.text.matchAll(/load:([^+ ]+)/g)) for (const s of scenes) if (s !== m[1]) add(l, at(l.text, m.index, m[0].length, `load:${s}`), `load:${m[1]} -> load:${s}`);
  }
  // What the others like it have: a thing that has a place and a size and does not stop anything, where others do.
  const lines = text.split('\n');
  if (/^ {2}solid\b/m.test(text)) for (const b of blocks) {
    const mine = kiln.filter((l) => l.block === b);
    if (!mine.length || !mine.some((l) => /^ {2}box\b/.test(l.text)) || mine.some((l) => /^ {2}(solid|label|button|trigger)\b/.test(l.text))) continue;
    let e = mine.at(-1)!.line;
    while (/^\s+\S/.test(lines[e] ?? '')) e++;
    // Only into the empty line after it, so that no other line moves.
    if (lines[e] === '' ) out.push({ id: id++, file: scene, line: e + 1, was: '', now: '  solid', what: `'solid' added to ${b}`, near: Math.min(...mine.map((l) => l.near)) + 1 });
  }
  return out.sort((a, b) => a.near - b.near || a.id - b.id);
}

/**
 * What is waited for and never given, for a rule or a thing that is not there: there is no line of it to point at.
 *   an event that an expect of the promise, a tally or a when waits for, and no line of the scene or a script gives
 *   a key that the play presses, and nothing takes
 *   a name that an expect asks of, and no entity has
 */
export function absent(files: Map<string, string>, scene: string, said: string[], input: string): { name: string; text: string }[] {
  const text = files.get(scene)!, scripts = [...text.matchAll(/^use \.?\/?(\S+\.ts)/gm)].map((m) => files.get(m[1]) ?? '').join('\n'), out: { name: string; text: string }[] = [];
  const add = (name: string, t: string): void => { if (!out.some((o) => o.name === name)) out.push({ name, text: t }); };
  const quoted = (e: string): RegExp => new RegExp(`['"\`]${e}['"\`]`), lines = text.split('\n');
  // Events the engine's own parts give (a scene's load, a race's go, lap and finish) are not written in the game.
  const OWN = new Set(['load', 'go', 'lap', 'finish']), gives = (e: string): boolean => OWN.has(e) || new RegExp(`^ {2}(?:trigger \\S+ ${e}\\b|button ${e}\\b|timer \\S+ ${e}\\b|(?:slider|field|list|tabs|tween|menu)\\b.*\\b${e}\\b)|(?:emit:|then=|event=)${e}\\b`, 'm').test(text) || quoted(e).test(scripts) || /emit\(\s*[^'"`\s]/.test(scripts);
  for (const l of said) { const e = /^expect (?:event|count) ([\w-]+)/.exec(l)?.[1]; if (e && !gives(e)) add(e, `nothing in ${scene} gives the event '${e}': the trigger, button, timer or script line that would is not there`); }
  // A tally kept from the scene before shows what was counted there.
  const kept = /^ {2}keep tally\b/m.test(text);
  lines.forEach((l, i) => { if (kept && /^ {2}tally/.test(l)) return; const e = /^ {2}(?:tally|when) ([A-Za-z][\w-]*)/.exec(l)?.[1]; if (e && e !== 'none' && !gives(e)) add(e, `${scene}:${i + 1} waits for the event '${e}', and nothing gives it`); });
  const moves = /^ {2}(ctrl|drive|car|push|nav|focus|tabs|list|field)\b/m.test(text), ARROWS = new Set(['left', 'right', 'up', 'down', 'a', 'b']);
  // A field is typed in, with any key; what has the focus is pressed with enter, and tab goes on to the next (src/ui.ts).
  const typed = /^ {2}field\b/m.test(text), chosen = /^ {2}(focus|tabs|list)\b/m.test(text);
  for (const k of new Set([...input.matchAll(/^\s*\d+\s+(\S+)\s+(?:down|up)\b/gm)].map((m) => m[1]))) {
    if (typed || (chosen && /^(enter|tab|shift)$/.test(k)) || new RegExp(`\\bkey=${k.replace(/\W/g, '\\$&')}(?!\\w)`).test(text) || quoted(k).test(scripts) || /\bpressed\b/.test(scripts) || (moves && ARROWS.has(k)) || new RegExp(`^entity ${k.replace(/\W/g, '\\$&')}\\b`, 'm').test(text)) continue;
    add(k, `the play presses '${k}', and nothing in ${scene} takes it${ARROWS.has(k) ? ' (a ctrl, drive or car line moves a thing by the arrows)' : ` (a button line with key=${k} would)`}`);
  }
  for (const l of said) { const n = /^expect at \d+ ([\w-]+)\./.exec(l)?.[1] ?? /^expect (?:gone|never|reach) (#?[\w-]+)/.exec(l)?.[1]; if (n && !new RegExp(n[0] === '#' ? `^ {2}tag ${n.slice(1)}\\b` : `^(?:entity|prefab) ${n}\\b`, 'm').test(text) && !scripts && !/spawn/.test(text)) add(n, `no entity of ${scene} is called '${n}': it is not there`); }
  return out;
}
/** A text with one line of it changed; a line that is taken out leaves an empty one, so that no other moves. */
export const apply = (text: string, c: Change): string => { const l = text.split('\n'); l[c.line - 1] = c.now; return l.join('\n'); };
