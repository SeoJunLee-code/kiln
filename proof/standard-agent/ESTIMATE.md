# Standard proof game by an isolated agent: what it would cost

Worked out 2026-12-16 with `--dry` only. Nothing was run and nothing was spent.

## The Kiln side

The command, from the repository root at `2a5b107`:

```
node scripts/agentrun.ts --spec proof/standard-agent/SPEC.md --out ../kiln-runs/standard-agent/runs --name standard-agent --models sonnet55:medium --route auto --repeat 3 --dry
```

Its output, unchanged (run in a git worktree, so the paths are under `.claude/worktrees/`):

```
spec proof/standard-agent/SPEC.md: class 3d-physics; start claude-sonnet-5-5:medium (ledger: claude-sonnet-5-5:medium has the lowest price per done pass on 3d-physics specs ($0.533)); 3 run(s), 1 at a time; at most 1 step(s) of $8 and 3600 s each
run 1: folder /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-1
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts done /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-1/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
run 2: folder /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-2
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts done /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-2/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
run 3: folder /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-3
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/src/cli.ts done /home/user/kiln/.claude/worktrees/kiln-runs/standard-agent/runs/standard-agent-3/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
```

`node proof/standard-agent/run.ts` prints the same three runs (with the engine copy, the
folder `kiln new` writes and `hero.glb` in the contract) after the five preparing steps; its
full output at the same commit is below.

```
engine 2a5b107; would prepare:
  git -C /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d archive 2a5b107 | tar -x -C /home/user/kiln-runs/standard-agent/engine-2a5b107
  cp /home/user/kiln-runs/standard-agent/engine-2a5b107/proof/standard/game/hero.glb /home/user/kiln-runs/standard-agent/given/hero.glb
  rm -rf /home/user/kiln-runs/standard-agent/engine-2a5b107/proof
  npm ci --prefix /home/user/kiln-runs/standard-agent/engine-2a5b107/backends/rapier
  node /home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts new /home/user/kiln-runs/standard-agent/new
spec /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/proof/standard-agent/SPEC.md: class 3d-physics; start claude-sonnet-5-5:medium (ledger: claude-sonnet-5-5:medium has the lowest price per done pass on 3d-physics specs ($0.533)); 3 run(s), 1 at a time; at most 1 step(s) of $8 and 3600 s each
run 1: folder /home/user/kiln-runs/standard-agent/runs/standard-agent-1
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts done /home/user/kiln-runs/standard-agent/runs/standard-agent-1/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
run 2: folder /home/user/kiln-runs/standard-agent/runs/standard-agent-2
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts done /home/user/kiln-runs/standard-agent/runs/standard-agent-2/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
run 3: folder /home/user/kiln-runs/standard-agent/runs/standard-agent-3
  step 1: claude -p "Read SPEC.md and build the game with the Kiln engine through the `kiln` tool. Put every file in ./game. Nobody will answer questions; keep going until everything under \"What done means\" holds." --model claude-sonnet-5-5 --effort medium --setting-sources "" --strict-mcp-config --mcp-config {"mcpServers":{"kiln":{"command":"node","args":["/home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts","mcp"]}}} --tools Read,Write,Edit,Glob --allowedTools mcp__kiln__kiln --permission-mode acceptEdits --disable-slash-commands --no-session-persistence --output-format stream-json --verbose --max-budget-usd 8
  then: node /home/user/kiln-runs/standard-agent/engine-2a5b107/src/cli.ts done /home/user/kiln-runs/standard-agent/runs/standard-agent-3/game; if it fails, the next step; at the end a line in /home/user/kiln/.claude/worktrees/agent-ac0553e46275a428d/bench/agent-runs.jsonl
```

### What the dry run says in dollars

- **Ceiling: $24.** Three runs, one step each, `--max-budget-usd 8` a step. A run cannot
  spend more; the agent is stopped at $8.
- **The ledger's figure: $0.533 per run that passed `done`** on specs of the same class
  (`3d-physics`), `claude-sonnet-5-5` medium. That is the `--route auto` line above, and
  `node scripts/ledger.ts report --by class,setup,model,effort` gives the rest:

  ```
  class setup model effort | runs | done passed | judged passed | median | total | per done pass | per judged pass
  3d-physics kiln claude-sonnet-5-5 medium | 24 | 15/15 | - | $0.426 | $15.80 | $0.533 | unknown
  ```

  Those 24 runs are H3, H3-noroll, H3-norecipes and S2: one-scene games. Sky Garden is
  three levels, a title, two end screens, rigid physics, a chaser and eleven checks, so this
  figure is a floor, not a forecast. Times three: about $1.60.
- Nearest measured runs of a whole proof game: Gem Vault (Lite, four scenes) cost $0.73 and
  $0.43 on Kiln (`proof/lite/COMPARE.md`); S2 (3D driving, one scene) has a median of $1.48
  per `done` pass. What Sky Garden costs is not known until it is run.

## The Godot side

`scripts/agentrun.ts` cannot estimate it: its argv, its MCP server and its `done` are
Kiln's, and a contract has no Godot setup. Nothing in the ledger is a whole 3D game on
Godot. For reference only: Gem Vault on Godot 4.7.2 cost $0.73 (`proof/lite/COMPARE.md`),
and the ledger's Godot S-series runs have a median of $0.137 a run with no `done` verdict.
The same $8 a run ceiling gives **$24 for three Godot runs at most**. How to run it is in
[`RUN.md`](RUN.md) "The Godot side".

## Together

At most $48 for three runs on each engine (the plan's "각 3회"), before any judge.
