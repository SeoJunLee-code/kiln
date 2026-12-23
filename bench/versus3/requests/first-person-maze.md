# First-person maze

Make a maze in 3D that is walked through in first person, complete and pleasant to play.

## The game

- The maze is this one. A character is a cell of 2 x 2 metres, `#` is wall, 2.5 metres high, `.` is floor:

  ```
  #########
  #S..#..K#
  ###.#.###
  #...#...#
  #.#####.#
  #.......#
  #.###.###
  #...#..D#
  #######E#
  #########
  ```

- The player starts in the middle of `S`, looking east (to the right on this map). North is up on the map.
- The view is a real 3D scene in perspective from the player's eyes, 1.6 metres up, with light, so that walls, corners and distance are easy to read. Looking along a passage, the player sees the wall at its end.
- Up and Down walk forward and back at 3 metres a second while they are held; Left and Right turn at 90 degrees a second.
- Walls cannot be walked through, and the view never shows the inside of a wall. A player who walks against a wall at a slant slides along it.
- `K` has a key: yellow, at least 0.4 metres in size, floating at eye height. Walking into its cell takes it: it goes away, and a yellow square of 30 x 30 pixels at (900, 20) shows that the player has it.
- `D` is closed by a red door that fills the whole opening. Without the key it is a wall. When a player who has the key comes against it, it opens and is gone.
- `E` is the way out: a green pillar stands in the middle of it. When the player walks into the cell `E` the game ends.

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
