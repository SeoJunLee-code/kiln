# Fifteen

Make the game Fifteen, complete and pleasant to play.

## The game

- The board has 4 x 4 places, 110 x 110 pixels each without gaps between them, in the middle of the view. Fifteen tiles with the numbers 1 to 15 lie on it; one place is empty and black. A tile is 104 x 104 pixels, in the middle of its place.
- A click on a tile beside the empty place slides it there. A click on a tile in the same row or column as the empty place, but farther off, slides it and all tiles between them by one place at once. Any other click does nothing.
- An arrow key moves the tile that can go that way: Left moves the tile to the right of the empty place to the left, and so on. When there is none nothing happens.
- Sliding takes 6 steps. What is pressed or clicked meanwhile is not done and is forgotten.
- A new game is mixed, never solved already, and can always be solved. Two games one after the other are not mixed alike.
- A tile that lies where it belongs (1 to 4 in the first row from the left, and so on, the last place empty) is green; every other tile is a dull grey. A tile that slides keeps the colour it had until it has arrived.
- At the top left the number of moves is shown: one for each press or click that moved something, however many tiles went. At the top right the time is shown as minutes and seconds, 0:07, from the first move on.
- When every tile is where it belongs the game ends half a second later. The end screen says the moves, the time, and the fewest moves of all games won, which is kept when the game is closed.
- N mixes the board anew at once, with 0 moves and 0:00.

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
