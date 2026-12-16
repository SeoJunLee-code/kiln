# What the tester found

- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): plays 2 and 3 (q2 shot-001000.png, q1 shot-001400.png): after moving the pointer to the top-left, the bottom-right and over Play/Random, Cell stayed -,- (or the last clicked cell) and no button changed look; Cell updates only on clicks.
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (fail): play 3 shot-003500.png/shot-004500.png (and play 2 shot-002900.png): pressing and dragging across about ten cells left the board empty, Alive 0; not even the start cell flipped.
- Check 13: Select `Glider`, press Escape, click the board. -> One cell flips; no glider.
  Tester (fail): play 5 shot-011000.png Glider still marked after Escape; shot-011300.png the board click stamped a full glider (Alive 5) instead of flipping one cell.
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (fail): play 6 shot-000600.png R did nothing (Alive 0); shot-002300.png two N presses left Generation 0; play 8 shot-001100.png C left 393 cells; minus/plus can't be sent by the play tool. Only Space worked.
