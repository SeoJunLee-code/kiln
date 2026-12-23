# Mine Field

Make the game Mine Field, complete and pleasant to play. It is played with the mouse.

## The game

- The field has 10 columns and 8 rows of cells, 48 x 48 pixels each, its top left corner at (240, 120). There are 12 mines in it, at other places in every game.
- A cell that is still closed is a light grey square. A click on it opens it. An open cell is dark and shows how many of its eight neighbours are mines, or nothing when none is.
- The first cell opened in a game is never a mine and has no mine beside it.
- Opening a cell with no mine beside it opens all its neighbours too, and theirs in the same way.
- While the key F is held, a click on a closed cell puts a flag on it, and on a flagged cell takes it away. A flag is an orange square, 16 to 28 pixels wide, in the middle of its cell. A click without F on a flagged cell does nothing. An opened cell never has a flag.
- At the top left the number of mines less the number of flags is shown, at the top right the seconds since the first cell was opened.
- Opening a mine loses: every mine is shown as a red disc in its cell, 20 to 36 pixels wide, for one and a half seconds with nothing else to be opened, and then the game ends. The end screen says that the player lost.
- When every cell without a mine is open the game is won, whatever is flagged: it ends, and the end screen says so and says the seconds it took.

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
