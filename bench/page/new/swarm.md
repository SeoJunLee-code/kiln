# Swarm

Make the game Swarm, complete and pleasant to play.

## The game

- The ship is a green triangle or arrow, 40 pixels wide and 24 to 30 high, its lower side at y = 520. Left and Right move it at 360 pixels a second, and it cannot leave the view.
- Space fires a yellow shot, 4 pixels wide and 16 high, straight up from the ship's top at 600 pixels a second. Holding it fires again as soon as it may: there are never more than three shots of the ship in the view, and at least a quarter of a second lies between two.
- The swarm is four rows of eight bugs, 36 x 24 pixels each, with 20 pixels between them each way. The two upper rows are magenta, the two lower blue. It starts with its top left corner at (100, 70).
- The swarm goes sideways all together, first to the right, at 40 pixels a second when it is whole, and faster the fewer bugs are left: 240 with the last one. When a bug comes to 20 pixels from the edge of the view, the whole swarm goes down by 16 pixels and turns round.
- One of the lowest bugs of a column, chosen by chance, drops an orange bomb, 8 pixels wide, every 1.2 seconds. Bombs fall at 220 pixels a second.
- A shot that touches a bug kills it, and is gone: 10 points for a blue one, 20 for a magenta one. A shot and a bomb that meet are both gone.
- A bomb that touches the ship costs one of three lives, shown as small green squares at the top left. The ship is then away for one second and comes back in the middle, and meanwhile all bombs are gone and none is dropped.
- The game ends when the last life is lost, or a bug comes lower than y = 480. When all bugs are dead a new swarm comes after one second, 20 pixels lower than the one before.
- The points are shown at the top right, and the end screen says them and the best, which is kept when the game is closed.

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
