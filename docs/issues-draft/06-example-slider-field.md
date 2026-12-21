# An example for `slider` and `field`

## Baseline

main `f7b9e00`. The menu controls `slider` (a value dragged or stepped with the keys) and `field`
(typed text) are in `kiln guide menus`, but no scene in the repository uses them:

```
$ grep -rlE '^\s+(slider|field)( |$)' --include=*.kiln . | wc -l
0
```

## To reproduce

```
grep -rlE '^\s+(slider|field)( |$)' --include=*.kiln . | wc -l
node src/cli.ts guide menus
```

## Done when

- `examples/settings.kiln` (any name not taken) is a settings screen with a `slider` and a `field`
  that have `focus`, and an `examples/settings.input` that moves the slider with `right` and types a
  short name (`TICK KEY down` and `up` lines; letter keys are `c` to `z`, since `a` and `b` are actions;
`enter` to finish).
- `expect` lines check the result: the slider's `n` after the input (`expect at N vol.slider.n == 7`)
  and the event the field emits on enter (`expect event named by N`).
- `node scripts/hashes.ts --write` adds exactly one line to `examples/HASHES`, with `expects=pass`.
- The README counts of examples are updated (`tests/readme.test.ts` says where).
- CI passes on Linux, macOS and Windows.

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

```
node src/cli.ts test examples/settings.kiln --input examples/settings.input
node scripts/hashes.ts --check
npm test
```

## Where to look

`kiln guide menus`, `kiln guide ui`, `tests/widgets.test.ts`.
