# What the tester found

- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Play 2 shots 000700/001100/001500 and play 3 shots 000800/003000: after moving the pointer to cell 0,0, cell 39,29 and onto the Step/Play buttons, Cell still read '-' and no button changed look; the readout only changed on clicks.
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (fail): Play 2 shot-003700/004600 and play 3 shot-005000 (slow drag with 21 moves): only the cell under the mousedown flipped (Alive 1), none of the cells passed over were painted. Tried twice.
- Check 13: Select `Glider`, press Escape, click the board. -> One cell flips; no glider.
  Tester (fail): Play 5 shot-005400: Glider still marked after Escape; shot-005900: the click stamped a full glider (Alive 5). Play 7 shot-011300: Glider still marked after Escape held 300 ms. Tried twice.
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (fail): Play 7: N twice did nothing (shot-001000/001400, Generation 0); C did not clear (shot-001800, 007500); Z started/stopped the run instead of undoing (shot-008000 to 009500); R gave an empty board. Minus/plus could not be pressed with the tool.
