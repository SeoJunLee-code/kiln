# Standard proof game by an isolated agent: how it is run

Prepared 2026-12-16, **not run**. Running it costs money: it is the owner's decision
(`proof/standard/PLAN.ko.md` "사용자가 할 일" 3: Kiln and Godot, three runs each). What it
would cost is in [`ESTIMATE.md`](ESTIMATE.md).

This is the gate row of `docs/PARITY.md` "A proof game per edition, built by an agent" for
Standard (`docs/GOAL-2027-01-16.ko.md`, condition 2, branch ⑥). `proof/standard/` holds a
reference game of the same spec, written by an engine session: it shows the spec can be
built on Kiln, and it is not the proof, because no isolated agent wrote it.

## The spec

[`SPEC.md`](SPEC.md) is Sky Garden, the game the owner chose on 2026-11-28
(`proof/standard/SPEC.md`), rewritten for a run without a person:

- The character comes with it (`game/hero.glb`, made in Blender by
  `proof/standard/blender/hero.py`). An agent with file tools cannot make one in another 3D
  tool, and the spec asks for one made there. Both engines get the same file.
- Its checks are lettered A to K and each is something a headless tool can decide: every
  level won by a recorded input, title to end in one command, five negative cases (exit,
  fall, crate, enemy, game over), the character's clips and facing, the Standard edition
  with no warnings, a simulation budget per tick, one folder.
- The agent ends by writing `game/PROOF.md`, a line per check naming the file that proves
  it, so a later test can find them.
- The 15 screen checks of the original stay in `proof/standard/SPEC.md` for a person; they
  are not given to the agent.

`tests/standardagent.test.ts` holds the spec's form (the letters, the given file, the
heading the prompt names) and the run script's contract. It needs no game.

## The Kiln side

```
node proof/standard-agent/run.ts            # what would run; spends nothing
node proof/standard-agent/run.ts --go       # the three real runs
```

`run.ts` prepares what a run gets and hands it to `scripts/agentrun.ts` (contract below),
which spawns the agent, keeps its log, asks the engine's `done`, and adds a ledger line
(`bench/agent-runs.jsonl`). Options: `--rev REV` (engine commit, default `HEAD`), `--out DIR`
(default `../kiln-runs/standard-agent` beside the repository; a series needs a new one),
`--repeat N` (3), `--models` (`sonnet55:medium`, the model of every comparison so far),
`--budget` ($8 a run) and `--timeout` (3,600 s), the ceilings of the comparison runs.

| | |
|---|---|
| Agent | Claude Code headless (`-p`), `claude-sonnet-5-5`, effort medium, one model, no hand-on |
| Run folder at the start | `SPEC.md`, and `game/` holding what `kiln new` writes (starter scene, `kiln.json`, `AGENTS.md`, `CLAUDE.md`, `.mcp.json`) plus `hero.glb` |
| Engine | `git archive REV` into `OUT/engine-REV`, with `proof/` taken out (`proof/standard/game` is a finished answer), the rapier backend installed (`npm ci`), served as the Kiln MCP server: one tool, `kiln` |
| Tools | Read, Write, Edit, Glob and `mcp__kiln__kiln`; no shell |
| Not given | Skills, memory, project instructions (`--setting-sources ""`), the repository, a person |
| Prompt | agentrun's `PROMPT`, as for Gem Vault: read SPEC.md, build with the `kiln` tool, every file in `./game`, nobody answers, keep going until "What done means" holds |
| Done | `node ENGINE/src/cli.ts done RUN/game` after the run; then checks A to K by hand or by a test, as in `proof/lite/RUN.md` "What was checked afterwards" |

## The Godot side (a note; nothing built)

Same `SPEC.md` and `hero.glb`, the setup of `proof/compare/README.md` "The command":

- Run folder: `SPEC.md`, `game/hero.glb`, and `game/` otherwise empty (or the empty project
  Godot's editor writes, to match `kiln new`; decide once for the series and write it down).
- Godot 4.7.2 official, the console executable behind a one-line `godot` wrapper first on
  the PATH; the shell tool allows only lines that start with `godot`. MCP: none
  (file tools) or `godot-mcp-runtime` 4.0.1 (agent tools); pick the one the S-series used
  last (`proof/compare/GODOT-TOOLS.md`).
- Prompt: the Kiln one with `the Godot engine (version 4.7; the godot command is on the
  PATH)`, plus the edition lines adapted to Standard: `Godot has no editions: "Standard"
  means 3D with the Forward+ or Mobile renderer, and no errors or warnings when the project
  is loaded headless. "The engine's test command" means one godot --headless command line
  that exits 0 only when every check passes. "The engine's headless profiler" means the
  time per physics frame that command measures.`
- `scripts/agentrun.ts` cannot run it: its argv and `done` are Kiln's (`setup: 'kiln'`).
  The Godot runs of the S-series went through `scripts/ttvg.ts`; either that gets a spec
  entry for this game, or the runs are made by hand with the command line above and added
  with `node scripts/ledger.ts add LOG.jsonl`.
- The Godot agent has to write its own rules, search for winning inputs and test runner
  (Gem Vault: 29,742 bytes of game), and its `done` is its own command, checked afterwards.

## Open before a real run

- The agent's Read and Glob are not held to the run folder: an absolute path reaches any
  file on the machine, including this repository with `proof/standard/game`. The Lite runs
  had the same gap. Running from a machine or container without a checkout closes it.
- Check J's 2 ms per tick is a ceiling picked here (the reference game runs 0.02 ms per tick
  on level 3 in this container); level 2 has rigid physics and was not profiled, since the
  rapier backend is not installed in this container.
- Check H asks a test to see the playing clip and the facing. Whether the engine's `expect`
  or `watch` can see the clip name was not checked; if it cannot, the agent will meet that,
  which is a finding about the engine, not a reason to drop H.
