import { existsSync, statSync } from 'node:fs';
import type { CmdArgs } from './commands.ts';
import { keepCompiled, saveCompiled } from './startcache.ts';

// Before the engine is imported, so that import is below it and not at the top.
keepCompiled();
const { COMMANDS, command } = await import('./commands.ts');

const HELP = `kiln <command> [scene] [options]
  check SCENE|DIR        parse and validate only; says the edition (lite, standard) the game needs,
                         by axis, and why. --edition lite|standard: needing more is an error
  run SCENE|DIR          run headless, print state hash. A folder: the scene the game starts in,
                         the one kiln.json names ({"start": "title.kiln"}), else the folder's first
                         (--threads K, 1 to 256: many movers in a tick split over K threads, node only;
                         the same hash)
  test SCENE|DIR         run and evaluate the scene's expect lines (exit 1 on failure; --threads K as for run);
                         with a folder: every scene in it, each with its NAME.input if present,
                         and once more for each NAME.CASE.input (an input with its own expect lines); then which
                         checks of CHECKS.md, else SPEC.md (--spec FILE), the expects under a # check N
                         comment show, and which are left to a person (guide checks). An expect missed by
                         little says so (near: 3 ticks late, 0.2 too low, 0.05 too big for the opening).
                         --json (also solve, done): one line {cmd, ok, code, near, text}, near a list of
                         {file, line, expect, kind, miss, tick, text}
  solve SCENE            search for an input script that meets the scene's reach/gone/event expects
                         (--step N ticks per key choice, --max-states N, --budget SECONDS (default 45,
                         the whole search), --out FILE saves the input; a search that runs out reports
                         its furthest attempt; --input FILE goes on from where that input leaves the game).
                         A 3D or rolled scene is tried with holds of 20, 10 and 5 ticks, in rounds of
                         --rounds N states each (default 2000, doubled each round; 0: shares of the
                         clock instead), side by side on --threads N (default: one per way, up to the
                         cores free); the answer is the first success in that order, whatever the threads.
                         A scene tried one way (2D, or --step N) has its search shared out over --threads N
                         (default: up to 4 of the cores free, once it has run 0.3 s; 1: one thread), with
                         the same input, states and lines whatever the threads
  tune SCENE WHAT        find a value of WHAT (ENTITY.COMP.FIELD, e.g. ball.vel.y) between --min A and
                         --max B for which every expect passes (--solve: for which solve finds an input):
                         the middle of the widest stretch that passes, to --step S (default 0.01, 1 for
                         a whole number; --cuts N first tries, default 16). Prints the value, the stretch,
                         the set line and the runs; --write writes the value into SCENE. --input, --ticks
  vary SCENE|DIR --set NAME.COMP.FIELD=V1,V2,...
                         play the game with each value and print a table, one row a variant: which expects
                         pass (with NAME.input and each NAME.CASE.input), the tick the goals are met, the
                         last tick, --watch values at the end (default: the tallies) and the state hash.
                         NAME: an entity or a prefab; also gravity, world.gravity.x|y|z and world.seed.
                         More --set: every combination; several parameters in one --set move together
                         ("hero.ctrl.speed=4,5 foe.pace.speed=2,3": two variants). --solve: can each still
                         be won (--max-states N each, default 20000; --step N). A DIR: each scene that has
                         the parameters. --json, --input FILE, --ticks N, --threads N, --budget SECONDS
                         (default 45: no variant is started after it). Writes nothing
  fuzz SCENE             play it with random keys from a seed (--runs N, default 100; --seed S, default 1;
                         --ticks N; --budget SECONDS, default 45; --threads N, default one per 100 runs):
                         says scripts that throw, entities that leave the level, never lines some input
                         breaks, and a game that is not the same twice; --case N prints run N's input
                         and tests it
  profile SCENE [INPUT]  play it (with INPUT, else its NAME.input) and time each stage of a tick, with
                         what each tick did (solids, index questions, trigger pairs, bytes allocated),
                         the game's script functions by time and the functions that make bytes;
                         --ticks N (default: as long as test plays it, or to the input's last tick if
                         later, else 600); --trace FILE writes Chrome Trace Event JSON (open it in
                         ui.perfetto.dev). Times are this machine's
  synctest SCENE [INPUT] play it (with INPUT, else its NAME.input) as a network peer does: save every
                         tick, and after each go back --rewind N ticks (default 4, at most 30) and run
                         them again; each tick run again must give the same state and events, and a run
                         without saving the same end. Says the first tick that differs and what differs
                         (state a save leaves out, as a script variable); --ticks N as for profile.
                         The engine's caches are checked against the same worked out afresh (K164)
  apply DIR --json FILE  write, check and test in one go: FILE holds {"files":[{"path","content"}],
                         "edits":[{"path","old","new"}], "watch", "at", "events", "test", "solve"} (what an agent sends over MCP)
                         --preview: the diff and verdict worked out on a copy, nothing written; --keep pass: put
                         the files back when check or test fails; --undo: put back what the last apply replaced
  done DIR               is the game finished: check, expects in every scene, tests, loads, a play-through
                         from the first scene, in one verdict. It answers in about five seconds and says what it
                         had no time to look at; --budget SECONDS gives it more. --seen: what can be counted
                         on its screens too (one colour, texts over each other, no picture, no sound)
  map DIR                the folder in a few lines: scenes, scripts, inputs, what loads and uses what
                         (--focus NAME: the lines that define and use an entity, component or event)
  diff SCENE --input A --against B
                         the first tick at which two runs differ and what differs: B is another
                         input for the same scene, or another version of the scene (a .kiln file, or a git
                         revision as with test --before, which is this with the input kept)
  schema [SCENE] [COMP]  print the component reference (with SCENE: including its scripts); COMP: only
                         that one (vel,box: those), --fields a,b: only those fields, type and default
  guide [TOPIC]          print the manual, sized for an agent to read in one call;
                         with TOPIC: a part only some games need (the guide lists them)
  mcp                    serve these commands as one MCP tool over stdio
  go DIR                 a game of one file (DIR/game.js; mcp --page says how it is written): play it, run its
                         checks, put slips into it and say which of them no check notices (--picture FILE: what
                         the player sees; --verify: the checks alone, exit 1 when something is wrong). play and
                         build take such a folder too
  play SCENE|DIR         open the scene (a folder: the one it starts in, kiln.json) in a browser (--port N, default 5207; --input FILE replays it);
                         step through it tick by tick and look into its entities. A saved change
                         to the game's files runs the input so far again on the new code, goes on
                         at the same tick and says the first tick that differs
                         (--before OLD.kiln|GITREV: the game as it was beside the game as it is;
                         a GITREV of a game inside the kiln repository runs kiln's src/ and web/
                         as they were too)
  migrate FILE           a scene written in an older grammar (kiln N) in the current one
                         (printed; --write replaces the file)
  gen RULES.ts           levels from seeds and rules (a module exporting level(seed), the text of a scene),
                         each solved and kept only if won: one line a seed (won with its tick and the
                         input's hash, or lost and why), the same on every machine (--seeds N, default 12;
                         --seed S, the first, default 1; --out DIR writes each won level and its input)
  find SKETCH            the game a sketch stands for: holes (?3..6) filled by search until every check
                         passes; writes the game, an input per check and NAME.found, the evidence
                         (--out DIR, default the sketch's folder; --seed S; --evals N). guide find
  branch SCENE --at T    the Time Machine: play to tick T (with --input FILE, else NAME.input), save the
                         world there and run each --try from that one state: an input file, set:LINES
                         (TICK ENTITY COMP values, ; between lines) or policy:NAME[:SEED]; says where each
                         first differs from the trunk (tick, fields) and how far apart they end (--ticks N,
                         --out DIR writes a policy branch's input)
  try SCENE --at T --code JS   run a piece of code inside tick T of the game (its input: --input FILE, else
                         NAME.input), with a script's own w and k, no file written: the value it gives, the
                         fields it changes, and how the run to the last expect (or --ticks N more) and its
                         expects come out against the run without it. k.system(fn) in it: a rule from T on
  playtest SCENE         players without a model: policies random, explorer, survivor, exploit
                         (--policies a,b; --runs N each, default 25; --seed S; --ticks N) watched for an
                         escape from the level, a score past what the level pays, a player removed with
                         nothing ending the game, and goals no input can meet (softlock, by solve); each
                         finding cut down to its fewest key lines and played twice more (--out DIR writes
                         them as regression inputs, --json FILE the numbers)
  evidence A B           what changed between two evidence records (scripts/evidence.ts, one per CI run)
  prove DIR CHECKS.ts    judge the game by a spec's screen checks, written once per spec as a module that
                         sees only keys, clicks and the screen: pass with the play that shows it, fail with
                         why, or unknown; each verdict's play replays (--out DIR writes them; --replay DIR
                         ROW.json plays one again; --rows 1,2; --size WxH, default 960x540; --json;
                         --page v1|v2: the player page modelled, v2 (default) as it is now, v1 as it was
                         before 2026-12-09, for games made and judged with it)
  trial DIR --plan P.json --out OUT
                         a tester's plan (the TTVG play box's: keys and clicks at ms, shots at ms)
                         played by the engine as the player page plays it, without the clock: a line
                         per shot (the text on the screen, the colour covering most of it, the hash),
                         pictures drawn by the player page at those ticks; "every": N adds a line every
                         N ms; an event {"t", "seek": {"see": RE, "avoid": RE, "keys": [..]}} finds a
                         play after which the text shows (later times count from there): each step
                         holds one key or none ("choices": [[keys held together], ..] instead), "width"
                         plays kept a step (24), "tries" plays at most (10000: the count ends it, the
                         same on any machine). A race keeps the plays furthest on; elsewhere the search
                         has no idea of progress, so NOT SEEN is not evidence about the game; one that
                         reaches nothing new stops early and says so ("tries" given: never). OUT/lines.txt
                         keeps the printed lines, OUT/plan.json replays it in real time,
                         OUT/evidence.json with prove --replay (--no-pictures)
  look SCENE             draw the scene in a headless browser and save what a player sees in a window of WxH
                         (--tick N, --input FILE, --out FILE.png, --size WxH, default 960x540,
                         --renderer webgpu|webgl2 for 3D; needs Chrome or Edge);
                         a .glb or .gltf file: the model alone, playing its first animation
  relay                  pass the inputs of a network game between its players (--port N, default 8787;
                         --host 0.0.0.0 to be reached from other machines). play has one built in.
                         --scene FILE|DIR: run each room's game here as an authoritative server
  new DIR                start a game: starter scene, agent instructions, MCP config
                         --from NAME: a starter template, a whole game with art, sound and a
                         title with the controls: platformer, runner, race, editor
  import SRC --out DIR   a project of another engine (Godot 4) as a Kiln game: scenes, images, a stub
                         per script, IMPORT.md (what moved, what is close, what did not); checks it
                         (--px N: source units per cell; --from godot; --json)
  build SCENE|DIR --out DIR  write a folder any static web host can serve (player, engine, the scene's folder;
                         --panel keeps the developer's side panel, which ?panel also shows;
                         --edition lite|standard carries every part of that edition, not only the
                         game's: standard is the whole engine, lite refuses a Standard game;
                         --isolate: rigid bodies on up to 4 threads on a host that sends no headers, as
                         GitHub Pages: a service worker, sw.js, adds them, and the first visit loads twice), and
                         manifest.json: each file's SHA-256, and its origin from the folder's ASSETS.md
                         (a made file: its Generator, Version, Spec hash and Seed columns).
                         --out FILE.zip: the same as one zip, index.html at its root (itch.io's HTML5 form).
                         It runs the game's scripts (a scene with rigid bodies, scripts and no physics=:
                         one process per scene, to pick its backend, then written in as physics=)
  share SCENE|DIR        a link that holds the whole game (its scenes, scripts and small assets, packed after the
                         #), opened by a page of the Kiln site: nothing is uploaded. A game too big for a
                         link (32000 characters) is built to a folder (--out DIR, default NAME-web) with how to put it on
                         GitHub Pages or itch.io; --out asks for the folder outright. --site URL: another
                         player page, which --player DIR writes. guide share
  share LINK --out DIR   the game of a link (or of a .txt that holds one) as a folder: change it, share DIR again
  desktop SCENE --out FILE
                         one executable that runs the game in a window of the installed
                         Chrome or Edge (needs Node 25.5+ to build; --node PATH, --console, --panel).
                         --engine electron --out FILE.zip: the game with its own browser engine
                         (Electron, fetched once, SHA-256 checked) for --platform win32-x64,
                         darwin-arm64, linux-x64, ... (default: this machine's); no Chrome needed
options:
  --input FILE           input script (TICK ACTION down|up per line)
  --ticks N              ticks to run (default: last tick any expect needs); a scene ends early
                         at the tick a trigger loads another one
  --before OLD           test, run: run OLD.kiln or the git revision OLD beside it, say the first
                         tick that differs and what differs there
  --follow               test, run: go on in the scene that was loaded, with its NAME.input
  --view                 print an ASCII picture of the final state
  --top                  the same, looking down on the x/z plane (3D scenes)
  --observe              print one line per entity
  --watch A.comp[.field],...   print these values during the run (--at 0,60,120: at these ticks);
                         a name alone prints all of that entity
  --set "TICK ENTITY COMPONENT values; ..."   test, run: change values at those ticks and go on
                         ("120 ball vel y=-3", "200 door -solid", "200 coin2 +entity coin",
                         "200 coin -entity", "200 map tile 3,1=#"); --save: if the run passes,
                         write the values into the scene file
  --events               print emitted events
  --out FILE             write the final state as a scene file

For a quicker start Kiln keeps what Node compiled in the temporary folder, in kiln-cache (a few MB, for this user
alone; safe to delete). NODE_DISABLE_COMPILE_CACHE=1 turns it off, NODE_COMPILE_CACHE=DIR puts it elsewhere.
`;

// Node announces each experimental API once on stderr. An agent pays for every line it reads,
// so that notice is dropped; any other warning is still printed.
process.removeAllListeners('warning');
process.on('warning', (w) => { if (w.name !== 'ExperimentalWarning') console.error(`${w.name}: ${w.message}`); });

const [cmd, ...rest] = process.argv.slice(2);
// play, build, share, desktop and look open one scene; given the game folder, the one it starts in
// (kiln.json {"start": "title.kiln"}, else the folder's first: gamemap.ts startScene).
// A folder with a game.js is a game of one file (src/page/guide.ts), which has its own go, play and build.
const page = rest[0] && !rest[0].startsWith('--') && existsSync(`${rest[0]}/game.js`);
if (cmd === 'go' || (page && (cmd === 'play' || cmd === 'build'))) process.exit(await (await import('./page/cli.ts')).pageCommand(cmd, rest));
if (['play', 'build', 'share', 'desktop', 'look'].includes(cmd) && rest[0] && !rest[0].startsWith('--') && existsSync(rest[0]) && statSync(rest[0]).isDirectory()) {
  const { sceneOf } = await import('./gamemap.ts');
  try { rest[0] = sceneOf(rest[0]); } catch (e) { console.log(`E K001 ${(e as Error).message}`); process.exit(2); }
}
if (cmd === 'mcp' && rest.includes('--page')) (await import('./page/tool.ts')).server();
else if (cmd === 'mcp') {
  await import('./mcp.ts');
  saveCompiled();
} else if (cmd === 'relay') {
  const flag = (name: string, other: string): string => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : other);
  const { relay } = await import('./relay.ts');
  try {
    const host = flag('--host', '127.0.0.1'), file = flag('--scene', '');
    // With a scene the relay runs each room's game itself, as an authoritative server.
    let authority: { scene: string; mods: import('./run.ts').Mods } | undefined, players = 0;
    if (file) {
      const { readFileSync } = await import('node:fs'), { loadMods } = await import('./load.ts'), { parseScene } = await import('./scene.ts');
      const scene = statSync(file).isDirectory() ? (await import('./gamemap.ts')).sceneOf(file) : file;
      const text = readFileSync(scene, 'utf8');
      players = parseScene(text, scene).world.players;
      if (players < 2) throw new Error(`${scene} is a game for one: a server needs world players=N`);
      authority = { scene: text, mods: await loadMods(text, scene) };
    }
    const { port } = await relay(Number(flag('--port', '8787')), host, { authority });
    console.log(`ok relay ws://${host}:${port}/relay${authority ? ` (server of ${file}, ${players} players)` : ''}`);
  } catch (e) {
    const said = (e as Error).message;
    console.log(/^[EW] K\d{3} /.test(said) ? said : `E K004 ${said}`);
    process.exitCode = 2;
  }
} else if (cmd === 'new' && rest[0] && !rest[0].startsWith('--')) {
  const { newGame } = await import('./new.ts');
  try {
    const from = rest.includes('--from') ? rest[rest.indexOf('--from') + 1] ?? '' : undefined;
    console.log(`ok created ${rest[0]}${from ? ` from ${from}` : ''}: ${newGame(rest[0], from).join(' ')}`);
  } catch (e) {
    console.log(`E K004 ${(e as Error).message}`);
    process.exitCode = 2;
  }
} else if (cmd === 'import' && rest[0] && !rest[0].startsWith('--')) {
  const flag = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const out = flag('--out'), px = flag('--px');
  if (!out) { console.log('E K002 import needs --out DIR'); process.exit(2); }
  if (px !== undefined && !(Number(px) > 0)) { console.log(`E K002 --px needs a number above 0, not '${px}'`); process.exit(2); }
  const { importProject, importText } = await import('./import/index.ts');
  try {
    const r = await importProject(rest[0], out, { px: px ? Number(px) : undefined, from: flag('--from') });
    console.log(importText(r, out, rest.includes('--json')));
    if (r.check.code !== 0) process.exitCode = 1;
  } catch (e) {
    console.log(`E K004 ${(e as Error).message}`);
    process.exitCode = 2;
  }
} else if (cmd === 'build' && rest[0] && !rest[0].startsWith('--')) {
  const out = rest.includes('--out') ? rest[rest.indexOf('--out') + 1] : undefined;
  if (!out) { console.log('E K002 build needs --out DIR'); process.exit(2); }
  const edition = rest.includes('--edition') ? rest[rest.indexOf('--edition') + 1] : undefined;
  if (edition !== undefined && edition !== 'lite' && edition !== 'standard') { console.log('E K002 edition must be one of: lite standard'); process.exit(2); }
  if (out.endsWith('.zip')) {
    // One zip with index.html at its root: what itch.io and other game sites take.
    const { html5 } = await import('./package.ts');
    try {
      if (rest.includes('--isolate')) throw new Error('--isolate is for a folder on a host of its own, not a zip: a game site shows it in a frame, where its own setting decides (itch.io: SharedArrayBuffer support)');
      const z = html5(rest[0], out, { panel: rest.includes('--panel') });
      if (z.skipped.length) console.log(`W K301 not copied (not a game asset): ${z.skipped.join(' ')}`);
      for (const w of z.warnings) console.log(w);
      if (z.remote.length) console.log(`W K312 not carried (on another site; the game loads it from there, so it needs the network): ${z.remote.join(' ')}`);
      console.log(`ok built zip files=${z.files} bytes=${z.bytes} out=${out}`);
    } catch (e) {
      console.log(`E K001 build failed: ${(e as Error).message}`);
      process.exitCode = 2;
    }
  } else {
    const { build } = await import('./build.ts');
    try {
      const b = build(rest[0], out, { panel: rest.includes('--panel'), edition, isolate: rest.includes('--isolate') });
      if (b.skipped.length) console.log(`W K301 not copied (not a game asset): ${b.skipped.join(' ')}`);
      for (const w of b.warnings) console.log(w);
      if (b.remote.length) console.log(`W K312 not carried (on another site; the game loads it from there, so it needs the network): ${b.remote.join(' ')}`);
      console.log(`ok built files=${b.written.length} engine_bytes=${b.engineBytes} engine_gzip=${b.engineGzip} parts=${b.parts.join(',') || 'none'} manifest=${b.manifest} out=${out}`);
    } catch (e) {
      console.log(`E K001 build failed: ${(e as Error).message}`);
      process.exitCode = 2;
    }
  }
} else if (cmd === 'share' && rest[0]) {
  const { linkIn, openLink, shareCommand } = await import('./share.ts');
  try {
    const r = linkIn(rest[0]) ? await openLink(rest) : shareCommand(rest);
    process.stdout.write(r.text);
    process.exitCode = r.code;
  } catch (e) {
    console.log(`E K001 share failed: ${(e as Error).message}`);
    process.exitCode = 2;
  }
} else if (cmd === 'desktop' && rest[0] && !rest[0].startsWith('--')) {
  const flag = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const out = flag('--out');
  if (!out) { console.log('E K002 desktop needs --out FILE'); process.exit(2); }
  if (flag('--engine') !== undefined) {
    if (flag('--engine') !== 'electron') { console.log('E K002 --engine must be electron'); process.exit(2); }
    const { electron } = await import('./package.ts');
    try {
      const p = await electron(rest[0], out, { platform: flag('--platform'), panel: rest.includes('--panel') });
      if (p.skipped.length) console.log(`W K301 not copied (not a game asset): ${p.skipped.join(' ')}`);
      for (const w of p.warnings) console.log(w);
      if (p.remote.length) console.log(`W K312 not carried (on another site; the game loads it from there, so it needs the network): ${p.remote.join(' ')}`);
      console.log(`ok desktop engine=electron platform=${p.platform} files=${p.files} bytes=${p.bytes} program=${p.program} out=${p.out}`);
    } catch (e) {
      console.log(`E K001 desktop failed: ${(e as Error).message}`);
      process.exitCode = 2;
    }
  } else {
    const { desktop } = await import('./desktop.ts');
    try {
      const d = desktop(rest[0], out, { node: flag('--node'), console: rest.includes('--console'), panel: rest.includes('--panel') });
      if (d.skipped.length) console.log(`W K301 not copied (not a game asset): ${d.skipped.join(' ')}`);
      for (const w of d.warnings) console.log(w);
      if (d.remote.length) console.log(`W K312 not carried (on another site; the game loads it from there, so it needs the network): ${d.remote.join(' ')}`);
      console.log(`ok desktop files=${d.files} bytes=${d.bytes} out=${d.out}`);
    } catch (e) {
      console.log(`E K001 desktop failed: ${(e as Error).message}`);
      process.exitCode = 2;
    }
  }
} else if (cmd === 'evidence' && rest[0] && rest[1]) {
  // Two evidence records (scripts/evidence.ts, one per CI run): what changed, in a few lines.
  const { readFileSync } = await import('node:fs');
  const { diff, problems } = await import('./evidence.ts');
  const recs = rest.slice(0, 2).map((f) => {
    try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { return { error: `${f}: ${(e as Error).message}` }; }
  });
  const bad = recs.flatMap((r, i) => (r.error ? [r.error] : problems(r).map((p) => `${rest[i]}: ${p}`)));
  if (bad.length) { console.log(`E K901 ${bad.join('; ')}`); process.exit(2); }
  console.log(diff(recs[0], recs[1]).join('\n'));
} else if (cmd === 'migrate' && rest[0] && !rest[0].startsWith('--')) {
  // A scene in an older grammar, rewritten in the current one (SCENE_STEPS in src/scene.ts). Prints it; --write replaces the file.
  const { readFileSync, writeFileSync } = await import('node:fs');
  const { KILN, migrate } = await import('./scene.ts');
  let text: string;
  try { text = readFileSync(rest[0], 'utf8'); } catch { console.log(`E K001 cannot read '${rest[0]}'`); process.exit(2); }
  const m = migrate(text);
  if (m.bad) { console.log(`E K112 ${rest[0]}:${m.bad.line} ${m.bad.msg}`); process.exit(2); }
  // Without --write the output is the scene itself (the steps as comments), to redirect to a file.
  if (!rest.includes('--write')) process.stdout.write(m.text + m.steps.map((s) => `# ${s}\n`).join(''));
  else {
    writeFileSync(rest[0], m.text);
    console.log(`ok migrate from=kiln ${m.from} to=kiln ${KILN} steps=${m.steps.length} wrote=${rest[0]}`);
  }
} else if (cmd === 'gen' && rest[0] && !rest[0].startsWith('--')) {
  // Levels from a seed and rules, kept only when solve wins them (src/gen.ts, ROADMAP N9).
  const o: { seeds?: number; from?: number; out?: string; budget?: number } = {};
  for (let i = 1; i < rest.length; i++) {
    const k = rest[i], v = rest[++i] ?? '';
    if (k === '--out') o.out = v;
    else if (k === '--seed' && /^\d+$/.test(v)) o.from = +v;
    else if ((k === '--seeds' || k === '--budget') && /^[1-9]\d*$/.test(v)) o[k === '--seeds' ? 'seeds' : 'budget'] = +v;
    else { console.log(`E K002 gen takes --seeds N, --seed S, --out DIR and --budget SECONDS ('${k}' ${v})`); process.exit(2); }
  }
  const { gen } = await import('./gen.ts');
  const r = await gen(rest[0], o);
  process.stdout.write(r.text);
  process.exitCode = r.code;
} else if (cmd === 'find' && rest[0]) {
  // A game from a sketch with holes, found by search (src/find.ts, docs/FIND-2026-12-09.ko.md).
  const { findCommand } = await import('./find.ts');
  const r = await findCommand(rest);
  process.stdout.write(r.text);
  process.exitCode = r.code;
} else if (cmd === 'trial') {
  // A tester's plan played without the clock, with seek (src/trial.ts, proof/ttvg/trial-2026-12-16).
  // Each play is printed as it ends, so a caller cut off by its own time limit keeps the plays before.
  const { trialCommand } = await import('./trial.ts');
  const r = await trialCommand(rest, (t) => process.stdout.write(t));
  process.exitCode = r.code;
} else if (cmd === 'branch' && rest[0]) {
  // The Time Machine: one saved tick, several ways on, where each first parts (src/branch.ts).
  const { branchCommand } = await import('./branch.ts');
  const r = await branchCommand(rest);
  process.stdout.write(r.text);
  process.exitCode = r.code;
} else if (cmd === 'playtest' && rest[0]) {
  // Players without a model: policies, detectors, cut-down inputs (src/playtest.ts).
  const { playtestCommand } = await import('./playtest.ts');
  const r = await playtestCommand(rest);
  process.stdout.write(r.text);
  process.exitCode = r.code;
} else if (cmd === 'prove') {
  const { proveCommand } = await import('./prove.ts');
  const r = await proveCommand(rest);
  process.stdout.write(r.text);
  process.exitCode = r.code;
} else if (cmd === 'look' && rest[0] && !rest[0].startsWith('--')) {
  if (rest.includes('--ticks')) rest[rest.indexOf('--ticks')] = '--tick';
  const flag = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const size = /^(\d+)x(\d+)$/.exec(flag('--size') ?? '960x540');
  const tick = flag('--tick') ?? '0';
  if (!size || !/^\d+$/.test(tick)) { console.log('E K002 look takes --tick N and --size WxH'); process.exit(2); }
  const { lookCommand } = await import('./look.ts');
  const renderer = flag('--renderer');
  if (renderer !== undefined && renderer !== 'webgpu' && renderer !== 'webgl2') { console.log('E K002 --renderer is webgpu or webgl2'); process.exit(2); }
  const r = await lookCommand(rest[0], flag('--out'), { tick: +tick, inputFile: flag('--input'), width: +size[1], height: +size[2], whole: true, query: renderer && `renderer=${renderer}` });
  process.stdout.write(r.text);
  // The headless browser can keep the event loop alive for a moment after it closes.
  process.exit(r.code);
} else if (cmd === 'play' && rest[0] && !rest[0].startsWith('--')) {
  const flag = (name: string): string | undefined => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
  const { serve } = await import('./serve.ts');
  const before = rest.includes('--before') ? flag('--before') ?? '' : undefined;
  // A comparison of two idle games says little, so it takes the scene's own input if there is one.
  const own = rest[0].replace(/\.kiln$/, '.input');
  const input = flag('--input') ?? (before !== undefined && existsSync(own) ? own : undefined);
  try {
    const { port } = await serve(rest[0], input, Number(flag('--port') ?? 5207), before, { watch: true });
    console.log(`ok play http://localhost:${port}/${before === undefined ? '' : 'compare'}`);
    saveCompiled();
  } catch (e) {
    console.log((e as Error).message.startsWith('E ') ? (e as Error).message : `E K004 ${(e as Error).message}`);
    process.exitCode = 2;
  }
} else if (!COMMANDS.includes(cmd) || cmd === 'new' || rest.includes('--help')) {
  // A name that is none of them is told so in a line, not with the 17,000 characters of the whole list.
  const { only } = await import('./scene.ts'), names = [...new Set([...HELP.matchAll(/^  ([a-z]+) /gm)].map((m) => m[1]))];
  const wrong = cmd && !names.includes(cmd) && !/^(-|help$)/.test(cmd), near = wrong ? only(cmd, names) : undefined;
  process.stdout.write(wrong ? `E K003 unknown command '${cmd}' (hint: ${near ? `did you mean '${near}'?` : `there are: ${names.join(' ')};`} kiln help says what each does)\n` : HELP);
  process.exitCode = cmd && cmd !== 'help' && cmd !== '--help' && cmd !== '-h' && !rest.includes('--help') ? 2 : 0;
} else {
  const a: CmdArgs = {}, { noted, optionMeant } = await import('./mcpargs.ts'), notes: string[] = [];
  const OPTIONS = ['--input', '--trace', '--out', '--before', '--edition', '--ticks', '--watch', '--at', '--code', '--against', '--focus', '--solve', '--preview', '--undo', '--keep', '--set', '--json', '--save', '--spec', '--step', '--min', '--max', '--write', '--seen', '--rounds', '--max-states', '--budget', '--runs', '--case', '--threads', '--cuts', '--rewind', '--seed', '--view', '--top', '--observe', '--events', '--follow', ...(cmd === 'schema' ? ['--fields'] : [])];
  // `--ticks=5` is `--ticks 5`, and an option called by another name is that option.
  for (let i = 0; i < rest.length; i++) {
    const cut = /^(--[\w-]+)=(.*)$/s.exec(rest[i]);
    if (cut) rest.splice(i, 1, cut[1], cut[2]);
    if (!rest[i].startsWith('--') || OPTIONS.includes(rest[i])) continue;
    const to = optionMeant(rest[i], OPTIONS);
    if (to) { notes.push(`${rest[i]} read as ${to}`); rest[i] = to; }
  }
  // No scene and no folder: the game that is here, or in the one folder here that has scenes.
  if (cmd !== 'schema' && cmd !== 'guide' && (!rest[0] || rest[0].startsWith('--') || !existsSync(rest[0]))) {
    const { gameHere } = await import('./gamemap.ts'), none = !rest[0] || rest[0].startsWith('--'), at = gameHere(none ? undefined : rest[0], cmd === 'apply' ? [] : undefined);
    if (at !== undefined && !(cmd === 'apply' && none)) { if (at !== '.') notes.push(`${none ? 'no scene given' : rest[0]}: read as ${at}`); rest.splice(0, none ? 0 : 1, at); }
    else if (none && cmd !== 'apply') { console.log(`E K002 ${cmd} needs a scene or a game folder (hint: kiln ${cmd} game/main.kiln)`); process.exit(2); }
  }
  let fields: string | undefined, json = false;
  for (let i = 0; i < rest.length; i++) {
    const k = rest[i];
    const valueOptions = ['--input', '--trace', '--out', '--before', '--edition', '--watch', '--at', '--code', '--against', '--focus', '--keep', '--set', '--spec', ...(cmd === 'schema' ? ['--fields'] : []), ...(cmd === 'tune' ? ['--step', '--min', '--max'] : [])];
    if (valueOptions.includes(k) && (rest[i + 1] === undefined || rest[i + 1].startsWith('--'))) { console.log(`E K002 ${k} needs a value`); process.exit(2); }
    if (!k.startsWith('--')) {
      // profile GAME.kiln INPUT: the input may follow the scene without --input.
      if (a.file === undefined) a.file = k;
      else if (cmd === 'profile' || cmd === 'synctest' || /\.input$/.test(k)) a.inputFile ??= k;
      else if (cmd === 'tune') a.what ??= k;
      else if (cmd === 'schema') a.focus ??= k;
    }
    else if (k === '--input') a.inputFile = rest[++i];
    else if (k === '--trace') a.trace = rest[++i];
    else if (k === '--out') a.out = rest[++i];
    else if (k === '--before') a.before = rest[++i] ?? '';
    else if (k === '--edition') a.edition = rest[++i] ?? '';
    else if (k === '--ticks') a.ticks = /^\d+$/.test(rest[++i] ?? '') ? +rest[i] : -1;
    else if (k === '--watch') a.watch = rest[++i];
    else if (k === '--at') a.at = rest[++i];
    else if (k === '--code') a.code = rest[++i] ?? '';
    else if (k === '--against') a.against = rest[++i];
    else if (k === '--focus') a.focus = rest[++i];
    else if (cmd === 'schema' && k === '--fields') fields = rest[++i] ?? '';
    else if (k === '--solve') a.solve = true;
    else if (k === '--preview') a.preview = true;
    else if (k === '--undo') a.undo = true;
    else if (k === '--keep') a.keep = rest[++i] ?? '';
    // vary: each --set is one more axis.
    else if (k === '--set') a.set = cmd === 'vary' && a.set !== undefined ? `${a.set}\n${rest[++i] ?? ''}` : rest[++i] ?? '';
    else if (cmd === 'vary' && k === '--json') a.json = true;
    else if (k === '--save') a.save = true;
    else if (k === '--spec') a.spec = rest[++i] ?? '';
    // test, solve, done --json: the reply as one line of JSON. apply --json FILE (and a FILE.json after any): arguments.
    else if (k === '--json' && cmd !== 'apply' && !/\.json$/.test(rest[i + 1] ?? '')) json = true;
    else if (k === '--json') {
      try { Object.assign(a, JSON.parse((await import('node:fs')).readFileSync(rest[++i], 'utf8'))); }
      catch (e) { console.log(`E K002 --json: ${(e as Error).message}`); process.exit(2); }
    }
    // tune: the grain and the range are numbers as a scene writes them (0.05, -3).
    else if (cmd === 'tune' && (k === '--step' || k === '--min' || k === '--max')) a[({ '--step': 'grain', '--min': 'min', '--max': 'max' } as const)[k]] = rest[++i] ?? '';
    else if (k === '--write') a.write = true;
    else if (k === '--seen') a.seen = true;
    else if (k === '--rounds') {
      if (!/^\d+$/.test(rest[++i] ?? '')) { console.log('E K002 --rounds must be a non-negative integer'); process.exit(2); }
      a.rounds = +rest[i];
    }
    else if (k === '--step' || k === '--max-states' || k === '--budget' || k === '--runs' || k === '--case' || k === '--threads' || k === '--cuts' || k === '--rewind') {
      const n = /^[1-9]\d*$/.test(rest[++i] ?? '') ? +rest[i] : NaN;
      if (Number.isNaN(n)) { console.log(`E K002 ${k} must be a positive integer`); process.exit(2); }
      a[({ '--step': 'stepTicks', '--budget': 'budget', '--max-states': 'maxStates', '--runs': 'runs', '--case': 'case', '--threads': 'threads', '--cuts': 'cuts', '--rewind': 'rewind' } as const)[k]] = n;
    }
    else if (k === '--seed') {
      if (!/^\d+$/.test(rest[++i] ?? '')) { console.log('E K002 --seed must be a non-negative integer'); process.exit(2); }
      a.seed = +rest[i];
    }
    else if (k === '--view' || k === '--top' || k === '--observe' || k === '--events' || k === '--follow') a[k.slice(2) as 'view' | 'top' | 'observe' | 'events' | 'follow'] = true;
    else {
      const near = (await import('./scene.ts')).only(k.slice(2), OPTIONS.map((o) => o.slice(2))), to = near && `--${near}`;
      console.log(`E K002 unknown option '${k}'${to ? ` (hint: did you mean '${to}'? kiln ${[cmd, ...rest].map((x) => (x === k ? to : /^[\w./:=,-]+$/.test(x) ? x : JSON.stringify(x))).join(' ')})` : ` (hint: ${cmd} takes, among others, ${OPTIONS.slice(0, 1).concat('--ticks', '--watch', '--at', '--set').join(' ')}; kiln help lists all)`}`);
      process.exit(2);
    }
  }
  if (cmd === 'guide') { a.topic = a.file; a.file = undefined; }
  if (fields !== undefined) a.focus = `${a.focus ?? ''}.${fields}`;
  if (json) a.nears = [];
  if (cmd === 'test' || cmd === 'done' || cmd === 'apply') a.why = true;
  const r = await command(cmd, a);
  if (notes.length) r.text = noted(cmd, r.text, `note: ${notes.join(', ')}`);
  process.stdout.write(json ? `${JSON.stringify({ cmd, ok: r.code === 0, code: r.code, near: [...new Map(a.nears!.map((n) => [JSON.stringify(n), n])).values()], text: r.text })}\n` : r.text);
  process.exitCode = r.code;
}
