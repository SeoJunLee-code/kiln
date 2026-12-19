You are an independent tester. Someone else built a small game from the spec below. You did not build it, you cannot see its source, and nobody will answer questions. Your job is to play it and decide, for each screen pass check, whether it holds.

## How you play

You have one command, which starts the game fresh each time, plays a timeline of key presses and mouse clicks you write, and saves pictures of the screen at the times you ask:

    node play.mjs --plan PLAN.json --out DIR

Write PLAN.json (inside /tmp/claude-0/s/224732017108/scratchpad/pilot/S4-B-pilot/judge) like this, times in milliseconds from the moment the game is shown:

    {"end": 6000, "shots": [0, 1500, 3000, 5900],
     "events": [{"t": 500, "press": "Enter", "ms": 100},
                {"t": 900, "down": "Space"}, {"t": 2000, "up": "Space"},
                {"t": 2500, "click": [320, 200]}, {"t": 2600, "move": [100, 100]},
                {"t": 3000, "mousedown": [100, 100]}, {"t": 3100, "move": [200, 100]}, {"t": 3200, "mouseup": [200, 100]}]}

Keys: Space, Enter, Escape, Tab, Shift, ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Minus, Equal, Plus (Shift and Equal), A-Z, 0-9. The view is 960x540 pixels; mouse points are in those pixels. Moves between a mousedown and its mouseup drag with the left button held. Lines the machine prints for any game (no GPU, no sound card) are already left out. At most 40 shots and 180000 ms per play. The command prints the picture files and any errors or warnings the game printed; open the pictures with Read. Every play starts the game from the beginning, so a check that needs several steps is one plan. Play as many times as you need; each play costs time, so plan each one to answer several checks when you can.

## A faster way to play this game

This game's engine can also play a plan without the clock:

    node trial.mjs --plan PLAN.json --out DIR

It takes the same PLAN.json as the play box and plays it the way the game's page does, but as fast as the machine goes (a 3-minute plan takes seconds). The pictures are drawn by the game's own page at the same moments. For each shot it also prints one line: the text on the screen, the colour that covers most of it, and a state hash. It adds three things to a plan:

- `"every": 500` prints such a line every 500 ms, without a picture (`end` may be up to 600000 here, `every` at most 600 lines).
- A `seek` event asks the engine to find a play from that moment until a text shows, dropping plays where another text shows on the way: `{"t": 1200, "seek": {"see": "Distance (\\d+) m", "least": 1000, "avoid": "Run over", "keys": ["Space"]}}`. `see` and `avoid` are regular expressions matched against each line of text on the screen; with `least`, the number caught by the group in `see` must be at least that. The engine tries plays of those keys, each held or not in steps of 250 ms (`"step"`), up to 120000 ms (`"within"`). Times after a seek count from the moment it found, so you can go on from there (press P, take shots). It prints whether it found one.
- DIR/plan.json is the play it made with every key spelled out: give it to the play box to watch the same play in real time.

Use whichever you like. Everything you decide still rests on what you saw in the pictures and the lines.

## The spec the game was built from

# Life board

A written spec for one small program with a 2D board. Build it from this text alone.
Nobody will answer questions.

## The program

1. A board of 40 columns by 30 rows of square cells fills most of the screen. A cell is
   alive or dead, and the two are drawn in clearly different colours. Thin lines separate
   the cells.
2. The rule, applied to every cell at once: a live cell with two or three live neighbours
   stays alive; a dead cell with exactly three becomes alive; every other cell is dead in
   the next generation. Neighbours are the eight cells around. The board wraps: the
   left edge is next to the right, the top next to the bottom.
3. Clicking a cell with the left mouse button flips it. Holding the button and dragging
   paints every cell passed over to the state the first cell was flipped to.
4. A panel beside or below the board holds these controls, each a button with its name on
   it that reacts to a click and looks different while the pointer is over it:
   - `Play` starts the generations running; while they run the same button reads `Pause`
     and stops them.
   - `Step` advances one generation, only while paused.
   - `Clear` kills every cell, sets the generation to 0 and pauses.
   - `Random` fills the board with about a third of the cells alive. It gives the same
     board the first time after every start of the program.
   - `Slower` and `Faster` change the speed between 1, 2, 5, 10 and 30 generations per
     second. The panel shows the current speed. It starts at 5.
   - `Undo` takes back the last change made by hand or by `Clear`, `Random` or a stamp,
     up to twenty changes back. It does not take back generations.
5. Three pattern buttons, `Glider`, `Blinker` and `Block`. Clicking one selects it (the
   button stays marked) and the next click on the board stamps that pattern with its
   top-left at the clicked cell; the selection then ends. Pressing Escape drops a
   selection without stamping.
6. The panel shows, always up to date: `Generation N`, `Alive N` (live cells now), and
   the column and row under the pointer while it is over the board, as `Cell C,R`,
   counted from 0 at the top left.
7. Keys do the same as the buttons: Space is Play/Pause, N is Step, C is Clear, R is
   Random, the minus and plus keys are Slower and Faster, Z is Undo.
8. When a generation is the same as the one before it, the running stops by itself and
   the panel shows `Stable`. The word goes away at the next change.
9. The program opens paused on an empty board at generation 0.

## What "done" means

- Every file is inside the folder `game/`.
- It starts in the engine's ordinary way of running a game, with no error and no warning.
- Everything under "The program" holds for a person with a mouse and a keyboard. Check as
  much of that as the engine lets you check without a person.

When done, list the files and say how it is started.

## The checks

## Screen pass checks

| # | Do | See |
|---|---|---|
| 1 | Start it. | An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning. |
| 2 | Move the pointer over the board and over a button. | `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer. |
| 3 | Click a cell; click it again. | Alive, `Alive 1`; dead, `Alive 0`. |
| 4 | Drag across ten dead cells; drag back over them starting on a live one. | Ten alive; then dead again. |
| 5 | Click `Blinker`, click the board, click the board again. | The button is marked, three cells in a line appear with their first cell where clicked, the mark goes; the second click flips one cell only. |
| 6 | Click `Step` twice. | The line turns upright and back. `Generation 2`. |
| 7 | Clear, stamp `Block`, click `Play`. | Four cells; the running stops by itself with `Stable`. |
| 8 | Clear, stamp `Glider` near the bottom-right corner, `Play` at speed 30. | It moves diagonally, leaves by one edge and comes in on the opposite one. `Alive 5` throughout. |
| 9 | While it runs. | The play button reads `Pause`; `Step` does nothing; clicking `Pause` stops the count. |
| 10 | `Slower` to the lowest and `Faster` to the highest. | 1, 2, 5, 10, 30 and no further either way; the generations visibly run at that rate. |
| 11 | `Random`; note `Alive`; restart the program; `Random`. | About 400 alive (300 to 500); the same number and picture both times. |
| 12 | Flip three cells, `Clear`, then `Undo` four times. | The board before `Clear` comes back, then the three flips go one by one. |
| 13 | Select `Glider`, press Escape, click the board. | One cell flips; no glider. |
| 14 | Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. | The same results. |

A game passes when all fourteen hold.

## Rules

- Judge only what you see in the pictures and the printed errors and warnings. A check holds only if you saw it hold. If you could not get the game to show it after a fair try, the answer is `unsure`, not `pass`.
- "No error or warning" in a check means the play box printed none.
- Where a check asks a person to try several times (for example ten tries to get past a point), try that many times in plans, and say how many you tried.
- Do not guess the engine or how the game was made; it does not matter.

## Work in a few large steps

Each step you take (each tool call and each reply) costs time, so judge in a few large steps rather than many small ones:

1. Read all the checks first. Then write every plan you need in one file: a JSON list of plans, `[{"end": ..., "shots": [...], "events": [...]}, {...}, ...]`. Try to cover all the checks in this first list.
2. Play the whole list in one call: `node play.mjs --plan PLANS.json --out DIR`. Plan 1 plays into DIR/1, plan 2 into DIR/2, and so on; the output prints each play under its own `== play N` line. The faster command, `node trial.mjs --plan PLANS.json --out DIR`, takes the same list the same way. A shell call stops after 2 minutes unless you give it a longer timeout (up to 10 minutes, 600000 ms); the play box plays in real time, so give a long list a timeout above its plans' total length.
3. When a play has several pictures, they also come as contact sheets, DIR/N/sheet-1.png, sheet-2.png, ...: up to nine shots each at half size, left to right then top to bottom, in the order the printed line `sheet-K.png: row 1: t=..., t=...; row 2: ...` gives. Open the sheets; open a single full-size shot only when you need its detail. You can open several files in one step.
4. Write the answers you have decided in one file, `/tmp/claude-0/s/224732017108/scratchpad/pilot/S4-B-pilot/judge/answers/all.json`, with the Write tool: `{"1": {"v": "pass", "why": "play 2, sheet-1 t=3000: the score went from 0 to 1"}, "2": {...}}`. The run can be stopped at its time limit before your final answer, and this file keeps what you decided. When you decide more, write the whole file again with all the answers so far.
5. If some checks are still open, write one more list of plans for those checks only, and repeat.

## Your answer

End with one JSON object and nothing after it:

    {"checks": {"1": {"v": "pass", "why": "shot-000000.png of play 1: title, Best 0, Press Enter; no errors"}, "2": {"v": "fail", "why": "..."}, ...}, "plays": N}

`v` is `pass`, `fail` or `unsure`. `why` names the play and picture you rely on and what it showed, in one or two sentences.