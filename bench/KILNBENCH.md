# KilnBench v0.1

A fixed set of scenes, run by one command under written rules, so that anyone can measure Kiln on their own machine, reproduce someone else's numbers, and know which comparisons mean something. Scope fixed on 2026-12-04.

KilnBench compares **Kiln with itself**: one commit against another, one machine against another. Comparing Kiln with another engine is [`PROTOCOL.md`](PROTOCOL.md) (one reference PC, the same scene built in both engines). KilnBench scenes may be ported to another engine in a later version; in v0.1 they are not.

## Two kinds of number

| Kind | Examples | Same on every machine? | What a difference means |
|---|---|---|---|
| **Counts** | state hashes, states `solve` searched, bytes of a built engine | yes, at the same commit, on every OS | at the same commit: a bug (determinism or build); report it with the bug form. Between commits: the change did it, and its pull request says so |
| **Times** | milliseconds per tick, seconds for all solves, bytes allocated per tick | no | compared only between results whose conditions match (below); a difference smaller than the spread of the runs is noise |

## Rules for a result that can be compared

1. **Commit.** A clean checkout of a commit on `main` or a tag. The result's `commit` must not end in `+changes`.
2. **Node.** 24.x, as in CI. The exact version is in the result; times are compared only within the same major version.
3. **Flags.** `--min-semi-space-size=128 --max-semi-space-size=128`, so the young generation is not collected inside a measured stretch (the bytes per tick need it). The result records the flags it ran with.
4. **Backend.** `npm ci --prefix backends/rapier` done. Without it the physics examples are left out of `solve-examples` and `build-bytes` has no Standard line; the result says `rapier: no`, and it is compared only with others that say the same.
5. **The machine as it is used.** On mains power, the operating system's performance mode where there is one, no other heavy program running, the browser closed. The script loads the CPU for six seconds before measuring (`bench/settle.ts`, because a laptop runs fast for a few seconds and then settles) and records a fixed loop's time before and after the scenes. If `pace.afterMs` differs from `pace.beforeMs` by more than 10%, the machine changed speed while measuring and the result is not used.
6. **One thread.** Every scene runs on one thread; `solve` is told so (`threads: 1`), and its answer is the same with any number of threads. A machine's core count does not change a v0.1 time.
7. **Three runs.** Each timed scene runs three times in one invocation. The result keeps every run and the median; counts come from the first run.
8. **What Node cannot see** is written by hand when the result is shared: desktop or laptop, power mode, anything else that was running.

## Scenes

| Scene | What it does | Counts | Times | Why it is in |
|---|---|---|---|---|
| `crowd-drift` | 100,000 entities with a position and a speed, no collision (`bench/crowd.ts`, the same seed). 120 ticks to warm up, 300 timed | the hash after 420 ticks | ms per tick, bytes allocated per tick | the core's cost per entity |
| `crowd-fall` | 100,000 bodies falling onto one floor and sliding; each asks for collision every tick | the hash after 420 ticks | ms per tick, bytes allocated per tick | collision and the index of solids |
| `solve-examples` | `solve` on every example from nothing (its recorded input is not read), in one thread | states searched for each example and in all; how many were won | seconds for all of them | the search an agent leans on, the thing Kiln exists for |
| `build-bytes` | `build` of a 2D Lite game (`maze`), a 3D Lite game (`arena3d`) and the examples folder as a Standard game (`tumble3d`, every part) | engine bytes and gzip bytes of each | none | what a player downloads; the edition budgets in `tests/edition.test.ts` |

The scenes, their sizes, tick counts and flags belong to the version. Changing any of them makes a new version (v0.2), and results of different versions are not compared.

## Not in v0.1

These are measured today by scripts of their own, on the machine that runs them. They need a browser, a window or a GPU, and the rules for those (browser version, GPU, flags, software rendering) are not written yet. They are candidates for v0.2.

| Measurement | Script | Why not yet |
|---|---|---|
| Frame rate of the Lite proof game | `bench/frames.ts` | needs a real window left in front; the protocol's reference PC |
| Time to the first frame, memory after loading | `bench/start.ts` | needs Chrome; the network is the loopback, so it measures start-up, not download |
| What a 3D frame costs the page's thread | `bench/draw3d.ts` | needs Chrome; without a GPU it measures the software rasterizer |
| Rigid bodies at size | `bench/physics.ts` | its scene and report are its own; to be folded in with the rules above |

## Running it

```
npm ci --prefix backends/rapier
node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts --out kilnbench.json
```

A few minutes on a 4-core cloud machine. The JSON goes to standard output and, with `--out`, to the file. `--quick` runs small sizes to check that it works; a quick result is not a result (it says `"quick": true`). The result names the CPU model, the number of cores, the memory and the OS release; it has no host name, user name or path.

## Sharing a result

Open an issue with the **Benchmark result** form and paste the JSON. Say what Node could not see (rule 8). A result is not committed to the repository in v0.1; the issues labelled `kilnbench` are the collection.

## Reading two results

1. Same commit, a count differs: open a bug with both results. This should not happen on any machine or OS.
2. Different commits, a count differs: the change between them did it. A pull request that moves a count says so.
3. Times: compare only when `machine`, the major version of `node`, `flags` and `rapier` all match, both results passed rule 5, and the difference is larger than the spread of the three runs in each.

## First result

The first full run, on 2026-12-04, in a cloud container (Intel Xeon at 2.10 GHz, 4 cores, 16 GB, Linux, Node 24.22.3) at this version's commit with its changes not yet committed, so by rule 1 it is a trial and not a published result. It is here to show what a result looks like and roughly how long each scene takes.

| Scene | Counts | Times (median; the three runs) |
|---|---|---|
| `crowd-drift` | hash `d477a445` after 420 ticks | 6.59 ms per tick (8.43, 4.44, 6.59); 13 bytes allocated per tick |
| `crowd-fall` | hash `ea73b5de` after 420 ticks | 17.83 ms per tick (14.88, 20.57, 17.83); 13 bytes allocated per tick |
| `solve-examples` | 34 of 34 won, 20,859 states in all | 3.96 s for all (4.36, 3.92, 3.96) |
| `build-bytes` | 2D Lite 79,325 (gzip 27,771); 3D Lite 118,279 (gzip 41,940); Standard 4,573,530 (gzip 1,721,142) | |

The pace loop took 100 ms before the scenes and 100 ms after, so rule 5 holds. The crowd runs spread by a factor of almost two on this shared machine: two results from it differ meaningfully only beyond that.
