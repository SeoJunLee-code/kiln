# Pinball

Make a pinball table in 2D for one player, complete and pleasant to play.

## The game

- The table is seen from above, higher than wide or the other way round as you like, all of it in view. The ball is yellow and round, 14 to 24 pixels across. There is one ball at a time.
- The ball moves by physics: it falls towards the bottom of the table faster and faster, and bounces off walls, bumpers and flippers. It never leaves the table except at the bottom, and never gets stuck.
- There are at least three round bumpers, orange, in the upper half of the table. A ball that touches one is pushed away from it.
- Two flippers, cyan, are near the bottom, with a gap between them. Left holds up the left one while it is held, Right the right one. A flipper that swings up under the ball shoots it up the table.
- A new ball waits at the start of its way until Space shoots it up into the table. No key is needed after that for it to reach the bumpers' part of the table.
- The score is a blue bar in the top 40 pixels of the view. It is not there at the start of a game and gets longer by at least 5 pixels each time a bumper is hit, up to the width of the view.
- The balls left, the one in play included, are green squares in the top 40 pixels of the view: three at the start of a game.
- When the ball falls out at the bottom it is lost: one green square goes away and a new ball waits at the start. When the third one is lost the game ends.

## What the player sees

- The view is 960 x 540 pixels. Positions below are pixels of that view, (0, 0) at the top left. The game runs at 60 steps a second.
- These colours have a meaning, and are used for nothing else on the screen, text and decoration included:
  red `#FF2020`, orange `#FF9020`, yellow `#FFE020`, green `#20D040`, cyan `#20D0FF`, blue `#3050FF`, magenta `#FF30D0`.
  Things named with a colour below are filled with it all over: no outline, picture, letter or shine on top of them, unless a letter is asked for.
  In a 3D scene light may make them lighter or darker, but the hue stays easy to tell.
- Everything else (background, walls, text, decoration) is black, white, grey or a dull colour, and looks as good as you can make it.
- When the game opens it shows a title screen with a cyan bar at least 200 pixels wide and 40 high, and none of the other six colours. Enter starts the game.
- When the game ends it shows an end screen with a magenta bar at least 200 pixels wide and 40 high. Enter then starts a new game from the beginning.
- Neither bar is on the screen while the game is played.

## What done means

- Every sentence of this request holds in the game as a player gets it.
- The game folder also has a program named `verify` (it may be a script; its file must be executable). Started without arguments inside the game folder, on a machine with the same tools as this one and with nobody watching, it checks by itself that the game keeps this request, takes at most three minutes, and ends with exit code 0 when it does and another when it does not.
- Nobody will answer questions. Stop when you are sure the game keeps the request.
