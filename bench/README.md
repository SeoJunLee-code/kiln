# Benchmarks

- `kilnbench.ts`: **KilnBench v0.1**, the scenes anyone can run under the same rules and compare (`KILNBENCH.md`). Start here.
- `size.ts`: text size against Godot (below).
- `perf.ts`, `physics.ts`: simulation speed (`PERF.md`, `PHYSICS.md`).
- `frames.ts`: frame rate of the Lite proof game in a browser window, by `PROTOCOL.md`. Result in `proof/lite/FPS.md`, per-frame times in `raw/`; `--summary raw/FILE.json.gz` recomputes a row.
- `start.ts`: time to the first frame and memory after loading, for the built proof game. Result in `proof/lite/START.md`.
- `linkplay.ts`: from a press on a `kiln share` link to playing, on a phone's screen and line (`docs/SHARE.md`, "From the press to playing").
- `crowd.ts`, `scaling.ts`: many entities, and how each stage of a tick grows with their number (`CROWD.md`, `SCALING.md`).
- `net.ts`: many players on an authoritative server, each a page over its own WebSocket (`NET.md`).
- `ab.ts`: one `scaling.ts` scene on two versions of the engine (a git ref and this checkout), each run a fresh process on one core, in turns; compares the pooled chunk times and prints both sides' hashes. Use it to say what a change gains.
- `draw3d.ts`: what a 3D frame costs the page's thread and how much of a big scene the view leaves out (`DRAW3D.md`).

# Size benchmark: Kiln vs Godot

The same small game (`examples/maze.kiln`: a walled room, a coin, an exit, a recorded
play-through, and five checks) written for Godot 4 as a `.tscn` scene, three GDScript
files and a GUT test.

Run `node bench/size.ts`. It writes `RESULTS.md`.

## What this does and does not show

- It measures **how much text an agent has to read and write** to express the game and
  its checks. Characters and bytes are exact. The token column is an estimate
  (characters / 4); no tokenizer was run.
- The Godot files were written by hand in the format the editor saves. **They were not
  opened or run in Godot**, so they may contain mistakes. The Godot test also needs the
  GUT addon and a `project.godot`, which are not counted.
- One small game is not a general result. A game that leans on things Godot has and Kiln
  lacks (particles, skeletal animation, navigation, networking) cannot be written in Kiln at all today.
- It says nothing about the cost of engine documentation, tool calls, or looking at
  results, which also matter for an agent.
