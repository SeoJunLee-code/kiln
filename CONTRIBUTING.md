# Contributing to Kiln

Thanks for looking. Kiln is a game engine whose first user is an AI agent; it is young, and small, focused changes are the easiest to review and merge. This page gets you from a fresh clone to a merged pull request.

## Where things are

| To know | Read |
|---|---|
| What Kiln is and what works today | [README.md](README.md) ([한국어](README.ko.md)) |
| Where every feature stands against Godot and Unity | [docs/PARITY.md](docs/PARITY.md), the scoreboard |
| What is taken next, and when a step is done | [ROADMAP.md](ROADMAP.md) |
| How the engine is built: layers, the tick, why the rules below exist | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Lite and Standard, and what closes each | [docs/EDITIONS.md](docs/EDITIONS.md) |
| How speed is measured | [bench/KILNBENCH.md](bench/KILNBENCH.md) (any machine) and [bench/PROTOCOL.md](bench/PROTOCOL.md) (against another engine) |

`HANDOFF.md`, `docs/STATE.md` and `docs/history/` are the maintainers' working notes, mostly in Korean. You do not need them to contribute.

## Setup

| Need | Why | How |
|---|---|---|
| **Node 24 or newer** | Node runs the TypeScript directly; there is no build step | [nodejs.org](https://nodejs.org/) or your version manager |
| git | | |
| The physics backend (optional) | the rigid-body tests and examples; without it they are skipped | `npm ci --prefix backends/rapier` |
| Chrome or Edge (optional) | `look`, the browser tests, `scripts/images.ts`; without one the browser tests are skipped | installed normally, or `KILN_CHROME=/path/to/chrome` |
| Node 25.5 or newer (optional) | only `kiln desktop` and `tests/desktop.test.ts` | |

The core installs nothing: after `git clone`, `node src/cli.ts guide` already works.

Running as root in a container (Docker, a cloud machine)? Chrome refuses to start without `--no-sandbox`, which Kiln adds only when `CI` is set. Until that is fixed ([#39](https://github.com/SeoJunLee-code/kiln/issues/39)), run the tests with `CI=1`.

## Checks before a pull request

| When | Command | What it does |
|---|---|---|
| right after a change | `npm run test:affected` | only the test files the changed files reach (`scripts/repomap.ts`) |
| one test file | `node --test tests/NAME.test.ts` | |
| before pushing | `npm test` | everything, about a minute and a half on four cores |
| before pushing | `node scripts/hashes.ts --check` | every example run with its input, its final state hash against `examples/HASHES` |
| if you changed what is drawn | `node scripts/images.ts` | every pictured example against `tests/images/`; enforced on Linux CI only (pixels differ across machines) |
| if you changed `solve` | `node scripts/solveall.ts` | `solve` on every example, with states and time, for the pull request |
| if you changed speed or size | `node --min-semi-space-size=128 --max-semi-space-size=128 bench/kilnbench.ts` | KilnBench, before and after, on the same machine |

CI runs the tests and the hashes on Linux and Windows, compares pictures on Linux, and builds the demo page. macOS runners are few: a pull request runs there too when it touches what fails there alone (`scripts/cios.mjs`), and every one does, with the others it is merged with, before it is merged. All three workflows (`ci`, `images`, `demo`) must be green.

To find code without opening whole files: `node scripts/repomap.ts` (one line per file: lines, exports, imports) and `node scripts/repomap.ts --symbol NAME` (where a name is defined and used).

## Rules that keep the engine what it is

1. **A feature lands with its check.** A feature that can regress without a test, a hash, a reference image or a budget failing does not count ([docs/PARITY.md](docs/PARITY.md)). If your change moves a scoreboard row, change the row in the same pull request; `tests/parity.test.ts` holds the counts.
2. **No floats in the simulation.** Code under `src/` that changes world state uses the fixed-point helpers in `src/fx.ts`. Floats are fine for drawing (`web/`) and for reporting. Per-second amounts go through `tickShare`.
3. **No hidden nondeterminism.** No `Math.random`, clocks, or iteration over unordered data in the simulation. Use `world.rand()` and `world.query()` (ascending ids).
4. **No runtime dependencies in the core.** The engine runs from a fresh clone. An optional backend with a pinned version may live under `backends/`. If a dependency looks necessary, open an issue first.
5. **Node runs the TypeScript directly.** That means no `enum`, no constructor parameter properties, `import type` for types, and `.ts` in import paths.
6. **Errors are for machines first.** A new error gets a `K` code, a `file:line`, and a hint that says what to do. Report all errors you can find, not only the first.
7. **Output is compact.** CLI and MCP output is read by agents that pay per token. Prefer one short line to a paragraph.
8. **Bytes are budgeted.** A built game's engine is held to a size per edition (`tests/edition.test.ts`). A feature only some games need is a part that only those games ship.
9. **Do not claim what was not measured.** A performance or size claim needs a script in the repository that reproduces it, and says the machine it ran on.

### If an example hash changes

`examples/HASHES` records the final state hash of every example. If your change is meant to alter simulation results, run `node scripts/hashes.ts --write` and say in the pull request why each hash moved. If you did not expect a change, that is a bug to find.

### If a reference picture changes

Do not commit a picture made on your machine. Push, let the `images` workflow run, download its artifact (`gh run download RUN_ID -n images`), and put the pictures from there into `tests/images/`. Say in the pull request what changed in the picture and why.

## Tests

Tests live in `tests/` and use Node's built-in runner. A behaviour change needs a test that fails without it. Prefer testing through scenes and `run()` over testing internals. Where a number can be worked out by hand (where a ball stops, how far a body slides), work it out and write it in the test with how you got it.

## Pull requests

- **One topic per pull request.** A fix and a refactor are two.
- **Title**: the area and what is now true, as the commit log does: `solve: buttons a script makes later are tapped`.
- **Description**: fill in the template. It asks what changed and why, how you checked it (the commands and what they said), which scoreboard row moved, which hashes or pictures moved and why, and what you did not check.
- Draft pull requests are welcome for early feedback.
- This repository is public: no personal data, absolute paths, keys or tokens in commits, results or logs.
- Changes made with an AI agent are welcome under the same rules. You are responsible for what you submit; say in the description if an agent wrote it. (`CLAUDE.md` is for agents working on the engine; `kiln new` writes an `AGENTS.md` into a game folder for agents making a game.)

## What the bots do

Two small workflows help; neither runs your code.

- **triage** reports in its job log the folders your pull request touches (`area/...`), and notes if the template is empty, the engine changed without a test, or files that run in CI or at install time changed (`needs-maintainer`: read line by line, so slower).
- **gallery** checks a pull request that only adds your game to `gallery/entries/` with `node scripts/gallery.ts`; a maintainer then merges it. Neither bot writes to your pull request. See [`gallery/README.md`](gallery/README.md).

The first time you send a pull request from a fork, GitHub makes a maintainer approve CI's first run. That is a GitHub rule, not a judgement of your change. Where the project stands, and what outside people have done, is on the [progress page](https://seojunlee-code.github.io/kiln/progress/).

### For the maintainer

`node scripts/dashboard.ts` opens a page on your own computer (127.0.0.1 only, your `gh` login) that lists open pull requests, sorted by what needs you: approve a first-time fork's CI run, merge, or close. Merge asks for green CI unless you choose "merge anyway".

## How hard is an issue?

| Label | Size | What you need to know |
|---|---|---|
| `good first issue` | an afternoon or two; one or two files; the issue says how to reproduce and what done looks like | how to run the tests; the issue names the files |
| (no label) | a few days; may touch the simulation or a renderer, so hashes or pictures may move | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), the rules above |
| `engineering challenge` | an open problem in physics, rendering or search, listed in [ROADMAP.md](ROADMAP.md) with the condition that says it is solved | the field; say on the issue that you are taking it before you start |

## Reporting and proposing

Use the issue forms:

- **Bug**: a scene and an input (or a command) that shows it, what happened, what you expected. A scene is text, so paste it.
- **Feature**: what a game needs, which scoreboard row it moves, and the check that would hold it.
- **Benchmark result**: a KilnBench result (JSON) and what Node could not see about the machine.
- **Task**: work someone else can pick up without asking: the baseline today (pasted output and the commit), the commands that reproduce it, what is true when it is done, and the test command that fails before and passes after.
- **Test result**: something you ran by hand that CI cannot (a phone, a real gamepad, another browser, a person playing): what, where, and what happened.

Issues in English or Korean are both fine. Code, comments and commit messages are in English.

## License

By contributing you agree that your contribution is licensed under either the MIT license or the Apache License 2.0, at the user's option, as described in [LICENSE](LICENSE).
