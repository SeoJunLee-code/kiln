# Kiln Forge F0

Three parts made by [Bob](https://github.com/Bndrwe/bob) (MIT), an outside 3D modeler, go through
every gate before a game uses them, in one command:

    npm ci --prefix tools/gltf-validator   # once: the Khronos glTF-Validator (optional part, Apache-2.0)
    node scripts/forge.ts                  # Bob script -> GLB -> validator -> kiln check -> rigid-body scene -> solve -> hash

It ends in `ok forge parts=3 ...` and exits 0, or names what failed (`E K5xx`) and exits 1.
`--write` replaces the committed GLBs, `f0.input` and `HASH` with what the run made; `--bob PATH`
names the Bob binary (or set `KILN_BOB`).

| File | What |
|---|---|
| `crate.pipe`, `barrel.pipe`, `ramp.pipe` | the Bob scripts, one part each |
| `crate.glb`, `barrel.glb`, `ramp.glb` | what Bob makes of them, committed: every OS runs the rest of the chain on these bytes |
| `f0.kiln` | the scene: the barrel rests on a ledge; walk into it and it rolls down the ramp, over the plate, into the crate (`physics=box3d`, nothing to install) |
| `f0.input`, `HASH` | the answer `solve` finds and the state hash it ends on; both must come out the same on every OS |

## The Bob it runs

Only this binary, by its SHA-256 (a different one is skipped with `W K500`, and the committed GLBs go on):

| | |
|---|---|
| Version | `bob 0.1.10` (release `v0.1.10`, commit `33a5c5ef2a81eccae001b11f43aeecffea0dd092`) |
| File | `bob-linux-x86_64`, 1,109,488 bytes, <https://github.com/Bndrwe/bob/releases/download/v0.1.10/bob-linux-x86_64> |
| SHA-256 | `9eb178a38ede664475ca8f418aff7edff4cf656fd2012c720fd19670e1b212fb` |

Bob ships for Linux x86-64 only, so it runs on Linux (CI fetches it there and checks the hash). On
macOS and Windows the chain starts from the committed GLBs.

## Limits a Bob script runs in

`scripts/forge.ts` (`limited`, `makePart`): `bob eval --json --out part.glb -` with the script on
stdin, in a fresh empty folder that is removed after; PATH only in the environment, HOME and TMPDIR
in that folder; 10 s wall clock (then SIGKILL) and 10 s of CPU; 1 GB of address space; no file over
64 MB. A script that names a file or folder in a string is refused before Bob starts (`K501`), and a
file Bob writes besides `part.glb` fails the part. These are resource limits, not a security
sandbox: Bob is a pinned binary from a known release, and the scripts are this repository's.
Bob guards some cases itself: one `range` too long (`range too long`) and endless recursion
(`recursion too deep`) end with an error; two ranges of 1e5 nested run until the time limit
stops them (`tests/forge.test.ts`).

## Measured (2026-12-22, Linux cloud container)

Each part takes Bob 2 to 5 ms (`bob crate ms=…`); its GLB is 4,700 (crate), 8,632 (barrel) and 1,660
(ramp) bytes, byte for byte the same over three runs. Validator: 0 errors, 0 warnings, 0 infos on
each. `check`: `warnings=0`. `solve`: tick 100, 22 states. The hash at tick 600 is in `HASH`.

## Codes

| Code | Gate |
|---|---|
| K500 | Bob not run here (not Linux x86-64, not found, or not the pinned binary): a warning |
| K501 | the script names a file, or Bob wrote one it was not asked for |
| K502 | Bob failed, or was stopped by a limit |
| K503 | Bob's own checks: not watertight, more than one piece, a warning |
| K504 | the glTF-Validator found an error or a warning |
| K505 | what was made differs from what is committed |
| K315 | `kiln check` would lose something of a model |
| K131, K900 | `solve` found no answer, or the answer or hash differs from `f0.input` and `HASH` |
