# Parcel Sorter

Make the game Parcel Sorter, complete and pleasant to play.

## The game

- Parcels, 36 x 36 pixels, red, blue or green, come in from the top in the middle on a grey belt and go down at 90 pixels a second. The first comes at once, and another every 1.6 seconds.
- At y = 270 the belt meets the switch and splits in three: to the left, straight on and to the right. The switch is a yellow bar, 60 to 80 pixels long and at most 12 thick, that points the way it is set: Left, Down and Right set it, and at the start it points down.
- The way a parcel takes is that of the switch at the moment its middle reaches y = 270. To the side it then goes level at 90 pixels a second.
- The bins stand at the ends: red at the left edge of the view, blue at the bottom in the middle, green at the right edge, each 80 to 120 pixels wide and high. A parcel is gone when it reaches a bin.
- A parcel in the bin of its colour gives 1 point, and every tenth in a row without a mistake gives 5 more. One in another bin is a mistake: a magenta square, 20 pixels wide, is added at the top left. The third ends the game.
- After every ten parcels sorted right the belt is a tenth faster and the parcels come a tenth sooner, both for ever.
- The points are shown at the top right and on the end screen, which also says how many of each colour were sorted right.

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
