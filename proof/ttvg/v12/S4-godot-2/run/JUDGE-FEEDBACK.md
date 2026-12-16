# What the tester found

- Check 1: Start it. -> An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning.
  Tester (fail): Play 1 shot-001900.png: no errors or warnings, but the board is cut off at the bottom (about 23 of 30 rows show) and the panel is cut off at the right, showing only 'Gen', 'Aliv', 'Cell', 'Spe' with no numbers. The ten buttons can't be seen, only a scrap of one 'G' button in the corner.
- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Play 2 shot-000800/001500: the value after 'Cell' is off-screen, and row 29 is below the visible area, so 39,29 can't be reached or shown. No full button can be hovered.
- Check 3: Click a cell; click it again. -> Alive, `Alive 1`; dead, `Alive 0`.
  Tester (unsure): Play 2 shot-001500.png: a click turns the cell green, but the Alive count is off-screen, so 'Alive 1' / 'Alive 0' can't be seen.
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (unsure): Play 3 shot-001900/003900: a drag over 10 cells, sent as sparse move events, lit only 4 cells at the move points, and the drag back cleared them except 2. It is unclear whether that is the game or my sparse moves.
- Check 5: Click `Blinker`, click the board, click the board again. -> The button is marked, three cells in a line appear with their first cell where clicked, the mark goes; the second click flips one cell only.
  Tester (fail): Plays 1-3: the Blinker button is outside the visible window and can't be clicked.
- Check 6: Click `Step` twice. -> The line turns upright and back. `Generation 2`.
  Tester (fail): Plays 1-3: the Step button is off-screen and the Generation number is cut off, so it can't be done or read.
- Check 7: Clear, stamp `Block`, click `Play`. -> Four cells; the running stops by itself with `Stable`.
  Tester (fail): The Block, Clear and Play buttons are off-screen, and the 'Stable' text would be in the cut-off panel area.
- Check 8: Clear, stamp `Glider` near the bottom-right corner, `Play` at speed 30. -> It moves diagonally, leaves by one edge and comes in on the opposite one. `Alive 5` throughout.
  Tester (fail): The Glider and Faster buttons are off-screen, the bottom rows of the board can't be seen, and the Alive count is cut off.
- Check 9: While it runs. -> The play button reads `Pause`; `Step` does nothing; clicking `Pause` stops the count.
  Tester (fail): The Play/Pause and Step buttons are off-screen, so their label and behaviour can't be seen.
- Check 10: `Slower` to the lowest and `Faster` to the highest. -> 1, 2, 5, 10, 30 and no further either way; the generations visibly run at that rate.
  Tester (fail): The Slower/Faster buttons are off-screen and the speed value is cut off after 'Spe' (play 1 shot-001900).
- Check 11: `Random`; note `Alive`; restart the program; `Random`. -> About 400 alive (300 to 500); the same number and picture both times.
  Tester (fail): Play 2 shot-003500: R fills the board, but the Alive count is cut off and the Random button is off-screen, so the number can't be checked.
- Check 12: Flip three cells, `Clear`, then `Undo` four times. -> The board before `Clear` comes back, then the three flips go one by one.
  Tester (fail): The Clear and Undo buttons are off-screen. Z after C restored a board (play 2 shot-008900), but the flips-by-button sequence can't be done.
- Check 13: Select `Glider`, press Escape, click the board. -> One cell flips; no glider.
  Tester (fail): The Glider button is off-screen, so it can't be selected.
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (unsure): Play 2: R, Space, C and Z visibly act on the board (shots 003500-008900), but the Generation, Alive and speed readouts are cut off, so the results of checks 6, 7 and 12 can't be confirmed.
