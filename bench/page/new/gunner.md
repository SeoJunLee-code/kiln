# Hill Gunner

Make the game Hill Gunner, complete and pleasant to play.

## The game

- A gun stands at the left on the ground, which is flat and grey with its upper side at y = 480: a green disc 40 pixels wide whose middle is at (80, 480) with a dull barrel. Up and Down turn the barrel between 10 and 80 degrees above the ground, 45 degrees a second; it starts at 45. The angle is shown in whole degrees at the top left, as 45°.
- Holding Space loads the gun: an orange bar at the bottom of the view, below y = 495, grows from nothing to 300 pixels in one and a half seconds and then stays full. Letting go fires a shell with a speed from 200 pixels a second (empty) to 700 (full), as the bar says.
- A shell is a yellow disc 12 pixels wide. It starts at the middle of the gun, is pulled down with 300 pixels per second for each second, and pushed sideways by the wind. Only one is in the air: while it flies nothing can be loaded, but the barrel can be turned.
- The wind is another one for each target, from -60 to 60 pixels per second for each second, a whole number of tens. It is shown at the top in the middle by an arrow, cyan, that points the way it blows and is 2 pixels long for each unit of its strength; without wind there is no arrow.
- The target is a red box, 50 x 50 pixels, standing on the ground, at another place each time, its left side between x = 400 and x = 880.
- A shell that touches the target hits it: a new target and a new wind come at once, and the points grow by 100, and by 50 more when it was the first shell at that target. A shell that touches the ground or leaves the view at the sides is gone. One that leaves it at the top comes back.
- There are ten shells for a game. Those left are shown as yellow squares, 10 pixels wide, in a row at the top right below y = 30, the points right above them. The game ends when the last shell has come down.
- The end screen says the points and how many targets were hit.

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
