// How good the layer is, for no money: right games must hold, games with one line spoilt must not.
//   node bench/godotcheck/measure.ts right GAMES                     each game as it is, every check twice, and once more with its own clock and chance
//   node bench/godotcheck/measure.ts spoilt GAMES DEFECTS.json       each defect alone: caught?, and is its line among those named?
//   node bench/godotcheck/measure.ts spoilt GAMES broken             the same with the race's hand-made list (broken.ts), GAMES being its right games
//   node bench/godotcheck/measure.ts plant GAMES OUT.json SEED [N]   new defects by the race's own lot and judge (bench/versus3/plant.ts; slow)
// CHECKS: how many checks the judge has for the game (8). MINUTES: begin no more after so many (12).
// GAMES has a folder for each game: GAMES/snake/project.godot. DEFECTS: [{game, file, line, from, to, breaks, caught?}]. GODOT names the engine.
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BROKEN } from '../versus3/broken.ts';
import { plant, type Planted } from '../versus3/plant.ts';
import { changed, run } from './check.ts';

export interface Defect extends Planted { game: string; breaks: number; /** By the game's own `verify`. */ caught?: boolean }
const [what, dir, file, seed, n] = process.argv.slice(2), only = process.env.ONLY?.split(','), games = readdirSync(dir).filter((g) => existsSync(join(dir, g, 'project.godot')) && (!only || only.includes(g))).sort();
const checks = (g: string): string => join(import.meta.dirname, 'checks', `${g}.mjs`), request = (g: string): string => join(import.meta.dirname, '..', 'versus3', 'requests', `${g}.md`);

if (what === 'right') {
  console.log('| game | checks | hold | seconds | the same twice | the same twice with its own clock and chance |\n|---|---|---|---|---|---|');
  for (const g of games) {
    const o = { checks: checks(g), request: request(g) }, once = await run(join(dir, g), o), two = await run(join(dir, g), { ...o, twice: true }), raw = await run(join(dir, g), { ...o, twice: true, raw: true });
    console.log(`| ${g} | ${once.results.length} | ${once.results.filter((r) => r.ok).length} | ${(once.ms / 1000).toFixed(1)} | ${two.same.runs - two.same.differ}/${two.same.runs} | ${raw.same.runs - raw.same.differ}/${raw.same.runs} |`);
    if (once.bad) console.log(once.text);
  }
} else if (what === 'spoilt') {
  const all = (file === 'broken' ? BROKEN.filter((b) => b.way === 'godot').map((b) => ({ ...b, line: 0 })) : JSON.parse(readFileSync(file, 'utf8')) as Defect[]).filter((d) => games.includes(d.game)), sum = { caught: 0, named: 0, diff: 0, ms: 0, own: 0 };
  // A check that says "wrong" of the right game finds nothing: it is left out, and said.
  const alarm = new Map<string, string[]>();
  for (const g of new Set(all.map((d) => d.game))) { const r = await run(join(dir, g), { checks: checks(g), request: request(g) }); alarm.set(g, r.results.filter((x) => !x.ok).map((x) => x.name)); if (r.bad) console.log(`FALSE ALARM ${g}: ${alarm.get(g)!.join(' ')}`); }
  for (const d of all) {
    const t = mkdtempSync(join(tmpdir(), 'godotcheck-spoilt-')), copy = join(t, d.game);
    try {
      cpSync(join(dir, d.game), copy, { recursive: true });
      const src = readFileSync(join(copy, d.file), 'utf8'), at = d.line ? src.split('\n').slice(0, d.line - 1).join('\n').length + (d.line > 1 ? 1 : 0) : src.indexOf(d.from);
      if (!src.startsWith(d.from, at) || at < 0) throw new Error(`${d.game} ${d.file}:${d.line} is not what it was`);
      const now = src.slice(0, at) + d.to + src.slice(at + d.from.length);
      // The first line that is another: a defect of the hand-made list may span several.
      d.line ||= 1 + src.split('\n').findIndex((x, i) => x !== now.split('\n')[i]);
      writeFileSync(join(copy, d.file), now);
      const r = await run(copy, { checks: checks(d.game), request: request(d.game) }), bad = r.results.filter((x) => !x.ok && !alarm.get(d.game)!.includes(x.name)), named = r.text.includes(`${d.file}:${d.line} `), diff = changed({ [d.file]: src }, { [d.file]: now }).some((x) => new RegExp(`^${d.file.replace('.', '\\.')}:${d.line}[ -]`).test(x));
      sum.ms = Math.max(sum.ms, r.ms); if (bad.length) { sum.caught++; if (named) sum.named++; if (diff) sum.diff++; } if (d.caught) sum.own++;
      console.log(`${bad.length ? 'caught' : 'MISSED'} ${d.game} ${d.file}:${d.line} (judge's check ${d.breaks}${d.caught === undefined ? '' : `, its own verify ${d.caught ? 'caught' : 'missed'} it`}) ${(r.ms / 1000).toFixed(1)} s${named ? ', line named' : ''}  ${d.from.trim()} -> ${d.to.trim()}${bad.length ? `\n         line ${bad[0].lines}: ${bad[0].errors[0] ?? bad[0].why}` : ''}`);
    } finally { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); }
  }
  console.log(`caught ${sum.caught} of ${all.length}; its own verify ${sum.own}; line named without a past ${sum.named}/${sum.caught}, with one ${sum.diff}/${sum.caught}; slowest ${(sum.ms / 1000).toFixed(1)} s`);
} else if (what === 'plant') {
  const out: Defect[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as Defect[] : [];
  for (const g of games) {
    const c = await plant(g, 'godot', join(dir, g), Array.from({ length: Number(process.env.CHECKS ?? 8) }, (_, i) => i + 1), () => false, { seed: `${seed} ${g}`, want: Number(n ?? 5), minutes: Number(process.env.MINUTES ?? 12), tools: { godot: process.env.GODOT } });
    out.push(...c.all.map((p) => ({ game: g, file: p.file, line: p.line, from: p.from, to: p.to, breaks: p.breaks }))); writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
    console.log(`${g}: ${c.planted} of ${c.tried} tried`);
  }
}
