# Toppler

Make the game Toppler, complete and pleasant to play.

## The game

- The game is in 3D with real physics. On a dull table, 4 metres wide and deep, stands a tower of 12 blue blocks, each 0.9 x 0.3 x 0.3 metres: 6 layers of two blocks, each layer turned by a quarter against the one below. It stands still by itself until it is hit.
- The camera looks at the tower from 8 metres away and a little above. Left and Right take it around the tower at 60 degrees a second. The tower is always in the middle.
- The player throws orange balls, 0.4 metres across and heavy, from just below the camera. A click throws one towards the place in the picture that was clicked, at 18 metres a second. Another can be thrown after half a second.
- There are five balls. Those left are shown as orange discs, 24 pixels wide, at the top left.
- A block that has left the table and fallen more than one metre below its top counts: 10 points, shown at the top right, and is not counted again. When all 12 are down 50 points more are given for each ball that is left, and the game ends one second later.
- The game also ends three seconds after the last ball was thrown.
- Balls and blocks throw shadows, and blocks and balls that have fallen far below the table are gone.
- The end screen says the points, how many blocks fell, and the best points, kept when the game is closed.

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
