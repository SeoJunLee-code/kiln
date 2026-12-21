import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nodeCommand } from './bundled.ts';

const CLI = resolve(dirname(fileURLToPath(import.meta.url)), 'cli.ts').replace(/\\/g, '/');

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
  trigger hero win
  sprite E limegreen

entity map
  pos 0 0
  tiles spawn=@:hero,o:coin,E:exit
    #########
    #@..#..o#
    #.#.#.#.#
    #o#...#E#
    #########

expect gone #coin by 600
expect event win by 600
`;

const agents = (cli: string, node = 'node'): string => `# Working on this game

This is a [Kiln](https://github.com/SeoJunLee-code/kiln) game: text scenes, run headless, checked by \`expect\` lines.

Read the manual first. It is one short page:

\`\`\`
${node} ${cli} guide
\`\`\`

If the \`kiln\` MCP tool is available (see \`.mcp.json\`), use it instead of the shell: \`cmd=guide\`, then \`apply\`, \`solve\`, \`done\`.
\`guide recipes\` lists example games that pass their checks; start from the nearest one.

## Loop

1. Say what "working" means as \`expect\` lines in the scene, before building it.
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
\`\`\`

## Rules

- The game starts in the scene \`kiln.json\` names (\`{"start": "game.kiln"}\`); \`play .\`, \`build .\` and \`done .\` start there. Add a title or menu scene? Name it there.

- Game logic goes in components and triggers first; write a script only when they cannot express the rule.
- In scripts: fixed-point numbers only, no \`Math.random\` or clocks, state lives in components.
- A level is not done until \`solve\` or a recorded input proves it can be finished.
- A game of several scenes can be played through by one input: \`scene NAME.kiln\` lines split it, and the lines after one are played in that scene when the game loads it, ticks from 0 there (\`guide levels\`). \`test game.kiln --input game.input --follow\` plays it to the end; \`play . --input game.input\` replays it, and \`play\`'s copied input is in this form.
`;

/** Create a game folder that an agent can start working in: a starter scene, instructions, and the MCP server wired up. */
export function newGame(dir: string): string[] {
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`'${dir}' exists and is not empty`);
  mkdirSync(dir, { recursive: true });
  const files: Record<string, string> = {
    'game.kiln': SCENE,
    'kiln.json': '{"start": "game.kiln"}\n',
    'AGENTS.md': agents(CLI, quoted(nodeCommand())),
    'CLAUDE.md': '@AGENTS.md\n',
    '.mcp.json': JSON.stringify({ mcpServers: { kiln: { command: nodeCommand(), args: [CLI, 'mcp'] } } }, null, 2) + '\n',
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return Object.keys(files);
}
