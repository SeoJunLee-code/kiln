# KilnBench v0.2

A fixed set of scenes, run by one command under written rules, so that anyone can measure Kiln on their own machine, reproduce someone else's numbers, and know which comparisons mean something. v0.1 fixed the scope on 2026-12-04; v0.2 (2026-12-08, ROADMAP N7) runs every case N times, each run in a new process, reports the median, the 95th percentile and the spread of cold and warm times apart, labels the scenes B1 to B6, adds a size curve and one ablation pair.

KilnBench compares **Kiln with itself**: one commit against another, one machine against another. Comparing Kiln with another engine is [`PROTOCOL.md`](PROTOCOL.md) (one reference PC, the same scene built in both engines). KilnBench scenes may be ported to another engine in a later version; in v0.2 they are not.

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
6. **One thread.** Every scene runs on one thread; `solve` is told so (`threads: 1`), and its answer is the same with any number of threads. A machine's core count does not change a v0.2 time.
7. **N runs, each in a new process.** Every case runs `runs` times (5 unless `--runs N` says otherwise; at least 2). Each run is a process of its own (`bench/kilnrun.ts`), so its cold part is truly the first time the process does it. The runs take turns: run 1 of every case, then run 2 of every case, so that a machine that changes speed touches every case alike. Counts must be the same in every run; if one differs, the result lists it under `problems` and the command exits with 1 (that is a determinism bug).
8. **What Node cannot see** is written by hand when the result is shared: desktop or laptop, power mode, anything else that was running.

## Statistics

Every timed case reports two times, **cold** and **warm**, and for each: `median`, `p95` (the 95th percentile, read between ranks as most tools do; with five runs it lies close to the slowest), `spread` (slowest minus fastest) and `runs` (every run, in the order run). What cold and warm mean for each scene is in the result's `what`, and below.

## Scenes

The labels are those of the six kinds of benchmark in [`docs/NEXTGEN-2026-12-07.ko.md`](../docs/NEXTGEN-2026-12-07.ko.md) (document G). Two are not run in v0.2; the result lists them under `notRun` with why.

| Label | Scene (case) | What it does | Counts | Cold | Warm |
|---|---|---|---|---|---|
| B1 tiny scene | `tiny` | `examples/bounce.kiln` (9 entities, no input) | the hash after 900 ticks | ms from asking for the engine's modules to the end of the first tick, in a new process | ms to read the scene again and run its first tick (median of 11) |
| B2 CPU-heavy | `crowd-drift` (10000, 30000, 100000) | entities with a position and a speed, no collision (`bench/crowd.ts`, the same seed) | the hash after 420 ticks | ms per tick over the first 120 ticks of a world just made, in a new process | ms per tick over the 300 ticks after; bytes allocated per tick (first run) |
| B2 CPU-heavy | `crowd-fall` (10000, 30000, 100000) | bodies falling onto one floor and sliding; each asks for collision every tick | as above | as above | as above |
| B2 CPU-heavy | `solids` (grid on, grid off) | 10,000 solids that never move, a moving platform and 200 bodies among them (`statics` in `bench/crowd.ts`) | as above; the same with the grid on and off | as above | as above |
| B3 GPU-heavy | | not run: needs a browser and a GPU (`bench/draw3d.ts`) | | | |
| B4 streaming world | | not run: Kiln does not stream a world | | | |
| B5 asset-heavy | `build-bytes` | `build` of a 2D Lite game (`maze`), a 3D Lite game (`arena3d`) and the examples folder as a Standard game (`tumble3d`, every part) | engine bytes, gzip bytes and manifest hash of each | ms for the three builds, the first time in a new process | ms for the three again |
| B6 agent task | `solve-examples` | `solve` on every example from nothing (its recorded input is not read), in one thread | states searched for each example and in all; how many were won | seconds for all of them, the first time in a new process | seconds for all of them again |

**Size curve.** `curves` gives, for `crowd-drift` and `crowd-fall`, the warm median at 10,000, 30,000 and 100,000 entities: how the cost of a tick grows with the world.

**Ablation pair.** `ablations` holds one pair: `solids` with the grid of the solid index on (as the engine runs) and off (`probe.flat` in `src/sim.ts`, a play-only switch a built game does not carry: every query tests every solid). The two must end in the same state (`sameCounts`; the index decides how fast a solid is found, never which); `warmMedianOffOverOn` is what the grid saves.

The scenes, their sizes, tick counts and flags belong to the version. Changing any of them makes a new version, and results of different versions are not compared.

## Not in v0.2

These are measured today by scripts of their own, on the machine that runs them. They need a browser, a window or a GPU, and the rules for those (browser version, GPU, flags, software rendering) are not written yet. They are candidates for v0.3 (B3, and B1 in a browser).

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

About five minutes on a 4-core cloud machine with five runs; most of it is the 100,000-entity crowds and the grid off. The JSON goes to standard output and, with `--out`, to the file. `--runs N` runs each case N times. `--quick` runs small sizes, twice each, to check that it works; a quick result is not a result (it says `"quick": true`). The result names the CPU model, the number of cores, the memory and the OS release; it has no host name, user name or path.

## Sharing a result

Open an issue with the **Benchmark result** form and paste the JSON. Say what Node could not see (rule 8). A result is not committed to the repository; the issues labelled `kilnbench` are the collection.

## Reading two results

1. Same commit, a count differs: open a bug with both results. This should not happen on any machine or OS.
2. Different commits, a count differs: the change between them did it. A pull request that moves a count says so.
3. Times: compare only when `machine`, the major version of `node`, `flags` and `rapier` all match, both results passed rule 5, and the two medians differ by more than the spread of the runs in each. Compare warm with warm and cold with cold: cold times include compiling the engine and vary more.

## First result

The first full v0.2 run, on 2026-12-08, in a cloud container (Intel Xeon at 2.30 GHz, 4 cores, 16 GB, Linux, Node 24.22.3), five runs, with the Rapier backend. The branch was committed while it ran, so its `commit` names the code it measured, but the commit was not yet on `main`: by rule 1 it is a trial, here to show what a result looks like. Times are medians, with P95 and spread after them.

| Label | Case | Counts | Cold | Warm |
|---|---|---|---|---|
| B1 | `tiny` | hash `a367bde3` after 900 ticks | 44.1 ms (P95 52.6, spread 20.4) | 0.25 ms (0.30, 0.13) |
| B2 | `crowd-drift` 10,000 | hash `a25be730` | 0.91 ms per tick (1.13, 0.58) | 0.53 (1.00, 0.53) |
| B2 | `crowd-drift` 30,000 | hash `c3b5342a` | 1.77 (2.94, 1.27) | 2.20 (2.80, 1.39) |
| B2 | `crowd-drift` 100,000 | hash `d477a445` | 5.16 (7.57, 3.26) | 4.96 (5.23, 0.97) |
| B2 | `crowd-fall` 10,000 | hash `85e43b22` | 2.20 (2.49, 0.62) | 2.00 (2.15, 0.80) |
| B2 | `crowd-fall` 30,000 | hash `6ddc636b` | 3.88 (4.37, 0.69) | 3.67 (4.17, 0.64) |
| B2 | `crowd-fall` 100,000 | hash `ea73b5de` | 12.2 (15.5, 4.7) | 14.6 (16.2, 4.7) |
| B2 | `solids` grid on | hash `7b03bc97` | 0.30 (0.38, 0.10) | 0.11 (0.16, 0.07) |
| B2 | `solids` grid off | hash `7b03bc97` | 28.4 (30.3, 2.7) | 27.5 (27.7, 0.4) |
| B5 | `build-bytes` | 2D Lite 80,793 (gzip 28,237); 3D Lite 121,249 (gzip 42,998); Standard 4,591,800 (gzip 1,726,793) | 271 ms (306, 67) | 227 ms (280, 63) |
| B6 | `solve-examples` | 35 of 35 won, 20,904 states in all | 3.07 s (3.14, 0.25) | 2.35 s (2.43, 0.24) |

The 100,000-entity hashes are those of v0.1's first result: the scenes did not change, only how they are run. Every tick allocated 13 bytes. The pace loop took 91 ms before and 92 ms after, so rule 5 holds.

What it shows: the grid of the solid index makes the `solids` tick about 250 times faster (27.5 ms against 0.11) and ends in the same state. Cold differs from warm most where the work is small (B1: loading and compiling the engine is nearly all of it) and least in the large crowds. On this shared machine the spread of a crowd case is often a third of its median or more: two results from it differ meaningfully only beyond that, which is why rule 7 asks for several runs and the reading rule compares medians against spreads.
