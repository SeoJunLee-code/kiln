# Curling (3D)

Make the game Curling, complete and pleasant to play, for one player. It is seen in 3D.

## The game

- The sheet is ice, 5 metres wide and 30 long, seen from behind the player and above. At its far end a house is painted flat on it: a blue ring around a white ring around a red spot, 3.6 metres across altogether; the middle of the red spot, the button, is 26 metres from where the stones start.
- The player has six stones, yellow, 0.3 metres across, and slides them one after another. Before a stone is sent Left and Right turn the aim, shown as a dull line on the ice, by up to 5 degrees to either side.
- Holding Space fills a power bar at the bottom of the screen, orange, up to 300 pixels long, in 1.5 seconds; letting go sends the stone, the faster the longer it was held. A tap leaves the stone well short of the house, a full bar sends it over the far end.
- While the stone slides, holding Left or Right bends its way a little to that side.
- Stones push each other when they meet, and slow down by the friction of the ice until they lie still. A stone that leaves the sheet at the sides or at the far end is taken away.
- The camera follows the stone that slides, so that the house can be seen when it gets there, and goes back for the next one when all lie still.
- When all six have been played, every stone that lies in the house counts: 3 points when its middle is on the red spot, 2 on the white ring and 1 on the blue ring. The end screen says the points.
- The stones that are left to play are shown as small yellow discs at the top left, and the points as they are now at the top right.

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
