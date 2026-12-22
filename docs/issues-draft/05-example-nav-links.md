# An example for `navcost` and `navlink`

## Baseline

main `e6835af`. `navcost` (cells a walker prefers or avoids) and `navlink` (a door that puts a walker
somewhere else) are documented in `kiln guide nav` and tested in `tests/nav*.test.ts`, but no scene in
the repository uses them:

```
$ grep -rlE '^\s+(navcost|navlink)( |$)' --include=*.kiln . | wc -l
0
```

An agent that reads `guide nav` has no whole game to start from.

## To reproduce

```
grep -rlE '^\s+(navcost|navlink)( |$)' --include=*.kiln . | wc -l
node src/cli.ts guide nav
```

## Done when

- `examples/detour.kiln` (any name not taken) has a walker with `nav ... mesh=1` that goes the long way
  round a `navcost` area, and one that takes a `navlink`; `expect` lines fail if either goes the other way
  (for example `expect never walker #mud`, `expect reach courier #goal by N` with an N only the link makes).
- `node scripts/hashes.ts --write` adds exactly one line to `examples/HASHES`, with `expects=pass`.
- The README counts of examples are updated (`tests/readme.test.ts` says where).
- CI passes on Linux, macOS and Windows.

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

```
node src/cli.ts check examples/detour.kiln && node src/cli.ts test examples/detour.kiln
node scripts/hashes.ts --check
npm test
```

## Where to look

`kiln guide nav`, `tests/navmesh.test.ts` (scenes written inline there show the lines that work).
