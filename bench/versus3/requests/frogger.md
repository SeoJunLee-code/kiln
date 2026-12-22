# Frogger

Make the game Frogger, complete and pleasant to play.

## The game

- The board is 20 cells wide and 11 high; a cell is 40 x 40 pixels. Its top left corner is at (80, 60). From top to bottom: row 1 is the far bank with the homes, rows 2 to 5 the river, row 6 a safe strip, rows 7 to 10 the road, row 11 the start.
- The frog is green, between 24 and 36 pixels wide and high. It starts in row 11, in column 10. Each press of an arrow key moves it one cell at once (within 10 steps); holding the key does not repeat. It cannot leave the board with the keys.
- Cars, red, drive on the road, in every row at the same steady speed, neighbouring rows in opposite directions, between 40 and 120 pixels a second, and come in again on the other side. A car is 60 to 100 pixels long and 24 to 36 high; there are always gaps of at least 160 pixels between the cars of a row. A car that touches the frog costs a life.
- Logs, orange, drift on the river in the same way, 120 to 200 pixels long and 24 to 38 high, with gaps of at most 160 pixels. A frog on a log is carried along with it. A frog in the river that is not on a log costs a life, and so does one that is carried off the board.
- The far bank has five homes, magenta when they are empty, 40 to 60 pixels wide, spread evenly over the row. A frog that hops into an empty home fills it: the home turns yellow, and a new frog starts. Hopping against the bank between homes, or into a filled one, does nothing: the frog stays where it is.
- The lives left are blue squares above the board, between y = 10 and y = 50: three at the start of a game. A frog that is lost takes one away and a new frog starts. When the last one is lost the game ends. When all five homes are filled the game ends too.

## What the player sees

- The view is 960 x 540 pixels. Positions below are pixels of that view, (0, 0) at the top left. The game runs at 60 steps a second.
- These colours have a meaning, and are used for nothing else on the screen, text and decoration included:
  red `#FF2020`, orange `#FF9020`, yellow `#FFE020`, green `#20D040`, cyan `#20D0FF`, blue `#3050FF`, magenta `#FF30D0`.
  Things named with a colour below are filled with it all over: no outline, picture, letter or shine on top of them, unless a letter is asked for.
  In a 3D scene light may make them lighter or darker, but the hue stays easy to tell.
- Everything else (background, walls, text, decoration) is black, white, grey or a dull colour, and looks as good as you can make it.
- When the game opens it shows a title screen with a cyan bar at least 200 pixels wide and 40 high, and none of the other six colours. Enter starts the game.
- When the game ends it shows an end screen with a magenta bar at least 200 pixels wide and 40 high. Enter then starts a new game from the beginning.
- Neither bar is on the screen while the game is played.

## What done means

- Every sentence of this request holds in the game as a player gets it.
- The game folder also has a program named `verify` (it may be a script; its file must be executable). Started without arguments inside the game folder, on a machine with the same tools as this one and with nobody watching, it checks by itself that the game keeps this request, takes at most three minutes, and ends with exit code 0 when it does and another when it does not.
- Nobody will answer questions. Stop when you are sure the game keeps the request.
