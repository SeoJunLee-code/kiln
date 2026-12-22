# An example for `impulse` and `force`

## Baseline

main `e6835af`. The components `impulse` (one shove on a rigid body) and `force` (a push every tick)
are in `kiln guide physics` and in the scoreboard, but no scene in the repository uses them:

```
$ grep -rlE '^\s+(impulse|force)( |$)' --include=*.kiln . | wc -l
0
```

So no example hash would change if they broke on one operating system.

## To reproduce

```
grep -rlE '^\s+(impulse|force)( |$)' --include=*.kiln . | wc -l
node src/cli.ts guide physics
```

## Done when

- `examples/shove.kiln` (any name not taken) is a 2D scene with rigid bodies where one body gets an
  `impulse` and another a `force`, with `expect at N ...` lines that fail when either does nothing
  (for example a crate that must have slid past x = 3 by tick 60, a balloon that must have risen).
- It has a `NAME.input` if it needs keys (it may not).
- `node scripts/hashes.ts --write` adds exactly one line to `examples/HASHES`, and that line says `expects=pass`.
- The README counts of examples are updated (`tests/readme.test.ts` says where).
- CI passes on Linux, macOS and Windows: the new hash is the same on all three.

## Test command

Once per checkout, before `npm test` and `hashes.ts`: `npm ci --prefix backends/rapier` (the 3D physics
backend; without it the 3D examples fail instead of being skipped).

```
node src/cli.ts check examples/shove.kiln && node src/cli.ts test examples/shove.kiln
node scripts/hashes.ts --check
npm test
```

## Where to look

`kiln guide physics`. This would also be the first 2D rigid-body example: the ones there are 3D
(`examples/tumble3d.kiln`) and need `npm ci --prefix backends/rapier`, while 2D rigid bodies run on Box2D
with nothing to install. A crate with `rigid` and `impulse x=6` on a `solid` floor under `gravity=0,20`
slides about 3.5 units in 60 ticks, which is a place to start.
