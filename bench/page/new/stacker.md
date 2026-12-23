# Stacker

Make the game Stacker, complete and pleasant to play.

## The game

- A tower is built of blocks 30 pixels high. The lowest, 240 pixels wide, lies in the middle at the bottom of the view.
- Above the tower the next block, cyan, glides from side to side at 200 pixels a second at first, turning round at the edges of the view. It is as wide as the block it will land on.
- Space drops it at once (it needs no time to fall): it is then the top of the tower. What hangs over the block below on either side is cut off, falls down as a red piece with growing speed, and is gone when it leaves the view.
- The blocks of the tower are blue and orange by turns, the lowest blue. There is always a line of at least 2 pixels of another colour between two blocks.
- A block dropped 4 pixels or less from the edge of the block below counts as exact: nothing is cut off, it is moved to lie exactly over it, and 3 points are given instead of 1.
- Each block glides 5 per cent faster than the one before.
- When the top of the tower is higher than y = 300 the view moves up smoothly, so that the top of the tower is never higher than that for longer than a second.
- A block that does not touch the tower at all falls as a red piece as it is, and the game ends a second later.
- The score is shown while the game is played. The best score is kept when the game is closed, and is shown on the title screen and on the end screen.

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
