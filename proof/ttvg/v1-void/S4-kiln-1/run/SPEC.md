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
