# What the tester found

- Check 1: Start it. -> An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning.
  Tester (unsure): no answer for this check
- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (unsure): no answer for this check
- Check 3: Click a cell; click it again. -> Alive, `Alive 1`; dead, `Alive 0`.
  Tester (unsure): no answer for this check
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (unsure): no answer for this check
- Check 5: Click `Blinker`, click the board, click the board again. -> The button is marked, three cells in a line appear with their first cell where clicked, the mark goes; the second click flips one cell only.
  Tester (unsure): no answer for this check
- Check 6: Click `Step` twice. -> The line turns upright and back. `Generation 2`.
  Tester (unsure): no answer for this check
- Check 7: Clear, stamp `Block`, click `Play`. -> Four cells; the running stops by itself with `Stable`.
  Tester (unsure): no answer for this check
- Check 8: Clear, stamp `Glider` near the bottom-right corner, `Play` at speed 30. -> It moves diagonally, leaves by one edge and comes in on the opposite one. `Alive 5` throughout.
  Tester (unsure): no answer for this check
- Check 9: While it runs. -> The play button reads `Pause`; `Step` does nothing; clicking `Pause` stops the count.
  Tester (unsure): no answer for this check
- Check 10: `Slower` to the lowest and `Faster` to the highest. -> 1, 2, 5, 10, 30 and no further either way; the generations visibly run at that rate.
  Tester (unsure): no answer for this check
- Check 11: `Random`; note `Alive`; restart the program; `Random`. -> About 400 alive (300 to 500); the same number and picture both times.
  Tester (unsure): no answer for this check
- Check 12: Flip three cells, `Clear`, then `Undo` four times. -> The board before `Clear` comes back, then the three flips go one by one.
  Tester (unsure): no answer for this check
- Check 13: Select `Glider`, press Escape, click the board. -> One cell flips; no glider.
  Tester (unsure): no answer for this check
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (unsure): no answer for this check
