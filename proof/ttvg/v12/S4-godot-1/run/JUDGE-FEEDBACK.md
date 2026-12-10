# What the tester found

- Check 1: Start it. -> An empty 40 by 30 board with lines, a panel with the ten buttons, `Generation 0`, `Alive 0`, speed 5. No error or warning.
  Tester (fail): Play 1 shot-002500.png: an empty board, Generation 0, Alive 0, Speed 5/s and no errors, but only 5 of the 10 buttons show (Step, Random, Faster, Blinker, Block are cut off at the right) and the board's bottom rows 26-29 are below the screen.
- Check 2: Move the pointer over the board and over a button. -> `Cell C,R` follows it, 0,0 at the top left and 39,29 at the bottom right; the button looks different under the pointer.
  Tester (fail): Play 2 shot-001100.png shows Cell 0,0 at the top left and play 5 shot-000500.png shows Slower lighter under the pointer, but the bottom-right corner shown is Cell 39,25 (play 2 shot-001400.png), so 39,29 cannot be reached.
- Check 5: Click `Blinker`, click the board, click the board again. -> The button is marked, three cells in a line appear with their first cell where clicked, the mark goes; the second click flips one cell only.
  Tester (fail): The Blinker button is outside the 960x540 view (play 1 shot-002500.png) and Tab never brought it into view (play 5), so it cannot be clicked.
- Check 6: Click `Step` twice. -> The line turns upright and back. `Generation 2`.
  Tester (fail): The Step button is off screen. Pressing N did turn a hand-drawn line upright and back to Generation 2 (play 3 shot-003400/003800.png), but the button itself cannot be clicked.
- Check 7: Clear, stamp `Block`, click `Play`. -> Four cells; the running stops by itself with `Stable`.
  Tester (fail): The Block button is off screen so no Block can be stamped. A hand-drawn block with Play did stop by itself with Stable (play 3 shot-006200.png).
- Check 10: `Slower` to the lowest and `Faster` to the highest. -> 1, 2, 5, 10, 30 and no further either way; the generations visibly run at that rate.
  Tester (fail): The Faster button is off screen. With keys the speed went 5,2,1 and stopped at 1, and Equal went up to 30 and stopped there, at visibly matching rates (play 4 glider shots), but the Faster button cannot be clicked.
- Check 14: Repeat checks 6, 7 and 12 with Space, N, C, R, minus, plus and Z only. -> The same results.
  Tester (fail): Play 3: five Plus presses left Speed at 1/s (shot-007500 to 008300.png). Space, N, C, R, Minus and Z all worked (plays 3 and 5).
