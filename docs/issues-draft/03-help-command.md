# `kiln help CMD` and `kiln CMD --help` print only that command

## Baseline

main `e6835af`, Linux, Node 24. Asking about one command prints all of them:

```
$ kiln help solve | wc -l
172
$ kiln solve --help | wc -l
172
(both exit 2)
```

An agent that wants the options of `solve` reads 16 KB to find 11 lines.

## To reproduce

```
node src/cli.ts help solve | wc -l; node src/cli.ts solve --help | wc -l
```

## Done when

- `kiln help solve` and `kiln solve --help` print the `solve` entry of the help (its first line and the
  indented lines under it, as `HELP` has them) and the `options:` lines it mentions are not required.
  They exit 0.
- The same works for every command in `COMMANDS`; a test walks them all and checks each output starts
  with `  NAME` and is shorter than the whole help.
- `kiln help` alone prints the whole help and exits 0. `kiln help nosuch` exits 2 with one `E K002` line.

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

```
node --test tests/cliargs.test.ts
npm test
```

## Where to look

The `HELP` text at the top of `src/cli.ts`: each command's entry starts at a line with two spaces and
the command's name and runs until the next such line. Cutting it there is enough; the text itself does
not need to change.
