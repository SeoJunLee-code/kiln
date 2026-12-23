# Air Table

Make the game Air Table, complete and pleasant to play.

## The game

- The table fills the view from y = 60 to y = 520, with a dull line down its middle. The player's bat is green, 16 x 90 pixels, its left side at x = 40; the computer's is red, as large, its right side at x = 920. Both begin at the middle height of the table and cannot leave it.
- Up and Down move the player's bat at 420 pixels a second. The computer moves its bat towards the height of the puck at up to 260 pixels a second, only while the puck comes towards it; else it goes back to the middle of the table.
- The puck is a yellow disc 20 pixels wide. It starts in the middle of the table one second after a point or the start of the game, at 360 pixels a second, to the side of the one who lost the last point (first to the player), up or down by 10 to 30 degrees by chance. Until then it is seen lying in the middle.
- It bounces from the upper and lower edge of the table. A bat sends it back: straight when it is hit by its middle, up to 50 degrees up or down towards the bat's ends. Each time a bat hits it, it gets 5 per cent faster, up to 900 pixels a second. It never goes through a bat.
- When the puck leaves the view to the left or right, the other side gets a point. The points of both are shown as large grey numbers above the table, the player's at the left of the middle and the computer's at the right.
- Who has 5 points first wins, and the game ends. The end screen says YOU WIN or YOU LOSE, and the longest run of hits by both bats without a point.
- P stops everything and shows PAUSED; P again goes on.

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
