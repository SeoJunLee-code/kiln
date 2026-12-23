# Bowling

Make a bowling game in 3D for one player, complete and pleasant to play.

## The game

- The lane is a real 3D scene in perspective, with light, seen from behind and above the ball. The ball is blue. The ten pins are yellow and stand at the far end in the usual triangle, its point towards the player. The whole lane and all the pins are in view.
- The ball and the pins move by physics: the ball rolls, pins that are hit fall, and falling pins knock over others.
- Before a throw the ball waits at the near end of the lane. Left and Right move it to the side while they are held, not beyond the edge of the lane.
- Space throws the ball straight along the lane, always with the same speed. A throw takes at most 8 seconds from Space until the next one can be made.
- On both sides of the lane there is a gutter: a ball that is thrown from the far left or the far right end of its way hits no pin.
- After the throw the pins that fell are taken away and those that stand stay where they are for the second throw. After the second throw, or when all ten have fallen, the frame is over and ten new pins stand there.
- The score is one green square for each pin knocked down in this game, all of the same size with gaps between them so that they can be counted, in the top 90 pixels of the view. (There is no bonus for strikes and spares.) It is brought up to date before the next throw can be made.
- A game is three frames. Then the end screen comes, with the green squares still in view.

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
