// Defects planted in a finished game, one line each, by lot: a number doubled, a comparison turned round, a line left out. They are made in the
// text alone, by one rule for all three languages, and only those count that a player would meet: a check that the game kept, twice, it now
// breaks, twice (checks.ts). Then the game's own `verify` is asked. No model, no money.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { rng } from '../../scripts/ttvg.ts';
import type { Way } from './player.ts';
import { score } from './score.ts';

export interface Planted { file: string; line: number; from: string; to: string }
const SOURCE: Record<Way, RegExp> = { web: /\.(m?js|html)$/, godot: /\.gd$/, kiln: /\.(kiln|ts)$|(^|[/\\])game\.js$/ };

/** The game's own source: not its tests, not a library (a file of more than 120,000 letters, or with lines of more than 1,000). */
export function sources(dir: string, way: Way): string[] {
  const out: string[] = [], walk = (d: string): void => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (/^(\.|node_modules$|addons$|vendor$|libs?$)/.test(f)) continue; if (statSync(p).isDirectory()) walk(p); else if (SOURCE[way].test(f) && !/(^|[._-])(test|tests|verify|spec|check|checks)([._-]|$)/i.test(f)) out.push(relative(dir, p)); } };
  walk(dir);
  return out.filter((f) => { const t = readFileSync(join(dir, f), 'utf8'); return t.length < 120000 && !t.split('\n').some((l) => l.length > 1000); });
}

/** Every one-line defect the rule knows for a text. Only in Kiln's way is a `check(` at the start of a line a test: in a web game it is a line like any other. */
export function defects(file: string, text: string, way?: Way): Planted[] {
  const out: Planted[] = [], lines = text.split('\n'), kiln = file.endsWith('.kiln');
  let wait = false;
  lines.forEach((l, i) => {
    const bare = l.trim();
    // A scene's `expect` and a game.js's `check(` are its tests, with the lines that stand in from them or close them.
    if (kiln && /^\S/.test(l)) wait = /^expect\b/.test(l);
    if (way === 'kiln' && file.endsWith('game.js') && /^[^\s})\]]/.test(l)) wait = /^check\(/.test(l);
    if (!bare || wait || /^(\/\/|#(?![0-9a-f]{3,8}\b)|\/?\*|<|import\b|export \{|extends\b|use \.\/)/.test(bare)) return;
    const add = (to: string): void => { if (to !== l) out.push({ file, line: i + 1, from: l, to }); };
    // Numbers that stand alone: not part of a name or of a colour.
    for (const m of l.matchAll(/(?<![\w#.])(\d+(?:\.\d+)?)(?![\w.%])/g)) add(l.slice(0, m.index) + (Number(m[1]) === 0 ? '1' : String(Number((Number(m[1]) * 2).toFixed(4)))) + l.slice(m.index + m[1].length));
    if (kiln) { if (/^ {2}\S/.test(l)) add(''); return; }
    const swap: [RegExp, string][] = [[/ < /g, ' > '], [/ > /g, ' < '], [/ <= /g, ' > '], [/ >= /g, ' < '], [/ === /g, ' !== '], [/ !== /g, ' === '], [/ == /g, ' != '], [/ != /g, ' == '], [/ \+ /g, ' - '], [/ - /g, ' + '], [/ && /g, ' || '], [/ \|\| /g, ' && '], [/ and /g, ' or '], [/ or /g, ' and '], [/\btrue\b/g, 'false'], [/\bfalse\b/g, 'true']];
    for (const [re, to] of swap) for (const m of l.matchAll(re)) add(l.slice(0, m.index) + to + l.slice(m.index + m[0].length));
    if (file.endsWith('.gd') ? /^\t+[\w.\[\]]+(\(.*\)| [-+*\/]?= .*[^:({[,\\])$/.test(l) : /^\s*[\w.\[\]]+(\(.*\)| ?[-+*\/]?= ?.+);$/.test(l)) add(l.replace(/\S.*/, file.endsWith('.gd') ? 'pass' : ';'));
  });
  return out;
}

export interface Caught { planted: number; caught: number; tried: number; all: (Planted & { breaks: number; caught: boolean })[] }
/** Plant until `want` defects are met or `most` were tried. `ask` is the way's own check of a folder: true when it says something is wrong. */
export async function plant(game: string, way: Way, dir: string, kept: number[], ask: (dir: string) => boolean, o: { seed: string; want?: number; most?: number; /** Begin no more after so many. */ minutes?: number; tools?: Parameters<typeof score>[3] extends { tools?: infer T } | undefined ? T : never }): Promise<Caught> {
  const began = performance.now(), next = rng(o.seed), by = new Map(sources(dir, way).map((f) => [f, defects(f, readFileSync(join(dir, f), 'utf8'), way)])), out: Caught = { planted: 0, caught: 0, tried: 0, all: [] }, want = o.want ?? 5, most = o.most ?? 40;
  // The same chance for every line that can be wrong, however many ways it can be.
  const left = [...by.values()].flatMap((d) => [...Map.groupBy(d, (p) => p.line).values()]);
  const one = async (): Promise<void> => {
    while (out.planted < want && out.tried < most && left.length && kept.length && performance.now() - began < (o.minutes ?? Infinity) * 60000) {
      const line = left.splice(Math.floor(next() * left.length), 1)[0], p = line[Math.floor(next() * line.length)], t = mkdtempSync(join(tmpdir(), 'versus3-plant-')), copy = join(t, 'game');
      out.tried++;
      try {
        cpSync(dir, copy, { recursive: true });
        const lines = readFileSync(join(copy, p.file), 'utf8').split('\n'); lines[p.line - 1] = p.to; writeFileSync(join(copy, p.file), lines.join('\n'));
        const first = await score(game, way, copy, { only: kept, tools: o.tools, jobs: 2, untilFail: true }), broke = first.checks.find((c) => c.v !== 'pass');
        // Seen twice, and not in the right game: a check that is hit and miss is no defect.
        if (!broke || (await score(game, way, copy, { only: [broke.n], tools: o.tools })).kept || !(await score(game, way, dir, { only: [broke.n], tools: o.tools })).kept || out.planted >= want) continue;
        const caught = ask(copy); out.planted++; if (caught) out.caught++;
        out.all.push({ ...p, breaks: broke.n, caught });
      } finally { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, one));
  return out;
}
