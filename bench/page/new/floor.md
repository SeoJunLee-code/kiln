# Falling Floor

Make the game Falling Floor, complete and pleasant to play.

## The game

- The game is in 3D, seen from above at a slant so that the whole floor is in the view. The floor is 9 x 9 square tiles, dull grey, 1 metre each with small gaps, 0.3 metres thick, hanging over a deep dark hole.
- The player is a green ball, 0.7 metres across, that begins on the middle tile. The arrow keys move it at 4 metres a second (Up away from the viewer), also slantwise, then no faster.
- A tile that the ball's middle has come onto turns orange, and one second after that it falls down into the hole and is gone. The tile the game begins on waits until the ball has left it, or three seconds have gone by.
- Space makes the ball jump: it is in the air for 0.7 seconds, 1 metre high at the most, and goes on moving as the keys say. It does not touch tiles while it is in the air. It cannot jump in the air.
- A yellow cube, 0.5 metres wide, lies on one of the grey tiles, chosen by chance and never that of the ball. Touching it gives 1 point and it comes again on another grey tile. When its tile turns orange it moves to another grey tile. While it is taken, every hole that is not next to the ball is filled again with a grey tile.
- Where there is no tile the ball falls down into the hole, and so it does over the edge of the floor. When it is 5 metres deep, the game ends. While it falls keys do nothing.
- The points are shown at the top left and the seconds played, with one decimal, at the top right. The end screen says both, and the best points, kept when the game is closed.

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
