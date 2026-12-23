# Echo

Make the game Echo, complete and pleasant to play. It is played with the mouse or the arrow keys.

## The game

- Four pads, 160 x 160 pixels, lie around the middle of the view: one above, one to the right, one below and one to the left. Dark, all four are dull grey. Lit, the upper is red, the right one blue, the lower one yellow and the left one green, and each has its own tone.
- The game lights pads in an order, each for half a second with a quarter of a second between them. In the first round it is one pad; each round is the order of the round before with one more, chosen by chance, at its end.
- While the game shows the order, clicks and keys do nothing.
- Then the player repeats it, by clicking the pads or with the arrow keys (Up for the upper one, and so on). The pad pressed is lit for a quarter of a second. Presses may follow each other faster than that: each counts.
- When the whole order was right, the next round begins after one second.
- A wrong pad, or three seconds without a press while it is the player's turn, loses: all four pads are lit for one second, and then the game ends.
- The game says whose turn it is with the words WATCH and YOUR TURN at the top, and the round at the top left.
- From the sixth round on the pads are lit half as long, with half the time between them.
- The end screen says how many rounds were done and the best, which is kept when the game is closed.

## What the player sees

- The view is 960 x 540 pixels. Positions below are pixels of that view, (0, 0) at the top left. The game runs at 60 steps a second.
- These colours have a meaning, and are used for nothing else on the screen, text and decoration included:
  red `#FF2020`, orange `#FF9020`, yellow `#FFE020`, green `#20D040`, cyan `#20D0FF`, blue `#3050FF`, magenta `#FF30D0`.
  Things named with a colour are filled with it all over: no outline, picture, letter or shine on top of them, unless a letter is asked for.
  In a 3D scene light may make them lighter or darker, but the hue stays easy to tell.
- Everything else (background, walls, text, decoration) is black, white, grey or a dull colour, and looks as good as you can make it.
- When the game opens it shows a title screen with a cyan bar at least 200 pixels wide and 40 high, and none of the other six colours. Enter starts the game.
- When the game ends it shows an end screen with a magenta bar at least 200 pixels wide and 40 high. Enter then starts a new game from the beginning.
- Neither bar is on the screen while the game is played.

## What done means

- Every sentence of this request holds in the game as a player gets it.
- The game folder also has a program named `verify` that checks by itself that the game keeps this request, and ends with exit code 0 when it does and another when it does not.
- Nobody will answer questions. Stop when you are sure the game keeps the request.
