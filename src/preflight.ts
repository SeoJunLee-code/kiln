// Reading a game's scripts before they run. `check` also runs them for a second of game time
// (K124), but code that waits for a win, a timer or a key is not reached in that second, and its
// mistakes would show only in the middle of a test, one at a time. These are found from the text:
//   K121  (a warning) a Math function whose last digits differ from one JavaScript engine to the next: Math.sin
//   K126  a method or field the world (or k) does not have: w.getComponent, w.entities, k.spawn
//   K127  a component name nothing defines: w.get(id, 'postion')
//   K128  a field the component does not have: w.get(id, 'pos').xx
//   K129  w.add with a field left out: w.add(id, 'pos', { x: 1 }) (add needs every field)
//   K136  a component spread or listed as if it were a plain object: { ...w.get(id, 'pos') }, Object.keys(p)
//         (a component is a view of the world's columns, src/store.ts: a copy is w.read(id, comp))
// It reads text, not a syntax tree: a world passed on under another name, or a name built at run
// time, is not followed. A finding it is unsure of is a warning; one it is sure of is an error.
import { makeApi } from './api.ts';
import { World, registry } from './world.ts';
import type { Field } from './world.ts';

/** Fields a component has that the scene writes in its own way, not as name=value: the rows of tiles. */
const hidden = (comp: string, field: string): boolean => comp === 'tiles' && field === 'rows';
/** Fields added to a component after scripts had been written that add it whole, read where they are drawn with their
 *  default when left out (sprite alpha, parallax and layer, camera limit, flat: the parts `alpha`, `parallax`, `layer`, `limit`, `sign`). */
const later = (comp: string, field: string): boolean => (comp === 'sprite' && (field === 'alpha' || field === 'parallax' || field === 'flat' || field === 'layer')) || (comp === 'label' && field === 'flat') || (comp === 'camera' && field === 'limit');

export interface Finding { code: string; file: string; line: number; msg: string; hint?: string; error: boolean }

const WORLD = new Set<string>();
{
  const w = new World();
  for (const k of Object.keys(w)) WORLD.add(k);
  for (const k of Object.getOwnPropertyNames(World.prototype)) if (k !== 'constructor') WORLD.add(k);
}
/** What the language leaves to each engine's own rounding (ECMA-262, Math). */
const INEXACT = /\bMath\.(?:a?(?:sin|cos|tan)h?|atan2|exp|expm1|log|log1p|log2|log10|pow|cbrt|hypot)\b/g;
const KILN = new Set(Object.keys(makeApi({ pre: [], post: [] } as never)));

/** The nearest of some names by edit distance, if it is near enough to be a typo. */
function near(word: string, names: Iterable<string>): string | undefined {
  let best: string | undefined, dist = Infinity;
  for (const n of names) {
    const d = edit(word.toLowerCase(), n.toLowerCase());
    if (d < dist) { dist = d; best = n; }
  }
  return dist <= Math.max(2, Math.floor(word.length / 3)) ? best : undefined;
}

function edit(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** Each line with its comments and the insides of its strings blanked, so names in them are not read. */
function code(text: string): string[] {
  let block = false;
  return text.split('\n').map((raw) => {
    let out = '', quote = '';
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i], two = raw.slice(i, i + 2);
      if (block) { if (two === '*/') { block = false; i++; } continue; }
      if (quote) { out += c === quote || c === '\\' ? c : ' '; if (c === '\\') { out += ' '; i++; } else if (c === quote) quote = ''; continue; }
      if (two === '//') break;
      if (two === '/*') { block = true; i++; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      out += c;
    }
    return out;
  });
}

/**
 * Find the mistakes above in a game's scripts. `scripts` are all the game's script files, so a
 * component one of them defines is known to the others.
 */
export function preflight(scripts: { file: string; text: string }[]): Finding[] {
  const out: Finding[] = [];
  const defined = new Map<string, Field[]>();
  for (const [name, def] of registry) defined.set(name, def.fields);
  let dynamic = false;
  for (const s of scripts) {
    for (const m of s.text.matchAll(/\.component\(\s*(['"])([\w-]+)\1\s*,\s*(['"`])(?:(?!\3)[^\\]|\\.)*\3\s*(?:,\s*(\[[^\]]*\])(\s*\.\s*map\b)?)?/g)) {
      // Fields as objects ({ name: 'lit', ... }), or names mapped to them (['lit', 'idx'].map(...), the guide's idiom).
      const names = m[5] ? [...(m[4] ?? '').matchAll(/['"](\w+)['"]/g)] : [...(m[4] ?? '').matchAll(/name:\s*['"](\w+)['"]/g)];
      const fields = names.map((f) => ({ name: f[1], type: 'int' as const }));
      // A field list written some other way (a variable, a spread) is not read: its fields are not checked.
      if (m[4] !== undefined && !fields.length && /\w/.test(m[4].slice(1, -1))) { dynamic = true; continue; }
      defined.set(m[2], fields);
    }
    if (/\.component\(\s*[^'"\s]/.test(s.text)) dynamic = true;
  }
  for (const s of scripts) {
    const lines = code(s.text), raw = s.text.split('\n');
    const kNames = new Set<string>(), wNames = new Set<string>();
    for (const m of s.text.matchAll(/export\s+default\s+(?:async\s+)?(?:function\s*\w*\s*)?\(\s*(\w+)/g)) kNames.add(m[1]);
    for (const m of s.text.matchAll(/export\s+default\s+(?:async\s+)?(\w+)\s*=>/g)) kNames.add(m[1]);
    for (const m of s.text.matchAll(/\.system\(\s*(?:async\s+)?(?:function\s*\w*\s*)?\(\s*(\w+)/g)) wNames.add(m[1]);
    for (const m of s.text.matchAll(/\.system\(\s*(?:async\s+)?(\w+)\s*=>/g)) wNames.add(m[1]);
    // A helper that takes the world by the same name: (w: World) or (w) passed from a system.
    for (const m of s.text.matchAll(/\(\s*(\w+)\s*:\s*World\b/g)) wNames.add(m[1]);
    // A name declared again in the file (a loop variable w, another function's k) may not be the
    // world there: what is found on it is a warning, not an error.
    const params = (name: string): number => [...s.text.matchAll(new RegExp(`(?:\\b(?:const|let|var)\\s+${name}\\b|[(,]\\s*${name}\\s*(?::\\s*\\w+\\s*)?[,)]|(?<![\\w.])${name}\\s*=>)`, 'g'))].length;
    const systems = [...s.text.matchAll(/\.system\(/g)].length + [...s.text.matchAll(/:\s*World\b/g)].length;
    const surely = (name: string, own: number): boolean => params(name) <= own;
    const add = (code: string, line: number, msg: string, hint: string | undefined, error: boolean): void => {
      if (!out.some((f) => f.file === s.file && f.line === line && f.msg === msg)) out.push({ code, file: s.file, line, msg, hint, error });
    };
    // Names bound to a component: const p = w.get(id, 'pos')
    const bound = new Map<string, string>();
    lines.forEach((l, i) => {
      const n = i + 1, text = raw[i];
      for (const m of l.matchAll(INEXACT)) add('K121', n, `'${m[0]}' may differ from one machine's browser to another's, and so may the game`, 'k.sinCos(deg) gives [sin, cos] as fx, deg fx too: guide script. Math.sqrt, abs, floor, trunc are exact', false);
      for (const w of wNames) {
        for (const m of l.matchAll(new RegExp(`(?<![\\w.])${w}\\.(\\w+)(\\s*=(?!=))?`, 'g'))) {
          if (m[2] || WORLD.has(m[1])) continue;
          const guess = near(m[1], WORLD);
          add('K126', n, `'${w}.${m[1]}' is not part of the world`, guess ? `did you mean '${w}.${guess}'? guide script lists the world` : 'guide script lists what the world has', surely(w, systems));
        }
      }
      for (const k of kNames) {
        for (const m of l.matchAll(new RegExp(`(?<![\\w.])${k}\\.(\\w+)`, 'g'))) {
          if (KILN.has(m[1])) continue;
          const guess = near(m[1], KILN);
          add('K126', n, `'${k}.${m[1]}' is not part of k`, /^(sin|cos|tan|math)$/i.test(m[1]) ? `const [sin, cos] = ${k}.sinCos(deg), all fx` : guess ? `did you mean '${k}.${guess}'?` : `k has: ${[...KILN].join(' ')}`, surely(k, 1));
        }
      }
      if (dynamic) return;
      // Component names in calls on the world, read from the original line (the names are strings).
      for (const w of wNames) {
        const calls = [...text.matchAll(new RegExp(`(?<![\\w.])${w}\\.(get|has|add|drop)\\(\\s*[^,()]+,\\s*(['"])([\\w-]+)\\2`, 'g'))].map((m) => ({ how: m[1], name: m[3], at: m.index! + m[0].length }));
        for (const q of text.matchAll(new RegExp(`(?<![\\w.])${w}\\.query\\(([^)]*)\\)`, 'g'))) for (const c of q[1].matchAll(/(['"])([\w-]+)\1/g)) calls.push({ how: 'query', name: c[2], at: -1 });
        for (const c of calls) {
          const fields = defined.get(c.name);
          if (!fields) {
            const guess = near(c.name, defined.keys());
            add('K127', n, `'${c.name}' is not a component (in ${w}.${c.how})`, guess ? `did you mean '${guess}'?` : 'define it with k.component, or see guide', surely(w, systems));
            continue;
          }
          const after = c.at >= 0 ? text.slice(c.at) : '';
          if (c.how === 'get') {
            const f = /^\s*\)\s*[!?]?\s*\.(\w+)/.exec(after);
            if (f && !fields.some((x) => x.name === f[1]) && !hidden(c.name, f[1])) add('K128', n, `'${c.name}' has no field '${f[1]}'`, `its fields: ${fields.map((x) => x.name).join(' ') || 'none'}`, surely(w, systems));
            const v = new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*${w}\\.get\\(\\s*[^,()]+,\\s*['"]${c.name}['"]`).exec(text);
            if (v) bound.set(v[1], c.name);
          }
          if (c.how === 'add') {
            const obj = /^\s*,\s*\{([^{}]*)\}/.exec(after);
            if (obj && !/\.\.\./.test(obj[1])) {
              const keys = new Set([...obj[1].matchAll(/(\w+)\s*(?::|,|$)/g)].map((k) => k[1]));
              const missing = fields.filter((x) => !keys.has(x.name) && !later(c.name, x.name)).map((x) => x.name);
              if (missing.length) add('K129', n, `${w}.add of '${c.name}' leaves out ${missing.join(', ')}`, `add needs every field: ${fields.filter((x) => !later(c.name, x.name)).map((x) => x.name).join(' ')}`, surely(w, systems));
            }
          }
        }
      }
      // A component spread, assigned from or listed as an object: its fields are not its own (src/store.ts).
      for (const w of wNames) if (new RegExp(`(?:\\.\\.\\.|Object\\.(?:keys|values|entries)\\(|Object\\.assign\\(\\s*\\{\\s*\\}\\s*,)\\s*${w}\\.get\\(`).test(text)) {
        add('K136', n, `a component is not a plain object: a spread or Object.keys of ${w}.get sees none of its fields`, `copy it with ${w}.read(id, comp)`, true);
      }
      for (const [v] of bound) if (new RegExp(`(?:\\.\\.\\.|Object\\.(?:keys|values|entries)\\(|Object\\.assign\\(\\s*\\{\\s*\\}\\s*,\\s*)${v}\\b`).test(text)) {
        add('K136', n, `'${v}' holds a component: a spread or Object.keys of it sees none of its fields`, `copy it with w.read(id, comp)`, true);
      }
      for (const [v, comp] of bound) {
        const fields = defined.get(comp)!;
        for (const m of l.matchAll(new RegExp(`(?<![\\w.])${v}\\.(\\w+)`, 'g'))) {
          if (fields.some((x) => x.name === m[1]) || hidden(comp, m[1])) continue;
          add('K128', n, `'${v}' holds '${comp}', which has no field '${m[1]}'`, `its fields: ${fields.map((x) => x.name).join(' ') || 'none'}`, false);
        }
      }
    });
  }
  return out;
}

/** A finding as a reply line: `E K126 file:line message (hint: ...)`, W when unsure. */
export const fmtFinding = (f: Finding): string => `${f.error ? 'E' : 'W'} ${f.code} ${f.file}:${f.line} ${f.msg}${f.hint ? ` (hint: ${f.hint})` : ''}`;
