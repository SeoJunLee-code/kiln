# A mistyped command gets one line with the nearest command, not the whole help

## Baseline

main `e6835af`, Linux, Node 24. A command that does not exist prints the whole help, 172 lines and
about 16 KB, and no hint:

```
$ kiln chek b
kiln <command> [scene] [options]
  check SCENE|DIR        parse and validate only; says the edition (lite, standard) the game needs,
... (170 more lines)
(exit 2)
```

Kiln's users are agents that pay for every token they read. A scene error already says
`(hint: did you mean 'sprite'?)`; a command should too.

## To reproduce

```
node src/cli.ts new b
node src/cli.ts chek b | wc -l; node src/cli.ts chek b | head -1
```

## Done when

- `kiln chek b` prints one line, `E K002 unknown command 'chek' (hint: did you mean 'check'?)`, and exits 2.
- A word that is near no command (`kiln frobnicate`) prints `E K002 unknown command 'frobnicate' (hint: kiln with no command lists them)` and exits 2.
- `kiln` with no command still prints the whole help and exits 0.
- The hint uses the same nearest-word function the scene errors use (`src/scene.ts`, "did you mean").

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

A test in a new `tests/cliargs.test.ts` (or the file of 01 if that is merged first) that runs the
CLI with `chek`, `frobnicate` and nothing, and checks the lines and exit codes. It fails today.

```
node --test tests/cliargs.test.ts
npm test
```

## Where to look

`src/cli.ts`, the branch that writes `HELP` when `!COMMANDS.includes(cmd)`; `node scripts/repomap.ts --symbol COMMANDS`.
