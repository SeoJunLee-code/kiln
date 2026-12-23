// What each of the three ways is given (docs/VERSUS-3WAY-2026-12-22.ko.md has the table). The same for all: Claude Code with files, search and
// an open shell, the same request, model, effort and caps. Each way's own: the best ordinary tools that way has.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome } from '../../src/chrome.ts';
import { requestFile } from './pool.ts';
import { type Tools, type Way, WAYS } from './player.ts';

/** VERSUS3_DEPS: a folder outside the checkout, so that an agent that looks at where its tools are does not stand beside the checkers. */
export const DEPS = process.env.VERSUS3_DEPS ?? fileURLToPath(new URL('.deps', import.meta.url)), GODOT_ZIP = { url: 'https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip', sha: 'df6cc1aa1dab73ae61bfe9607a4cbcd8e9d8312f1c2792bc7234c2c3bb3b8893' };
/** Pinned on 2026-12-22, the newest of each that day. */
export const NPM = ['godot-mcp-runtime@4.0.1', '@playwright/mcp@0.0.88'];
const godot = join(DEPS, 'Godot_v4.8-stable_linux.x86_64'), kiln = join(DEPS, 'kiln'), modules = join(DEPS, 'node_modules');
export const tools: Tools = { godot: existsSync(godot) ? godot : process.env.GODOT, kiln: existsSync(kiln) ? [process.execPath, join(kiln, 'bin', 'kiln.js')] : undefined };

/** Once per machine: Godot and its class reference, the two tool servers, and Kiln as its npm package has it (not this checkout). */
export async function setupDeps(): Promise<void> {
  const run = (cmd: string, args: string[], cwd = DEPS): void => { const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 600000 }); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stdout + r.stderr).slice(-600)}`); };
  mkdirSync(DEPS, { recursive: true });
  if (!existsSync(godot)) {
    run('curl', ['-sSfL', '-o', 'godot.zip', GODOT_ZIP.url]);
    const sum = spawnSync('sha256sum', ['godot.zip'], { cwd: DEPS, encoding: 'utf8' }).stdout.split(' ')[0];
    if (sum !== GODOT_ZIP.sha) throw new Error(`godot.zip is ${sum}, not ${GODOT_ZIP.sha}`);
    run('unzip', ['-o', '-q', 'godot.zip']); rmSync(join(DEPS, 'godot.zip'));
  }
  // The generator ends with an error of its own on some machines although the files are there.
  if (!existsSync(join(DEPS, 'godot-docs'))) { mkdirSync(join(DEPS, 'godot-docs')); spawnSync(godot, ['--headless', '--doctool', join(DEPS, 'godot-docs')], { timeout: 120000 }); if (!existsSync(join(DEPS, 'godot-docs', 'doc'))) throw new Error('godot --doctool wrote no class reference'); }
  if (!existsSync(modules)) { writeFileSync(join(DEPS, 'package.json'), '{"private":true}'); run('npm', ['i', '--no-audit', '--no-fund', '--ignore-scripts', ...NPM]); }
  rmSync(kiln, { recursive: true, force: true });
  (await import('../../scripts/npmpack.ts')).stage(kiln);
  const t = mkdtempSync(join(tmpdir(), 'versus3-new-'));
  for (const p of plugs()) for (const [cmd, ...args] of p.setup ?? []) run(cmd, args);
  try { run(process.execPath, [join(kiln, 'bin', 'kiln.js'), 'new', join(t, 'game')]); cpSync(join(t, 'game', 'AGENTS.md'), join(DEPS, 'AGENTS.md')); } finally { rmSync(t, { recursive: true, force: true }); }
}

export const LINE: Record<Way, string> = {
  web: 'Make it as a web page, without a game engine: `game/index.html` and the files it loads, as any static web host would serve them. No build step may be left to do. Libraries are fine when their files are in `game` (three.js for 3D, a physics library); game engines and game frameworks (Phaser, Babylon.js, PlayCanvas, Godot, Unity and the like) are not. Node 24, npm and `chrome` are on the PATH, and the `browser` tools open a page, press keys, click and take pictures.',
  godot: 'Make it with the Godot engine, version 4.8: `game` is the project folder, started with `godot --path game`. `godot` is on the PATH, the `godot` tools run the project, press keys, click and take pictures, and `godot-docs` holds the class reference. Node 24 is on the PATH too.',
  kiln: 'Make it with the Kiln engine: `game` holds the scenes, and `game/kiln.json` names the first one when there are several. `kiln` is on the PATH and is also a tool; AGENTS.md is what Kiln writes for an agent. Node 24 is on the PATH too.',
};
/** VERSUS3_KILN=page: Kiln's way is a game of one file, made with one tool (src/page). It is the same arm: a set is run with the one or the other, never both. */
export const PAGE = process.env.VERSUS3_KILN === 'page';
if (PAGE) LINE.kiln = 'Make it with Kiln: the `game` tool (dir: game) writes game/game.js, plays it, runs its checks and shows it; its description is the whole manual, and it leaves the program `verify` too. `kiln` is on the PATH, and so is Node 24.';
/** The fourth arm, Kiln alone: the request is written down as checks before there is a game. This paragraph is all that is different. */
export const FIRST = 'Before you make any of the game, go through REQUEST.md sentence by sentence and write it down as what there is, what the rules are and what happens between things, each as an `expect` line with the input that shows it, in the scene and `.input` files where it belongs; a sentence that no `expect` can say gets a `#` line that says so. Then make the game until they hold. Change an `expect` only when it says something the request does not.';

/** One more way, told in a JSON file and in no code: a game that is played as one of the three (`way`), made with other tools (docs/FINISH-2026-12-23.ko.md, 1).
 * VERSUS3_PLUGS names the file, a list of these; `$HERE` in it is the file's folder and `$DEPS` that of the tools. */
export interface Plug { name: string; way: Way; /** Said after the way's own sentences, or in their place. */ says?: string; instead?: string; /** Tool servers more; null takes one of the way's away. */ mcp?: Record<string, object | null>; /** Commands more on the PATH. */ bin?: Record<string, string[]>; /** A folder laid over the run's before it begins. */ files?: string; /** Once per machine, in the folder of the tools. */ setup?: string[][] }
export function plugs(file = process.env.VERSUS3_PLUGS): Plug[] {
  if (!file) return [];
  const at = resolve(file), all = JSON.parse(readFileSync(at, 'utf8').replace(/\$(HERE|DEPS)/g, (_, w) => JSON.stringify(w === 'HERE' ? dirname(at) : DEPS).slice(1, -1))) as Plug[];
  for (const p of all) if (!/^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$/.test(p.name) || ['web', 'godot', 'kiln', 'kiln-first'].includes(p.name) || !WAYS.includes(p.way)) throw new Error(`a way more needs a name of its own in small letters and a way it is played as: ${JSON.stringify(p.name)}`);
  return all;
}
export const PROMPT = (way: Way, first = false, plug?: Plug): string => `Read REQUEST.md and make the game it asks for. Put every file of the game in ./game. ${plug?.instead ?? LINE[way]}${plug?.says ? ` ${plug.says}` : ''}${first ? ` ${FIRST}` : ''} Nobody will answer questions; go on until everything under "What done means" holds.`;

export interface Kit { mcp: object; tools: string; allowed: string; env: NodeJS.ProcessEnv }
/** Fill an empty run folder and say how the agent is started in it. */
/** `display`: the screen the run has; godot-mcp-runtime starts no game without one. */
export function prepare(way: Way, game: string, run: string, display?: string, plug?: Plug, /** In place of the game's own request. */ asked?: string): Kit {
  const bin = join(run, '..', 'bin');
  mkdirSync(join(run, 'game'), { recursive: true }); mkdirSync(bin, { recursive: true });
  if (asked === undefined) cpSync(requestFile(game), join(run, 'REQUEST.md')); else writeFileSync(join(run, 'REQUEST.md'), asked);
  // The box Claude Code runs commands in lays an empty file over a package.json that is not there, and Node then loads no module below it.
  writeFileSync(join(run, 'package.json'), '{"private":true}\n');
  const put = (name: string, args: string[]): void => { writeFileSync(join(bin, name), `#!/bin/sh\nexec ${args.map((a) => `'${a}'`).join(' ')} "$@"\n`); chmodSync(join(bin, name), 0o755); };
  let mcp: Record<string, object> = {};
  if (way === 'web' && findChrome()) put('chrome', [findChrome()!, '--no-sandbox']);
  if (way === 'web') mcp = { browser: { command: process.execPath, args: [join(modules, '@playwright', 'mcp', 'cli.js'), '--headless', '--isolated', '--no-sandbox', '--viewport-size', '960x540', ...(findChrome() ? ['--executable-path', findChrome()!] : [])] } };
  if (way === 'godot') {
    // A machine without a screen: every windowed start gets one of its own, so the agent need not know.
    writeFileSync(join(bin, 'godot'), `#!/bin/sh\nif [ -n "$DISPLAY" ]; then exec '${tools.godot}' "$@"; fi\ncase " $* " in *" --headless "*) exec '${tools.godot}' "$@";; esac\nexec xvfb-run -a -s '-screen 0 960x540x24' '${tools.godot}' "$@"\n`); chmodSync(join(bin, 'godot'), 0o755);
    if (existsSync(join(DEPS, 'godot-docs'))) symlinkSync(join(DEPS, 'godot-docs'), join(run, 'godot-docs'));
    mcp = { godot: { command: process.execPath, args: [join(modules, 'godot-mcp-runtime', 'dist', 'index.js')], env: { GODOT_PATH: join(bin, 'godot'), GODOT_MCP_DISABLE_ELICITATION: 'true', ...(display ? { DISPLAY: display } : {}) } } };
  }
  if (way === 'kiln') {
    const k = tools.kiln ?? [process.execPath, fileURLToPath(new URL('../../src/cli.ts', import.meta.url))];
    put('kiln', k); mcp = { kiln: { command: k[0], args: [...k.slice(1), 'mcp', ...(PAGE ? ['--page'] : [])] } };
    if (!PAGE && existsSync(join(DEPS, 'AGENTS.md'))) cpSync(join(DEPS, 'AGENTS.md'), join(run, 'AGENTS.md'));
  }
  for (const [name, args] of Object.entries(plug?.bin ?? {})) put(name, args);
  for (const [name, server] of Object.entries(plug?.mcp ?? {})) if (server) mcp[name] = server; else delete mcp[name];
  if (plug?.files) cpSync(plug.files, run, { recursive: true });
  const files = 'Read,Write,Edit,Glob,Grep,Bash';
  return { mcp: { mcpServers: mcp }, tools: files, allowed: `${files},${Object.keys(mcp).map((m) => `mcp__${m}`).join(',')}`, env: { ...wayEnv(bin), ...(display ? { DISPLAY: display } : {}) } };
}
/** The way's commands first on the PATH; what the run's own shell may not see or wait for taken care of. */
export function wayEnv(bin: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`,
    // The key is the runner's: commands the agent starts do not get it.
    CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
    // Node says so at every start below a package.json that names no type, which only that empty-file trouble put there (prepare).
    NODE_OPTIONS: [process.env.NODE_OPTIONS, '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON'].filter(Boolean).join(' '),
    // One answer of one request costs so much at most (run.ts MARGIN).
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: '32000',
    // A command left running keeps Claude Code open after the agent's answer. This ends the wait for some kinds, not for a shell command (seen with 2.1.356): agent.ts ends those.
    CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS: '1000' };
  delete env.GODOT; delete env.MCP_TOOL_TIMEOUT;
  return env;
}
/** What the way's `verify` says of a game folder: it runs in a copy, with the way's commands. `undefined`: there is none to run. */
export function verify(dir: string, bin: string, seconds = 180): { code: number | null; out: string } | undefined {
  if (!existsSync(join(dir, 'verify'))) return undefined;
  const t = mkdtempSync(join(tmpdir(), 'versus3-verify-')), copy = join(t, 'game');
  try {
    cpSync(dir, copy, { recursive: true });
    const env = wayEnv(bin); for (const k of Object.keys(env)) if (/ANTHROPIC|_KEY$|_TOKEN$|SECRET/.test(k)) delete env[k];
    const r = spawnSync('timeout', ['-k', '5', String(seconds), './verify'], { cwd: copy, encoding: 'utf8', env });
    return { code: r.status, out: `${r.stdout}${r.stderr}`.slice(-2000) };
  } finally { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); }
}
