// What is wrong with a game whatever it promises: what `kiln check` and the mesh checker call an
// error, and what a person would trip over (a thing never seen, a text covered, a key that the
// screen names and that does nothing). Lines of the game where they are known.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { command } from '../../../src/commands.ts';
import { startScene } from '../../../src/gamemap.ts';
import { checkMesh } from '../../../src/meshcheck.ts';
import { folder } from '../../sentence-proof/folder.ts';

/** `errors`: the engine's own; the game is wrong. `unseen`: it cannot be right by what it shows. `notes`: may be so on purpose. */
export interface Looked { errors: string[]; unseen: string[]; notes: string[] }
/** `kiln check` warns of these: a file that is not next to the scene, one that cannot be read. */
const GONE = new Set(['K312', 'K382']);
/** What to do about it, where the engine has a rule that is easily missed. */
const how = (x: string): string => {
  const key = /^the screen names ([wasdzx]), and it does nothing$/.exec(x)?.[1];
  if (key) return `${x}: on the page ${key.toUpperCase()} is ${{ w: 'up', a: 'left', s: 'down', d: 'right', z: 'the action a', x: 'the action b' }[key]}; name another key (1 to 9, or a letter other than W A S D Z X) on the button and in the text`;
  return /is always covered$/.test(x) ? `${x}: of things that stand still the later in the file is drawn over the earlier, so the ground comes first` : x;
};
/** Said of a picture that is a matter of taste or of measure, not of being there: a note. */
const TASTE = /colour of what is around|too small|stands far|left the level|one text over/;

export async function look(dir: string): Promise<Looked> {
  const errors: string[] = [], notes: string[] = [];
  const r = await command('check', { file: dir });
  for (const l of r.text.split('\n')) {
    // `SCENE W K312 PATH/SCENE words (hint: ...)`: a file that is named and is not there, or is broken, is a fault of the game.
    const m = /(?:^|\s)([EW]) (K\d+) (.*)$/.exec(l), said = m && `${m[1]} ${m[2]} ${m[3].replaceAll(`${dir}/`, '')}`;
    if (said) (m[1] === 'E' || GONE.has(m[2]) ? errors : notes).push(said);
  }
  const start = startScene(dir), scenes = readdirSync(dir).filter((f) => f.endsWith('.kiln')).sort(), first = start.scene ?? scenes[0];
  if (start.error) errors.push(start.error);
  // From the first scene on through the scenes it opens, as a person plays: no expect can say which scene a `load` opens.
  if (!errors.length && scenes.length > 1) {
    const input = join(dir, first.replace(/\.kiln$/, '.input')), p = await command('test', { file: join(dir, first), inputFile: existsSync(input) ? input : undefined, follow: true });
    if (p.code) errors.push(`played from ${first} through the scenes it opens: ${p.text.trim().split('\n').filter((l) => /FAIL|E K|^fail/.test(l)).slice(0, 2).join('; ').replaceAll(`${dir}/`, '')}`);
  }
  for (const f of readdirSync(dir).filter((x) => /\.(glb|gltf|obj)$/.test(x))) try {
    const m = await checkMesh(new Uint8Array(readFileSync(join(dir, f))), f, async (uri) => new Uint8Array(readFileSync(join(dir, uri))));
    errors.push(...m.errors.map((d) => `E ${d.code} ${f} ${d.msg}`)); notes.push(...m.warnings.map((d) => `W ${d.code} ${f} ${d.msg}`));
  } catch (e) { errors.push(`${f}: ${(e as Error).message.split('\n')[0]}`); }
  const s = errors.length ? [] : (await folder(dir, undefined, true)).signals.map((x) => how(x.replace(/^\w+ /, '')));
  // A scene that is there and that nothing opens: an end that was made and forgotten, or a load that opens another.
  const text = (f: string): string => readFileSync(join(dir, f), 'utf8'), scripts = readdirSync(dir).filter((f) => f.endsWith('.ts')).map(text).join('\n'), met = new Set([first]);
  for (const f of met) for (const x of scenes) if (!met.has(x) && (text(f).includes(`load:${x}`) || scripts.includes(x))) met.add(x);
  const lost = scenes.filter((f) => !met.has(f)).map((f) => `${f} is opened by no line of the game (from ${first} on)`);
  const opens = (f: string): string[] => scenes.filter((x) => text(f).includes(`load:${x}`));
  for (const f of scenes) if (f !== first && scenes.length > 1 && opens(f).length === 1 && opens(f)[0] === f) lost.push(`${f} opens only itself: there is no way on from it`);
  // A thing that counts and has a text of its own that does not say the number (`%` stands for it).
  for (const f of scenes) for (const m of text(f).matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)) if (/^ {2}(tally (?!none\b)|timer )/m.test(m[2]) && /^ {2}label /m.test(m[2]) && !/^ {2}label .*[%{]/m.test(m[2]) && !/^ {2}button /m.test(m[2]) && !scripts.includes(`'${m[1]}'`)) notes.push(`${m[1]} (${f}) counts, and its own text does not say the number (% stands for it)`);
  // `%/4` beside a count that is full at three.
  for (const f of scenes) for (const m of text(f).matchAll(/^entity (\S+)\n((?: {2}.*\n?)*)/gm)) { const full = /^ {2}tally .*\bhit=(\d+)/m.exec(m[2])?.[1], says = /^ {2}label \S*%_*(?:\/|of)_*(\d+)/m.exec(m[2])?.[1]; if (full && says && full !== says) lost.push(`${m[1]} (${f}) says it is full at ${says}, and it is at ${full}`); }
  // A script brings on what waits outside of the screen; whether these plays came to that says nothing of the game.
  const waits = (x: string): boolean => scripts !== '' && /is never on the screen$/.test(x), told = (x: string): boolean => TASTE.test(x) || waits(x);
  return { errors, unseen: [...lost, ...s.filter((x) => !told(x))], notes: [...notes, ...s.filter(told)] };
}
