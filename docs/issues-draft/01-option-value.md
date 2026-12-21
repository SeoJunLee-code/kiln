# An option given without its value is an error that names the option

## Baseline

main `f7b9e00`, Linux, Node 24. An option that takes a value but is the last word on the line is
dropped without a word, or fails with a message from Node instead of Kiln:

```
$ kiln test b/game.kiln --input
FAIL b/game.kiln:28 gone #coin by 600 -- still alive, #coin at 7.25,1.25
FAIL b/game.kiln:29 event win by 600 -- events so far: none
fail tick=600 hash=fb5c58d1 passed=0 failed=2
(exit 1: it ran with no input, as if --input had not been given)
$ kiln run b/game.kiln --out
ok tick=600 hash=fb5c58d1
(exit 0: nothing was written)
$ kiln run b/game.kiln --watch
ok tick=600 hash=fb5c58d1
(exit 0: nothing was watched)
$ kiln run b/game.kiln --json
E K002 --json: The "path" argument must be of type string or an instance of Buffer or URL. Received undefined
(exit 2)
```

An agent that forgets the file name gets a run that looks fine and is not what it asked for.

## To reproduce

```
node src/cli.ts new b
node src/cli.ts test b/game.kiln --input; echo "exit $?"
node src/cli.ts run b/game.kiln --out; echo "exit $?"
node src/cli.ts run b/game.kiln --json; echo "exit $?"
```

## Done when

- Every option in `src/cli.ts` that reads the next word (`--input`, `--trace`, `--out`, `--before`,
  `--edition`, `--watch`, `--at`, `--against`, `--focus`, `--fields`, `--keep`, `--set`, `--json`, and
  `--step`/`--min`/`--max` for `tune`) prints `E K002 --NAME needs a value` and exits 2 when it is the
  last word or the next word starts with `--`.
- The numeric options keep their messages (`E K002 ticks must be a non-negative integer`, `E K002 --rounds must be a non-negative integer`, and so on).
- Nothing else changes: `npm test` passes and `examples/HASHES` does not move.

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

A new test file `tests/cliargs.test.ts` that runs the CLI (`spawnSync(process.execPath, ['src/cli.ts', ...])`)
for each option above with no value and checks the line and the exit code. It fails today.

```
node --test tests/cliargs.test.ts
npm test && node scripts/hashes.ts --check
```

## Where to look

The option loop in `src/cli.ts` (search for `unknown option`). The commands with their own parsing
(`play`, `new`, `relay`, `build`, `desktop`, `import`) are out of scope.
