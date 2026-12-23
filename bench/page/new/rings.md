# Ring Pilot (3D)

Make the game Ring Pilot, complete and pleasant to play. It is seen in 3D from behind the plane.

## The game

- A small plane, green, flies forward over a wide dull landscape with hills or trees, by itself, at 20 metres a second. The camera follows it from behind and a little above and turns with it; the plane is always whole in the view, 40 to 160 pixels wide.
- Left and Right turn its course by 60 degrees a second, and it leans to that side while it does. Up makes it climb and Down sink, at 8 metres a second. It cannot get lower than 2 metres above the ground nor higher than 40.
- Eight rings, each standing upright with a hole of 8 metres across, are laid out as a course that can be flown. The next one is orange, all others are grey.
- Flying through the hole of the next ring makes it grey, and the one after it is then the next. Flying past it does nothing: the plane has to come round again. Flying through another ring does nothing.
- A yellow arrow, 30 to 80 pixels long, at the top of the screen in the middle, always points to the side the next ring is on, as seen from the plane: straight up when it is ahead.
- Touching the rim of any ring makes the plane lose 2 seconds: they are added to its time, and a red frame round the screen is shown for half a second.
- The time is shown at the top left in seconds with one decimal, the rings done at the top right as 3/8.
- After the eighth ring the game ends, and the end screen says the time and the best time, which is kept when the game is closed.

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
