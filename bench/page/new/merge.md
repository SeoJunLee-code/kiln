# Merge

Make the game Merge, complete and pleasant to play.

## The game

- The board has 4 x 4 cells, 100 x 100 pixels each with gaps of 10 pixels between them, in the middle of the view. Tiles with numbers lie in the cells; a game begins with two tiles.
- An arrow key moves every tile that way as far as it goes. Two tiles with the same number that meet become one with their sum. A tile that has just been made in this move does not join again in it. Of three equal ones in a row the two nearest the side they move to are joined.
- After every move in which something moved a new tile appears in an empty cell: a 2, or one time in ten a 4. When nothing can move that way, nothing happens and no tile appears.
- A tile of 2 is dull grey; each number has its own colour. Of the colours with a meaning these are used: 16 is orange, 64 is red, 256 is yellow, 1024 is green. All 100 x 100 pixels of a tile are its colour but for the number.
- The tiles glide to their places in 8 steps. A key pressed meanwhile is not lost: it is done when they have arrived.
- The score grows by the number of every tile that is made by joining. It is shown at the top left, and the best score, kept when the game is closed, at the top right.
- U takes back the last move with its points, one time after each move. After it the board is exactly as it was before.
- When no move is possible the game ends. When a tile of 2048 is made, YOU WIN is shown once over the board until a key is pressed, and the game goes on.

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
