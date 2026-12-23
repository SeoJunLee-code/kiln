# Snake

Make the game Snake, complete and pleasant to play.

## The game

- The board is 20 cells wide and 12 high; a cell is 40 x 40 pixels. Its top left corner is at (80, 50). There is no colour of the list outside the board, except the score.
- The snake's head is yellow and the rest of its body is green. The food is red. Each fills at least 24 x 24 pixels of its cell and stays inside it.
- A new game starts with a snake of three cells, head included, in the middle of the board, moving to the right.
- The snake moves one cell every 8 steps (0.133 seconds). The arrow keys turn it. A key for the direction opposite to the one it moves in does nothing.
- There is always exactly one food on the board, on a free cell chosen at random. When the head reaches it, the snake becomes one cell longer and new food appears.
- The score is a row of blue squares above the board, between y = 10 and y = 40, one for each food eaten in this game, side by side with a gap so that they can be counted (at least the first 20).
- The game ends when the head runs into the edge of the board or into the body.
- P stops the game where it is, and P again lets it go on.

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
