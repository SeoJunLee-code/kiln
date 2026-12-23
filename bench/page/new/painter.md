# Floor Painter

Make the game Floor Painter, complete and pleasant to play.

## The game

- The floor is a board of 12 columns and 8 rows of cells, 50 x 50 pixels each, its top left corner at (180, 90). Each cell is a wall, light grey, or floor, black or dark until it is painted, then orange. All cells at the edge of the board are walls.
- The roller is a green disc, 36 pixels wide, in the middle of a cell. An arrow key sends it that way, and it rolls, one cell in 3 steps, until a wall stops it. It paints every cell it is on, the one it starts on too. While it rolls keys do nothing.
- There are three floors, one after another. In each every floor cell can be painted, whatever has been done before, and the roller starts in the top left cell inside the walls. The first floor has at least 4 walls inside, the others at least 8 each, and no two are alike.
- When the last cell of a floor is painted, the words FLOOR DONE are shown for one second, and then the next floor comes; after the third the game ends.
- At the top left the floor is shown as 1/3. At the top in the middle is how much of it is painted in per cent, a whole number that is 100% only when all is. At the top right is the number of rolls in all three floors together. A key that moves nothing is no roll.
- R begins the floor again as it was at its start; the rolls made on it do not count then.
- The end screen says the rolls and the fewest of all games ended, which is kept when the game is closed.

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
