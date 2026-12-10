# What the tester found

- Check 1: Start it. -> An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning.
  Tester (fail): Play 1 shot-001000.png shows the right screen (empty 40x30 board with lines, ten buttons, Generation 0, Alive 0, Speed 5/s), but every play printed 'WARNING: Could not set V-Sync mode...'.
- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Play 2 shot-000800 shows Cell 39,29 at bottom right and shot-001200 shows the hovered Play button lighter. But with the pointer on the top part of the top-left cell (play 5 shot-000200, pointer at 26,22; play 3 shot-000400) no Cell reading appears; 0,0 only shows lower down (play 4 shot-000500, y=30).
- Check 3: Click a cell; click it again. -> Alive, `Alive 1`; dead, `Alive 0`.
  Tester (fail): The counts are right (play 2 shot-001600 Alive 1, shot-002000 Alive 0), but the cell that flips is not the one clicked: in play 5 shot-002300 a click on the centre of cell 20,10 flipped 20,9, and a click on the top row (play 5; play 3 shot-001500) flipped nothing.
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (unsure): The play tool only offers click and move and cannot hold the mouse button; a test in play 'ot' with moves during a click painted only one cell, so dragging could not be tried.
- Check 5: Click `Blinker`, click the board, click the board again. -> The button is marked, three cells in a line appear with their first cell where clicked, the mark goes; the second click flips one cell only.
  Tester (fail): Play 2 shots 005000/005500/006000: Blinker is marked, three cells in a line appear, the mark goes and the second click flips one cell. But the line's first cell is one row above the clicked cell (clicked at 183,261, which is drawn row 15; the line appeared on row 14).
