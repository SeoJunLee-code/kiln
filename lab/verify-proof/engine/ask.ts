// A line the promise lacks, asked for and not given. What the game does now is no evidence of what was asked for: a
// value told here would be pasted, and a wrong game would be made right by its own word. So the value is a `?`, and
// the question beside it is to be answered from the request. A number that the row itself says is filled in, with the
// word it was taken from.
import { wordOf } from './about.ts';

/** `expect`: with `?` where a value belongs, which no engine reads. `ask`: the question. `from`: the row's own word a value was taken from. */
export interface Ask { expect: string; ask: string; from?: string }

/** `line`: the expect that is true of the game now. `row`: the cells of the check. `idle`: the same value when nothing is pressed, where that is known. `said`: all that the promise says, the request with it. */
export function asked(line: string, row: string, idle?: string, said = row): Ask {
  const own = (v: string): string | undefined => (/^\d+$/.test(v) ? wordOf(row, +v) : undefined), when = (t: string): string => `at tick ${t} of this play (${(+t / 60).toFixed(1)} s)`;
  let m = /^expect count (\S+) == (\d+) at (\d+)$/.exec(line);
  if (m) { const from = own(m[2]); return from ? { expect: line, ask: `'${from}' in the row: is that how often '${m[1]}' is to have come ${when(m[3])}?`, from } : { expect: `expect count ${m[1]} == ? at ${m[3]}`, ask: `how many times is '${m[1]}' to have come ${when(m[3])}?` }; }
  m = /^expect event (\S+) by (\d+)$/.exec(line);
  if (m) return { expect: `expect event ? by ${m[2]}`, ask: `what is to have happened ${when(m[2])}: which event (load: another scene opens)?` };
  m = /^expect gone (\S+) by (\d+)$/.exec(line);
  if (m) return { expect: `expect gone ? by ${m[2]}`, ask: `what is no longer to be there ${when(m[2])}?` };
  m = /^expect at (\d+) (\S+) == (\S+)$/.exec(line);
  if (!m) return { expect: line.replace(/\S+$/, '?'), ask: 'what is it to be?' };
  const [, t, key, v] = m, from = own(v);
  if (from) return { expect: line, ask: `'${from}' in the row: is that what ${key} is to be ${when(t)}?`, from };
  // The words around a number are shown when the promise says them; words it does not say are the game's own.
  if (/\.label\.text$/.test(key)) { const known = /\d/.test(v) && (v.match(/\p{L}+/gu) ?? []).every((w) => said.toLowerCase().includes(w.toLowerCase())); return { expect: `expect at ${t} ${key} == ${known ? v.replace(/\d+/g, '?') : '?'}`, ask: `what is ${key.split('.')[0]} to read ${when(t)} (a space is written _)?` }; }
  // A place or a speed is nothing a request says to the last digit: more or less than when nothing is done, it does.
  if (/\.\d/.test(v) || /\.pos\.|speed|vel/.test(key)) return idle !== undefined && idle !== v ? { expect: `expect at ${t} ${key} ? ${idle}`, ask: `with nothing pressed ${key} is ${idle} ${when(t)}; is it to be more (>) or less (<) in this play?` } : { expect: `expect at ${t} ${key} ? ?`, ask: `what is ${key} to be ${when(t)}, by a bound (> or <)?` };
  return { expect: `expect at ${t} ${key} == ?`, ask: `what is ${key} to be ${when(t)}?` };
}
