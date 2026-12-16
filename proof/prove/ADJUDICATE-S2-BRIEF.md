# Brief: independent adjudication of the S2 disputes

You rule on screen-check rows where two judges of the same game disagree. You did not build the games and did not write
either judge's checks; keep it that way.

**Read**: `proof/compare/sealed/S2.md` (the spec; its "Screen pass checks" table is what each row means),
`proof/prove/DISPUTES-S2.md` (the disputed rows, each side's claim cut short), the full claims in
`proof/ttvg/pilot/S2-N.json` (`checks[row].why`, judge A = the pilot judge) and `proof/prove/results/S2-N/verdict.json`
(`rows[].why`, judge B = the engine), and `proof/prove/ADJUDICATION-S1.md` (an earlier ruling, for the form).
**Do not open**: any game source (`proof/compare/runs-2026-12-03/S2-*/game/*.ts`, `*.kiln`), any file in
`proof/prove/checks/`, `src/prove.ts`. Look at the games only through pictures.

**Evidence**: judge B's play for row n is `rows[].evidence.segments` in its verdict.json: per scene, the scene file, the
engine input (`TICK ACTION down|up`), and the tick it ends at. Re-draw any moment of it with
`node src/cli.ts look proof/compare/runs-2026-12-03/S2-N/game/SCENE --input FILE --tick T --size 960x540 --out PIC.png`
(write the segment's `input` to FILE; `node src/cli.ts look --help` for more), then view the PNG. You may write your own
inputs too (e.g. drive to a place and wait) and measure pixels with small scripts. Judge A's pictures are not kept;
its claims say which moment it saw, so reproduce that kind of moment yourself. Run `export PATH=/opt/node24/bin:$PATH` first.
Keep pictures under your scratchpad, not in the repo.

**Ruling per row**: A (the pilot judge is right), B (the engine is right), or "neither / unclear" with why. Decide what a
person watching the screen would see, read against the spec's row text, not against either judge's wording. When a judge
failed a row because *it* could not do something (could not drive somewhere, could not finish), say whether the game
allows it, with a play that shows it if you can make one.

**Write** your rulings to the file named in your task (a table like ADJUDICATION-S1.md: game, row, A, B, ruling,
decisive evidence with picture names and ticks; then a short paragraph per row). Report back the table and, for each row
ruled A, one sentence on the *shape* of judge B's mistake (what kind of game moment it misread), without game numbers,
colours or names beyond what the spec says.
