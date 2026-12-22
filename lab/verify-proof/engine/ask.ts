// A line the promise lacks, asked for and not given. What the game does now is no evidence of what was asked for: a
// value told here would be pasted, and a wrong game would be made right by its own word. So the value is a `?`, and
// the question beside it is to be answered from the request. A number that the row itself says is filled in, with the
// word it was taken from.
import { wordOf } from './about.ts';

/** `expect`: with `?` where a value belongs, which no engine reads. `ask`: the question. `from`: the row's own word a value was taken from. */
export interface Ask { expect: string; ask: string; from?: string }

/** What a value may be held against: the same one at the start of the play, and at that tick when nothing is pressed. */
export interface Bases { idle?: Record<number, Record<string, string>>; start?: Record<string, string> }

/** `line`: an expect that is true of the game now. `row`: the cells of the check, of which a number may be taken. `said`: all that the promise says, the request with it. */
export function asked(line: string, row: string, bases: Bases = {}, said = row): Ask {
  const own = (v: string): string | undefined => (/^\d+$/.test(v) ? wordOf(row, +v) : undefined), when = (t: string): string => `at tick ${t} of this play (${(+t / 60).toFixed(1)} s)`;
  let m = /^expect count (\S+) (==|>|<) (\d+) at (\d+)$/.exec(line);
  if (m) {
    const from = m[2] === '==' ? own(m[3]) : undefined;
    if (from) return { expect: line, ask: `'${from}' in the row: is that how often '${m[1]}' is to have come ${when(m[4])}?`, from };
    if (m[3] === '0') return { expect: `expect count ${m[1]} ? 0 at ${m[4]}`, ask: `is '${m[1]}' to have come ${when(m[4])}: yes (>) or not yet (==)?` };
    if (m[2] !== '==') return { expect: `expect count ${m[1]} ? ${m[3]} at ${m[4]}`, ask: `is '${m[1]}' to have come more often (>) than ${m[3]}, less often (<) or just as often (==) ${when(m[4])}?` };
    return { expect: `expect count ${m[1]} == ? at ${m[4]}`, ask: `how many times is '${m[1]}' to have come ${when(m[4])}?` };
  }
  m = /^expect event (\S+) by (\d+)$/.exec(line);
  if (m) return { expect: `expect event ? by ${m[2]}`, ask: `what is to have happened ${when(m[2])}: which event (load: another scene opens)?` };
  m = /^expect gone (\S+) by (\d+)$/.exec(line);
  if (m) { const there = [...new Set(Object.keys(bases.start ?? {}).map((k) => k.split('.')[0]))]; return { expect: `expect gone ? by ${m[2]}`, ask: `what is no longer to be there ${when(m[2])}${there.length ? ` (there at the start: ${there.slice(0, 20).join(', ')}${there.length > 20 ? ', ...' : ''})` : ''}?` }; }
  m = /^expect at (\d+) (\S+) (==|!=|<|>) (\S+)$/.exec(line);
  if (!m) return { expect: line.replace(/\S+$/, '?'), ask: 'what is it to be?' };
  const [, t, key, op, v] = m, from = op === '==' ? own(v) : undefined;
  if (from) return { expect: line, ask: `'${from}' in the row: is that what ${key} is to be ${when(t)}?`, from };
  // Held against what it is anyway: told is that, and not what it is now.
  const base = bases.idle?.[+t]?.[key] === v ? `with nothing pressed ${key} is ${v} ${when(t)}` : bases.start?.[key] === v ? `at the start of this play ${key} is ${v}` : undefined;
  if (base) return { expect: `expect at ${t} ${key} ? ${v}`, ask: `${base}; is it to be the same (==)${/^-?\d+(\.\d+)?$/.test(v) ? ', more (>) or less (<)' : ' or another (!=)'} ${bases.idle?.[+t]?.[key] === v ? 'in this play' : when(t)}?` };
  if (op !== '==') return { expect: `expect at ${t} ${key} ? ${v}`, ask: `is ${key} to be more (>) or less (<) than ${v} ${when(t)}?` };
  // The words around a number are shown when the promise says them; words it does not say are the game's own.
  if (/\.label\.text$/.test(key)) { const known = /\d/.test(v) && (v.match(/\p{L}+/gu) ?? []).every((w) => said.toLowerCase().includes(w.toLowerCase())); return { expect: `expect at ${t} ${key} == ${known ? v.replace(/\d+/g, '?') : '?'}`, ask: `what is ${key.split('.')[0]} to read ${when(t)} (a space is written _)?` }; }
  return { expect: `expect at ${t} ${key} == ?`, ask: `what is ${key} to be ${when(t)}?` };
}
