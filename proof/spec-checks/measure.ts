// What README.ko.md says, measured: for each game, how many of its spec's pass checks `kiln test`
// shows alone, and whether each of those checks fails once the game is broken in what it says.
// A break is one edit to the game (never to its expects or inputs), made on a copy.
//   node proof/spec-checks/measure.ts [GAME]      exit 1 when a game fails, or a break is not seen
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
type Break = [check: number, file: string, from: string, to: string];
interface Game { name: string; dir: string; spec?: string; breaks: Break[] }
const sealed = (s: string): Pick<Game, 'name' | 'dir' | 'spec'> => ({ name: s, dir: `proof/spec-checks/${s}`, spec: `proof/compare/sealed/${s}.md` });
const template = (t: string): Pick<Game, 'name' | 'dir'> => ({ name: t, dir: `templates/${t}` });

const GAMES: Game[] = [
  { ...sealed('S1'), breaks: [
    [1, 'run.ts', "'', 'Press_Enter', '', '']", "'', 'Press_Space', '', '']"],
    [2, 'run.ts', 'else g.vy += Math.trunc(k.fx(14) / w.hz)', 'else g.vy += 0'],
    [3, 'run.ts', 'if (hp.y < 0) { hp.y = 0; g.vy = 0; }', 'if (hp.y < 0) { hp.y = 0; g.vy = 0; g.mode = 2; }'],
    [4, 'run.ts', 'o.dir * Math.trunc(k.fx(3) / w.hz)', '0'],
    [5, 'run.ts', 'g.coins++; ', ''],
    [6, 'run.ts', 'g.newbest = 1;', ''],
    [7, 'run.ts', 'if (m > g.best)', 'if (m >= 0)'],
    [8, 'run.ts', 'g.seed = 12345;', 'g.seed ||= 12345;'],
    [9, 'run.ts', 'if (g.mode === 1 && !g.paused) {', 'if (g.mode === 1) {'],
    [10, 'run.ts', 'Math.trunc(m / 500)', '0'],
    [11, 'run.ts', 'else g.mode = 2;', 'else if (!isSweeper) g.mode = 2;'],
    [12, 'run.ts', '{ b.h = k.fx(1.5); p.y = k.fx(2.5) + (r2 % 26) * Math.trunc(k.fx(0.1)); }', '{ b.h = H; p.y = 0; }'],
  ] },
  { ...sealed('S2'), breaks: [
    [1, 'title.kiln', 'label Press_Enter', 'label Press'],
    [2, 'race.kiln', 'count=3', 'count=2'],
    [3, 'race.kiln', 'car road=road low=3 back=spot\n  eye', 'car top=8 road=road low=3 back=spot\n  eye'],
    [5, 'race.kiln', 'car road=road low=3 back=spot\n  eye', 'car turn=0 road=road low=3 back=spot\n  eye'],
    [4, 'race.kiln', 'car road=road low=3 back=spot\n  eye', 'car brake=0 road=road low=3 back=spot\n  eye'],
    [6, 'race.kiln', 'car road=road low=3 back=spot\n  eye', 'car accel=1 road=road low=3 back=spot\n  eye'],
    [7, 'race.kiln', 'plane=xz paint=#:slategray', 'plane=xz solid=X paint=#:slategray'],
    [8, 'race.kiln', 'car road=road low=3 back=spot\n  eye', 'car off=1 road=road low=3 back=spot\n  eye'],
    [9, 'race.kiln', 'rigid density=0.2 damp=0.5 spin=0.5', 'solid'],
    [10, 'race.kiln', 'poly 0,2,6,0,6,2', 'poly 0,2,6,1.9,6,2'],
    [11, 'race.kiln', 'pos 22 6 0', 'pos 22 0 0'],
    [12, 'race.kiln', 'path=7,10;14,7;36,7;', 'path=7,10;14,7;'],
    [13, 'race.kiln', 'pos 8 -0.6 31.5', 'pos 11 -0.6 31.5'],
    [14, 'race.kiln', 'prefab gate\n  tag gate\nentity gate1\n  like gate\n', 'prefab gate\n  tag none\nentity gate1\n  like gate\n  tag gate\n'],
    [15, 'race.kiln', 'pos 16 -3 36', 'pos 46 -3 36'],
    [16, 'race.kiln', 'laps=3', 'laps=2'],
    [17, 'race.kiln', 'pos 12 -0.9 44', 'pos 90 -0.9 44'],
  ] },
  { ...sealed('S4'), breaks: [
    [1, 'life.ts', "{ name: 'spd', type: 'int', def: 2 }", "{ name: 'spd', type: 'int', def: 1 }"],
    [2, 'life.ts', "hover ? '#5a8fd8'", "hover ? '#33445c'"],
    [3, 'life.ts', "const v = g.cells[idx] === '1' ? 0 : 1;", 'const v = 1;'],
    [4, 'life.ts', 'onBoard && g.paint >= 0', 'onBoard && g.paint > 1'],
    [5, 'life.ts', 'g.sel = 0;\n        g.paint = -1;', 'g.paint = -1;'],
    [6, 'life.ts', "n === 3 || (n === 2 && c[i] === '1')", 'n === 3'],
    [7, 'life.ts', 'g.stable = 1; g.run = 0;', 'g.run = 1;'],
    [8, 'life.ts', '((x + dx + W) % W)', 'Math.min(W - 1, Math.max(0, x + dx))'],
    [9, 'life.ts', 'if (!g.run) doStep();', 'doStep();'],
    [10, 'life.ts', 'if (g.spd < 4)', 'if (g.spd < 3)'],
    [11, 'life.ts', '(g.rng % 100) < 33', '(g.rng % 100) < 66'],
    [12, 'life.ts', 'parts.length > 20', 'parts.length > 2'],
    [13, 'life.ts', 'if (esc && !g.esc) g.sel = 0;', ''],
    [14, 'life.kiln', 'button undo key=z', 'button undo'],
  ] },
  { ...template('platformer'), breaks: [
    [1, 'title.kiln', 'label Press_Enter', 'label Press'],
    [2, 'level.kiln', 'ctrl 5 12', 'ctrl 5 6'],
    [3, 'level.kiln', 'trigger hero coin despawn-self', 'trigger hero coin'],
    [4, 'level.kiln', 'trigger hero hurt', 'tag none'],
    [5, 'level.kiln', 'trigger hero fell', 'solid'],
    [6, 'level.kiln', 'tally fell 3 -1 then=dead', 'tally fell 9 -1 then=dead'],
    [7, 'level.kiln', 'trigger hero win', 'solid'],
    [8, 'win.kiln', 'key=enter', 'key=q'],
  ] },
  { ...template('runner'), breaks: [
    [1, 'title.kiln', 'label Press_Enter', 'label Press'],
    [2, 'run.kiln', 'gravity=0,30', 'gravity=0,0'],
    [3, 'runner.ts', "w.on('space') || w.on('up')", 'false'],
    [4, 'runner.ts', "if (took) w.emit('coin', hero, id);", ''],
    [5, 'runner.ts', "w.emit('crash', hero, id)", "w.emit('bang', hero, id)"],
    [6, 'run.kiln', 'pos 22 7', 'pos 24 7'],
    [7, 'run.kiln', 'button paused pause key=p', 'button paused key=p'],
    [8, 'runner.ts', 'FASTER = fx(0.2)', 'FASTER = fx(0)'],
    [9, 'over.kiln', 'load:title.kiln key=escape', 'load:title.kiln key=q'],
    [10, 'runner.ts', 'e.tick === w.tick - 1', 'e.tick === w.tick'],
  ] },
  { ...template('race'), breaks: [
    [1, 'title.kiln', 'label Press_Enter', 'label Press'],
    [2, 'race.kiln', 'count=3', 'count=2'],
    [3, 'race.kiln', 'car top=12 road=road', 'car top=8 road=road'],
    [4, 'race.kiln', 'car top=12 road=road', 'car top=12 turn=0 road=road'],
    [5, 'race.kiln', 'car top=12 road=road', 'car top=12 off=1 road=road'],
    [6, 'race.kiln', '  pos -1 -1 -1\n  box 50 1 1\n', '  pos -1 -1 -9\n  box 50 1 1\n'],
    [7, 'race.kiln', '  solid\n  push\n', '  push none\n'],
    [8, 'race.kiln', 'pos 24 -0.09 24', 'pos 24 -0.09 60'],
    [9, 'race.kiln', 'path=5,10;7,5;24,5;41,5;43,10;43,22;', 'path=5,10;5,20;'],
  ] },
  { ...template('editor'), breaks: [
    [1, 'editor.ts', 'g.speed = 2', 'g.speed = 1'],
    [2, 'editor.ts', 'if (!g.held || cell !== g.last)', 'if (!g.held)'],
    [3, 'editor.ts', '`Cell_${g.cx},${g.cy}`', '`Cell_${g.cy},${g.cx}`'],
    [4, 'editor.ts', "(n === 2 && c === '#')", 'false'],
    [5, 'editor.ts', 'g.run = g.run ? 0 : 1', 'g.run = 1'],
    [6, 'editor.ts', 'SPEEDS.length - 1, g.speed + 1', 'SPEEDS.length - 2, g.speed + 1'],
    [7, 'editor.ts', 'g.gen = 0, g.run = 0;', 'g.run = 0;'],
    [8, 'editor.ts', "if (now.has('undo') && g.undo)", 'if (false)'],
  ] },
];

interface Said { ok: boolean; total: number; by: Map<number, string>; last: string }
/** `kiln test` of a folder, as a person runs it, and the state of each check. */
const kilnTest = (dir: string, spec?: string): Promise<Said> => new Promise((done) => {
  execFile(process.execPath, [join(ROOT, 'src/cli.ts'), 'test', dir, ...(spec ? ['--spec', join(ROOT, spec)] : [])], { maxBuffer: 1 << 26 }, (_, out) => {
    const by = new Map<number, string>(), sum = /^checks .*: \d+ of (\d+) shown.*$/m.exec(out);
    for (const m of out.matchAll(/^check (\d+) (part|judge|open|FAIL)/gm)) by.set(+m[1], m[2]);
    for (const n of /\[([\d,]+)\]/.exec(sum?.[0] ?? '')?.[1].split(',') ?? []) by.set(+n, 'pass');
    done({ ok: /^ok .*$/.test(out.trimEnd().split('\n').at(-1) ?? ''), total: +(sum?.[1] ?? 0), by, last: out.trimEnd().split('\n').at(-1) ?? '' });
  });
});

const only = process.argv[2], games = GAMES.filter((g) => !only || g.name === only), tmp = mkdtempSync(join(tmpdir(), 'kiln-spec-checks-'));
const jobs: { game: Game; brk?: Break; said?: Said }[] = games.flatMap((game) => [{ game }, ...game.breaks.map((brk) => ({ game, brk }))]);
let nextJob = 0, bad = 0;
await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, async () => {
  while (nextJob < jobs.length) {
    const i = nextJob++, { game, brk } = jobs[i];
    let dir = join(ROOT, game.dir);
    if (brk) {
      cpSync(dir, dir = join(tmp, String(i)), { recursive: true });
      const file = join(dir, brk[1]), text = readFileSync(file, 'utf8');
      if (text.split(brk[2]).length !== 2) throw new Error(`${game.name} ${brk[1]}: '${brk[2]}' is there ${text.split(brk[2]).length - 1} times, not once`);
      writeFileSync(file, text.replace(brk[2], () => brk[3]));
    }
    jobs[i].said = await kilnTest(dir, game.spec);
  }
}));
rmSync(tmp, { recursive: true, force: true });

console.log('| game | checks | shown by test alone | share | part | judge | open | breaks seen |\n|---|---|---|---|---|---|---|---|');
const notes: string[] = [];
for (const game of games) {
  const base = jobs.find((j) => j.game === game && !j.brk)!.said!, of = (s: string): number[] => [...base.by].filter(([, v]) => v === s).map(([n]) => n);
  if (!base.ok) { bad++; notes.push(`${game.name}: the right game fails: ${base.last}`); }
  let seen = 0;
  for (const j of jobs.filter((x) => x.game === game && x.brk)) {
    const [n, file, from] = j.brk!, fails = [...j.said!.by].filter(([, v]) => v === 'FAIL').map(([k]) => k);
    if (j.said!.by.get(n) === 'FAIL' && !j.said!.ok) seen++;
    else { bad++; notes.push(`${game.name} check ${n}: not seen when ${file} loses '${from}' (fails: ${fails.join(',') || 'none'}; ${j.said!.last})`); }
  }
  const untried = of('pass').filter((n) => !game.breaks.some((b) => b[0] === n));
  if (untried.length) notes.push(`${game.name}: no break made for check ${untried.join(', ')}`);
  console.log(`| ${game.name} | ${base.total} | ${of('pass').length} | ${Math.round((100 * of('pass').length) / base.total)}% | ${of('part').join(',') || '-'} | ${of('judge').join(',') || '-'} | ${of('open').join(',') || '-'} | ${seen} of ${game.breaks.length} |`);
}
if (notes.length) console.log(`\n${notes.join('\n')}`);
process.exitCode = bad ? 1 : 0;
