# What the tester found

- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Plays 2, 3 and 8 (r2/shot-000500, r2/shot-000800, r2/shot-001100, r8/shot-001200, r8/shot-001600): after moving the pointer to the top-left cell, the bottom-right cell and over Play/Step/Faster, Cell stays '-,-' (or the last clicked cell) and no button changes look; the cell readout only updates on click.
- Check 4: Drag across ten dead cells; drag back over them starting on a live one. -> Ten alive; then dead again.
  Tester (unsure): The play box offers no mouse-button hold; a click with a 400 ms hold plus moves (play 2, r2/shot-002600) flipped only the first cell, so painting could not be tested.
- Check 13: Select `Glider`, press Escape, click the board. -> One cell flips; no glider.
  Tester (fail): Play 5 r5/shot-004300 and play 7 r7/shot-005900: after Escape (100 ms and 300 ms presses) the Glider button stays marked; the next board click stamps a full glider (r5/shot-004700, r7/shot-006400, Alive 5).
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (fail): Play 7: N does nothing (r7/shot-001300, Generation 0); Z starts the run instead of undoing (r7/shot-002000, Pause, Generation 2); C does not clear (r7/shot-002700); R clears the board instead of filling it at random (r7/shot-003400). The play box has no minus or plus key, so those were not tested.
