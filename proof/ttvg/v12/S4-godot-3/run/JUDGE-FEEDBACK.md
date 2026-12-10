# What the tester found

- Check 1: Start it. -> An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning.
  Tester (fail): Play 1 shot-001500.png: empty board, Generation 0, Alive 0, Speed 5/s and no errors, but only rows 0-25 of the 30 rows are in view, and the button names are cut off at the right edge ('Pla', 'Ste', 'Cle', 'Rand'...), so the full board and the ten labelled buttons are not shown.
- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Play 2: shot-000700 shows Cell 0,0 at the top left and shot-001500 shows the Play button lighter under the pointer, but the lowest visible bottom-right cell reads Cell 39,25 (shot-001100). Rows 26-29 are off screen, so 39,29 could not be reached.
