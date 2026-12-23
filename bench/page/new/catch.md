# Rain Catcher

Make the game Rain Catcher, complete and pleasant to play.

## The game

- The basket is a yellow bar, 100 x 20 pixels, its upper side at y = 480. Left and Right move it at 480 pixels a second. It cannot leave the view. It starts in the middle.
- Things fall straight down from above the view, one at a time to begin with a new one every second, at places chosen by chance but always whole inside the view: drops, blue discs 24 pixels wide, and stones, red squares 28 pixels wide. About one in four is a stone, and never two stones one after the other.
- They fall at 200 pixels a second. Every 10 seconds of play makes what comes from then on fall 40 pixels a second faster, up to 480.
- A drop that touches the basket is caught: it is gone, and gives 1 point; the fifth drop caught in a row and each one after it give 2 points. A drop that leaves the view at the bottom breaks the row and costs nothing else.
- A stone that touches the basket costs one of three lives, breaks the row, and is gone. For one second after it the basket blinks (there and not there by turns, at least three times) and no stone can hurt it.
- The lives are green discs, 20 pixels wide, at the top left. With the last one lost the game ends.
- The points are shown at the top right, the row of drops at the top in the middle as x5, only when it is 2 or more.
- The end screen says the points and how many drops were caught.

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
