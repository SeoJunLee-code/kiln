import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kilnScript, nodeCommand } from './bundled.ts';

const CLI = kilnScript();
const TEMPLATES = resolve(dirname(fileURLToPath(import.meta.url)), '../templates');

/** The starter templates (`kiln new DIR --from NAME`): whole games with art, sound, a title with
 * the controls, and expects that pass with their inputs. Each is a folder in templates/. */
export const STARTERS: Record<string, string> = {
  platformer: 'side view: walk, jump, coins, bats, a flag; lives, win and game-over scenes (2D, tiles)',
  runner: 'side-scroller: hold Space to fly, bars end the run, coins, distance and best run (2D, script)',
  race: 'three laps against a computer car: countdown, gates, place, lap times, finish panel (3D)',
  editor: 'a grid painted with the mouse, buttons with keys, Play/Step/Undo, the Life rule (2D, script)',
};

// In a bundle Node is not on PATH: the commands name this Node by its path (quoted when it has a space).
const quoted = (p: string): string => (p.includes(' ') ? `"${p}"` : p);

const SCENE = `# Starter level. Change the picture, keep the expects true.
world hz=60

prefab hero
  box 0.8 0.8
  vel
  ctrl 4
  sprite @
prefab coin
  box 0.5 0.5
  tag coin
  trigger hero coin despawn-self
  sprite o gold
prefab exit
  box 0.8 0.8
  trigger hero win load:won.kiln
  sprite E limegreen

entity look
  art forest
  sound coin:kit/coin,win:kit/win music=kit/happy

entity map
  pos 0 0
  tiles spawn=@:hero,o:coin,E:exit
    #########
    #@..#..o#
    #.#.#.#.#
    #o#...#E#
    #########

# check 1
expect gone #coin by 600
# check 2
expect event win by 600
`;

// What the exit opens: a player has to see that it is won.
const WON = `# The exit opens this scene.
world hz=60

entity look
  art forest
  sound again:kit/start music=kit/calm
entity won
  pin center 0 -1
  label You_won!
  font 1.3
entity again
  pin center 0 1
  box 5 1.2
  sprite color=#2f8f5b
  label Press_Enter
  button again load:game.kiln key=enter

# check 3
expect event again by 60
`;

const CHECKS = `# What this game must do

Each row is "do this, see that". The expect lines under a \`# check N\` comment show row N, so \`test .\`
answers for it; \`# judge N: why\` leaves it to a person (\`guide checks\`). Change the rows with the game.

| # | Do | See |
|---|---|---|
| 1 | Walk over the coins. | Each disappears. |
| 2 | Walk to the exit. | \`You won!\` |
| 3 | Press Enter there. | It starts again. |
`;

const agents = (cli: string, starter?: { name: string; start: string }, node = 'node'): string => `# Working on this game

This is a [Kiln](https://github.com/SeoJunLee-code/kiln) game: text scenes, run headless, checked by \`expect\` lines.
${starter ? `
It starts from the starter template \`${starter.name}\`: ${STARTERS[starter.name]}. It already plays:
\`${node} ${cli} test .\` passes, and \`${node} ${cli} play .\` opens it at \`${starter.start}\`.
Change it into the game you are asked for; keep its title screen's controls text true, and the art
(\`.svg\`), sounds (\`.wav\`) and \`ASSETS.md\` rows of whatever you keep.
` : `
Starter templates with art, sound and a title screen: \`${node} ${cli} new DIR --from NAME\`, NAME one of
${Object.keys(STARTERS).join(', ')}. Starting from the nearest one is quicker than from this scene.
`}
Read the manual first. It is one short page:

\`\`\`
${node} ${cli} guide
\`\`\`

If the \`kiln\` MCP tool is available (see \`.mcp.json\`), use it instead of the shell: \`cmd=guide\`, then \`apply\`, \`solve\`, \`done\`.
\`guide recipes\` lists example games that pass their checks; start from the nearest one.

## Loop

1. Say what "working" means as \`expect\` lines in the scene, before building it. Keep the pass checks as rows of \`CHECKS.md\`,
   and put \`# check N\` above the expects that show row N: \`test .\` then says which rows still need a person (\`guide checks\`).
2. Write and check in one call: \`apply\` (files and edits, then check and test). Fix every \`E\` line, then apply again; a \`fix {"edits":[...]}\` line is edits to give \`apply\` as they are.
3. \`solve\` it, or \`apply\` with \`solve=true\`, which writes \`NAME.input\` for each scene that has goals and no input.
   If it fails, the message says which goal is still open; fix the level, not the check.
4. Keep \`test\` passing after every change. To see values during a run use \`watch\`, not a failing expect.
5. Fix from the text of \`check\`, \`test\` (the expect lines) and \`solve\` before you open a \`look\` picture.
   Then look with \`--view\` (ASCII) or \`look\` (a small picture first; \`detail=full\` only when needed). \`play\` is for a person.

## Done means

\`done\` passes: the folder checks, every scene has expect lines, every scene passes with its input,
every \`load:\` names a scene that is there, and the game plays through from its first scene.
Then look at each scene once. Stop when \`done\` passes and the pictures show what the task asks for.

## Stop rules

- The same call on unchanged files gets the same answer (the server says "same as call #N"): change something first.
- A failure that comes back after three changes gets a note: read the line it names, or \`watch\` the values, before a fourth try.
- \`solve\` that gives up twice on the same level: change the level or write the input by hand; do not raise the budget again.
- \`map\` shows the folder and \`map focus=NAME\` where a name is used, instead of reading every file.

## Commands

\`\`\`
${node} ${cli} check game.kiln
${node} ${cli} solve game.kiln --out game.input
${node} ${cli} test game.kiln --input game.input --view
${node} ${cli} done .
${node} ${cli} play .
${node} ${cli} build . --out dist
${node} ${cli} share .          # a link that holds the whole game (guide share)
\`\`\`

## Rules

- The game starts in the scene \`kiln.json\` names (\`{"start": "game.kiln"}\`); \`play .\`, \`build .\` and \`done .\` start there. Add a title or menu scene? Name it there.

- Game logic goes in components and triggers first; write a script only when they cannot express the rule.
- In scripts: fixed-point numbers only, no \`Math.random\` or clocks, state lives in components.
- A level is not done until \`solve\` or a recorded input proves it can be finished.
- A game of several scenes can be played through by one input: \`scene NAME.kiln\` lines split it, and the lines after one are played in that scene when the game loads it, ticks from 0 there (\`guide levels\`). \`test game.kiln --input game.input --follow\` plays it to the end; \`play . --input game.input\` replays it, and \`play\`'s copied input is in this form.
`;

export interface Starter { name: string; rows: Set<string>; expects: Set<string> }
const plain = (l: string): string => l.replace(/\s+/g, ' ').trim();
/** The numbered rows of a table, each as one line. */
export const rowsOf = (t: string): string[] => t.split(/\r?\n/).filter((l) => /^\|\s*\d+\s*\|/.test(l)).map(plain);
export const expectsOf = (t: string): string[] => t.split(/\r?\n/).filter((l) => /^\s*expect\s/.test(l)).map(plain);
/** The starter a CHECKS.md came with: the one that has the most of its rows, word for word. What is still as it came says nothing of what was asked for. */
export function starterOf(checks: string): Starter | undefined {
  const mine = rowsOf(checks), all: [string, string, string[]][] = [['new', CHECKS, [SCENE, WON]]];
  for (const n of Object.keys(STARTERS)) {
    const d = join(TEMPLATES, n);
    if (existsSync(join(d, 'CHECKS.md'))) all.push([n, readFileSync(join(d, 'CHECKS.md'), 'utf8'), readdirSync(d).filter((f) => /\.(kiln|input)$/.test(f)).map((f) => readFileSync(join(d, f), 'utf8'))]);
  }
  const best = all.map(([name, rows, files]) => ({ name, rows: new Set(rowsOf(rows)), files })).map((s) => ({ ...s, n: mine.filter((r) => s.rows.has(r)).length })).sort((a, b) => b.n - a.n)[0];
  return best.n ? { name: best.name, rows: best.rows, expects: new Set(best.files.flatMap(expectsOf)) } : undefined;
}

/** Create a game folder that an agent can start working in: a starter scene (or, with `from`, a
 * starter template's whole game), instructions, and the MCP server wired up. */
export function newGame(dir: string, from?: string): string[] {
  if (from !== undefined && !Object.hasOwn(STARTERS, from)) throw new Error(`no starter template '${from}'; there are: ${Object.keys(STARTERS).join(', ')}`);
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`'${dir}' exists and is not empty`);
  mkdirSync(dir, { recursive: true });
  const copied: string[] = [];
  if (from !== undefined) {
    for (const f of readdirSync(join(TEMPLATES, from)).sort()) copyFileSync(join(TEMPLATES, from, f), join(dir, f)), copied.push(f);
  }
  const start = from === undefined ? 'game.kiln' : (JSON.parse(readFileSync(join(dir, 'kiln.json'), 'utf8')).start as string);
  const files: Record<string, string> = {
    ...(from === undefined ? { 'game.kiln': SCENE, 'won.kiln': WON, 'won.input': '10 enter down\n12 enter up\n', 'kiln.json': '{"start": "game.kiln"}\n', 'CHECKS.md': CHECKS } : {}),
    'AGENTS.md': agents(CLI, from === undefined ? undefined : { name: from, start }, quoted(nodeCommand())),
    'CLAUDE.md': '@AGENTS.md\n',
    '.mcp.json': JSON.stringify({ mcpServers: { kiln: { command: nodeCommand(), args: [CLI, 'mcp'] } } }, null, 2) + '\n',
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return [...copied, ...Object.keys(files).filter((f) => !copied.includes(f))];
}
