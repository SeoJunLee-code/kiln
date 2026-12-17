# Sky Garden: proof

Run from the game folder: `test` on the folder (every scene and every case), `test game.kiln --input game.input --follow` (B), `test level1.kiln --input level1.lose.input --follow` (G, whole way).

- A. Winnable: `level1.kiln` + `level1.input`, `level2.kiln` + `level2.input`, `level3.kiln` + `level3.input` (each: `expect event win`, four gems, open exit touched).
- B. Title to end: `game.kiln` + `game.input`, followed through `level1.input`, `level2.input`, `level3.input` to `win.kiln` (expects 12 gems and 3 lives at the end screen; `level1/2/3.kiln` expects check the carried gem and life counts).
- C. The exit holds: `level1.kiln` + `level1.closed.input` (three gems, exit touched, no load, `never hero way`).
- D. Falling costs: `level1.kiln` + `level1.fall.input` (one life lost, back at start, gems back to 0).
- E. The crate matters: `level2.kiln` + `level2.nocrate.input` (`never hero ledgetop`); `level2.input` wins by pushing the crate.
- F. The enemy bites: `level3.kiln` + `level3.bitten.input` (gem taken, caught, life lost, gem back). Level 3 played alone starts with 8 gems, as if carried over.
- G. Game over: `level1.kiln` + `level1.lose.input` with `--follow`: third life lost, `gameover.kiln` (`gameover.input` presses Enter), level 1 again with 3 lives and no gems, then on to the end.
- H. Character moves: `level1.kiln` + `level1.moves.input` (idle, run, jump clips; walking left gives rot -90).
- I. Standard, clean: `check` of the folder, edition=standard, 0 warnings, 0 errors (all `.kiln` files).
- J. Frame budget: `profile` with the A inputs: level 1 0.04 ms, level 2 0.23 ms, level 3 0.06 ms per tick.
- K. One folder: every file is in `game/`; `test` on the folder passes as a whole.

## Files in game/

- PROOF.md
- kiln.json
- hero.glb
- game.kiln (title screen), game.input
- level1.kiln, level1.input, level1.closed.input, level1.fall.input, level1.lose.input, level1.moves.input
- level2.kiln, level2.input, level2.nocrate.input
- level3.kiln, level3.input, level3.bitten.input
- gameover.kiln, gameover.input
- win.kiln, win.input
- AGENTS.md, CLAUDE.md, .mcp.json (given with the engine)
