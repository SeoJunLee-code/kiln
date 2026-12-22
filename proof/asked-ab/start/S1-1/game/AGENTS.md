# Working on this game

This is a [Kiln](https://github.com/SeoJunLee-code/kiln) game: text scenes, run headless, checked by `expect` lines.

It starts from the starter template `runner`: side-scroller: hold Space to fly, bars end the run, coins, distance and best run (2D, script). It already plays:
`node /home/runner/work/kiln/kiln/src/cli.ts test .` passes, and `node /home/runner/work/kiln/kiln/src/cli.ts play .` opens it at `title.kiln`.
Change it into the game you are asked for; keep its title screen's controls text true, and the art
(`.svg`), sounds (`.wav`) and `ASSETS.md` rows of whatever you keep.

Read the manual first. It is one short page:

```
node /home/runner/work/kiln/kiln/src/cli.ts guide
```

If the `kiln` MCP tool is available (see `.mcp.json`), use it instead of the shell: `cmd=guide`, then `apply`, `solve`, `done`.
`guide recipes` lists example games that pass their checks; start from the nearest one.

## Loop

1. Say what "working" means as `expect` lines in the scene, before building it. Keep the pass checks as rows of `CHECKS.md`,
   and put `# check N` above the expects that show row N: `test .` then says which rows still need a person (`guide checks`).
2. Write and check in one call: `apply` (files and edits, then check and test). Fix every `E` line, then apply again; a `fix {"edits":[...]}` line is edits to give `apply` as they are.
3. `solve` it, or `apply` with `solve=true`, which writes `NAME.input` for each scene that has goals and no input.
   If it fails, the message says which goal is still open; fix the level, not the check.
4. Keep `test` passing after every change. To see values during a run use `watch`, not a failing expect.
5. Fix from the text of `check`, `test` (the expect lines) and `solve` before you open a `look` picture.
   Then look with `--view` (ASCII) or `look` (a small picture first; `detail=full` only when needed). `play` is for a person.

## Done means

`done` passes: the folder checks, every scene has expect lines, every scene passes with its input,
every `load:` names a scene that is there, and the game plays through from its first scene.
Then look at each scene once. Stop when `done` passes and the pictures show what the task asks for.

## Stop rules

- The same call on unchanged files gets the same answer (the server says "same as call #N"): change something first.
- A failure that comes back after three changes gets a note: read the line it names, or `watch` the values, before a fourth try.
- `solve` that gives up twice on the same level: change the level or write the input by hand; do not raise the budget again.
- `map` shows the folder and `map focus=NAME` where a name is used, instead of reading every file.

## Commands

```
node /home/runner/work/kiln/kiln/src/cli.ts check game.kiln
node /home/runner/work/kiln/kiln/src/cli.ts solve game.kiln --out game.input
node /home/runner/work/kiln/kiln/src/cli.ts test game.kiln --input game.input --view
node /home/runner/work/kiln/kiln/src/cli.ts done .
node /home/runner/work/kiln/kiln/src/cli.ts play .
node /home/runner/work/kiln/kiln/src/cli.ts build . --out dist
node /home/runner/work/kiln/kiln/src/cli.ts share .          # a link that holds the whole game (guide share)
```

## Rules

- The game starts in the scene `kiln.json` names (`{"start": "game.kiln"}`); `play .`, `build .` and `done .` start there. Add a title or menu scene? Name it there.

- Game logic goes in components and triggers first; write a script only when they cannot express the rule.
- In scripts: fixed-point numbers only, no `Math.random` or clocks, state lives in components.
- A level is not done until `solve` or a recorded input proves it can be finished.
- A game of several scenes can be played through by one input: `scene NAME.kiln` lines split it, and the lines after one are played in that scene when the game loads it, ticks from 0 there (`guide levels`). `test game.kiln --input game.input --follow` plays it to the end; `play . --input game.input` replays it, and `play`'s copied input is in this form.
